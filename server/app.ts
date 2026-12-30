import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { Erro } from './comum.ts';
import { producao } from './config.ts';
import { uma } from './db.ts';
import { admin } from './rotas-admin.ts';
import { cliente } from './rotas-cliente.ts';
import { conta } from './rotas-conta.ts';
import { mercadopagoRotas } from './rotas-mercadopago.ts';
import { painel, PASTA_FOTOS } from './rotas-painel.ts';

export function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  if (producao) app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: producao ? { directives: { upgradeInsecureRequests: null, imgSrc: ["'self'", 'data:', 'blob:'] } } : false, strictTransportSecurity: producao }));

  app.get('/m/:token', async (req, res) => {
    const m = await uma('SELECT r.slug, m.token FROM mesas m JOIN restaurantes r ON r.id = m.restaurante_id WHERE m.token = $1 AND m.ativa', [req.params.token]);
    res.redirect(m ? `/r/${m.slug}?mesa=${m.token}` : '/?qr=invalido');
  });
  app.use('/fotos', express.static(PASTA_FOTOS, { maxAge: '30d', immutable: true }));

  app.get('/saude', async (_req, res) => { await uma('SELECT 1'); res.json({ ok: true }); });

  // Outro site não consegue enviar este cabeçalho em nome do usuário (proteção CSRF).
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const webhook = req.path === '/mercadopago/webhook'; // este se protege por assinatura
    if (!['GET', 'HEAD'].includes(req.method) && !webhook && req.headers['x-na-mesa'] !== '1') throw new Erro(403, 'Requisição não permitida.');
    next();
  }, express.json({ limit: '100kb' }));
  app.use('/api/mercadopago', mercadopagoRotas);
  app.use('/api', conta);
  app.use('/api/admin', admin);
  app.use('/api/painel', painel);
  app.use('/api', cliente);
  app.use('/api', () => { throw new Erro(404, 'Não encontrado.'); });
  return app;
}

export function tratarErros(e: any, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(e);
  if (e instanceof Erro) return void res.status(e.status).json({ erro: e.message });
  if (e instanceof ZodError) return void res.status(400).json({ erro: e.issues[0].message });
  if (e instanceof MulterError) return void res.status(400).json({ erro: 'A foto pode ter no máximo 10 MB.' });
  if (e?.type?.startsWith?.('entity.')) return void res.status(400).json({ erro: 'Dados inválidos.' });
  console.error(e);
  res.status(500).json({ erro: 'Algo deu errado do nosso lado. Tente de novo.' });
}
