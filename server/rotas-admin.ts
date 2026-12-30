import { Router } from 'express';
import { z } from 'zod';
import { avisar, Erro } from './comum.ts';
import { linhas, uma } from './db.ts';
import { auditar } from './pedidos.ts';
import { usuarioAtual } from './sessoes.ts';

/** Administração da plataforma. O acesso é dado só pelo terminal: npm run admin -- email */
export const admin = Router();
admin.use(async (req, res, next) => {
  const u = await usuarioAtual(req);
  if (!u.admin) throw new Erro(404, 'Não encontrado.');
  res.locals.uid = u.id;
  next();
});

admin.get('/', async (_req, res) => {
  const restaurantes = await linhas(
    `SELECT r.id, r.nome, r.slug, r.aberto, r.suspenso, r.comissao_bp, r.criado_em, r.mp_acesso_cifrado IS NOT NULL AS pix,
       (SELECT string_agg(u.email, ', ') FROM membros m JOIN usuarios u ON u.id = m.usuario_id WHERE m.restaurante_id = r.id AND m.papel = 'dono') AS dono,
       coalesce(v.pedidos, 0)::int AS pedidos, coalesce(v.total, 0)::bigint::float8 AS total, coalesce(v.comissao, 0)::bigint::float8 AS comissao, v.ultimo
     FROM restaurantes r LEFT JOIN LATERAL (
       SELECT count(*) AS pedidos, sum(total_centavos) AS total, sum(comissao_centavos) AS comissao, max(pago_em) AS ultimo
       FROM pedidos p WHERE p.restaurante_id = r.id AND p.pagamento_status = 'pago' AND p.pago_em > now() - interval '30 days') v ON true
     ORDER BY v.total DESC NULLS LAST, r.criado_em DESC`);
  const estornos = await linhas(
    `SELECT p.id, p.numero, r.nome AS restaurante, p.total_centavos, p.estorno_tentativas, p.estorno_erro FROM pedidos p JOIN restaurantes r ON r.id = p.restaurante_id
     WHERE p.pagamento_status = 'estorno_pendente' ORDER BY p.finalizado_em LIMIT 100`);
  res.json({ restaurantes, estornos });
});
// Entrega o restaurante ao dono de verdade. A pessoa precisa ter criado a própria conta: ninguém escolhe a senha dela.
admin.post('/restaurantes/:id/dono', async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { email } = z.object({ email: z.string().trim().toLowerCase().max(200) }).parse(req.body);
  if (!await uma('SELECT 1 FROM restaurantes WHERE id = $1', [id])) throw new Erro(404, 'Restaurante não encontrado.');
  const u = await uma('SELECT id, nome FROM usuarios WHERE email = $1', [email]);
  if (!u) throw new Erro(404, 'Ninguém tem conta com este e-mail. Peça para a pessoa criar a conta em /painel primeiro.');
  await uma(`INSERT INTO membros VALUES ($1, $2, 'dono') ON CONFLICT (restaurante_id, usuario_id) DO UPDATE SET papel = 'dono'`, [id, u.id]);
  await auditar(id, res.locals.uid, `A plataforma deu acesso de dono a ${u.nome}`);
  res.json({ ok: true });
});
admin.post('/restaurantes/:id', async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const d = z.object({ suspenso: z.boolean(), comissao_bp: z.int().min(0).max(3000, 'A comissão vai de 0 a 30%.') }).parse(req.body);
  const antes = await uma('SELECT suspenso, comissao_bp FROM restaurantes WHERE id = $1', [id]);
  if (!antes) throw new Erro(404, 'Restaurante não encontrado.');
  await uma('UPDATE restaurantes SET suspenso = $2, comissao_bp = $3 WHERE id = $1', [id, d.suspenso, d.comissao_bp]);
  if (antes.suspenso !== d.suspenso) await auditar(id, res.locals.uid, d.suspenso ? 'A plataforma suspendeu o restaurante' : 'A plataforma reativou o restaurante');
  if (antes.comissao_bp !== d.comissao_bp) await auditar(id, res.locals.uid, `A plataforma mudou a comissão para ${d.comissao_bp / 100}%`);
  avisar(`r:${id}`);
  res.json({ ok: true });
});
