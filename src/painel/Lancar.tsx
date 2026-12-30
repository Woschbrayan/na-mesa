import { useState } from 'react';
import { api, chaveDoEnvio, chaveLinha, envioConcluido, ErroApi, escolhidas, juntarLinha, linhaValida, precoLinha, reais, useAcao, useDados, type Item, type Linha, type Pedido } from '../api';
import { Certo } from '../movimento';
import { Aviso, Campo, Carregando, EscolherItem, Janela, Quantidade } from '../pecas';

type Dados = { taxa_servico_pct: number; pix: boolean; mesas: { id: string; nome: string }[]; categorias: { id: string; nome: string }[]; itens: Item[] };

/** O garçom anota para quem não quer usar o celular. Entra na mesma fila dos pedidos por QR Code. */
export function Lancar({ rid, fechar, criado }: { rid: string; fechar: () => void; criado: (id: string, pix: boolean) => void }) {
  const base = `/painel/r/${rid}`;
  const { dados: d, erro, recarregar } = useDados<Dados>(`${base}/lancar`);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [item, setItem] = useState<Item | null>(null);
  const [mesa, setMesa] = useState('');
  const [cliente, setCliente] = useState('');
  const [comTaxa, setComTaxa] = useState(true);
  const [maior, setMaior] = useState(false);
  const [metodo, setMetodo] = useState<'pix' | 'caixa'>('caixa');
  const acao = useAcao();
  if (!d) return <Janela titulo="Lançar pedido" fechar={fechar}><Carregando erro={erro} tentar={recarregar} /></Janela>;
  const porId = new Map(d.itens.map((i) => [i.id, i]));
  const validas = linhas.filter((l) => linhaValida(porId.get(l.id), l));
  const subtotal = validas.reduce((t, l) => t + precoLinha(porId.get(l.id)!, l), 0);
  const total = subtotal + (comTaxa ? Math.round((subtotal * d.taxa_servico_pct) / 100) : 0);
  const adicionar = (l: Linha) => { setLinhas((s) => juntarLinha(s, l)); setItem(null); };
  return (
    <Janela titulo="Lançar pedido" fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => {
        const chave = chaveDoEnvio(rid, JSON.stringify([mesa, cliente, metodo, comTaxa, validas, total]));
        try {
          const { id } = await api('POST', `${base}/pedidos`, { mesa, cliente, metodo, chave, comTaxa, maiorDeIdade: maior, totalEsperado: total, itens: validas });
          envioConcluido(rid);
          criado(id, metodo === 'pix');
        } catch (e) { if (e instanceof ErroApi && e.status === 409) { envioConcluido(rid); await recarregar(); } throw e; }
      }); }}>
        <div className="dois">
          <Campo rotulo="Lugar"><select required value={mesa} onChange={(e) => setMesa(e.target.value)}><option value="">Escolha</option>{d.mesas.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></Campo>
          <Campo rotulo="Nome do cliente"><input maxLength={60} value={cliente} onChange={(e) => setCliente(e.target.value)} /></Campo>
        </div>
        {d.categorias.map((c) => {
          const itens = d.itens.filter((i) => i.categoria_id === c.id && i.disponivel);
          return itens.length > 0 && <fieldset key={c.id} className="grupo"><legend>{c.nome}</legend><div className="atalhos">{itens.map((i) => (
            <button type="button" key={i.id} onClick={() => (i.grupos.length ? setItem(i) : adicionar({ id: i.id, quantidade: 1, observacao: '', opcoes: [] }))}><span>{i.nome}</span><b>{reais(i.preco_centavos)}</b></button>))}</div></fieldset>;
        })}
        {validas.length > 0 && <ul className="linhas-pedido">{validas.map((l) => {
          const i = porId.get(l.id)!;
          return <li key={chaveLinha(l)}><div><strong>{i.nome}</strong>{l.opcoes.length > 0 && <small>{escolhidas(i, l.opcoes).map((o) => o.nome).join(', ')}</small>}{l.observacao && <small>{l.observacao}</small>}<span>{reais(precoLinha(i, l))}</span></div>
            <Quantidade valor={l.quantidade} minimo={0} mudar={(n) => setLinhas((s) => s.flatMap((x) => (chaveLinha(x) === chaveLinha(l) ? (n ? [{ ...x, quantidade: n }] : []) : [x])))} /></li>;
        })}</ul>}
        {d.taxa_servico_pct > 0 && <label className="marcar"><input type="checkbox" checked={comTaxa} onChange={(e) => setComTaxa(e.target.checked)} /><span>Taxa de serviço de {d.taxa_servico_pct}%</span></label>}
        {validas.some((l) => porId.get(l.id)!.alcoolico) && <label className="marcar"><input type="checkbox" required checked={maior} onChange={(e) => setMaior(e.target.checked)} /><span>Conferi que o cliente tem 18 anos ou mais</span></label>}
        <div className="opcoes">
          <label><input type="radio" name="m" checked={metodo === 'caixa'} onChange={() => setMetodo('caixa')} /><span><strong>Cartão ou dinheiro</strong>Confirme o recebimento na lista de pedidos</span></label>
          {d.pix && <label><input type="radio" name="m" checked={metodo === 'pix'} onChange={() => setMetodo('pix')} /><span><strong>Pix</strong>Mostre o QR Code nesta tela para o cliente</span></label>}
        </div>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao grande" disabled={acao.ocupado || !validas.length} aria-busy={acao.ocupado}>Lançar pedido<b>{reais(total)}</b></button>
      </form>
      {item && <EscolherItem item={item} podePedir fechar={() => setItem(null)} adicionar={adicionar} />}
    </Janela>
  );
}

export function Receber({ rid, id, fechar }: { rid: string; id: string; fechar: () => void }) {
  const base = `/painel/r/${rid}`;
  const { dados: p, erro, recarregar } = useDados<Pedido>(`${base}/pedidos/${id}`, `${base}/eventos`);
  const acao = useAcao();
  if (!p) return <Janela titulo="Pix" fechar={fechar}><Carregando erro={erro} tentar={recarregar} /></Janela>;
  if (p.pagamento_status === 'pago') return <Janela titulo="Pagamento confirmado" fechar={fechar}><div className="vazio"><Certo tamanho={96} /><p>O pedido {p.numero} já está na fila de preparo.</p></div><button className="botao" onClick={fechar}>Voltar aos pedidos</button></Janela>;
  return (
    <Janela titulo={`Pix de ${reais(p.total_centavos)}`} fechar={fechar}>
      {p.pix_qr ? <div className="pix"><p>Peça para o cliente ler o código no aplicativo do banco. Esta tela avisa quando o pagamento cair.</p><div className="qr" dangerouslySetInnerHTML={{ __html: p.pix_qr }} /></div> : <p>Este pedido não está mais esperando pagamento.</p>}
      {p.simulado && p.pix_qr && <><p className="faixa">Ambiente de teste: nada é cobrado.</p><button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado} onClick={() => acao.fazer(async () => { await api('POST', `${base}/pedidos/${id}/simular-pagamento`); await recarregar(); })}>Simular pagamento</button></>}
      <Aviso>{acao.erro}</Aviso>
    </Janela>
  );
}
