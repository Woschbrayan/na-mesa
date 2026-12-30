import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { PIX_EM_ABERTO } from './provedores/tipos.ts';
import { z } from 'zod';
import { assinar, avisar, criarSenha, Erro, novoToken } from './comum.ts';
import { cadastroAberto, pagamento, teste, urlPublica } from './config.ts';
import { abrirConversa, anexo, antesDe, avisarDigitando, enviarMensagem, fotoDaMensagem, lerConversa, listarConversas, marcarLida, silenciar, type Conversa } from './conversas.ts';
import { linhas, transacao, uma } from './db.ts';
import { dentroDoHorario } from './horario.ts';
import { modoSimulado, pixLigado } from './pagamentos.ts';
import { auditar, buscarPedidos, cancelar, confirmarPagamento, criarPedido, LIMITES, mudarPreparo, type Grupo } from './pedidos.ts';
import { credenciais, nomePessoa } from './rotas-conta.ts';
import { usuarioAtual } from './sessoes.ts';

export const PASTA_FOTOS = process.env.PASTA_FOTOS || fileURLToPath(new URL('../uploads/', import.meta.url));
mkdirSync(PASTA_FOTOS, { recursive: true });

export const painel = Router();
painel.get('/eu', async (req, res) => {
  const u = await usuarioAtual(req);
  res.json({ nome: u.nome, email: u.email, admin: u.admin, restaurantes: await linhas(
    `SELECT r.id, r.nome, r.slug, m.papel FROM membros m JOIN restaurantes r ON r.id = m.restaurante_id
     WHERE m.usuario_id = $1 ORDER BY r.nome`, [u.id]) });
});

const slugDe = (nome: string) =>
  nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'restaurante';

// A mesma lista está na migração 009 e em src/tipos.ts.
const tipoDeCasa = z.enum(['restaurante', 'bar', 'quiosque', 'lanchonete', 'pizzaria', 'cafeteria', 'japones', 'doceria']);
painel.post('/restaurantes', async (req, res) => {
  const u = await usuarioAtual(req);
  const d = z.object({ nome: z.string().trim().min(2, 'Informe o nome do restaurante.').max(80), endereco: z.string().trim().max(200), tipo: tipoDeCasa.default('restaurante') }).parse(req.body);
  if (!cadastroAberto && !u.admin) throw new Erro(403, 'O cadastro de restaurantes está fechado por enquanto. Fale com a gente.');
  if (!u.admin && (await uma(`SELECT count(*)::int AS n FROM membros WHERE usuario_id = $1 AND papel = 'dono'`, [u.id]))!.n >= 10)
    throw new Erro(409, 'Cada conta pode ter até 10 restaurantes.');
  const r = await transacao(async (con) => {
    const base = slugDe(d.nome);
    const slug = (await uma('SELECT 1 FROM restaurantes WHERE slug = $1', [base], con)) ? `${base}-${novoToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}` : base;
    const r = (await uma('INSERT INTO restaurantes (slug, nome, endereco, tipo) VALUES ($1,$2,$3,$4) RETURNING id', [slug, d.nome, d.endereco, d.tipo], con))!;
    await con.query(`INSERT INTO membros VALUES ($1, $2, 'dono')`, [r.id, u.id]);
    return r;
  });
  res.status(201).json(r);
});

// Daqui para baixo tudo é de UM restaurante, e só entra quem faz parte dele.
const r = Router({ mergeParams: true });
painel.use('/r/:rid', async (req, res, next) => {
  const u = await usuarioAtual(req);
  const rid = z.uuid().parse(req.params.rid);
  const m = await uma('SELECT papel FROM membros WHERE restaurante_id = $1 AND usuario_id = $2', [rid, u.id]);
  if (!m) throw new Erro(404, 'Restaurante não encontrado.');
  Object.assign(res.locals, { uid: u.id, rid, papel: m.papel });
  next();
}, r);
const soDono = (_req: Request, res: Response, next: () => void) => {
  if (res.locals.papel !== 'dono') throw new Erro(403, 'Só o dono do restaurante pode fazer isso.');
  next();
};
const id = (req: Request) => z.uuid().parse(req.params.id);
const achou = (x: unknown) => { if (!x) throw new Erro(404, 'Não encontrado.'); };

r.get('/eventos', (req, res) => assinar(`r:${res.locals.rid}`, req, res));

const mesasDe = (rid: string) => linhas(`SELECT id, nome, token FROM mesas WHERE restaurante_id = $1 AND ativa ORDER BY regexp_replace(nome, '\\d+', '', 'g'), nullif(regexp_replace(nome, '\\D', '', 'g'), '')::bigint NULLS FIRST`, [rid]);

// Operação (dono e equipe)
r.get('/pedidos', async (_req, res) => {
  const { rid } = res.locals;
  const [pedidos, chamados, rest] = await Promise.all([
    buscarPedidos(`p.restaurante_id = $1 AND (p.status = 'em_andamento' OR (p.status = 'aguardando_pagamento' AND (p.metodo = 'caixa' OR p.lancado_por IS NOT NULL
      OR (SELECT count(*) FROM pedidos x WHERE x.restaurante_id = $1 AND x.mesa_id = p.mesa_id AND x.status = 'aguardando_pagamento' AND x.lancado_por IS NULL) >= ${LIMITES.abertosPorMesa}))) ORDER BY coalesce(p.pago_em, p.criado_em)`, [rid]),
    linhas(`SELECT c.id, c.criado_em, m.nome AS mesa FROM chamados c JOIN mesas m ON m.id = c.mesa_id
            WHERE c.restaurante_id = $1 AND c.atendido_em IS NULL ORDER BY c.criado_em`, [rid]),
    uma(`SELECT aberto, setor_pausado, suspenso, horarios, fuso, mp_acesso_cifrado, aceita_caixa,
           EXISTS (SELECT 1 FROM itens WHERE restaurante_id = r.id AND NOT arquivado) AS tem_itens,
           EXISTS (SELECT 1 FROM mesas WHERE restaurante_id = r.id AND ativa) AS tem_mesas FROM restaurantes r WHERE id = $1`, [rid]),
  ]);
  const r = rest!;
  res.json({ pedidos, chamados, aberto: r.aberto, pausado: r.setor_pausado, suspenso: r.suspenso, noHorario: dentroDoHorario(r.horarios, r.fuso),
    falta: { itens: !r.tem_itens, mesas: !r.tem_mesas, pagamento: !pixLigado(r as any) && !r.aceita_caixa } });
});
// Garçom lança o pedido de quem não quer usar o celular. Segue a mesma fila e a mesma regra de pagamento.
r.get('/lancar', async (_req, res) => {
  const { rid } = res.locals;
  const rest = await uma('SELECT taxa_servico_pct, mp_acesso_cifrado FROM restaurantes WHERE id = $1', [rid]);
  res.json({
    taxa_servico_pct: rest!.taxa_servico_pct, pix: pixLigado(rest as any), mesas: (await mesasDe(rid)).map(({ id, nome }) => ({ id, nome })),
    categorias: await linhas('SELECT id, nome FROM categorias WHERE restaurante_id = $1 ORDER BY ordem, nome', [rid]),
    itens: await linhas('SELECT *, (disponivel AND coalesce(estoque, 1) > 0 AND setor IS DISTINCT FROM (SELECT setor_pausado FROM restaurantes WHERE id = $1)) AS disponivel FROM itens WHERE restaurante_id = $1 AND NOT arquivado ORDER BY ordem, criado_em', [rid]),
  });
});
r.post('/pedidos', async (req, res) => {
  const d = z.object({
    mesa: z.uuid('Escolha a mesa.'), cliente: z.string().trim().max(60), metodo: z.enum(['pix', 'caixa']), chave: z.string().min(8).max(80),
    comTaxa: z.boolean(), maiorDeIdade: z.boolean(), totalEsperado: z.int(),
    itens: z.array(z.object({ id: z.uuid(), quantidade: z.int().min(1).max(50), observacao: z.string().trim().max(140), opcoes: z.array(z.string().max(40)).max(30) })).min(1, 'Escolha pelo menos um item.').max(40),
  }).parse(req.body);
  const id = await criarPedido({ usuarioId: res.locals.uid, nome: d.cliente || 'Sem nome' }, { ...d, mesa: { id: d.mesa, restauranteId: res.locals.rid } });
  res.status(201).json({ id });
});
r.get('/pedidos/:id', async (req, res) => {
  const [p] = await buscarPedidos('p.id = $1 AND p.restaurante_id = $2', [id(req), res.locals.rid]);
  if (!p) throw new Erro(404, 'Pedido não encontrado.');
  const pagar = p.status === 'aguardando_pagamento' && p.pix_copia_cola;
  res.json({ ...p, simulado: modoSimulado, pix_qr: pagar ? await QRCode.toString(p.pix_copia_cola, { type: 'svg', margin: 1 }) : null });
});
r.post('/pedidos/:id/simular-pagamento', async (req, res) => {
  const p = await pedidoDaqui(req, res);
  if (!modoSimulado || p.metodo !== 'pix') throw new Erro(404, 'Não encontrado.');
  if (p.status !== 'aguardando_pagamento' && p.pagamento_status !== 'pago') throw new Erro(409, 'Este pedido não está mais aguardando pagamento.');
  await confirmarPagamento(p.id);
  res.json({ ok: true });
});
async function pedidoDaqui(req: Request, res: Response) {
  const p = await uma('SELECT id, metodo, status, pagamento_status FROM pedidos WHERE id = $1 AND restaurante_id = $2', [id(req), res.locals.rid]);
  if (!p) throw new Erro(404, 'Pedido não encontrado.');
  return p;
}
r.post('/pedidos/:id/preparo', async (req, res) => {
  const d = z.object({ setor: z.enum(['cozinha', 'bar']), status: z.enum(['novo', 'preparando', 'pronto', 'entregue']) }).parse(req.body);
  await mudarPreparo((await pedidoDaqui(req, res)).id, d.setor, d.status, res.locals.uid);
  res.json({ ok: true });
});
r.post('/pedidos/:id/receber', async (req, res) => {
  const p = await pedidoDaqui(req, res);
  if (p.metodo !== 'caixa') throw new Erro(409, 'Pix é confirmado automaticamente.');
  await confirmarPagamento(p.id, { recebidoPor: res.locals.uid });
  res.json({ ok: true });
});
r.post('/pedidos/:id/cancelar', async (req, res) => {
  const { motivo } = z.object({ motivo: z.string().trim().min(3, 'Escreva o motivo.').max(200) }).parse(req.body);
  await cancelar((await pedidoDaqui(req, res)).id, motivo, res.locals.uid);
  res.json({ ok: true });
});
r.post('/chamados/:id/atender', async (req, res) => {
  await uma('UPDATE chamados SET atendido_em = now() WHERE id = $1 AND restaurante_id = $2', [id(req), res.locals.rid]);
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true });
});
r.post('/aberto', async (req, res) => {
  const { aberto, pausado } = z.object({ aberto: z.boolean(), pausado: z.enum(['cozinha', 'bar']).nullable().default(null) }).parse(req.body);
  // Pausar o bar com a cozinha já parada não pode religar a cozinha.
  if (pausado && await uma('SELECT 1 FROM restaurantes WHERE id = $1 AND aberto AND setor_pausado <> $2', [res.locals.rid, pausado]))
    throw new Erro(409, `${pausado === 'bar' ? 'A cozinha já está pausada' : 'O bar já está pausado'}. Para parar os dois, use "Fechar tudo".`);
  await auditar(res.locals.rid, res.locals.uid, !aberto ? 'Parou de receber pedidos' : pausado ? `Pausou ${pausado === 'bar' ? 'o bar' : 'a cozinha'}` : 'Abriu para pedidos');
  await uma('UPDATE restaurantes SET aberto = $2, setor_pausado = $3 WHERE id = $1', [res.locals.rid, aberto, pausado]);
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true });
});

// Conversas com os clientes (dono e equipe)
async function conversaDaqui(req: Request, res: Response) {
  const c = await uma<Conversa>('SELECT id, restaurante_id, cliente_id FROM conversas WHERE id = $1 AND restaurante_id = $2', [id(req), res.locals.rid]);
  if (!c) throw new Erro(404, 'Conversa não encontrada.');
  return c;
}
r.get('/conversas', async (req, res) => { res.json(await listarConversas(res.locals.rid, z.string().trim().max(60).default('').parse(req.query.busca))); });
r.post('/pedidos/:id/conversa', async (req, res) => {
  const p = await uma('SELECT cliente_id, mesa_id FROM pedidos WHERE id = $1 AND restaurante_id = $2', [id(req), res.locals.rid]);
  if (!p) throw new Erro(404, 'Pedido não encontrado.');
  if (!p.cliente_id) throw new Erro(409, 'Este pedido foi lançado pela equipe. O cliente não tem conversa.');
  res.json({ id: (await abrirConversa(res.locals.rid, p.cliente_id, p.mesa_id)).id });
});
r.get('/conversas/:id', async (req, res) => {
  const c = await conversaDaqui(req, res), antes = antesDe(req);
  const [conversa, cliente, pedidos] = await Promise.all([lerConversa(c, 'equipe', antes),
    uma('SELECT cl.nome, cl.telefone, m.nome AS mesa FROM clientes cl JOIN conversas c ON c.id = $2 LEFT JOIN mesas m ON m.id = c.mesa_id WHERE cl.id = $1', [c.cliente_id, c.id]),
    antes ? [] : buscarPedidos(`p.cliente_id = $1 AND p.restaurante_id = $2 AND p.criado_em > now() - interval '1 day' ORDER BY p.criado_em DESC LIMIT 5`, [c.cliente_id, res.locals.rid])]);
  res.json({ ...conversa, cliente, pedidos });
});
r.post('/conversas/:id', anexo, async (req, res) => { res.status(201).json(await enviarMensagem(await conversaDaqui(req, res), 'equipe', req, res.locals.uid)); });
r.post('/conversas/:id/lida', async (req, res) => { res.json(await marcarLida(await conversaDaqui(req, res), 'equipe', req.body)); });
r.post('/conversas/:id/silenciar', async (req, res) => {
  const c = await conversaDaqui(req, res);
  const feito = await silenciar(c, req.body);
  await auditar(res.locals.rid, res.locals.uid, req.body.silenciada ? 'Silenciou um cliente no chat' : 'Reabriu a conversa com um cliente');
  res.json(feito);
});
r.post('/conversas/:id/digitando', async (req, res) => { avisarDigitando(await conversaDaqui(req, res), 'equipe'); res.json({ ok: true }); });
r.get('/conversas/:id/fotos/:foto', async (req, res) => {
  res.type('image/webp').set('Cache-Control', 'private, max-age=86400').send(await fotoDaMensagem(await conversaDaqui(req, res), req.params.foto));
});

// Cardápio
r.get('/cardapio', async (_req, res) => {
  const { rid } = res.locals;
  res.json({
    categorias: await linhas('SELECT id, nome FROM categorias WHERE restaurante_id = $1 ORDER BY ordem, nome', [rid]),
    itens: await linhas('SELECT * FROM itens WHERE restaurante_id = $1 AND NOT arquivado ORDER BY ordem, criado_em', [rid]),
  });
});
r.post('/itens/:id/disponivel', async (req, res) => {
  const { disponivel } = z.object({ disponivel: z.boolean() }).parse(req.body);
  achou(await uma('UPDATE itens SET disponivel = $3 WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid, disponivel]));
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true });
});
// Contagem do dia. null volta a vender sem limite.
r.post('/itens/:id/estoque', async (req, res) => {
  const { estoque } = z.object({ estoque: z.int('Informe a quantidade.').min(0).max(9999).nullable() }).parse(req.body);
  const { i, reservado } = await transacao(async (con) => {
    // Mesma ordem de travas de criar pedido: restaurante, depois item.
    await con.query('SELECT 1 FROM restaurantes WHERE id = $1 FOR UPDATE', [res.locals.rid]);
    achou(await uma('SELECT 1 FROM itens WHERE id = $1 AND restaurante_id = $2 FOR UPDATE', [id(req), res.locals.rid], con));
    // O que já foi pedido e ainda não começou está na prateleira, mas tem dono: sai da contagem agora e volta se for cancelado.
    const { reservado } = estoque === null ? { reservado: 0 } : (await uma(
      `WITH abertos AS (UPDATE pedido_itens pi SET contado = true FROM pedidos p, preparos pr
         WHERE p.id = pi.pedido_id AND pr.pedido_id = p.id AND pr.setor = pi.setor AND pi.item_id = $1 AND pr.status = 'novo'
           AND p.status IN ('aguardando_pagamento', 'em_andamento') RETURNING pi.quantidade)
       SELECT coalesce(sum(quantidade), 0)::int AS reservado FROM abertos`, [id(req)], con))! as { reservado: number };
    const i = await uma('UPDATE itens SET estoque = $2 WHERE id = $1 RETURNING nome', [id(req), estoque === null ? null : estoque - reservado], con);
    return { i, reservado };
  });
  await auditar(res.locals.rid, res.locals.uid, estoque === null ? `Parou de contar ${i!.nome}` : `Contou ${estoque} de ${i!.nome}${reservado ? `, ${reservado} já em pedidos` : ''}`);
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true, reservado });
});
const nomeCat = z.object({ nome: z.string().trim().min(2, 'Informe o nome da categoria.').max(40) });
r.post('/categorias', soDono, async (req, res) => {
  const { nome } = nomeCat.parse(req.body);
  res.status(201).json(await uma(
    `INSERT INTO categorias (restaurante_id, nome, ordem)
     SELECT $1, $2, coalesce(max(ordem), 0) + 1 FROM categorias WHERE restaurante_id = $1 RETURNING id`, [res.locals.rid, nome]));
});
r.put('/categorias/:id', soDono, async (req, res) => {
  achou(await uma('UPDATE categorias SET nome = $3 WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid, nomeCat.parse(req.body).nome]));
  res.json({ ok: true });
});
// Recebe a lista na ordem nova. Ids de outro restaurante são ignorados pelo filtro.
r.post('/ordem', soDono, async (req, res) => {
  const d = z.object({ tipo: z.enum(['categorias', 'itens']), ids: z.array(z.uuid()).max(500) }).parse(req.body);
  await transacao(async (con) => {
    await con.query('SELECT 1 FROM restaurantes WHERE id = $1 FOR UPDATE', [res.locals.rid]);
    await con.query(`SELECT 1 FROM ${d.tipo} WHERE restaurante_id = $1 ORDER BY id FOR UPDATE`, [res.locals.rid]);
    await con.query(`UPDATE ${d.tipo} t SET ordem = n.ordem FROM unnest($2::uuid[]) WITH ORDINALITY AS n(id, ordem) WHERE t.id = n.id AND t.restaurante_id = $1`, [res.locals.rid, d.ids]);
  });
  res.json({ ok: true });
});
r.delete('/categorias/:id', soDono, async (req, res) => {
  const cat = id(req);
  if (await uma('SELECT 1 FROM itens WHERE categoria_id = $1 AND NOT arquivado LIMIT 1', [cat]))
    throw new Erro(409, 'Mova ou remova os itens desta categoria antes de excluir.');
  if (await uma('SELECT 1 FROM itens WHERE categoria_id = $1 LIMIT 1', [cat]))
    throw new Erro(409, 'Esta categoria tem itens antigos ligados a vendas e não pode ser excluída.');
  achou(await uma('DELETE FROM categorias WHERE id = $1 AND restaurante_id = $2 RETURNING id', [cat, res.locals.rid]));
  res.json({ ok: true });
});
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fotoUrl = z.string().regex(/^\/(fotos|demo)\/[\w-]+\.(webp|svg)$/).nullable();
const grupo = z.object({
  id: z.string().min(1).max(40), nome: z.string().trim().min(2, 'Dê um nome para cada grupo de opções.').max(40),
  minimo: z.int().min(0).max(20), maximo: z.int().min(1).max(20),
  opcoes: z.array(z.object({
    id: z.string().min(1).max(40), nome: z.string().trim().min(1, 'Dê um nome para cada opção.').max(40),
    preco_centavos: z.int('Confira o preço das opções.').min(0).max(100_000), disponivel: z.boolean(),
  })).min(1, 'Cada grupo precisa de pelo menos uma opção.').max(30),
}).refine((g) => g.minimo <= g.maximo && g.maximo <= g.opcoes.length, 'Em cada grupo, o máximo de escolhas não pode passar do número de opções.');
const dadosItem = z.object({
  grupos: z.array(grupo).max(10).refine((gs) => { const ids = gs.flatMap((g) => g.opcoes.map((o) => o.id)); return new Set(ids).size === ids.length; }, 'Opções repetidas.').default([]),
  categoria_id: z.uuid('Escolha uma categoria.'),
  nome: z.string().trim().min(2, 'Informe o nome do item.').max(80),
  descricao: z.string().trim().max(300),
  preco_centavos: z.int('Informe o preço.').min(1, 'Informe o preço.').max(1_000_000),
  foto_url: fotoUrl,
  setor: z.enum(['cozinha', 'bar']),
  alcoolico: z.boolean(),
  minutos_preparo: z.int().min(1).max(180),
});
const colunas = Object.keys(dadosItem.shape) as (keyof z.infer<typeof dadosItem>)[];
const valor = (d: z.infer<typeof dadosItem>, c: keyof typeof d) => (c === 'grupos' ? JSON.stringify(d.grupos satisfies Grupo[]) : d[c]);
r.post('/itens', soDono, async (req, res) => {
  const d = dadosItem.parse(req.body);
  achou(await uma('SELECT 1 FROM categorias WHERE id = $1 AND restaurante_id = $2', [d.categoria_id, res.locals.rid]));
  res.status(201).json(await uma(
    `INSERT INTO itens (restaurante_id, ordem, ${colunas.join(', ')}) VALUES ($1, 9999, ${colunas.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`,
    [res.locals.rid, ...colunas.map((c) => valor(d, c))]));
});
r.put('/itens/:id', soDono, async (req, res) => {
  const d = dadosItem.parse(req.body);
  achou(await uma('SELECT 1 FROM categorias WHERE id = $1 AND restaurante_id = $2', [d.categoria_id, res.locals.rid]));
  const antes = await uma('SELECT nome, preco_centavos FROM itens WHERE id = $1 AND restaurante_id = $2', [id(req), res.locals.rid]);
  if (antes && antes.preco_centavos !== d.preco_centavos)
    await auditar(res.locals.rid, res.locals.uid, `Mudou o preço de ${antes.nome}: de ${brl(antes.preco_centavos)} para ${brl(d.preco_centavos)}`);
  achou(await uma(
    `UPDATE itens SET ${colunas.map((c, i) => `${c} = $${i + 3}`).join(', ')} WHERE id = $1 AND restaurante_id = $2 RETURNING id`,
    [id(req), res.locals.rid, ...colunas.map((c) => valor(d, c))]));
  res.json({ ok: true });
});
// Só a foto: quem está fotografando o cardápio não regrava preço que outra pessoa acabou de mudar.
r.post('/itens/:id/foto', soDono, async (req, res) => {
  const { foto_url } = z.object({ foto_url: fotoUrl }).parse(req.body);
  achou(await uma('UPDATE itens SET foto_url = $3 WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid, foto_url]));
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true });
});
// Cardápio colado de uma vez. Categoria com o mesmo nome é reaproveitada; tudo entra ou nada entra.
const importacao = z.object({ categorias: z.array(z.object({
  nome: z.string().trim().min(2, 'Cada categoria precisa de um nome.').max(40),
  itens: z.array(dadosItem.pick({ nome: true, descricao: true, preco_centavos: true, setor: true, alcoolico: true })).min(1).max(200),
})).min(1, 'Nenhum item para importar.').max(40) });
r.post('/cardapio/importar', soDono, async (req, res) => {
  const { categorias } = importacao.parse(req.body);
  const { rid, uid } = res.locals;
  const n = await transacao(async (con) => {
    await con.query('SELECT 1 FROM restaurantes WHERE id = $1 FOR UPDATE', [rid]);
    let n = 0;
    for (const c of categorias) {
      const cat = await uma('SELECT id FROM categorias WHERE restaurante_id = $1 AND lower(nome) = lower($2)', [rid, c.nome], con)
        ?? await uma('INSERT INTO categorias (restaurante_id, nome, ordem) SELECT $1, $2, coalesce(max(ordem), 0) + 1 FROM categorias WHERE restaurante_id = $1 RETURNING id', [rid, c.nome], con);
      for (const i of c.itens) {
        // Reenvio com sinal ruim, ou o mesmo texto colado duas vezes, não duplica o cardápio.
        if (await uma('SELECT 1 FROM itens WHERE categoria_id = $1 AND lower(nome) = lower($2) AND preco_centavos = $3 AND NOT arquivado', [cat!.id, i.nome, i.preco_centavos], con)) continue;
        await con.query(`INSERT INTO itens (restaurante_id, categoria_id, nome, descricao, preco_centavos, setor, alcoolico, minutos_preparo, ordem) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [rid, cat!.id, i.nome, i.descricao, i.preco_centavos, i.setor, i.alcoolico, i.setor === 'bar' ? 5 : 15, 10_000 + n++]);
      }
    }
    await auditar(rid, uid, `Colou o cardápio: ${n} itens`, con);
    return n;
  });
  avisar(`r:${rid}`);
  res.status(201).json({ itens: n });
});
r.delete('/itens/:id', soDono, async (req, res) => {
  // Arquiva em vez de apagar: o histórico de vendas continua íntegro.
  achou(await uma('UPDATE itens SET arquivado = true WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid]));
  res.json({ ok: true });
});
const envio = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const limiteFotos = rateLimit({ windowMs: 60 * 60_000, limit: 150, skip: () => teste, keyGenerator: (_req, res) => res.locals.rid, message: { erro: 'Muitas fotos em pouco tempo. Continue daqui a uma hora.' } });
r.post('/fotos', soDono, limiteFotos, envio.single('foto'), async (req, res) => {
  if (!req.file) throw new Erro(400, 'Escolha uma foto.');
  const nome = `${randomUUID()}.webp`;
  try {
    // Regrava a imagem: reduz o peso para o 4G da praia e elimina dados ocultos (GPS) do arquivo.
    await sharp(req.file.buffer).rotate().resize(1200, 900, { fit: 'cover' }).webp({ quality: 78 }).toFile(join(PASTA_FOTOS, nome));
  } catch {
    throw new Erro(400, 'Não consegui ler esta imagem. Use JPG, PNG ou WebP.');
  }
  res.status(201).json({ url: `/fotos/${nome}` });
});

// Mesas e QR Codes
r.get('/mesas', soDono, async (_req, res) => {
  const mesas = await mesasDe(res.locals.rid);
  res.json(await Promise.all(mesas.map(async ({ token, ...m }) => {
    const url = `${urlPublica()}/m/${token}`;
    return { ...m, url, qr: await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) };
  })));
});
r.post('/mesas', soDono, async (req, res) => {
  const d = z.object({ tipo: z.string().trim().min(2, 'Informe o tipo.').max(20).regex(/^\D+$/, 'O tipo não pode ter números.'), de: z.int().min(1).max(999), ate: z.int().min(1).max(999) })
    .refine((d) => d.ate >= d.de && d.ate - d.de < 100, 'Crie no máximo 100 por vez, do menor para o maior.').parse(req.body);
  // Conta o que de fato mudou: repetir um lugar que já existe não pode dizer "criado".
  const conta = { criados: 0, reativados: 0, jaExistiam: 0 };
  await transacao(async (con) => {
    for (let n = d.de; n <= d.ate; n++) {
      const antes = await uma('SELECT ativa FROM mesas WHERE restaurante_id = $1 AND nome = $2', [res.locals.rid, `${d.tipo} ${n}`], con);
      if (antes?.ativa) { conta.jaExistiam++; continue; }
      await con.query(`INSERT INTO mesas (restaurante_id, nome, token) VALUES ($1,$2,$3)
        ON CONFLICT (restaurante_id, nome) DO UPDATE SET ativa = true, token = excluded.token`,
        [res.locals.rid, `${d.tipo} ${n}`, novoToken(9)]);
      conta[antes ? 'reativados' : 'criados']++;
    }
  });
  res.status(201).json(conta);
});
r.post('/mesas/:id/novo-qr', soDono, async (req, res) => {
  achou(await uma('UPDATE mesas SET token = $3 WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid, novoToken(9)]));
  res.json({ ok: true });
});
r.delete('/mesas/:id', soDono, async (req, res) => {
  achou(await uma('UPDATE mesas SET ativa = false WHERE id = $1 AND restaurante_id = $2 RETURNING id', [id(req), res.locals.rid]));
  res.json({ ok: true });
});

// Vendas
// O dia de trabalho vira às 5h: quem fecha à 1h da manhã vê o turno inteiro em "Hoje".
const dia = (quando: string) => `((${quando}) AT TIME ZONE 'America/Sao_Paulo' - interval '5 hours')::date`;
r.get('/vendas', soDono, async (req, res) => {
  const { rid } = res.locals;
  const dias = z.coerce.number().int().min(1).max(90).parse(req.query.dias ?? 1);
  const periodo = `p.restaurante_id = $1 AND p.pagamento_status = 'pago' AND ${dia('p.pago_em')} > ${dia('now()')} - $2::int`;
  const [resumo, porDia, itens, ultimos, funil, caixa, notas, porHora] = await Promise.all([
    uma(`SELECT count(*)::int AS pedidos, coalesce(sum(total_centavos), 0)::int AS total, coalesce(sum(taxa_centavos), 0)::int AS taxa,
           coalesce(sum(total_centavos) FILTER (WHERE metodo = 'pix'), 0)::int AS pix,
           coalesce(sum(total_centavos) FILTER (WHERE metodo = 'caixa'), 0)::int AS caixa,
           (extract(epoch FROM avg(finalizado_em - pago_em) FILTER (WHERE status = 'entregue')) / 60)::int AS minutos
         FROM pedidos p WHERE ${periodo}`, [rid, dias]),
    linhas(`SELECT to_char(${dia('pago_em')}, 'DD/MM') AS dia, count(*)::int AS pedidos, sum(total_centavos)::int AS total
            FROM pedidos p WHERE ${periodo} GROUP BY ${dia('pago_em')}, 1 ORDER BY ${dia('pago_em')} DESC`, [rid, dias]),
    linhas(`SELECT i.nome, sum(i.quantidade)::int AS quantidade, sum(i.quantidade * i.preco_centavos)::int AS total
            FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id WHERE ${periodo} GROUP BY i.item_id, i.nome ORDER BY 2 DESC LIMIT 10`, [rid, dias]),
    buscarPedidos(`p.restaurante_id = $1 AND p.finalizado_em IS NOT NULL ORDER BY p.finalizado_em DESC LIMIT 30`, [rid]),
    uma(`SELECT coalesce((SELECT sum(aberturas) FROM visitas WHERE restaurante_id = $1 AND dia > ${dia('now()')} - $2::int), 0)::int AS abriram,
           count(*)::int AS pediram, count(*) FILTER (WHERE pago_em IS NOT NULL)::int AS pagaram
         FROM pedidos WHERE restaurante_id = $1 AND lancado_por IS NULL AND ${dia('criado_em')} > ${dia('now()')} - $2::int`, [rid, dias]),
    linhas(`SELECT u.nome, count(*)::int AS pedidos, sum(p.total_centavos)::int AS total FROM pedidos p JOIN usuarios u ON u.id = p.recebido_por
            WHERE ${periodo} GROUP BY u.id, u.nome ORDER BY 3 DESC`, [rid, dias]),
    linhas(`SELECT numero, nota, comentario, cliente_nome AS cliente FROM pedidos WHERE restaurante_id = $1 AND nota IS NOT NULL
              AND ${dia('finalizado_em')} > ${dia('now()')} - $2::int ORDER BY finalizado_em DESC LIMIT 50`, [rid, dias]),
    linhas(`SELECT extract(hour FROM pago_em AT TIME ZONE 'America/Sao_Paulo')::int AS hora, count(*)::int AS pedidos FROM pedidos p WHERE ${periodo} GROUP BY 1`, [rid, dias]),
  ]);
  res.json({ resumo, porDia, itens, ultimos, funil, caixa, notas, porHora });
});
r.get('/vendas.csv', soDono, async (req, res) => {
  const dias = z.coerce.number().int().min(1).max(366).parse(req.query.dias ?? 30);
  const lista = await linhas(
    `SELECT p.numero, to_char(p.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS data, m.nome AS lugar, p.cliente_nome, p.status, p.pagamento_status,
       p.metodo, p.subtotal_centavos, p.taxa_centavos, p.total_centavos, CASE WHEN p.pagamento_status = 'pago' THEN p.comissao_centavos ELSE 0 END AS comissao_centavos,
       CASE WHEN p.pagamento_status = 'pago' THEN p.total_centavos ELSE 0 END AS recebido,
       (SELECT string_agg(i.quantidade || 'x ' || i.nome, ' + ') FROM pedido_itens i WHERE i.pedido_id = p.id) AS itens
     FROM pedidos p JOIN mesas m ON m.id = p.mesa_id WHERE p.restaurante_id = $1 AND ${dia('coalesce(p.pago_em, p.criado_em)')} > ${dia('now()')} - $2::int ORDER BY p.numero`, [res.locals.rid, dias]);
  // Aspas duplicadas e apóstrofo no início de fórmulas: um nome de cliente não pode virar comando no Excel.
  const campo = (v: unknown) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
  const valorBr = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  const corpo = [['Pedido', 'Data', 'Lugar', 'Cliente', 'Situação', 'Pagamento', 'Forma', 'Itens', 'Subtotal', 'Taxa de serviço', 'Total', 'Valor recebido', 'Comissão'],
    ...lista.map((p) => [p.numero, p.data, p.lugar, p.cliente_nome, p.status, p.pagamento_status, p.metodo, p.itens,
      valorBr(p.subtotal_centavos), valorBr(p.taxa_centavos), valorBr(p.total_centavos), valorBr(p.recebido), valorBr(p.comissao_centavos)])]
    .map((l) => l.map(campo).join(';')).join('\r\n');
  res.type('text/csv').attachment('vendas.csv').send(`\ufeff${corpo}`);
});

// Ajustes e equipe
r.get('/ajustes', soDono, async (_req, res) => {
  const { rid } = res.locals;
  res.json({
    restaurante: await uma(`SELECT slug, nome, tipo, escolher_lugar, descricao, endereco, telefone, capa_url, fotos, aceita_caixa, taxa_servico_pct, horarios, comissao_bp,
      mp_acesso_cifrado IS NOT NULL AS mp_conectado FROM restaurantes WHERE id = $1`, [rid]),
    pagamento,
    historico: await linhas(`SELECT a.id::int, a.acao, a.criado_em, coalesce(u.nome, 'Sistema') AS quem FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.restaurante_id = $1 ORDER BY a.id DESC LIMIT 40`, [rid]),
    equipe: await linhas('SELECT u.id, u.nome, u.email, m.papel FROM membros m JOIN usuarios u ON u.id = m.usuario_id WHERE m.restaurante_id = $1 ORDER BY m.papel, u.nome', [rid]),
  });
});
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Confira os horários.');
r.put('/ajustes', soDono, async (req, res) => {
  const d = z.object({
    nome: z.string().trim().min(2, 'Informe o nome.').max(80), descricao: z.string().trim().max(300), endereco: z.string().trim().max(200),
    telefone: z.string().trim().max(20), capa_url: fotoUrl, fotos: z.array(fotoUrl.unwrap()).max(8, 'Até 8 fotos do lugar.').default([]), aceita_caixa: z.boolean(), taxa_servico_pct: z.int().min(0).max(20, 'A taxa vai de 0 a 20%.'),
    horarios: z.array(z.object({ de: hora, ate: hora }).nullable()).length(7).nullable(), tipo: tipoDeCasa.optional(), escolher_lugar: z.boolean().optional(),
  }).parse(req.body);
  await uma(`UPDATE restaurantes SET nome=$2, descricao=$3, endereco=$4, telefone=$5, capa_url=$6, aceita_caixa=$7, taxa_servico_pct=$8, horarios=$9, fotos=$10, tipo=coalesce($11, tipo), escolher_lugar=coalesce($12, escolher_lugar) WHERE id=$1`,
    [res.locals.rid, d.nome, d.descricao, d.endereco, d.telefone, d.capa_url, d.aceita_caixa, d.taxa_servico_pct, d.horarios && JSON.stringify(d.horarios), JSON.stringify(d.fotos), d.tipo ?? null, d.escolher_lugar ?? null]);
  await auditar(res.locals.rid, res.locals.uid, 'Salvou os ajustes do restaurante');
  avisar(`r:${res.locals.rid}`);
  res.json({ ok: true });
});
r.post('/mercadopago/desconectar', soDono, async (_req, res) => {
  const { rid, uid } = res.locals;
  if (await uma(PIX_EM_ABERTO, [rid]))
    throw new Erro(409, 'Há pedidos no Pix em andamento, feitos há pouco ou devoluções na fila. Tente de novo mais tarde.');
  await uma('UPDATE restaurantes SET mp_usuario = NULL, mp_acesso_cifrado = NULL, mp_renovacao_cifrada = NULL, mp_expira_em = NULL WHERE id = $1', [rid]);
  await auditar(rid, uid, 'Desconectou a conta do Mercado Pago');
  res.json({ ok: true });
});
r.post('/equipe', soDono, async (req, res) => {
  const d = credenciais.extend({ nome: nomePessoa }).parse(req.body);
  const senha = await criarSenha(d.senha);
  await transacao(async (con) => {
    const u = await uma('INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [d.nome, d.email, senha], con);
    if (!u) throw new Erro(409, 'Este e-mail já tem conta. Use outro para este acesso.');
    await con.query(`INSERT INTO membros VALUES ($1, $2, 'equipe')`, [res.locals.rid, u.id]);
    await auditar(res.locals.rid, res.locals.uid, `Deu acesso a ${d.nome}`, con);
  });
  res.status(201).json({ ok: true });
});
r.delete('/equipe/:id', soDono, async (req, res) => {
  achou(await uma(`DELETE FROM membros WHERE restaurante_id = $1 AND usuario_id = $2 AND papel = 'equipe' RETURNING usuario_id`, [res.locals.rid, id(req)]));
  res.json({ ok: true });
});
