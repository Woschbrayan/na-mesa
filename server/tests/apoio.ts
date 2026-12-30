import type { AddressInfo } from 'node:net';
import type { Express } from 'express';

export function subir(app: Express) {
  const s = app.listen(0);
  return { base: `http://localhost:${(s.address() as AddressInfo).port}`, fechar: () => { s.closeAllConnections(); s.close(); } };
}
/** Um "navegador": guarda os próprios cookies. */
export function navegador(base: () => string) {
  const cookies = new Map<string, string>();
  return async (metodo: string, rota: string, corpo?: unknown, extras: Record<string, string> = {}) => {
    const r = await fetch(`${base()}/api${rota}`, {
      method: metodo, redirect: 'manual', body: corpo ? JSON.stringify(corpo) : undefined,
      headers: { 'x-na-mesa': '1', 'content-type': 'application/json', cookie: [...cookies].map((c) => c.join('=')).join('; '), ...extras },
    });
    for (const c of r.headers.getSetCookie()) { const [n, v] = c.split(';')[0].split('='); cookies.set(n, v); }
    const texto = await r.text();
    return { status: r.status, corpo: r.headers.get('content-type')?.includes('json') ? JSON.parse(texto) : texto as any, destino: r.headers.get('location') ?? '' };
  };
}
