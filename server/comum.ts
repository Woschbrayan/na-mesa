import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { promisify } from 'node:util';
import { producao } from './config.ts';

export class Erro extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

export const novoToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const hash = (t: string) => createHash('sha256').update(t).digest('hex');

const scryptP = promisify(scrypt) as (s: string, sal: string, n: number) => Promise<Buffer>;
export async function criarSenha(senha: string) {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${(await scryptP(senha, sal, 64)).toString('hex')}`;
}
export async function conferirSenha(senha: string, guardada: string) {
  const [sal, h] = guardada.split(':');
  return timingSafeEqual(Buffer.from(h, 'hex'), await scryptP(senha, sal, 64));
}

// Chaves de terceiros (Mercado Pago) ficam cifradas no banco: vazar o backup não vaza o acesso às contas.
const chave = () => Buffer.from(process.env.CHAVE_SEGREDOS ?? '', 'hex');
export function cifrar(texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave(), iv);
  const corpo = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64');
}
export function decifrar(guardado: string) {
  const b = Buffer.from(guardado, 'base64');
  const d = createDecipheriv('aes-256-gcm', chave(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export function lerCookie(req: Request, nome: string) {
  const par = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${nome}=`));
  return par?.slice(nome.length + 1);
}
export function gravarCookie(res: Response, nome: string, valor: string, dias: number) {
  res.cookie(nome, valor, { httpOnly: true, sameSite: 'lax', secure: producao, path: '/', maxAge: dias * 864e5 });
}

// Avisos em tempo real (SSE). Serve para um processo só; com mais de um servidor,
// trocar este Map por LISTEN/NOTIFY do Postgres.
const canais = new Map<string, Set<Response>>();
export function assinar(canal: string, req: Request, res: Response) {
  if (req.destroyed || res.destroyed) return; // o celular desconectou antes de chegarmos aqui
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\ndata: conectado\n\n');
  const grupo = canais.get(canal) ?? new Set();
  canais.set(canal, grupo.add(res));
  const pulso = setInterval(() => res.write(': pulso\n\n'), 25_000);
  res.on('close', () => {
    clearInterval(pulso);
    grupo.delete(res);
    if (!grupo.size) canais.delete(canal);
  });
}
export function avisar(...nomes: string[]) {
  for (const n of nomes) canais.get(n)?.forEach((r) => r.write('data: mudou\n\n'));
}
/** Aviso com conteúdo pequeno. Vai com nome próprio, para as telas que só esperam "mudou" não recarregarem à toa. */
export function emitir(canal: string, evento: string, dados: object) {
  canais.get(canal)?.forEach((r) => r.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`));
}
