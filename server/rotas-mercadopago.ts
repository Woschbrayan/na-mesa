import { Router } from 'express';
import { z } from 'zod';
import { abrirAutorizacao, fecharAutorizacao } from './autorizacoes.ts';
import { Erro } from './comum.ts';
import { pagamento } from './config.ts';
import { uma } from './db.ts';
import { auditar, conferirPagamento } from './pedidos.ts';
import { assinaturaValida, concluirConexao, urlAutorizacao } from './provedores/mercadopago.ts';
import { usuarioAtual } from './sessoes.ts';

export const mercadopagoRotas = Router();
mercadopagoRotas.use((_req, _res, next) => { if (pagamento !== 'mercadopago') throw new Erro(404, 'Não encontrado.'); next(); });

const ehDono = async (rid: string, uid: string) => {
  if (!await uma(`SELECT 1 FROM membros WHERE restaurante_id = $1 AND usuario_id = $2 AND papel = 'dono'`, [rid, uid]))
    throw new Erro(404, 'Restaurante não encontrado.');
};

// Aviso de pagamento. O conteúdo do aviso nunca é usado como verdade: só diz qual pagamento perguntar à API.
mercadopagoRotas.post('/webhook', async (req, res) => {
  const id = String(req.query['data.id'] ?? req.body?.data?.id ?? '');
  if (!assinaturaValida(req.get('x-signature'), req.get('x-request-id'), id)) throw new Erro(401, 'Assinatura inválida.');
  const tipo = req.query.type ?? req.body?.type;
  if (tipo === 'payment') {
    const p = await uma('SELECT id, pagamento_ref, restaurante_id FROM pedidos WHERE pagamento_ref = $1', [id]);
    // Se falhar, responde erro e o Mercado Pago envia de novo; a conferência periódica também cobre.
    if (p) await conferirPagamento(p as any);
  }
  res.json({ ok: true });
});

mercadopagoRotas.get('/conectar/:rid', async (req, res) => {
  const u = await usuarioAtual(req);
  const rid = z.uuid().parse(req.params.rid);
  await ehDono(rid, u.id);
  const { estado, desafio } = await abrirAutorizacao('mercadopago', { rid, uid: u.id });
  res.redirect(urlAutorizacao(estado, desafio));
});
mercadopagoRotas.get('/retorno', async (req, res) => {
  const u = await usuarioAtual(req);
  const ida = await fecharAutorizacao('mercadopago', req.query.state);
  // Só quem começou a conexão pode terminar, e só se ainda for dono.
  if (!ida || ida.uid !== u.id) return void res.redirect('/painel?mp=erro');
  await ehDono(ida.rid, u.id);
  try {
    await concluirConexao(ida.rid, z.string().parse(req.query.code), ida.verificador);
    await auditar(ida.rid, u.id, 'Conectou a conta do Mercado Pago');
    res.redirect(`/painel/${ida.rid}/ajustes?mp=ok`);
  } catch (e) {
    console.error('Conexão com o Mercado Pago falhou:', (e as Error).message);
    res.redirect(`/painel/${ida.rid}/ajustes?mp=erro`);
  }
});
