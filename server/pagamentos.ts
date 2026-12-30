import { pagamento } from './config.ts';
import { mercadopago } from './provedores/mercadopago.ts';
import { simulado } from './provedores/simulado.ts';
import type { Provedor } from './provedores/tipos.ts';

export const modoSimulado = pagamento === 'simulado';
/** null = instalação que só recebe no caixa. */
export const provedor: Provedor | null = { simulado, mercadopago, caixa: null }[pagamento];
/** Pix só aparece para o cliente se o restaurante conectou a própria conta. */
export const pixLigado = (r: { mp_acesso_cifrado: string | null }) => modoSimulado || (pagamento === 'mercadopago' && Boolean(r.mp_acesso_cifrado));
