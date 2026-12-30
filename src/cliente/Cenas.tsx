/** Desenhos animados do andamento. São só enfeite: o texto ao lado diz a mesma coisa. */
const P = '#17130f', L = '#ff6a13', A = '#ffc42e';
const traco = { fill: 'none', stroke: P, strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export type NomeCena = 'pagar' | 'novo' | 'fogo' | 'copo' | 'pronto' | 'entregue';

export function Cena({ nome }: { nome: NomeCena }) {
  return <svg className={`cena cena-${nome}`} viewBox="0 0 120 120" aria-hidden="true">{DESENHOS[nome]}</svg>;
}

const Fumaca = () => <g className="fumaca" {...traco} strokeWidth={3.5}><path d="M46 44c-5-6 5-9 0-16" /><path d="M60 40c-5-6 5-9 0-16" /><path d="M74 44c-5-6 5-9 0-16" /></g>;

const DESENHOS: Record<NomeCena, React.ReactNode> = {
  // Celular com a moeda caindo dentro
  pagar: <><g className="moeda"><circle cx="60" cy="22" r="12" fill={A} stroke={P} strokeWidth="4" /><path d="M60 17v10" {...traco} strokeWidth={3} /></g>
    <rect x="38" y="40" width="44" height="70" rx="8" fill="#fff" stroke={P} strokeWidth="4" /><path d="M54 48h12" {...traco} /><path className="pulsa" d="M50 74h20M50 86h12" {...traco} stroke={L} /></>,
  // Comanda saindo da impressora
  novo: <><g className="papel"><path d="M38 54h44v44l-7.3-5-7.3 5-7.4-5-7.4 5-7.3-5-7.3 5z" fill="#fff" stroke={P} strokeWidth="4" strokeLinejoin="round" /><path className="linha l1" d="M47 66h26" pathLength="100" {...traco} strokeWidth={3.5} /><path className="linha l2" d="M47 77h17" pathLength="100" {...traco} strokeWidth={3.5} /></g>
    <path d="M24 30h72a6 6 0 0 1 6 6v18H18V36a6 6 0 0 1 6-6z" fill={L} stroke={P} strokeWidth="4" strokeLinejoin="round" /><path d="M32 54h56" {...traco} strokeWidth={5} /><circle className="luz" cx="88" cy="42" r="4" fill={A} stroke={P} strokeWidth="2.5" /></>,
  // Frigideira jogando a comida
  fogo: <><Fumaca /><g className="frigideira"><g className="comida"><circle cx="50" cy="66" r="6" fill={A} stroke={P} strokeWidth="3.5" /></g><g className="comida c2"><rect x="60" y="59" width="13" height="11" rx="3.5" fill={L} stroke={P} strokeWidth="3.5" /></g>
    <path d="M28 74h62c0 12-9 18-20 18H48c-11 0-20-6-20-18z" fill={P} /><path d="M90 77h22" {...traco} strokeWidth={8} /></g>
    <g className="chamas"><path d="M46 112c-6-5-1-9 0-14 5 4 8 9 2 14z" fill={L} /><path d="M60 114c-7-6-1-11 0-17 6 5 9 11 2 17z" fill={A} /><path d="M74 112c-6-5-1-9 0-14 5 4 8 9 2 14z" fill={L} /></g></>,
  // Copo enchendo, com gelo e canudo
  copo: <><defs><clipPath id="dentro-copo"><path d="M35 36h50l-6 66H41z" /></clipPath></defs><path d="M66 60L78 14h12" {...traco} stroke={L} strokeWidth={5} />
    <g clipPath="url(#dentro-copo)"><g className="liquido"><path d="M-20 50q10-7 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0v70H-20z" fill={A} /></g><g className="gelo"><rect x="44" y="56" width="14" height="14" rx="3" fill="#fff" stroke={P} strokeWidth="3" transform="rotate(12 51 63)" /></g><g className="gelo g2"><rect x="61" y="62" width="13" height="13" rx="3" fill="#fff" stroke={P} strokeWidth="3" transform="rotate(-14 67 68)" /></g>
      <circle className="bolha" cx="50" cy="94" r="2.5" fill="#fff" /><circle className="bolha b2" cx="62" cy="96" r="2" fill="#fff" /><circle className="bolha b3" cx="70" cy="93" r="2.5" fill="#fff" /></g>
    <path d="M35 36h50l-6 66H41z" {...traco} /></>,
  // Sineta tocando
  pronto: <><g className="ondas" {...traco} stroke={L}><path d="M22 52c-4 6-5 13-4 20" /><path d="M98 52c4 6 5 13 4 20" /></g><g className="sineta"><path d="M60 34v-8" {...traco} strokeWidth={6} /><circle cx="60" cy="23" r="5" fill={P} /><path d="M28 84a32 46 0 0 1 64 0z" fill={A} stroke={P} strokeWidth="4" strokeLinejoin="round" /><path d="M42 72c1-9 5-17 12-21" {...traco} stroke="#fff" /></g><rect x="20" y="84" width="80" height="12" rx="6" fill={P} /></>,
  // Prato servido
  entregue: <><circle className="prato" cx="60" cy="62" r="40" fill="#fff" stroke={P} strokeWidth="4" /><circle cx="60" cy="62" r="27" fill={L} stroke={P} strokeWidth="3" /><path className="visto" d="M47 63l9 10 18-20" pathLength="100" {...traco} strokeWidth={7} />
    <g className="brilhos" fill={A} stroke={P} strokeWidth="2.5"><path d="M16 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" /><path d="M104 84l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" /></g></>,
};
