/** Pix que ainda pode ser pago ou precisa ser devolvido. Trocar a conta agora deixaria esse dinheiro sem dono. */
export const PIX_EM_ABERTO = `SELECT 1 FROM pedidos WHERE restaurante_id = $1 AND metodo = 'pix' AND (status IN ('aguardando_pagamento', 'em_andamento')
  OR pagamento_status = 'estorno_pendente' OR (pagamento_status = 'pendente' AND pagamento_ref IS NOT NULL AND criado_em > now() - interval '2 hours')) LIMIT 1`;

export type Situacao = {
  situacao: 'pendente' | 'pago' | 'cancelado' | 'estornado';
  valorCentavos: number;
  referenciaExterna: string | null;
};
export type DadosPix = { pedidoId: string; numero: number; restauranteId: string; valorCentavos: number; comissaoCentavos: number; restaurante: string; criadoEm: Date };

/** O restante do sistema só conhece este contrato. Toda operação pode ser repetida sem efeito duplo. */
export interface Provedor {
  criarPix(d: DadosPix): Promise<{ ref: string; copiaCola: string }>;
  consultar(ref: string, restauranteId: string): Promise<Situacao>;
  cancelar(ref: string, restauranteId: string): Promise<void>;
  estornar(ref: string, restauranteId: string, pedidoId: string): Promise<void>;
}
