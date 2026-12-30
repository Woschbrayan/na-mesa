import { Check, Copy, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, hora, reais, useAcao, useAgora, useDados, type Pedido, type Preparo } from '../api';
import { celebrar, Certo, confirmar, deuCerto, Errado } from '../movimento';
import { Aviso, Campo, Carregando, PaginaErro, Rodape, Toldo } from '../pecas';
import { tocar } from '../som';
import { AbrirChat } from './AbrirChat';
import { Cena, type NomeCena } from './Cenas';

export function rotuloPedido(p: Pedido) {
  if (p.status === 'aguardando_pagamento') return p.metodo === 'pix' ? 'esperando o Pix' : 'pague no caixa para começar';
  if (p.status === 'em_andamento') return p.preparos.some((x) => x.status === 'pronto') ? 'está pronto e já vai para você' : 'em preparo';
  return { entregue: 'entregue', cancelado: 'cancelado', expirado: 'expirou sem pagamento' }[p.status];
}
const PASSOS: [Preparo['status'], string][] = [['novo', 'Recebido'], ['preparando', 'Preparando'], ['pronto', 'Pronto'], ['entregue', 'Entregue']];
const SETOR = { bar: 'Bebidas', cozinha: 'Comidas' };

export function MeuPedido() {
  const { id } = useParams();
  const { dados: p, erro, conectado, recarregar } = useDados<Pedido>(`/pedidos/${id}`, '/cliente/eventos');
  const acao = useAcao();
  const agora = useAgora(1000);
  const [manual, setManual] = useState(false);
  const [copiado, setCopiado] = useState(false);
  // Mudou com a tela aberta: avisa na hora, com som e vibração quando fica pronto.
  const antes = useRef<Pedido | null>(null);
  useEffect(() => {
    if (!p) return;
    const a = antes.current;
    antes.current = p;
    document.title = `${p.preparos.some((x) => x.status === 'pronto') ? 'Pronto! ' : ''}Pedido ${p.numero}`;
    if (!a || a.id !== p.id) return;
    if (a.status === 'aguardando_pagamento' && p.status === 'em_andamento') return celebrar({ tipo: 'certo', titulo: 'Pagamento confirmado', texto: 'Seu pedido já entrou na fila de preparo.' });
    if (a.status !== p.status && p.status === 'entregue') return celebrar({ tipo: 'certo', titulo: 'Tudo entregue', texto: 'Aproveite! Depois conte como foi.' });
    if (a.status !== p.status && p.status === 'cancelado' && p.motivo_cancelamento !== 'Cancelado pelo cliente') return celebrar({ tipo: 'errado', titulo: 'Pedido cancelado', texto: p.motivo_cancelamento ?? undefined });
    for (const x of p.preparos) {
      const era = a.preparos.find((y) => y.setor === x.setor)?.status;
      if (era === x.status) continue;
      const nome = SETOR[x.setor];
      if (x.status === 'preparando' && era === 'novo') deuCerto(`${nome}: o preparo começou.`);
      if (x.status === 'pronto') { deuCerto(`${nome}: está pronto e já vai para ${p.mesa}.`); navigator.vibrate?.([200, 100, 200]); tocar([660, 880, 1175]); }
      if (x.status === 'entregue') deuCerto(`${nome}: entregue.`);
    }
  }, [p]);
  if (!p) return erro ? <PaginaErro erro={erro.status === 401 ? { message: 'Este pedido foi feito em outro aparelho. Abra por lá para acompanhar.' } : erro} tentar={erro.status === 401 ? undefined : recarregar} /> : <Carregando />;
  const esperando = p.status === 'aguardando_pagamento';
  const resta = Math.max(0, Math.floor((Date.parse(p.expira_em) - agora) / 1000));
  const post = (rota: string, certo?: string) => acao.fazer(async () => { await api('POST', `/pedidos/${id}/${rota}`); await recarregar(); }, certo);

  return (
    <div className="meu-pedido">
      <header className="topo-cardapio"><div className="largura topo-linha">
        <div><p>{p.restaurante}</p><h1>Pedido {p.numero}</h1></div>
        <div className="placa-mesa"><small>Entregar em</small><strong>{p.mesa}</strong></div>
      </div></header>
      <Toldo />
      <main className="largura estreita">
        {!conectado && <p className="faixa" role="status">Sem conexão. Tentando atualizar…</p>}
        {esperando && p.metodo === 'pix' && (
          <section className="pix">
            <div className="pagar-topo"><div className="palco"><Cena nome="pagar" /></div>
              <h2>Pague {reais(p.total_centavos)} no Pix</h2>
              <p>O preparo começa assim que o pagamento cair. Esta tela avisa sozinha.</p>
              <Restante s={resta} /></div>
            {p.pix_qr && <div className="qr" dangerouslySetInnerHTML={{ __html: p.pix_qr }} />}
            {p.simulado ? <>
              <p className="faixa">Ambiente de teste: este código não é um Pix de verdade e nada é cobrado.</p>
              <button className="botao grande" disabled={acao.ocupado} aria-busy={acao.ocupado} onClick={() => post('simular-pagamento')}>Simular pagamento</button>
            </> : p.pix_copia_cola && <button className="botao grande" onClick={async () => { try { await navigator.clipboard.writeText(p.pix_copia_cola!); setCopiado(true); deuCerto('Código Pix copiado. Cole no aplicativo do banco.'); setTimeout(() => setCopiado(false), 4000); } catch { setManual(true); } }}>{copiado ? <Certo tamanho={24} /> : <Copy size={19} />}{copiado ? 'Código copiado' : 'Copiar código Pix'}</button>}
            {manual && <Campo rotulo="Seu celular não deixou copiar. Segure o código e toque em Copiar"><textarea readOnly rows={4} value={p.pix_copia_cola ?? ''} onFocus={(e) => e.target.select()} /></Campo>}
          </section>
        )}
        {esperando && p.metodo === 'caixa' && <section className="pix pagar-topo"><div className="palco"><Cena nome="pagar" /></div><h2>Pague {reais(p.total_centavos)} no caixa</h2><p>Diga que é o <strong>pedido {p.numero}</strong>. O preparo começa quando o caixa confirmar. Pague até {hora(p.expira_em)}.</p></section>}
        {p.status === 'cancelado' && <section className="fim-triste"><Errado tamanho={84} /><h2>Pedido cancelado</h2><p>Motivo: {p.motivo_cancelamento}</p>
          {devolucao(p)}</section>}
        {p.status === 'expirado' && <section className="fim-triste"><Errado tamanho={84} /><h2>O tempo para pagar acabou</h2>{devolucao(p) ?? <p>Nada foi cobrado. Faça o pedido de novo quando quiser.</p>}</section>}
        {(p.status === 'em_andamento' || p.status === 'entregue') && p.preparos.map((x) => {
          const atual = PASSOS.findIndex(([s]) => s === x.status);
          const { cena, titulo, texto } = etapa(x, p.mesa);
          return (
            <section key={x.setor} className={`andamento ${x.status}`}>
              <div className="agora-topo"><div key={`c${x.status}`} className="palco"><Cena nome={cena} /></div>
                <div key={x.status} role="status"><span className="setor">{SETOR[x.setor]}</span><h2>{titulo}</h2><p>{texto}</p></div></div>
              <p className="apoio">{p.itens.filter((i) => i.setor === x.setor).map((i) => `${i.quantidade}x ${i.nome}`).join(', ')}</p>
              <ol>{PASSOS.map(([s, nome], n) => <li key={s} className={n < atual || x.status === 'entregue' ? 'feito' : n === atual ? 'agora' : ''} aria-current={n === atual ? 'step' : undefined}><i>{(n < atual || x.status === 'entregue') && <Check size={15} strokeWidth={3} />}</i>{nome}</li>)}</ol>
              {atual < 2 && p.pago_em && <Previsao desde={p.pago_em} minutos={x.minutos_previstos} agora={agora} />}
            </section>
          );
        })}
        {p.status === 'entregue' && <Avaliar p={p} recarregar={recarregar} />}
        <AbrirChat slug={p.slug} nome={p.restaurante} jeito="cartao" />
        <section>
          <h2>Resumo</h2>
          <ul className="resumo">{p.itens.map((i) => <li key={i.id}><span>{i.quantidade}x {i.nome}{i.opcoes.length > 0 && <small>{i.opcoes.map((o) => o.nome).join(', ')}</small>}{i.observacao && <small>{i.observacao}</small>}</span><span>{reais(i.preco_centavos * i.quantidade)}</span></li>)}
            {p.taxa_centavos > 0 && <li><span>Taxa de serviço</span><span>{reais(p.taxa_centavos)}</span></li>}</ul>
          <p className="total"><span>Total</span><strong>{reais(p.total_centavos)}</strong></p>
        </section>
        <Aviso>{acao.erro}</Aviso>
        <div className="acoes">
          <Link className="botao claro" to={`/r/${p.slug}${p.mesa_token && `?mesa=${p.mesa_token}`}`}>{esperando ? 'Voltar ao cardápio' : 'Pedir mais'}</Link>
          {esperando && <button className="botao texto" disabled={acao.ocupado} onClick={async () => { if (await confirmar({ titulo: 'Cancelar este pedido?', texto: 'Nada foi cobrado. Para pedir de novo, será preciso escolher os itens outra vez.', sim: 'Cancelar pedido', nao: 'Manter pedido', perigo: true })) post('cancelar', 'Pedido cancelado. Nada foi cobrado.'); }}>Cancelar pedido</button>}
        </div>
      </main>
      <Rodape />
    </div>
  );
}

/** O que mostrar em cada etapa: desenho, manchete e uma frase. */
function etapa(x: Preparo, mesa: string): { cena: NomeCena; titulo: string; texto: string } {
  const bar = x.setor === 'bar';
  if (x.status === 'novo') return { cena: 'novo', titulo: 'Recebido', texto: bar ? 'O bar recebeu e já vai começar.' : 'A cozinha recebeu e já vai começar.' };
  if (x.status === 'preparando') return bar ? { cena: 'copo', titulo: 'Preparando', texto: 'O bar está montando suas bebidas.' } : { cena: 'fogo', titulo: 'No fogo', texto: 'A cozinha está preparando agora.' };
  if (x.status === 'pronto') return { cena: 'pronto', titulo: 'Ficou pronto', texto: `Já está indo para ${mesa.replaceAll(' ', '\u00a0')}.` };
  return { cena: 'entregue', titulo: 'Entregue', texto: bar ? 'Saúde!' : 'Bom apetite!' };
}

function Restante({ s }: { s: number }) {
  return <p className={s < 60 ? 'relogio pouco' : 'relogio'} aria-label={`Restam ${Math.ceil(s / 60)} minutos para pagar`}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</p>;
}

function Previsao({ desde, minutos, agora }: { desde: string; minutos: number; agora: number }) {
  const passou = Math.max(0, (agora - Date.parse(desde)) / 60_000), falta = Math.ceil(minutos - passou);
  return (
    <div className="tempo"><span><span>{falta > 0 ? `Cerca de ${falta} min` : 'Demorando um pouco mais que o previsto'}</span>{falta > 0 && <span className="apoio">por volta das {hora(new Date(Date.parse(desde) + minutos * 60_000).toISOString())}</span>}</span>
      <div className="tempo-barra" aria-hidden="true"><i style={{ width: `${Math.min(96, Math.max(4, (passou / minutos) * 100))}%` }} /></div></div>
  );
}

function devolucao(p: Pedido) {
  const valor = reais(p.total_centavos);
  if (p.pagamento_status === 'estorno_pendente') return <p>Estamos devolvendo {valor} para a conta que pagou o Pix. Esta tela avisa quando concluir.</p>;
  if (p.pagamento_status === 'estornado') return <p>{p.metodo === 'pix' ? `Devolvemos ${valor} para a conta que pagou o Pix.` : `Retire ${valor} no caixa.`}</p>;
  return null;
}

function Avaliar({ p, recarregar }: { p: Pedido; recarregar: () => Promise<void> }) {
  const [nota, setNota] = useState(p.nota ?? 0);
  const [comentario, setComentario] = useState(p.comentario ?? '');
  const acao = useAcao();
  if (p.nota) return <section><h2>Obrigado pela avaliação</h2><p>Você deu nota {p.nota} de 5.</p></section>;
  return (
    <section>
      <h2>Como foi?</h2>
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', `/pedidos/${p.id}/avaliar`, { nota, comentario }); await recarregar(); }, 'Avaliação enviada. Obrigado!'); }}>
        <div className="estrelas" role="radiogroup" aria-label="Nota">{[1, 2, 3, 4, 5].map((n) => <label key={n} className={n <= nota ? 'cheia' : ''}><input type="radio" name="nota" checked={nota === n} onChange={() => setNota(n)} aria-label={`${n} de 5`} /><Star size={34} /></label>)}</div>
        {nota > 0 && <><Campo rotulo="Quer contar mais? (opcional)"><textarea rows={2} maxLength={500} value={comentario} onChange={(e) => setComentario(e.target.value)} /></Campo>
          <Aviso>{acao.erro}</Aviso><button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Enviar avaliação</button></>}
      </form>
    </section>
  );
}
