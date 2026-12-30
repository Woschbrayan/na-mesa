import { ArrowLeft, Bell, BellOff, Check, CheckCheck, Image, MessageCircle, Phone, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router';
import { api, hora, ouvir, reais, useDados, type Pedido } from '../api';
import { rotuloPedido } from '../cliente/MeuPedido';
import { Conversa, useAlturaVisivel, useConversa, type Parte } from '../conversa';
import { usePendentes } from '../fila';
import { chegouMensagem, confirmar, deuCerto, deuErrado } from '../movimento';
import { Carregando } from '../pecas';
import { MENSAGEM } from '../som';
import type { Turno } from './turno';

type Linha = { id: string; cliente: string; mesa: string | null; pedido: number | null; ultima_em: string; texto: string; foto: boolean; autor: 'cliente' | 'equipe'; lida: boolean; recebida: boolean; nao_lidas: number };
export type Caixa = ReturnType<typeof useCaixa>;
const PRONTAS = ['Oi! Já vou ver para você.', 'Está saindo agora.', 'Já estamos preparando.', 'Um instante, alguém já vai até aí.', 'Acabou. Posso trocar por outro item?'];

/** Fica acima das abas: a mensagem chega, toca e aparece no contador mesmo com a equipe em outra tela. */
export function useCaixa(rid: string, som: Turno['som']) {
  const base = `/painel/r/${rid}`;
  const lista = useDados<Linha[]>(`${base}/conversas`, `${base}/eventos`, 'conversa');
  const ir = useNavigate(), rota = useLocation().pathname;
  const vistas = useRef<Map<string, number> | null>(null);
  const aqui = useRef(rota);
  aqui.current = rota;
  useEffect(() => {
    if (!lista.dados) return;
    const agora = new Map(lista.dados.map((c) => [c.id, c.nao_lidas]));
    if (vistas.current) for (const c of lista.dados) {
      const para = `/painel/${rid}/chat/${c.id}`;
      if (c.nao_lidas <= (vistas.current.get(c.id) ?? 0)) continue;
      som.tocar(MENSAGEM);
      // Com a lista ou a própria conversa na frente, a tela já mostra. O som toca mesmo assim: o tablet pode estar sozinho.
      if ([`/painel/${rid}/chat`, para].includes(aqui.current) && !document.hidden) continue;
      chegouMensagem(c.id, [c.cliente, c.mesa].filter(Boolean).join(', '), c.texto || 'Enviou uma foto', () => ir(para));
    }
    vistas.current = agora;
  }, [lista.dados]);
  return { ...lista, novas: lista.dados?.filter((c) => c.nao_lidas > 0).length ?? 0 };
}

export function Conversas({ rid, caixa }: { rid: string; caixa: Caixa }) {
  const { cid } = useParams();
  const base = `/painel/r/${rid}`;
  const [filtro, setFiltro] = useState('');
  const [procura, setProcura] = useState('');
  useEffect(() => { const t = setTimeout(() => setProcura(filtro.trim()), 250); return () => clearTimeout(t); }, [filtro]);
  const achadas = useDados<Linha[]>(procura ? `${base}/conversas?busca=${encodeURIComponent(procura)}` : null);
  const [digitando, setDigitando] = useState<Record<string, number>>({});
  useEffect(() => ouvir(`${base}/eventos`, { conversa: (e) => {
    setDigitando((d) => ({ ...d, [e.conversa]: e.tipo === 'digitando' ? Date.now() : 0 }));
    if (e.tipo === 'digitando') setTimeout(() => setDigitando((d) => (Date.now() - d[e.conversa] > 4400 ? { ...d, [e.conversa]: 0 } : d)), 4500);
  } }), [base]);
  if (!caixa.dados) return <Carregando erro={caixa.erro} tentar={caixa.recarregar} />;
  const lista = procura ? achadas.dados : caixa.dados;
  return (
    <div className={cid ? 'chat aberto' : 'chat'}>
      <section className="lista-chat" aria-label="Conversas">
        <header><h1>Chat</h1><label className="busca"><Search size={20} aria-hidden="true" /><input type="search" aria-label="Buscar por nome, mesa ou número do pedido" placeholder="Nome, mesa ou pedido" value={filtro} onChange={(e) => setFiltro(e.target.value)} /></label></header>
        {!lista ? <Carregando erro={achadas.erro} tentar={achadas.recarregar} /> : !lista.length ? <p className="vazio">{procura ? `Nada encontrado para “${procura}”.` : 'Quando um cliente escrever, a conversa aparece aqui. Para chamar alguém, use o balão no cartão do pedido.'}</p>
          : <ul tabIndex={0}>{lista.map((c) => <li key={c.id}><NavLink to={`/painel/${rid}/chat/${c.id}`} className={({ isActive }) => `${isActive ? 'active' : ''}${c.nao_lidas ? ' com-novas' : ''}`}>
            <span className="avatar" aria-hidden="true">{c.cliente[0]}</span>
            <span className="resumo-chat"><strong>{c.cliente}</strong><time>{quando(c.ultima_em)}</time><Presas id={c.id} />
              {digitando[c.id] ? <em>digitando…</em> : <span>{c.autor === 'equipe' && (c.recebida ? <CheckCheck size={16} className={c.lida ? 'lida' : ''} aria-label={c.lida ? 'Lida' : 'Entregue'} /> : <Check size={16} aria-label="Enviada" />)}{c.foto && <Image size={16} aria-label="Foto" />}<i>{c.texto || 'Foto'}</i></span>}
              {c.nao_lidas > 0 && <b key={c.nao_lidas} className="conta-chat" aria-label={`${c.nao_lidas} não lidas`}>{c.nao_lidas}</b>}{c.mesa && <small>{c.mesa}</small>}</span></NavLink></li>)}</ul>}
      </section>
      {cid ? <Aberta key={cid} rid={rid} cid={cid} /> : <section className="nenhuma"><span className="bolha-grande" aria-hidden="true"><MessageCircle size={38} /></span><p>Escolha uma conversa ao lado.</p></section>}
    </div>
  );
}
const quando = (d: string) => (new Date(d).toDateString() === new Date().toDateString() ? hora(d) : new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));

/** Resposta escrita aqui que ainda não saiu por falta de sinal. */
function Presas({ id }: { id: string }) {
  const n = usePendentes(id).filter((p) => p.falhou).length;
  return n ? <span className="presas">{n === 1 ? '1 resposta não enviada' : `${n} respostas não enviadas`}</span> : null;
}

type Dados = Parte & { cliente: { nome: string; telefone: string; mesa: string | null }; pedidos: Pedido[] };
function Aberta({ rid, cid }: { rid: string; cid: string }) {
  const rota = useCallback((acao: string, extra = '') => `/painel/r/${rid}/conversas/${cid}${acao}${extra && `?${extra}`}`, [rid, cid]);
  const c = useConversa<Dados>({ lado: 'equipe', rota, canal: `/painel/r/${rid}/eventos`, guarda: cid });
  useAlturaVisivel();
  const { dados: d } = c, p = d?.pedidos[0];
  const ativos = d?.pedidos.filter((x) => ['aguardando_pagamento', 'em_andamento'].includes(x.status)) ?? [];
  const sumiu = c.erro?.status === 404;
  const silenciar = async () => {
    const pausar = !d!.silenciada;
    if (pausar && !await confirmar({ titulo: `Silenciar ${d!.cliente.nome}?`, texto: 'A pessoa não consegue mais escrever neste chat. Os pedidos dela continuam normais, e você pode reabrir quando quiser.', sim: 'Silenciar', perigo: true })) return;
    try { await api('POST', rota('/silenciar'), { silenciada: pausar }); await c.recarregar(); deuCerto(pausar ? 'Conversa silenciada.' : 'Conversa reaberta.'); } catch (e) { deuErrado((e as Error).message); }
  };
  if (sumiu) return <section className="aberta"><div className="vazio" role="alert"><p>Esta conversa não existe mais. A pessoa apagou os dados dela ou entrou com outra conta.</p><Link className="botao" to={`/painel/${rid}/chat`}>Voltar às conversas</Link></div></section>;
  if (!d && c.erro) return <section className="aberta"><Carregando erro={c.erro} tentar={c.recarregar} /><Link className="botao claro" to={`/painel/${rid}/chat`}>Voltar às conversas</Link></section>;
  return (
    <section className="aberta" aria-label={`Conversa com ${d?.cliente.nome ?? 'cliente'}`}>
      <header className="topo-chat">
        <Link className="so-icone voltar" aria-label="Voltar às conversas" to={`/painel/${rid}/chat`}><ArrowLeft size={24} /></Link>
        <span className="avatar" aria-hidden="true">{d?.cliente.nome[0]}</span>
        <div><h2>{d?.cliente.nome ?? 'Carregando…'}</h2><p role="status">{c.digitando ? 'digitando…' : p?.mesa ?? d?.cliente.mesa ?? 'Sem mesa'}</p></div>
        {d?.id && <button className="so-icone" aria-label={d.silenciada ? 'Reabrir conversa' : 'Silenciar cliente'} title={d.silenciada ? 'Reabrir conversa' : 'Silenciar cliente'} onClick={silenciar}>{d.silenciada ? <BellOff size={21} /> : <Bell size={21} />}</button>}
        {d?.cliente.telefone && <a className="so-icone" aria-label={`Ligar para ${d.cliente.nome}`} href={`tel:${d.cliente.telefone}`}><Phone size={21} /></a>}
      </header>
      {ativos.length > 0 && <ul className="pedidos-chat">{ativos.map((x) => <li key={x.id}><strong>Pedido {x.numero}</strong> {rotuloPedido(x)}, {reais(x.total_centavos)}<small>{x.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(', ')}</small></li>)}</ul>}
      <Conversa c={c as ReturnType<typeof useConversa>} prontas={PRONTAS} aviso={d?.silenciada && <p className="sem-sinal">Conversa silenciada. O cliente não consegue escrever.</p>} inicio={<p className="vazio">Escreva a primeira mensagem para {d?.cliente.nome}.</p>} />
    </section>
  );
}
