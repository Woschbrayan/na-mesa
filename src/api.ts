import { useCallback, useEffect, useRef, useState } from 'react';
import { deuCerto } from './movimento';

export class ErroApi extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

export async function api<T = any>(metodo: string, rota: string, corpo?: unknown, limite?: number): Promise<T> {
  const arquivo = corpo instanceof FormData;
  let r: Response;
  // Com 4G ruim a chamada pode ficar pendurada por minutos sem dar erro.
  const corte = limite ? new AbortController() : null, relogio = corte && setTimeout(() => corte.abort(), limite);
  try {
    r = await fetch(`/api${rota}`, {
      method: metodo,
      headers: { 'x-na-mesa': '1', ...(corpo && !arquivo ? { 'content-type': 'application/json' } : {}) },
      body: arquivo ? corpo : corpo ? JSON.stringify(corpo) : undefined, signal: corte?.signal,
    });
  } catch {
    if (relogio) clearTimeout(relogio);
    throw new ErroApi(0, 'Sem conexão. Confira a internet e tente de novo.');
  }
  const dados = await r.json().catch(() => null);
  if (relogio) clearTimeout(relogio);
  if (corte?.signal.aborted) throw new ErroApi(0, 'Sem conexão. Confira a internet e tente de novo.');
  if (!r.ok) throw new ErroApi(r.status, dados?.erro ?? 'Algo deu errado. Tente de novo.');
  return dados;
}

export type EventoConversa = { conversa: string; tipo: 'mudou' | 'digitando' | 'visto' };
type Ouvinte = { ligou?: () => void; mudou?: () => void; conversa?: (e: EventoConversa) => void; estado?: (ok: boolean) => void };
const ligacoes = new Map<string, { ouvintes: Set<Ouvinte>; fechar: () => void }>();
/** Avisos do servidor. Uma ligação só por canal, dividida por todas as partes da tela: o navegador permite poucas por site. */
export function ouvir(canal: string, o: Ouvinte) {
  let l = ligacoes.get(canal);
  if (!l) {
    const ouvintes = new Set<Ouvinte>();
    let es: EventSource, espera: ReturnType<typeof setTimeout>;
    const ligar = () => {
      es = new EventSource(`/api${canal}`);
      es.onmessage = (e) => ouvintes.forEach((x) => { x.estado?.(true); (e.data === 'conectado' ? x.ligou : x.mudou)?.(); });
      es.addEventListener('conversa', (e) => { const d = JSON.parse(e.data); ouvintes.forEach((x) => x.conversa?.(d)); });
      es.onerror = () => {
        ouvintes.forEach((x) => x.estado?.(false));
        // Com resposta de erro (servidor reiniciando) o navegador desiste de vez. Nós não.
        if (es.readyState === EventSource.CLOSED) { clearTimeout(espera); espera = setTimeout(ligar, 4000); }
      };
    };
    ligar();
    l = { ouvintes, fechar: () => { es.close(); clearTimeout(espera); } };
    ligacoes.set(canal, l);
  }
  const { ouvintes, fechar } = l;
  ouvintes.add(o);
  return () => {
    ouvintes.delete(o);
    // Espera um instante: ao trocar de tela, a próxima costuma usar a mesma ligação.
    setTimeout(() => { if (!ouvintes.size && ligacoes.get(canal)?.ouvintes === ouvintes) { ligacoes.delete(canal); fechar(); } }, 800);
  };
}

/** Busca dados e, se houver canal, atualiza sozinho quando o servidor avisa. */
export function useDados<T = any>(rota: string | null, canal?: string | null, evento: 'mudou' | 'conversa' = 'mudou') {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [conectado, setConectado] = useState(true);
  const [respondeu, setRespondeu] = useState(false);
  const vez = useRef(0), aplicada = useRef(0);
  const recarregar = useCallback(async () => {
    if (!rota) return;
    const minha = ++vez.current;
    try {
      const d = await api<T>('GET', rota);
      // Aceita toda resposta mais nova que a da tela: com avisos em sequência e internet lenta, esperar só a última deixaria a fila parada.
      if (minha > aplicada.current) { aplicada.current = minha; setDados(d); setErro(null); setRespondeu(true); setConectado(true); }
    } catch (e) {
      if (minha === vez.current) { setErro(e as ErroApi); setConectado(false); }
    }
  }, [rota]);
  // Mudou o que se busca: não deixa o resultado antigo na tela como se fosse o novo.
  useEffect(() => { aplicada.current = vez.current; setDados(null); setErro(null); recarregar(); }, [recarregar]);
  useEffect(() => {
    if (!canal) return;
    const parar = ouvir(canal, { ligou: recarregar, estado: (ok) => setConectado(ok),
      mudou: () => { if (evento === 'mudou') recarregar(); }, conversa: (e) => { if (evento === 'conversa' && e.tipo !== 'digitando') recarregar(); } });
    const voltou = () => { if (!document.hidden) recarregar(); };
    document.addEventListener('visibilitychange', voltou);
    // Reserva: mesmo que o aviso se perca, nada fica mais de 30 segundos escondido.
    const reserva = setInterval(voltou, 30_000);
    return () => { parar(); clearInterval(reserva); document.removeEventListener('visibilitychange', voltou); };
  }, [canal, evento, recarregar]);
  // Falhou por falta de sinal: tenta sozinho até conseguir, sem a pessoa precisar tocar em nada.
  const semRede = Boolean(erro && (erro.status === 0 || erro.status >= 500));
  useEffect(() => {
    if (!semRede) return;
    const t = setInterval(recarregar, 8000);
    window.addEventListener('online', recarregar);
    return () => { clearInterval(t); window.removeEventListener('online', recarregar); };
  }, [semRede, recarregar]);
  return { dados, erro, conectado, respondeu, recarregar };
}

/** Executa uma ação guardando "ocupado" e a mensagem de erro para mostrar na tela. */
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  /** Se `certo` for informado, mostra o aviso animado quando terminar bem. */
  const fazer = useCallback(async (fn: () => Promise<unknown>, certo?: string) => {
    setOcupado(true);
    setErro('');
    try { await fn(); if (certo) deuCerto(certo); return true; } catch (e) { setErro((e as Error).message); return false; } finally { setOcupado(false); }
  }, []);
  return { ocupado, erro, setErro, fazer };
}

/** Mantém a tela acesa: o tablet da cozinha não pode apagar no meio do turno. */
export function useTelaAcesa() {
  useEffect(() => {
    let trava: WakeLockSentinel | undefined, saiu = false;
    const pedir = async () => {
      if (document.hidden || !navigator.wakeLock) return;
      const t = await navigator.wakeLock.request('screen').catch(() => undefined);
      if (saiu) t?.release(); else trava = t;
    };
    pedir();
    document.addEventListener('visibilitychange', pedir);
    return () => { saiu = true; document.removeEventListener('visibilitychange', pedir); trava?.release(); };
  }, []);
}

export function useAgora(ms = 15_000) {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return agora;
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reais = (centavos: number) => moeda.format(centavos / 100);
export const hora = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const minutosDesde = (d: string, agora: number) => Math.max(0, Math.floor((agora - Date.parse(d)) / 60_000));

export type Grupo = { id: string; nome: string; minimo: number; maximo: number; opcoes: { id: string; nome: string; preco_centavos: number; disponivel: boolean }[] };
export type Horarios = ({ de: string; ate: string } | null)[];
export type Config = { google: boolean; recuperarSenha: boolean; contato: string | null; pagamento: 'simulado' | 'mercadopago' | 'caixa' };
export const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

let config: Promise<Config> | undefined;
export function useConfig() {
  const [c, setC] = useState<Config | null>(null);
  useEffect(() => { (config ??= api<Config>('GET', '/config')).then(setC, () => { config = undefined; }); }, []);
  return c;
}

// crypto.randomUUID só existe em HTTPS/localhost; no teste pelo celular a página abre em HTTP.
/** Repetir o mesmo envio (sinal ruim, janela fechada, página recarregada) usa a mesma chave e não duplica o pedido.
 *  Mudar qualquer coisa, ou passar de 10 minutos, vira pedido novo. */
export function chaveDoEnvio(nome: string, conteudo: string) {
  const g = JSON.parse(localStorage.getItem(`envio:${nome}`) ?? 'null') as { conteudo: string; chave: string; quando: number } | null;
  if (g && g.conteudo === conteudo && Date.now() - g.quando < 600_000) return g.chave;
  const chave = novaChave();
  localStorage.setItem(`envio:${nome}`, JSON.stringify({ conteudo, chave, quando: Date.now() }));
  return chave;
}
export const envioConcluido = (nome: string) => localStorage.removeItem(`envio:${nome}`);

export const novaChave = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Linha do pedido ainda não enviado (sacola do cliente ou pedido do garçom). */
export type Linha = { id: string; quantidade: number; observacao: string; opcoes: string[] };
export const chaveLinha = (l: Linha) => `${l.id}|${[...l.opcoes].sort()}|${l.observacao}`;
export const escolhidas = (item: Item, ids: string[]) => item.grupos.flatMap((g) => g.opcoes.filter((o) => ids.includes(o.id)));
export const precoLinha = (item: Item, l: Linha) => (item.preco_centavos + escolhidas(item, l.opcoes).reduce((t, o) => t + o.preco_centavos, 0)) * l.quantidade;
/** A sacola guardada pode ter ficado velha: opção removida, esgotada ou item fora do cardápio. */
export const linhaValida = (item: Item | undefined, l: Linha) => Boolean(item?.disponivel && l.opcoes.every((id) => item.grupos.some((g) => g.opcoes.some((o) => o.id === id && o.disponivel)))
  && item.grupos.every((g) => { const n = g.opcoes.filter((o) => l.opcoes.includes(o.id)).length; return n >= g.minimo && n <= g.maximo; }));
export function juntarLinha(linhas: Linha[], nova: Linha) {
  const igual = linhas.find((x) => chaveLinha(x) === chaveLinha(nova));
  return igual ? linhas.map((x) => (x === igual ? { ...x, quantidade: Math.min(50, x.quantidade + nova.quantidade) } : x)) : [...linhas, nova];
}

export type Item = {
  id: string; categoria_id: string; nome: string; descricao: string; preco_centavos: number; foto_url: string | null;
  setor: 'bar' | 'cozinha'; alcoolico: boolean; disponivel: boolean; minutos_preparo: number; grupos: Grupo[]; estoque: number | null;
};
export type Preparo = { setor: 'bar' | 'cozinha'; status: 'novo' | 'preparando' | 'pronto' | 'entregue'; minutos_previstos: number; pronto_em: string | null };
export type Pedido = {
  id: string; numero: number; status: 'aguardando_pagamento' | 'em_andamento' | 'entregue' | 'cancelado' | 'expirado';
  subtotal_centavos: number; taxa_centavos: number; total_centavos: number; metodo: 'pix' | 'caixa';
  pagamento_status: 'pendente' | 'pago' | 'estorno_pendente' | 'estornado'; nota: number | null; comentario: string | null; lancado_por: string | null; pix_copia_cola: string | null; pix_qr?: string | null; simulado?: boolean;
  motivo_cancelamento: string | null; criado_em: string; expira_em: string; pago_em: string | null; finalizado_em: string | null;
  mesa: string; mesa_token: string; restaurante: string; slug: string; cliente: string; telefone: string;
  itens: { id: string; nome: string; opcoes: { nome: string; preco_centavos: number }[]; quantidade: number; observacao: string; preco_centavos: number; setor: 'bar' | 'cozinha'; alcoolico: boolean }[];
  preparos: Preparo[];
};
