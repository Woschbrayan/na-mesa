/** Posição 0 = domingo. null = fechado no dia. Se "ate" for menor que "de", vira a madrugada; se for igual, abre 24 horas. */
export type Horarios = ({ de: string; ate: string } | null)[];

export function dentroDoHorario(horarios: Horarios | null, fuso: string, agora = new Date()) {
  if (!horarios) return true;
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(agora).map((p) => [p.type, p.value]));
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partes.weekday);
  const hora = `${partes.hour}:${partes.minute}`;
  const hoje = horarios[dia], ontem = horarios[(dia + 6) % 7];
  if (ontem && ontem.ate <= ontem.de && hora < ontem.ate) return true;
  if (!hoje || hora < hoje.de) return false;
  return hoje.ate <= hoje.de || hora < hoje.ate;
}
