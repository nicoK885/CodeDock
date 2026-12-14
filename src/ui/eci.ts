import type { Payload } from '../types'
// ZXing's bytesECI includes an AIM prefix, six-digit character set switches and escaped backslashes.
const names: Record<number, string> = {
  0: 'CP437',
  1: 'ISO-8859-1',
  2: 'CP437',
  3: 'ISO-8859-1',
  20: 'Shift JIS',
  21: 'Windows-1250',
  22: 'Windows-1251',
  23: 'Windows-1252',
  24: 'Windows-1256',
  25: 'UTF-16BE',
  26: 'UTF-8',
  27: 'ASCII',
  28: 'Big5',
  29: 'GB2312',
  30: 'EUC-KR',
  32: 'GB18030',
  33: 'UTF-16LE',
  34: 'UTF-32BE',
  35: 'UTF-32LE',
  170: 'ISO 646',
  899: 'Binär',
}
export function eciDescription(p: Payload, created = false): string {
  if (!p.hasECI) return 'Nicht angegeben'
  if (!p.bytesECIBase64) return created ? 'UTF-8 · ECI 26 (Encoder)' : 'ECI gemeldet, Zuordnung fehlt'
  const stream = atob(p.bytesECIBase64),
    found: string[] = []
  for (let i = 3; i < stream.length; i++) {
    if (stream[i] !== '\\') continue
    if (stream[i + 1] === '\\') {
      i++
      continue
    }
    const digits = stream.slice(i + 1, i + 7)
    if (!/^\d{6}$/.test(digits)) continue
    const n = Number(digits),
      iso = (n >= 4 && n <= 13) || (n >= 15 && n <= 18)
    found.push((names[n] ?? (iso ? 'ISO-8859-' + (n - 2) : 'Unbekannt')) + ' · ECI ' + n)
    i += 6
  }
  return found.length ? found.join(' → ') : 'ECI gemeldet, Zuordnung fehlt'
}
