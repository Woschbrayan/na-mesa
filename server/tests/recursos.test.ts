import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { navegador, subir } from './apoio.ts';

process.env.DATABASE_URL = 'postgres://localhost/na_mesa_test_rec';
const { criarApp, tratarErros } = await import('../app.ts');
const { migrar, pool, uma } = await import('../db.ts');
const { caixaDeTeste } = await import('../email.ts');
const { dentroDoHorario } = await import('../horario.ts');
const { expirarPedidos, LIMITES } = await import('../pedidos.ts');
const { usuarioDoGoogle } = await import('../rotas-conta.ts');
const tetoReal = { ...LIMITES };
const semTeto = { ...LIMITES, abertosPorCliente: 999, abertosPorMesa: 999 };
Object.assign(LIMITES, semTeto); // estes testes reaproveitam o mesmo cliente; o teto tem teste próprio

const app = subir(criarApp().use(tratarErros));
const nav = () => navegador(() => app.base);
const dono = nav(), ana = nav(), garcom = nav();
let rid = '', slug = '', cat = '', mesaId = '', mesa = '', pastel = '', n = 0;
const grupos = [
  { id: 'g1', nome: 'Sabor', minimo: 1, maximo: 1, opcoes: [{ id: 'queijo', nome: 'Queijo', preco_centavos: 0, disponivel: true }, { id: 'camarao', nome: 'Camarão', preco_centavos: 600, disponivel: true }] },
  { id: 'g2', nome: 'Extras', minimo: 0, maximo: 2, opcoes: [{ id: 'vina', nome: 'Vinagrete', preco_centavos: 200, disponivel: true }, { id: 'pim', nome: 'Pimenta', preco_centavos: 0, disponivel: false }] },
];
const dadosPastel = () => ({ categoria_id: cat, nome: 'Pastel', descricao: '', preco_centavos: 1200, foto_url: null, setor: 'cozinha', alcoolico: false, minutos_preparo: 10, grupos });
const pedir = (opcoes: string[], totalEsperado: number, quem = ana) => quem('POST', '/pedidos', {
  mesa, metodo: 'pix', chave: `chave-rec-${n++}`, comTaxa: false, maiorDeIdade: false, totalEsperado, itens: [{ id: pastel, quantidade: 2, observacao: '', opcoes }] });

before(async () => {
  await migrar();
  await pool.query('TRUNCATE usuarios, restaurantes, clientes CASCADE');
  await dono('POST', '/painel/cadastro', { nome: 'Dona', email: 'dona@t.test', senha: 'senha-longa' });
  rid = (await dono('POST', '/painel/restaurantes', { nome: 'Quiosque', endereco: '' })).corpo.id;
  cat = (await dono('POST', `/painel/r/${rid}/categorias`, { nome: 'Tudo' })).corpo.id;
  const novo = await dono('POST', `/painel/r/${rid}/itens`, dadosPastel());
  assert.equal(novo.status, 201, JSON.stringify(novo.corpo));
  pastel = novo.corpo.id;
  await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Mesa', de: 1, ate: 1 });
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
  await dono('POST', `/painel/r/${rid}/equipe`, { nome: 'Garçom', email: 'g@t.test', senha: 'senha-longa' });
  await garcom('POST', '/painel/entrar', { email: 'g@t.test', senha: 'senha-longa' });
  ({ id: mesaId, token: mesa } = (await uma('SELECT id, token FROM mesas')) as any);
  slug = (await uma('SELECT slug FROM restaurantes'))!.slug;
  await ana('POST', '/cliente', { nome: 'Ana', telefone: '41999990001' });
});
after(async () => { app.fechar(); await pool.end(); });

test('adicionais: soma no preço, respeita mínimo, máximo, esgotado e opção inexistente', async () => {
  const ok = await pedir(['camarao', 'vina'], 4000);
  assert.equal(ok.status, 201, JSON.stringify(ok.corpo));
  const p = (await ana('GET', `/pedidos/${ok.corpo.id}`)).corpo;
  assert.deepEqual(p.itens[0].opcoes.map((o: any) => o.nome), ['Camarão', 'Vinagrete']);
  assert.equal((await pedir([], 2400)).status, 409);
  assert.equal((await pedir(['queijo', 'camarao'], 3600)).status, 409);
  assert.equal((await pedir(['queijo', 'pim'], 2400)).status, 409);
  assert.equal((await pedir(['queijo', 'inventada'], 2400)).status, 409);
  assert.equal((await pedir(['camarao'], 2400)).status, 409); // tentou pagar sem o adicional
});

test('garçom lança pedido, inclusive com a casa fechada, e o caixa registra quem recebeu', async () => {
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: false });
  const r = await garcom('POST', `/painel/r/${rid}/pedidos`, { mesa: mesaId, cliente: 'Seu João', metodo: 'caixa', chave: 'chave-garcom', comTaxa: false, maiorDeIdade: false, totalEsperado: 1200, itens: [{ id: pastel, quantidade: 1, observacao: '', opcoes: ['queijo'] }] });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  await garcom('POST', `/painel/r/${rid}/pedidos/${r.corpo.id}/receber`);
  const v = (await dono('GET', `/painel/r/${rid}/vendas?dias=1`)).corpo;
  assert.deepEqual(v.caixa, [{ nome: 'Garçom', pedidos: 1, total: 1200 }]);
  const fora = navegador(() => app.base);
  await fora('POST', '/painel/cadastro', { nome: 'Fora', email: 'f@t.test', senha: 'senha-longa' });
  const rid2 = (await fora('POST', '/painel/restaurantes', { nome: 'Outro', endereco: '' })).corpo.id;
  assert.equal((await fora('POST', `/painel/r/${rid2}/pedidos`, { mesa: mesaId, cliente: '', metodo: 'caixa', chave: 'chave-fora', comTaxa: false, maiorDeIdade: false, totalEsperado: 1200, itens: [{ id: pastel, quantidade: 1, observacao: '', opcoes: ['queijo'] }] })).status, 404);
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
});

/** Contar sem os pedidos dos testes anteriores, que reservariam unidades. */
async function semReserva(f: () => Promise<void>) {
  const ids = (await pool.query(`UPDATE preparos SET status = 'pronto' WHERE status = 'novo' RETURNING pedido_id, setor`)).rows;
  await f();
  for (const x of ids) await pool.query(`UPDATE preparos SET status = 'novo' WHERE pedido_id = $1 AND setor = $2`, [x.pedido_id, x.setor]);
}

test('estoque: não vende além do que tem, mesmo com pedidos simultâneos, e devolve o que não foi feito', async () => {
  const tem = async () => (await uma('SELECT estoque FROM itens WHERE id = $1', [pastel]))!.estoque;
  await semReserva(async () => {
  assert.equal((await garcom('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: 5 })).status, 200);
  });
  const juntos = await Promise.all([1, 2, 3, 4].map(() => pedir(['queijo'], 2400))); // 2 unidades cada
  assert.deepEqual(juntos.map((x) => x.status).sort(), [201, 201, 409, 409]);
  assert.equal(await tem(), 1);
  const [a, b] = juntos.filter((x) => x.status === 201).map((x) => x.corpo.id);
  await ana('POST', `/pedidos/${a}/cancelar`);
  assert.equal(await tem(), 3);
  await ana('POST', `/pedidos/${b}/simular-pagamento`);
  await garcom('POST', `/painel/r/${rid}/pedidos/${b}/preparo`, { setor: 'cozinha', status: 'preparando' });
  await garcom('POST', `/painel/r/${rid}/pedidos/${b}/cancelar`, { motivo: 'Caiu no chão' });
  assert.equal(await tem(), 3); // já estava sendo feito: não volta
  const { id } = (await pedir(['queijo'], 2400)).corpo;
  await pool.query(`UPDATE pedidos SET expira_em = now() - interval '1 minute' WHERE id = $1`, [id]);
  await expirarPedidos();
  assert.equal(await tem(), 3);
  await dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: 0 });
  const item = (await ana('GET', `/r/${slug}`)).corpo.itens[0];
  assert.deepEqual([item.disponivel, item.estoque], [false, null]);
  await dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: null });
});

test('criar e cancelar ao mesmo tempo não trava o banco nem perde a conta do estoque', async () => {
  const suco = (await dono('POST', `/painel/r/${rid}/itens`, { ...dadosPastel(), nome: 'Suco', setor: 'bar', grupos: [] })).corpo.id;
  await semReserva(async () => {
  for (const i of [pastel, suco]) await dono('POST', `/painel/r/${rid}/itens/${i}/estoque`, { estoque: 500 });
  });
  const status: number[] = [];
  await Promise.all(Array.from({ length: 30 }, async (_, k) => {
    const itens = [{ id: pastel, quantidade: 1, observacao: '', opcoes: ['queijo'] }, { id: suco, quantidade: 1, observacao: '', opcoes: [] }];
    if (k % 2) itens.reverse();
    const r = await ana('POST', '/pedidos', { mesa, metodo: 'pix', chave: `chave-est-${k}`, comTaxa: false, maiorDeIdade: false, totalEsperado: 2400, itens });
    status.push(r.status);
    if (r.status === 201) status.push((await garcom('POST', `/painel/r/${rid}/pedidos/${r.corpo.id}/cancelar`, { motivo: 'Teste de estresse' })).status);
  }));
  assert.deepEqual([...new Set(status)].sort(), [200, 201]);
  assert.deepEqual([(await uma('SELECT estoque FROM itens WHERE id = $1', [pastel]))!.estoque, (await uma('SELECT estoque FROM itens WHERE id = $1', [suco]))!.estoque], [500, 500]);
  await dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: null });
});

test('horário: dia fechado, virada da madrugada e bloqueio de pedido', async () => {
  const h = [null, null, null, null, null, { de: '18:00', ate: '02:00' }, { de: '10:00', ate: '22:00' }];
  const em = (iso: string) => dentroDoHorario(h, 'America/Sao_Paulo', new Date(iso));
  assert.equal(em('2026-12-18T17:59:00-03:00'), false); // sexta
  assert.equal(em('2026-12-18T23:00:00-03:00'), true);
  assert.equal(em('2026-12-19T01:59:00-03:00'), true); // madrugada de sábado ainda é sexta
  assert.equal(em('2026-12-19T02:00:00-03:00'), false);
  assert.equal(em('2026-12-20T12:00:00-03:00'), false); // domingo
  const sempre = Array(7).fill({ de: '00:00', ate: '00:00' });
  assert.equal(dentroDoHorario(sempre, 'America/Sao_Paulo', new Date('2026-12-20T03:00:00-03:00')), true); // 24 horas
  await pool.query('UPDATE restaurantes SET horarios = $1', [JSON.stringify([null, null, null, null, null, null, null])]);
  assert.equal((await pedir(['queijo'], 2400)).status, 409);
  assert.equal((await ana('GET', `/r/${slug}`)).corpo.restaurante.aberto, false);
  await pool.query('UPDATE restaurantes SET horarios = NULL');
});

test('avaliação só depois da entrega; CSV não deixa nome virar fórmula', async () => {
  await ana('POST', '/cliente', { nome: '=HYPERLINK("x")', telefone: '41999990001' });
  const { id } = (await pedir(['queijo'], 2400)).corpo;
  assert.equal((await ana('POST', `/pedidos/${id}/avaliar`, { nota: 5, comentario: '' })).status, 409);
  await ana('POST', `/pedidos/${id}/simular-pagamento`);
  for (const status of ['preparando', 'pronto', 'entregue']) await garcom('POST', `/painel/r/${rid}/pedidos/${id}/preparo`, { setor: 'cozinha', status });
  assert.equal((await ana('POST', `/pedidos/${id}/avaliar`, { nota: 5, comentario: 'Crocante' })).status, 200);
  assert.equal((await dono('GET', `/painel/r/${rid}/vendas?dias=1`)).corpo.notas[0].comentario, 'Crocante');
  const csv = await dono('GET', `/painel/r/${rid}/vendas.csv?dias=1`);
  assert.match(csv.corpo, /"'=HYPERLINK\(""x""\)"/);
  assert.equal((await garcom('GET', `/painel/r/${rid}/vendas.csv`)).status, 403);
});

test('recuperar senha: link de uso único, derruba sessões antigas e não revela quem tem conta', async () => {
  assert.equal((await nav()('POST', '/painel/esqueci', { email: 'ninguem@t.test' })).status, 200);
  assert.equal(caixaDeTeste.length, 0);
  await nav()('POST', '/painel/esqueci', { email: 'g@t.test' });
  const token = caixaDeTeste[0].texto.match(/#(\S+)/)![1];
  const novo = nav();
  assert.equal((await novo('POST', '/painel/nova-senha', { token, senha: 'outra-senha' })).status, 200);
  assert.equal((await novo('GET', '/painel/eu')).status, 200);
  assert.equal((await garcom('GET', '/painel/eu')).status, 401);
  assert.equal((await nav()('POST', '/painel/nova-senha', { token, senha: 'terceira-senha' })).status, 400);
});

test('Google assume conta não verificada e invalida a senha de quem cadastrou o e-mail alheio', async () => {
  const invasor = nav();
  await invasor('POST', '/painel/cadastro', { nome: 'Invasor', email: 'vitima@t.test', senha: 'senha-longa' });
  await usuarioDoGoogle('sub-1', 'vitima@t.test', 'Vítima');
  assert.equal((await invasor('GET', '/painel/eu')).status, 401);
  assert.equal((await invasor('POST', '/painel/entrar', { email: 'vitima@t.test', senha: 'senha-longa' })).status, 401);
  assert.equal((await nav()('GET', '/google/entrar')).status, 404); // sem configuração, nem existe
});

test('administração só para quem foi autorizado; suspender some com o restaurante', async () => {
  assert.equal((await dono('GET', '/admin')).status, 404);
  await pool.query(`UPDATE usuarios SET admin = true WHERE email = 'dona@t.test'`);
  assert.equal((await dono('GET', '/admin')).status, 200);
  await dono('POST', `/admin/restaurantes/${rid}`, { suspenso: true, comissao_bp: 300 });
  assert.equal((await ana('GET', `/r/${slug}`)).status, 404);
  assert.equal((await pedir(['queijo'], 2400)).status, 409);
  await dono('POST', `/admin/restaurantes/${rid}`, { suspenso: false, comissao_bp: 300 });
  const novoDono = nav();
  await novoDono('POST', '/painel/cadastro', { nome: 'Dono Novo', email: 'dononovo@t.test', senha: 'senha-longa' });
  assert.equal((await novoDono('GET', `/painel/r/${rid}/ajustes`)).status, 404);
  assert.equal((await novoDono('POST', `/admin/restaurantes/${rid}/dono`, { email: 'dononovo@t.test' })).status, 404);
  assert.equal((await dono('POST', `/admin/restaurantes/${rid}/dono`, { email: 'dononovo@t.test' })).status, 200);
  assert.equal((await novoDono('GET', `/painel/r/${rid}/ajustes`)).status, 200);
});

test('apagar meus dados: recusa com pedido aberto, depois remove nome e telefone', async () => {
  const bia = nav();
  await bia('POST', '/cliente', { nome: 'Beatriz', telefone: '41999990002' });
  const { id } = (await pedir(['queijo'], 2400, bia)).corpo;
  assert.equal((await bia('POST', '/cliente/apagar')).status, 409);
  await bia('POST', `/pedidos/${id}/cancelar`);
  assert.equal((await bia('POST', '/cliente/apagar')).status, 200);
  assert.equal((await bia('GET', '/cliente')).corpo, null);
  assert.equal((await uma(`SELECT count(*)::int AS n FROM clientes WHERE nome = 'Beatriz' OR telefone = '41999990002'`))!.n, 0);
  assert.equal((await uma('SELECT cliente_nome FROM pedidos WHERE id = $1', [id]))!.cliente_nome, 'Cliente removido');
});

test('sessão em uso se renova; planilha soma o mesmo que a tela, com o turno da madrugada no dia certo', async () => {
  await pool.query(`UPDATE sessoes SET expira_em = now() + interval '1 day'`);
  await dono('GET', '/painel/eu');
  assert.equal((await uma(`SELECT count(*)::int AS n FROM sessoes WHERE expira_em > now() + interval '29 days'`))!.n, 1);
  // Vendido às 2h da manhã conta no dia anterior.
  await pool.query(`UPDATE pedidos SET pago_em = date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo' - interval '5 hours') AT TIME ZONE 'America/Sao_Paulo' + interval '26 hours' WHERE id = (SELECT id FROM pedidos WHERE pagamento_status = 'pago' LIMIT 1)`);
  const tela = (await dono('GET', `/painel/r/${rid}/vendas?dias=1`)).corpo;
  assert.equal(tela.porDia.length, 1);
  assert.equal(tela.porHora.find((h: any) => h.hora === 2).pedidos, 1);
  assert.equal(tela.porHora.reduce((n: number, h: any) => n + h.pedidos, 0), tela.resumo.pedidos);
  const [topo, ...resto] = (await dono('GET', `/painel/r/${rid}/vendas.csv?dias=1`)).corpo.split('\r\n').map((l: string) => l.split('";"'));
  const col = topo.indexOf('Valor recebido');
  assert.equal(Math.round(resto.reduce((t: number, l: string[]) => t + Number(l[col].replace(',', '.')) * 100, 0)), tela.resumo.total);
});

test('chave repetida: pedido pago não engole um segundo igual, e pedido cancelado vira pedido novo', async () => {
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
  const mesaId = (await uma('SELECT id FROM mesas WHERE restaurante_id = $1 AND ativa LIMIT 1', [rid]))!.id;
  const lancar = () => dono('POST', `/painel/r/${rid}/pedidos`, { mesa: mesaId, cliente: 'Bia', metodo: 'caixa', chave: 'chave-perdida', comTaxa: false, maiorDeIdade: false, totalEsperado: 1200, itens: [{ id: pastel, quantidade: 1, observacao: '', opcoes: ['queijo'] }] });
  const r1 = await lancar();
  assert.equal(r1.status, 201, JSON.stringify(r1.corpo));
  const a = r1.corpo.id;
  assert.equal((await lancar()).corpo.id, a);
  await dono('POST', `/painel/r/${rid}/pedidos/${a}/cancelar`, { motivo: 'Desistiu' });
  const b = (await lancar()).corpo.id;
  assert.notEqual(b, a);
  await dono('POST', `/painel/r/${rid}/pedidos/${b}/receber`);
  assert.equal((await lancar()).status, 409);
});

test('recontar com pedido em aberto não infla o estoque', async () => {
  const tem = async () => (await uma('SELECT estoque FROM itens WHERE id = $1', [pastel]))!.estoque;
  const contar = (estoque: number | null) => dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque });
  const mesaId = (await uma('SELECT id FROM mesas WHERE restaurante_id = $1 AND ativa LIMIT 1', [rid]))!.id;
  await contar(null);
  const jaReservado = (await contar(100)).corpo.reservado;
  await contar(null);
  const { id } = (await dono('POST', `/painel/r/${rid}/pedidos`, { mesa: mesaId, cliente: '', metodo: 'caixa', chave: 'chave-reconta', comTaxa: false, maiorDeIdade: false, totalEsperado: 3600, itens: [{ id: pastel, quantidade: 3, observacao: '', opcoes: ['queijo'] }] })).corpo;
  assert.equal((await contar(100)).corpo.reservado, jaReservado + 3);
  assert.equal(await tem(), 97 - jaReservado);
  await dono('POST', `/painel/r/${rid}/pedidos/${id}/cancelar`, { motivo: 'Desistiu' });
  assert.equal(await tem(), 100 - jaReservado);
  await contar(null);
  assert.equal(await tem(), null); // sem limite não pode virar zero
});

test('sem pagar, ninguém prende o cardápio: teto por cliente e por mesa', async () => {
  await pool.query(`UPDATE pedidos SET status = 'expirado', finalizado_em = now() WHERE status = 'aguardando_pagamento'`);
  const pedirCom = async (quem: typeof dono) => (await pedir(['queijo'], 2400, quem)).status;
  const pessoa = async (k: number) => { const p = nav(); await p('POST', '/cliente', { nome: `Pessoa ${k}`, telefone: '41999990099' }); return p; };
  Object.assign(LIMITES, tetoReal);
  const um = await pessoa(0);
  assert.deepEqual([await pedirCom(um), await pedirCom(um), await pedirCom(um), await pedirCom(um)], [201, 201, 201, 429]);
  const outros: number[] = [];
  for (let k = 1; k <= 8; k++) outros.push(await pedirCom(await pessoa(k)));
  assert.deepEqual(outros, [201, 201, 201, 201, 201, 201, 201, 429]);
  assert.equal((await dono('GET', `/painel/r/${rid}/pedidos`)).corpo.pedidos.filter((p: any) => p.status === 'aguardando_pagamento').length, 10); // a equipe enxerga e pode cancelar
  Object.assign(LIMITES, semTeto);
});

test('contagem menor que o já pedido guarda a falta; chamar garçom logo após o atendimento não toca de novo', async () => {
  const estoque = async () => (await uma('SELECT estoque FROM itens WHERE id = $1', [pastel]))!.estoque;
  const { reservado } = (await dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: 1 })).corpo;
  assert.ok(reservado > 1);
  assert.equal(await estoque(), 1 - reservado);
  assert.equal((await ana('GET', `/r/${slug}`)).corpo.itens.find((i: any) => i.id === pastel).disponivel, false);
  await dono('POST', `/painel/r/${rid}/itens/${pastel}/estoque`, { estoque: null });
  const abertos = async () => (await uma('SELECT count(*)::int AS n FROM chamados WHERE atendido_em IS NULL'))!.n;
  await ana('POST', '/chamados', { mesa });
  assert.equal(await abertos(), 1);
  await pool.query('UPDATE chamados SET atendido_em = now()');
  assert.equal((await ana('POST', '/chamados', { mesa })).status, 429); // avisa o cliente em vez de fingir que chamou
  assert.equal(await abertos(), 0);
});

test('pausar a cozinha tira a comida do ar e deixa o bar vendendo', async () => {
  await pool.query(`UPDATE pedidos SET status = 'expirado', finalizado_em = now() WHERE status = 'aguardando_pagamento'`);
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true, pausado: 'cozinha' });
  const c = (await ana('GET', `/r/${slug}`)).corpo;
  assert.equal(c.restaurante.setor_pausado, 'cozinha');
  assert.equal((await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true, pausado: 'bar' })).status, 409); // não religa a cozinha
  const r = await pedir(['queijo'], 2400);
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /cozinha/);
  const suco = (await uma(`SELECT id, preco_centavos FROM itens WHERE nome = 'Suco' AND restaurante_id = $1`, [rid]))!;
  await dono('POST', `/painel/r/${rid}/itens/${suco.id}/estoque`, { estoque: null });
  assert.equal((await ana('POST', '/pedidos', { mesa, metodo: 'pix', chave: 'chave-so-bar', comTaxa: false, maiorDeIdade: false, totalEsperado: suco.preco_centavos, itens: [{ id: suco.id, quantidade: 1, observacao: '', opcoes: [] }] })).status, 201);
  await dono('POST', `/painel/r/${rid}/aberto`, { aberto: true });
  assert.equal((await pedir(['queijo'], 2400)).status, 201);
});

test('mudar de mesa enquanto a equipe cancela não trava o banco', async () => {
  await dono('POST', `/painel/r/${rid}/mesas`, { tipo: 'Rede', de: 1, ate: 2 });
  const redes = (await pool.query(`SELECT token FROM mesas WHERE restaurante_id = $1 AND nome LIKE 'Rede %'`, [rid])).rows.map((m) => m.token);
  const status: number[] = [];
  for (let volta = 0; volta < 8; volta++) {
    const ids = await Promise.all([1, 2, 3, 4].map(async () => (await pedir(['queijo'], 2400)).corpo.id));
    status.push(...(await Promise.all([
      ...ids.map((i) => dono('POST', `/painel/r/${rid}/pedidos/${i}/cancelar`, { motivo: 'Teste de corrida' })),
      ...[0, 1, 0, 1].map((k) => ana('POST', '/mudar-de-mesa', { mesa: redes[k] })),
    ])).map((r) => r.status));
  }
  assert.deepEqual([...new Set(status)], [200]);
});
