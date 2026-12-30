import { createHmac, timingSafeEqual } from 'node:crypto';
import { cifrar, decifrar, Erro } from '../comum.ts';
import { mp, urlPublica } from '../config.ts';
import { linhas, uma } from '../db.ts';
import { PIX_EM_ABERTO, type Provedor, type Situacao } from './tipos.ts';

// Fonte dos formatos: documentação oficial (checkout-api-payments) e SDK oficial mercadopago 3.7.0.

class ErroMp extends Error {
  constructor(public status: number, detalhe: string) { super(`Mercado Pago respondeu ${status}: ${detalhe}`); }
}

async function chamar(metodo: string, rota: string, op: { acesso?: string; corpo?: unknown; chave?: string }) {
  const r = await fetch(mp.api + rota, {
    method: metodo,
    signal: AbortSignal.timeout(15_000),
    headers: {
      'Content-Type': 'application/json',
      ...(op.acesso && { Authorization: `Bearer ${op.acesso}` }),
      ...(op.chave && { 'X-Idempotency-Key': op.chave }),
    },
    body: op.corpo === undefined ? undefined : JSON.stringify(op.corpo),
  });
  const dados: any = await r.json().catch(() => ({}));
  // Só a mensagem do erro vai para o log; nunca o corpo enviado nem a chave de acesso.
  if (!r.ok) throw new ErroMp(r.status, String(dados?.message ?? dados?.error ?? 'sem detalhe').slice(0, 200));
  return dados;
}

async function acessoDe(restauranteId: string) {
  const r = await uma('SELECT mp_acesso_cifrado FROM restaurantes WHERE id = $1', [restauranteId]);
  if (!r?.mp_acesso_cifrado) throw new Erro(409, 'O Pix deste restaurante não está ligado agora. Pague no caixa.');
  return decifrar(r.mp_acesso_cifrado);
}

const SITUACOES: Record<string, Situacao['situacao']> = {
  approved: 'pago', cancelled: 'cancelado', rejected: 'cancelado', refunded: 'estornado', charged_back: 'estornado',
};
const traduzir = (p: any): Situacao => ({
  situacao: SITUACOES[p.status] ?? 'pendente',
  valorCentavos: Math.round(Number(p.transaction_amount) * 100),
  referenciaExterna: p.external_reference ?? null,
});

export const mercadopago: Provedor = {
  async criarPix(d) {
    const p = await chamar('POST', '/v1/payments', {
      acesso: await acessoDe(d.restauranteId),
      chave: `pix-${d.pedidoId}`,
      corpo: {
        transaction_amount: d.valorCentavos / 100,
        payment_method_id: 'pix',
        description: `Pedido ${d.numero} - ${d.restaurante}`.slice(0, 200),
        external_reference: d.pedidoId,
        notification_url: `${urlPublica()}/api/mercadopago/webhook`,
        // O Mercado Pago exige pelo menos 30 minutos. Conta da criação do pedido para repetir o envio sempre igual. Nós cancelamos antes, quando o pedido expira.
        date_of_expiration: new Date(d.criadoEm.getTime() + 55 * 60_000).toISOString(),
        // O campo é obrigatório e não pedimos e-mail ao cliente.
        payer: { email: `pedido-${d.pedidoId}@${new URL(urlPublica()).hostname}` },
        ...(d.comissaoCentavos > 0 && { application_fee: d.comissaoCentavos / 100 }),
      },
    });
    const copiaCola = p.point_of_interaction?.transaction_data?.qr_code;
    if (!p.id || !copiaCola) throw new Error('Mercado Pago não devolveu o código Pix.');
    return { ref: String(p.id), copiaCola };
  },
  async consultar(ref, rid) {
    return traduzir(await chamar('GET', `/v1/payments/${encodeURIComponent(ref)}`, { acesso: await acessoDe(rid) }));
  },
  async cancelar(ref, rid) {
    await chamar('PUT', `/v1/payments/${encodeURIComponent(ref)}`, { acesso: await acessoDe(rid), corpo: { status: 'cancelled' } });
  },
  async estornar(ref, rid, pedidoId) {
    // Se uma tentativa anterior funcionou mas a resposta se perdeu, não estorna de novo.
    if ((await this.consultar(ref, rid)).situacao === 'estornado') return;
    await chamar('POST', `/v1/payments/${encodeURIComponent(ref)}/refunds`, { acesso: await acessoDe(rid), chave: `estorno-${pedidoId}`, corpo: {} });
  },
};

/** Confere se o aviso veio mesmo do Mercado Pago (mesma fórmula do SDK oficial). */
export function assinaturaValida(cabecalho: string | undefined, requestId: string | undefined, dataId: string | undefined) {
  const partes = Object.fromEntries((cabecalho ?? '').split(',').map((p) => p.trim().split('=') as [string, string]));
  if (!partes.ts || !partes.v1) return false;
  const texto = [dataId && `id:${dataId}`, requestId && `request-id:${requestId}`, `ts:${partes.ts}`].filter(Boolean).join(';') + ';';
  const certa = Buffer.from(createHmac('sha256', mp.segredoWebhook).update(texto).digest('hex'));
  const veio = Buffer.from(partes.v1);
  return certa.length === veio.length && timingSafeEqual(certa, veio);
}

export const RETORNO = () => `${urlPublica()}/api/mercadopago/retorno`;
export function urlAutorizacao(estado: string, desafio: string) {
  return `https://auth.mercadopago.com/authorization?${new URLSearchParams({
    client_id: mp.clientId, response_type: 'code', platform_id: 'mp', state: estado, redirect_uri: RETORNO(),
    code_challenge: desafio, code_challenge_method: 'S256' })}`;
}

async function guardar(restauranteId: string, t: any) {
  if (!t.access_token) throw new Error('Mercado Pago não devolveu a chave de acesso.');
  await uma(
    `UPDATE restaurantes SET mp_usuario = coalesce($2, mp_usuario), mp_acesso_cifrado = $3,
       mp_renovacao_cifrada = coalesce($4, mp_renovacao_cifrada), mp_expira_em = now() + make_interval(secs => $5) WHERE id = $1`,
    [restauranteId, t.user_id ? String(t.user_id) : null, cifrar(t.access_token), t.refresh_token ? cifrar(t.refresh_token) : null, Number(t.expires_in) || 180 * 86400]);
}
export async function concluirConexao(restauranteId: string, codigo: string, verificador: string) {
  const acesso = await chamar('POST', '/oauth/token', { corpo: {
    client_id: mp.clientId, client_secret: mp.clientSecret, grant_type: 'authorization_code', code: codigo, redirect_uri: RETORNO(), code_verifier: verificador } });
  const atual = await uma('SELECT mp_usuario FROM restaurantes WHERE id = $1', [restauranteId]);
  if (atual?.mp_usuario && String(atual.mp_usuario) !== String(acesso.user_id) && await uma(PIX_EM_ABERTO, [restauranteId]))
    throw new Error('Outra conta já está conectada e tem Pix em aberto.');
  await guardar(restauranteId, acesso);
}
/** O acesso vale 180 dias. Renova quando faltam 30. */
export async function renovarAcessos() {
  const lista = await linhas(`SELECT id, mp_renovacao_cifrada FROM restaurantes WHERE mp_renovacao_cifrada IS NOT NULL AND mp_expira_em < now() + interval '30 days'`);
  for (const r of lista) {
    try {
      await guardar(r.id, await chamar('POST', '/oauth/token', { corpo: {
        client_id: mp.clientId, client_secret: mp.clientSecret, grant_type: 'refresh_token', refresh_token: decifrar(r.mp_renovacao_cifrada) } }));
    } catch (e) { console.error(`Não renovei o Mercado Pago do restaurante ${r.id}:`, (e as Error).message); }
  }
}
