import { useState } from 'react';
import { Link } from 'react-router';
import { api, reais, useAcao, useDados } from '../api';
import { confirmar, deuCerto, Errado } from '../movimento';
import { Aviso, Campo, Carregando, Janela, Marca } from '../pecas';

type R = { id: string; nome: string; slug: string; aberto: boolean; suspenso: boolean; comissao_bp: number; pix: boolean; dono: string; pedidos: number; total: number; comissao: number; ultimo: string | null };
type Dados = { restaurantes: R[]; estornos: { id: string; numero: number; restaurante: string; total_centavos: number; estorno_tentativas: number; estorno_erro: string | null }[] };

export default function Admin() {
  const { dados, erro, recarregar } = useDados<Dados>('/admin');
  const [aberto, setAberto] = useState<R | null>(null);
  if (erro) return <div className="vazio"><Errado tamanho={76} /><p>{erro.status === 401 ? 'Entre na sua conta para continuar.' : 'Página não encontrada.'}</p><Link className="botao" to="/painel">Ir para o painel</Link></div>;
  if (!dados) return <Carregando />;
  const soma = (c: 'pedidos' | 'total' | 'comissao') => dados.restaurantes.reduce((t, r) => t + r[c], 0);
  return (
    <div className="plataforma">
      <header><Marca /><Link to="/painel">Voltar ao painel</Link></header>
      <main>
        <h1>Plataforma</h1>
        <dl className="numeros">
          <div className="principal"><dt>Sua comissão em 30 dias</dt><dd>{reais(soma('comissao'))}</dd></div>
          <div><dt>Vendido pelos restaurantes</dt><dd>{reais(soma('total'))}</dd></div>
          <div><dt>Pedidos pagos</dt><dd>{soma('pedidos')}</dd></div>
          <div><dt>Restaurantes</dt><dd>{dados.restaurantes.length}</dd></div>
        </dl>
        {dados.estornos.length > 0 && <section className="bloco"><h2>Devoluções na fila</h2><p className="apoio">O sistema tenta de novo sozinho. Se passar de 5 tentativas, confira a conta do restaurante no provedor.</p>
          <div className="rolar"><table><thead><tr><th>Restaurante</th><th>Pedido</th><th>Último erro</th><th>Tentativas</th><th>Valor</th></tr></thead><tbody>{dados.estornos.map((e) => <tr key={e.id}><td>{e.restaurante}</td><td>{e.numero}</td><td>{e.estorno_erro ?? 'Nenhum'}</td><td>{e.estorno_tentativas}</td><td>{reais(e.total_centavos)}</td></tr>)}</tbody></table></div></section>}
        <section className="bloco"><h2>Restaurantes</h2>
          <div className="rolar"><table><thead><tr><th>Nome</th><th>Dono</th><th>Situação</th><th>Pedidos</th><th>Vendido</th><th>Comissão</th><th /></tr></thead>
            <tbody>{dados.restaurantes.map((r) => <tr key={r.id}><td><a href={`/r/${r.slug}`}>{r.nome}</a></td><td>{r.dono}</td><td>{r.suspenso ? 'Suspenso' : r.aberto ? 'Aberto' : 'Fechado'}{r.pix && ', Pix ligado'}</td><td>{r.pedidos}</td><td>{reais(r.total)}</td><td>{reais(r.comissao)} ({(r.comissao_bp / 100).toLocaleString('pt-BR')}%)</td>
              <td><button className="botao texto" onClick={() => setAberto(r)}>Editar</button></td></tr>)}</tbody></table></div></section>
      </main>
      {aberto && <Editar r={aberto} fechar={() => setAberto(null)} salvo={() => { setAberto(null); deuCerto('Alterações salvas.'); recarregar(); }} />}
    </div>
  );
}

function Editar({ r, fechar, salvo }: { r: R; fechar: () => void; salvo: () => void }) {
  const [pct, setPct] = useState(r.comissao_bp / 100);
  const [suspenso, setSuspenso] = useState(r.suspenso);
  const [email, setEmail] = useState('');
  const acao = useAcao();
  return (
    <Janela titulo={r.nome} fechar={fechar}>
      <form onSubmit={async (e) => { e.preventDefault(); if (suspenso && !r.suspenso && !await confirmar({ titulo: `Suspender ${r.nome}?`, texto: 'Os clientes deixam de ver o cardápio na hora e nenhum pedido novo entra.', sim: 'Suspender', perigo: true })) return; acao.fazer(async () => { if (email) await api('POST', `/admin/restaurantes/${r.id}/dono`, { email }); await api('POST', `/admin/restaurantes/${r.id}`, { suspenso, comissao_bp: Math.round(pct * 100) }); salvo(); }); }}>
        <Campo rotulo="Comissão no Pix (%)" ajuda="Vale para os próximos pedidos. Não incide sobre a taxa de serviço"><input required type="number" min={0} max={30} step={0.01} value={pct} onChange={(e) => setPct(Number(e.target.value))} /></Campo>
        <Campo rotulo="Dar acesso de dono a (e-mail, opcional)" ajuda="A pessoa precisa criar a conta em /painel antes"><input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></Campo>
        <label className="marcar"><input type="checkbox" checked={suspenso} onChange={(e) => setSuspenso(e.target.checked)} /><span>Suspender: some da lista e para de receber pedidos</span></label>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Salvar</button>
      </form>
    </Janela>
  );
}
