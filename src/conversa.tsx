import { ArrowDown, Check, CheckCheck, Clock3, ImagePlus, RotateCw, SendHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, ErroApi, hora, ouvir } from './api';
import { aoEnviar, enfileirar, tentarDeNovo, reenviarTudo, tirarDaFila, usePendentes, type Foto, type Pendente } from './fila';
import { deuErrado, Errado, Espera, movimentoCheio } from './movimento';
import { Janela } from './pecas';

type Lado = 'cliente' | 'equipe';
type Mensagem = { id: number; autor: Lado; chave: string; texto: string; foto: boolean; foto_l: number | null; foto_a: number | null; criada_em: string; quem?: string | null };
export type Parte = { id: string | null; recebeu: number; leu: number; nao_lidas: number; tem_mais: boolean; silenciada?: boolean; mensagens: Mensagem[] };
/** Monta o endereço de cada ação: '' lê e envia, '/lida', '/digitando' e '/fotos/N'. */
export type Rota = (acao: string, extra?: string) => string;

/** Mensagens, envio e avisos de uma conversa. Use com `key`, para recomeçar ao trocar de conversa. */
export function useConversa<T extends Parte>({ lado, rota, canal, guarda }: { lado: Lado; rota: Rota; canal: string | null; guarda: string }) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [visto, setVisto] = useState({ recebeu: 0, leu: 0 });
  const [novasDesde, setNovasDesde] = useState<number | null>(null);
  const [digitando, setDigitando] = useState(false);
  const [conectado, setConectado] = useState(true);
  const pendentes = usePendentes(guarda);
  const primeira = useRef(true), rotaAtual = useRef(rota), fotos = useRef(new Map<string, string>()), ultimaDoServidor = useRef(0);
  rotaAtual.current = rota;
  const juntar = useCallback((novas: Mensagem[]) => setMensagens((atuais) => {
    const m = new Map(atuais.map((x) => [x.id, x]));
    novas.forEach((x) => m.set(x.id, x));
    return [...m.values()].sort((a, b) => a.id - b.id);
  }), []);

  const recarregar = useCallback(async () => {
    try {
      const d = await api<T>('GET', rotaAtual.current(''));
      const ate = ultimaDoServidor.current;
      ultimaDoServidor.current = Math.max(ate, d.mensagens.at(-1)?.id ?? 0);
      setDados(d); setErro(null); setConectado(true);
      setVisto((v) => ({ recebeu: Math.max(v.recebeu, d.recebeu), leu: Math.max(v.leu, d.leu) }));
      if (primeira.current) {
        primeira.current = false;
        setTemMais(d.tem_mais);
        if (d.nao_lidas) setNovasDesde(d.mensagens.filter((m) => m.autor !== lado).at(-d.nao_lidas)?.id ?? null);
        setMensagens(d.mensagens);
      } else setMensagens((atuais) => {
        // Ficou muito tempo sem sinal: se chegou mais que uma página, recomeça dela para não deixar buraco no meio.
        const buraco = d.tem_mais && ate > 0 && d.mensagens[0].id > ate;
        if (buraco) setTemMais(true);
        const m = new Map((buraco ? [] : atuais).map((x) => [x.id, x]));
        d.mensagens.forEach((x) => m.set(x.id, x));
        return [...m.values()].sort((a, b) => a.id - b.id);
      });
      // Enviada, mas a confirmação se perdeu no caminho.
      const chegaram = new Set(d.mensagens.map((m) => m.chave));
      tirarDaFila(guarda, (p) => chegaram.has(p.chave));
    } catch (e) { setErro(e as ErroApi); if ((e as ErroApi).status === 0) setConectado(false); }
  }, [lado, guarda]);

  useEffect(() => aoEnviar(guarda, ({ id, chave, texto, criada_em, foto }) => {
    if (foto) fotos.current.set(chave, foto.url);
    juntar([{ id, chave, texto, autor: lado, criada_em, foto: Boolean(foto), foto_l: foto?.l ?? null, foto_a: foto?.a ?? null }]);
  }), [guarda, lado, juntar]);

  const idConversa = useRef<string | null>(null);
  idConversa.current = dados?.id ?? null;
  useEffect(() => { recarregar(); }, [recarregar]);
  useEffect(() => {
    const voltou = () => { if (!document.hidden) recarregar(); };
    let fim: ReturnType<typeof setTimeout>;
    const parar = canal ? ouvir(canal, { estado: setConectado, ligou: () => { voltou(); reenviarTudo(); }, conversa: (e) => {
      if (idConversa.current && e.conversa !== idConversa.current) return;
      // "visto" não mexe no "digitando": quem parou de escrever some pelo tempo.
      if (e.tipo !== 'visto') { clearTimeout(fim); setDigitando(e.tipo === 'digitando'); }
      if (e.tipo === 'digitando') fim = setTimeout(() => setDigitando(false), 4500); else recarregar();
    } }) : undefined;
    window.addEventListener('online', voltou);
    document.addEventListener('visibilitychange', voltou);
    const reserva = setInterval(voltou, 30_000);
    return () => { parar?.(); clearTimeout(fim); clearInterval(reserva); window.removeEventListener('online', voltou); document.removeEventListener('visibilitychange', voltou); };
  }, [canal, recarregar]);
  useEffect(() => { const f = fotos.current; return () => f.forEach((u) => URL.revokeObjectURL(u)); }, []);

  return {
    lado, rota, guarda, dados, erro, mensagens, pendentes, visto, novasDesde, digitando, conectado, temMais, recarregar, previa: (chave: string) => fotos.current.get(chave),
    enviar: (texto: string, foto?: Foto) => enfileirar(guarda, rota(''), texto, foto),
    tentarDeNovo: () => tentarDeNovo(guarda),
    desistir: (chave: string) => tirarDaFila(guarda, (p) => p.chave === chave),
    buscarAntigas: async () => { const d = await api<T>('GET', rota('', `antes=${mensagens[0].id}`)); setTemMais(d.tem_mais); juntar(d.mensagens); },
  };
}
const diaDe = (d: string) => {
  const x = new Date(d), hoje = new Date(), ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  return x.toDateString() === hoje.toDateString() ? 'Hoje' : x.toDateString() === ontem.toDateString() ? 'Ontem' : x.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
};
const SO_EMOJI = /^(\p{Extended_Pictographic}\uFE0F?\u200D?){1,3}$/u;

/** Mensagens e campo de escrever. O cabeçalho fica com quem usa. `prontas` são frases que caem no campo com um toque. */
export function Conversa({ c, prontas, inicio, aviso, escrever = true }: { c: ReturnType<typeof useConversa>; prontas: string[]; inicio: ReactNode; aviso?: ReactNode; escrever?: boolean }) {
  const caixa = useRef<HTMLDivElement>(null), linhaNovas = useRef<HTMLLIElement>(null);
  const noFim = useRef(true), alturaAntes = useRef(0), lida = useRef(0), abriu = useRef(false), mexeu = useRef(Date.now());
  const [longe, setLonge] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [grande, setGrande] = useState<string | null>(null);
  const { mensagens, pendentes, lado, dados, visto, digitando } = c;
  const ultimaDoOutro = mensagens.filter((m) => m.autor !== lado).at(-1)?.id ?? 0;
  const naoVistas = longe ? mensagens.filter((m) => m.autor !== lado && m.id > lida.current).length : 0;

  const marcar = useCallback(() => {
    if (document.hidden || !noFim.current || ultimaDoOutro <= lida.current) return;
    // O tablet do balcão fica aceso sozinho: só vale como lida se alguém mexeu nele há pouco.
    if (lado === 'equipe' && Date.now() - mexeu.current > 60_000) return;
    const antes = lida.current;
    lida.current = ultimaDoOutro;
    api('POST', c.rota('/lida'), { ate: ultimaDoOutro }).catch(() => { lida.current = antes; });
  }, [ultimaDoOutro, c.rota, lado]);
  // `dados` muda a cada busca: se a marca falhou por falta de sinal, vai na próxima.
  useEffect(marcar, [marcar, longe, dados]);
  useEffect(() => {
    const mexer = () => { mexeu.current = Date.now(); marcar(); };
    const gestos = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus'] as const;
    gestos.forEach((g) => window.addEventListener(g, mexer, { passive: true }));
    document.addEventListener('visibilitychange', marcar);
    return () => { gestos.forEach((g) => window.removeEventListener(g, mexer)); document.removeEventListener('visibilitychange', marcar); };
  }, [marcar]);

  const descer = (suave = false) => { const e = caixa.current; if (e) e.scrollTo({ top: e.scrollHeight, behavior: suave && movimentoCheio() ? 'smooth' : 'instant' }); };
  const primeiraId = mensagens[0]?.id, quantasMinhas = pendentes.length;
  const primeiraAntes = useRef<number | undefined>(undefined), minhasAntes = useRef(0);
  useLayoutEffect(() => {
    const e = caixa.current;
    if (!e || !dados) return;
    if (!abriu.current) { abriu.current = true; if (linhaNovas.current) linhaNovas.current.scrollIntoView({ block: 'center' }); else descer(); }
    // Chegaram mensagens antigas em cima: segura a leitura no mesmo ponto.
    else if (primeiraAntes.current && primeiraId! < primeiraAntes.current) e.scrollTop += e.scrollHeight - alturaAntes.current;
    else if (noFim.current || quantasMinhas > minhasAntes.current) descer();
    primeiraAntes.current = primeiraId; minhasAntes.current = quantasMinhas; alturaAntes.current = e.scrollHeight;
  }, [dados, mensagens, primeiraId, quantasMinhas, digitando]);
  // O teclado abriu ou a janela mudou de tamanho: continua mostrando a última mensagem.
  useEffect(() => { const o = new ResizeObserver(() => { if (noFim.current) descer(); }); if (caixa.current) o.observe(caixa.current); return () => o.disconnect(); }, []);

  const rolou = async () => {
    const e = caixa.current!;
    noFim.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60;
    if (longe === noFim.current) setLonge(!noFim.current);
    if (e.scrollTop < 120 && c.temMais && !buscando) { setBuscando(true); await c.buscarAntigas().catch((x) => deuErrado(x.message)); setBuscando(false); }
  };

  type Balao = Omit<Mensagem, 'id'> & { id?: number; pendente?: Pendente };
  const todas: Balao[] = [...mensagens, ...pendentes.map((p) => ({ autor: lado, chave: p.chave, texto: p.texto, foto: Boolean(p.foto), foto_l: p.foto?.l ?? null, foto_a: p.foto?.a ?? null, criada_em: p.criada_em, pendente: p }))];
  return (
    <div className="conversa">
      <div ref={caixa} className="mensagens" onScroll={rolou} tabIndex={0} role="log" aria-label="Mensagens">
        {!dados ? <div className="vazio carregando"><Espera /></div> : <>
          {buscando && <div className="antigas"><Espera tamanho={26} /></div>}
          {!todas.length && inicio}
          <ul>{todas.map((m, n) => {
            const antes = todas[n - 1], meu = m.autor === lado, novoDia = !antes || diaDe(antes.criada_em) !== diaDe(m.criada_em);
            const colada = !novoDia && antes?.autor === m.autor && antes.quem === m.quem && Date.parse(m.criada_em) - Date.parse(antes.criada_em) < 180_000 && m.id !== c.novasDesde;
            const url = m.foto ? c.previa(m.chave) ?? m.pendente?.foto?.url ?? `/api${c.rota(`/fotos/${m.id}`)}` : null;
            return [
              novoDia && <li key={`d${m.chave}`} className="dia"><span>{diaDe(m.criada_em)}</span></li>,
              m.id === c.novasDesde && m.id !== undefined && <li key="novas" ref={linhaNovas} className="dia novas"><span>Mensagens novas</span></li>,
              <li key={m.chave + m.autor} className={`balao${meu ? ' meu' : ''}${colada ? ' colada' : ''}${m.pendente?.falhou ? ' falhou' : ''}${url ? ' com-foto' : ''}${!url && SO_EMOJI.test(m.texto) ? ' emoji' : ''}`}>
                <div>
                  {meu && lado === 'equipe' && m.quem && !colada && <b className="quem">{m.quem}</b>}
                  {url && <button className="foto-msg" aria-label="Ampliar foto" onClick={() => setGrande(url)}><img src={url} alt={m.texto || 'Foto'} width={m.foto_l ?? 640} height={m.foto_a ?? 480} loading="lazy" /></button>}
                  {m.texto && <p>{m.texto}</p>}
                  <small>{hora(m.criada_em)}{meu && <Estado m={m} visto={visto} />}</small>
                </div>
                {m.pendente?.falhou && <span className="nao-foi" role="alert">{m.pendente.falhou} <button onClick={c.tentarDeNovo}><RotateCw size={15} />Tentar de novo</button><button onClick={() => c.desistir(m.chave)}>Apagar</button></span>}
              </li>];
          })}
            {digitando && <li className="balao digitando" aria-label="Digitando"><div><i /><i /><i /></div></li>}</ul></>}
      </div>
      {longe && <button className="descer" aria-label={naoVistas ? `${naoVistas} novas. Ir para o fim` : 'Ir para o fim'} onClick={() => descer(true)}>{naoVistas > 0 && <b>{naoVistas}</b>}<ArrowDown size={22} /></button>}
      {!c.conectado && dados && <p className="sem-sinal" role="status">Sem conexão. Suas mensagens vão quando o sinal voltar.</p>}
      {aviso}
      {escrever && dados && <Escrever c={c} prontas={prontas} enviou={() => { noFim.current = true; }} />}
      {grande && <Janela titulo="Foto" fechar={() => setGrande(null)}><img className="foto-cheia" src={grande} alt="Foto da conversa" /></Janela>}
    </div>
  );
}

function Estado({ m, visto }: { m: { id?: number; pendente?: Pendente }; visto: { recebeu: number; leu: number } }) {
  if (m.pendente?.falhou) return <Errado tamanho={16} />;
  const [Icone, nome, classe] = !m.id ? [Clock3, 'Enviando', 'relogio-msg'] as const : m.id <= visto.leu ? [CheckCheck, 'Lida', 'lida'] as const : m.id <= visto.recebeu ? [CheckCheck, 'Entregue', ''] as const : [Check, 'Enviada', ''] as const;
  return <span key={nome} className={`estado-msg ${classe}`} role="img" aria-label={nome} title={nome}><Icone size={17} /></span>;
}

function Escrever({ c, prontas, enviou }: { c: ReturnType<typeof useConversa>; prontas: string[]; enviou: () => void }) {
  const chave = `rascunho:${c.guarda}`;
  const [texto, setTexto] = useState(() => sessionStorage.getItem(chave) ?? '');
  const [foto, setFoto] = useState<Foto | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null), avisou = useRef(0);
  const mudar = (t: string) => { setTexto(t); try { sessionStorage.setItem(chave, t); } catch { /* sem espaço */ } };
  useLayoutEffect(() => { const e = campo.current!; e.style.height = 'auto'; e.style.height = `${Math.min(e.scrollHeight + 3, 132)}px`; }, [texto]);
  const escolher = async (arq?: File | null) => { if (arq) try { setFoto(await reduzir(arq)); campo.current?.focus(); } catch { deuErrado('Não consegui abrir esta imagem. Use JPG, PNG ou WebP.'); } };
  const enviar = () => {
    if (!texto.trim() && !foto) return;
    enviou();
    c.enviar(texto.trim(), foto ?? undefined);
    mudar(''); setFoto(null); avisou.current = 0;
    campo.current?.focus();
  };
  return (
    <form className="escrever" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
      {foto && <div className="foto-escolhida"><img src={foto.url} alt="Foto escolhida" /><span>Escreva uma legenda, se quiser</span><button type="button" className="so-icone" aria-label="Tirar foto" onClick={() => { URL.revokeObjectURL(foto.url); setFoto(null); }}><X size={20} /></button></div>}
      {!texto && !foto && <div className="prontas">{prontas.map((p) => <button key={p} type="button" onClick={() => { mudar(p); campo.current?.focus(); }}>{p}</button>)}</div>}
      <label className="so-icone clipe" title="Enviar foto"><ImagePlus size={23} /><input type="file" aria-label="Enviar foto" accept="image/jpeg,image/png,image/webp" onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ''; }} /></label>
      <textarea ref={campo} rows={1} maxLength={1000} aria-label="Mensagem" placeholder="Mensagem" enterKeyHint="send" value={texto}
        onPaste={(e) => { const arq = [...e.clipboardData.files].find((f) => f.type.startsWith('image/')); if (arq) { e.preventDefault(); escolher(arq); } }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(); } }}
        onChange={(e) => {
          mudar(e.target.value);
          if (e.target.value.trim() && c.dados?.id && Date.now() - avisou.current > 2500) { avisou.current = Date.now(); api('POST', c.rota('/digitando')).catch(() => {}); }
        }} />
      <button className="mandar" aria-label="Enviar" disabled={!texto.trim() && !foto}><SendHorizontal size={22} /></button>
    </form>
  );
}

/** Navegador mais antigo não conhece a opção de girar pela câmera; o <img> gira sozinho e serve em todos. */
async function abrirImagem(arq: File) {
  try { return await createImageBitmap(arq, { imageOrientation: 'from-image' }); } catch { /* tenta do outro jeito */ }
  const img = new Image();
  img.src = URL.createObjectURL(arq);
  try { await img.decode(); return img; } catch (e) { URL.revokeObjectURL(img.src); throw e; }
}
/** Foto de celular tem vários MB. Reduzir aqui faz ela sair mesmo com o 4G fraco da praia. */
async function reduzir(arq: File): Promise<Foto> {
  const img = await abrirImagem(arq);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), l = Math.round(img.width * k), a = Math.round(img.height * k);
  const tela = document.createElement('canvas');
  tela.width = l; tela.height = a;
  const g = tela.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, l, a); // PNG transparente não vira fundo preto
  g.drawImage(img, 0, 0, l, a);
  if (img instanceof ImageBitmap) img.close(); else URL.revokeObjectURL(img.src);
  const arquivo = await new Promise<Blob | null>((r) => tela.toBlob(r, 'image/jpeg', 0.84));
  if (!arquivo) throw new Error('imagem');
  return { arquivo, url: URL.createObjectURL(arquivo), l, a };
}

/** No iPhone o teclado cobre a página em vez de encolher. Acompanha a parte que sobra visível. */
export function useAlturaVisivel() {
  useEffect(() => {
    const v = window.visualViewport, raiz = document.documentElement.style;
    if (!v) return;
    const medir = () => { raiz.setProperty('--altura', `${v.height}px`); raiz.setProperty('--topo', `${v.offsetTop}px`); };
    medir();
    v.addEventListener('resize', medir); v.addEventListener('scroll', medir);
    return () => { v.removeEventListener('resize', medir); v.removeEventListener('scroll', medir); raiz.removeProperty('--altura'); raiz.removeProperty('--topo'); };
  }, []);
}
