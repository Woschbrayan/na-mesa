import { useEffect, useRef, useState } from 'react';
import { useDados, useTelaAcesa, type Pedido } from '../api';
import { tocar as emitirSom } from '../som';
import { imprimirComanda } from './comanda';

export type Setor = 'tudo' | 'cozinha' | 'bar';
export type Fila = { pedidos: Pedido[]; chamados: { id: string; mesa: string; criado_em: string }[]; aberto: boolean; pausado: 'cozinha' | 'bar' | null; suspenso: boolean; noHorario: boolean; falta: { itens: boolean; mesas: boolean; pagamento: boolean } };
export type Turno = ReturnType<typeof useTurno>;

/** Fila, som e impressão. Fica acima das abas: a equipe abre o Cardápio e os pedidos continuam tocando e imprimindo. */
export function useTurno(rid: string, nome: string, sessaoCaiu: () => void) {
  const fila = useDados<Fila>(`/painel/r/${rid}/pedidos`, `/painel/r/${rid}/eventos`);
  const [setor, setSetor] = useState<Setor>(() => (localStorage.getItem('setor') as Setor) || 'tudo');
  // O setor que imprime fica fixo quando se liga. Mudar o filtro da tela para espiar o bar não pode parar as comandas da cozinha.
  const [imprimindo, setImprimindo] = useState(() => localStorage.getItem('imprimir') as Setor | '' || '');
  const som = useSom(fila.dados);
  useTelaAcesa();
  const { dados, erro } = fila;
  useEffect(() => { if (erro?.status === 401) sessaoCaiu(); }, [erro, sessaoCaiu]);

  // Cada comanda sai uma vez neste aparelho, mesmo recarregando a página ou ficando sem conexão.
  // A marca guarda o lugar: se o cliente muda de mesa, sai outra comanda avisando.
  const guardados = `impressos:${rid}`;
  const emAberto = (d: Fila | null) => (d?.pedidos ?? []).filter((p) => p.status === 'em_andamento')
    .flatMap((p) => p.preparos.filter((x) => x.status !== 'entregue').map((x) => ({ p, x, id: `${p.id}|${x.setor}|`, marca: `${p.id}|${x.setor}|${p.mesa}` })));
  useEffect(() => {
    if (!dados || !imprimindo) return;
    const ja: string[] = JSON.parse(localStorage.getItem(guardados) ?? '[]');
    const sair = emAberto(dados).filter((n) => imprimindo === 'tudo' || n.x.setor === imprimindo)
      .map((n) => ({ ...n, mudou: ja.some((i) => i.startsWith(n.id)) && ja.filter((i) => i.startsWith(n.id)).at(-1) !== n.marca }))
      .filter((n) => n.mudou || (n.x.status === 'novo' && !ja.includes(n.marca)));
    if (!sair.length) return;
    // Marca antes de imprimir, para duas abas no mesmo aparelho não repetirem.
    localStorage.setItem(guardados, JSON.stringify([...ja, ...sair.map((n) => n.marca)].slice(-800)));
    sair.forEach((n) => imprimirComanda(n.p, n.x.setor, nome, n.mudou));
  }, [dados, imprimindo, nome, guardados]);

  return {
    ...fila, som, setor, imprimindo,
    mudarSetor: (s: Setor) => { localStorage.setItem('setor', s); setSetor(s); },
    alternarImpressao: () => {
      const vai = imprimindo ? '' : setor;
      // Ao ligar, o que já está na tela não é impresso: só o que chegar daqui em diante.
      if (vai) localStorage.setItem(guardados, JSON.stringify(emAberto(dados).map((n) => n.marca)));
      localStorage.setItem('imprimir', vai);
      setImprimindo(vai);
    },
  };
}

/** Toca quando chega preparo novo ou chamado. O navegador só libera som depois de um toque na tela. */
function useSom(dados: Fila | null) {
  const ctx = useRef<AudioContext | null>(null);
  const vistos = useRef<Set<string> | null>(null);
  const [quer, setQuer] = useState(() => localStorage.getItem('som') === '1');
  const [pronto, setPronto] = useState(false);
  const tocar = (notas = [660, 880, 1175]) => { emitirSom(notas, ctx.current); };
  const ligar = () => { if (!ctx.current) { ctx.current = new AudioContext(); setPronto(true); tocar(); } };
  useEffect(() => {
    if (!dados) return;
    const ids = [...dados.pedidos.map((p) => p.id + p.status + p.mesa), ...dados.chamados.map((c) => c.id)];
    if (vistos.current && ids.some((i) => !vistos.current!.has(i))) tocar();
    vistos.current = new Set(ids);
  }, [dados]);
  // Depois de recarregar a página, o primeiro toque em qualquer lugar religa o som.
  useEffect(() => {
    if (!quer || pronto) return;
    document.addEventListener('click', ligar);
    return () => document.removeEventListener('click', ligar);
  }, [quer, pronto]);
  useEffect(() => () => { ctx.current?.close(); ctx.current = null; }, []);
  return {
    ligado: quer && pronto, esperandoToque: quer && !pronto, tocar,
    alternar: () => {
      const vai = !(quer && pronto);
      localStorage.setItem('som', vai ? '1' : '0');
      setQuer(vai);
      if (vai) ligar(); else { ctx.current?.close(); ctx.current = null; setPronto(false); }
    },
  };
}
