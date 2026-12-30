import { Download } from 'lucide-react';
import { useState } from 'react';
import { hora, reais, useDados, type Pedido } from '../api';
import { rotuloPedido } from '../cliente/MeuPedido';
import { Carregando } from '../pecas';

type Dados = {
  porHora: { hora: number; pedidos: number }[];
  resumo: { pedidos: number; total: number; taxa: number; pix: number; caixa: number; minutos: number | null };
  porDia: { dia: string; pedidos: number; total: number }[]; itens: { nome: string; quantidade: number; total: number }[]; ultimos: Pedido[];
  funil: { abriram: number; pediram: number; pagaram: number }; caixa: { nome: string; pedidos: number; total: number }[];
  notas: { numero: number; nota: number; comentario: string | null; cliente: string }[];
};

function Tabela({ titulo, colunas, linhas, vazio, explica }: { titulo: string; colunas: string[]; linhas: React.ReactNode[][]; vazio: string; explica?: string }) {
  return <section className="bloco"><h2>{titulo}</h2>{explica && <p className="apoio">{explica}</p>}{!linhas.length ? <p className="apoio">{vazio}</p>
    : <div className="rolar" tabIndex={0} role="region" aria-label={titulo}><table><thead><tr>{colunas.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{linhas.map((l, n) => <tr key={n}>{l.map((c, m) => <td key={m}>{c}</td>)}</tr>)}</tbody></table></div>}</section>;
}

export function Vendas({ rid }: { rid: string }) {
  const [dias, setDias] = useState(1);
  const { dados: d, erro, recarregar } = useDados<Dados>(`/painel/r/${rid}/vendas?dias=${dias}`);
  return (
    <>
      <header className="titulo-painel"><h1>Vendas</h1><div className="segmentos" role="group" aria-label="Período">{[[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']].map(([n, t]) => <button key={n} aria-pressed={dias === n} onClick={() => setDias(n as number)}>{t}</button>)}</div>
        <a className="botao claro pequeno" href={`/api/painel/r/${rid}/vendas.csv?dias=${dias}`}><Download size={18} />Baixar planilha</a></header>
      {d ? <Numeros d={d} /> : <Carregando erro={erro} tentar={recarregar} />}
    </>
  );
}

function Numeros({ d }: { d: Dados }) {
  const r = d.resumo;
  const semVenda = 'Nenhuma venda no período.';
  const media = d.notas.length ? d.notas.reduce((t, n) => t + n.nota, 0) / d.notas.length : 0;
  return (
    <>
      <dl className="numeros">
        <div className="principal"><dt>Vendido</dt><dd>{reais(r.total)}</dd></div>
        <div><dt>Pedidos pagos</dt><dd>{r.pedidos}</dd></div>
        <div><dt>Média por pedido</dt><dd>{r.pedidos ? reais(Math.round(r.total / r.pedidos)) : '-'}</dd></div>
        <div><dt>Pago até entregue</dt><dd>{r.minutos === null ? '-' : `${r.minutos} min`}</dd></div>
        <div><dt>Nota dos clientes</dt><dd>{d.notas.length ? `${media.toFixed(1).replace('.', ',')} de 5` : '-'}</dd></div>
      </dl>
      <p className="apoio">Pix: {reais(r.pix)}. Caixa: {reais(r.caixa)}. Taxa de serviço incluída no total: {reais(r.taxa)}. Pedidos devolvidos não entram. O dia vira às 5h da manhã, para o turno da noite não ficar dividido.</p>
      <PorHora lista={d.porHora} />
      <div className="lado-a-lado">
        <Tabela titulo="Mais pedidos" colunas={['Item', 'Qtd.', 'Vendido']} vazio={semVenda} linhas={d.itens.map((i) => [i.nome, i.quantidade, reais(i.total)])} />
        <Tabela titulo="Por dia" colunas={['Dia', 'Pedidos', 'Vendido']} vazio={semVenda} linhas={d.porDia.map((i) => [i.dia, i.pedidos, reais(i.total)])} />
        <Tabela titulo="Do cardápio ao pagamento" explica="Muita gente abrindo e pouca pedindo costuma ser preço, foto ou cardápio confuso. Muita gente pedindo e pouca pagando costuma ser o pagamento." colunas={['Etapa', 'Quantidade']} vazio=""
          linhas={[['Abriram o cardápio na mesa', d.funil.abriram], ['Pedidos feitos pelo celular', d.funil.pediram], ['Pedidos pagos', d.funil.pagaram]]} />
        <Tabela titulo="Recebido no caixa" explica="Compare com o dinheiro e a maquininha no fim do turno." colunas={['Quem recebeu', 'Pedidos', 'Total']} vazio="Ninguém recebeu no caixa no período." linhas={d.caixa.map((c) => [c.nome, c.pedidos, reais(c.total)])} />
      </div>
      {d.notas.some((n) => n.comentario) && <section className="bloco"><h2>O que os clientes disseram</h2><ul className="comentarios">{d.notas.filter((n) => n.comentario).map((n) => <li key={n.numero}><b>{n.nota} de 5</b><p>{n.comentario}</p><small>{n.cliente}, pedido {n.numero}</small></li>)}</ul></section>}
      <Tabela titulo="Últimos pedidos finalizados" colunas={['Pedido', 'Cliente', 'Lugar', 'Situação', 'Total']} vazio="Nenhum pedido finalizado ainda."
        linhas={d.ultimos.map((p) => [`${p.numero}, ${hora(p.criado_em)}`, p.cliente, p.mesa, `${rotuloPedido(p)}${{ estornado: ', devolvido', estorno_pendente: ', devolução em andamento' }[p.pagamento_status as string] ?? ''}`, reais(p.total_centavos)])} />
    </>
  );
}

/** Mostra só da primeira à última hora com venda, com as horas vazias do meio, para o pico aparecer. O dia começa às 5h. */
function PorHora({ lista }: { lista: Dados['porHora'] }) {
  if (!lista.length) return null;
  const posicao = (h: number) => (h + 19) % 24;
  const de = Math.min(...lista.map((x) => posicao(x.hora))), ate = Math.max(...lista.map((x) => posicao(x.hora)));
  const horas = Array.from({ length: ate - de + 1 }, (_, n) => (n + de + 5) % 24).map((h) => ({ h, n: lista.find((x) => x.hora === h)?.pedidos ?? 0 }));
  const maior = Math.max(...horas.map((x) => x.n));
  return (
    <section className="bloco"><h2>Pedidos por hora</h2><p className="apoio">Use para decidir quantas pessoas chamar em cada horário.</p>
      <ul className="por-hora">{horas.map(({ h, n }) => <li key={h}><span>{h}h</span><i style={{ width: `${(n / maior) * 100}%` }} className={n === maior ? 'pico' : ''} /><b>{n}</b></li>)}</ul></section>
  );
}
