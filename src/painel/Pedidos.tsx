import { Bell, MessageCircle, Phone, Plus, Printer, Undo2, Volume2, VolumeX } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useState } from 'react';
import { api, minutosDesde, reais, hora, useAcao, useAgora, type Pedido, type Preparo } from '../api';
import { deuCerto, deuErrado } from '../movimento';
import { Aviso, Campo, Carregando, Fazer, Janela } from '../pecas';
import { imprimirComanda } from './comanda';
import { Lancar, Receber } from './Lancar';
import type { Turno } from './turno';

const COLUNAS = [
  { status: 'novo', titulo: 'Novos', proximo: 'preparando', botao: 'Começar', vazio: 'Nenhum pedido esperando.' },
  { status: 'preparando', titulo: 'Preparando', proximo: 'pronto', botao: 'Marcar pronto', vazio: 'Nada em preparo.' },
  { status: 'pronto', titulo: 'Levar agora', proximo: 'entregue', botao: 'Entreguei', vazio: 'Nada para levar.' },
] as const;

export function Pedidos({ rid, dono, nome, turno }: { rid: string; dono: boolean; nome: string; turno: Turno }) {
  const base = `/painel/r/${rid}`;
  const { dados, erro, conectado, recarregar, setor, som, imprimindo } = turno;
  const [cancelando, setCancelando] = useState<Pedido | null>(null);
  const [fechando, setFechando] = useState(false);
  const [lancando, setLancando] = useState(false);
  const [recebendo, setRecebendo] = useState<string | null>(null);
  const acao = useAcao();
  const agora = useAgora();
  const ir = useNavigate();
  if (!dados) return <Carregando erro={erro} tentar={recarregar} />;
  const post = (rota: string, corpo?: unknown, certo?: string) => acao.fazer(async () => { try { await api('POST', `${base}${rota}`, corpo); } catch (e) { deuErrado((e as Error).message); throw e; } finally { await recarregar(); } }, certo);
  const conversar = (p: Pedido) => acao.fazer(async () => ir(`/painel/${rid}/chat/${(await api('POST', `${base}/pedidos/${p.id}/conversa`, {})).id}`));
  const cartoes = dados.pedidos.filter((p) => p.status === 'em_andamento')
    .flatMap((p) => p.preparos.filter((x) => setor === 'tudo' || x.setor === setor).map((x) => ({ p, x })));
  const caixa = dados.pedidos.filter((p) => p.status === 'aguardando_pagamento');
  const { falta } = dados;

  return (
    <>
      <header className="titulo-painel">
        <h1>Pedidos</h1>
        <div className="segmentos" role="group" aria-label="Setor">{(['tudo', 'cozinha', 'bar'] as const).map((s) => <button key={s} aria-pressed={setor === s} onClick={() => turno.mudarSetor(s)}>{{ tudo: 'Tudo', cozinha: 'Cozinha', bar: 'Bar' }[s]}</button>)}</div>
        <button className="botao claro pequeno" aria-pressed={!!imprimindo} title={imprimindo ? 'Imprimindo cada pedido novo' : 'Imprimir cada pedido novo sozinho, do setor escolhido ao lado'} aria-label="Imprimir comandas sozinho" onClick={turno.alternarImpressao}><Printer size={18} />{imprimindo && <span>{{ tudo: 'Tudo', cozinha: 'Cozinha', bar: 'Bar' }[imprimindo]}</span>}</button>
        <button className="botao claro pequeno" aria-pressed={som.ligado} title="Tocar quando chegar pedido novo" aria-label="Som de pedido novo" onClick={som.alternar}>{som.ligado ? <Volume2 size={18} /> : <VolumeX size={18} />}<span className="so-largo">Som</span></button>
        <button className="botao claro pequeno" disabled={acao.ocupado} onClick={() => (dados.aberto ? setFechando(true) : post('/aberto', { aberto: true }, 'Aberto. Os clientes já podem pedir.'))}>{dados.aberto ? 'Fechar' : 'Abrir'}</button>
        <button className="botao pequeno" onClick={() => setLancando(true)}><Plus size={18} />Lançar pedido</button>
      </header>
      {!conectado && <p className="aviso-erro" role="alert">Sem conexão com o servidor. Pedidos novos podem não aparecer.</p>}
      {som.esperandoToque && <p className="faixa"><VolumeX size={20} />Toque em qualquer lugar da tela para ligar o som dos pedidos.</p>}
      {dados.suspenso && <p className="aviso-erro">O restaurante está suspenso pela plataforma e não recebe pedidos.</p>}
      {(falta.itens || falta.mesas || falta.pagamento) && dono && (
        <section className="bloco"><h2>Falta pouco para receber pedidos</h2><ol className="passos">
          <li className={falta.itens ? '' : 'feito'}><Link to="cardapio">Monte o cardápio</Link></li>
          <li className={falta.mesas ? '' : 'feito'}><Link to="mesas">Crie as mesas e imprima os QR Codes</Link></li>
          <li className={falta.pagamento ? '' : 'feito'}><Link to="ajustes">Escolha como vai receber: Pix ou caixa</Link></li>
        </ol></section>)}
      {dados.aberto && !dados.noHorario && <p className="faixa">Fora do horário de funcionamento: os clientes não conseguem pedir agora.</p>}
      {dados.aberto && dados.pausado && <p className="faixa"><span>{dados.pausado === 'bar' ? 'Bar pausado' : 'Cozinha pausada'}: os itens aparecem como indisponíveis.</span> <button className="botao texto" onClick={() => post('/aberto', { aberto: true }, 'Tudo aberto de novo.')}>Voltar a receber</button></p>}
      {!dados.aberto && <p className="faixa">Fechado: os clientes veem o cardápio, mas não conseguem pedir.</p>}
      <Aviso>{acao.erro}</Aviso>
      {(dados.chamados.length > 0 || caixa.length > 0) && (
        <section className="pendencias" aria-label="Precisa de você">
          {dados.chamados.map((c) => <div key={c.id}><Bell size={20} /><span><strong>{c.mesa}</strong> chamou o garçom há {minutosDesde(c.criado_em, agora)} min</span><Fazer className="botao pequeno" fazer={() => post(`/chamados/${c.id}/atender`, undefined, `${c.mesa} atendida.`)}>Atendi</Fazer></div>)}
          {caixa.length > 0 && <details open={caixa.length <= 2 || undefined}><summary><strong>{caixa.length === 1 ? '1 pedido' : `${caixa.length} pedidos`} esperando pagamento</strong> <span>{reais(caixa.reduce((t, p) => t + p.total_centavos, 0))}</span></summary>
          {caixa.map((p) => <div key={p.id}><b className="num">{p.numero}</b><span><strong>{p.cliente}</strong>, {p.mesa}, {p.metodo === 'pix' ? `esperando Pix de ${reais(p.total_centavos)}` : `vai pagar ${reais(p.total_centavos)} no caixa`} até {hora(p.expira_em)}</span>
            <button className="botao texto" onClick={() => setCancelando(p)}>Cancelar</button>{p.metodo === 'pix' ? <button className="botao pequeno" onClick={() => setRecebendo(p.id)}>Mostrar QR do Pix</button>
              : <Fazer className="botao pequeno" disabled={acao.ocupado} fazer={() => post(`/pedidos/${p.id}/receber`, undefined, `Pedido ${p.numero} pago e na fila de preparo.`)}>Recebi {reais(p.total_centavos)}</Fazer>}</div>)}
          </details>}
        </section>
      )}
      <div className="quadro">
        {COLUNAS.map((c) => {
          const daqui = cartoes.filter(({ x }) => x.status === c.status);
          return (
            <section key={c.status} className={`coluna ${c.status}`}>
              <h2>{c.titulo}<span>{daqui.length}</span></h2>
              {!daqui.length && <p className="apoio">{c.vazio}</p>}
              {c.status !== 'pronto' && daqui.length > 1 && <Soma cartoes={daqui} />}
              {daqui.map(({ p, x }) => <Cartao key={p.id + x.setor} p={p} x={x} agora={agora} cancelar={() => setCancelando(p)} conversar={() => conversar(p)} imprimir={() => imprimirComanda(p, x.setor, nome)}>
                {c.status !== 'novo' && <button className="so-icone" title="Voltar etapa" aria-label="Voltar etapa" disabled={acao.ocupado} onClick={() => post(`/pedidos/${p.id}/preparo`, { setor: x.setor, status: c.status === 'pronto' ? 'preparando' : 'novo' })}><Undo2 size={20} /></button>}
                <Fazer disabled={acao.ocupado} fazer={() => post(`/pedidos/${p.id}/preparo`, { setor: x.setor, status: c.proximo }, c.status === 'pronto' ? `Pedido ${p.numero} entregue em ${p.mesa}.` : c.status === 'preparando' ? `Pedido ${p.numero} pronto. Leve para ${p.mesa}.` : undefined)}>{c.botao}</Fazer>
              </Cartao>)}
            </section>
          );
        })}
      </div>
      {fechando && <Janela titulo="Parar de receber pedidos" fechar={() => setFechando(false)}>
        <p>Os pedidos que já entraram continuam na tela para vocês terminarem.</p>
        <div className="escolhas">{([['Pausar só a cozinha', { aberto: true, pausado: 'cozinha' }], ['Pausar só o bar', { aberto: true, pausado: 'bar' }], ['Fechar tudo', { aberto: false }]] as const).filter(([, c]) => !c.aberto || !dados.pausado).map(([t, corpo]) =>
          <button key={t} className={corpo.aberto ? 'botao claro' : 'botao'} disabled={acao.ocupado} onClick={() => { setFechando(false); post('/aberto', corpo, corpo.aberto ? `${corpo.pausado === 'bar' ? 'Bar pausado' : 'Cozinha pausada'}.` : 'Fechado. Ninguém consegue pedir até você abrir.'); }}>{t}</button>)}</div>
      </Janela>}
      {lancando && <Lancar rid={rid} fechar={() => setLancando(false)} criado={(id, pix) => { setLancando(false); deuCerto('Pedido lançado.'); recarregar(); if (pix) setRecebendo(id); }} />}
      {recebendo && <Receber rid={rid} id={recebendo} fechar={() => { setRecebendo(null); recarregar(); }} />}
      {cancelando && <Cancelar p={cancelando} base={base} fechar={() => { setCancelando(null); recarregar(); }} />}
    </>
  );
}

/** Junta itens iguais de pedidos diferentes, para preparar de uma vez. Opções e observações separam. */
function Soma({ cartoes }: { cartoes: { p: Pedido; x: Preparo }[] }) {
  const soma = new Map<string, { nome: string; detalhe: string; n: number }>();
  for (const { p, x } of cartoes) for (const i of p.itens.filter((i) => i.setor === x.setor)) {
    const detalhe = [...i.opcoes.map((o) => o.nome), i.observacao].filter(Boolean).join(', ');
    const chave = `${i.nome}|${detalhe}`;
    soma.set(chave, { nome: i.nome, detalhe, n: (soma.get(chave)?.n ?? 0) + i.quantidade });
  }
  return <details className="soma"><summary>Somar itens iguais</summary><ul>{[...soma.values()].sort((a, b) => b.n - a.n).map((i) => <li key={i.nome + i.detalhe}><b>{i.n}x</b><span>{i.nome}{i.detalhe && <small>{i.detalhe}</small>}</span></li>)}</ul></details>;
}

function Cartao({ p, x, agora, cancelar, conversar, imprimir, children }: { p: Pedido; x: Preparo; agora: number; cancelar: () => void; conversar: () => void; imprimir: () => void; children: React.ReactNode }) {
  const min = minutosDesde(x.status === 'pronto' && x.pronto_em ? x.pronto_em : p.pago_em!, agora);
  // Pronto parado esfria rápido: alerta com 3 minutos. Antes disso vale o tempo de preparo do item.
  const atrasado = min >= (x.status === 'pronto' ? 3 : x.minutos_previstos);
  const itens = p.itens.filter((i) => i.setor === x.setor);
  return (
    <article className={atrasado ? 'cartao atrasado' : 'cartao'}>
      <header><strong>{p.mesa}</strong><time>{x.status === 'pronto' ? `pronto há ${min} min` : `${min} min`}</time></header>
      <div className="cartao-quem"><p><b>{x.setor === 'bar' ? 'Bar' : 'Cozinha'}</b><br />Pedido {p.numero}, {p.cliente}</p>
        {!p.lancado_por && <button aria-label={`Conversar com ${p.cliente}`} title="Conversar" onClick={conversar}><MessageCircle size={18} /></button>}
        {p.telefone && <a href={`tel:${p.telefone}`} aria-label={`Ligar para ${p.cliente}`} title="Ligar"><Phone size={18} /></a>}
        <button aria-label="Imprimir comanda" title="Imprimir comanda" onClick={imprimir}><Printer size={18} /></button></div>
      <ul>{itens.map((i) => <li key={i.id}><b>{i.quantidade}x</b><span>{i.nome}{i.opcoes.length > 0 && <small>{i.opcoes.map((o) => o.nome).join(', ')}</small>}{i.observacao && <em>{i.observacao}</em>}</span></li>)}</ul>
      {x.status === 'pronto' && itens.some((i) => i.alcoolico) && <p className="apoio">Tem álcool: confira se é maior de 18.</p>}
      <footer><button className="botao texto" onClick={cancelar}>Cancelar</button>{children}</footer>
    </article>
  );
}

function Cancelar({ p, base, fechar }: { p: Pedido; base: string; fechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const acao = useAcao();
  return (
    <Janela titulo={`Cancelar pedido ${p.numero}`} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); acao.fazer(async () => { await api('POST', `${base}/pedidos/${p.id}/cancelar`, { motivo }); fechar(); }, `Pedido ${p.numero} cancelado. O cliente já foi avisado.`); }}>
        <p>Cancela o pedido inteiro de {p.cliente}, bar e cozinha. {p.pagamento_status === 'pago' && (p.metodo === 'pix' ? `Os ${reais(p.total_centavos)} do Pix voltam para o cliente.` : `Devolva ${reais(p.total_centavos)} no caixa.`)}</p>
        <Campo rotulo="Motivo" ajuda="O cliente vai ver este texto"><input required minLength={3} maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: acabou o camarão" /></Campo>
        <Aviso>{acao.erro}</Aviso>
        <div className="acoes"><button type="button" className="botao claro" onClick={fechar}>Manter pedido</button><button className="botao perigo" disabled={acao.ocupado} aria-busy={acao.ocupado}>Cancelar pedido</button></div>
      </form>
    </Janela>
  );
}
