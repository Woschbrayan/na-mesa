import { Banknote, Bell, BellRing, ChevronRight, HandPlatter, MapPin, Minus, MousePointerClick, Navigation, Phone, Plus, QrCode, Search, ShoppingBag, Smartphone, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, chaveDoEnvio, chaveLinha, DIAS, envioConcluido, ErroApi, escolhidas, juntarLinha, linhaValida, precoLinha, reais, useAcao, useConfig, useDados, type Horarios, type Item, type Linha, type Pedido } from '../api';
import { Aviso, Campo, EscolherItem, Janela, PaginaErro, Quantidade, Rodape, Toldo } from '../pecas';
import { deuCerto, deuErrado, movimentoCheio, voar } from '../movimento';
import { capaDe, TIPOS, type Tipo } from '../tipos';
import { AbrirChat } from './AbrirChat';
import { rotuloPedido } from './MeuPedido';

type Dados = {
  restaurante: { slug: string; nome: string; tipo: Tipo; descricao: string; endereco: string; telefone: string; capa_url: string | null; fotos: string[]; aberto: boolean; fora_do_horario?: boolean; setor_pausado: 'cozinha' | 'bar' | null; aceita_caixa: boolean; pix: boolean; taxa_servico_pct: number; horarios: Horarios | null };
  categorias: { id: string; nome: string }[]; itens: Item[]; mesa: { nome: string; token: string } | null; lugares: Lugar[];
};
type Lugar = { id: string; nome: string };
/** Onde entregar: pelo QR Code (token) ou escolhido na lista (id). */
type Onde = { nome: string; token?: string; id?: string };

function lerSacola(slug: string): Linha[] {
  try { return JSON.parse(localStorage.getItem(`sacola:${slug}`) ?? '[]').map((l: Linha) => ({ ...l, opcoes: l.opcoes ?? [] })); } catch { return []; }
}

export function Cardapio() {
  const { slug = '' } = useParams();
  const [busca] = useSearchParams();
  // Guarda a mesa nesta aba, para não perder ao navegar.
  const mesaToken = busca.get('mesa') ?? sessionStorage.getItem(`mesa:${slug}`) ?? '';
  useEffect(() => { if (mesaToken) sessionStorage.setItem(`mesa:${slug}`, mesaToken); }, [mesaToken, slug]);

  const { dados, erro, recarregar } = useDados<Dados>(`/r/${slug}?mesa=${encodeURIComponent(mesaToken)}`);
  const pedidos = useDados<Pedido[]>(`/pedidos?slug=${slug}`);
  const [sacola, setSacola] = useState<Linha[]>(() => lerSacola(slug));
  const [aberto, setAberto] = useState<Item | null>(null);
  const [verSacola, setVerSacola] = useState(false);
  const [chamou, setChamou] = useState(false);
  const [lugarId, setLugarId] = useState(() => sessionStorage.getItem(`lugar:${slug}`) ?? '');
  const [escolhendo, setEscolhendo] = useState(false);
  const [filtro, setFiltro] = useState('');
  const acao = useAcao();
  // Conta a abertura uma vez por aba, para o dono saber quantos abrem e quantos pedem.
  useEffect(() => {
    if (!mesaToken || sessionStorage.getItem(`visita:${slug}`)) return;
    sessionStorage.setItem(`visita:${slug}`, '1');
    api('POST', `/r/${slug}/visita`).catch(() => {});
  }, [mesaToken, slug]);
  useEffect(() => { localStorage.setItem(`sacola:${slug}`, JSON.stringify(sacola)); }, [sacola, slug]);
  useEffect(() => { if (dados) document.title = `${dados.restaurante.nome}: cardápio`; }, [dados]);

  const porId = useMemo(() => new Map(dados?.itens.map((i) => [i.id, i])), [dados]);
  const [secao, irParaSecao] = useSecaoVisivel(dados?.categorias.map((c) => c.id) ?? []);
  if (!dados) return erro ? <PaginaErro erro={erro} tentar={recarregar} /> : <Esqueleto />;
  const { restaurante: r, mesa } = dados;
  const linhas = sacola.filter((l) => linhaValida(porId.get(l.id), l));
  const subtotal = linhas.reduce((t, l) => t + precoLinha(porId.get(l.id)!, l), 0);
  const unidades = linhas.reduce((t, l) => t + l.quantidade, 0);
  const ativos = pedidos.dados?.filter((p) => ['aguardando_pagamento', 'em_andamento'].includes(p.status)) ?? [];
  const emOutraMesa = mesa && ativos.find((p) => p.mesa !== mesa.nome);
  const lugar = dados.lugares.find((l) => l.id === lugarId);
  const onde: Onde | null = mesa ?? lugar ?? null;
  const porLugar = (id: string) => { setLugarId(id); sessionStorage.setItem(`lugar:${slug}`, id); };
  // Dá para montar o pedido mesmo sem ter lido o QR Code: o lugar é escolhido antes de pagar.
  const podePedir = Boolean(r.aberto && (r.pix || r.aceita_caixa));
  const porNaSacola = (l: Linha, de: Element | null): boolean => {
    // O estoque contado vale aqui também: avisar na hora é melhor que recusar no fim.
    const i = porId.get(l.id), ja = sacola.filter((x) => x.id === l.id).reduce((t, x) => t + x.quantidade, 0);
    if (i?.estoque != null && ja + l.quantidade > i.estoque) { deuErrado(ja ? `Só ${i.estoque === 1 ? 'resta 1' : `restam ${i.estoque}`} de ${i.nome}, e já estão no seu pedido.` : `Só ${i.estoque === 1 ? 'resta 1' : `restam ${i.estoque}`} de ${i.nome}.`); return false; }
    setSacola((s) => juntarLinha(s, l)); voar(de, porId.get(l.id)?.foto_url ?? null); navigator.vibrate?.(25); return true; };
  const feitos = pedidos.dados?.filter((p) => p.status === 'entregue') ?? [];
  const limpo = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const achados = filtro.trim() ? dados.itens.filter((i) => limpo(`${i.nome} ${i.descricao}`).includes(limpo(filtro.trim()))) : dados.itens;

  return (
    <div className="cardapio">
      <header className="topo-cardapio">
        <img className="capa" src={capaDe(r)} alt="" />
        <div className="largura topo-linha">
          <div><div className="selos"><span className={r.aberto ? 'selo aberto' : 'selo'}>{r.aberto ? 'Aberto' : 'Fechado'}</span><span className="selo tipo">{TIPOS[r.tipo].nome}</span></div>
            <h1>{r.nome}</h1><p>{r.descricao}</p>
            {r.endereco && <a className="linha-icone" target="_blank" rel="noreferrer"
              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${r.nome}, ${r.endereco}`)}`}><Navigation size={16} />Como chegar</a>}
          </div>
          {mesa ? <div className="placa-mesa"><small>Você está em</small><strong>{mesa.nome}</strong></div>
            : dados.lugares.length > 0 && <button className="placa-mesa" onClick={() => setEscolhendo(true)}><small>{lugar ? 'Você está em' : 'Onde você está?'}</small><strong>{lugar?.nome ?? 'Escolher'}</strong><i><MapPin size={15} />{lugar ? 'Trocar' : 'Toque aqui'}</i></button>}
        </div>
      </header>
      <Toldo />
      <main className="largura">
        {podePedir && !unidades && !pedidos.dados?.length && <ol className="passos" aria-label="Como pedir">
          <li><i><MousePointerClick size={24} /></i><span><b>Toque no +</b>para escolher</span></li><li><i><Smartphone size={24} /></i><span><b>Pague</b>{r.pix ? 'pelo celular' : 'no caixa'}</span></li><li><i><HandPlatter size={24} /></i><span><b>Receba</b>no seu lugar</span></li></ol>}
        {!r.aberto && <p className="faixa">Fechado agora. Você pode ver o cardápio, mas não dá para pedir.{r.horarios && r.fora_do_horario && ` ${proximaAbertura(r.horarios)}`}</p>}
        {r.aberto && r.setor_pausado && <p className="faixa">{r.setor_pausado === 'bar' ? 'O bar não está recebendo pedidos agora. A cozinha continua atendendo.' : 'A cozinha não está recebendo pedidos agora. O bar continua atendendo.'}</p>}
        {r.aberto && !mesa && !dados.lugares.length && <p className="faixa"><QrCode size={22} />Monte seu pedido aqui. Para enviar, aponte a câmera para o QR Code da sua mesa.</p>}
        {ativos.map((p) => (
          <Link key={p.id} className="faixa pedido-ativo" to={`/pedido/${p.id}`}><span><strong>Pedido {p.numero}</strong> {rotuloPedido(p)}</span><ChevronRight size={20} /></Link>
        ))}
        {emOutraMesa && (
          <div className="faixa"><span>Seu pedido está indo para <strong>{emOutraMesa.mesa}</strong>. Mudou de lugar?</span>
            <button className="botao pequeno" disabled={acao.ocupado} onClick={() => acao.fazer(async () => { await api('POST', '/mudar-de-mesa', { mesa: mesa.token }); await pedidos.recarregar(); }, `Pronto, seu pedido agora vai para ${mesa.nome}.`)} aria-busy={acao.ocupado}>Levar para {mesa.nome}</button></div>
        )}
        {feitos.length > 0 && <details className="feitos"><summary>Já entregues hoje: {reais(feitos.reduce((t, p) => t + p.total_centavos, 0))}</summary>
          <ul>{feitos.map((p) => <li key={p.id}><Link to={`/pedido/${p.id}`}>Pedido {p.numero}</Link><span>{p.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(', ')}</span><b>{reais(p.total_centavos)}</b></li>)}</ul></details>}
        <Aviso>{acao.erro}</Aviso>
        {(mesa || (pedidos.dados?.length ?? 0) > 0) && <div className="acoes-rapidas">
          {mesa && r.aberto && <button className={chamou ? 'chamou' : ''} disabled={chamou || acao.ocupado} onClick={() => acao.fazer(async () => { await api('POST', '/chamados', { mesa: mesa.token }); setChamou(true); setTimeout(() => setChamou(false), 120_000); }, `Garçom avisado. Alguém já vai até ${mesa.nome}.`)}>{chamou ? <BellRing size={22} /> : <Bell size={22} />}{chamou ? 'Garçom avisado' : 'Chamar garçom'}</button>}
          <AbrirChat slug={slug} nome={r.nome} jeito="pilula" />
        </div>}
        {dados.itens.length > 8 && <label className="busca"><Search size={20} aria-hidden="true" /><input type="search" aria-label="Buscar no cardápio" placeholder="Buscar no cardápio" value={filtro} onChange={(e) => setFiltro(e.target.value)} /></label>}
        {!filtro && <nav className="abas-categorias" aria-label="Categorias">{dados.categorias.filter((c) => dados.itens.some((i) => i.categoria_id === c.id)).map((c) => <a key={c.id} href={`#c-${c.id}`} onClick={() => irParaSecao(c.id)} aria-current={secao === c.id ? 'true' : undefined}>{c.nome}</a>)}</nav>}
        {!achados.length && <p className="vazio">{filtro ? `Nada encontrado para “${filtro}”.` : 'O cardápio ainda está vazio.'}</p>}
        {dados.categorias.map((c) => {
          const itens = achados.filter((i) => i.categoria_id === c.id);
          return itens.length > 0 && (
            <section key={c.id} id={`c-${c.id}`}>
              <h2>{c.nome}</h2>
              <ul className="itens">
                {itens.map((i) => <Prato key={i.id} i={i} pausado={i.setor === r.setor_pausado} podePedir={podePedir} linhas={linhas.filter((l) => l.id === i.id)} abrir={() => setAberto(i)}
                  somar={(de) => porNaSacola({ id: i.id, quantidade: 1, observacao: '', opcoes: [] }, de)}
                  tirar={() => setSacola((s) => s.flatMap((l) => (l.id === i.id && !l.opcoes.length && !l.observacao ? (l.quantidade > 1 ? [{ ...l, quantidade: l.quantidade - 1 }] : []) : [l])))} />)}
              </ul>
            </section>
          );
        })}
        {!filtro && <SobreOLugar r={r} />}
      </main>
      <Rodape />
      {unidades > 0 && podePedir && (
        <div className="barra-sacola"><button className="botao grande" onClick={() => setVerSacola(true)}><span className="sacola"><ShoppingBag size={26} /><span key={unidades} className="conta">{unidades}</span></span>Ver pedido<b key={subtotal}>{reais(subtotal)}</b><ChevronRight size={22} /></button></div>
      )}
      {aberto && <EscolherItem item={aberto} podePedir={podePedir} fechar={() => setAberto(null)} adicionar={(l) => { if (!porNaSacola(l, document.querySelector('.janela .foto-grande, .janela h2'))) return false; setAberto(null); deuCerto(`${aberto.nome} no pedido.`); return true; }} />}
      {escolhendo && <Janela titulo="Onde você está?" fechar={() => setEscolhendo(false)}><p>O número fica na placa da mesa. É para lá que vamos levar.</p><Lugares lugares={dados.lugares} atual={lugarId} mudar={(id) => { porLugar(id); setEscolhendo(false); deuCerto(`Certo, vamos levar em ${dados.lugares.find((l) => l.id === id)!.nome}.`); }} /></Janela>}
      {verSacola && <Fechamento dados={dados} onde={onde} porLugar={porLugar} linhas={linhas} porId={porId} mudar={setSacola} subtotal={subtotal}
        fechar={() => setVerSacola(false)} recarregar={recarregar} pedidosMudaram={pedidos.recarregar} />}
    </div>
  );
}

/** Um item: tocar no cartão abre os detalhes; o + põe direto no pedido (ou abre, se for preciso escolher algo). */
function Prato({ i, pausado, podePedir, linhas, abrir, somar, tirar }: { i: Item; pausado: boolean; podePedir: boolean; linhas: Linha[]; abrir: () => void; somar: (de: Element | null) => void; tirar: () => void }) {
  const foto = useRef<HTMLSpanElement>(null);
  const n = linhas.reduce((t, l) => t + l.quantidade, 0), simples = linhas.some((l) => !l.opcoes.length && !l.observacao), escolher = i.grupos.some((g) => g.opcoes.some((o) => o.disponivel)); // adicional opcional também abre: senão ninguém descobre a borda recheada
  return (
    <li className={n ? 'prato no-pedido' : 'prato'}>
      <button className="item" disabled={!i.disponivel} onClick={abrir}>
        <span className="item-texto"><strong>{i.nome}</strong><span>{i.descricao}</span><b>{i.disponivel ? reais(i.preco_centavos) : pausado ? 'Indisponível agora' : 'Acabou por hoje'}{i.disponivel && i.estoque !== null && <em>{i.estoque === 1 ? 'Último' : `Restam ${i.estoque}`}</em>}</b></span>
        <span className="item-foto" ref={foto}>{i.foto_url ? <img src={i.foto_url} alt="" loading="lazy" /> : <UtensilsCrossed size={34} />}</span>
      </button>
      {i.disponivel && podePedir && <div className={simples && !escolher ? 'por aberto' : 'por'}>
        {simples && !escolher && <><button aria-label={`Tirar um ${i.nome}`} onClick={tirar}><Minus size={20} /></button><output key={n} aria-label={`${n} no pedido`}>{n}</output></>}
        <button className="mais" aria-label={`Adicionar ${i.nome}`} onClick={() => (escolher ? abrir() : somar(foto.current))}><Plus size={24} />{n > 0 && !(simples && !escolher) && <b key={n}>{n}</b>}</button>
      </div>}
    </li>
  );
}

/** Marca na barra a categoria que está na tela e traz o botão dela para a vista. */
function useSecaoVisivel(ids: string[]) {
  const [atual, setAtual] = useState('');
  // Aba tocada acende na hora e fica acesa durante a rolagem, sem piscar as do meio do caminho.
  const indo = useRef<{ id: string; ate: number } | null>(null);
  const chave = ids.join();
  useEffect(() => {
    let quadro = 0;
    const ver = () => { quadro = 0;
      if (indo.current) {
        const alvo = document.getElementById(`c-${indo.current.id}`)?.getBoundingClientRect().top ?? 0;
        if (Date.now() < indo.current.ate && Math.abs(alvo - 90) > 40) return;
        indo.current = null;
      }
      const fim = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const na = chave.split(',').filter((id) => { const e = document.getElementById(`c-${id}`); return e && (fim ? e.getBoundingClientRect().top < innerHeight : e.getBoundingClientRect().top < 150); });
      setAtual(na.at(-1) ?? chave.split(',')[0]);
    };
    const rolou = () => { quadro ||= requestAnimationFrame(ver); };
    ver();
    window.addEventListener('scroll', rolou, { passive: true });
    return () => { window.removeEventListener('scroll', rolou); cancelAnimationFrame(quadro); };
  }, [chave]);
  useEffect(() => {
    const a = document.querySelector<HTMLElement>('.abas-categorias [aria-current]'), pai = a?.parentElement;
    if (a && pai) pai.scrollTo({ left: a.offsetLeft - pai.clientWidth / 2 + a.clientWidth / 2, behavior: movimentoCheio() ? 'smooth' : 'instant' });
  }, [atual]);
  const escolher = (id: string) => { indo.current = { id, ate: Date.now() + 2500 }; setAtual(id); };
  return [atual, escolher] as const;
}

const Lugares = ({ lugares, atual, mudar }: { lugares: Lugar[]; atual: string; mudar: (id: string) => void }) => (
  <div className="lugares" role="radiogroup" aria-label="Seu lugar">{lugares.map((l) => <label key={l.id}><input type="radio" name="lugar" required checked={l.id === atual} onChange={() => mudar(l.id)} onClick={() => l.id === atual && mudar(l.id)} /><span>{l.nome}</span></label>)}</div>
);

/** O desenho do cardápio aparece na hora, enquanto os itens chegam. */
const Esqueleto = () => (
  <div className="esqueleto cardapio" role="status" aria-label="Carregando o cardápio">
    <header className="topo-cardapio"><div className="largura topo-linha"><i style={{ width: 210, height: 44 }} /><i style={{ width: 96, height: 56 }} /></div></header><Toldo />
    <main className="largura"><i style={{ height: 44 }} /><ul className="itens">{Array.from({ length: 6 }, (_, n) => <li key={n}><div><i style={{ width: '58%', height: 20 }} /><i style={{ height: 15 }} /><i style={{ width: '28%', height: 20 }} /></div><i /></li>)}</ul></main>
  </div>
);

function SobreOLugar({ r }: { r: Dados['restaurante'] }) {
  if (!r.fotos.length && !r.horarios && !r.telefone && !r.endereco) return null;
  return (
    <section className="lugar">
      <h2>Sobre o lugar</h2>
      {r.fotos.length > 0 && <ul className="galeria">{r.fotos.map((f, n) => <li key={f}><a href={f} target="_blank" rel="noreferrer"><img src={f} alt={`${r.nome}, foto ${n + 1}`} loading="lazy" /></a></li>)}</ul>}
      {r.endereco && <p>{r.endereco}</p>}
      {r.telefone && <a className="linha-icone" href={`tel:${r.telefone.replace(/[^\d+]/g, '')}`}><Phone size={16} />{r.telefone}</a>}
      {r.horarios && <dl className="semana">{[1, 2, 3, 4, 5, 6, 0].map((n) => <div key={n} className={n === new Date().getDay() ? 'hoje' : ''}><dt>{DIAS[n]}</dt><dd>{r.horarios![n] ? r.horarios![n]!.de === r.horarios![n]!.ate ? '24 horas' : `${r.horarios![n]!.de} às ${r.horarios![n]!.ate}` : 'Fechado'}</dd></div>)}</dl>}
    </section>
  );
}

function proximaAbertura(h: Horarios) {
  const agora = new Date(), hora = agora.toTimeString().slice(0, 5);
  for (let n = 0; n < 7; n++) {
    const dia = (agora.getDay() + n) % 7, d = h[dia];
    if (d && (n > 0 || hora < d.de)) return `Abre ${n === 0 ? 'hoje' : n === 1 ? 'amanhã' : DIAS[dia].toLowerCase()} às ${d.de}.`;
  }
  return '';
}

function Fechamento({ dados, onde, porLugar, linhas, porId, mudar, subtotal, fechar, recarregar, pedidosMudaram }: {
  dados: Dados; onde: Onde | null; porLugar: (id: string) => void; linhas: Linha[]; porId: Map<string, Item>; mudar: (f: (s: Linha[]) => Linha[]) => void;
  subtotal: number; fechar: () => void; recarregar: () => Promise<void>; pedidosMudaram: () => void;
}) {
  const ir = useNavigate();
  const { restaurante: r } = dados;
  const conta = useDados<{ nome: string; telefone: string; google: boolean } | null>('/cliente');
  const config = useConfig();
  const [nome, setNome] = useState<string | null>(null);
  const [telefone, setTelefone] = useState<string | null>(null);
  const [comTaxa, setComTaxa] = useState(r.taxa_servico_pct > 0);
  const [maior, setMaior] = useState(false);
  const [metodo, setMetodo] = useState<'pix' | 'caixa'>(r.pix ? 'pix' : 'caixa');
  const semQr = !onde?.token;
  const acao = useAcao();
  const temAlcool = linhas.some((l) => porId.get(l.id)!.alcoolico);
  const taxa = comTaxa ? Math.round((subtotal * r.taxa_servico_pct) / 100) : 0;
  const nomeAtual = nome ?? conta.dados?.nome ?? '';
  const telAtual = telefone ?? conta.dados?.telefone ?? '';

  const enviar = () => acao.fazer(async () => {
    const chave = chaveDoEnvio(r.slug, JSON.stringify([onde!.token ?? onde!.id, metodo, comTaxa, linhas, subtotal + taxa]));
    try {
      await api('POST', '/cliente', { nome: nomeAtual, telefone: telAtual });
      const { id } = await api('POST', '/pedidos', { mesa: onde!.token, lugar: onde!.id, metodo, chave, comTaxa, maiorDeIdade: maior, totalEsperado: subtotal + taxa, itens: linhas });
      envioConcluido(r.slug);
      mudar(() => []);
      deuCerto(metodo === 'pix' ? 'Pedido feito. Falta só pagar.' : 'Pedido feito. Agora pague no caixa.');
      ir(`/pedido/${id}`, { replace: history.state?.janela > 0 }); // troca a entrada da sacola: "voltar" leva ao cardápio de uma vez
    } catch (e) {
      if (e instanceof ErroApi && e.status === 409) { envioConcluido(r.slug); await recarregar(); }
      deuErrado('O pedido não foi enviado. Veja o motivo na tela.');
      pedidosMudaram(); // a resposta pode ter se perdido depois de o pedido entrar
      throw e;
    }
  });

  if (!linhas.length) return <Janela titulo="Seu pedido" fechar={fechar}><p className="vazio">Nenhum item no pedido.</p><button className="botao" onClick={fechar}>Voltar ao cardápio</button></Janela>;
  return (
    <Janela titulo="Seu pedido" fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); enviar(); }}>
        {!semQr && <p className="entrega"><MapPin size={19} />Vamos levar em <strong>{onde!.nome}</strong></p>}
        <ul className="linhas-pedido">
          {linhas.map((l) => {
            const i = porId.get(l.id)!;
            const trocar = (n: number) => { mudar((s) => s.flatMap((x) => (chaveLinha(x) === chaveLinha(l) ? (n ? [{ ...x, quantidade: n }] : []) : [x]))); };
            return <li key={chaveLinha(l)}><div><strong>{i.nome}</strong>{l.opcoes.length > 0 && <small>{escolhidas(i, l.opcoes).map((o) => o.nome).join(', ')}</small>}{l.observacao && <small>{l.observacao}</small>}<span>{reais(precoLinha(i, l))}</span></div><Quantidade valor={l.quantidade} minimo={0} mudar={trocar} maximo={i.estoque == null ? 50 : i.estoque - linhas.filter((x) => x.id === l.id && x !== l).reduce((t, x) => t + x.quantidade, 0)} /></li>;
          })}
        </ul>
        {r.taxa_servico_pct > 0 && <label className="marcar"><input type="checkbox" checked={comTaxa} onChange={(e) => { setComTaxa(e.target.checked); }} /><span>Taxa de serviço de {r.taxa_servico_pct}% (opcional)</span><b>{reais(Math.round((subtotal * r.taxa_servico_pct) / 100))}</b></label>}
        <p className="total"><span>Total</span><strong>{reais(subtotal + taxa)}</strong></p>

        {semQr && <><h3>Onde você está?</h3>
          {dados.lugares.length ? <Lugares lugares={dados.lugares} atual={onde?.id ?? ''} mudar={porLugar} /> : <p className="faixa"><QrCode size={24} />Falta só dizer a mesa: aponte a câmera do celular para o QR Code dela. Seu pedido fica guardado aqui.</p>}</>}
        <h3>Quem está pedindo</h3>
        {config?.google && !conta.dados?.google && <a className="botao claro" href={`/api/google/entrar?para=cliente&volta=${encodeURIComponent(`/r/${r.slug}?mesa=${onde?.token ?? ''}`)}`}>Entrar com Google</a>}
        <div className="dois">
          <Campo rotulo="Nome"><input required minLength={2} maxLength={60} autoComplete="name" value={nomeAtual} onChange={(e) => setNome(e.target.value)} /></Campo>
          <Campo rotulo="Celular com DDD"><input required type="tel" inputMode="tel" autoComplete="tel-national" value={telAtual} onChange={(e) => setTelefone(e.target.value)} /></Campo>
        </div>
        <p className="apoio">O restaurante usa seu nome e celular só para entregar este pedido e falar com você sobre ele. <Link to="/privacidade">Privacidade</Link></p>

        <h3>Pagamento</h3>
        <div className="opcoes">
          {r.pix && <label><input type="radio" name="metodo" checked={metodo === 'pix'} onChange={() => { setMetodo('pix'); }} /><Smartphone size={26} /><span><strong>Pix</strong>O preparo começa assim que você pagar</span></label>}
          {r.aceita_caixa && !(semQr && dados.lugares.length > 0) && <label><input type="radio" name="metodo" checked={metodo === 'caixa'} onChange={() => { setMetodo('caixa'); }} /><Banknote size={26} /><span><strong>Cartão ou dinheiro</strong>Pague no caixa para o preparo começar</span></label>}
        </div>
        {temAlcool && <label className="marcar"><input type="checkbox" required checked={maior} onChange={(e) => setMaior(e.target.checked)} /><span>Tenho 18 anos ou mais. A equipe pode pedir documento na entrega.</span></label>}
        <Aviso>{acao.erro}</Aviso>
        <div className="rodape-janela"><button className="botao grande" disabled={acao.ocupado || (semQr && !dados.lugares.length)} aria-busy={acao.ocupado}>{metodo === 'pix' ? 'Ir para o Pix' : 'Fazer pedido'}<b>{reais(subtotal + taxa)}</b><ChevronRight size={22} /></button></div>
      </form>
    </Janela>
  );
}
