import { ChevronRight, MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDados } from '../api';
import { usePendentes } from '../fila';
import { chegouMensagem } from '../movimento';
import { MENSAGEM, tocar } from '../som';

/** Entrada do chat com contador. Também avisa quando chega mensagem com a pessoa em outra tela. */
export function AbrirChat({ slug, nome, jeito }: { slug: string; nome: string; jeito: 'pilula' | 'cartao' }) {
  const [entrou, setEntrou] = useState(false);
  const { dados } = useDados<{ identificado: boolean; nao_lidas: number; ultima: number | null; texto: string }>(`/conversa/resumo?slug=${slug}`, entrou ? '/cliente/eventos' : null, 'conversa');
  const ir = useNavigate(), para = `/r/${slug}/chat`;
  const vista = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!dados) return;
    if (dados.identificado) setEntrou(true);
    if (vista.current !== undefined && dados.ultima && dados.ultima > (vista.current ?? 0)) {
      chegouMensagem(slug, nome, dados.texto || 'Enviou uma foto', () => ir(para));
      navigator.vibrate?.(120);
      tocar(MENSAGEM);
    }
    vista.current = Math.max(vista.current ?? 0, dados.ultima ?? 0);
  }, [dados, slug, nome, para, ir]);
  const n = dados?.nao_lidas ?? 0, presas = usePendentes(slug).filter((p) => p.falhou).length;
  const conta = presas > 0 ? <b className="conta-chat presa" aria-label={`${presas} ${presas === 1 ? 'mensagem não enviada' : 'mensagens não enviadas'}`}>!</b> : n > 0 && <b key={n} className="conta-chat" aria-label={`${n} ${n === 1 ? 'mensagem nova' : 'mensagens novas'}`}>{n}</b>;
  if (jeito === 'pilula') return <Link className="pilula-chat" to={para}><MessageCircle size={22} />Chat{conta}</Link>;
  return <Link className="cartao-chat" to={para}><span className="avatar" aria-hidden="true"><MessageCircle size={22} /></span><span><strong>Chat com {nome}</strong>{presas ? `${presas} ${presas === 1 ? 'mensagem não enviada' : 'mensagens não enviadas'}` : n ? 'Você tem mensagem nova' : 'Dúvida, alergia ou mudança no pedido'}</span>{conta || <ChevronRight size={20} />}</Link>;
}
