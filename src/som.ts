/** Sons curtos. O navegador só libera áudio depois do primeiro toque na página, então o contexto nasce nele. */
let ctx: AudioContext | null = null;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => { try { ctx ??= new AudioContext(); } catch { /* aparelho sem áudio */ } }, { once: true });

export async function tocar(notas: number[], c: AudioContext | null = ctx, volume = 0.35) {
  if (!c) return;
  // Ligação ou tela bloqueada suspendem o som; volta sem ninguém precisar mexer.
  if (c.state !== 'running') await c.resume().catch(() => {});
  notas.forEach((f, n) => {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + n * 0.16;
    o.frequency.value = f;
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + 0.3);
  });
}
export const MENSAGEM = [880, 1320];
