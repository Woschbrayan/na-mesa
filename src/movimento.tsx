import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { Janela } from './pecas';
import { novaChave } from './api';

/** Movimento completo ou reduzido. Segue o aparelho até a pessoa escolher aqui. */
// Link com ?movimento=cheio já abre com tudo ligado.
try { const m = new URLSearchParams(location.search).get('movimento'); if (m === 'cheio' || m === 'menos') localStorage.setItem('movimento', m); } catch { /* sem armazenamento */ }
const pediuMenos = matchMedia('(prefers-reduced-motion: reduce)');
export const movimentoCheio = () => { try { const g = localStorage.getItem('movimento'); if (g) return g === 'cheio'; } catch { /* sem armazenamento */ } return !pediuMenos.matches; };
const aplicar = () => { document.documentElement.dataset.mov = movimentoCheio() ? 'cheio' : 'menos'; };
aplicar();
pediuMenos.addEventListener('change', aplicar);
export function MudarMovimento({ className }: { className?: string }) {
  const [cheio, setCheio] = useState(movimentoCheio);
  return <button type="button" className={className} aria-pressed={cheio} onClick={() => { try { localStorage.setItem('movimento', cheio ? 'menos' : 'cheio'); } catch { /* vale só até fechar */ } document.documentElement.dataset.mov = cheio ? 'menos' : 'cheio'; setCheio(!cheio); if (!cheio) deuCerto('Animações completas ligadas.'); }}>Animações completas: {cheio ? 'sim' : 'não'}</button>;
}

/** Deu certo: o aro gira e se fecha, o visto se desenha e o conjunto dá um pulinho. */
export const Certo = ({ tamanho = 28 }: { tamanho?: number }) => (
  <svg className="sinal certo" width={tamanho} height={tamanho} viewBox="0 0 52 52" aria-hidden="true">
    <circle className="fundo" cx="26" cy="26" r="24" /><circle className="aro" cx="26" cy="26" r="22" pathLength="100" />
    <path className="traco" d="M15 27.5l7.5 7.5L37.5 19" pathLength="100" />
  </svg>
);
/** Deu errado: o X se desenha e balança a cabeça. */
export const Errado = ({ tamanho = 28 }: { tamanho?: number }) => (
  <svg className="sinal errado" width={tamanho} height={tamanho} viewBox="0 0 52 52" aria-hidden="true">
    <circle className="fundo" cx="26" cy="26" r="24" /><circle className="aro" cx="26" cy="26" r="22" pathLength="100" />
    <path className="traco" d="M18 18l16 16" pathLength="100" /><path className="traco dois" d="M34 18L18 34" pathLength="100" />
  </svg>
);
/** Prato com tampa que abre e solta vapor. É o "carregando" do produto. */
export const Espera = ({ tamanho = 64 }: { tamanho?: number }) => (
  <svg className="espera" width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
    <g className="vapor" fill="none" stroke="#ff6a13" strokeWidth="3.5" strokeLinecap="round"><path d="M24 40q-4-5 0-10t0-9" /><path d="M32 40q-4-5 0-10t0-9" /><path d="M40 40q-4-5 0-10t0-9" /></g>
    <g className="tampa"><circle cx="32" cy="17" r="3.5" fill="#17130f" /><path d="M11 45a21 23 0 0 1 42 0z" fill="#ff6a13" stroke="#17130f" strokeWidth="3" strokeLinejoin="round" /><path d="M18 40q2-9 9-12" fill="none" stroke="#ffc42e" strokeWidth="3.5" strokeLinecap="round" /></g>
    <rect x="5" y="47" width="54" height="7" rx="3.5" fill="#17130f" />
  </svg>
);

/** A foto do item voa até a sacola: mostra para onde ele foi. */
export function voar(de: Element | null, foto: string | null) {
  const a = de?.getBoundingClientRect();
  if (!a || !movimentoCheio()) return;
  // Espera a barra da sacola entrar na tela, se for o primeiro item.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const b = document.querySelector('.barra-sacola .conta')?.getBoundingClientRect(), n = document.createElement('div');
    const x = b ? b.x + b.width / 2 : innerWidth / 2, y = b ? Math.min(b.y + b.height / 2, innerHeight - 34) : innerHeight - 34;
    n.className = 'voando';
    if (foto) n.style.backgroundImage = `url("${foto}")`;
    n.style.left = `${a.x + a.width / 2 - 38}px`; n.style.top = `${a.y + a.height / 2 - 38}px`;
    document.body.append(n);
    const dx = x - a.x - a.width / 2, dy = y - a.y - a.height / 2;
    n.animate([{ transform: 'scale(1)', offset: 0 }, { transform: `translate(${dx * .35}px, ${dy * .35 - 90}px) scale(.95) rotate(-14deg)`, offset: .45 }, { transform: `translate(${dx}px, ${dy}px) scale(.2) rotate(20deg)`, opacity: .5, offset: 1 }], { duration: 620, easing: 'cubic-bezier(.4, .1, .5, 1)' }).finished.finally(() => n.remove());
  }));
}

/* Avisos: aparecem por cima de tudo, até das janelas, e somem sozinhos. */
type Aviso = { id: string; tipo: 'certo' | 'errado' | 'recado'; grupo?: string; texto: string; titulo?: string; acao?: { nome: string; fazer: () => void }; saindo?: boolean };
type Pergunta = { titulo: string; texto?: ReactNode; sim: string; nao?: string; perigo?: boolean; responder: (r: boolean) => void };
type Momento = { tipo: 'certo' | 'errado'; titulo: string; texto?: string; id: string };
type Estado = { janelas: HTMLElement[]; avisos: Aviso[]; pergunta: Pergunta | null; momento: Momento | null };
let estado: Estado = { janelas: [], avisos: [], pergunta: null, momento: null };
const ouvintes = new Set<() => void>();
const mudar = (x: Partial<Estado>) => { estado = { ...estado, ...x }; ouvintes.forEach((f) => f()); };
const assinarEstado = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

/** Abre o <dialog> e, ao fechar, devolve o foco a quem o abriu (sem isso, o teclado volta ao começo da página). */
export function useJanela(ref: RefObject<HTMLDialogElement | null>) {
  const antes = useRef<Element | null>(null);
  useEffect(() => {
    const d = ref.current!;
    antes.current ??= document.activeElement;
    if (!d.open) d.showModal();
    mudar({ janelas: [...estado.janelas, d] });
    return () => {
      mudar({ janelas: estado.janelas.filter((x) => x !== d) });
      if (!d.isConnected && antes.current instanceof HTMLElement && antes.current.isConnected) antes.current.focus({ preventScroll: true });
    };
  }, [ref]);
}

function tirar(id: string) {
  mudar({ avisos: estado.avisos.map((a) => (a.id === id ? { ...a, saindo: true } : a)) });
  setTimeout(() => mudar({ avisos: estado.avisos.filter((a) => a.id !== id) }), 220);
}
function mostrar(a: Omit<Aviso, 'id'>, ms: number) {
  const id = novaChave();
  // O mesmo aviso repetido, ou outra mensagem da mesma pessoa, troca o anterior, em vez de empilhar.
  mudar({ avisos: [...estado.avisos.filter((x) => (a.grupo ? x.grupo !== a.grupo : x.texto !== a.texto || x.tipo !== a.tipo)).slice(-2), { ...a, id }] });
  setTimeout(() => tirar(id), ms);
}
export const deuCerto = (texto: string) => mostrar({ tipo: 'certo', texto }, 3500);
export const deuErrado = (texto: string) => mostrar({ tipo: 'errado', texto }, 6000);
export const chegouMensagem = (grupo: string, titulo: string, texto: string, abrir: () => void) => mostrar({ tipo: 'recado', grupo, titulo, texto, acao: { nome: 'Abrir', fazer: abrir } }, 7000);
/** Pergunta antes de algo que não dá para desfazer. Resolve com true só se a pessoa confirmar. */
export const confirmar = (p: Omit<Pergunta, 'responder'>) => new Promise<boolean>((ok) => {
  estado.pergunta?.responder(false);
  mudar({ pergunta: { ...p, responder: (r) => { mudar({ pergunta: null }); ok(r); } } });
});
/** Tela cheia por um instante, só para o que importa: pagamento confirmado, tudo entregue. */
export const celebrar = (m: Omit<Momento, 'id'>) => mudar({ avisos: [], momento: { ...m, id: novaChave() } });

export function Movimento() {
  const { janelas, avisos, pergunta, momento } = useSyncExternalStore(assinarEstado, () => estado);
  const caixa = useRef<HTMLDivElement>(null);
  // Com janela aberta, o navegador desliga tudo o que está fora dela, inclusive um aviso por cima. Por isso ele muda para dentro.
  const onde = janelas.at(-1) ?? null;
  // Trocou de página com a pergunta aberta: ela era sobre a tela anterior.
  const pagina = useLocation().pathname;
  useEffect(() => () => estado.pergunta?.responder(false), [pagina]);
  // Navegador sem popover mostra por z-index.
  useEffect(() => {
    const c = caixa.current;
    // A janela que hospedava a lista pode ter acabado de sair da página; a lista volta para o lugar dela logo em seguida.
    if (!c?.showPopover || !c.isConnected) return;
    if (c.matches(':popover-open')) c.hidePopover();
    if (avisos.length) c.showPopover();
  }, [avisos.length, onde]);
  const lista = (
      <div ref={caixa} popover="manual" className="avisos" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso ${a.tipo}${a.saindo ? ' saindo' : ''}`}>
            {a.tipo === 'certo' ? <Certo /> : a.tipo === 'errado' ? <Errado /> : <span className="balao-aviso" aria-hidden="true"><i /><i /><i /></span>}
            <p>{a.titulo && <strong>{a.titulo}</strong>}{a.texto}</p>
            {/* Com janela aberta, abrir outra tela perderia o que está sendo preenchido. O contador do chat continua lá. */}
            {a.acao && !onde && <button className="botao pequeno" onClick={() => { tirar(a.id); a.acao!.fazer(); }}>{a.acao.nome}</button>}
          </div>
        ))}
      </div>
  );
  return (
    <>
      {onde ? createPortal(lista, onde) : lista}
      {pergunta && <Janela key={pergunta.titulo} titulo={pergunta.titulo} fechar={() => pergunta.responder(false)}>
        {pergunta.texto && <p>{pergunta.texto}</p>}
        <div className="acoes"><button className="botao claro" autoFocus onClick={() => pergunta.responder(false)}>{pergunta.nao ?? 'Voltar'}</button>
          <button className={pergunta.perigo ? 'botao perigo' : 'botao'} onClick={() => pergunta.responder(true)}>{pergunta.sim}</button></div>
      </Janela>}
      {momento && <TelaMomento key={momento.id} m={momento} />}
    </>
  );
}

function TelaMomento({ m }: { m: Momento }) {
  const ref = useRef<HTMLDialogElement>(null);
  useJanela(ref);
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSaindo(true), 2600);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { if (saindo) { const t = setTimeout(() => mudar({ momento: null }), 260); return () => clearTimeout(t); } }, [saindo]);
  return (
    <dialog ref={ref} className={`momento ${m.tipo}${saindo ? ' saindo' : ''}`} aria-label={m.titulo} onCancel={(e) => { e.preventDefault(); setSaindo(true); }} onClick={() => setSaindo(true)}>
      <div className="momento-sinal">{m.tipo === 'certo' ? <><span className="raios" aria-hidden="true">{Array.from({ length: 12 }, (_, n) => <i key={n} style={{ '--n': n } as React.CSSProperties} />)}</span><Certo tamanho={132} /></> : <Errado tamanho={132} />}</div>
      <h2>{m.titulo}</h2>{m.texto && <p>{m.texto}</p>}
      <button className="botao claro" autoFocus>Continuar</button>
    </dialog>
  );
}
