import type { Request, Response } from 'express';
import { Erro, gravarCookie, hash, lerCookie, novoToken } from './comum.ts';
import { uma } from './db.ts';

export async function abrirSessao(res: Response, usuarioId: string) {
  const token = novoToken();
  await uma(`INSERT INTO sessoes VALUES ($1, $2, now() + interval '30 days')`, [hash(token), usuarioId]);
  gravarCookie(res, 'sessao', token, 30);
}
export async function usuarioAtual(req: Request): Promise<{ id: string; nome: string; email: string; admin: boolean }> {
  const t = lerCookie(req, 'sessao');
  const u = t && await uma(
    `SELECT u.id, u.nome, u.email, u.admin, s.expira_em < now() + interval '25 days' AS renovar FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token_hash = $1 AND s.expira_em > now()`, [hash(t)]);
  if (!u) throw new Erro(401, 'Entre na sua conta.');
  // Quem usa sempre nunca é desconectado: o tablet da cozinha não pode cair no meio do turno.
  if (u.renovar && req.res && !req.res.headersSent) {
    await uma(`UPDATE sessoes SET expira_em = now() + interval '30 days' WHERE token_hash = $1`, [hash(t)]);
    gravarCookie(req.res, 'sessao', t, 30);
  }
  return u as any;
}

export async function abrirSessaoCliente(res: Response, clienteId: string) {
  const token = novoToken();
  await uma('INSERT INTO sessoes_cliente (token_hash, cliente_id) VALUES ($1,$2)', [hash(token), clienteId]);
  gravarCookie(res, 'cliente', token, 180);
}
export async function clienteAtual(req: Request) {
  const t = lerCookie(req, 'cliente');
  return t ? uma('SELECT c.id, c.nome, c.telefone, c.google_sub FROM sessoes_cliente s JOIN clientes c ON c.id = s.cliente_id WHERE s.token_hash = $1', [hash(t)]) : undefined;
}
export async function exigirCliente(req: Request) {
  const c = await clienteAtual(req);
  if (!c) throw new Erro(401, 'Informe seu nome e telefone para continuar.');
  return c;
}
