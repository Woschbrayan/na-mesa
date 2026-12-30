import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useConfig } from '../api';
import { MARCA } from '../marca';
import { Rodape, Toldo } from '../pecas';

// RASCUNHO. Um advogado precisa revisar antes de abrir ao público, e faltam razão social e CNPJ do responsável.
function Pagina({ titulo, children }: { titulo: string; children: ReactNode }) {
  const contato = useConfig()?.contato;
  return (
    <>
      <header className="topo-cardapio"><div className="largura topo-linha"><h1>{titulo}</h1></div></header>
      <Toldo />
      <main className="largura estreita pagina-texto">{children}
        <h2>Contato</h2><p>{contato ? <>Fale com a gente em <a href={`mailto:${contato}`}>{contato}</a>.</> : 'O canal de contato será publicado aqui antes da abertura ao público.'}</p>
        <p className="apoio">Versão de 21 de dezembro de 2026.</p></main>
      <Rodape />
    </>
  );
}

export const Privacidade = () => (
  <Pagina titulo="Privacidade">
    <p>O {MARCA} é o sistema que o restaurante usa para receber seu pedido. Pedimos o mínimo para a comida chegar até você.</p>
    <h2>O que guardamos de quem pede</h2>
    <ul><li>Nome e celular, para entregar o pedido e falar com você sobre ele.</li><li>O que você pediu, em qual mesa, quanto pagou e a sua avaliação, se fizer uma.</li><li>As mensagens e fotos que você troca com o restaurante no chat.</li><li>Um cookie que reconhece este aparelho, para você acompanhar o pedido. Não usamos cookies de propaganda.</li><li>Se você entrar com o Google, o código da sua conta e o seu nome.</li></ul>
    <p>Não guardamos dados de cartão nem da sua conta bancária.</p>
    <h2>Quem vê</h2>
    <p>O restaurante onde você pediu e a equipe dele. Se você pagar no Pix, o provedor de pagamento recebe o valor e o número do pedido. Não vendemos dados.</p>
    <h2>Por quanto tempo</h2>
    <p>As conversas do chat são apagadas depois de 90 dias. Nome e celular são apagados depois de 1 ano sem pedidos. Os registros de venda ficam com o restaurante pelo prazo que a lei exige, sem o seu nome.</p>
    <h2>Seus direitos</h2>
    <p>Em <Link to="/meus-dados">Meus dados</Link> você vê, corrige e apaga seu cadastro na hora.</p>
    <h2>Donos e equipe de restaurantes</h2>
    <p>Guardamos nome, e-mail e uma versão embaralhada da senha, que não permite descobri-la. Registramos ações importantes, como cancelamentos e mudanças de preço, para o dono conferir.</p>
  </Pagina>
);

export const Termos = () => (
  <Pagina titulo="Termos de uso">
    <h2>Para quem pede</h2>
    <ul><li>Quem prepara, vende e entrega é o restaurante. O {MARCA} faz o pedido chegar até ele.</li><li>O preparo começa depois do pagamento. Pedidos não pagos no prazo mostrado na tela são cancelados sem custo.</li><li>Se o restaurante cancelar um pedido pago no Pix, o valor volta para a conta de origem. No caixa, a devolução é feita lá mesmo.</li><li>Bebida alcoólica é só para maiores de 18 anos. A equipe pode pedir documento e recusar a entrega.</li><li>A taxa de serviço é opcional.</li></ul>
    <h2>Para restaurantes</h2>
    <ul><li>Você responde pelo cardápio, preços, qualidade, notas fiscais e licenças do seu negócio.</li><li>Use os dados dos clientes só para atender o pedido.</li><li>A comissão, quando houver, aparece em Ajustes e vale para pedidos novos.</li><li>Podemos suspender contas usadas para fraude ou venda proibida.</li></ul>
  </Pagina>
);
