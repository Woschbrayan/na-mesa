import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { navegador, subir } from './apoio.ts';

process.env.DATABASE_URL = 'postgres://localhost/na_mesa_test_conversa';
const { criarApp, tratarErros } = await import('../app.ts');
const { migrar, pool, uma } = await import('../db.ts');
const { transacao } = await import('../db.ts');
const { juntarConversas } = await import('../conversas.ts');

const app = subir(criarApp().use(tratarErros));
const novo = () => navegador(() => app.base);
const dono = novo(), vizinho = novo(), ana = novo(), bia = novo();
let rid = '', rid2 = '', slug = '', mesa = '', id = '', n = 0;
const chave = () => `chave-de-teste-${++n}`;
const fala = (quem: typeof ana, texto: string, k = chave(), m = mesa) => quem('POST', `/conversa?slug=${slug}&mesa=${m}`, { texto, chave: k });
const vejo = async (quem: typeof ana) => (await quem('GET', `/conversa?slug=${slug}`)).corpo;
const equipe = (rota = '', corpo?: unknown) => dono(corpo ? 'POST' : 'GET', `/painel/r/${rid}/conversas${rota}`, corpo);

before(async () => {
  await migrar();
  await pool.query('TRUNCATE usuarios, restaurantes, clientes CASCADE');
  for (const [q, e] of [[dono, 'd@t.test'], [vizinho, 'v@t.test']] as const) await q('POST', '/painel/cadastro', { nome: 'Dona Rosa', email: e, senha: 'senha-longa' });
  rid = (await dono('POST', '/painel/restaurantes', { nome: 'Quiosque', endereco: '' })).corpo.id;
  rid2 = (await vizinho('POST', '/painel/restaurantes', { nome: 'Vizinho', endereco: '' })).corpo.id;
  await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Mesa', de: 1, ate: 1 });
  slug = (await uma('SELECT slug FROM restaurantes WHERE id = $1', [rid]))!.slug;
  mesa = (await uma('SELECT token FROM mesas WHERE restaurante_id = $1', [rid]))!.token;
  await ana('POST', '/cliente', { nome: 'Ana', telefone: '41999990001' });
  await bia('POST', '/cliente', { nome: 'Bia', telefone: '41999990002' });
});
after(async () => { app.fechar(); await pool.end(); });

test('só conversa quem se identificou e está no lugar', async () => {
  assert.equal((await fala(novo(), 'oi')).status, 401);
  assert.equal((await fala(ana, 'oi', chave(), 'token-errado')).status, 403);
  assert.equal((await vejo(ana)).pode, false);
  assert.equal((await fala(ana, '   ')).status, 400);
  assert.equal((await fala(ana, 'x'.repeat(1001))).status, 400);
  assert.deepEqual((await equipe()).corpo, []);
});

test('mensagem vai, volta e muda de enviada para recebida e lida', async () => {
  const k = chave();
  assert.equal((await fala(ana, 'Quanto falta?', k)).status, 201);
  assert.equal((await fala(ana, 'Quanto falta?', k)).status, 201); // sinal ruim: o celular manda de novo
  let c = await vejo(ana);
  assert.equal(c.mensagens.length, 1);
  assert.deepEqual([c.recebeu, c.leu], [0, 0]);
  const [l] = (await equipe()).corpo;
  assert.deepEqual([l.cliente, l.mesa, l.nao_lidas, l.texto, l.autor], ['Ana', 'Mesa 1', 1, 'Quanto falta?', 'cliente']);
  id = l.id;
  c = await vejo(ana);
  const m = c.mensagens[0].id;
  assert.deepEqual([c.recebeu, c.leu], [m, 0]);
  await equipe(`/${id}/lida`, { ate: 9e15 }); // número inventado não marca o que ainda nem chegou
  assert.equal((await vejo(ana)).leu, m);
  assert.equal((await equipe()).corpo[0].nao_lidas, 0);

  assert.equal((await equipe(`/${id}`, { texto: 'Uns 5 minutos', chave: chave() })).status, 201);
  assert.deepEqual((await ana('GET', `/conversa/resumo?slug=${slug}`)).corpo.nao_lidas, 1);
  c = await vejo(ana);
  assert.equal(c.mensagens[1].quem, undefined, 'o cliente não vê o nome de quem respondeu');
  assert.equal((await equipe(`/${id}`)).corpo.mensagens[1].quem, 'Dona');
  await ana('POST', `/conversa/lida?slug=${slug}`, { ate: c.mensagens[1].id });
  assert.equal((await ana('GET', `/conversa/resumo?slug=${slug}`)).corpo.nao_lidas, 0);
  assert.equal((await equipe(`/${id}`)).corpo.leu, c.mensagens[1].id);
  // A equipe respondeu hoje: Ana continua podendo falar mesmo sem o QR.
  assert.equal((await fala(ana, 'Obrigada', chave(), '')).status, 201);
});

test('ninguém lê a conversa dos outros', async () => {
  assert.equal((await vejo(bia)).mensagens.length, 0);
  assert.equal((await vizinho('GET', `/painel/r/${rid2}/conversas/${id}`)).status, 404);
  assert.equal((await vizinho('POST', `/painel/r/${rid2}/conversas/${id}`, { texto: 'oi', chave: chave() })).status, 404);
  assert.deepEqual((await vizinho('GET', `/painel/r/${rid2}/conversas`)).corpo, []);
});

test('foto: só quem está na conversa vê, e arquivo que não é imagem é recusado', async () => {
  const mandar = async (dados: Buffer) => {
    const f = new FormData();
    f.append('chave', chave()); f.append('foto', new Blob([new Uint8Array(dados)]), 'a.jpg');
    return fetch(`${app.base}/api/conversa?slug=${slug}&mesa=${mesa}`, { method: 'POST', body: f, headers: { 'x-na-mesa': '1', cookie: await biscoito() } });
  };
  // Mesma pessoa, por fora do navegador de teste, que só manda JSON.
  const token = 'token-da-ana-no-teste';
  const biscoito = async () => `cliente=${token}`;
  const { hash } = await import('../comum.ts');
  await uma(`INSERT INTO sessoes_cliente (token_hash, cliente_id) SELECT $1, id FROM clientes WHERE nome = 'Ana'`, [hash(token)]);
  assert.equal((await mandar(Buffer.from('isto não é foto'))).status, 400);
  assert.equal((await mandar(await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#ff6a13' } }).jpeg().toBuffer())).status, 201);
  const m = (await vejo(ana)).mensagens.at(-1);
  assert.deepEqual([m.foto, m.foto_l, m.foto_a], [true, 1280, 640]);
  assert.equal((await ana('GET', `/conversa/fotos/${m.id}?slug=${slug}`)).status, 200);
  assert.equal((await dono('GET', `/painel/r/${rid}/conversas/${id}/fotos/${m.id}`)).status, 200);
  await fala(bia, 'oi');
  assert.equal((await bia('GET', `/conversa/fotos/${m.id}?slug=${slug}`)).status, 404);
  assert.equal((await novo()('GET', `/conversa/fotos/${m.id}?slug=${slug}`)).status, 401);
});

test('conversa longa vem em partes, sem repetir nem pular', async () => {
  await Promise.all(Array.from({ length: 50 }, (_, k) => fala(bia, `m${k}`)));
  const fim = await vejo(bia);
  const comeco = (await bia('GET', `/conversa?slug=${slug}&antes=${fim.mensagens[0].id}`)).corpo;
  assert.deepEqual([fim.mensagens.length, fim.tem_mais, comeco.mensagens.length, comeco.tem_mais], [40, true, 11, false]);
  assert.equal(new Set([...fim.mensagens, ...comeco.mensagens].map((m: any) => m.id)).size, 51);
  assert.deepEqual((await dono('GET', `/painel/r/${rid}/conversas?busca=bi`)).corpo.map((c: any) => c.cliente), ['Bia']);
  assert.deepEqual((await dono('GET', `/painel/r/${rid}/conversas?busca=%25`)).corpo, []);
});

test('entrar com o Google junta as conversas; apagar os dados apaga tudo', async () => {
  const [a, b] = await Promise.all(['Ana', 'Bia'].map(async (nome) => (await uma('SELECT id FROM clientes WHERE nome = $1', [nome]))!.id));
  const antes = (await uma('SELECT count(*)::int AS n FROM mensagens'))!.n;
  await transacao((con) => juntarConversas(a, b, con));
  assert.equal((await uma('SELECT count(*)::int AS n FROM mensagens m JOIN conversas c ON c.id = m.conversa_id WHERE c.cliente_id = $1', [b]))!.n, antes);
  assert.equal((await uma('SELECT count(*)::int AS n FROM conversas'))!.n, 1);
  assert.equal((await bia('POST', '/cliente/apagar', {})).status, 200);
  assert.equal((await uma('SELECT count(*)::int AS n FROM mensagens'))!.n, 0);
});

test('desconhecido não consegue subir arquivo; foto e conversa nova têm teto', async () => {
  // Corpo inválido de propósito: se o arquivo fosse lido antes de conferir a pessoa, o erro seria 400.
  const semCadastro = await fetch(`${app.base}/api/conversa?slug=${slug}&mesa=${mesa}`, { method: 'POST', headers: { 'x-na-mesa': '1', 'content-type': 'multipart/form-data; boundary=x' }, body: '--x\r\nquebrado' });
  assert.equal(semCadastro.status, 401);
  const { LIMITES_CHAT } = await import('../conversas.ts'), antes = { ...LIMITES_CHAT };
  try {
    const caio = novo();
    await caio('POST', '/cliente', { nome: 'Caio', telefone: '41999990009' });
    Object.assign(LIMITES_CHAT, { novasPorMesaPorHora: 0 });
    assert.equal((await fala(caio, 'oi')).status, 429);
    Object.assign(LIMITES_CHAT, { novasPorMesaPorHora: 99 });
    assert.equal((await fala(caio, 'oi')).status, 201);
  } finally { Object.assign(LIMITES_CHAT, antes); }
});

test('silenciar para as mensagens da pessoa, e reabrir devolve', async () => {
  const davi = novo();
  await davi('POST', '/cliente', { nome: 'Davi', telefone: '41999990010' });
  await fala(davi, 'oi');
  const c = (await equipe()).corpo.find((x: any) => x.cliente === 'Davi');
  assert.equal((await vizinho('POST', `/painel/r/${rid2}/conversas/${c.id}/silenciar`, { silenciada: true })).status, 404);
  assert.equal((await equipe(`/${c.id}/silenciar`, { silenciada: true })).status, 200);
  assert.equal((await fala(davi, 'de novo')).status, 403);
  assert.equal((await vejo(davi)).silenciada, true);
  await equipe(`/${c.id}/silenciar`, { silenciada: false });
  assert.equal((await fala(davi, 'voltei')).status, 201);
});

test('vários tablets lendo a lista enquanto chegam mensagens não travam o banco', async () => {
  const gente = await Promise.all(Array.from({ length: 8 }, async (_, k) => { const p = novo(); await p('POST', '/cliente', { nome: `Gente ${k}`, telefone: `4199999${1000 + k}` }); return p; }));
  const r = await Promise.all(Array.from({ length: 12 }, () => [...gente.map((p) => fala(p, 'oi')), equipe(), equipe(), equipe()]).flat());
  assert.deepEqual([...new Set(r.map((x) => x.status))].sort(), [200, 201]);
});
