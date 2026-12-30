import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL || 'postgres://localhost/na_mesa', max: 15 });
// Conexão ociosa que cai não pode derrubar o servidor.
pool.on('error', (e) => console.error('Conexão com o banco caiu:', e.message));

export type Conexao = pg.Pool | pg.PoolClient;

export async function linhas<T = any>(sql: string, valores: unknown[] = [], con: Conexao = pool): Promise<T[]> {
  return (await con.query(sql, valores)).rows as T[];
}
export async function uma<T = any>(sql: string, valores: unknown[] = [], con: Conexao = pool): Promise<T | undefined> {
  return (await linhas<T>(sql, valores, con))[0];
}

export async function transacao<T>(fn: (con: pg.PoolClient) => Promise<T>): Promise<T> {
  const con = await pool.connect();
  // Banco reiniciou no meio: a consulta já falha sozinha; sem este ouvinte o Node encerraria o processo.
  const caiu = (e: Error) => console.error('Conexão caiu durante uma transação:', e.message);
  con.on('error', caiu);
  try {
    await con.query('BEGIN');
    const r = await fn(con);
    await con.query('COMMIT');
    return r;
  } catch (e) {
    await con.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    con.off('error', caiu);
    con.release();
  }
}

/** Aplica, uma única vez e em ordem, cada arquivo de server/migracoes. Nunca edite um já publicado: crie outro. */
export async function migrar() {
  const pasta = new URL('./migracoes/', import.meta.url);
  await transacao(async (con) => {
    await con.query('SELECT pg_advisory_xact_lock(5210)');
    await con.query('CREATE TABLE IF NOT EXISTS migracoes (nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())');
    const feitas = new Set((await linhas('SELECT nome FROM migracoes', [], con)).map((m) => m.nome));
    for (const nome of readdirSync(pasta).filter((n) => n.endsWith('.sql')).sort()) {
      if (feitas.has(nome)) continue;
      await con.query(readFileSync(new URL(nome, pasta), 'utf8'));
      await con.query('INSERT INTO migracoes (nome) VALUES ($1)', [nome]);
      if (process.env.NODE_ENV !== 'test') console.log(`Banco atualizado: ${nome}`);
    }
  });
}
