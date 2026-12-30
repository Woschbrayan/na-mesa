import { randomUUID } from 'node:crypto';
import type { Provedor } from './tipos.ts';

export const simulado: Provedor = {
  async criarPix({ valorCentavos }) {
    const ref = `sim_${randomUUID()}`;
    // De propósito não é um código Pix válido: nenhum banco consegue pagar.
    return { ref, copiaCola: `PAGAMENTO-DE-TESTE|${ref}|${valorCentavos}` };
  },
  async consultar() { return { situacao: 'pendente', valorCentavos: 0, referenciaExterna: null }; },
  async cancelar() {},
  async estornar() {},
};
