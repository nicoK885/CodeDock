import type { ReadResult, ReaderOptions } from 'zxing-wasm/reader'
import type { Format, Payload } from '../types'

const mapping: Partial<Record<ReadResult['format'], Format>> = {
  QRCode: 'qr',
  QRCodeModel2: 'qr',
  MicroQRCode: 'microqr',
  RMQRCode: 'rmqr',
  Aztec: 'aztec',
  AztecCode: 'aztec',
  PDF417: 'pdf417',
  Code128: 'code128',
  Code39: 'code39',
  Code39Std: 'code39',
  EAN13: 'ean13',
  EAN8: 'ean8',
  UPCA: 'upca',
  ITF: 'itf',
}
const labels: Record<Format, string> = {
  qr: 'QR Code',
  microqr: 'Micro QR Code',
  rmqr: 'rMQR',
  aztec: 'Aztec',
  pdf417: 'PDF417',
  datamatrix: 'Data Matrix',
  datamatrixrect: 'Data Matrix rechteckig',
  dmre: 'DMRE',
  code128: 'Code 128',
  code39: 'Code 39',
  ean13: 'EAN-13',
  ean8: 'EAN-8',
  upca: 'UPC-A',
  itf: 'ITF',
}

const legacyRectangles = new Set(['8x18', '8x32', '12x26', '12x36', '16x36', '16x48'])

function resultFormat(result: ReadResult): Format | 'unknown' {
  if (result.format !== 'DataMatrix') return mapping[result.format] ?? 'unknown'
  const { width, height } = result.symbol
  if (!width || !height) return 'unknown'
  if (width === height) return 'datamatrix'
  const size = [width, height].sort((a, b) => a - b).join('x')
  return legacyRectangles.has(size) ? 'datamatrixrect' : 'dmre'
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export const readerOptions: ReaderOptions = {
  // A standard Code 39 plus sign followed by A must read as +A; extended mode would guess lowercase a.
  formats: [
    'Codabar',
    'Code39Std',
    'Code93',
    'Code128',
    'ITF',
    'DataBar',
    'EANUPC',
    'PDF417',
    'MicroPDF417',
    'CompactPDF417',
    'Aztec',
    'QRCode',
    'MicroQRCode',
    'RMQRCode',
    'DataMatrix',
    'MaxiCode',
  ],
  textMode: 'Plain',
  tryRotate: true,
  tryInvert: true,
  tryHarder: true,
  tryDownscale: true,
  tryDenoise: true,
  maxNumberOfSymbols: 255,
  returnErrors: false,
  eanAddOnSymbol: 'Read',
}

export function resultToPayload(result: ReadResult): Payload {
  const format = resultFormat(result)
  return {
    text: result.text,
    bytesBase64: base64(result.bytes),
    format,
    formatLabel: format === 'unknown' ? result.format : labels[format],
    symbologyIdentifier: result.symbologyIdentifier,
    contentType: result.contentType,
    hasECI: result.hasECI,
    bytesECIBase64: base64(result.bytesECI),
    isGS1: result.contentType === 'GS1',
    metadata: {
      extra: result.extra,
      sequenceSize: result.sequenceSize,
      sequenceIndex: result.sequenceIndex,
      sequenceId: result.sequenceId,
    },
  }
}
