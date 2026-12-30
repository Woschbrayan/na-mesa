import { useState } from 'react';
import { api, useAcao, useDados } from '../api';
import { esquecerConversas } from '../fila';
import { confirmar } from '../movimento';
import { Aviso, Campo, Carregando, Rodape, Toldo } from '../pecas';

export function MeusDados() {
  const { dados: c, erro, respondeu, recarregar } = useDados<{ nome: string; telefone: string; google: boolean } | null>('/cliente');
  const [d, setD] = useState<{ nome?: string; telefone?: string }>({});
  const acao = useAcao();
  if (!respondeu) return <Carregando erro={erro} tentar={recarregar} />;
  return (
    <>
      <header className="topo-cardapio"><div className="largura topo-linha"><h1>Meus dados</h1></div></header>
      <Toldo />
      <main className="largura estreita pagina-texto">
        {!c ? <p>Este aparelho não tem nenhum cadastro. Seus dados aparecem aqui depois do primeiro pedido.</p> : <>
          <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', '/cliente', { nome: d.nome ?? c.nome, telefone: d.telefone ?? c.telefone }); await recarregar(); }, 'Dados salvos.'); }}>
            <Campo rotulo="Nome"><input required minLength={2} value={d.nome ?? c.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></Campo>
            <Campo rotulo="Celular com DDD"><input required type="tel" value={d.telefone ?? c.telefone} onChange={(e) => setD({ ...d, telefone: e.target.value })} /></Campo>
            <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Salvar dados</button>
          </form>
          <h2>Sair ou apagar</h2>
          <p>Sair tira seus pedidos deste aparelho. Apagar remove seu nome e celular do sistema de vez; as conversas também somem. Os pedidos ficam como registro de venda do restaurante, sem o seu nome.</p>
          <Aviso>{acao.erro}</Aviso>
          <div className="acoes">
            <button className="botao claro" onClick={async () => { if (await confirmar({ titulo: 'Sair deste aparelho?', texto: 'Seus pedidos e conversas deixam de aparecer aqui. Se tiver um pedido em andamento, ele continua valendo, mas você não vai conseguir acompanhar.', sim: 'Sair', nao: 'Ficar' })) acao.fazer(async () => { await api('POST', '/cliente/sair'); esquecerConversas(); location.assign('/'); }); }}>Sair</button>
            <button className="botao texto" onClick={async () => { if (await confirmar({ titulo: 'Apagar seus dados?', texto: 'Seu nome, celular e conversas somem de vez. Não dá para desfazer.', sim: 'Apagar', perigo: true })) acao.fazer(async () => { await api('POST', '/cliente/apagar'); esquecerConversas(); await recarregar(); }, 'Seus dados foram apagados.'); }}>Apagar meus dados</button>
          </div>
        </>}
      </main>
      <Rodape />
    </>
  );
}
