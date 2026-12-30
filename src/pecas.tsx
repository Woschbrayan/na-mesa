import { Check, Clock3, Minus, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';
import { precoLinha, reais, type Item, type Linha } from './api';
import { MARCA } from './marca';
import { Errado, Espera, MudarMovimento, useJanela } from './movimento';

export function Marca() {
  return <span className="marca"><img src="/icone.svg" alt="" width="30" height="30" />{MARCA}</span>;
}
/** Barrado de toldo: a assinatura visual do produto. */
export const Toldo = () => <div className="toldo" aria-hidden="true" />;

/** Erro dentro da tela. Se estiver fora da vista, a tela rola até ele: botão que "não faz nada" é o pior aviso. */
export function Aviso({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (children) ref.current?.scrollIntoView({ block: 'nearest' }); }, [children]);
  // A chave refaz a animação quando o texto muda.
  return children ? <p key={String(children)} ref={ref} className="aviso-erro" role="alert"><Errado /><span>{children}</span></p> : null;
}

export function Carregando({ erro, tentar }: { erro?: Error | null; tentar?: () => unknown }) {
  const [tentando, setTentando] = useState(false);
  if (!erro) return <div className="vazio carregando" role="status"><Espera /><p>Carregando…</p></div>;
  return <div className="vazio" role="alert"><Errado key={erro.message} tamanho={76} /><p>{erro.message}</p>
    {tentar && <button className="botao claro" aria-busy={tentando} disabled={tentando} onClick={async () => { setTentando(true); await tentar(); setTentando(false); }}>Tentar de novo</button>}</div>;
}

/** Página inteira para quando algo não deu: endereço errado, restaurante que saiu do ar, internet fora. */
export function PaginaErro({ erro, tentar }: { erro: { message: string; status?: number }; tentar?: () => unknown }) {
  return <><header className="topo-cardapio"><div className="largura barra"><Link to="/" aria-label={`${MARCA}, início`} style={{ textDecoration: 'none' }}><Marca /></Link></div></header><Toldo />
    <main>{erro.status === 404 || !tentar ? <div className="vazio" role="alert"><Errado tamanho={76} /><p>{erro.message}</p><Link className="botao" to="/">Ir para o início</Link></div> : <Carregando erro={erro as Error} tentar={tentar} />}</main></>;
}

export function Janela({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saindo, setSaindo] = useState(false);
  useJanela(ref);
  // Fecha com a folha descendo. Quem fecha por dentro (salvou, enviou) não espera.
  const sair = () => { if (saindo) return; setSaindo(true); setTimeout(() => { fechar(); setSaindo(false); }, 160); };
  // "Voltar" do celular fecha a janela em vez de sair da página.
  const saiRef = useRef(sair); saiRef.current = sair;
  const entrada = useRef<{ nivel: number; aberta: boolean } | null>(null);
  useEffect(() => {
    // A referência sobrevive à montagem dupla do modo estrito: uma entrada no histórico por janela.
    if (!entrada.current) {
      const nivel = (Number(history.state?.janela) || 0) + 1;
      history.pushState({ ...history.state, janela: nivel }, '');
      entrada.current = { nivel, aberta: true };
    }
    const e = entrada.current; e.aberta = true;
    const voltou = () => { if ((Number(history.state?.janela) || 0) < e.nivel) saiRef.current(); };
    addEventListener('popstate', voltou);
    return () => {
      removeEventListener('popstate', voltou);
      e.aberta = false;
      // Fechou pelo X, Esc ou ao salvar: tira a entrada desta janela, para o próximo "voltar" não ficar sem efeito.
      setTimeout(() => { if (!e.aberta && Number(history.state?.janela) === e.nivel) history.back(); }, 0);
    };
  }, []);
  return (
    <dialog ref={ref} className={saindo ? 'janela saindo' : 'janela'} aria-label={titulo} onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); sair(); }}
      onMouseDown={(e) => { if (e.target === ref.current) sair(); }}>
      <div className="janela-dentro">
        <header><h2>{titulo}</h2><button className="so-icone" onClick={sair} aria-label="Fechar"><X size={22} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

/** Botão que faz uma coisa e mostra que está fazendo. Só ele gira, não os vizinhos. */
export function Fazer({ fazer, children, className = 'botao', disabled, ...resto }: { fazer: () => Promise<unknown>; children: ReactNode } & Omit<ComponentProps<'button'>, 'onClick'>) {
  const [ocupado, setOcupado] = useState(false);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  return <button type="button" className={className} aria-busy={ocupado} disabled={disabled || ocupado} {...resto}
    onClick={async () => { setOcupado(true); try { await fazer(); } finally { if (vivo.current) setOcupado(false); } }}>{children}</button>;
}

export function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: string; children: ReactNode }) {
  return <label className="campo"><span>{rotulo}</span>{children}{ajuda && <small>{ajuda}</small>}</label>;
}

export function Rodape() {
  return <footer className="rodape largura"><Marca /><nav aria-label="Rodapé"><Link to="/para-restaurantes">Para restaurantes</Link><Link to="/meus-dados">Meus dados</Link><Link to="/privacidade">Privacidade</Link><Link to="/termos">Termos</Link><MudarMovimento className="como-link" /></nav></footer>;
}

export function Quantidade({ valor, mudar, minimo = 1, maximo = 50 }: { valor: number; mudar: (n: number) => void; minimo?: number; maximo?: number }) {
  return (
    <div className="quantidade">
      <button type="button" aria-label="Diminuir" disabled={valor <= minimo} onClick={() => mudar(valor - 1)}><Minus size={18} /></button>
      <output>{valor}</output>
      <button type="button" aria-label="Aumentar" disabled={valor >= maximo} onClick={() => mudar(valor + 1)}><Plus size={18} /></button>
    </div>
  );
}

/** Escolha de opções, observação e quantidade. Usado pelo cliente e pelo garçom. */
export function EscolherItem({ item, podePedir, fechar, adicionar }: { item: Item; podePedir: boolean; fechar: () => void; adicionar: (l: Linha) => boolean | void }) {
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState('');
  const [opcoes, setOpcoes] = useState<string[]>([]);
  const [faltou, setFaltou] = useState('');
  const foi = useRef(false); // toque duplo não soma dois
  const linha = { id: item.id, quantidade, observacao: observacao.trim(), opcoes };
  return (
    <Janela titulo={item.nome} fechar={fechar}>
      {item.foto_url && <img className="foto-grande" src={item.foto_url} alt="" />}
      {item.descricao && <p>{item.descricao}</p>}
      <p className="linha-icone apoio"><Clock3 size={17} />Pronto em cerca de {item.minutos_preparo} min{item.alcoolico && '. Venda só para maiores de 18 anos'}</p>
      <form onSubmit={(e) => {
        e.preventDefault();
        const g = item.grupos.find((g) => g.opcoes.filter((o) => opcoes.includes(o.id)).length < g.minimo);
        if (g) { setFaltou(g.id); document.getElementById(`g-${g.id}`)?.scrollIntoView({ block: 'center' }); } else if (!foi.current) { foi.current = true; if (adicionar(linha) === false) foi.current = false; }
      }}>
        {item.grupos.map((g) => {
          const marcadas = g.opcoes.filter((o) => opcoes.includes(o.id)).length;
          const unica = g.maximo === 1 && g.minimo === 1;
          return (
            <fieldset key={g.id} id={`g-${g.id}`} className={faltou === g.id ? 'grupo escolhas faltou' : 'grupo escolhas'}>
              <legend>{g.nome}<small>{g.minimo ? (g.minimo === g.maximo ? `Escolha ${g.minimo}` : `Escolha de ${g.minimo} a ${g.maximo}`) : `Opcional, até ${g.maximo}`}</small>{g.minimo > 0 && (marcadas >= g.minimo ? <b className="etiqueta feita"><Check size={14} />Escolhido</b> : <b className="etiqueta">Obrigatório</b>)}</legend>
              {faltou === g.id && <p role="alert">Falta escolher aqui.</p>}
              {g.opcoes.map((o) => {
                const marcada = opcoes.includes(o.id);
                return <label key={o.id} className="marcar"><input type={unica ? 'radio' : 'checkbox'} name={g.id} checked={marcada} disabled={!podePedir || !o.disponivel || (!unica && !marcada && marcadas >= g.maximo)}
                  onChange={() => { setFaltou(''); setOpcoes((s) => (unica ? [...s.filter((id) => !g.opcoes.some((x) => x.id === id)), o.id] : marcada ? s.filter((id) => id !== o.id) : [...s, o.id])); }} />
                  <span>{o.nome}{!o.disponivel && ' (acabou)'}</span>{o.preco_centavos > 0 && <b>+ {reais(o.preco_centavos)}</b>}</label>;
              })}
            </fieldset>
          );
        })}
        {!podePedir && <p className="faixa">Não dá para pedir agora: o restaurante está fechado.</p>}
        {podePedir && <>
          <Campo rotulo="Alguma observação?"><input value={observacao} maxLength={140} placeholder="Ex.: sem cebola" onChange={(e) => setObservacao(e.target.value)} /></Campo>
          <div className="rodape-janela"><Quantidade valor={quantidade} mudar={setQuantidade} maximo={Math.max(1, Math.min(50, item.estoque ?? 50))} />
            <button className="botao grande"><Plus size={20} />Adicionar<b>{reais(precoLinha(item, linha))}</b></button></div>
        </>}
      </form>
    </Janela>
  );
}
