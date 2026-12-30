import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import QRCode from 'qrcode';
import { z } from 'zod';
import { assinar, avisar, Erro, hash, lerCookie } from './comum.ts';
import { contato, google, pagamento, podeRecuperarSenha, teste } from './config.ts';
import { abrirConversa, anexo, anotarRecebidas, antesDe, avisarDigitando, avisarQueMudaram, enviarMensagem, fotoDaMensagem, lerConversa, LIMITES_CHAT, marcarLida, type Conversa } from './conversas.ts';
import { linhas, transacao, uma } from './db.ts';
import { dentroDoHorario } from './horario.ts';
import { modoSimulado, pixLigado } from './pagamentos.ts';
import { buscarPedidos, cancelar, confirmarPagamento, criarPedido, LIMITES } from './pedidos.ts';
import { abrirSessaoCliente, clienteAtual, exigirCliente } from './sessoes.ts';

export const cliente = Router();
// No Wi-Fi do quiosque todos os clientes saem pelo mesmo endereço, então o limite por IP precisa ser folgado.
const poucos = rateLimit({ windowMs: 60_000, limit: 900, skip: () => teste, message: { erro: 'Muitas tentativas. Espere um minuto.' } });
// O mesmo aparelho não precisa de mais que isto.
const porAparelho = rateLimit({ windowMs: 60_000, limit: 15, skip: (req) => teste || !lerCookie(req, 'cliente'),
  keyGenerator: (req) => hash(lerCookie(req, 'cliente') ?? ''), message: { erro: 'Muitas tentativas. Espere um minuto.' } });

cliente.get('/config', (_req, res) => {
  res.json({ google: Boolean(google), recuperarSenha: podeRecuperarSenha, contato, pagamento });
});

async function meuPedido(req: Request) {
  const c = await exigirCliente(req);
  const [p] = await buscarPedidos('p.id = $1 AND p.cliente_id = $2', [z.uuid().parse(req.params.id), c.id]);
  if (!p) throw new Erro(404, 'Pedido não encontrado.');
  return p;
}

cliente.get('/restaurantes', async (_req, res) => {
  res.json((await linhas(
    `SELECT slug, nome, tipo, descricao, endereco, capa_url, aberto, horarios, fuso FROM restaurantes r
     WHERE NOT suspenso AND EXISTS (SELECT 1 FROM itens i WHERE i.restaurante_id = r.id AND NOT i.arquivado) ORDER BY nome`))
    .map(({ horarios, fuso, ...r }) => ({ ...r, aberto: r.aberto && dentroDoHorario(horarios, fuso) }))
    .sort((a, b) => Number(b.aberto) - Number(a.aberto)));
});

cliente.get('/r/:slug', async (req, res) => {
  const r = await uma(
    `SELECT id, slug, nome, tipo, escolher_lugar, descricao, endereco, telefone, capa_url, fotos, aberto, setor_pausado, aceita_caixa, taxa_servico_pct, horarios, fuso, mp_acesso_cifrado
     FROM restaurantes WHERE slug = $1 AND NOT suspenso`, [req.params.slug]);
  if (!r) throw new Erro(404, 'Restaurante não encontrado.');
  const [categorias, itens, mesa] = await Promise.all([
    linhas('SELECT id, nome FROM categorias WHERE restaurante_id = $1 ORDER BY ordem, nome', [r.id]),
    linhas(`SELECT id, categoria_id, nome, descricao, preco_centavos, foto_url, setor, alcoolico, disponivel AND coalesce(estoque, 1) > 0 AND setor IS DISTINCT FROM $2 AS disponivel, minutos_preparo, grupos,
              CASE WHEN estoque BETWEEN 1 AND 5 THEN estoque END AS estoque
            FROM itens WHERE restaurante_id = $1 AND NOT arquivado ORDER BY ordem, criado_em`, [r.id, r.setor_pausado]),
    uma('SELECT nome, token FROM mesas WHERE restaurante_id = $1 AND token = $2 AND ativa', [r.id, String(req.query.mesa ?? '')]),
  ]);
  const { id: _, mp_acesso_cifrado, escolher_lugar, ...publico } = r;
  // Fechado pelo botão do painel não tem hora para abrir: só o horário de funcionamento tem.
  const noHorario = dentroDoHorario(r.horarios, r.fuso);
  const restaurante = { ...publico, aberto: r.aberto && noHorario, fora_do_horario: r.aberto && !noHorario, pix: pixLigado({ mp_acesso_cifrado }) };
  // Abriu sem o QR Code: pode dizer onde está. Vai só o nome do lugar, nunca o código da placa.
  const lugares = !mesa && escolher_lugar && restaurante.pix
    ? await linhas(`SELECT id, nome FROM mesas WHERE restaurante_id = $1 AND ativa ORDER BY regexp_replace(nome, '\\d+', '', 'g') DESC, length(nome), nome`, [r.id]) : [];
  res.json({ restaurante, categorias, itens, mesa: mesa ?? null, lugares });
});
// Só soma um ao dia. Não guarda quem abriu.
cliente.post('/r/:slug/visita', poucos, async (req, res) => {
  await uma(`INSERT INTO visitas SELECT id, (now() AT TIME ZONE fuso - interval '5 hours')::date, 1 FROM restaurantes WHERE slug = $1
    ON CONFLICT (restaurante_id, dia) DO UPDATE SET aberturas = visitas.aberturas + 1`, [req.params.slug]);
  res.json({ ok: true });
});

cliente.get('/cliente', async (req, res) => {
  const c = await clienteAtual(req);
  res.json(c ? { nome: c.nome, telefone: c.telefone, google: Boolean(c.google_sub) } : null);
});
cliente.post('/cliente/sair', async (req, res) => {
  await uma('DELETE FROM sessoes_cliente WHERE token_hash = $1', [hash(lerCookie(req, 'cliente') ?? '')]);
  res.clearCookie('cliente', { path: '/' }).json({ ok: true });
});
// LGPD: apaga o que identifica a pessoa. O pedido fica, sem nome, porque é registro de venda do restaurante.
cliente.post('/cliente/apagar', async (req, res) => {
  const c = await exigirCliente(req);
  const conversas = await transacao(async (con) => {
    if (await uma(`SELECT 1 FROM pedidos WHERE cliente_id = $1 AND status IN ('aguardando_pagamento', 'em_andamento') LIMIT 1`, [c.id], con))
      throw new Erro(409, 'Você tem pedido em andamento. Tente de novo depois da entrega.');
    await con.query(`UPDATE pedidos SET cliente_nome = 'Cliente removido', comentario = NULL WHERE cliente_id = $1`, [c.id]);
    await con.query(`UPDATE clientes SET nome = 'Cliente removido', telefone = '', google_sub = NULL WHERE id = $1`, [c.id]);
    await con.query('DELETE FROM sessoes_cliente WHERE cliente_id = $1', [c.id]);
    return linhas<Conversa>('DELETE FROM conversas WHERE cliente_id = $1 RETURNING id, restaurante_id, cliente_id', [c.id], con);
  });
  avisarQueMudaram(conversas);
  res.clearCookie('cliente', { path: '/' }).json({ ok: true });
});
cliente.post('/cliente', poucos, async (req, res) => {
  const d = z.object({
    nome: z.string().trim().min(2, 'Informe seu nome.').max(60),
    telefone: z.string().transform((t) => t.replace(/\D/g, '')).refine((t) => t.length === 10 || t.length === 11, 'Informe o telefone com DDD.'),
  }).parse(req.body);
  const atual = await clienteAtual(req);
  if (atual) {
    await uma('UPDATE clientes SET nome = $2, telefone = $3 WHERE id = $1', [atual.id, d.nome, d.telefone]);
    // O chat já mostra o nome novo; o pedido em aberto precisa mostrar o mesmo, senão a equipe vê duas pessoas.
    const casas = await linhas<{ restaurante_id: string }>(`UPDATE pedidos SET cliente_nome = $2 WHERE cliente_id = $1 AND status IN ('aguardando_pagamento', 'em_andamento') AND cliente_nome <> $2
      RETURNING restaurante_id`, [atual.id, d.nome]);
    for (const rid of new Set(casas.map((c) => c.restaurante_id))) avisar(`r:${rid}`);
  }
  else {
    const c = await uma('INSERT INTO clientes (nome, telefone) VALUES ($1,$2) RETURNING id', [d.nome, d.telefone]);
    await abrirSessaoCliente(res, c!.id);
  }
  res.json(d);
});
cliente.get('/cliente/eventos', async (req, res) => assinar(`c:${(await exigirCliente(req)).id}`, req, res));

cliente.get('/pedidos', async (req, res) => {
  const c = await clienteAtual(req);
  res.json(c ? await buscarPedidos(
    `p.cliente_id = $1 AND r.slug = $2 AND p.criado_em > now() - interval '1 day' ORDER BY p.criado_em DESC`,
    [c.id, String(req.query.slug ?? '')]) : []);
});
cliente.post('/pedidos', poucos, porAparelho, async (req, res) => {
  const c = await exigirCliente(req);
  const d = z.object({
    mesa: z.string().max(100).optional(),
    lugar: z.uuid().optional(),
    metodo: z.enum(['pix', 'caixa']),
    chave: z.string().min(8).max(80),
    comTaxa: z.boolean(),
    maiorDeIdade: z.boolean(),
    totalEsperado: z.int(),
    itens: z.array(z.object({
      id: z.uuid(), quantidade: z.int().min(1).max(50), observacao: z.string().trim().max(140), opcoes: z.array(z.string().max(40)).max(30).default([]),
    })).min(1).max(40),
  }).parse(req.body);
  let mesa: { token: string } | { id: string; restauranteId: string } = { token: d.mesa ?? '' };
  if (!d.mesa && d.lugar) {
    const m = await uma('SELECT m.id, m.restaurante_id FROM mesas m JOIN restaurantes r ON r.id = m.restaurante_id WHERE m.id = $1 AND m.ativa AND r.escolher_lugar', [d.lugar]);
    if (!m) throw new Erro(409, 'Para pedir, leia o QR Code da sua mesa.');
    // Sem prova de que a pessoa está aqui, o pedido só aparece para a equipe depois de pago.
    if (d.metodo !== 'pix') throw new Erro(409, 'Para pagar no caixa, leia o QR Code da sua mesa.');
    mesa = { id: m.id, restauranteId: m.restaurante_id };
  }
  res.status(201).json({ id: await criarPedido({ clienteId: c.id, nome: c.nome }, { ...d, mesa }) });
});
cliente.get('/pedidos/:id', async (req, res) => {
  const p = await meuPedido(req);
  const pagar = p.status === 'aguardando_pagamento' && p.pix_copia_cola;
  res.json({ ...p, simulado: modoSimulado, pix_qr: pagar ? await QRCode.toString(p.pix_copia_cola, { type: 'svg', margin: 1 }) : null });
});
cliente.post('/pedidos/:id/cancelar', async (req, res) => {
  await cancelar((await meuPedido(req)).id, 'Cancelado pelo cliente', null);
  res.json({ ok: true });
});
cliente.post('/pedidos/:id/simular-pagamento', async (req, res) => {
  const p = await meuPedido(req);
  if (!modoSimulado || p.metodo !== 'pix') throw new Erro(404, 'Não encontrado.');
  if (p.status !== 'aguardando_pagamento' && p.pagamento_status !== 'pago') throw new Erro(409, 'Este pedido não está mais aguardando pagamento.');
  await confirmarPagamento(p.id);
  res.json({ ok: true });
});

cliente.post('/pedidos/:id/avaliar', async (req, res) => {
  const p = await meuPedido(req);
  const d = z.object({ nota: z.int().min(1).max(5), comentario: z.string().trim().max(500) }).parse(req.body);
  if (p.status !== 'entregue') throw new Erro(409, 'Dá para avaliar depois que tudo for entregue.');
  await uma('UPDATE pedidos SET nota = $2, comentario = nullif($3, $4) WHERE id = $1', [p.id, d.nota, d.comentario, '']);
  res.json({ ok: true });
});

// Cliente trocou de lugar: leu outro QR Code e leva os pedidos abertos junto.
const mudancas = rateLimit({ windowMs: 10 * 60_000, limit: 5, skip: () => teste, keyGenerator: (req) => hash(lerCookie(req, 'cliente') ?? ''),
  message: { erro: 'Você mudou de lugar muitas vezes. Fale com a equipe.' } });
cliente.post('/mudar-de-mesa', poucos, mudancas, async (req, res) => {
  const c = await exigirCliente(req);
  const { mesa } = z.object({ mesa: z.string().max(100) }).parse(req.body);
  const m = await uma('SELECT id, restaurante_id FROM mesas WHERE token = $1 AND ativa', [mesa]);
  if (!m) throw new Erro(404, 'Mesa não encontrada.');
  const mudou = await transacao(async (con) => {
    // Trava só os pedidos, como o cancelamento faz. Travar o restaurante antes causaria impasse entre os dois.
    await con.query(`SELECT 1 FROM pedidos WHERE cliente_id = $1 AND restaurante_id = $2 AND status IN ('aguardando_pagamento','em_andamento') ORDER BY id FOR UPDATE`, [c.id, m.restaurante_id]);
    // Pedido sem pagar também conta no teto do lugar novo, senão dava para lotar a mesa dos outros.
    const { la, meus } = (await uma(`SELECT count(*) FILTER (WHERE mesa_id = $1 AND lancado_por IS NULL)::int AS la, count(*) FILTER (WHERE cliente_id = $2 AND mesa_id <> $1)::int AS meus
      FROM pedidos WHERE restaurante_id = $3 AND status = 'aguardando_pagamento'`, [m.id, c.id, m.restaurante_id], con))!;
    if (meus && la + meus > LIMITES.abertosPorMesa) throw new Erro(429, 'Esta mesa tem muitos pedidos esperando pagamento. Pague os seus antes de mudar.');
    return uma(`UPDATE pedidos SET mesa_id = $1 WHERE cliente_id = $2 AND restaurante_id = $3 AND mesa_id <> $1 AND status IN ('aguardando_pagamento','em_andamento') RETURNING id`,
      [m.id, c.id, m.restaurante_id], con);
  });
  if (mudou) avisar(`r:${m.restaurante_id}`, `c:${c.id}`);
  res.json({ ok: true });
});

cliente.post('/chamados', poucos, async (req, res) => {
  const { mesa } = z.object({ mesa: z.string().max(100) }).parse(req.body);
  const m = await uma('SELECT id, restaurante_id FROM mesas WHERE token = $1 AND ativa', [mesa]);
  if (!m) throw new Erro(404, 'Mesa não encontrada.');
  if (await uma(`SELECT 1 FROM chamados WHERE mesa_id = $1 AND atendido_em > now() - interval '1 minute'`, [m.id]))
    throw new Erro(429, 'A equipe acabou de atender esta mesa. Se ainda precisar, chame de novo em um minuto.');
  const novo = await uma('INSERT INTO chamados (restaurante_id, mesa_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [m.restaurante_id, m.id]);
  if (novo) avisar(`r:${m.restaurante_id}`);
  res.json({ ok: true });
});

// Conversa com o restaurante. Uma por aparelho em cada restaurante.
const slugDe = (req: Request) => z.string().max(80).parse(req.query.slug);
const casaDe = async (slug: string) => {
  const r = await uma('SELECT id, slug, nome, telefone, aberto, horarios, fuso FROM restaurantes WHERE slug = $1 AND NOT suspenso', [slug]);
  if (!r) throw new Erro(404, 'Restaurante não encontrado.');
  return r;
};
const conversaDe = (rid: string, clienteId: string) => uma<Conversa>('SELECT id, restaurante_id, cliente_id, silenciada FROM conversas WHERE restaurante_id = $1 AND cliente_id = $2', [rid, clienteId]);
async function minhaConversa(req: Request) {
  const c = await conversaDe((await casaDe(slugDe(req))).id, (await exigirCliente(req)).id);
  if (!c) throw new Erro(404, 'Conversa não encontrada.');
  return c;
}
/** Só escreve quem está no lugar (leu o QR), pediu ou recebeu mensagem no último dia. Fora disso, qualquer um na internet encheria a tela da equipe. */
async function podeEscrever(rid: string, clienteId: string | null, mesa: string) {
  const m = mesa ? await uma('SELECT id FROM mesas WHERE token = $1 AND restaurante_id = $2 AND ativa', [mesa, rid]) : null;
  if (m) return { pode: true, mesaId: m.id as string };
  const pode = Boolean(clienteId && await uma(`SELECT 1 WHERE EXISTS (SELECT 1 FROM pedidos WHERE cliente_id = $1 AND restaurante_id = $2 AND criado_em > now() - interval '1 day')
    OR EXISTS (SELECT 1 FROM mensagens m JOIN conversas c ON c.id = m.conversa_id WHERE c.cliente_id = $1 AND c.restaurante_id = $2 AND m.autor = 'equipe' AND m.criada_em > now() - interval '1 day')`, [clienteId, rid]));
  return { pode, mesaId: null };
}
const mensagensPorAparelho = rateLimit({ windowMs: 60_000, limit: 30, skip: () => teste, keyGenerator: (req) => hash(lerCookie(req, 'cliente') ?? ''),
  message: { erro: 'Muitas mensagens seguidas. Espere um minuto.' } });

cliente.get('/conversa', async (req, res) => {
  const r = await casaDe(slugDe(req)), c = await clienteAtual(req);
  const [{ pode }, conversa] = await Promise.all([podeEscrever(r.id, c?.id ?? null, String(req.query.mesa ?? '')), c ? conversaDe(r.id, c.id) : undefined]);
  res.json({ restaurante: { nome: r.nome, telefone: r.telefone, aberto: r.aberto && dentroDoHorario(r.horarios, r.fuso) }, identificado: Boolean(c?.telefone), pode,
    ...(conversa ? await lerConversa(conversa, 'cliente', antesDe(req)) : { id: null, recebeu: 0, leu: 0, nao_lidas: 0, tem_mais: false, mensagens: [] }) });
});
// Para o contador do botão, sem baixar a conversa.
cliente.get('/conversa/resumo', async (req, res) => {
  const c = await clienteAtual(req);
  const r = c && await uma('SELECT id FROM restaurantes WHERE slug = $1', [slugDe(req)]);
  const conversa = r && await conversaDe(r.id, c.id);
  if (conversa) await anotarRecebidas('cliente', 'id', conversa.id);
  const n = conversa && await uma(`SELECT count(m.id)::int AS nao_lidas, max(m.id)::float8 AS ultima, (SELECT left(texto, 160) FROM mensagens WHERE id = max(m.id)) AS texto
    FROM conversas c JOIN mensagens m ON m.conversa_id = c.id AND m.autor = 'equipe' AND m.id > c.cliente_leu WHERE c.id = $1`, [conversa.id]);
  res.json({ identificado: Boolean(c), nao_lidas: n?.nao_lidas ?? 0, ultima: n?.ultima ?? null, texto: n?.texto ?? '' });
});
// Digitar e ler avisam os dois lados. O uso normal fica longe disto.
const sinaisPorAparelho = rateLimit({ windowMs: 60_000, limit: 120, skip: () => teste, keyGenerator: (req) => hash(lerCookie(req, 'cliente') ?? ''),
  message: { erro: 'Muitas tentativas. Espere um minuto.' } });

/** Confere tudo antes de receber a foto: arquivo de desconhecido nem chega à memória. */
async function conferirQuemFala(req: Request, res: Response, seguir: NextFunction) {
  const c = await exigirCliente(req), r = await casaDe(slugDe(req));
  const { pode, mesaId } = await podeEscrever(r.id, c.id, String(req.query.mesa ?? ''));
  if (!pode) throw new Erro(403, 'Para falar com o restaurante, leia o QR Code da sua mesa.');
  const existente = await conversaDe(r.id, c.id);
  if (existente?.silenciada) throw new Erro(403, 'O restaurante pausou esta conversa. Chame alguém da equipe.');
  if (!existente && mesaId && (await uma(`SELECT count(*)::int AS n FROM conversas WHERE mesa_id = $1 AND criada_em > now() - interval '1 hour'`, [mesaId]))!.n >= LIMITES_CHAT.novasPorMesaPorHora)
    throw new Erro(429, 'Muitas conversas novas nesta mesa. Chame alguém da equipe.');
  res.locals.falar = [r.id, c.id, mesaId];
  seguir();
}
cliente.post('/conversa', poucos, mensagensPorAparelho, conferirQuemFala, anexo, async (req, res) => {
  const [rid, cid, mesaId] = res.locals.falar;
  res.status(201).json(await enviarMensagem(await abrirConversa(rid, cid, mesaId), 'cliente', req));
});
cliente.post('/conversa/lida', poucos, sinaisPorAparelho, async (req, res) => { res.json(await marcarLida(await minhaConversa(req), 'cliente', req.body)); });
cliente.post('/conversa/digitando', poucos, sinaisPorAparelho, async (req, res) => { const c = await minhaConversa(req); if (!c.silenciada) avisarDigitando(c, 'cliente'); res.json({ ok: true }); });
cliente.get('/conversa/fotos/:id', async (req, res) => {
  res.type('image/webp').set('Cache-Control', 'private, max-age=86400').send(await fotoDaMensagem(await minhaConversa(req), req.params.id));
});
