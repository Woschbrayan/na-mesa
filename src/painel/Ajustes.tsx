import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, DIAS, useAcao, useDados, type Config, type Horarios } from '../api';
import { confirmar, Certo } from '../movimento';
import { Aviso, Campo, Carregando } from '../pecas';
import type { Tipo } from '../tipos';
import { EscolherTipo } from './EscolherTipo';
import { Foto } from './Foto';

type R = { nome: string; tipo: Tipo; escolher_lugar: boolean; descricao: string; endereco: string; telefone: string; capa_url: string | null; fotos: string[]; aceita_caixa: boolean; taxa_servico_pct: number; horarios: Horarios | null; comissao_bp: number; mp_conectado: boolean };
type Dados = { restaurante: R; pagamento: Config['pagamento']; equipe: { id: string; nome: string; email: string; papel: string }[]; historico: { id: number; acao: string; criado_em: string; quem: string }[] };

export function Ajustes({ rid, atualizarNome }: { rid: string; atualizarNome: () => Promise<void> }) {
  const base = `/painel/r/${rid}`;
  const { dados, erro, recarregar } = useDados<Dados>(`${base}/ajustes`);
  const [busca] = useSearchParams();
  const [r, setR] = useState<R | null>(null);
  const acao = useAcao();
  const mp = useAcao();
  useEffect(() => { if (dados) setR((x) => x ?? dados.restaurante); }, [dados]);
  if (!dados || !r) return <Carregando erro={erro} tentar={recarregar} />;
  const muda = (x: Partial<R>) => { setR((atual) => ({ ...atual!, ...x })); };
  const salvar = () => acao.fazer(async () => { await api('PUT', `${base}/ajustes`, r); await Promise.all([atualizarNome(), recarregar()]); }, 'Ajustes salvos.');
  const conectado = dados.restaurante.mp_conectado;
  return (
    <>
      <header className="titulo-painel"><h1>Ajustes</h1><Link className="botao claro pequeno" to="/painel/novo">Cadastrar outro restaurante</Link></header>
      {busca.get('mp') === 'ok' && <p className="faixa" role="status"><Certo />Conta do Mercado Pago conectada. Os clientes já podem pagar no Pix.</p>}
      {busca.get('mp') === 'erro' && <Aviso>A conexão com o Mercado Pago não foi concluída. Tente de novo.</Aviso>}
      <div className="lado-a-lado">
        <form className="bloco" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
          <h2>Página do restaurante</h2>
          <Foto rid={rid} url={r.capa_url} mudar={(capa_url) => muda({ capa_url })} />
          <Campo rotulo="Nome"><input required value={r.nome} onChange={(e) => muda({ nome: e.target.value })} /></Campo>
          <EscolherTipo tipo={r.tipo} mudar={(tipo) => muda({ tipo })} />
          <p className="apoio">Sem foto de capa, o cliente vê uma foto de exemplo desse tipo de casa.</p>
          <Campo rotulo="Descrição"><textarea rows={2} maxLength={300} value={r.descricao} onChange={(e) => muda({ descricao: e.target.value })} /></Campo>
          <Campo rotulo="Endereço"><input value={r.endereco} onChange={(e) => muda({ endereco: e.target.value })} /></Campo>
          <Campo rotulo="Telefone"><input value={r.telefone} onChange={(e) => muda({ telefone: e.target.value })} /></Campo>

          <h2>Fotos do lugar</h2>
          <p className="apoio">Aparecem no fim do cardápio. Até 8.</p>
          <div className="galeria">{r.fotos.map((f) => <div key={f}><img src={f} alt="" /><button type="button" className="botao texto" onClick={() => muda({ fotos: r.fotos.filter((x) => x !== f) })}>Remover</button></div>)}
            {r.fotos.length < 8 && <Foto rid={rid} url={null} mudar={(f) => { if (f) muda({ fotos: [...r.fotos, f] }); }} />}</div>

          <h2>Horário de funcionamento</h2>
          <label className="marcar"><input type="checkbox" checked={Boolean(r.horarios)} onChange={(e) => muda({ horarios: e.target.checked ? DIAS.map(() => ({ de: '10:00', ate: '22:00' })) : null })} /><span>Só aceitar pedidos nestes horários</span></label>
          {r.horarios ? <ul className="horarios">{[1, 2, 3, 4, 5, 6, 0].map((n) => {
            const h = r.horarios![n];
            const por = (x: Horarios[number]) => muda({ horarios: r.horarios!.map((y, m) => (m === n ? x : y)) });
            return <li key={n}><label><input type="checkbox" checked={Boolean(h)} onChange={(e) => por(e.target.checked ? { de: '10:00', ate: '22:00' } : null)} />{DIAS[n]}</label>
              {h ? <><input type="time" required aria-label={`${DIAS[n]}, abre`} value={h.de} onChange={(e) => por({ ...h, de: e.target.value })} /><input type="time" required aria-label={`${DIAS[n]}, fecha`} value={h.ate} onChange={(e) => por({ ...h, ate: e.target.value })} /></> : <span className="apoio">Fechado</span>}</li>;
          })}</ul> : <p className="apoio">Sem horário fixo: você abre e fecha pelo botão na tela de pedidos.</p>}

          <h2>Cobrança</h2>
          <Campo rotulo="Taxa de serviço (%)" ajuda="O cliente pode retirar. Use 0 para não cobrar"><input type="number" min={0} max={20} value={r.taxa_servico_pct} onChange={(e) => muda({ taxa_servico_pct: Number(e.target.value) })} /></Campo>
          <label className="marcar"><input type="checkbox" checked={r.aceita_caixa} onChange={(e) => muda({ aceita_caixa: e.target.checked })} /><span>Aceitar cartão ou dinheiro no caixa</span></label>
          <label className="marcar"><input type="checkbox" checked={r.escolher_lugar} onChange={(e) => muda({ escolher_lugar: e.target.checked })} /><span>Deixar pedir sem ler o QR Code<small className="apoio"> O cliente escolhe a mesa em uma lista e só paga no Pix. Desligue se aparecer pedido de quem não está na casa.</small></span></label>
          <Aviso>{acao.erro}</Aviso>
          <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Salvar ajustes</button>
        </form>
        <div className="empilhado">
          <section className="bloco">
            <h2>Receber no Pix</h2>
            {dados.pagamento === 'simulado' && <p>Ambiente de teste: o Pix é simulado e nada é cobrado.</p>}
            {dados.pagamento === 'caixa' && <p>O Pix pelo sistema ainda não está ligado nesta instalação. Por enquanto, os clientes pagam no caixa.</p>}
            {dados.pagamento === 'mercadopago' && (conectado
              ? <><p>Conectado ao Mercado Pago. O dinheiro das vendas cai direto na sua conta.</p><button className="botao texto" disabled={mp.ocupado} onClick={async () => { if (await confirmar({ titulo: 'Desconectar o Mercado Pago?', texto: 'Os clientes deixam de conseguir pagar no Pix pelo celular até você conectar de novo.', sim: 'Desconectar', perigo: true })) mp.fazer(async () => { await api('POST', `${base}/mercadopago/desconectar`); await recarregar(); }, 'Conta desconectada.'); }}>Desconectar</button></>
              : <><p>Conecte a conta do Mercado Pago do restaurante. O dinheiro das vendas cai direto nela.</p><a className="botao" href={`/api/mercadopago/conectar/${rid}`}>Conectar Mercado Pago</a></>)}
            {dados.restaurante.comissao_bp > 0 && <p className="apoio">Comissão da plataforma: {(dados.restaurante.comissao_bp / 100).toLocaleString('pt-BR')}% dos itens vendidos no Pix, sem contar a taxa de serviço.</p>}
            <Aviso>{mp.erro}</Aviso>
          </section>
          <Equipe base={base} equipe={dados.equipe} recarregar={recarregar} />
          <TrocarSenha />
          <section className="bloco"><h2>Histórico</h2><p className="apoio">Quem cancelou, mudou preço, abriu ou fechou.</p>
            {!dados.historico.length ? <p className="apoio">Nada registrado ainda.</p> : <ul className="historico" tabIndex={0} aria-label="Histórico">{dados.historico.map((h) => <li key={h.id}><span>{h.acao}</span><small>{h.quem}, {new Date(h.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></li>)}</ul>}</section>
        </div>
      </div>
    </>
  );
}

function Equipe({ base, equipe, recarregar }: { base: string; equipe: Dados['equipe']; recarregar: () => Promise<void> }) {
  const [novo, setNovo] = useState({ nome: '', email: '', senha: '' });
  const acao = useAcao();
  return (
    <section className="bloco">
      <h2>Equipe</h2>
      <p className="apoio">Quem é da equipe cuida dos pedidos, lança pedidos e marca o que acabou. Não vê vendas nem muda preços.</p>
      <ul className="equipe">{equipe.map((m) => <li key={m.id}><div><strong>{m.nome}</strong><span>{m.email}</span></div>{m.papel === 'dono' ? <span className="selo">Dono</span> : <button className="botao texto" onClick={async () => { if (await confirmar({ titulo: `Remover o acesso de ${m.nome}?`, texto: 'A pessoa sai do painel na hora, em todos os aparelhos.', sim: 'Remover acesso', perigo: true })) acao.fazer(async () => { await api('DELETE', `${base}/equipe/${m.id}`); await recarregar(); }, `${m.nome} não tem mais acesso.`); }}>Remover acesso</button>}</li>)}</ul>
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', `${base}/equipe`, novo); setNovo({ nome: '', email: '', senha: '' }); await recarregar(); }, `Acesso criado para ${novo.nome}.`); }}>
        <h3>Dar acesso a alguém</h3>
        <Campo rotulo="Nome"><input required value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} /></Campo>
        <Campo rotulo="E-mail"><input required type="email" autoComplete="off" value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value })} /></Campo>
        <Campo rotulo="Senha inicial" ajuda="Pelo menos 8 caracteres"><input required type="password" minLength={8} autoComplete="new-password" value={novo.senha} onChange={(e) => setNovo({ ...novo, senha: e.target.value })} /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao claro" disabled={acao.ocupado} aria-busy={acao.ocupado}>Criar acesso</button>
      </form>
    </section>
  );
}

function TrocarSenha() {
  const [d, setD] = useState({ atual: '', nova: '' });
  const acao = useAcao();
  return (
    <form className="bloco" onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', '/painel/trocar-senha', d); setD({ atual: '', nova: '' }); }, 'Senha trocada. Os outros aparelhos foram desconectados.'); }}>
      <h2>Minha senha</h2>
      <Campo rotulo="Senha atual"><input required type="password" autoComplete="current-password" value={d.atual} onChange={(e) => setD({ ...d, atual: e.target.value })} /></Campo>
      <Campo rotulo="Senha nova" ajuda="Pelo menos 8 caracteres. Os outros aparelhos serão desconectados"><input required type="password" minLength={8} autoComplete="new-password" value={d.nova} onChange={(e) => setD({ ...d, nova: e.target.value })} /></Campo>
      <Aviso>{acao.erro}</Aviso>
      <button className="botao claro" disabled={acao.ocupado} aria-busy={acao.ocupado}>Trocar senha</button>
    </form>
  );
}
