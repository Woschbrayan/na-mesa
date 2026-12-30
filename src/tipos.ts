import { Beer, Coffee, Fish, IceCreamCone, Pizza, Sandwich, Umbrella, UtensilsCrossed } from 'lucide-react';

/** Tipos de casa. A mesma lista vale no banco (migração 009) e em rotas-painel.ts. */
export const TIPOS = {
  restaurante: { nome: 'Restaurante', Icone: UtensilsCrossed },
  bar: { nome: 'Bar', Icone: Beer },
  lanchonete: { nome: 'Lanchonete', Icone: Sandwich },
  pizzaria: { nome: 'Pizzaria', Icone: Pizza },
  cafeteria: { nome: 'Cafeteria', Icone: Coffee },
  japones: { nome: 'Japonês', Icone: Fish },
  doceria: { nome: 'Doces e sorvetes', Icone: IceCreamCone },
  quiosque: { nome: 'Quiosque', Icone: Umbrella },
};
export type Tipo = keyof typeof TIPOS;
/** Sem foto de capa, entra a foto do tipo da casa. */
export const capaDe = (r: { capa_url: string | null; tipo: Tipo }) => r.capa_url ?? `/capas/${r.tipo}.webp`;
