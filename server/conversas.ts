import type { Request } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import { emitir, Erro } from './comum.ts';
import { linhas, transacao, uma, type Conexao } from './db.ts';

export type Lado = 'cliente' | 'equipe';
export type Conversa = { id: string; restaurante_id: string; cliente_id: string; silenciada?: boolean };
/** Uma placa fotografada não pode encher a tela da equipe nem o banco. */
export const LIMITES_CHAT = { novasPorMesaPorHora: 20, fotosPorDia: 20 };
const PAGINA = 40;
const outroLado = { cliente: 'equipe', equipe: 'cliente' } as const;
const canalDe = (c: Conversa, l: Lado) => (l === 'equipe' ? `r:${c.restaurante_id}` : `c:${c.cliente_id}`);
const contar = (c: Conversa, tipo: 'mudou' | 'digitando' | 'visto', ...lados: Lado[]) => lados.forEach((l) => emitir(canalDe(c, l), 'conversa', { conversa: c.id, tipo }));

export const anexo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fieldSize: 8192, fields: 4, parts: 5 } }).single('foto');

export const abrirConversa = async (rid: string, clienteId: string, mesaId: string | null = null, con?: Conexao) => (await uma<Conversa>(
  `INSERT INTO conversas (restaurante_id, cliente_id, mesa_id) VALUES ($1, $2, $3)
   ON CONFLICT (restaurante_id, cliente_id) DO UPDATE SET mesa_id = coalesce(excluded.mesa_id, conversas.mesa_id) RETURNING id, restaurante_id, cliente_id`, [rid, clienteId, mesaId], con))!;

/** Anota que este lado recebeu tudo o que o outro mandou (dois vistos). Só avisa o outro quando algo mudou, para não virar pingue-pongue. */
export async function anotarRecebidas(lado: Lado, filtro: 'id' | 'restaurante_id' | 'cliente_id', valor: string) {
  // Vários tablets pedem a lista no mesmo instante: travar sempre na mesma ordem evita que um espere pelo outro.
  const mudou = await linhas<Conversa>(
    `WITH x AS MATERIALIZED (SELECT id, ${lado}_recebeu AS ate FROM conversas y WHERE ${filtro} = $1
         AND EXISTS (SELECT 1 FROM mensagens m WHERE m.conversa_id = y.id AND m.autor = $2 AND m.id > y.${lado}_recebeu) ORDER BY id FOR UPDATE)
     UPDATE conversas c SET ${lado}_recebeu = m.id FROM (
       SELECT x.id AS conversa, max(m.id) AS id FROM x JOIN mensagens m ON m.conversa_id = x.id AND m.autor = $2 AND m.id > x.ate GROUP BY x.id) m
     WHERE c.id = m.conversa AND c.${lado}_recebeu < m.id RETURNING c.id, c.restaurante_id, c.cliente_id`, [valor, outroLado[lado]]);
  mudou.forEach((c) => contar(c, 'visto', outroLado[lado]));
}

export async function lerConversa(c: Conversa, lado: Lado, antes?: number) {
  if (!antes) await anotarRecebidas(lado, 'id', c.id);
  const outro = outroLado[lado];
  const [marcas, lista] = await Promise.all([
    uma(`SELECT ${outro}_recebeu::float8 AS recebeu, ${outro}_leu::float8 AS leu,
           (SELECT count(*)::int FROM mensagens m WHERE m.conversa_id = c.id AND m.autor = $2 AND m.id > c.${lado}_leu) AS nao_lidas, c.silenciada FROM conversas c WHERE id = $1`, [c.id, outro]),
    linhas(`SELECT m.id::float8 AS id, m.autor, m.chave, m.texto, m.foto IS NOT NULL AS foto, m.foto_l, m.foto_a, m.criada_em${lado === 'equipe' ? ", split_part(u.nome, ' ', 1) AS quem" : ''}
            FROM mensagens m ${lado === 'equipe' ? 'LEFT JOIN usuarios u ON u.id = m.usuario_id' : ''}
            WHERE m.conversa_id = $1 AND ($2::float8 IS NULL OR m.id < $2) ORDER BY m.id DESC LIMIT ${PAGINA + 1}`, [c.id, antes ?? null]),
  ]);
  return { id: c.id, ...marcas, tem_mais: lista.length > PAGINA, mensagens: lista.slice(0, PAGINA).reverse() };
}

const dadosMensagem = z.object({ chave: z.string().min(8).max(80), texto: z.string().trim().max(1000, 'A mensagem pode ter até 1.000 letras.').default('') });
export async function enviarMensagem(c: Conversa, lado: Lado, req: Request, usuarioId: string | null = null) {
  const d = dadosMensagem.parse(req.body);
  if (!d.texto && !req.file) throw new Erro(400, 'Escreva uma mensagem.');
  if (req.file && lado === 'cliente' && (await uma(`SELECT count(*)::int AS n FROM mensagens WHERE conversa_id = $1 AND autor = 'cliente' AND foto IS NOT NULL AND criada_em > now() - interval '1 day'`, [c.id]))!.n >= LIMITES_CHAT.fotosPorDia)
    throw new Erro(429, 'Você já mandou muitas fotos hoje. Escreva ou chame alguém da equipe.');
  let foto: { data: Buffer; info: { width: number; height: number } } | null = null;
  if (req.file) {
    // Regravar reduz o peso e tira o que vem escondido no arquivo, como o lugar onde a foto foi feita.
    try { foto = await sharp(req.file.buffer, { limitInputPixels: 50_000_000 }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toBuffer({ resolveWithObject: true }); }
    catch { throw new Erro(400, 'Não consegui ler esta imagem. Use JPG, PNG ou WebP.'); }
  }
  const m = await transacao(async (con) => {
    // Trava a conversa: os números das mensagens saem na mesma ordem em que elas aparecem, e as marcas de leitura nunca pulam uma.
    if (!await uma('UPDATE conversas SET ultima_em = now() WHERE id = $1 RETURNING id', [c.id], con)) throw new Erro(404, 'Conversa não encontrada.');
    const nova = await uma(`INSERT INTO mensagens (conversa_id, autor, usuario_id, chave, texto, foto, foto_l, foto_a) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (conversa_id, autor, chave) DO NOTHING RETURNING id::float8 AS id, criada_em`, [c.id, lado, usuarioId, d.chave, d.texto, foto?.data ?? null, foto?.info.width ?? null, foto?.info.height ?? null], con);
    return nova ? { ...nova, nova: true } : uma('SELECT id::float8 AS id, criada_em FROM mensagens WHERE conversa_id = $1 AND autor = $2 AND chave = $3', [c.id, lado, d.chave], con);
  });
  if (m!.nova) contar(c, 'mudou', 'cliente', 'equipe');
  return { id: m!.id as number, criada_em: m!.criada_em };
}

export async function marcarLida(c: Conversa, lado: Lado, corpo: unknown) {
  const { ate } = z.object({ ate: z.int().min(1) }).parse(corpo);
  const mudou = await uma(
    `UPDATE conversas c SET ${lado}_leu = m.id, ${lado}_recebeu = greatest(c.${lado}_recebeu, m.id)
     FROM (SELECT max(id) AS id FROM mensagens WHERE conversa_id = $1 AND autor = $2 AND id <= $3) m WHERE c.id = $1 AND m.id > c.${lado}_leu RETURNING c.id`, [c.id, outroLado[lado], ate]);
  if (mudou) contar(c, 'visto', 'cliente', 'equipe');
  return { ok: true };
}
export const avisarDigitando = (c: Conversa, lado: Lado) => contar(c, 'digitando', outroLado[lado]);

export async function fotoDaMensagem(c: Conversa, id: unknown) {
  const m = await uma<{ foto: Buffer | null }>('SELECT foto FROM mensagens WHERE id = $1 AND conversa_id = $2', [z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).parse(id), c.id]);
  if (!m?.foto) throw new Erro(404, 'Foto não encontrada.');
  return m.foto;
}
export const antesDe = (req: Request) => z.coerce.number().int().min(1).optional().parse(req.query.antes);

/** Lista do restaurante, da conversa mais recente para a mais antiga. */
export async function listarConversas(rid: string, busca: string) {
  await anotarRecebidas('equipe', 'restaurante_id', rid);
  return linhas(
    `SELECT c.id, cl.nome AS cliente, c.ultima_em, coalesce(p.mesa, mc.nome) AS mesa, p.numero AS pedido,
       u.texto, u.foto, u.autor, u.id <= c.cliente_leu AS lida, u.id <= c.cliente_recebeu AS recebida,
       (SELECT count(*)::int FROM mensagens m WHERE m.conversa_id = c.id AND m.autor = 'cliente' AND m.id > c.equipe_leu) AS nao_lidas
     FROM conversas c JOIN clientes cl ON cl.id = c.cliente_id LEFT JOIN mesas mc ON mc.id = c.mesa_id
       JOIN LATERAL (SELECT id, left(texto, 120) AS texto, foto IS NOT NULL AS foto, autor FROM mensagens WHERE conversa_id = c.id ORDER BY id DESC LIMIT 1) u ON true
       LEFT JOIN LATERAL (SELECT p.numero, m.nome AS mesa FROM pedidos p JOIN mesas m ON m.id = p.mesa_id WHERE p.cliente_id = c.cliente_id AND p.restaurante_id = c.restaurante_id
         AND p.criado_em > now() - interval '1 day' ORDER BY p.criado_em DESC LIMIT 1) p ON true
     WHERE c.restaurante_id = $1 AND ($2 = '' OR cl.nome ILIKE '%' || $2 || '%' OR coalesce(p.mesa, mc.nome) ILIKE '%' || $2 || '%' OR p.numero::text = $2)
     ORDER BY c.ultima_em DESC LIMIT 60`, [rid, busca.replace(/[%_\\]/g, '\\$&')]);
}

/** O cliente entrou com o Google e já tinha cadastro: as conversas deste aparelho vão para lá. O número das mensagens é geral, então a ordem se mantém. */
export async function juntarConversas(de: string, para: string, con: Conexao) {
  // Travadas até o fim: uma resposta da equipe neste instante espera, em vez de cair na conversa que vai sumir.
  const antes = await linhas<Conversa>('SELECT id, restaurante_id, cliente_id FROM conversas WHERE cliente_id = ANY($1) ORDER BY id FOR UPDATE', [[de, para]], con);
  await con.query(`UPDATE mensagens m SET conversa_id = b.id FROM conversas a JOIN conversas b ON b.restaurante_id = a.restaurante_id AND b.cliente_id = $2 WHERE a.cliente_id = $1 AND m.conversa_id = a.id`, [de, para]);
  // Na dúvida, fica como não lida: mostrar de novo é melhor que esconder.
  await con.query(`UPDATE conversas b SET cliente_leu = least(a.cliente_leu, b.cliente_leu), equipe_leu = least(a.equipe_leu, b.equipe_leu), ultima_em = greatest(a.ultima_em, b.ultima_em), silenciada = a.silenciada OR b.silenciada
    FROM conversas a WHERE a.cliente_id = $1 AND b.cliente_id = $2 AND a.restaurante_id = b.restaurante_id`, [de, para]);
  await con.query('DELETE FROM conversas a USING conversas b WHERE a.cliente_id = $1 AND b.cliente_id = $2 AND a.restaurante_id = b.restaurante_id', [de, para]);
  await con.query('UPDATE conversas SET cliente_id = $2 WHERE cliente_id = $1', [de, para]);
  return antes;
}

/** Depois de juntar ou apagar: quem está com a conversa aberta fica sabendo na hora. */
export const avisarQueMudaram = (cs: Conversa[]) => cs.forEach((c) => contar(c, 'mudou', 'cliente', 'equipe'));

export async function silenciar(c: Conversa, corpo: unknown) {
  const { silenciada } = z.object({ silenciada: z.boolean() }).parse(corpo);
  await uma('UPDATE conversas SET silenciada = $2 WHERE id = $1', [c.id, silenciada]);
  contar(c, 'mudou', 'cliente', 'equipe');
  return { ok: true };
}
