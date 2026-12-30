import { hora, type Pedido } from '../api';

const seguro = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Comanda para impressora térmica de 80 mm. Sai pela janela de impressão do navegador
 *  (ou direto, se o Chrome for aberto com --kiosk-printing). */
export function imprimirComanda(p: Pedido, setor: 'bar' | 'cozinha', restaurante: string, mudouDeLugar = false) {
  const itens = p.itens.filter((i) => i.setor === setor).map((i) => `<li><b>${i.quantidade}x ${seguro(i.nome)}</b>${
    i.opcoes.length ? `<div>${seguro(i.opcoes.map((o) => o.nome).join(', '))}</div>` : ''}${i.observacao ? `<div class="obs">${seguro(i.observacao)}</div>` : ''}</li>`).join('');
  const quadro = document.createElement('iframe');
  quadro.title = 'Comanda para imprimir';
  quadro.style.cssText = 'position:fixed;width:0;height:0;border:0';
  quadro.srcdoc = `<!doctype html><meta charset="utf-8"><style>@page{size:80mm auto;margin:4mm}body{font:14px Arial,sans-serif;margin:0}h1{font-size:30px;margin:2px 0}ul{list-style:none;padding:0;border-top:2px solid;border-bottom:2px solid}li{padding:6px 0;font-size:18px}.obs{font-weight:bold;border:1px solid;display:inline-block;padding:0 4px}div{font-size:15px}</style>
    <p>${seguro(restaurante)}<br>${setor === 'bar' ? 'BAR' : 'COZINHA'}, ${hora(p.pago_em ?? p.criado_em)}</p>${mudouDeLugar ? '<p class="obs">MUDOU DE LUGAR. Entregar em:</p>' : ''}<h1>${seguro(p.mesa)}</h1><p>Pedido ${p.numero}, ${seguro(p.cliente)}</p><ul>${itens}</ul>`;
  quadro.onload = () => {
    const w = quadro.contentWindow!;
    w.onafterprint = () => quadro.remove();
    w.print();
    setTimeout(() => quadro.remove(), 60_000);
  };
  document.body.append(quadro);
}
