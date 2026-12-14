import {
  azteccode,
  code128,
  code39,
  datamatrix,
  datamatrixrectangular,
  datamatrixrectangularextension,
  drawingSVG,
  ean13,
  ean8,
  interleaved2of5,
  microqrcode,
  pdf417,
  qrcode,
  rectangularmicroqrcode,
  upca,
} from 'bwip-js/browser'
import type { RenderOptions } from 'bwip-js/browser'
import type { EncodeOptions, Format, Payload, SymbolImage } from '../types'
import { styleQr } from './qr-style'

export const formats: Record<Format, string> = {
  qr: 'QR Code',
  microqr: 'Micro QR',
  rmqr: 'rMQR',
  datamatrix: 'Data Matrix · quadratisch',
  datamatrixrect: 'Data Matrix · rechteckig',
  dmre: 'DMRE',
  aztec: 'Aztec',
  pdf417: 'PDF417',
  code128: 'Code 128',
  code39: 'Code 39',
  ean13: 'EAN-13',
  ean8: 'EAN-8',
  upca: 'UPC-A',
  itf: 'ITF',
}

const encoders = {
  qr: qrcode,
  microqr: microqrcode,
  rmqr: rectangularmicroqrcode,
  datamatrix,
  datamatrixrect: datamatrixrectangular,
  dmre: datamatrixrectangularextension,
  aztec: azteccode,
  pdf417,
  code128,
  code39,
  ean13,
  ean8,
  upca,
  itf: interleaved2of5,
}
const matrix = new Set<Format>([
  'qr',
  'microqr',
  'rmqr',
  'datamatrix',
  'datamatrixrect',
  'dmre',
  'aztec',
])
// BWIPP's default square modules are two PostScript points wide; PDF417 and linear bars are one.
const scale = 3
export function modulePixels(format: Format): number {
  return (matrix.has(format) ? 2 : 1) * scale
}

function byArea(dimensions: string[]) {
  const area = (size: string) =>
    size
      .replace('R', '')
      .split('x')
      .reduce((a, b) => a * Number(b), 1)
  return dimensions.sort((a, b) => area(a) - area(b))
}
// BWIPP's DMRE encoder also accepts six legacy ECC 200 sizes. Select extension-only sizes.
const dmreSizes = byArea(
  '8x48 8x64 8x80 8x96 8x120 8x144 12x64 12x88 16x64 20x36 20x44 20x64 22x48 24x48 24x64 26x40 26x48 26x64'.split(
    ' ',
  ),
)
const rmqrSizes = byArea(
  [7, 9, 11, 13, 15, 17].flatMap((rows) =>
    ([11, 13].includes(rows) ? [27, 43, 59, 77, 99, 139] : [43, 59, 77, 99, 139]).map(
      (cols) => 'R' + rows + 'x' + cols,
    ),
  ),
)

export function usesLatin1(format: Format) {
  return format === 'code128' || format === 'microqr'
}

export function usesUtf8Eci(format: Format, text: string) {
  return !usesLatin1(format) && [...text].some((char) => char.codePointAt(0)! > 127)
}

function capacityError(format: Format): Error {
  const limit = ['code128', 'code39', 'itf'].includes(format)
    ? ' Der installierte Encoder verarbeitet maximal 500 Eingabezeichen.'
    : ''
  return new Error('Die Daten passen mit diesen Einstellungen nicht in ' + formats[format] + '.' + limit)
}

function validate(format: Format, text: string) {
  if (!text.length) throw new Error('Gib einen Inhalt ein.')
  // Even the largest supported symbol (numeric QR 40-L) holds at most 7089 characters.
  const ceiling = format === 'rmqr' ? 361 : format === 'microqr' ? 35 : format === 'dmre' ? 3116 : 7089
  if (text.length > ceiling) throw capacityError(format)
  // Reject unpaired UTF-16 surrogates instead of allowing TextEncoder to replace them.
  for (const char of text) {
    const cp = char.codePointAt(0)!
    if (cp >= 0xd800 && cp <= 0xdfff)
      throw new Error('Der Text enthält ein unvollständiges Unicode-Zeichen.')
    if (usesLatin1(format) && cp > 255)
      throw new Error(
        formats[format] + ' unterstützt hier nur ISO-8859-1. Für diesen Text eignet sich QR Code.',
      )
  }
  if (format === 'code39' && /[^0-9A-Z. $/+%-]/u.test(text)) {
    throw new Error('Code 39 erlaubt Grossbuchstaben, Ziffern, Leerzeichen und - . $ / + %.')
  }
  if (format === 'itf' && (/[^0-9]/u.test(text) || text.length % 2 !== 0)) {
    throw new Error('ITF benötigt eine gerade Anzahl Ziffern. Führende Nullen bleiben erhalten.')
  }
  const digits = { ean8: 8, ean13: 13, upca: 12 }[format as 'ean8' | 'ean13' | 'upca']
  if (digits && (/[^0-9]/u.test(text) || text.length !== digits)) {
    throw new Error(formats[format] + ' benötigt genau ' + digits + ' Ziffern inklusive Prüfziffer.')
  }
}

function labelSvg(svg: string, width: number, height: number, text: string) {
  const caption = [...text]
    .map((ch) => {
      const cp = ch.codePointAt(0)!
      return cp < 32 || (cp >= 127 && cp <= 159) || cp === 0xfffe || cp === 0xffff
        ? '\\u' + cp.toString(16).padStart(4, '0')
        : ch
    })
    .join('')
  const visible = [...caption]
  const charsPerLine = Math.max(1, Math.floor((width - 12) / 9))
  const lines = []
  for (let i = 0; i < visible.length; i += charsPerLine) {
    const line = visible.slice(i, i + charsPerLine).join('')
    const escaped = line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    lines.push(
      '<text x="' +
        width / 2 +
        '" y="' +
        (height + 16 + lines.length * 20) +
        '" text-anchor="middle" font-family="monospace" font-size="13" xml:space="preserve">' +
        escaped +
        '</text>',
    )
  }
  return {
    body: svg.replace('</svg>', lines.join('') + '</svg>'),
    height: height + lines.length * 20 + 5,
  }
}

const gs1Identifiers: Partial<Record<Format, string>> = {
  qr: ']Q3',
  rmqr: ']Q3',
  datamatrix: ']d2',
  datamatrixrect: ']d2',
  dmre: ']d8',
  code128: ']C1',
  aztec: ']z1',
}
export function knownGs1(p: Payload) {
  return p.isGS1 && p.format !== 'unknown' && gs1Identifiers[p.format] === p.symbologyIdentifier
}
export function canEncodeGs1(p: Payload, target: Format) {
  return (
    knownGs1(p) &&
    !!gs1Identifiers[target] &&
    !p.hasECI &&
    p.bytesBase64 !== null &&
    [...p.text].every((c) => c.charCodeAt(0) <= 127) &&
    btoa(p.text) === p.bytesBase64
  )
}
export function generateFromPayload(format: Format, p: Payload, settings: EncodeOptions = {}) {
  return encode(format, p.text, settings, canEncodeGs1(p, format))
}
export function generate(format: Format, text: string, settings: EncodeOptions = {}): SymbolImage {
  return encode(format, text, settings, false)
}
function encode(format: Format, text: string, settings: EncodeOptions, gs1: boolean): SymbolImage {
  validate(format, text)
  const encoder = encoders[format]
  const eci = usesUtf8Eci(format, text)
  const quietModules = format === 'qr' ? 4 : matrix.has(format) || format === 'pdf417' ? 2 : 12
  const pad = (quietModules * modulePixels(format)) / scale
  const options = {
    bcid: '',
    text: gs1
      ? '^FNC1' + text.replaceAll('^', '^^').replaceAll('\x1d', '^FNC1')
      : eci
        ? '^ECI000026' + text.replaceAll('^', '^^')
        : text,
    scale,
    binarytext: usesLatin1(format),
    parsefnc: eci || gs1,
    backgroundcolor: 'ffffff',
    paddingwidth: pad,
    paddingheight: matrix.has(format) || format === 'pdf417' ? pad : 4,
    ...(format === 'qr' ? { eclevel: settings.ecc ?? 'M', fixedeclevel: true } : {}),
  } satisfies RenderOptions & { eclevel?: string; fixedeclevel?: boolean }
  const candidates = format === 'rmqr' ? rmqrSizes : format === 'dmre' ? dmreSizes : ['']
  let failure: string | undefined
  for (const version of candidates) {
    try {
      const params = { ...options, ...(version ? { version } : {}) }
      let svg = encoder(params, drawingSVG())
      const box = /viewBox="0 0 (\d+) (\d+)"/u.exec(svg)
      if (!box) throw new Error('SVG-Abmessungen fehlen.')
      let width = Number(box[1])
      let height = Number(box[2])
      if (format === 'qr' && settings.qrStyle && settings.qrStyle !== 'classic') {
        const styled = styleQr(svg, width, settings.qrStyle)
        svg = styled.svg
        width = height = styled.size
      }
      if (settings.label) {
        const labelled = labelSvg(svg, width, height, text)
        svg = labelled.body
        height = labelled.height
      }
      svg = svg.replace(
        /viewBox="0 0 \\d+ \\d+"/u,
        'width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"',
      )
      return { svg, width, height, format }
    } catch (error) {
      const detail = String(error)
      if (/NoValidSymbol|TooMuchData|TooLong|DataTooLong|Maximum length|capacity|too long/i.test(detail))
        continue
      // The underlying diagnostic may include input. Return only its error category.
      failure = /checkDigit|check digit|checksum/i.test(detail)
        ? 'Die Prüfziffer von ' + formats[format] + ' stimmt nicht.'
        : 'Dieser Inhalt kann mit ' + formats[format] + ' nicht codiert werden.'
      break
    }
  }
  if (failure) throw new Error(failure)
  throw capacityError(format)
}

export async function toPng(symbol: SymbolImage): Promise<Blob> {
  // Rasterise vectors directly at the target dimensions. Drawing a huge raster then
  // shrinking it blurs the narrow bars in long Code 128 and Code 39 symbols.
  const factor = Math.min(
    1,
    12000 / Math.max(symbol.width, symbol.height),
    Math.sqrt(6_000_000 / (symbol.width * symbol.height)),
  )
  const width = Math.max(1, Math.round(symbol.width * factor))
  const height = Math.max(1, Math.round(symbol.height * factor))
  const svg = symbol.svg.replace(
    /^<svg width="\d+" height="\d+"/u,
    '<svg width="' + width + '" height="' + height + '"',
  )
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('PNG-Export ist in diesem Browser nicht verfügbar.')
    context.drawImage(image, 0, 0)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Das PNG konnte nicht erstellt werden.'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}
