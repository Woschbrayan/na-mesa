import { useState } from 'react';
import { api, useAcao } from '../api';
import { Aviso, Campo, Janela } from '../pecas';
import { lerCardapio, type CategoriaLida, type ItemLido } from './lerCardapio';

const EXEMPLO = `Porções
Batata frita 38,00
500 g, com maionese da casa
Isca de peixe 69,00

Bebidas
Chope 500 ml 16,00
Suco de laranja 15,00`;

export function Importar({ base, fechar, salvo }: { base: string; fechar: () => void; salvo: (itens: number) => void }) {
  const [texto, setTexto] = useState('');
  const [lido, setLido] = useState<{ categorias: CategoriaLida[]; ignoradas: string[] } | null>(null);
  const acao = useAcao();
  const total = lido?.categorias.reduce((t, c) => t + c.itens.length, 0) ?? 0;
  const mudar = (nc: number, ni: number, x: Partial<ItemLido> | null) => setLido((l) => l && { ...l, categorias: l.categorias
    .map((c, a) => (a !== nc ? c : { ...c, itens: c.itens.flatMap((i, b) => (b !== ni ? [i] : x ? [{ ...i, ...x }] : [])) })).filter((c) => c.itens.length) });
  if (!lido) return (
    <Janela titulo="Colar cardápio" fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); const l = lerCardapio(texto); if (l.categorias.length) { acao.setErro(''); setLido(l); } else acao.setErro('Não achei nenhum item com preço. Cada linha precisa terminar com o preço, como “Batata frita 38,00”.'); }}>
        <p>Copie do WhatsApp, Word ou Instagram. Escreva a categoria em uma linha e, embaixo, cada item com o preço no fim.</p>
        <Campo rotulo="Seu cardápio"><textarea required rows={12} maxLength={30_000} placeholder={EXEMPLO} value={texto} onChange={(e) => setTexto(e.target.value)} /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <button className="botao">Conferir itens</button>
      </form>
    </Janela>
  );
  return (
    <Janela titulo={`Conferir ${total} ${total === 1 ? 'item' : 'itens'}`} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { salvo((await api('POST', `${base}/cardapio/importar`, { categorias: lido.categorias })).itens); }); }}>
        <p>Veja se os preços estão certos e quem prepara cada um. Dá para corrigir aqui mesmo. Item igual a um que já existe não é repetido. Fotos e adicionais você coloca depois.</p>
        {lido.ignoradas.length > 0 && <p className="faixa">Não entraram: {lido.ignoradas.slice(0, 8).join('; ')}{lido.ignoradas.length > 8 && ` e mais ${lido.ignoradas.length - 8}`}.</p>}
        {lido.categorias.map((c, nc) => <section key={nc} className="conferir"><h3>{c.nome}</h3><ul>{c.itens.map((i, ni) => (
          <li key={ni}><div><input required minLength={2} maxLength={80} aria-label={`Nome do item ${i.nome}`} value={i.nome} onChange={(e) => mudar(nc, ni, { nome: e.target.value })} />{i.descricao && <small>{i.descricao}</small>}</div>
            <Preco key={`${lido.categorias.length}.${c.itens.length}`} nome={i.nome} centavos={i.preco_centavos} mudar={(preco_centavos) => mudar(nc, ni, { preco_centavos })} />
            <select aria-label={`Quem prepara ${i.nome}`} value={i.setor} onChange={(e) => mudar(nc, ni, { setor: e.target.value as ItemLido['setor'] })}><option value="cozinha">Cozinha</option><option value="bar">Bar</option></select>
            <label><input type="checkbox" checked={i.alcoolico} onChange={(e) => mudar(nc, ni, { alcoolico: e.target.checked })} />Álcool</label>
            <button type="button" className="botao texto" onClick={() => mudar(nc, ni, null)} aria-label={`Tirar ${i.nome}`}>Tirar</button></li>))}</ul></section>)}
        <Aviso>{acao.erro}</Aviso>
        <div className="acoes"><button type="button" className="botao claro" onClick={() => setLido(null)}>Voltar ao texto</button><button className="botao" disabled={acao.ocupado || !total} aria-busy={acao.ocupado}>Colocar no cardápio</button></div>
      </form>
    </Janela>
  );
}

function Preco({ nome, centavos, mudar }: { nome: string; centavos: number; mudar: (c: number) => void }) {
  const [t, setT] = useState((centavos / 100).toFixed(2).replace('.', ','));
  return <input className="preco" required inputMode="decimal" pattern="[0-9]{1,5}([,.][0-9]{1,2})?" title="Ex.: 38,00" aria-label={`Preço de ${nome}`} value={t}
    onChange={(e) => { setT(e.target.value); const n = Math.round(Number(e.target.value.replace(',', '.')) * 100); const ok = n > 0 && n <= 1_000_000;
      e.target.setCustomValidity(ok ? '' : 'Informe um preço entre 0,01 e 10.000,00.'); if (ok) mudar(n); }} />;
}
