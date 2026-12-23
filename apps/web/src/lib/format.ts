const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
const absolute = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86_400], ['hour', 3600], ['minute', 60]];

export const formatDate = (iso: string) => absolute.format(new Date(iso));

/** «hace 2 horas»; a partir de una semana, la fecha. */
export function formatAgo(iso: string) {
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  if (seconds < -7 * 86_400) return absolute.format(new Date(iso));
  const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
  return unit === 'second' ? 'ahora mismo' : relative.format(Math.round(seconds / size), unit);
}
