import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, reais, useAcao, useDados, type Item } from '../api';
import { confirmar, deuCerto } from '../movimento';
import { Aviso, Campo, Carregando, Janela } from '../pecas';
import { FotoRapida } from './Foto';
import { Importar } from './Importar';
import { EditarItem, type Categoria } from './EditarItem';

export function CardapioPainel({ rid, dono, slug }: { rid: string; dono: boolean; slug: string }) {
  const base = `/painel/r/${rid}`;
  const { dados, erro, recarregar } = useDados<{ categorias: Categoria[]; itens: Item[] }>(`${base}/cardapio`, `${base}/eventos`);
  const [editando, setEditando] = useState<Partial<Item> | null>(null);
  const [renomeando, setRenomeando] = useState<Categoria | null>(null);
  const [contando, setContando] = useState<Item | null>(null);
  const [colando, setColando] = useState(false);
  const [nova, setNova] = useState('');
  const [ordenar, setOrdenar] = useState(false);
  const acao = useAcao();
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const fazer = (m: string, rota: string, corpo?: unknown, certo?: string) => acao.fazer(async () => { await api(m, base + rota, corpo); await recarregar(); }, certo);
  const mover = (tipo: 'categorias' | 'itens', ids: string[], n: number, passo: number) => {
    const nova = [...ids];
    [nova[n], nova[n + passo]] = [nova[n + passo], nova[n]];
    fazer('POST', '/ordem', { tipo, ids: nova });
  };
  const setas = (tipo: 'categorias' | 'itens', lista: { id: string; nome: string }[], n: number) => ordenar && <span className="setas">
    <button className="so-icone" aria-label={`Subir ${lista[n].nome}`} disabled={!n || acao.ocupado} onClick={() => mover(tipo, lista.map((x) => x.id), n, -1)}><ArrowUp size={19} /></button>
    <button className="so-icone" aria-label={`Descer ${lista[n].nome}`} disabled={n === lista.length - 1 || acao.ocupado} onClick={() => mover(tipo, lista.map((x) => x.id), n, 1)}><ArrowDown size={19} /></button></span>;
  return (
    <>
      <header className="titulo-painel"><h1>Cardápio</h1><a className="botao claro pequeno" href={`/r/${slug}`} target="_blank" rel="noreferrer">Ver como cliente</a>
        {dono && <button className="botao claro pequeno" onClick={() => setColando(true)}>Colar cardápio</button>}
        {dono && dados.categorias.length > 0 && <><button className="botao claro pequeno" aria-pressed={ordenar} onClick={() => setOrdenar(!ordenar)}>{ordenar ? 'Concluir ordem' : 'Mudar ordem'}</button>
          <button className="botao pequeno" onClick={() => setEditando({ categoria_id: dados.categorias[0].id })}><Plus size={18} />Novo item</button></>}</header>
      <Aviso>{acao.erro}</Aviso>
      {!dados.categorias.length && <p className="faixa">Já tem o cardápio escrito? Use “Colar cardápio” e cadastre tudo de uma vez. Ou comece criando uma categoria, como “Porções”.</p>}
      {dados.categorias.map((c, nc) => {
        const itens = dados.itens.filter((i) => i.categoria_id === c.id);
        return (
          <section key={c.id} className="bloco">
            <h2><span>{c.nome}</span>{dono && <span className="setas">{setas('categorias', dados.categorias, nc)}<button className="so-icone" aria-label={`Editar categoria ${c.nome}`} onClick={() => setRenomeando(c)}><Pencil size={18} /></button></span>}</h2>
            {!itens.length && <p className="apoio">Nenhum item nesta categoria.</p>}
            <ul className="itens-painel">{itens.map((i, n) => (
              <li key={i.id} className={i.disponivel ? '' : 'acabou'}>
                {i.foto_url ? <img src={i.foto_url} alt="" /> : dono ? <FotoRapida rid={rid} id={i.id} nome={i.nome} pronto={recarregar} falhou={acao.setErro} /> : <span className="sem-foto">Sem foto</span>}
                <div><strong>{i.nome}</strong><span>{reais(i.preco_centavos)}, {i.setor === 'bar' ? 'bar' : 'cozinha'}, {i.minutos_preparo} min{i.grupos.length > 0 && `, ${i.grupos.map((g) => g.nome.toLowerCase()).join(' e ')}`}</span></div>
                {ordenar ? setas('itens', itens, n) : <>
                  <label className="chave"><input type="checkbox" role="switch" checked={i.disponivel} disabled={acao.ocupado} onChange={() => fazer('POST', `/itens/${i.id}/disponivel`, { disponivel: !i.disponivel }, i.disponivel ? `${i.nome} saiu do cardápio por enquanto.` : `${i.nome} voltou para o cardápio.`)} /><span>{i.disponivel ? 'Disponível' : 'Acabou'}</span></label>
                  <button className={i.estoque !== null && i.estoque <= 0 ? 'contagem zerado' : 'contagem'} aria-label={`Contar estoque de ${i.nome}`} onClick={() => setContando(i)}>{i.estoque === null ? 'Contar' : i.estoque < 0 ? `Faltam ${-i.estoque}` : i.estoque === 1 ? 'Resta 1' : `Restam ${i.estoque}`}</button>
                  {dono && <button className="so-icone" aria-label={`Editar ${i.nome}`} onClick={() => setEditando(i)}><Pencil size={19} /></button>}</>}
              </li>))}</ul>
            {dono && <button className="botao texto" onClick={() => setEditando({ categoria_id: c.id })}>Adicionar em {c.nome}</button>}
          </section>
        );
      })}
      {dono && <form className="em-linha" onSubmit={(e) => { e.preventDefault(); fazer('POST', '/categorias', { nome: nova }, `Categoria ${nova} criada.`).then((ok) => ok && setNova('')); }}>
        <Campo rotulo="Nova categoria"><input required minLength={2} maxLength={40} value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Ex.: Porções" /></Campo><button className="botao claro">Criar categoria</button></form>}
      {editando && <EditarItem key={editando.id ?? editando.nome ?? 'novo'} duplicar={setEditando} rid={rid} item={editando} categorias={dados.categorias} fechar={() => setEditando(null)} salvo={(certo) => { setEditando(null); deuCerto(certo); recarregar(); }} />}
      {colando && <Importar base={base} fechar={() => setColando(false)} salvo={(n) => { setColando(false); deuCerto(n === 1 ? '1 item entrou no cardápio.' : `${n} itens entraram no cardápio.`); recarregar(); }} />}
      {contando && <Contar item={contando} fechar={() => { setContando(null); acao.setErro(''); }} erro={acao.erro} salvar={(estoque) => fazer('POST', `/itens/${contando.id}/estoque`, { estoque }, estoque === null ? `${contando.nome} sem limite.` : `Contagem de ${contando.nome} salva.`).then((ok) => ok && setContando(null))} />}
      {renomeando && <Janela titulo="Editar categoria" fechar={() => { setRenomeando(null); acao.setErro(''); }}>
        <form onSubmit={(e) => { e.preventDefault(); fazer('PUT', `/categorias/${renomeando.id}`, { nome: renomeando.nome }, 'Nome salvo.').then((ok) => ok && setRenomeando(null)); }}>
          <Campo rotulo="Nome"><input required minLength={2} maxLength={40} value={renomeando.nome} onChange={(e) => setRenomeando({ ...renomeando, nome: e.target.value })} /></Campo>
          <Aviso>{acao.erro}</Aviso>
          <div className="acoes"><button type="button" className="botao texto" onClick={async () => { if (await confirmar({ titulo: `Excluir ${renomeando.nome}?`, texto: 'A categoria some do cardápio. Só dá para excluir se estiver vazia.', sim: 'Excluir', perigo: true })) fazer('DELETE', `/categorias/${renomeando.id}`, undefined, 'Categoria excluída.').then((ok) => ok && setRenomeando(null)); }}><Trash2 size={17} />Excluir categoria</button><button className="botao">Salvar nome</button></div>
        </form></Janela>}
    </>
  );
}

function Contar({ item, erro, fechar, salvar }: { item: Item; erro: string; fechar: () => void; salvar: (n: number | null) => void }) {
  const [n, setN] = useState('');
  return (
    <Janela titulo={`Estoque de ${item.nome}`} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); salvar(Number(n)); }}>
        <p>O sistema desconta a cada pedido e marca como acabado quando chegar a zero. Pedido cancelado antes do preparo volta para a conta. Conte tudo o que está na prateleira: os pedidos que ainda estão em Novos são descontados sozinhos.</p>
        <Campo rotulo="Quantas unidades tem agora" ajuda={item.estoque === null ? undefined : item.estoque < 0 ? `Faltam ${-item.estoque} para os pedidos já feitos` : `Livres para vender hoje, pelo sistema: ${item.estoque}`}><input required autoFocus type="number" inputMode="numeric" min={0} max={9999} value={n} onChange={(e) => setN(e.target.value)} /></Campo>
        <Aviso>{erro}</Aviso>
        <div className="acoes">{item.estoque !== null && <button type="button" className="botao texto" onClick={() => salvar(null)}>Vender sem limite</button>}<button className="botao">Salvar contagem</button></div>
      </form>
    </Janela>
  );
}
