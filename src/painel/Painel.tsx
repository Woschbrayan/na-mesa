import { ChartNoAxesColumn, ClipboardList, LogOut, MessageCircle, QrCode, Settings, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, useAcao, useConfig, useDados } from '../api';
import { Aviso, Campo, Carregando, Marca, Toldo } from '../pecas';
import { esquecerConversas } from '../fila';
import type { Tipo } from '../tipos';
import { EscolherTipo } from './EscolherTipo';
import { Certo, confirmar, MudarMovimento } from '../movimento';
import { Ajustes } from './Ajustes';
import { CardapioPainel } from './CardapioPainel';
import { Conversas, useCaixa } from './Conversas';
import { Mesas } from './Mesas';
import { Pedidos } from './Pedidos';
import { useTurno } from './turno';
import { Vendas } from './Vendas';

export type Eu = { nome: string; email: string; admin: boolean; restaurantes: { id: string; nome: string; slug: string; papel: 'dono' | 'equipe' }[] };

export default function Painel() {
  const { dados: eu, erro, recarregar } = useDados<Eu>('/painel/eu');
  const rota = useLocation().pathname;
  if (rota === '/painel/nova-senha') return <NovaSenha pronto={recarregar} />;
  if (erro?.status === 401) return <Entrar pronto={recarregar} />;
  if (!eu) return <Carregando erro={erro} tentar={recarregar} />;
  return (
    <Routes>
      <Route index element={eu.restaurantes[0] ? <Navigate replace to={eu.restaurantes[0].id} /> : <NovoRestaurante recarregar={recarregar} />} />
      <Route path="novo" element={<NovoRestaurante recarregar={recarregar} voltar={eu.restaurantes[0]?.id} />} />
      <Route path=":rid/*" element={<EscolherCasa eu={eu} recarregar={recarregar} />} />
    </Routes>
  );
}

function Entrar({ pronto }: { pronto: () => void }) {
  const [busca] = useSearchParams();
  const [novo, setNovo] = useState(busca.has('novo'));
  const [esqueci, setEsqueci] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [d, setD] = useState({ nome: '', email: '', senha: '' });
  const config = useConfig();
  const acao = useAcao();
  const campoEmail = <Campo rotulo="E-mail"><input required type="email" autoComplete="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>;
  if (esqueci) return (
    <div className="porta">
      <Toldo />
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', '/painel/esqueci', { email: d.email }); setEnviado(true); }); }}>
        <Marca />
        <h1>Criar senha nova</h1>
        {enviado ? <p role="status" className="linha-icone"><Certo tamanho={44} /><span>Se {d.email} tiver conta, o link chega em instantes. Ele vale por 1 hora. Confira também o spam.</span></p>
          : <><p>Informe o e-mail da conta. Enviamos um link para criar outra senha.</p>{campoEmail}<Aviso>{acao.erro}</Aviso><button className="botao grande" disabled={acao.ocupado} aria-busy={acao.ocupado}>Enviar link</button></>}
        <button type="button" className="botao texto" onClick={() => { setEsqueci(false); setEnviado(false); }}>Voltar para entrar</button>
      </form>
    </div>
  );
  return (
    <div className="porta">
      <Toldo />
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', novo ? '/painel/cadastro' : '/painel/entrar', d); pronto(); }); }}>
        <Marca />
        <h1>{novo ? 'Crie a conta do seu restaurante' : 'Entre no painel'}</h1>
        {busca.has('google') && <Aviso>Não deu para entrar com o Google. Tente de novo ou use e-mail e senha.</Aviso>}
        {config?.google && <a className="botao claro" href="/api/google/entrar?para=painel&volta=/painel">Entrar com Google</a>}
        {novo && <Campo rotulo="Seu nome"><input required autoComplete="name" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></Campo>}
        {campoEmail}
        <Campo rotulo="Senha" ajuda={novo ? 'Pelo menos 8 caracteres' : undefined}><input required type="password" minLength={novo ? 8 : 1} autoComplete={novo ? 'new-password' : 'current-password'} value={d.senha} onChange={(e) => setD({ ...d, senha: e.target.value })} /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao grande" disabled={acao.ocupado} aria-busy={acao.ocupado}>{novo ? 'Criar conta' : 'Entrar'}</button>
        {novo && <p className="apoio">Ao criar a conta você aceita os <Link to="/termos">termos</Link> e a <Link to="/privacidade">política de privacidade</Link>.</p>}
        {!novo && config?.recuperarSenha && <button type="button" className="botao texto" onClick={() => { setEsqueci(true); acao.setErro(''); }}>Esqueci a senha</button>}
        <button type="button" className="botao texto" onClick={() => { setNovo(!novo); acao.setErro(''); }}>{novo ? 'Já tenho conta' : 'Criar conta para meu restaurante'}</button>
      </form>
    </div>
  );
}

function NovaSenha({ pronto }: { pronto: () => Promise<void> }) {
  const [token] = useState(() => location.hash.slice(1));
  const [senha, setSenha] = useState('');
  const acao = useAcao();
  const ir = useNavigate();
  return (
    <div className="porta">
      <Toldo />
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', '/painel/nova-senha', { token, senha }); await pronto(); ir('/painel', { replace: true }); }, 'Senha nova salva.'); }}>
        <Marca />
        <h1>Escolha a senha nova</h1>
        <Campo rotulo="Senha nova" ajuda="Pelo menos 8 caracteres"><input required type="password" minLength={8} autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao grande" disabled={acao.ocupado} aria-busy={acao.ocupado}>Salvar senha e entrar</button>
        <Link className="botao texto" to="/painel">Voltar para entrar</Link>
      </form>
    </div>
  );
}

function NovoRestaurante({ recarregar, voltar }: { recarregar: () => Promise<void>; voltar?: string }) {
  const [d, setD] = useState<{ nome: string; endereco: string; tipo: Tipo }>({ nome: '', endereco: '', tipo: 'restaurante' });
  const acao = useAcao();
  const ir = useNavigate();
  return (
    <div className="porta">
      <Toldo />
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { const { id } = await api('POST', '/painel/restaurantes', d); await recarregar(); ir(`/painel/${id}/cardapio`); }, 'Restaurante cadastrado. Agora monte o cardápio.'); }}>
        <Marca />
        <h1>Cadastre o restaurante</h1>
        <Campo rotulo="Nome"><input required minLength={2} value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></Campo>
        <EscolherTipo tipo={d.tipo} mudar={(tipo) => setD({ ...d, tipo })} />
        <Campo rotulo="Endereço" ajuda="Aparece para o cliente em “Como chegar”"><input value={d.endereco} onChange={(e) => setD({ ...d, endereco: e.target.value })} /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao grande" disabled={acao.ocupado} aria-busy={acao.ocupado}>Cadastrar e montar cardápio</button>
        {/* Sem saída aqui a pessoa ficava presa: quem já tem casa volta, quem não tem pode sair da conta. */}
        {voltar ? <Link className="botao texto" to={`/painel/${voltar}`}>Voltar ao painel</Link>
          : <button type="button" className="botao texto" onClick={() => { api('POST', '/painel/sair').finally(() => location.assign('/painel')); }}>Sair da conta</button>}
      </form>
    </div>
  );
}

function EscolherCasa({ eu, recarregar }: { eu: Eu; recarregar: () => Promise<void> }) {
  const { rid } = useParams();
  const casa = eu.restaurantes.find((r) => r.id === rid);
  // A chave recomeça fila, som e impressão ao trocar de restaurante.
  return casa ? <Casa key={casa.id} eu={eu} casa={casa} recarregar={recarregar} /> : <Navigate replace to="/painel" />;
}

function Casa({ eu, casa, recarregar }: { eu: Eu; casa: Eu['restaurantes'][number]; recarregar: () => Promise<void> }) {
  const rid = casa.id;
  const ir = useNavigate();
  const turno = useTurno(rid, casa.nome, recarregar);
  const esperando = turno.dados?.pedidos.filter((p) => p.status === 'em_andamento' && p.preparos.some((x) => x.status === 'novo')).length ?? 0;
  const caixa = useCaixa(rid, turno.som);
  useEffect(() => { document.title = `${esperando + caixa.novas ? `(${esperando + caixa.novas}) ` : ''}${casa.nome}`; }, [esperando, caixa.novas, casa.nome]);
  const dono = casa.papel === 'dono';
  const abas = [
    { para: '', nome: 'Pedidos', Icone: ClipboardList, conta: esperando }, { para: 'chat', nome: 'Chat', Icone: MessageCircle, conta: caixa.novas }, { para: 'cardapio', nome: 'Cardápio', Icone: UtensilsCrossed, conta: 0 },
    ...(dono ? [{ para: 'mesas', nome: 'Mesas', Icone: QrCode, conta: 0 }, { para: 'vendas', nome: 'Vendas', Icone: ChartNoAxesColumn, conta: 0 }, { para: 'ajustes', nome: 'Ajustes', Icone: Settings, conta: 0 }] : []),
  ];
  return (
    <div className="casa">
      <aside>
        <Marca />
        {eu.restaurantes.length > 1
          ? <select aria-label="Restaurante" value={rid} onChange={(e) => ir(`/painel/${e.target.value}`)}>{eu.restaurantes.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}</select>
          : <p className="casa-nome">{casa.nome}</p>}
        <nav>{abas.map(({ para, nome, Icone, conta }) => <NavLink key={nome} end={!para} to={`/painel/${rid}${para && `/${para}`}`}><Icone size={21} /><span>{nome}</span>{conta > 0 && <b key={conta} className="conta" aria-label={`${conta} ${conta === 1 ? 'nova' : 'novos'}`}>{conta}</b>}</NavLink>)}</nav>
        {eu.admin && <Link className="sair" to="/admin" aria-label="Plataforma"><ShieldCheck size={18} /><span>Plataforma</span></Link>}
        <button className="sair" aria-label="Sair" onClick={async () => { if (await confirmar({ titulo: 'Sair do painel?', texto: 'Este aparelho para de mostrar, tocar e imprimir pedidos novos.', sim: 'Sair', nao: 'Ficar' })) { esquecerConversas(); api('POST', '/painel/sair').finally(() => location.assign('/painel')); }; }}><LogOut size={18} /><span>Sair</span></button>
        <MudarMovimento className="mov-painel" />
      </aside>
      <main>
        <Routes>
          <Route index element={<Pedidos rid={rid} dono={dono} nome={casa.nome} turno={turno} />} />
          <Route path="chat/:cid?" element={<Conversas rid={rid} caixa={caixa} />} />
          <Route path="cardapio" element={<CardapioPainel rid={rid} dono={dono} slug={casa.slug} />} />
          {dono && <><Route path="mesas" element={<Mesas rid={rid} nome={casa.nome} />} />
            <Route path="vendas" element={<Vendas rid={rid} />} />
            <Route path="ajustes" element={<Ajustes rid={rid} atualizarNome={recarregar} />} /></>}
          <Route path="*" element={<Navigate replace to={`/painel/${rid}`} />} />
        </Routes>
      </main>
    </div>
  );
}
