import { useSyncExternalStore } from 'react';
import { api, novaChave, type ErroApi } from './api';

export type Foto = { arquivo: Blob; url: string; l: number; a: number };
export type Pendente = { chave: string; rota: string; texto: string; criada_em: string; foto?: Foto; falhou?: string; semRede?: boolean };
export type Enviada = Pendente & { id: number };

/* Mensagens escritas e ainda não confirmadas. Fica fora das telas de propósito: sair do chat, ou recarregar a página, não pode
   fazer uma mensagem se perder em silêncio. As fotos ficam só na memória e não sobrevivem a recarregar. */
const VAZIA: Pendente[] = [];
const filas = new Map<string, Pendente[]>(), rodando = new Set<string>();
const olhando = new Set<() => void>(), chegadas = new Map<string, Set<(m: Enviada) => void>>();
const PREFIXO = 'fila:';

function mudar(guarda: string, f: (p: Pendente[]) => Pendente[]) {
  const nova = f(filas.get(guarda) ?? VAZIA);
  if (nova.length) filas.set(guarda, nova); else filas.delete(guarda);
  const guardar = nova.filter((p) => !p.foto);
  try { if (guardar.length) sessionStorage.setItem(PREFIXO + guarda, JSON.stringify(guardar)); else sessionStorage.removeItem(PREFIXO + guarda); } catch { /* sem espaço: só não sobrevive a recarregar */ }
  olhando.forEach((x) => x());
}

async function rodar(guarda: string) {
  if (rodando.has(guarda)) return;
  rodando.add(guarda);
  // Uma de cada vez, para chegarem na ordem em que foram escritas.
  const proxima = () => filas.get(guarda)?.find((x) => !x.falhou);
  for (let p = proxima(); p; p = proxima()) {
    const { chave, rota, texto, foto } = p;
    let corpo: FormData | object = { chave, texto };
    if (foto) { const f = new FormData(); f.append('chave', chave); f.append('texto', texto); f.append('foto', foto.arquivo, 'foto.jpg'); corpo = f; }
    try {
      const r = await api('POST', rota, corpo, foto ? 60_000 : 20_000);
      const quem = chegadas.get(guarda);
      if (quem?.size) quem.forEach((f) => f({ ...p!, ...r })); else if (foto) URL.revokeObjectURL(foto.url);
      mudar(guarda, (f) => f.filter((x) => x.chave !== chave));
    } catch (e) {
      const { status, message } = e as ErroApi, semRede = !status || status >= 500;
      mudar(guarda, (f) => f.map((x) => (x.chave === chave || (semRede && !x.falhou) ? { ...x, falhou: semRede ? 'Sem conexão. Vai de novo quando o sinal voltar.' : message, semRede } : x)));
    }
  }
  rodando.delete(guarda);
}
const liberar = (guarda: string, quais: (p: Pendente) => boolean) => {
  if (filas.get(guarda)?.some((p) => p.falhou && quais(p))) mudar(guarda, (f) => f.map((p) => (p.falhou && quais(p) ? { ...p, falhou: undefined } : p)));
  rodar(guarda);
};

export function enfileirar(guarda: string, rota: string, texto: string, foto?: Foto) {
  mudar(guarda, (f) => [...f, { chave: novaChave(), rota, texto, foto, criada_em: new Date().toISOString() }]);
  // As que esperavam sinal foram escritas antes: vão na frente.
  liberar(guarda, (p) => Boolean(p.semRede));
}
export const tentarDeNovo = (guarda: string) => liberar(guarda, () => true);
export const tirarDaFila = (guarda: string, quais: (p: Pendente) => boolean) => { if (filas.get(guarda)?.some(quais)) mudar(guarda, (f) => f.filter((p) => !quais(p))); };
export const aoEnviar = (guarda: string, f: (m: Enviada) => void) => {
  const s = chegadas.get(guarda) ?? new Set();
  chegadas.set(guarda, s.add(f));
  return () => { s.delete(f); };
};
export const usePendentes = (guarda: string) => useSyncExternalStore((f) => { olhando.add(f); return () => { olhando.delete(f); }; }, () => filas.get(guarda) ?? VAZIA);

/** Saiu, ou apagou os dados: o que ficou escrito aqui não pode ir em nome da próxima pessoa. */
export function esquecerConversas() {
  filas.clear();
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIXO) || k.startsWith('rascunho:')).forEach((k) => sessionStorage.removeItem(k)); } catch { /* sem armazenamento */ }
  olhando.forEach((x) => x());
}

export const reenviarTudo = () => { if (!document.hidden) [...filas.keys()].forEach((g) => liberar(g, (p) => Boolean(p.semRede))); };
try {
  for (const k of Object.keys(sessionStorage).filter((x) => x.startsWith(PREFIXO))) {
    const g: Pendente[] = JSON.parse(sessionStorage.getItem(k)!).filter((p: Pendente) => p.rota);
    if (g.length) filas.set(k.slice(PREFIXO.length), g.map((p) => ({ ...p, falhou: 'Não foi enviada.', semRede: true })));
  }
} catch { /* guardado de um jeito que não dá para ler */ }
window.addEventListener('online', reenviarTudo);
document.addEventListener('visibilitychange', reenviarTudo);
setInterval(reenviarTudo, 15_000);
setTimeout(reenviarTudo, 500);
