import { networkInterfaces } from 'node:os';

const env = process.env;
/** No piloto, CADASTRO_ABERTO=nao impede que desconhecidos criem restaurantes. O administrador continua podendo. */
export const cadastroAberto = env.CADASTRO_ABERTO !== 'nao';
export const producao = env.NODE_ENV === 'production';
export const teste = env.NODE_ENV === 'test';
export const pagamento = (env.PAGAMENTO || (producao ? 'caixa' : 'simulado')) as 'simulado' | 'mercadopago' | 'caixa';

const obrigatorias = (motivo: string, nomes: string[]) => {
  const faltam = nomes.filter((n) => !env[n]);
  if (faltam.length) throw new Error(`Faltam variáveis no .env (${motivo}): ${faltam.join(', ')}`);
};

if (!['simulado', 'mercadopago', 'caixa'].includes(pagamento)) throw new Error('PAGAMENTO deve ser simulado, mercadopago ou caixa.');
if (producao) {
  if (pagamento === 'simulado') throw new Error('Pagamento simulado não pode rodar em produção. Use PAGAMENTO=mercadopago ou PAGAMENTO=caixa.');
  obrigatorias('produção', ['DATABASE_URL', 'URL_PUBLICA']);
  if (!env.URL_PUBLICA!.startsWith('https://')) throw new Error('URL_PUBLICA precisa começar com https:// em produção.');
}
if (pagamento === 'mercadopago') {
  obrigatorias('Mercado Pago', ['MP_CLIENT_ID', 'MP_CLIENT_SECRET', 'MP_WEBHOOK_SEGREDO', 'CHAVE_SEGREDOS', 'URL_PUBLICA']);
  if (Buffer.from(env.CHAVE_SEGREDOS!, 'hex').length !== 32) throw new Error('CHAVE_SEGREDOS precisa ter 64 caracteres hexadecimais. Gere com: openssl rand -hex 32');
}

export const mp = {
  clientId: env.MP_CLIENT_ID ?? '',
  clientSecret: env.MP_CLIENT_SECRET ?? '',
  segredoWebhook: env.MP_WEBHOOK_SEGREDO ?? '',
  api: (teste && env.MP_API) || 'https://api.mercadopago.com',
};
export const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
  ? { id: env.GOOGLE_CLIENT_ID, segredo: env.GOOGLE_CLIENT_SECRET, api: (teste && env.GOOGLE_API) || 'https://oauth2.googleapis.com' } : null;
export const smtp = env.SMTP_URL ? { url: env.SMTP_URL, de: env.EMAIL_REMETENTE || 'Na Mesa' } : null;
/** Sem SMTP em produção não há como mandar o link, então a tela não oferece a opção. */
export const podeRecuperarSenha = Boolean(smtp) || !producao;
export const contato = env.EMAIL_CONTATO || null;

export function urlPublica() {
  if (env.URL_PUBLICA) return env.URL_PUBLICA.replace(/\/$/, '');
  const ip = env.HOST === '0.0.0.0'
    && Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address;
  return `http://${ip || 'localhost'}:${env.PORT || 5210}`;
}
