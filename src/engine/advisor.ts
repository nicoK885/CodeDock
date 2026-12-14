import type { Format } from '../types'
import { generate, modulePixels } from './generate'

export const purposes = {
  phone: 'Mit dem Smartphone scannen',
  compact: 'Kleine quadratische Fläche',
  narrow: 'Schmale horizontale Fläche',
  compatible: 'Breite Scanner-Kompatibilität',
  transfer: 'Text übertragen',
  product: 'Produktkennzeichnung',
  original: 'Originalformat beibehalten',
}
export type Purpose = keyof typeof purposes
const candidates: Record<Exclude<Purpose, 'original'>, Format[]> = {
  phone: ['qr', 'datamatrix'],
  compact: ['microqr', 'datamatrix', 'aztec', 'qr'],
  narrow: ['code128', 'datamatrixrect', 'dmre', 'rmqr', 'pdf417'],
  compatible: ['qr', 'ean13', 'ean8', 'upca', 'code128'],
  transfer: ['qr', 'aztec', 'pdf417'],
  product: ['ean13', 'ean8', 'upca'],
}
const context: Record<Format, string> = {
  qr: 'Gute Wahl für Smartphone-Kameras, mit einstellbarer Fehlerkorrektur.',
  microqr: 'Sehr wenig Platzbedarf. Der Leser muss Micro QR unterstützen.',
  rmqr: 'Flache QR-Variante mit Fehlerkorrektur. Ein rMQR-fähiger Leser ist nötig.',
  datamatrix: 'Dichte quadratische Matrix mit ECC 200. Geeignet für 2D-Leser.',
  datamatrixrect: 'Rechteckige ECC-200-Matrix für industrielle 2D-Leser.',
  dmre: 'Zusätzliche schmale Grössen. Der Leser muss DMRE unterstützen.',
  aztec: 'Kompakte Matrix mit Fehlerkorrektur für passende 2D-Leser.',
  pdf417: 'Gestapelte Balken mit Fehlerkorrektur für PDF417-fähige Leser.',
  code128: 'Von vielen linearen Lesern erfasst. Längere Inhalte benötigen viel Breite.',
  code39: 'Einfaches lineares Format für industrielle Leser.',
  itf: 'Dichtes lineares Format für Ziffernpaare.',
  ean13: '13-stellige GTIN mit geprüfter Prüfziffer für den Detailhandel.',
  ean8: '8-stellige GTIN mit geprüfter Prüfziffer für kleine Produkte.',
  upca: '12-stellige GTIN. Manche Leser melden vorne eine zusätzliche Null.',
}

export function advise(
  purpose: Purpose,
  text: string,
  original?: Format | 'unknown',
): { format: Format; reason: string }[] {
  const options =
    purpose === 'original' ? (original && original !== 'unknown' ? [original] : []) : candidates[purpose]
  const fits = options.flatMap((format) => {
    try {
      const symbol = generate(format, text)
      const unit = modulePixels(format)
      const width = Math.ceil(symbol.width / unit)
      const height = Math.ceil(symbol.height / unit)
      const size = ' Mit Ruhezone ca. ' + width + ' × ' + height + ' X.'
      const space =
        purpose === 'narrow' || purpose === 'compact'
          ? ' Bei 3 Bildpunkten pro schmalstem Modul rund ' + width * 3 + ' px breit.'
          : ''
      return [{ format, reason: context[format] + size + space, area: width * height, height }]
    } catch {
      return []
    }
  })
  if (purpose === 'compact') fits.sort((a, b) => a.area - b.area)
  if (purpose === 'narrow') fits.sort((a, b) => a.height - b.height || a.area - b.area)
  return fits.map(({ format, reason }) => ({ format, reason }))
}
