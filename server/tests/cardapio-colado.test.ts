import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerCardapio } from '../../src/painel/lerCardapio.ts';

const resumo = (t: string) => lerCardapio(t).categorias.map((c) => [c.nome, c.itens.map((i) => [i.nome, i.preco_centavos, i.descricao])]);

test('lê o cardápio como vem do WhatsApp', () => {
  const r = lerCardapio(`*QUIOSQUE DO ZÉ*
WhatsApp (41) 99999-0000

*Porções*
• Batata frita - R$ 38,00
500 g, com maionese
• Camarão alho e óleo .......... 89,90
2) Isca de peixe R$69

BEBIDAS:
Chope 500 ml 16,00
Coca-Cola lata - 8
Cerveja sem álcool 12,00
Moqueca para 2 pessoas R$ 1.250,50`);
  assert.deepEqual(r.categorias.map((c) => [c.nome, c.itens.map((i) => [i.nome, i.preco_centavos, i.descricao, i.setor, i.alcoolico])]), [
    ['Porções', [['Batata frita', 3800, '500 g, com maionese', 'cozinha', false], ['Camarão alho e óleo', 8990, '', 'cozinha', false], ['Isca de peixe', 6900, '', 'cozinha', false]]],
    ['BEBIDAS', [['Chope 500 ml', 1600, '', 'bar', true], ['Coca-Cola lata', 800, '', 'bar', false], ['Cerveja sem álcool', 1200, '', 'bar', false], ['Moqueca para 2 pessoas', 125050, '', 'bar', false]]],
  ]);
  assert.ok(r.ignoradas.includes('QUIOSQUE DO ZÉ'));
});
test('colunas de planilha, preço com ponto e descrição no meio', () => {
  assert.deepEqual(resumo('Lanches\nX-Salada\tpão, carne e queijo\t22,00\nMisto - na chapa - 14.50'), [['Lanches', [['X-Salada', 2200, 'pão, carne e queijo'], ['Misto', 1450, 'na chapa']]]]);
});
test('tamanho não vira preço e texto sem preço não inventa item', () => {
  assert.deepEqual(resumo('Suco 500\nÁgua 300 ml\nAberto das 10 às 22'), []);
  assert.deepEqual(resumo('Pastel 12,00'), [['Cardápio', [['Pastel', 1200, '']]]]);
});

test('jeitos comuns de escrever preço, e o que não é item vai para a lista de fora', () => {
  const r = lerCardapio(`Isca de peixe 69,00
Batata frita 38
Camarão 89,90 (500 g)
Pastel 12 reais
Bebidas
Coca 8,00
Caipirinha 18,00 / 25,00
Chope 500
Tel (41) 3333 - 4444
Sexta 10h - 22
Aberto das 10 às 22
----------
Doces
----------
Pudim 9,00`);
  assert.deepEqual(r.categorias.map((c) => [c.nome, c.itens.map((i) => [i.nome, i.preco_centavos, i.descricao])]), [
    ['Cardápio', [['Isca de peixe', 6900, ''], ['Batata frita', 3800, ''], ['Camarão', 8990, '500 g'], ['Pastel', 1200, '']]],
    ['Bebidas', [['Coca', 800, '']]], ['Doces', [['Pudim', 900, '']]]]);
  assert.equal(r.ignoradas.length, 5);
});
test('quantidade de pessoas não é preço', () => {
  assert.deepEqual(resumo('Moqueca 90,00\nserve 2\nB:\nPeixe 12000,00'), [['Cardápio', [['Moqueca', 9000, 'serve 2']]]]);
});
test('prato com vinho no nome continua sendo comida', () => {
  const i = lerCardapio('Porções\nFilé ao vinho 60,00\nBebidas\nTaça de vinho 25,00').categorias.flatMap((c) => c.itens);
  assert.deepEqual(i.map((x) => [x.setor, x.alcoolico]), [['cozinha', false], ['bar', true]]);
});
test('cardápio todo em maiúsculas', () => {
  assert.deepEqual(resumo('PORÇÕES\nBATATA FRITA 38,00\n500 G COM MAIONESE\nISCA 69,00\nBEBIDAS\nCOCA 8,00'),
    [['PORÇÕES', [['BATATA FRITA', 3800, '500 G COM MAIONESE'], ['ISCA', 6900, '']]], ['BEBIDAS', [['COCA', 800, '']]]]);
});

test('seções coladas sem linha em branco não se juntam na de cima', () => {
  const { categorias } = lerCardapio('Cafés\nCafé coado 6,50\nCappuccino 12,00\nChás\nChá de camomila 8,00\nSalgados\nCoxinha 9,00\nPão de queijo 7,00\nX-Burger 25,00\nPão, carne e queijo\nTortas\nTorta de limão 14,00');
  assert.deepEqual(categorias.map((c) => [c.nome, c.itens.length]), [['Cafés', 2], ['Chás', 1], ['Salgados', 3], ['Tortas', 1]]);
  // A linha de baixo do item continua sendo descrição quando não parece título.
  assert.equal(categorias[2].itens[2].descricao, 'Pão, carne e queijo');
  assert.equal(categorias[1].itens[0].setor, 'bar');
});
