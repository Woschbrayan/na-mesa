import { createHash } from 'node:crypto';
import { hash, novoToken } from './comum.ts';
import { uma } from './db.ts';

/** Prepara a ida a um login externo: estado de uso único (10 min) e PKCE. */
export async function abrirAutorizacao(tipo: 'google' | 'mercadopago', dados: Record<string, unknown>) {
  const estado = novoToken(), verificador = novoToken(48);
  await uma(`INSERT INTO autorizacoes VALUES ($1, $2, $3, now() + interval '10 minutes')`, [hash(estado), tipo, JSON.stringify({ ...dados, verificador })]);
  return { estado, desafio: createHash('sha256').update(verificador).digest('base64url') };
}
export async function fecharAutorizacao(tipo: 'google' | 'mercadopago', estado: unknown) {
  const a = await uma('DELETE FROM autorizacoes WHERE estado_hash = $1 AND tipo = $2 AND expira_em > now() RETURNING dados', [hash(String(estado ?? '')), tipo]);
  return a?.dados as (Record<string, string> & { verificador: string }) | undefined;
}
