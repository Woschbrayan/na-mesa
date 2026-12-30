import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, novaChave, useAcao, type Grupo, type Item } from '../api';
import { confirmar, deuCerto } from '../movimento';
import { Aviso, Campo, Janela } from '../pecas';
import { Foto } from './Foto';

export type Categoria = { id: string; nome: string };
const paraTexto = (c: number | undefined) => (c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));
export function paraCentavos(t: string, onde: string) {
  // Aceita como as pessoas escrevem: "R$ 38", "38,5", "1.200,00".
  let v = t.replace(/R\$|\s/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(v)) v = v.replace(/\./g, '');
  if (!/^\d+([.,]\d{1,2})?$/.test(v)) throw new Error(`Informe ${onde} assim: 38,00`);
  const c = Math.round(Number(v.replace(',', '.')) * 100);
  if (c > 1_000_000) throw new Error(`O máximo para ${onde} é R$ 10.000,00.`);
  return c;
}
type Rascunho = { id: string; nome: string; minimo: number; maximo: number; opcoes: { id: string; nome: string; preco: string; disponivel: boolean }[] };
const novoId = () => novaChave().slice(0, 12);
const opcaoVazia = () => ({ id: novoId(), nome: '', preco: '0,00', disponivel: true });

export function EditarItem({ rid, item, categorias, fechar, salvo, duplicar }: { rid: string; item: Partial<Item>; categorias: Categoria[]; fechar: () => void; salvo: (certo: string) => void; duplicar: (copia: Partial<Item>) => void }) {
  const [d, setD] = useState({
    categoria_id: item.categoria_id!, nome: item.nome ?? '', descricao: item.descricao ?? '', foto_url: item.foto_url ?? null,
    setor: item.setor ?? 'cozinha', alcoolico: item.alcoolico ?? false, minutos_preparo: item.minutos_preparo ?? 15,
  });
  const [preco, setPreco] = useState(paraTexto(item.preco_centavos));
  const [grupos, setGrupos] = useState<Rascunho[]>(() => (item.grupos ?? []).map((g) => ({ ...g, opcoes: g.opcoes.map(({ preco_centavos, ...o }) => ({ ...o, preco: paraTexto(preco_centavos) })) })));
  const acao = useAcao();
  const base = `/painel/r/${rid}/itens`;
  const mudarGrupo = (id: string, x: Partial<Rascunho>) => setGrupos((gs) => gs.map((g) => (g.id === id ? { ...g, ...x } : g)));
  const montar = () => {
    const prontos: Grupo[] = grupos.map((g) => ({ ...g, opcoes: g.opcoes.map(({ preco, ...o }) => ({ ...o, preco_centavos: paraCentavos(preco || '0', `o preço de ${o.nome || 'cada opção'}`) })) }));
    return { ...d, preco_centavos: paraCentavos(preco, 'o preço'), grupos: prontos };
  };
  const salvar = () => acao.fazer(async () => {
    await api(item.id ? 'PUT' : 'POST', item.id ? `${base}/${item.id}` : base, montar());
    salvo(item.id ? `${d.nome} salvo.` : `${d.nome} entrou no cardápio.`);
  });
  const salvarSemFechar = () => api('PUT', `${base}/${item.id}`, montar());
  return (
    <Janela titulo={item.id ? 'Editar item' : 'Novo item'} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); salvar(); }}>
        <Foto rid={rid} url={d.foto_url} mudar={(foto_url) => setD((x) => ({ ...x, foto_url }))} />
        <Campo rotulo="Nome"><input required minLength={2} maxLength={80} value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} /></Campo>
        <Campo rotulo="Descrição"><textarea maxLength={300} rows={2} value={d.descricao} onChange={(e) => setD({ ...d, descricao: e.target.value })} /></Campo>
        <div className="dois">
          <Campo rotulo="Preço (R$)"><input required inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="38,00" /></Campo>
          <Campo rotulo="Preparo (minutos)"><input required type="number" min={1} max={180} value={d.minutos_preparo} onChange={(e) => setD({ ...d, minutos_preparo: Number(e.target.value) })} /></Campo>
          <Campo rotulo="Categoria"><select value={d.categoria_id} onChange={(e) => setD({ ...d, categoria_id: e.target.value })}>{categorias.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          <Campo rotulo="Quem prepara"><select value={d.setor} onChange={(e) => setD({ ...d, setor: e.target.value as Item['setor'] })}><option value="cozinha">Cozinha</option><option value="bar">Bar</option></select></Campo>
        </div>
        <label className="marcar"><input type="checkbox" checked={d.alcoolico} onChange={(e) => setD({ ...d, alcoolico: e.target.checked })} /><span>Contém álcool (só para maiores de 18)</span></label>

        <h3>Opções e adicionais</h3>
        {!grupos.length && <p className="apoio">Use para sabor, tamanho, ponto da carne ou extras. Uma opção com preço soma no valor do item.</p>}
        {grupos.map((g) => (
          <fieldset key={g.id} className="grupo editar-grupo">
            <legend>{g.nome || 'Novo grupo'}</legend>
            <Campo rotulo="Nome do grupo"><input required minLength={2} maxLength={40} placeholder="Ex.: Sabor" value={g.nome} onChange={(e) => mudarGrupo(g.id, { nome: e.target.value })} /></Campo>
            <div className="dois">
              <Campo rotulo="Mínimo de escolhas" ajuda="0 deixa opcional"><input required type="number" min={0} max={20} value={g.minimo} onChange={(e) => mudarGrupo(g.id, { minimo: Number(e.target.value) })} /></Campo>
              <Campo rotulo="Máximo de escolhas"><input required type="number" min={1} max={20} value={g.maximo} onChange={(e) => mudarGrupo(g.id, { maximo: Number(e.target.value) })} /></Campo>
            </div>
            {g.opcoes.map((o, n) => {
              const mudar = (x: Partial<typeof o>) => mudarGrupo(g.id, { opcoes: g.opcoes.map((y) => (y.id === o.id ? { ...y, ...x } : y)) });
              return <div key={o.id} className="linha-opcao">
                <input required aria-label={`Nome da opção ${n + 1}`} placeholder="Opção" maxLength={40} value={o.nome} onChange={(e) => mudar({ nome: e.target.value })} />
                <input aria-label={`Preço a mais da opção ${n + 1}`} inputMode="decimal" value={o.preco} onChange={(e) => mudar({ preco: e.target.value })} />
                <label title="Disponível"><input type="checkbox" checked={o.disponivel} aria-label={`${o.nome || 'Opção'} disponível`} onChange={(e) => mudar({ disponivel: e.target.checked })} /></label>
                <button type="button" className="so-icone" aria-label={`Remover opção ${n + 1}`} disabled={g.opcoes.length === 1} onClick={() => mudarGrupo(g.id, { opcoes: g.opcoes.filter((y) => y.id !== o.id) })}><Trash2 size={18} /></button>
              </div>;
            })}
            <div className="acoes"><button type="button" className="botao texto" onClick={() => setGrupos((gs) => gs.filter((x) => x.id !== g.id))}>Remover grupo</button>
              <button type="button" className="botao claro pequeno" onClick={() => mudarGrupo(g.id, { opcoes: [...g.opcoes, opcaoVazia()] })}><Plus size={17} />Opção</button></div>
          </fieldset>
        ))}
        {grupos.length < 10 && <button type="button" className="botao claro" onClick={() => setGrupos((gs) => [...gs, { id: novoId(), nome: '', minimo: 0, maximo: 1, opcoes: [opcaoVazia()] }])}><Plus size={18} />Grupo de opções</button>}

        <Aviso>{acao.erro}</Aviso>
        <div className="acoes">
          {item.id && <button type="button" className="botao texto" onClick={async () => { if (await confirmar({ titulo: `Tirar ${item.nome}?`, texto: 'O item some do cardápio de vez. As vendas já feitas continuam registradas. Se só acabou hoje, desmarque “Disponível” na lista.', sim: 'Tirar do cardápio', perigo: true })) acao.fazer(async () => { await api('DELETE', `${base}/${item.id}`); salvo(`${item.nome} saiu do cardápio.`); }); }}>Tirar do cardápio</button>}
          {item.id && <button type="button" className="botao texto" onClick={() => acao.fazer(async () => { await salvarSemFechar(); deuCerto('Salvo. Agora edite a cópia.'); duplicar({ ...montar(), nome: `${d.nome} (cópia)`.slice(0, 80) }); })}>Salvar e duplicar</button>}
          <button className="botao" disabled={acao.ocupado} aria-busy={acao.ocupado}>Salvar item</button>
        </div>
      </form>
    </Janela>
  );
}
