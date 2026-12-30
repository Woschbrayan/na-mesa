import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { criarApp, tratarErros } from './app.ts';
import { pagamento, producao, urlPublica } from './config.ts';
import { linhas, migrar, pool, uma } from './db.ts';
import { conferirPendentes, expirarPedidos, processarEstornos } from './pedidos.ts';
import { renovarAcessos } from './provedores/mercadopago.ts';

// Depois de reiniciar o servidor, o banco pode demorar mais que o Node para subir.
for (let tentativa = 1; ; tentativa++) {
  try { await migrar(); break; } catch (e) {
    const semBanco = /ECONNREFUSED|ENOENT|57P03/.test(String((e as any).code));
    if (!semBanco || tentativa === 30) throw e;
    console.error('Banco ainda não respondeu. Tentando de novo em 2 segundos.');
    await new Promise((r) => setTimeout(r, 2000));
  }
}
const raiz = fileURLToPath(new URL('..', import.meta.url));
const app = criarApp();
const servidor = createServer(app);

if (producao) {
  if (!existsSync(`${raiz}/dist/index.html`)) throw new Error('As telas não foram geradas. Rode "npm ci" (completo) e "npm run build" antes de ligar.');
  const html = readFileSync(`${raiz}/dist/index.html`, 'utf8');
  const limpo = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  // Link do cardápio enviado no WhatsApp mostra o nome e a foto do restaurante.
  app.get('/r/:slug', async (req, res) => {
    const r = await uma('SELECT nome, descricao, capa_url FROM restaurantes WHERE slug = $1 AND NOT suspenso', [req.params.slug]);
    if (!r) return void res.status(404).type('html').send(html);
    const titulo = limpo(`${r.nome}: cardápio`), desc = limpo(r.descricao || 'Veja o cardápio e peça pelo celular.');
    const extras = `<meta property="og:title" content="${titulo}"><meta property="og:description" content="${desc}">${r.capa_url ? `<meta property="og:image" content="${urlPublica()}${r.capa_url}">` : ''}`;
    res.type('html').set('Cache-Control', 'no-cache').send(html
      .replace(/<title>.*?<\/title>/, () => `<title>${titulo}</title>${extras}`)
      .replace(/(<meta name="description" content=")[^"]*/, (_m, inicio) => inicio + desc));
  });
  app.use('/assets', express.static(`${raiz}/dist/assets`, { maxAge: '1y', immutable: true }));
  app.use(express.static(`${raiz}/dist`, { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  app.get('/{*tudo}', (_req, res) => res.type('html').set('Cache-Control', 'no-cache').send(html));
} else {
  const { createServer: criarVite } = await import('vite');
  const vite = await criarVite({ root: raiz, server: { middlewareMode: true, hmr: { server: servidor }, allowedHosts: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
app.use(tratarErros);

/** Repete a tarefa sem nunca rodar duas ao mesmo tempo. */
function repetir(nome: string, segundos: number, fn: () => Promise<unknown>) {
  let rodando = false;
  const vez = async () => {
    if (rodando) return;
    rodando = true;
    try { await fn(); } catch (e) { console.error(`Tarefa "${nome}" falhou:`, (e as Error).message); } finally { rodando = false; }
  };
  vez();
  return setInterval(vez, segundos * 1000);
}
const tarefas = [
  repetir('conferir Pix', 20, conferirPendentes),
  repetir('expirar pedidos', 30, expirarPedidos), // confere o Pix antes de expirar
  repetir('estornos', 15, processarEstornos),
  repetir('limpeza', 6 * 3600, async () => {
    await linhas('DELETE FROM sessoes WHERE expira_em < now()');
    await linhas('DELETE FROM recuperacoes WHERE expira_em < now()');
    await linhas('DELETE FROM autorizacoes WHERE expira_em < now()');
    // Dados pessoais de quem não pede há 1 ano são removidos (prometido na página de privacidade).
    await linhas(`WITH velhos AS (UPDATE clientes c SET nome = 'Cliente removido', telefone = '', google_sub = NULL
        WHERE telefone <> '' AND criado_em < now() - interval '1 year' AND NOT EXISTS (SELECT 1 FROM pedidos p WHERE p.cliente_id = c.id AND p.criado_em > now() - interval '1 year') RETURNING id),
      s AS (DELETE FROM sessoes_cliente WHERE cliente_id IN (SELECT id FROM velhos))
      UPDATE pedidos SET cliente_nome = 'Cliente removido', comentario = NULL WHERE cliente_id IN (SELECT id FROM velhos)`);
    await linhas(`UPDATE pedidos SET cliente_nome = 'Cliente removido' WHERE cliente_id IS NULL AND cliente_nome <> 'Cliente removido' AND criado_em < now() - interval '1 year'`);
    // Conversa serve para o atendimento do dia. Depois de 90 dias some, com as fotos.
    await linhas(`DELETE FROM mensagens WHERE criada_em < now() - interval '90 days'`);
    await linhas(`DELETE FROM conversas c WHERE ultima_em < now() - interval '90 days' AND NOT EXISTS (SELECT 1 FROM mensagens m WHERE m.conversa_id = c.id)`);
    if (pagamento === 'mercadopago') await renovarAcessos();
  }),
];

servidor.listen(Number(process.env.PORT || 5210), process.env.HOST || (producao ? '127.0.0.1' : 'localhost'), () => console.log(`Na Mesa rodando em ${urlPublica()}`));

for (const sinal of ['SIGTERM', 'SIGINT'] as const) process.on(sinal, () => {
  tarefas.forEach(clearInterval);
  servidor.close(() => pool.end().finally(() => process.exit(0)));
  servidor.closeAllConnections();
  setTimeout(() => process.exit(0), 5000).unref();
});
