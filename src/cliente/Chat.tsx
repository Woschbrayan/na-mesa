import { ArrowLeft, MessageCircle, Phone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, useAcao } from '../api';
import { Conversa, useAlturaVisivel, useConversa, type Parte } from '../conversa';
import { Aviso, Campo, PaginaErro, Toldo } from '../pecas';

type Dados = Parte & { restaurante: { nome: string; telefone: string; aberto: boolean }; identificado: boolean; pode: boolean };
const PRONTAS = ['Quanto tempo falta?', 'Quero mudar uma coisa no pedido', 'Pode trazer guardanapo?', 'Quero a conta'];

export default function Chat() {
  const { slug = '' } = useParams();
  const [busca] = useSearchParams();
  const mesa = busca.get('mesa') ?? sessionStorage.getItem(`mesa:${slug}`) ?? '';
  const ir = useNavigate();
  const [dentro, setDentro] = useState(false);
  const rota = useCallback((acao: string, extra = '') => `/conversa${acao}?slug=${slug}&mesa=${encodeURIComponent(mesa)}&${extra}`, [slug, mesa]);
  const c = useConversa<Dados>({ lado: 'cliente', rota, canal: dentro ? '/cliente/eventos' : null, guarda: slug });
  const { dados: d } = c;
  useEffect(() => { if (d?.identificado) setDentro(true); }, [d?.identificado]);
  useEffect(() => { if (d) document.title = `Chat com ${d.restaurante.nome}`; }, [d]);
  useAlturaVisivel();
  if (!d && c.erro) return <PaginaErro erro={c.erro} tentar={c.recarregar} />;
  return (
    <div className="tela-chat">
      <header className="topo-chat">
        {/* Volta para onde a pessoa estava; se abriu direto por um link, vai para o cardápio. */}
        <button className="so-icone" aria-label="Voltar" onClick={() => (history.state?.idx > 0 ? ir(-1) : ir(`/r/${slug}`, { replace: true }))}><ArrowLeft size={24} /></button>
        <span className="avatar" aria-hidden="true">{d?.restaurante.nome[0]}</span>
        <div><h1>{d?.restaurante.nome ?? 'Chat'}</h1><p role="status">{c.digitando ? 'digitando…' : d && (d.restaurante.aberto ? 'Aberto agora' : 'Fechado agora')}</p></div>
        {d?.restaurante.telefone && <a className="so-icone" aria-label="Ligar" href={`tel:${d.restaurante.telefone.replace(/[^\d+]/g, '')}`}><Phone size={21} /></a>}
      </header>
      <Toldo />
      <Conversa c={c as ReturnType<typeof useConversa>} prontas={PRONTAS} escrever={Boolean(d?.identificado && d.pode && !d.silenciada)}
        inicio={<div className="inicio-chat"><span className="bolha-grande" aria-hidden="true"><MessageCircle size={38} /></span><h2>Fale com {d?.restaurante.nome}</h2>
          <p>{d?.restaurante.aberto ? 'Pergunte sobre o cardápio, avise sobre alergias ou peça uma mudança no pedido.' : 'O restaurante está fechado. Você pode escrever, mas a resposta só deve vir quando abrir.'}</p></div>}
        aviso={d && (d.silenciada ? <p className="aviso-chat">O restaurante pausou esta conversa. Se precisar, chame alguém da equipe.</p> : !d.pode ? <p className="aviso-chat">Para falar com o restaurante, leia o QR Code da sua mesa com a câmera.</p> : !d.identificado && <Identificar pronto={c.recarregar} />)} />
    </div>
  );
}

function Identificar({ pronto }: { pronto: () => Promise<void> }) {
  const [d, setD] = useState({ nome: '', telefone: '' });
  const acao = useAcao();
  return (
    <form className="identificar" onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', '/cliente', d); await pronto(); }); }}>
      <h2>Quem está falando?</h2>
      <div className="dois"><Campo rotulo="Nome"><input required minLength={2} maxLength={60} autoComplete="name" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></Campo>
        <Campo rotulo="Celular com DDD"><input required type="tel" autoComplete="tel-national" value={d.telefone} onChange={(e) => setD({ ...d, telefone: e.target.value })} /></Campo></div>
      <Aviso>{acao.erro}</Aviso>
      <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Começar conversa</button>
      <p className="apoio">Só o restaurante vê a conversa. Ela é apagada depois de 90 dias. <Link to="/privacidade">Privacidade</Link></p>
    </form>
  );
}
