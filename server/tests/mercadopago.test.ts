// Fluxo completo do Pix real contra um servidor falso que imita a API do Mercado Pago.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, test } from 'node:test';
import express from 'express';
import { navegador, subir } from './apoio.ts';

const pagamentos = new Map<string, any>();
const chamadas: { rota: string; corpo: any; chave?: string; acesso?: string }[] = [];
let falhar = 0;
const falso = express().use(express.json()).use((req, res, next) => {
  chamadas.push({ rota: `${req.method} ${req.path}`, corpo: req.body, chave: req.get('x-idempotency-key'), acesso: req.get('authorization') });
  if (falhar > 0) { falhar--; return void res.status(500).json({ message: 'fora do ar' }); }
  next();
});
falso.post('/oauth/token', (req, res) => { res.json({ access_token: `acesso-${req.body.grant_type}`, refresh_token: 'TG-1', user_id: 77, expires_in: 15552000 }); });
falso.post('/v1/payments', (req, res) => {
  const id = String(9000 + pagamentos.size);
  pagamentos.set(id, { id: Number(id), status: 'pending', ...req.body });
  res.status(201).json({ ...pagamentos.get(id), point_of_interaction: { transaction_data: { qr_code: `000201PIX${id}` } } });
});
falso.get('/v1/payments/:id', (req, res) => { res.json(pagamentos.get(req.params.id)); });
falso.put('/v1/payments/:id', (req, res) => {
  const p = pagamentos.get(req.params.id);
  if (p.status !== 'pending') return void res.status(400).json({ message: 'invalid status' });
  p.status = 'cancelled'; res.json(p);
});
falso.post('/v1/payments/:id/refunds', (req, res) => { pagamentos.get(req.params.id).status = 'refunded'; res.status(201).json({ id: 1, status: 'approved' }); });

const mpFalso = subir(falso);
Object.assign(process.env, {
  DATABASE_URL: 'postgres://localhost/na_mesa_test_mp', PAGAMENTO: 'mercadopago', MP_API: mpFalso.base, MP_CLIENT_ID: 'app', MP_CLIENT_SECRET: 'seg',
  MP_WEBHOOK_SEGREDO: 'segredo-webhook', CHAVE_SEGREDOS: 'ab'.repeat(32), URL_PUBLICA: 'https://teste.exemplo.com',
});
const { criarApp, tratarErros } = await import('../app.ts');
const { migrar, pool, uma } = await import('../db.ts');
const pedidos = await import('../pedidos.ts');
Object.assign(pedidos.LIMITES, { abertosPorCliente: 999, abertosPorMesa: 999 }); // o teto tem teste próprio em recursos.test.ts

const app = subir(criarApp().use(tratarErros));
const dono = navegador(() => app.base), ana = navegador(() => app.base), estranho = navegador(() => app.base);
let rid = '', slug = '', mesa = '', item = '', n = 0;

const avisar = (id: string, segredo = 'segredo-webhook') => {
  const ts = '1704908010', rq = 'req-1';
  const v1 = createHmac('sha256', segredo).update(`id:${id};request-id:${rq};ts:${ts};`).digest('hex');
  return fetch(`${app.base}/api/mercadopago/webhook?data.id=${id}&type=payment`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': rq }, body: JSON.stringify({ type: 'payment', data: { id } }) });
};
const pedir = async (extra = {}) => ana('POST', '/pedidos', {
  mesa, metodo: 'pix', chave: `chave-mp-${n++}`, comTaxa: true, maiorDeIdade: false, totalEsperado: 2200, itens: [{ id: item, quantidade: 1, observacao: '' }], ...extra });
const linha = (id: string) => uma('SELECT * FROM pedidos WHERE id = $1', [id]) as Promise<any>;

before(async () => {
  await migrar();
  await pool.query('TRUNCATE usuarios, restaurantes, clientes CASCADE');
  await dono('POST', '/painel/cadastro', { nome: 'Dona', email: 'a@t.test', senha: 'senha-longa' });
  rid = (await dono('POST', '/painel/restaurantes', { nome: 'Quiosque Pix', endereco: '' })).corpo.id;
  const cat = (await dono('POST', `/painel/r/${rid}/categorias`, { nome: 'Tudo' })).corpo.id;
  item = (await dono('POST', `/painel/r/${rid}/itens`, { categoria_id: cat, nome: 'Coco', descricao: '', preco_centavos: 2000, foto_url: null, setor: 'bar', alcoolico: false, minutos_preparo: 5 })).corpo.id;
  await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Mesa', de: 1, ate: 1 });
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
  await pool.query('UPDATE restaurantes SET comissao_bp = 250 WHERE id = $1', [rid]);
  mesa = (await uma('SELECT token FROM mesas'))!.token; slug = (await uma('SELECT slug FROM restaurantes'))!.slug;
  await ana('POST', '/cliente', { nome: 'Ana', telefone: '41999990001' });
});
after(async () => { app.fechar(); mpFalso.fechar(); await pool.end(); });

test('sem conta conectada não há Pix; só o dono que começou consegue conectar; chave fica cifrada', async () => {
  assert.equal((await ana('GET', `/r/${slug}`)).corpo.restaurante.pix, false);
  assert.equal((await pedir()).status, 409);
  await estranho('POST', '/painel/cadastro', { nome: 'Outro', email: 'b@t.test', senha: 'senha-longa' });
  assert.equal((await estranho('GET', `/mercadopago/conectar/${rid}`)).status, 404);
  const ida = new URL((await dono('GET', `/mercadopago/conectar/${rid}`)).destino);
  assert.equal(ida.host, 'auth.mercadopago.com');
  const roubada = new URL((await dono('GET', `/mercadopago/conectar/${rid}`)).destino).searchParams.get('state');
  assert.equal((await estranho('GET', `/mercadopago/retorno?code=x&state=${roubada}`)).destino, '/painel?mp=erro');
  assert.match((await dono('GET', `/mercadopago/retorno?code=abc&state=${ida.searchParams.get('state')}`)).destino, /mp=ok/);
  const r = await uma('SELECT mp_acesso_cifrado FROM restaurantes');
  assert.ok(r!.mp_acesso_cifrado && !r!.mp_acesso_cifrado.includes('acesso-'));
  assert.equal((await ana('GET', `/r/${slug}`)).corpo.restaurante.pix, true);
});

test('Pix leva valor e comissão certos, e só vira pago com aviso assinado e confirmado na API', async () => {
  const { id } = (await pedir()).corpo;
  const p = await linha(id);
  const c = chamadas.findLast((x) => x.rota === 'POST /v1/payments')!;
  assert.equal(c.corpo.transaction_amount, 22);
  assert.equal(c.corpo.application_fee, 0.5); // 2,5% de R$ 20,00, sem contar a taxa de serviço
  assert.equal(c.acesso, 'Bearer acesso-authorization_code');
  assert.equal(c.chave, `pix-${id}`);
  assert.match((await ana('GET', `/pedidos/${id}`)).corpo.pix_copia_cola, /^000201PIX/);

  assert.equal((await avisar(p.pagamento_ref)).status, 200);
  assert.equal((await linha(id)).status, 'aguardando_pagamento'); // aviso chegou, mas a API ainda diz pendente
  pagamentos.get(p.pagamento_ref).status = 'approved';
  assert.equal((await avisar(p.pagamento_ref, 'segredo-errado')).status, 401);
  assert.equal((await linha(id)).status, 'aguardando_pagamento');
  await Promise.all([avisar(p.pagamento_ref), avisar(p.pagamento_ref)]);
  assert.equal((await linha(id)).status, 'em_andamento');
});

test('aviso perdido: a conferência periódica descobre o pagamento', async () => {
  const { id } = (await pedir()).corpo;
  pagamentos.get((await linha(id)).pagamento_ref).status = 'approved';
  await pool.query(`UPDATE pedidos SET criado_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  await pedidos.conferirPendentes();
  assert.equal((await linha(id)).pagamento_status, 'pago');
});

test('valor diferente do pedido não é aceito como pago', async () => {
  const { id } = (await pedir()).corpo;
  const mpP = pagamentos.get((await linha(id)).pagamento_ref);
  Object.assign(mpP, { status: 'approved', transaction_amount: 0.01 });
  assert.equal((await avisar(String(mpP.id))).status, 500);
  assert.equal((await linha(id)).pagamento_status, 'pendente');
});

test('pagamento que chega depois do prazo é devolvido, e estorno que falha é tentado de novo uma única vez por vez', async () => {
  const { id } = (await pedir()).corpo;
  const ref = (await linha(id)).pagamento_ref;
  await pool.query(`UPDATE pedidos SET expira_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  await pedidos.expirarPedidos();
  await new Promise((r) => setTimeout(r, 100));
  pagamentos.get(ref).status = 'approved'; // o banco do cliente concluiu mesmo assim
  await avisar(ref);
  assert.deepEqual([(await linha(id)).status, (await linha(id)).pagamento_status], ['expirado', 'estorno_pendente']);
  falhar = 1;
  await pedidos.processarEstornos();
  assert.match((await linha(id)).estorno_erro, /500/);
  await pedidos.processarEstornos(); // ainda na espera
  assert.equal((await linha(id)).pagamento_status, 'estorno_pendente');
  await pool.query('UPDATE pedidos SET estorno_proxima = now() WHERE id = $1', [id]);
  await Promise.all([pedidos.processarEstornos(), pedidos.processarEstornos()]);
  assert.equal((await linha(id)).pagamento_status, 'estornado');
  assert.equal(chamadas.filter((c) => c.rota === `POST /v1/payments/${ref}/refunds`).length, 1);
});

test('restaurante cancela pedido pago: cliente recebe de volta e a venda sai do total', async () => {
  const { id } = (await pedir()).corpo;
  const ref = (await linha(id)).pagamento_ref;
  pagamentos.get(ref).status = 'approved';
  await avisar(ref);
  assert.equal((await dono('POST', `/painel/r/${rid}/pedidos/${id}/cancelar`, { motivo: 'Acabou o coco' })).status, 200);
  await pedidos.processarEstornos();
  assert.equal(pagamentos.get(ref).status, 'refunded');
  assert.equal((await ana('GET', `/pedidos/${id}`)).corpo.pagamento_status, 'estornado');
});

test('Mercado Pago fora do ar: erro claro, o pedido que falhou é desfeito e repetir gera um Pix novo', async () => {
  falhar = 1;
  const antes = (await uma('SELECT count(*)::int AS n FROM pedidos'))!.n;
  assert.equal((await pedir({ chave: 'chave-repetida' })).status, 502);
  const r = await pedir({ chave: 'chave-repetida' });
  assert.equal(r.status, 201);
  assert.equal((await uma('SELECT count(*)::int AS n FROM pedidos'))!.n, antes + 2);
  assert.equal((await uma(`SELECT count(*)::int AS n FROM pedidos WHERE motivo_cancelamento = 'O Pix não pôde ser gerado'`))!.n, 1);
  assert.equal((await pedir({ chave: 'chave-repetida' })).corpo.id, r.corpo.id); // agora sim é repetição
  assert.ok((await linha(r.corpo.id)).pix_copia_cola);
});

test('pagou no prazo mas o aviso se perdeu: prepara em vez de expirar; provedor fora do ar segura o pedido por 5 minutos', async () => {
  const { id } = (await pedir()).corpo;
  pagamentos.get((await linha(id)).pagamento_ref).status = 'approved';
  await pool.query(`UPDATE pedidos SET expira_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  falhar = 1;
  await pedidos.expirarPedidos();
  assert.equal((await linha(id)).status, 'aguardando_pagamento');
  await pedidos.expirarPedidos();
  assert.equal((await linha(id)).status, 'em_andamento');
});

test('estorno com dezenas de falhas não trava a fila dos outros', async () => {
  const { id } = (await pedir()).corpo;
  await pool.query(`UPDATE pedidos SET pagamento_status = 'estorno_pendente', estorno_tentativas = 60, estorno_proxima = now() - interval '1 day' WHERE id = $1`, [id]);
  await pedidos.processarEstornos();
  assert.equal((await linha(id)).pagamento_status, 'estornado');
});

test('mesma chave com outro pagamento é recusada em vez de devolver o pedido errado', async () => {
  assert.equal((await pedir({ chave: 'chave-troca' })).status, 201);
  assert.equal((await pedir({ chave: 'chave-troca', metodo: 'caixa' })).status, 409);
});

test('não troca nem desconecta a conta com Pix em aberto', async () => {
  await pedir();
  assert.equal((await dono('POST', `/painel/r/${rid}/mercadopago/desconectar`)).status, 409);
  await pool.query(`UPDATE restaurantes SET mp_usuario = '999' WHERE id = $1`, [rid]);
  const estado = new URL((await dono('GET', `/mercadopago/conectar/${rid}`)).destino).searchParams.get('state');
  assert.match((await dono('GET', `/mercadopago/retorno?code=abc&state=${estado}`)).destino, /mp=erro/);
  assert.equal((await uma('SELECT mp_usuario FROM restaurantes'))!.mp_usuario, '999');
});

test('dois envios ao mesmo tempo criam um pedido e um Pix só', async () => {
  const quantos = () => chamadas.filter((c) => c.rota === 'POST /v1/payments').length;
  // Atrasos diferentes, para o segundo chegar também no instante em que o Pix do primeiro acabou de ser criado.
  for (let k = 0; k < 40; k++) {
    const antes = quantos(), chave = `chave-dupla-${k}`;
    const [a, b] = await Promise.all([pedir({ chave }), new Promise((r) => setTimeout(r, k % 8)).then(() => pedir({ chave }))]);
    assert.deepEqual([a.status, b.status, a.corpo.id], [201, 201, b.corpo.id]);
    assert.equal(quantos(), antes + 1);
  }
});
