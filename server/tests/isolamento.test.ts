import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { navegador, subir } from './apoio.ts';

process.env.DATABASE_URL = 'postgres://localhost/na_mesa_test_iso';
const { criarApp, tratarErros } = await import('../app.ts');
const { migrar, pool, uma } = await import('../db.ts');
const { painel } = await import('../rotas-painel.ts');

const app = subir(criarApp().use(tratarErros));
const dono = navegador(() => app.base), vizinho = navegador(() => app.base), garcom = navegador(() => app.base), ninguem = navegador(() => app.base);
let rid = '';
// Lê as rotas do próprio roteador: rota nova entra no teste sozinha.
const rotas: { metodo: string; caminho: string }[] = [];
for (const c of (painel as any).stack) for (const r of c.handle?.stack ?? []) if (r.route && !c.route) for (const m of Object.keys(r.route.methods)) rotas.push({ metodo: m.toUpperCase(), caminho: `/painel/r/:rid${r.route.path}` });
const nada = '00000000-0000-4000-8000-000000000000';
const montar = (c: string) => c.replace(':rid', rid).replace(/:\w+/g, nada);

before(async () => {
  await migrar();
  await pool.query('TRUNCATE usuarios, restaurantes, clientes CASCADE');
  await dono('POST', '/painel/cadastro', { nome: 'Dona', email: 'dona@t.test', senha: 'senha-longa' });
  await vizinho('POST', '/painel/cadastro', { nome: 'Vizinho', email: 'viz@t.test', senha: 'senha-longa' });
  rid = (await dono('POST', '/painel/restaurantes', { nome: 'Quiosque', endereco: '' })).corpo.id;
  await vizinho('POST', '/painel/restaurantes', { nome: 'Outro', endereco: '' });
  await dono('POST', `/painel/r/${rid}/equipe`, { nome: 'Garçom', email: 'g@t.test', senha: 'senha-longa' });
  await garcom('POST', '/painel/entrar', { email: 'g@t.test', senha: 'senha-longa' });
});
after(async () => { app.fechar(); await pool.end(); });

test('nenhuma rota do painel responde para outro restaurante ou sem login', async () => {
  assert.ok(rotas.length >= 20, `só achei ${rotas.length} rotas`);
  for (const { metodo, caminho } of rotas) {
    const corpo = metodo === 'GET' ? undefined : {};
    const v = await vizinho(metodo, montar(caminho), corpo), n = await ninguem(metodo, montar(caminho), corpo);
    assert.ok([403, 404].includes(v.status), `${metodo} ${caminho}: vizinho recebeu ${v.status}`);
    assert.equal(n.status, 401, `${metodo} ${caminho}: sem login recebeu ${n.status}`);
  }
});

test('fotos do lugar: só aceita arquivo enviado pelo sistema e aparece para o cliente', async () => {
  const { restaurante } = (await dono('GET', `/painel/r/${rid}/ajustes`)).corpo;
  const salvar = (fotos: string[]) => dono('PUT', `/painel/r/${rid}/ajustes`, { ...restaurante, fotos });
  assert.equal((await salvar(['https://fora.test/x.webp'])).status, 400);
  assert.equal((await salvar(['/fotos/abc.webp'])).status, 200);
  assert.deepEqual((await ninguem('GET', `/r/${restaurante.slug}`)).corpo.restaurante.fotos, ['/fotos/abc.webp']);
});

test('importar cardápio: tudo ou nada, reaproveita categoria e só para o dono', async () => {
  const item = { nome: 'Coco', descricao: '', preco_centavos: 1400, setor: 'bar', alcoolico: false };
  const enviar = (categorias: unknown, quem = dono) => quem('POST', `/painel/r/${rid}/cardapio/importar`, { categorias });
  assert.equal((await enviar([{ nome: 'Bebidas', itens: [item] }], garcom)).status, 403);
  assert.equal((await enviar([{ nome: 'Bebidas', itens: [item, { ...item, preco_centavos: 0 }] }])).status, 400);
  assert.deepEqual((await enviar([{ nome: 'Bebidas', itens: [item] }, { nome: 'Porções', itens: [item, item] }])).corpo, { itens: 2 });
  assert.equal((await enviar([{ nome: 'bebidas', itens: [item] }])).status, 201);
  const c = (await dono('GET', `/painel/r/${rid}/cardapio`)).corpo;
  assert.deepEqual([c.categorias.length, c.itens.length], [2, 2]);
  const foto = (quem: typeof dono, foto_url: string) => quem('POST', `/painel/r/${rid}/itens/${c.itens[0].id}/foto`, { foto_url });
  assert.equal((await foto(garcom, '/fotos/abc.webp')).status, 403);
  assert.equal((await foto(dono, 'https://outro.site/x.webp')).status, 400);
  assert.equal((await foto(dono, '/fotos/abc.webp')).status, 200);
});

test('equipe não vê vendas, não muda preço nem ajustes', async () => {
  const proibidas = rotas.filter((r: any) => !r.caminho.includes('/conversas') && /vendas|ajustes|equipe|mercadopago|categorias|fotos|ordem|importar/.test(r.caminho) || (r.caminho.endsWith('/itens') && r.metodo === 'POST'));
  assert.ok(proibidas.length >= 8);
  for (const { metodo, caminho } of proibidas) {
    const r = await garcom(metodo, montar(caminho), metodo === 'GET' ? undefined : {});
    assert.equal(r.status, 403, `${metodo} ${caminho}: equipe recebeu ${r.status}`);
  }
  assert.equal((await uma('SELECT count(*)::int AS n FROM restaurantes'))!.n, 2);
});
