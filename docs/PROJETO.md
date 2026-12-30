# Na Mesa: análise e plano

Nome provisório. Atualizado em 21/12/2026.

## O problema e o que o piloto faz

| O que acontece no quiosque | O que o sistema faz |
|---|---|
| Garçom demora a chegar | O cliente pede pelo QR Code, ou toca em "Chamar garçom" |
| Pedido se perde | Todo pedido tem número, dono e etapa visíveis para a equipe |
| Ninguém sabe onde é a mesa | Cada QR Code é de um lugar: mesa, balcão, guarda-sol, o que a casa usar |
| Cliente troca de lugar | Lê o QR Code novo e leva os pedidos abertos junto |
| Comida chega fria | "Levar agora" fica vermelho depois de 3 minutos parado |
| Cerveja espera a porção | Bar e cozinha são preparados e entregues separados |
| Cliente vai embora sem pagar | O preparo só começa depois do pagamento |

## Decisões tomadas

1. **Site, não aplicativo de loja, para o cliente.** Ninguém instala aplicativo para tomar uma cerveja. O QR Code abre direto no navegador.
2. **O painel do restaurante também é web e pode ser instalado** na tela inicial do tablet (exige HTTPS, ou seja, depois de publicado). Aplicativo de loja só se o piloto mostrar necessidade.
3. **Cadastro mínimo: nome e celular**, pedidos só na hora de fechar. O celular não é verificado e não dá acesso a pedidos de ninguém. Login com Google é opção, nunca obrigação.
4. **Pagar no caixa continua existindo**, para quem não tem Pix ou internet. O preparo também só começa depois que a equipe confirma. O restaurante pode desligar.
5. **Taxa de serviço opcional**, que o cliente pode retirar.
6. **Bebida alcoólica** exige declaração de maioridade e avisa a equipe para conferir na entrega.
7. **Texto preto sobre laranja.** Branco sobre laranja fica difícil de ler no sol.
8. **Primeiro só o site.** Aplicativo fica para depois do piloto. O chat e os avisos já usam uma API separada das telas, que um aplicativo pode aproveitar.
9. **O chat é entre a pessoa e o restaurante**, não por pedido. Só escreve quem está com o QR Code da mesa, pediu no último dia ou recebeu resposta no último dia. As mensagens somem depois de 90 dias.
10. **Serve para qualquer casa.** O dono escolhe o tipo (restaurante, bar, lanchonete, pizzaria, cafeteria, japonês, doceria ou quiosque), que muda a capa padrão, o ícone e o filtro da página inicial.
    As fotos dos restaurantes de teste e as capas padrão foram geradas por IA. Em uma casa real, use fotos dos pratos de verdade: foto que não corresponde ao prato gera reclamação.
11. **Animações seguem o aparelho.** Quem usa "reduzir movimento" vê só as pequenas. Dá para ligar todas em "Animações completas", no rodapé do site ou no menu do painel.

## O que já existe

- **Cliente:** cardápio com fotos e busca, adicionais, pedido e Pix pelo celular, acompanhamento em tempo real,
  chamar garçom, mudar de lugar, avaliar, repetir, ver e apagar os próprios dados.
- **Cozinha e bar:** fila separada por setor, som, tela sempre acesa, impressão de comanda (avisa quando o cliente muda de lugar), aviso de comida parada
  e de falta de conexão.
- **Garçom:** lança o pedido de quem não quer usar o celular.
- **Equipe:** pausa só a cozinha ou só o bar, marca o que acabou e conta o estoque do dia; o sistema desconta e para de vender sozinho.
- **Dono:** cardápio (dá para colar o texto pronto do WhatsApp), ordem, adicionais, fotos do lugar, mesas e placas com QR Code, horários, equipe, vendas, movimento por hora,
  conferência do caixa, avaliações, planilha e histórico de quem fez o quê.
- **Você (plataforma):** todos os restaurantes, comissão de cada um, suspensão e fila de devoluções.
- **Página de venda** para restaurantes, privacidade e termos (rascunhos).
- **Chat:** texto e foto, digitando, enviada, entregue e lida, frases prontas, reenvio quando o sinal volta, busca e contador de não lidas.

## O que ainda não existe

- **Nenhum teste com dinheiro de verdade.** O Pix do Mercado Pago está programado e testado contra um servidor que
  imita o deles. Falta a sua conta e a lista de testes de [PUBLICAR.md](PUBLICAR.md).
- Google e e-mail também dependem das suas chaves. Sem elas, os botões não aparecem.
- Aviso de mensagem com a página fechada. Hoje o aviso só aparece com o site ou o painel aberto.
- Aplicativo para celular.
- Hospedagem e domínio.
- Cartão de crédito pelo celular. Hoje é Pix no celular, cartão e dinheiro no caixa.
- Cancelar só um item de um pedido já pago. Hoje se cancela o pedido inteiro e o cliente pede de novo. A devolução
  parcial do Pix precisa ser testada com conta real antes de ser oferecida.
- Nota fiscal e integração com sistema de caixa.
- Mais de um servidor ao mesmo tempo: os avisos em tempo real ficam na memória de um processo só.
- Fotos reais: os restaurantes de teste usam ilustrações.

## Proteção contra abuso

O QR Code pode ser fotografado e usado de longe. Por isso cada pessoa pode ter até 3 pedidos sem pagar, e cada mesa até 10.
Quem abre pelo site, sem ler o QR Code, escolhe a mesa em uma lista e só paga no Pix: a equipe não vê nada antes do pagamento. Esses pedidos têm teto próprio de 4 por mesa,
para não travar quem está nela, e o dono pode desligar essa opção em Ajustes.
Se alguém exagerar em uma mesa, troque o QR Code dela em Mesas. No piloto, `CADASTRO_ABERTO=nao` impede restaurantes de desconhecidos.

## Como o dinheiro anda

O Pix vai **direto para a conta do restaurante** no Mercado Pago, com a sua comissão separada no mesmo pagamento.
Receber tudo na sua conta e repassar criaria obrigação financeira e fiscal que não vale a pena.

- Pedido só é "pago" depois de perguntar ao Mercado Pago; o aviso deles sozinho não basta.
- Valor recebido diferente do pedido não é aceito.
- Pix que cai depois de o pedido expirar ou ser cancelado é devolvido sozinho.
- Devolução que falha entra numa fila e é tentada de novo.
- A comissão conta só os itens, nunca a taxa de serviço, que é da equipe.

## Riscos para validar no piloto

- **Internet na areia.** Teste o sinal nos pontos mais distantes. Pode ser preciso Wi-Fi do quiosque.
- **Equipe ignorar a tela.** Um tablet fixo com som na cozinha e outro no bar é o mínimo.
- **Dois fluxos ao mesmo tempo.** Se o garçom continuar anotando no papel, os pedidos se misturam. Defina quem lança o quê.
- **Placa no sol e na maresia.** Use material plastificado ou acrílico, com o número do lugar bem grande.
- **Pagar antes.** Parte dos clientes está acostumada a fechar a conta no fim. Meça a desistência.
- **Nota fiscal e dados pessoais (LGPD).** Fale com um contador e tenha política de privacidade antes de abrir ao público.

## Etapas

1. **Agora: teste em casa.** Use com amigos, um no celular e outro no painel, e anote o que atrapalhar.
2. **Piloto no quiosque sem Pix.** Publicar com `PAGAMENTO=caixa`, poucas mesas, em um dia tranquilo.
3. **Pix de verdade.** Conectar o Mercado Pago, fazer a lista de testes e ligar no quiosque inteiro.
4. **Outros restaurantes.** Abrir o cadastro, depois da revisão jurídica e contábil.

## Como saber se funcionou

- tempo do pagamento até a entrega (já aparece em Vendas);
- pedidos cancelados e o motivo;
- quantas pessoas abrem o cardápio, pedem e pagam (em Vendas);
- nota dos clientes;
- valor médio por pedido, comparado com o da comanda de papel.

## Como ganhar dinheiro

Comece grátis no piloto. Depois, compare mensalidade fixa, comissão por pedido e um misto dos dois.
Quiosque de praia tem temporada forte e meses fracos: comissão pesa menos na baixa, mensalidade é mais previsível para você.
