import { ArrowRight, HandPlatter, MapPin, Plus, QrCode, Search, ShoppingBag, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useDados } from '../api';
import { Certo } from '../movimento';
import { Aviso, Carregando, Marca, Rodape, Toldo } from '../pecas';
import { capaDe, TIPOS, type Tipo } from '../tipos';

type Resumo = { slug: string; nome: string; tipo: Tipo; descricao: string; endereco: string; capa_url: string | null; aberto: boolean };
const limpo = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Inicio() {
  const { dados, erro, recarregar } = useDados<Resumo[]>('/restaurantes');
  const [busca] = useSearchParams();
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [filtro, setFiltro] = useState('');
  const tipos = (Object.keys(TIPOS) as Tipo[]).filter((t) => dados?.some((r) => r.tipo === t));
  const achados = dados?.filter((r) => (!tipo || r.tipo === tipo) && limpo(`${r.nome} ${r.descricao} ${r.endereco} ${TIPOS[r.tipo].nome}`).includes(limpo(filtro.trim())));
  return (
    <div className="inicio">
      <header className="topo-inicio">
        <div className="largura barra"><Marca /><Link className="link-topo" to="/para-restaurantes">Tenho um restaurante</Link></div>
        {/* Logo no topo: quem leu uma placa antiga precisa ver o motivo sem rolar. */}
        {(busca.get('google') || busca.get('qr')) && <div className="largura aviso-topo">
          {busca.get('google') && <Aviso>Não deu para entrar com o Google. Tente de novo ou use nome e celular.</Aviso>}
          {busca.get('qr') && <Aviso>Este QR Code não vale mais. Escolha o restaurante abaixo ou peça ajuda para a equipe.</Aviso>}
        </div>}
        <div className="largura abertura">
          <div className="chamada">
            <h1>Peça e pague sem sair da mesa.</h1>
            <p>Escolha onde você está, monte o pedido e acompanhe até chegar.</p>
            <a className="botao preto" href="#restaurantes">Escolher restaurante<ArrowRight size={21} /></a>
          </div>
          <Demonstracao />
        </div>
      </header>
      <Toldo />
      <main className="largura">
        <ol className="passos"><li><i><QrCode size={24} /></i><span><b>Ache a casa</b>ou leia o QR Code</span></li><li><i><Smartphone size={24} /></i><span><b>Peça e pague</b>pelo celular</span></li><li><i><HandPlatter size={24} /></i><span><b>Receba</b>no seu lugar</span></li></ol>
        <h2 id="restaurantes">Onde você está?</h2>
        {!dados ? <Carregando erro={erro} tentar={recarregar} /> : !dados.length ? <p className="vazio">Nenhum restaurante publicou o cardápio ainda.</p> : <>
          {dados.length > 3 && <label className="busca"><Search size={20} aria-hidden="true" /><input type="search" aria-label="Buscar restaurante" placeholder="Nome, cidade ou tipo de comida" value={filtro} onChange={(e) => setFiltro(e.target.value)} /></label>}
          {tipos.length > 1 && <div className="filtro-tipos" role="group" aria-label="Tipo de casa">
            <button aria-pressed={!tipo} onClick={() => setTipo(null)}>Todos</button>
            {tipos.map((t) => { const { nome, Icone } = TIPOS[t]; return <button key={t} aria-pressed={tipo === t} onClick={() => setTipo(tipo === t ? null : t)}><Icone size={20} />{nome}</button>; })}</div>}
          {!achados!.length && <p className="vazio">Nada encontrado. Tente outro nome ou toque em “Todos”.</p>}
          <ul className="lista-restaurantes">
            {achados!.map((r) => { const { nome, Icone } = TIPOS[r.tipo]; return (
              <li key={r.slug}>
                <Link to={`/r/${r.slug}`}>
                  <span className="moldura"><img src={capaDe(r)} alt="" /><span className="selo tipo"><Icone size={16} />{nome}</span></span>
                  <div><h3>{r.nome}</h3><p>{r.descricao}</p>
                    {r.endereco && <p className="linha-icone"><MapPin size={16} />{r.endereco}</p>}
                    <footer><span className={r.aberto ? 'selo aberto' : 'selo'}>{r.aberto ? 'Aberto' : 'Fechado'}</span><span className="ir">{r.aberto ? 'Pedir agora' : 'Ver cardápio'}<ArrowRight size={19} /></span></footer></div>
                </Link>
              </li>); })}
          </ul></>}
      </main>
      <Rodape />
    </div>
  );
}

/** Um celular de mentira mostrando o caminho: tocar no +, ver o pedido, pronto. */
const Demonstracao = () => (
  <div className="demonstra" aria-hidden="true">
    <div className="celular">
      <div className="demo-topo"><b>Cardápio</b><span>Mesa 4</span></div>
      <ul>{[['pizza', 'Pizza', 'R$ 54'], ['burger', 'Hambúrguer', 'R$ 32'], ['cafe', 'Café', 'R$ 8']].map(([f, n, v]) => <li key={f}><img src={`/demo/${f}.webp`} alt="" /><span><b>{n}</b>{v}</span><i><Plus size={18} /></i></li>)}</ul>
      <div className="demo-barra"><ShoppingBag size={19} />Ver pedido<b>R$ 32</b></div>
      <div className="demo-pronto"><Certo tamanho={74} /><b>Pedido feito</b></div>
      <svg className="dedo" width="46" height="46" viewBox="0 0 46 46"><circle cx="17" cy="13" r="12" fill="#ffc42e" opacity=".55" /><path d="M14 13a4 4 0 0 1 8 0v11l11 3q5 2 4 7l-2 10H19l-9-13q-2-4 2-5l2 2z" fill="#fff" stroke="#17130f" strokeWidth="2.5" strokeLinejoin="round" /></svg>
    </div>
  </div>
);
