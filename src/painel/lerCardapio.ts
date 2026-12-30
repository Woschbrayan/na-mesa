// "Filé ao vinho" e "Bolo de rum" são comida: dentro de uma categoria de comida, o nome não decide.
const COMIDA = /\b(porc\w+|petiscos?|entradas?|lanches?|hamburguer\w*|burgers?|pizzas?|pratos?|pasteis|pastel|sobremesas?|doces|saladas?|carnes?|peixes?|frutos do mar|massas?|acompanhamentos?|executivos?|almoco|espetinhos?|caldos?|sorvetes?|para beliscar)\b/;
export type ItemLido = { nome: string; descricao: string; preco_centavos: number; setor: 'bar' | 'cozinha'; alcoolico: boolean };
export type CategoriaLida = { nome: string; itens: ItemLido[] };

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ALCOOL = /\b(cervejas?|chopes?|chopps?|long ?necks?|caipirinhas?|caipiroskas?|vinhos?|espumantes?|drinks?|gin|vodk?c?as?|whisk(e)?y|uisque|cachacas?|rum|tequila|licor(es)?|heineken|brahma|skol|antarctica|original|corona|budweiser|spaten|stella|aperol|mojitos?|doses?)\b/;
const BAR = /\b(bebidas?|sucos?|refri(gerante)?s?|aguas?|coco gelado|coca|guarana|fanta|sprite|cafes?|chas?|energeticos?|vitaminas?|milk ?shakes?|soda|tonica)\b/;
const SEM_ALCOOL = /\b(sem alcool|zero alcool|nao alcoolic\w+)\b/;
// "38,00", "R$ 38", "... 38", "38 reais". Número solto só até 199: acima disso costuma ser tamanho ("Chope 300").
const PRECO = /(?:R\$\s*(\d{1,3}(?:\.\d{3})+|\d{1,5})(?:[,.](\d{1,2}))?|(\d{1,3}(?:\.\d{3})+|\d{1,5})[,.](\d{2})|(?:\.{2,}|\s[-–—|]|\t|_{2,})\s*(\d{1,4})|\s(\d{1,4})(?=\s*reais\b)|\s(1?\d{1,2}))\s*(?:reais)?\s*(?:\(([^)]*)\))?\s*$/i;
const PARECE_PRECO = /\d+[,.]\d{2}(?!\d)|R\$\s*\d|\s\d+\s*(?:reais)?\s*$/i;
// Telefone, horário, rede social e endereço vêm junto quando se copia o cardápio inteiro.
const RECADO = /\d{4}[\s.-]+\d{4}\s*$|\b\d{1,2}\s*h(\d{2})?\b|\b\d{1,2}:\d{2}\b|\b(tel|telefone|fone|whats\w*|zap|instagram|insta|pix|cnpj|rua|avenida|av)\b|@|https?:|\b(as|ate|das|dia)\s+\d{1,2}\s*$/;
const TITULO = /^(bebidas?|porc(ao|oes)|petiscos?|entradas?|lanches?|hamburguer(es)?|burgers?|pizzas?|pratos?|pasteis|sobremesas?|doces|sucos?|drinks?|cervejas?|chopes?|vinhos?|refrigerantes?|combos?|saladas?|carnes?|peixes|frutos do mar|massas?|acompanhamentos?|adicionais|cafes?|executivos?|almoco|cafe da manha|kids|infantil|espetinhos?|caldos?|sorvetes?|acai|caipirinhas?|destilados|doses|para beliscar|sem alcool|chas?|salgad(o|inho)s|tortas?|bolos?|sanduiches?|sopas?|sushis?|sashimis?|temakis?|combinados?|hot rolls?|uramakis?|niguiris?|quentes|frios|especiais|promoc(ao|oes)|vegetarian[oa]s|vegan[oa]s|risotos?|grelhados?|aperitivos?|crepes?|tapiocas?|smoothies?|milk ?shakes?|tabuas?|cafes? especiais|naturais|lanches naturais|batidas?|coqueteis|gelados?|paes|pasteis doces)\b/;
// Uma palavra só, com maiúscula e no plural ("Salgados", "Tortas"), é título mesmo fora da lista: descrição quase nunca é assim.
const TITULO_SOLTO = /^\p{Lu}[\p{Ll}]{2,18}s:?$/u;

/** Lê o cardápio como as pessoas escrevem no WhatsApp ou no Word: título da categoria, depois "item preço" em cada linha. */
export function lerCardapio(texto: string): { categorias: CategoriaLida[]; ignoradas: string[] } {
  const categorias: CategoriaLida[] = [];
  const ignoradas: string[] = [];
  let ultimo: ItemLido | null = null;
  let vazia = true;
  for (const bruta of texto.replace(/\r/g, '').split('\n')) {
    const linha = bruta.replace(/[*~]/g, '').replace(/^\s*_|_\s*$/g, '').replace(/^\s*(?:[•▪●✅➡👉·–-]|\d{1,3}[.)](?=\s))\s*/u, '').trim();
    if (!/[\p{L}\d]/u.test(linha)) { vazia = true; continue; }
    const limpa = semAcento(linha);
    if (RECADO.test(limpa)) { ignoradas.push(linha); vazia = false; continue; }
    const p = /\b(serve|servem|para|p\/|ate|com|contem|tem)\s*\d+\s*$/.test(limpa) ? null : linha.match(PRECO);
    if (p) {
      const centavos = Number((p[1] ?? p[3] ?? p[5] ?? p[6] ?? p[7]).replace(/\./g, '')) * 100 + Number((p[2] ?? p[4] ?? '0').padEnd(2, '0'));
      const [nome, ...resto] = linha.slice(0, p.index).replace(/[\s.\-–—:|_]+$/, '').split(/\s[-–—|]\s|\t+/);
      // Dois preços na linha (pequena e grande): melhor a pessoa decidir do que o sistema chutar.
      if (nome.trim().length < 2 || centavos < 1 || centavos > 1_000_000 || PARECE_PRECO.test(linha.slice(0, p.index))) { ignoradas.push(bruta.trim()); continue; }
      if (!categorias.length) categorias.push({ nome: 'Cardápio', itens: [] });
      const cat = categorias.at(-1)!;
      const oque = semAcento(`${nome} ${cat.nome}`);
      const comida = COMIDA.test(semAcento(cat.nome));
      const alcoolico = !comida && ALCOOL.test(oque) && !SEM_ALCOOL.test(semAcento(`${nome} ${resto.join(' ')} ${cat.nome}`));
      ultimo = { nome: nome.trim().slice(0, 80), descricao: [...resto, p[8]].filter(Boolean).join(', ').trim().slice(0, 300), preco_centavos: centavos, setor: !comida && (ALCOOL.test(oque) || BAR.test(oque)) ? 'bar' : 'cozinha', alcoolico };
      cat.itens.push(ultimo);
    } else if (PARECE_PRECO.test(linha) && !/\b(serve|servem|para|p\/|ate|com|contem|tem)\s*\d+\s*$/.test(limpa)) {
      ignoradas.push(linha); // nunca esconder um possível item na descrição do item de cima
    } else if (ultimo && !vazia && !linha.endsWith(':') && !(TITULO.test(limpa) && linha.length <= 30) && !TITULO_SOLTO.test(linha)
      && (linha !== linha.toUpperCase() || ultimo.nome === ultimo.nome.toUpperCase())) {
      ultimo.descricao = [ultimo.descricao, linha].filter(Boolean).join(' ').slice(0, 300); // linha logo abaixo do item é a descrição dele
    } else if (linha.replace(/:$/, '').trim().length < 2) ignoradas.push(linha);
    else {
      categorias.push({ nome: linha.replace(/:$/, '').slice(0, 40), itens: [] });
      ultimo = null;
    }
    vazia = false;
  }
  // Título sem nenhum item embaixo (nome da casa, "Cardápio 2026", telefone) não vira categoria.
  for (const c of categorias) if (!c.itens.length) ignoradas.push(c.nome);
  return { categorias: categorias.filter((c) => c.itens.length), ignoradas };
}
