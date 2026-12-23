const SUFFIX = ['', ' mil', ' mi', ' bi', ' tri', ' qua', ' qui', ' sex', ' set', ' oct', ' non', ' dec'];
const plain = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1234 -> "1.234", 1.5e6 -> "1,50 mi", 1e40 -> "1,00e40" */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  if (value < 0) return '-' + formatNumber(-value);
  if (value < 1e5) return plain.format(Math.floor(value));
  let tier = Math.floor(Math.log10(value) / 3);
  let scaled = value / 10 ** (tier * 3);
  if (scaled >= 999.995) { tier++; scaled /= 1000; }
  if (tier < SUFFIX.length) return short.format(scaled) + SUFFIX[tier];
  const exp = Math.floor(Math.log10(value));
  return `${short.format(value / 10 ** exp)}e${exp}`;
}

/** Kilometres per hour with thousand separators. */
export const formatKmh = (mps: number): string => { const kmh = mps * 3.6; return kmh < 1e7 ? plain.format(Math.round(kmh)) : formatNumber(kmh); };

export function formatDistance(metres: number): string {
  if (metres < 1000) return `${plain.format(Math.floor(metres))} m`;
  const km = metres / 1000;
  return km < 1e5 ? `${short.format(km)} km` : `${formatNumber(km)} km`;
}
