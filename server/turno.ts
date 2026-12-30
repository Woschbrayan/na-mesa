// Simula clientes pedindo ao mesmo tempo no quiosque de teste, pela API, como celulares de verdade.
// Uso: npm run db:turno -- 40
import { linhas, pool } from './db.ts';
import { producao, urlPublica } from './config.ts';

if (producao) throw new Error('Só para teste.');
const total = Number(process.argv[2] || 40);
const base = `${urlPublica()}/api`;
const slug = 'quiosque-mare-alta';
const mesas = await linhas('SELECT m.token FROM mesas m JOIN restaurantes r ON r.id = m.restaurante_id WHERE r.slug = $1 AND m.ativa', [slug]);
const nomes = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabi', 'Hugo', 'Iara', 'João'];
const um = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];
const tempos: number[] = [];
const erros: string[] = [];

async function cliente(n: number) {
  const mesa = um(mesas).token;
  let cookie = '';
  const chamar = async (metodo: string, rota: string, corpo?: unknown) => {
    const t = performance.now();
    const r = await fetch(base + rota, { method: metodo, headers: { 'x-na-mesa': '1', 'content-type': 'application/json', cookie }, body: corpo ? JSON.stringify(corpo) : undefined });
    tempos.push(performance.now() - t);
    cookie = r.headers.getSetCookie()[0]?.split(';')[0] ?? cookie;
    const d = await r.json();
    if (!r.ok) throw new Error(`${metodo} ${rota}: ${d.erro}`);
    return d;
  };
  try {
    const c = await chamar('GET', `/r/${slug}?mesa=${mesa}`);
    await chamar('POST', `/r/${slug}/visita`);
    if (Math.random() < 0.25) return; // abriu e desistiu
    await chamar('POST', '/cliente', { nome: `${um(nomes)} ${n}`, telefone: `4199${String(1000000 + n)}` });
    let subtotal = 0;
    const itens = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => {
      const i = um(c.itens as any[]);
      const quantidade = 1 + Math.floor(Math.random() * 2);
      const opcoes = i.grupos.filter((g: any) => g.minimo).map((g: any) => um(g.opcoes as any[]));
      subtotal += (i.preco_centavos + opcoes.reduce((t: number, o: any) => t + o.preco_centavos, 0)) * quantidade;
      return { id: i.id, quantidade, observacao: '', opcoes: opcoes.map((o: any) => o.id) };
    });
    const taxa = Math.round((subtotal * c.restaurante.taxa_servico_pct) / 100);
    const metodo = Math.random() < 0.8 ? 'pix' : 'caixa';
    const { id } = await chamar('POST', '/pedidos', { mesa, metodo, chave: `turno-${Date.now()}-${n}`, comTaxa: true, maiorDeIdade: true, totalEsperado: subtotal + taxa, itens });
    if (metodo === 'pix' && Math.random() < 0.95) await chamar('POST', `/pedidos/${id}/simular-pagamento`);
  } catch (e) { erros.push((e as Error).message); }
}
await Promise.all(Array.from({ length: total }, (_, n) => cliente(n)));
tempos.sort((a, b) => a - b);
console.log(`${total} clientes ao mesmo tempo, ${tempos.length} chamadas. Metade em até ${tempos[tempos.length >> 1].toFixed(0)} ms, 95% em até ${tempos[Math.floor(tempos.length * 0.95)].toFixed(0)} ms. Erros: ${erros.length}`);
[...new Set(erros)].slice(0, 5).forEach((e) => console.log(' ', e));
await pool.end();
