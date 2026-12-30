import { migrar, pool, uma } from './db.ts';

await migrar();
const email = process.argv[2]?.toLowerCase();
const u = email && await uma('UPDATE usuarios SET admin = true WHERE email = $1 RETURNING nome', [email]);
console.log(u ? `${u.nome} agora administra a plataforma. Endereço: /admin` : 'Uso: npm run admin -- email-de-uma-conta-que-ja-existe');
await pool.end();
