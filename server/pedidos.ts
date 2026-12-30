import type { PoolClient } from 'pg';
import { avisar, Erro } from './comum.ts';
import { linhas, transacao, uma } from './db.ts';
import { dentroDoHorario } from './horario.ts';
import { modoSimulado, pixLigado, provedor } from './pagamentos.ts';

/** O QR Code funciona de qualquer lugar: sem teto, alguém de longe prenderia o estoque inteiro sem pagar. */
export const LIMITES = { abertosPorCliente: 3, abertosPorMesa: 10, semQrPorMesa: 4, unidades: 100 };
const MINUTOS_PARA_PAGAR = { pix: 20, caixa: 60 }; // no caixa pode ter fila

export type Grupo = { id: string; nome: string; minimo: number; maximo: number; opcoes: { id: string; nome: string; preco_centavos: number; disponivel: boolean }[] };
export type NovoPedido = {
  mesa: { token: string } | { id: string; restauranteId: string };
  metodo: 'pix' | 'caixa';
  chave: string;
  comTaxa: boolean;
  maiorDeIdade: boolean;
  totalEsperado: number;
  itens: { id: string; quantidade: number; observacao: string; opcoes: string[] }[];
};
export type Autor = { clienteId: string; nome: string } | { usuarioId: string; nome: string };

const avisarPedido = (p: { restaurante_id: string; cliente_id: string | null }) =>
  avisar(`r:${p.restaurante_id}`, ...(p.cliente_id ? [`c:${p.cliente_id}`] : []));

export async function auditar(restauranteId: string, usuarioId: string | null, acao: string, con?: PoolClient) {
  await uma('INSERT INTO auditoria (restaurante_id, usuario_id, acao) VALUES ($1,$2,$3)', [restauranteId, usuarioId, acao], con);
}

function escolher(item: { nome: string; grupos: Grupo[] }, ids: string[]) {
  const escolhidas: { nome: string; preco_centavos: number }[] = [];
  const restantes = new Set(ids);
  for (const g of item.grupos) {
    const daqui = g.opcoes.filter((o) => restantes.delete(o.id));
    const parada = daqui.find((o) => !o.disponivel);
    if (parada) throw new Erro(409, `${parada.nome} acabou. Escolha outra opção em ${item.nome}.`);
    if (daqui.length < g.minimo || daqui.length > g.maximo) throw new Erro(409, `Confira as escolhas de "${g.nome}" em ${item.nome}.`);
    escolhidas.push(...daqui.map((o) => ({ nome: o.nome, preco_centavos: o.preco_centavos })));
  }
  if (restantes.size) throw new Erro(409, `As opções de ${item.nome} mudaram. Remova do pedido e escolha de novo.`);
  return escolhidas;
}

const criandoPix = new Map<string, Promise<void>>();
export async function criarPedido(autor: Autor, novo: NovoPedido) {
  const clienteId = 'clienteId' in autor ? autor.clienteId : null;
  const usuarioId = 'usuarioId' in autor ? autor.usuarioId : null;
  const { pedido, restaurante } = await transacao(async (con) => {
    const porToken = 'token' in novo.mesa;
    const local = await uma(
      `SELECT m.id AS mesa_id, m.ativa, r.* FROM mesas m JOIN restaurantes r ON r.id = m.restaurante_id
       WHERE ${porToken ? 'm.token = $1' : 'm.id = $1 AND r.id = $2'} FOR UPDATE OF r`,
      'token' in novo.mesa ? [novo.mesa.token] : [novo.mesa.id, novo.mesa.restauranteId], con);
    if (!local?.ativa) throw new Erro(404, 'Este QR Code não está mais ativo. Chame alguém da equipe.');

    // Toque duplo ou internet ruim: a mesma chave devolve o mesmo pedido, sem cobrar de novo.
    const repetido = clienteId
      ? await uma('SELECT * FROM pedidos WHERE cliente_id = $1 AND chave = $2', [clienteId, novo.chave], con)
      : await uma('SELECT * FROM pedidos WHERE restaurante_id = $1 AND chave = $2 AND cliente_id IS NULL', [local.id, novo.chave], con);
    // Mesma chave com conteúdo diferente não é repetição: devolver o antigo cobraria a coisa errada.
    if (repetido && ['cancelado', 'expirado'].includes(repetido.status)) {
      // O anterior acabou sem ser feito: quem envia de novo quer um pedido novo.
      await con.query('UPDATE pedidos SET chave = id::text WHERE id = $1', [repetido.id]);
    } else if (repetido && repetido.status !== 'aguardando_pagamento') {
      // Já pago ou entregue: devolver o antigo faria um segundo pedido igual sumir sem ninguém ver.
      throw new Erro(409, `O pedido ${repetido.numero} já entrou e está pago. Se quiser outro igual, envie de novo.`);
    } else if (repetido && (repetido.metodo !== novo.metodo || repetido.total_centavos !== novo.totalEsperado))
      throw new Erro(409, `O pedido ${repetido.numero} já foi criado com outros dados. Confira na lista de pedidos antes de enviar de novo.`);
    else if (repetido) return { pedido: repetido, restaurante: local };

    if (local.suspenso) throw new Erro(409, 'Este restaurante não está recebendo pedidos.');
    // A equipe pode lançar pedido mesmo com o cardápio fechado para clientes.
    if (clienteId && !(local.aberto && dentroDoHorario(local.horarios, local.fuso))) throw new Erro(409, 'O restaurante não está recebendo pedidos agora.');
    if (clienteId && novo.metodo === 'caixa' && !local.aceita_caixa) throw new Erro(409, 'Este restaurante só aceita pagamento pelo celular.');
    if (novo.metodo === 'pix' && !pixLigado(local)) throw new Erro(409, 'O Pix não está disponível agora. Escolha pagar no caixa.');

    if (clienteId) {
      const { meus, mesa, sem_qr } = (await uma(`SELECT count(*) FILTER (WHERE cliente_id = $1)::int AS meus, count(*) FILTER (WHERE mesa_id = $2 AND lancado_por IS NULL AND NOT sem_qr)::int AS mesa,
          count(*) FILTER (WHERE mesa_id = $2 AND sem_qr)::int AS sem_qr
        FROM pedidos WHERE restaurante_id = $3 AND status = 'aguardando_pagamento'`, [clienteId, local.mesa_id, local.id], con))!;
      if (meus >= LIMITES.abertosPorCliente) throw new Erro(429, 'Você já tem pedidos esperando pagamento. Pague ou cancele um deles antes de pedir mais.');
      // Quem está de longe tem um teto próprio e não consegue travar a mesa de quem leu o QR Code.
      if (!porToken && sem_qr >= LIMITES.semQrPorMesa) throw new Erro(429, 'Esta mesa já tem pedidos esperando pagamento. Leia o QR Code da mesa para pedir.');
      if (porToken && mesa >= LIMITES.abertosPorMesa) throw new Erro(429, 'Esta mesa tem muitos pedidos esperando pagamento. Chame alguém da equipe.');
      if (novo.itens.reduce((t, i) => t + i.quantidade, 0) > LIMITES.unidades) throw new Erro(400, `Pedido com mais de ${LIMITES.unidades} unidades: peça direto para a equipe.`);
    }

    const ids = [...new Set(novo.itens.map((i) => i.id))];
    const doBanco = new Map((await linhas(
      `SELECT * FROM itens WHERE restaurante_id = $1 AND id = ANY($2::uuid[]) AND NOT arquivado ORDER BY id FOR UPDATE`, [local.id, ids], con,
    )).map((i) => [i.id, i]));

    const quantos = new Map<string, number>();
    for (const i of novo.itens) quantos.set(i.id, (quantos.get(i.id) ?? 0) + i.quantidade);
    let subtotal = 0;
    const minutos: Record<string, number> = {};
    const prontos = novo.itens.map((i) => {
      const item = doBanco.get(i.id);
      if (!item) throw new Erro(409, 'Um item do pedido saiu do cardápio. Confira o pedido.');
      if (item.setor === local.setor_pausado) throw new Erro(409, `${item.setor === 'bar' ? 'O bar' : 'A cozinha'} não está recebendo pedidos agora. Remova ${item.nome} para continuar.`);
      if (!item.disponivel) throw new Erro(409, `${item.nome} acabou de ficar indisponível. Remova do pedido para continuar.`);
      if (item.estoque !== null && item.estoque < quantos.get(i.id)!)
        throw new Erro(409, item.estoque > 0 ? `Só ${item.estoque === 1 ? 'resta 1' : `restam ${item.estoque}`} de ${item.nome}. Diminua a quantidade.` : `${item.nome} acabou. Remova do pedido para continuar.`);
      if (item.alcoolico && !novo.maiorDeIdade) throw new Erro(400, 'Confirme que o cliente tem 18 anos ou mais para pedir bebida alcoólica.');
      const opcoes = escolher(item, i.opcoes);
      const preco = item.preco_centavos + opcoes.reduce((t, o) => t + o.preco_centavos, 0);
      subtotal += preco * i.quantidade;
      minutos[item.setor] = Math.max(minutos[item.setor] ?? 0, item.minutos_preparo);
      return { ...i, item, opcoes, preco };
    });
    const taxa = novo.comTaxa ? Math.round((subtotal * local.taxa_servico_pct) / 100) : 0;
    const total = subtotal + taxa;
    if (total !== novo.totalEsperado) throw new Erro(409, 'Algum preço mudou. Atualizamos o cardápio, confira o total.');
    if (total > 1_000_000) throw new Erro(400, 'Pedido acima de R$ 10.000. Divida em mais de um.');
    // A comissão incide sobre os itens, nunca sobre a taxa de serviço, que é da equipe.
    const comissao = novo.metodo === 'pix' ? Math.round((subtotal * local.comissao_bp) / 10_000) : 0;

    const { numero } = (await uma(
      'UPDATE restaurantes SET ultimo_numero = ultimo_numero + 1 WHERE id = $1 RETURNING ultimo_numero AS numero', [local.id], con))!;
    const criado = (await uma(
      `INSERT INTO pedidos (restaurante_id, mesa_id, cliente_id, numero, subtotal_centavos, taxa_centavos, total_centavos, metodo, chave,
         cliente_nome, lancado_por, comissao_centavos, expira_em, sem_qr)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now() + make_interval(mins => $13), $14) RETURNING *`,
      [local.id, local.mesa_id, clienteId, numero, subtotal, taxa, total, novo.metodo, novo.chave, autor.nome, usuarioId, comissao, MINUTOS_PARA_PAGAR[novo.metodo], Boolean(clienteId) && !porToken], con))!;
    for (const { item, ...i } of prontos) {
      await con.query(
        `INSERT INTO pedido_itens (pedido_id, item_id, nome, preco_centavos, quantidade, observacao, setor, alcoolico, opcoes, contado)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [criado.id, item.id, item.nome, i.preco, i.quantidade, i.observacao, item.setor, item.alcoolico, JSON.stringify(i.opcoes), item.estoque !== null]);
    }
    for (const [itemId, n] of quantos) await con.query('UPDATE itens SET estoque = estoque - $2 WHERE id = $1 AND estoque IS NOT NULL', [itemId, n]);
    for (const [setor, min] of Object.entries(minutos))
      await con.query('INSERT INTO preparos (pedido_id, setor, minutos_previstos) VALUES ($1,$2,$3)', [criado.id, setor, min]);
    return { pedido: criado, restaurante: local };
  });

  // Fora da transação: não segura o banco enquanto fala com o provedor.
  if (pedido.metodo === 'pix' && !pedido.pagamento_ref && pedido.status === 'aguardando_pagamento') {
    try {
      // Dois envios do mesmo pedido esperam a mesma resposta: a falha de um não cancela o que o outro ia conseguir.
      // Só sai da lista depois de gravado, e quem chega depois confere de novo: assim nunca se pede o Pix duas vezes.
      const criar = async () => {
        if ((await uma('SELECT pagamento_ref FROM pedidos WHERE id = $1', [pedido.id]))?.pagamento_ref) return;
        const pix = await provedor!.criarPix({
          pedidoId: pedido.id, numero: pedido.numero, restauranteId: restaurante.id, restaurante: restaurante.nome,
          valorCentavos: pedido.total_centavos, comissaoCentavos: pedido.comissao_centavos, criadoEm: pedido.criado_em });
        if (await uma(`UPDATE pedidos SET pagamento_ref = coalesce(pagamento_ref, $2), pix_copia_cola = coalesce(pix_copia_cola, $3)
            WHERE id = $1 AND status = 'aguardando_pagamento' RETURNING id`, [pedido.id, pix.ref, pix.copiaCola])) return;
        await provedor!.cancelar(pix.ref, restaurante.id).catch(() => {});
        throw new Error('o pedido foi encerrado enquanto o Pix era criado');
      };
      let criando = criandoPix.get(pedido.id);
      if (!criando) { criando = criar().finally(() => criandoPix.delete(pedido.id)); criandoPix.set(pedido.id, criando); }
      await criando;
    } catch (e) {
      console.error(`Falha ao criar Pix do pedido ${pedido.id}:`, (e as Error).message);
      // Desfaz: solta o estoque e a chave, para tentar de novo ou pagar no caixa sem ficar um pedido fantasma.
      const outroEnvioConseguiu = await transacao(async (con) => {
        const p = await travar(con, pedido.id);
        if (p.status !== 'aguardando_pagamento') return false;
        if (p.pagamento_ref) return true;
        await con.query(`UPDATE pedidos SET status = 'cancelado', motivo_cancelamento = 'O Pix não pôde ser gerado', finalizado_em = now(), chave = id::text WHERE id = $1`, [p.id]);
        await devolverEstoque([p.id], con);
        return false;
      });
      if (!outroEnvioConseguiu) throw new Erro(502, 'Não consegui gerar o Pix. Tente de novo ou pague no caixa.');
    }
  }
  avisarPedido(pedido);
  return pedido.id as string;
}

/** Cancelou ou expirou: o que ainda não começou a ser feito volta para o estoque. */
async function devolverEstoque(ids: string[], con: PoolClient) {
  await con.query('SELECT 1 FROM itens WHERE id IN (SELECT item_id FROM pedido_itens WHERE pedido_id = ANY($1::uuid[])) ORDER BY id FOR UPDATE', [ids]);
  await con.query(`UPDATE itens i SET estoque = i.estoque + q.n FROM (
      SELECT pi.item_id, sum(pi.quantidade)::int AS n FROM pedido_itens pi JOIN preparos pr ON pr.pedido_id = pi.pedido_id AND pr.setor = pi.setor
      WHERE pi.pedido_id = ANY($1::uuid[]) AND pi.contado AND pr.status = 'novo' GROUP BY 1) q
    WHERE i.id = q.item_id AND i.estoque IS NOT NULL`, [ids]);
}

async function travar(con: PoolClient, id: string) {
  const p = await uma('SELECT * FROM pedidos WHERE id = $1 FOR UPDATE', [id], con);
  if (!p) throw new Erro(404, 'Pedido não encontrado.');
  return p;
}

/** Única porta de entrada para "pago". Repetir a chamada não tem efeito. */
export async function confirmarPagamento(id: string, op: { recebidoPor?: string; valorCentavos?: number } = {}) {
  const p = await transacao(async (con) => {
    const p = await travar(con, id);
    if (p.pagamento_status !== 'pendente') return p;
    if (op.valorCentavos !== undefined && op.valorCentavos !== p.total_centavos)
      throw new Error(`Pedido ${id}: valor pago (${op.valorCentavos}) diferente do total (${p.total_centavos}). Confira manualmente.`);
    if (p.status !== 'aguardando_pagamento') {
      if (p.metodo !== 'pix' || op.recebidoPor) throw new Erro(409, 'Este pedido não está mais aguardando pagamento.');
      // Pix caiu depois que o pedido expirou ou foi cancelado: devolve o dinheiro.
      await con.query(`UPDATE pedidos SET pagamento_status = 'estorno_pendente', estorno_proxima = now(), pago_em = now() WHERE id = $1`, [id]);
      return p;
    }
    await con.query(
      `UPDATE pedidos SET status = 'em_andamento', pagamento_status = 'pago', pago_em = now(), recebido_por = $2 WHERE id = $1`,
      [id, op.recebidoPor ?? null]);
    return p;
  });
  avisarPedido(p);
}

/** Pergunta ao provedor e aplica o resultado. Usado pelo aviso (webhook) e pela conferência periódica. */
export async function conferirPagamento(p: { id: string; pagamento_ref: string; restaurante_id: string }) {
  // Marca antes de perguntar: um pagamento que sempre falha não pode ocupar a vez dos outros.
  await uma('UPDATE pedidos SET conferido_em = now() WHERE id = $1', [p.id]);
  const s = await provedor!.consultar(p.pagamento_ref, p.restaurante_id);
  if (s.referenciaExterna && s.referenciaExterna !== p.id) throw new Error(`Pagamento ${p.pagamento_ref} não pertence ao pedido ${p.id}.`);
  if (s.situacao === 'pago') await confirmarPagamento(p.id, { valorCentavos: s.valorCentavos });
  // Estorno feito direto no aplicativo do provedor: registra aqui também.
  if (s.situacao === 'estornado') {
    const mudou = await transacao(async (con) => {
      const antes = await travar(con, p.id);
      const m = await uma(`UPDATE pedidos SET pagamento_status = 'estornado', status = CASE WHEN status = 'em_andamento' THEN 'cancelado' ELSE status END,
        motivo_cancelamento = coalesce(motivo_cancelamento, 'Pagamento devolvido'), finalizado_em = coalesce(finalizado_em, now())
      WHERE id = $1 AND pagamento_status IN ('pago', 'estorno_pendente') RETURNING restaurante_id, cliente_id`, [p.id], con);
      if (m && antes.status === 'em_andamento') await devolverEstoque([p.id], con);
      return m;
    });
    if (mudou) avisarPedido(mudou as any);
  }
  return s.situacao;
}

const ORDEM = ['novo', 'preparando', 'pronto', 'entregue'];
export async function mudarPreparo(id: string, setor: string, status: string, usuarioId: string) {
  const p = await transacao(async (con) => {
    const p = await travar(con, id);
    if (p.status !== 'em_andamento') throw new Erro(409, 'Este pedido não está em andamento.');
    const atual = await uma('SELECT status FROM preparos WHERE pedido_id = $1 AND setor = $2', [id, setor], con);
    if (!atual) throw new Erro(404, 'Preparo não encontrado.');
    // Anda um passo por vez; pode voltar um passo para corrigir toque errado.
    if (Math.abs(ORDEM.indexOf(status) - ORDEM.indexOf(atual.status)) !== 1)
      throw new Erro(409, 'O pedido já foi atualizado em outro aparelho.');
    await con.query(
      `UPDATE preparos SET status = $3::text,
         pronto_em = CASE WHEN $3 = 'pronto' THEN now() WHEN $3 = 'entregue' THEN pronto_em END,
         entregue_em = CASE WHEN $3 = 'entregue' THEN now() END
       WHERE pedido_id = $1 AND setor = $2`, [id, setor, status]);
    await con.query(
      `UPDATE pedidos SET status = 'entregue', finalizado_em = now(), finalizado_por = $2
       WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM preparos WHERE pedido_id = $1 AND status <> 'entregue')`, [id, usuarioId]);
    return p;
  });
  avisarPedido(p);
}

export async function cancelar(id: string, motivo: string, usuarioId: string | null) {
  const p = await transacao(async (con) => {
    const p = await travar(con, id);
    const podem = usuarioId ? ['aguardando_pagamento', 'em_andamento'] : ['aguardando_pagamento'];
    if (!podem.includes(p.status)) throw new Erro(409, 'Este pedido não pode mais ser cancelado por aqui.');
    const pago = p.pagamento_status === 'pago';
    await con.query(
      `UPDATE pedidos SET status = 'cancelado', motivo_cancelamento = $2, finalizado_em = now(), finalizado_por = $3, pagamento_status = $4,
         estorno_proxima = CASE WHEN $4 = 'estorno_pendente' THEN now() END WHERE id = $1`,
      [id, motivo, usuarioId, !pago ? p.pagamento_status : p.metodo === 'pix' ? 'estorno_pendente' : 'estornado']);
    // Nesta ordem: a auditoria toca no restaurante, que criarPedido trava antes dos itens. O contrário geraria impasse.
    if (usuarioId) await auditar(p.restaurante_id, usuarioId, `Cancelou o pedido ${p.numero}${pago ? ', já pago' : ''}: ${motivo}`, con);
    await devolverEstoque([id], con);
    return p;
  });
  // Pix ainda não pago: tenta invalidar o código. Se alguém pagar mesmo assim, o estorno é automático.
  if (p.metodo === 'pix' && p.pagamento_status === 'pendente' && p.pagamento_ref)
    provedor?.cancelar(p.pagamento_ref, p.restaurante_id).catch((e) => console.error(`Pix do pedido ${id} não foi invalidado:`, e.message));
  avisarPedido(p);
}

/** Devolve o que está na fila. Se falhar, tenta de novo com espera crescente (até 1 hora entre tentativas). */
export async function processarEstornos() {
  if (!provedor) return;
  const fila = await linhas(
    `UPDATE pedidos SET estorno_tentativas = estorno_tentativas + 1,
       estorno_proxima = now() + least(interval '1 hour', interval '1 minute' * power(2, least(estorno_tentativas, 6)))
     WHERE id IN (SELECT id FROM pedidos WHERE pagamento_status = 'estorno_pendente' AND estorno_proxima <= now() ORDER BY estorno_proxima LIMIT 20 FOR UPDATE SKIP LOCKED)
     RETURNING id, pagamento_ref, restaurante_id, cliente_id, numero`);
  for (const p of fila) {
    try {
      await provedor.estornar(p.pagamento_ref, p.restaurante_id, p.id);
      await uma(`UPDATE pedidos SET pagamento_status = 'estornado', estorno_erro = NULL, estorno_proxima = NULL WHERE id = $1`, [p.id]);
      avisarPedido(p);
    } catch (e) {
      console.error(`Estorno do pedido ${p.id} falhou:`, (e as Error).message);
      await uma('UPDATE pedidos SET estorno_erro = $2 WHERE id = $1', [p.id, (e as Error).message.slice(0, 300)]);
    }
  }
}

/** Rede de segurança: se o aviso do provedor se perder, descobre o pagamento perguntando. */
export async function conferirPendentes() {
  if (!provedor || modoSimulado) return;
  const lista = await linhas(
    `SELECT id, pagamento_ref, restaurante_id FROM pedidos WHERE metodo = 'pix' AND pagamento_ref IS NOT NULL AND pagamento_status = 'pendente'
       AND criado_em > now() - interval '2 hours' AND criado_em < now() - interval '30 seconds'
       AND (conferido_em IS NULL OR conferido_em < now() - interval '45 seconds') ORDER BY conferido_em NULLS FIRST LIMIT 30`);
  await Promise.all(lista.map((p) => conferirPagamento(p).catch((e) => console.error(`Conferência do pedido ${p.id} falhou:`, e.message))));
}

export async function expirarPedidos() {
  // Pagou no fim do prazo e o aviso não chegou (ou o servidor estava desligado): prepara em vez de devolver.
  // Se o provedor não responder, espera até 5 minutos antes de expirar assim mesmo.
  const semResposta: string[] = [];
  if (provedor && !modoSimulado) {
    const duvidas = await linhas(`SELECT id, pagamento_ref, restaurante_id, expira_em < now() - interval '5 minutes' AS desistir FROM pedidos
      WHERE status = 'aguardando_pagamento' AND expira_em < now() AND metodo = 'pix' AND pagamento_ref IS NOT NULL`);
    await Promise.all(duvidas.map((p) => conferirPagamento(p).catch((e) => {
      console.error(`Conferência final do pedido ${p.id} falhou:`, e.message);
      if (!p.desistir) semResposta.push(p.id);
    })));
  }
  const vencidos = await transacao(async (con) => {
    const v = await linhas(
    `UPDATE pedidos SET status = 'expirado', finalizado_em = now()
     WHERE status = 'aguardando_pagamento' AND expira_em < now() AND NOT (id = ANY($1::uuid[])) RETURNING id, restaurante_id, cliente_id, metodo, pagamento_ref`, [semResposta], con);
    if (v.length) await devolverEstoque(v.map((p) => p.id), con);
    return v;
  });
  for (const p of vencidos) {
    avisarPedido(p);
    if (p.metodo === 'pix' && p.pagamento_ref)
      provedor?.cancelar(p.pagamento_ref, p.restaurante_id).catch((e) => console.error(`Pix do pedido ${p.id} não foi invalidado:`, e.message));
  }
}

/** Lista pedidos completos. `filtro` é SQL fixo do código, nunca texto vindo do usuário. */
export function buscarPedidos(filtro: string, valores: unknown[]) {
  return linhas(
    `SELECT p.id, p.numero, p.status, p.subtotal_centavos, p.taxa_centavos, p.total_centavos, p.metodo, p.pagamento_status,
       p.pix_copia_cola, p.motivo_cancelamento, p.criado_em, p.expira_em, p.pago_em, p.finalizado_em, p.nota, p.comentario,
       m.nome AS mesa, CASE WHEN p.sem_qr THEN '' ELSE m.token END AS mesa_token, r.nome AS restaurante, r.slug, p.cliente_nome AS cliente, coalesce(c.telefone, '') AS telefone,
       u.nome AS lancado_por,
       (SELECT json_agg(json_build_object('id', i.id, 'nome', i.nome, 'quantidade', i.quantidade, 'observacao', i.observacao, 'opcoes', i.opcoes,
          'preco_centavos', i.preco_centavos, 'setor', i.setor, 'alcoolico', i.alcoolico)) FROM pedido_itens i WHERE i.pedido_id = p.id) AS itens,
       (SELECT json_agg(json_build_object('setor', s.setor, 'status', s.status, 'minutos_previstos', s.minutos_previstos,
          'pronto_em', s.pronto_em) ORDER BY s.setor) FROM preparos s WHERE s.pedido_id = p.id) AS preparos
     FROM pedidos p JOIN mesas m ON m.id = p.mesa_id JOIN restaurantes r ON r.id = p.restaurante_id
       LEFT JOIN clientes c ON c.id = p.cliente_id LEFT JOIN usuarios u ON u.id = p.lancado_por
     WHERE ${filtro}`, valores);
}
