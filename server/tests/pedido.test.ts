import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { criarApp, tratarErros } from '../app.ts';
import { linhas, migrar, pool, uma } from '../db.ts';
import { expirarPedidos } from '../pedidos.ts';

let base = '';
let fechar = () => {};
/** Um "navegador": guarda os próprios cookies. */
function navegador() {
  const cookies = new Map<string, string>();
  return async (metodo: string, rota: string, corpo?: unknown) => {
    const r = await fetch(base + rota, {
      method: metodo, redirect: 'manual', body: corpo ? JSON.stringify(corpo) : undefined,
      headers: { 'x-na-mesa': '1', 'content-type': 'application/json', cookie: [...cookies].map((c) => c.join('=')).join('; ') },
    });
    for (const c of r.headers.getSetCookie()) { const [n, v] = c.split(';')[0].split('='); cookies.set(n, v); }
    return { status: r.status, corpo: r.headers.get('content-type')?.includes('json') ? await r.json() : null };
  };
}

const dono = navegador(), rival = navegador(), ana = navegador(), beto = navegador();
let rid = '', slug = '', mesas: { nome: string; token: string }[] = [], chope = '', batata = '';
let n = 0;
const pedido = (extra = {}) => ({
  mesa: mesas[0].token, metodo: 'pix', chave: `chave-teste-${n++}`, comTaxa: true, maiorDeIdade: true, totalEsperado: 5940,
  itens: [{ id: chope, quantidade: 1, observacao: '' }, { id: batata, quantidade: 1, observacao: 'sem sal' }], ...extra,
});

before(async () => {
  assert.match((await uma('SELECT current_database() AS d'))!.d, /_test$/);
  await migrar();
  await pool.query('TRUNCATE usuarios, restaurantes, clientes CASCADE');
  const app = criarApp().use(tratarErros);
  const s = app.listen(0);
  fechar = () => { s.closeAllConnections(); s.close(); };
  base = `http://localhost:${(s.address() as AddressInfo).port}/api`;

  await dono('POST', '/painel/cadastro', { nome: 'Dona', email: 'a@t.test', senha: 'senha-longa' });
  rid = (await dono('POST', '/painel/restaurantes', { nome: 'Bar do Zé', endereco: '' })).corpo.id;
  const cat = (await dono('POST', `/painel/r/${rid}/categorias`, { nome: 'Tudo' })).corpo.id;
  const item = async (nome: string, preco: number, setor: string, alcoolico: boolean) => (await dono('POST', `/painel/r/${rid}/itens`, {
    categoria_id: cat, nome, descricao: '', preco_centavos: preco, foto_url: null, setor, alcoolico, minutos_preparo: 5 })).corpo.id;
  chope = await item('Chope', 1600, 'bar', true);
  batata = await item('Batata', 3800, 'cozinha', false);
  await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Mesa', de: 1, ate: 2 });
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
  mesas = await linhas('SELECT nome, token FROM mesas WHERE restaurante_id = $1 ORDER BY nome', [rid]);
  // Repetir não cria de novo nem troca o QR Code de uma placa que está em uso.
  assert.deepEqual((await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Mesa', de: 2, ate: 3 })).corpo, { criados: 1, reativados: 0, jaExistiam: 1 });
  assert.equal((await uma('SELECT token FROM mesas WHERE restaurante_id = $1 AND nome = $2', [rid, 'Mesa 2']))!.token, mesas[1].token);
  await dono('DELETE', `/painel/r/${rid}/mesas/${(await uma("SELECT id FROM mesas WHERE nome = 'Mesa 3' AND restaurante_id = $1", [rid]))!.id}`);
  slug = (await uma('SELECT slug FROM restaurantes WHERE id = $1', [rid]))!.slug;
  await rival('POST', '/painel/cadastro', { nome: 'Rival', email: 'b@t.test', senha: 'senha-longa' });
  await ana('POST', '/cliente', { nome: 'Ana', telefone: '(41) 99999-0001' });
  await beto('POST', '/cliente', { nome: 'Beto', telefone: '41999990001' });
});
after(async () => { fechar(); await pool.end(); });

const fila = async () => (await dono('GET', `/painel/r/${rid}/pedidos`)).corpo.pedidos;

test('pedido Pix só chega na equipe depois de pago, e anda por setor até entregue', async () => {
  const { status, corpo } = await ana('POST', '/pedidos', pedido());
  assert.equal(status, 201);
  assert.equal((await fila()).length, 0);
  await ana('POST', `/pedidos/${corpo.id}/simular-pagamento`);
  await ana('POST', `/pedidos/${corpo.id}/simular-pagamento`);
  const [p] = await fila();
  assert.equal(p.mesa, 'Mesa 1');
  assert.equal(p.preparos.length, 2);
  const passo = (setor: string, s: string) => dono('POST', `/painel/r/${rid}/pedidos/${p.id}/preparo`, { setor, status: s });
  assert.equal((await passo('bar', 'entregue')).status, 409);
  for (const s of ['preparando', 'pronto', 'entregue']) assert.equal((await passo('bar', s)).status, 200);
  assert.equal((await ana('GET', `/pedidos/${p.id}`)).corpo.status, 'em_andamento');
  for (const s of ['preparando', 'pronto', 'entregue']) await passo('cozinha', s);
  assert.equal((await ana('GET', `/pedidos/${p.id}`)).corpo.status, 'entregue');
  assert.equal((await dono('GET', `/painel/r/${rid}/vendas?dias=1`)).corpo.resumo.total, 5940);
});

test('toque duplo não cria dois pedidos', async () => {
  const p = pedido();
  const [a, b] = await Promise.all([ana('POST', '/pedidos', p), ana('POST', '/pedidos', p)]);
  assert.equal(a.corpo.id, b.corpo.id);
});

test('servidor recusa total adulterado, álcool sem maioridade, item esgotado e casa fechada', async () => {
  assert.equal((await ana('POST', '/pedidos', pedido({ totalEsperado: 1 }))).status, 409);
  assert.equal((await ana('POST', '/pedidos', pedido({ maiorDeIdade: false }))).status, 400);
  await dono('POST', `/painel/r/${rid}/itens/${batata}/disponivel`, { disponivel: false });
  assert.match((await ana('POST', '/pedidos', pedido())).corpo.erro, /Batata/);
  await dono('POST', `/painel/r/${rid}/itens/${batata}/disponivel`, { disponivel: true });
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: false });
  assert.equal((await ana('POST', '/pedidos', pedido())).status, 409);
  // Fechado pelo painel: o cliente não pode ler "abre às..." porque só reabre quando a equipe quiser.
  const fechado = (await ana('GET', `/r/${slug}`)).corpo.restaurante;
  assert.equal(fechado.aberto, false); assert.equal(fechado.fora_do_horario, false);
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
});

test('pagamento no caixa: cliente não confirma sozinho, equipe confirma', async () => {
  const { id } = (await ana('POST', '/pedidos', pedido({ metodo: 'caixa' }))).corpo;
  assert.equal((await ana('POST', `/pedidos/${id}/simular-pagamento`)).status, 404);
  assert.equal((await fila()).find((p: any) => p.id === id).status, 'aguardando_pagamento');
  assert.equal((await dono('POST', `/painel/r/${rid}/pedidos/${id}/receber`)).status, 200);
  assert.equal((await ana('POST', `/pedidos/${id}/cancelar`)).status, 409);
  await dono('POST', `/painel/r/${rid}/pedidos/${id}/cancelar`, { motivo: 'Acabou o gás' });
  assert.equal((await ana('GET', `/pedidos/${id}`)).corpo.pagamento_status, 'estornado');
});

test('um cliente não vê pedido de outro, mesmo com o mesmo telefone', async () => {
  const { id } = (await ana('POST', '/pedidos', pedido())).corpo;
  assert.equal((await beto('GET', `/pedidos/${id}`)).status, 404);
  assert.equal((await beto('GET', `/pedidos?slug=${slug}`)).corpo.length, 0);
});

test('sem QR Code: escolhe o lugar, só paga no Pix, não descobre o código da placa e não trava a mesa', async () => {
  const longe = navegador();
  await longe('POST', '/cliente', { nome: 'Longe', telefone: '41999990077' });
  const { lugares } = (await longe('GET', `/r/${slug}`)).corpo;
  assert.deepEqual(lugares.map((l: any) => l.nome), ['Mesa 1', 'Mesa 2']);
  assert.deepEqual(Object.keys(lugares[0]).sort(), ['id', 'nome']);
  assert.deepEqual((await longe('GET', `/r/${slug}?mesa=${mesas[1].token}`)).corpo.lugares, []);
  const sem = (extra = {}) => pedido({ mesa: undefined, lugar: lugares[1].id, ...extra });
  assert.equal((await longe('POST', '/pedidos', sem({ metodo: 'caixa' }))).status, 409);
  assert.equal((await longe('POST', '/pedidos', sem({ lugar: undefined }))).status, 404);
  const { status, corpo } = await longe('POST', '/pedidos', sem());
  assert.equal(status, 201);
  const visto = (await longe('GET', `/pedidos/${corpo.id}`)).corpo;
  assert.equal(visto.mesa, 'Mesa 2');
  assert.equal(visto.mesa_token, '');
  assert.ok(!(await fila()).some((p: any) => p.id === corpo.id), 'a equipe só vê depois de pago');
  await longe('POST', `/pedidos/${corpo.id}/simular-pagamento`);
  assert.ok((await fila()).some((p: any) => p.id === corpo.id));
  // Quatro sem pagar esgotam o teto de quem está longe, mas não o de quem leu o QR Code.
  const respostas: number[] = [];
  for (let i = 0; i < 5; i++) { const c = navegador(); await c('POST', '/cliente', { nome: 'Longe', telefone: `4199999008${i}` }); respostas.push((await c('POST', '/pedidos', sem())).status); }
  assert.deepEqual(respostas, [201, 201, 201, 201, 429]);
  const perto = navegador();
  await perto('POST', '/cliente', { nome: 'Perto', telefone: '41999990099' });
  assert.equal((await perto('POST', '/pedidos', pedido({ mesa: mesas[1].token }))).status, 201);
  // O dono desliga em Ajustes; ajustes antigos, sem os campos novos, não mudam nada.
  const { restaurante: r } = (await dono('GET', `/painel/r/${rid}/ajustes`)).corpo;
  assert.equal((await dono('PUT', `/painel/r/${rid}/ajustes`, { ...r, tipo: 'nave' })).status, 400);
  assert.equal((await dono('PUT', `/painel/r/${rid}/ajustes`, { ...r, tipo: 'bar', escolher_lugar: false })).status, 200);
  assert.equal((await dono('PUT', `/painel/r/${rid}/ajustes`, { ...r, tipo: undefined, escolher_lugar: undefined })).status, 200);
  const publico = (await longe('GET', `/r/${slug}`)).corpo;
  assert.equal(publico.restaurante.tipo, 'bar');
  assert.deepEqual(publico.lugares, []);
  assert.equal((await longe('POST', '/pedidos', sem())).status, 409);
});

test('outro restaurante não acessa nada; equipe opera mas não vê vendas', async () => {
  assert.equal((await rival('GET', `/painel/r/${rid}/pedidos`)).status, 404);
  assert.equal((await rival('GET', `/painel/r/${rid}/vendas`)).status, 404);
  await dono('POST', `/painel/r/${rid}/equipe`, { nome: 'Garçom', email: 'g@t.test', senha: 'senha-longa' });
  const garcom = navegador();
  await garcom('POST', '/painel/entrar', { email: 'g@t.test', senha: 'senha-longa' });
  assert.equal((await garcom('GET', `/painel/r/${rid}/pedidos`)).status, 200);
  assert.equal((await garcom('GET', `/painel/r/${rid}/vendas`)).status, 403);
});

test('mudar de mesa leva o pedido aberto; pedido não pago expira', async () => {
  const { id } = (await beto('POST', '/pedidos', pedido())).corpo;
  await beto('POST', '/mudar-de-mesa', { mesa: mesas[1].token });
  assert.equal((await beto('GET', `/pedidos/${id}`)).corpo.mesa, 'Mesa 2');
  // Corrigir o nome em "Meus dados" vale para o pedido em aberto, que a equipe está vendo.
  const nome = (await beto('GET', `/pedidos/${id}`)).corpo.cliente;
  await beto('POST', '/cliente', { nome: 'Beto Corrigido', telefone: '41999990000' });
  assert.equal((await beto('GET', `/pedidos/${id}`)).corpo.cliente, 'Beto Corrigido');
  await beto('POST', '/cliente', { nome, telefone: '41999990000' });
  await pool.query(`UPDATE pedidos SET expira_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  await expirarPedidos();
  assert.equal((await beto('GET', `/pedidos/${id}`)).corpo.status, 'expirado');
  assert.equal((await beto('POST', `/pedidos/${id}/simular-pagamento`)).status, 409);
});
