import { Link } from 'react-router';
import { Marca, Rodape, Toldo } from '../pecas';

const ANDAMENTO = [
  ['14:02', 'O cliente lê o QR Code da mesa 12', 'O cardápio abre no navegador, já sabendo onde ele está. Não precisa instalar nada.'],
  ['14:04', 'Escolhe, paga e o pedido entra na fila', 'O preparo só começa depois do pagamento. Ninguém vai embora devendo.'],
  ['14:05', 'O chope aparece no bar, a porção na cozinha', 'Cada setor vê só o que é dele. A bebida não espera a fritura.'],
  ['14:09', 'O chope chega. A porção sai às 14:19', 'O garçom lê o lugar em letras grandes e o cliente acompanha pelo celular.'],
];
const RECURSOS = [
  ['Pedido pelo garçom também', 'Quem não quer usar o celular pede como sempre. O garçom lança e tudo cai na mesma fila.'],
  ['Pix na sua conta, cartão no seu caixa', 'O Pix cai direto na conta do restaurante. Dinheiro e maquininha continuam valendo, com registro de quem recebeu.'],
  ['Acabou o camarão?', 'Um toque e ninguém mais consegue pedir. Ou conte as porções do dia e o sistema para de vender sozinho.'],
  ['Comida parada fica vermelha', 'Se um prato pronto espera mais de 3 minutos, a tela avisa antes de esfriar.'],
  ['Vendas do dia sem somar papel', 'Total, mais pedidos, tempo de entrega, notas dos clientes e planilha para o contador.'],
  ['Cada um com seu acesso', 'A equipe cuida dos pedidos. Preço, vendas e ajustes ficam só com você.'],
];
const DUVIDAS = [
  ['Preciso comprar equipamento?', 'Não. Funciona em qualquer celular, tablet ou computador com internet. Se quiser comanda em papel, use uma impressora térmica de 80 mm.'],
  ['E se o cliente mudar de lugar?', 'Ele lê o QR Code do lugar novo e o pedido vai junto.'],
  ['E se eu precisar cancelar um pedido já pago?', 'Você escreve o motivo, o cliente vê na hora e o Pix volta para ele.'],
  ['A internet do lugar é ruim. Funciona?', 'O cardápio é leve, mas precisa de sinal. Teste nos pontos mais distantes antes de começar; em alguns lugares vale oferecer o Wi-Fi da casa.'],
];

export default function ParaRestaurantes() {
  return (
    <div className="venda">
      <header className="topo-inicio">
        <div className="largura barra"><Marca /><Link className="link-topo" to="/painel">Entrar no painel</Link></div>
        <div className="largura venda-topo">
          <div className="chamada">
            <h1>Menos vai e vem. Nenhuma comanda perdida.</h1>
            <p>Seu cliente pede e paga pelo QR Code da mesa. Você recebe antes de preparar.</p>
            <Link className="botao preto" to="/painel?novo">Criar conta do restaurante</Link>
          </div>
          <div className="exemplo" aria-hidden="true">
            <div className="cartao"><header><strong>Mesa 12</strong><time>1 min</time></header><div className="cartao-quem"><p><b>Bar</b><br />Pedido 48</p></div><ul><li><b>2x</b><span>Chope 500 ml</span></li></ul><footer><span className="botao">Começar</span></footer></div>
            <div className="cartao"><header><strong>Mesa 7</strong><time>pronto há 1 min</time></header><div className="cartao-quem"><p><b>Cozinha</b><br />Pedido 45</p></div><ul><li><b>1x</b><span>Camarão alho e óleo<em>sem pimenta</em></span></li></ul><footer><span className="botao">Entreguei</span></footer></div>
          </div>
        </div>
      </header>
      <Toldo />
      <main>
        <section className="largura"><h2>Um pedido, do QR Code à mesa</h2>
          <ol className="linha-tempo">{ANDAMENTO.map(([h, t, d]) => <li key={h}><time>{h}</time><div><h3>{t}</h3><p>{d}</p></div></li>)}</ol></section>
        <section className="faixa-preta"><div className="largura"><h2>Feito para a hora do movimento</h2>
          <dl className="recursos">{RECURSOS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></div></section>
        <section className="largura"><h2>Dúvidas comuns</h2>{DUVIDAS.map(([p, r]) => <details key={p}><summary>{p}</summary><p>{r}</p></details>)}</section>
        <section className="largura fim"><h2>Monte o cardápio hoje e teste com uma mesa</h2><Link className="botao" to="/painel?novo">Criar conta do restaurante</Link></section>
      </main>
      <Rodape />
    </div>
  );
}
