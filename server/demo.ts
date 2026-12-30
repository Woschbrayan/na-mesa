// Cria (ou recria do zero) os seis restaurantes de teste, um de cada jeito. Não toca nos outros restaurantes.
import { criarSenha, novoToken } from './comum.ts';
import { producao } from './config.ts';
import { migrar, pool, transacao, uma } from './db.ts';

if (producao) throw new Error('Dados de demonstração não rodam em produção.');
const LOGIN = { email: 'dono@teste.local', senha: 'praia-teste-123' };
const opcao = (id: string, nome: string, preco_centavos = 0) => ({ id, nome, preco_centavos, disponivel: true });
type Prato = [nome: string, descricao: string, preco: number, foto: string, setor: 'bar' | 'cozinha', alcoolico: boolean, minutos: number, grupos?: object[]];
type Restaurante = { fotos: string[]; slug: string; tipo: string; nome: string; descricao: string; lugares: [string, number][]; cardapio: Record<string, Prato[]> };

const RESTAURANTES: Restaurante[] = [{
  slug: 'quiosque-mare-alta', tipo: 'quiosque', nome: 'Quiosque Maré Alta', descricao: 'Porções, chope e coco gelado de frente para o mar.', fotos: ['camarao', 'coco', 'balde'], lugares: [['Mesa', 8], ['Guarda-sol', 6]],
  cardapio: {
    'Para beliscar': [
      ['Batata frita', 'Porção de 500 g, sequinha, com maionese da casa.', 3800, 'batata', 'cozinha', false, 15,
        [{ id: 'extra', nome: 'Extras', minimo: 0, maximo: 2, opcoes: [opcao('cheddar', 'Cheddar', 600), opcao('bacon', 'Bacon', 700), opcao('alho', 'Alho frito', 300)] }]],
      ['Isca de peixe', 'Filé empanado na hora, com limão e molho tártaro.', 6900, 'peixe', 'cozinha', false, 20],
      ['Camarão alho e óleo', 'Camarão médio com casca, 400 g.', 8900, 'camarao', 'cozinha', false, 20],
      ['Pastel de camarão', 'Unidade grande, massa fina.', 1800, 'pastel', 'cozinha', false, 12],
    ],
    'Cervejas e drinks': [
      ['Chope 500 ml', 'Pilsen, tirado na hora.', 1600, 'chope', 'bar', true, 4],
      ['Balde de cerveja', 'Seis long necks no gelo.', 6900, 'balde', 'bar', true, 5],
      ['Caipirinha', 'Fruta fresca, açúcar e gelo. Escolha a fruta e a bebida.', 2400, 'caipirinha', 'bar', true, 7, [
        { id: 'fruta', nome: 'Fruta', minimo: 1, maximo: 1, opcoes: [opcao('limao', 'Limão'), opcao('maracuja', 'Maracujá'), opcao('morango', 'Morango', 300)] },
        { id: 'base', nome: 'Bebida', minimo: 1, maximo: 1, opcoes: [opcao('cachaca', 'Cachaça'), opcao('vodca', 'Vodca', 400)] }]],
    ],
    'Sem álcool': [
      ['Água de coco', 'No coco, bem gelada.', 1400, 'coco', 'bar', false, 4],
      ['Suco de laranja', 'Natural, 500 ml.', 1500, 'laranja', 'bar', false, 6],
    ],
    Doces: [['Açaí na tigela', 'Com banana e granola, 400 ml.', 2600, 'acai', 'cozinha', false, 8]],
  },
}, {
  slug: 'lanchonete-da-esquina', tipo: 'lanchonete', nome: 'Lanchonete da Esquina', descricao: 'Lanche na chapa e pizza para dividir, até tarde.', fotos: ['burger', 'pizza'], lugares: [['Mesa', 12]],
  cardapio: {
    Lanches: [['Hambúrguer da casa', 'Carne de 160 g, queijo, tomate e alface no pão macio.', 3200, 'burger', 'cozinha', false, 18, [
      { id: 'ponto', nome: 'Ponto da carne', minimo: 1, maximo: 1, opcoes: [opcao('mal', 'Mal passada'), opcao('ao', 'Ao ponto'), opcao('bem', 'Bem passada')] },
      { id: 'extra', nome: 'Extras', minimo: 0, maximo: 3, opcoes: [opcao('bacon', 'Bacon', 600), opcao('ovo', 'Ovo', 300), opcao('carne', 'Mais uma carne', 1200)] }]]],
    Pizzas: [['Pizza de calabresa', 'Molho de tomate, queijo, calabresa, azeitona e manjericão.', 5400, 'pizza', 'cozinha', false, 25, [
      { id: 'tam', nome: 'Tamanho', minimo: 1, maximo: 1, opcoes: [opcao('m', 'Média, 6 pedaços'), opcao('g', 'Grande, 8 pedaços', 1500)] }]]],
    Bebidas: [['Refrigerante', 'Copo de 500 ml com gelo e limão.', 1000, 'refrigerante', 'bar', false, 3]],
    Sobremesas: [['Pudim de leite', 'Fatia com calda de caramelo.', 1400, 'pudim', 'cozinha', false, 3]],
  },
}, {
  slug: 'cantina-do-largo', tipo: 'restaurante', nome: 'Cantina do Largo', descricao: 'Massas, grelhados e almoço de família.', fotos: ['macarrao', 'file'], lugares: [['Mesa', 16]],
  cardapio: {
    Pratos: [
      ['Espaguete ao sugo', 'Molho de tomate da casa e almôndegas.', 4200, 'macarrao', 'cozinha', false, 18],
      ['Filé com fritas', 'Filé de 200 g grelhado, com batata frita.', 6800, 'file', 'cozinha', false, 22, [
        { id: 'ponto', nome: 'Ponto da carne', minimo: 1, maximo: 1, opcoes: [opcao('mal', 'Mal passada'), opcao('ao', 'Ao ponto'), opcao('bem', 'Bem passada')] }]],
      ['Peixe grelhado', 'Com arroz, limão e molho tártaro.', 6200, 'grelhado', 'cozinha', false, 22]],
    Bebidas: [['Suco de laranja', 'Natural, 500 ml.', 1500, 'laranja', 'bar', false, 6], ['Refrigerante', 'Copo de 500 ml com gelo e limão.', 1000, 'refrigerante', 'bar', false, 3]],
    Sobremesas: [['Pudim de leite', 'Fatia com calda de caramelo.', 1600, 'pudim', 'cozinha', false, 3]],
  },
}, {
  slug: 'bar-do-mercado', tipo: 'bar', nome: 'Bar do Mercado', descricao: 'Chope, drinks e petisco para dividir.', fotos: ['chope', 'balde'], lugares: [['Mesa', 10], ['Balcão', 6]],
  cardapio: {
    Chope: [['Chope 500 ml', 'Pilsen, tirado na hora.', 1500, 'chope', 'bar', true, 4], ['Balde de cerveja', 'Seis long necks no gelo.', 6500, 'balde', 'bar', true, 5]],
    Drinks: [['Caipirinha de limão', 'Cachaça, limão, açúcar e gelo.', 2200, 'caipirinha', 'bar', true, 7]],
    Petiscos: [['Batata frita', 'Porção de 500 g, com maionese da casa.', 3600, 'batata', 'cozinha', false, 15], ['Pastel de queijo', 'Unidade grande, massa fina.', 1400, 'pastel', 'cozinha', false, 10]],
  },
}, {
  slug: 'cafe-da-praca', tipo: 'cafeteria', nome: 'Café da Praça', descricao: 'Café passado na hora, croissant e doces.', fotos: ['cafe', 'croissant'], lugares: [['Mesa', 9]],
  cardapio: {
    Cafés: [['Café passado', 'Xícara de 200 ml, passado na hora.', 900, 'cafe', 'bar', false, 5, [
      { id: 'leite', nome: 'Leite', minimo: 0, maximo: 1, opcoes: [opcao('comum', 'Leite comum', 200), opcao('aveia', 'Leite de aveia', 400)] }]]],
    'Para comer': [['Croissant', 'Folhado na manteiga, assado de manhã.', 1400, 'croissant', 'cozinha', false, 5], ['Pudim de leite', 'Fatia com calda de caramelo.', 1400, 'pudim', 'cozinha', false, 3]],
    Gelados: [['Suco de laranja', 'Natural, 400 ml.', 1300, 'laranja', 'bar', false, 5], ['Açaí na tigela', 'Com banana e granola, 400 ml.', 2400, 'acai', 'cozinha', false, 8]],
  },
}, {
  slug: 'sushi-kawa', tipo: 'japones', nome: 'Sushi Kawa', descricao: 'Sushi, temaki e grelhados.', fotos: ['sushi', 'temaki'], lugares: [['Mesa', 8], ['Balcão', 5]],
  cardapio: {
    Sushi: [['Niguiri de salmão', 'Seis unidades, feitas na hora.', 3400, 'sushi', 'cozinha', false, 12], ['Temaki de salmão', 'Cone de alga com arroz e salmão.', 3200, 'temaki', 'cozinha', false, 8, [
      { id: 'cream', nome: 'Extras', minimo: 0, maximo: 2, opcoes: [opcao('cream', 'Cream cheese', 400), opcao('ceb', 'Cebolinha')] }]]],
    Quentes: [['Isca de peixe', 'Empanada na hora, com molho da casa.', 4800, 'peixe', 'cozinha', false, 18]],
    Bebidas: [['Refrigerante', 'Copo de 500 ml com gelo e limão.', 1000, 'refrigerante', 'bar', false, 3]],
  },
}];

await migrar();
await transacao(async (con) => {
  const u = (await uma(
    `INSERT INTO usuarios (nome, email, senha_hash) VALUES ('Dono de teste', $1, $2)
     ON CONFLICT (email) DO UPDATE SET senha_hash = excluded.senha_hash RETURNING id`, [LOGIN.email, await criarSenha(LOGIN.senha)], con))!;
  for (const d of RESTAURANTES) {
    const velho = await uma('SELECT id FROM restaurantes WHERE slug = $1', [d.slug], con);
    if (velho) for (const t of ['pedidos', 'chamados', 'itens', 'restaurantes'])
      await con.query(`DELETE FROM ${t} WHERE ${t === 'restaurantes' ? 'id' : 'restaurante_id'} = $1`, [velho.id]);
    const r = (await uma(
      `INSERT INTO restaurantes (slug, nome, descricao, endereco, tipo, aberto, fotos) VALUES ($1, $2, $3, 'Guaratuba - PR', $4, true, $5) RETURNING id`,
      [d.slug, d.nome, d.descricao, d.tipo, JSON.stringify(d.fotos.map((f) => `/demo/${f}.webp`))], con))!;
    await con.query(`INSERT INTO membros VALUES ($1, $2, 'dono')`, [r.id, u.id]);
    for (const [n, [cat, itens]] of Object.entries(d.cardapio).entries()) {
      const c = (await uma('INSERT INTO categorias (restaurante_id, nome, ordem) VALUES ($1,$2,$3) RETURNING id', [r.id, cat, n], con))!;
      for (const [ordem, [nome, desc, preco, foto, setor, alc, min, grupos = []]] of itens.entries())
        await con.query(
          `INSERT INTO itens (restaurante_id, categoria_id, nome, descricao, preco_centavos, foto_url, setor, alcoolico, minutos_preparo, grupos, ordem)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [r.id, c.id, nome, desc, preco, `/demo/${foto}.webp`, setor, alc, min, JSON.stringify(grupos), ordem]);
    }
    for (const [tipo, n] of d.lugares) for (let i = 1; i <= n; i++)
      await con.query('INSERT INTO mesas (restaurante_id, nome, token) VALUES ($1,$2,$3)', [r.id, `${tipo} ${i}`, novoToken(9)]);
  }
});
console.log('Restaurantes de teste prontos.\n  Painel: /painel (login no arquivo server/demo.ts)');
for (const d of RESTAURANTES) {
  const m = await uma(`SELECT token FROM mesas m JOIN restaurantes r ON r.id = m.restaurante_id WHERE r.slug = $1 AND m.nome = 'Mesa 1'`, [d.slug]);
  console.log(`  ${d.nome}, Mesa 1: /m/${m!.token}`);
}
await pool.end();
