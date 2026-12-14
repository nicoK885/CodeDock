import type { Format, Payload } from '../types'
import { canEncodeGs1, formats, knownGs1, usesLatin1, usesUtf8Eci } from './generate'

function intendedBytes(format: Format, text: string): Uint8Array {
  return usesLatin1(format)
    ? Uint8Array.from([...text], (c) => c.charCodeAt(0))
    : new TextEncoder().encode(text)
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

// Generated-text records describe the input. Only a scan can supply reader metadata.
export function textPayload(format: Format, text: string): Payload {
  return {
    format,
    formatLabel: formats[format],
    text,
    bytesBase64: base64(intendedBytes(format, text)),
    hasECI: usesUtf8Eci(format, text),
    bytesECIBase64: null,
    symbologyIdentifier: '',
    contentType: 'Text',
    isGS1: false,
  }
}

export function payloadHex(payload: Payload): string | null {
  if (payload.bytesBase64 === null) return null
  return [...atob(payload.bytesBase64)]
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join(' ')
    .toUpperCase()
}

const plainIds: Record<Format, string[]> = {
  qr: [']Q1'],
  microqr: [']Q1'],
  rmqr: [']Q1'],
  datamatrix: [']d1'],
  datamatrixrect: [']d1'],
  dmre: [']d7'],
  aztec: [']z0'],
  pdf417: [']L2'],
  code128: [']C0'],
  code39: [']A0'],
  ean13: [']E0'],
  ean8: [']E4'],
  upca: [']E0'],
  itf: [']I0', ']I1'],
}

function applicationMetadata(p: Payload): unknown[] {
  const result: unknown[] = []
  if (!p.metadata) return result
  const { sequenceSize, sequenceIndex, sequenceId, extra: raw } = p.metadata
  if (sequenceSize >= 0 || sequenceIndex >= 0 || sequenceId)
    result.push([sequenceSize, sequenceIndex, sequenceId])
  if (!raw) return result
  try {
    const extra: unknown = JSON.parse(raw)
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) result.push(raw)
    else
      for (const [key, value] of Object.entries(extra).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
        if (['DataMask', 'ECLevel', 'UEC', 'Version'].includes(key)) continue
        // Keep unknown nested metadata opaque, including during backup validation.
        if (typeof value === 'object' && value !== null) return [...result, raw]
        result.push([key, value])
      }
  } catch {
    result.push(raw)
  }
  return result
}

function specialIdentifier(p: Payload) {
  if (knownGs1(p)) return false
  return (
    p.format === 'unknown' ||
    (p.symbologyIdentifier !== '' && !plainIds[p.format].includes(p.symbologyIdentifier))
  )
}

export function payloadIdentity(p: Payload): string {
  const eci = p.hasECI ? eciBody(p) : null
  // Created UTF-8 text has no reader ECI envelope yet. Its declared encoding is one
  // UTF-8 ECI segment with doubled backslashes as required by the protocol.
  const generatedEci =
    p.hasECI &&
    !p.symbologyIdentifier &&
    p.bytesBase64 !== null &&
    p.format !== 'unknown' &&
    usesUtf8Eci(p.format, p.text)
      ? '\\000026' + atob(p.bytesBase64).replaceAll('\\', '\\\\')
      : null
  return JSON.stringify([
    p.format,
    p.format === 'unknown' ? p.formatLabel : '',
    p.text,
    p.bytesBase64,
    p.contentType,
    p.isGS1,
    p.hasECI,
    eci ?? generatedEci,
    specialIdentifier(p) ? p.symbologyIdentifier : '',
    applicationMetadata(p),
  ])
}

export function conversionWarnings(original: Payload, target: Format): string[] {
  const warnings: string[] = []
  if (target === 'upca')
    warnings.push('Der lokale Leser gibt UPC-A als GTIN-13 mit einer zusätzlichen führenden Null aus.')
  if ((original.isGS1 || original.contentType === 'GS1') && !canEncodeGs1(original, target))
    warnings.push('Die GS1/FNC1-Kennzeichnung geht beim Erstellen aus Text verloren.')
  if (original.hasECI)
    warnings.push('Der Zielencoder wählt die Zeichencodierung neu. Der Vergleich prüft die ECI-Daten.')
  if (original.bytesBase64 === null)
    warnings.push('Die ursprünglichen Bytes fehlen. Ein exakter Bytevergleich ist nicht möglich.')
  else if (original.bytesBase64 !== base64(intendedBytes(target, original.text)))
    warnings.push('Die Bytes des angezeigten Textes unterscheiden sich von den Originalbytes.')
  if (applicationMetadata(original).length)
    warnings.push(
      'Der Scan enthält Zusatzdaten, etwa ein Sequenzsegment, einen Aufdruck-Zusatz oder einen Steuerauftrag. Diese werden nicht übernommen.',
    )
  if ((specialIdentifier(original) && !original.isGS1) || original.contentType === 'UnknownECI')
    warnings.push(
      'Die Bedeutung der gemeldeten Codierung oder Kennung kann nicht vollständig erhalten werden.',
    )
  if (original.contentType === 'Binary' || original.contentType === 'Mixed')
    warnings.push('Der Scan enthält Binärdaten. Zur Erstellung wird die Textdarstellung verwendet.')
  return warnings
}

export interface Verification {
  status: 'verified' | 'differs' | 'unverified'
  detail: string
}

function eciBody(p: Payload): string | null {
  if (!p.bytesECIBase64) return null
  const binary = atob(p.bytesECIBase64)
  // The ECI protocol has its own three-byte AIM prefix, which can differ from symbologyIdentifier.
  return /^\][A-Za-z][0-9]/u.test(binary) ? binary.slice(3) : null
}

export function comparePayloads(original: Payload, decoded: Payload): Verification {
  if (original.text !== decoded.text)
    return { status: 'differs', detail: 'Der decodierte Text weicht vom Original ab.' }
  if (original.isGS1 !== decoded.isGS1 || original.hasECI !== decoded.hasECI) {
    return { status: 'differs', detail: 'Die GS1/FNC1- oder ECI-Kennzeichnung hat sich geändert.' }
  }
  if (original.bytesBase64 === null || decoded.bytesBase64 === null) {
    return {
      status: 'unverified',
      detail: 'Der Text stimmt überein. Für den Vergleich fehlen Rohbytes.',
    }
  }
  if (original.bytesBase64 !== decoded.bytesBase64)
    return {
      status: 'differs',
      detail: 'Der Text stimmt überein, die ursprünglichen Nutzbytes unterscheiden sich.',
    }
  if (original.hasECI) {
    const source = eciBody(original)
    const target = eciBody(decoded)
    if (source === null || target === null)
      return { status: 'unverified', detail: 'Der vollständige ECI-Datenstrom ist nicht verfügbar.' }
    if (source !== target)
      return { status: 'differs', detail: 'Die ECI-Zuordnung der Nutzbytes hat sich geändert.' }
  }
  if (
    original.contentType !== decoded.contentType ||
    original.contentType === 'UnknownECI' ||
    applicationMetadata(original).length ||
    applicationMetadata(decoded).length ||
    specialIdentifier(original) ||
    specialIdentifier(decoded)
  ) {
    return {
      status: 'unverified',
      detail:
        'Die Nutzbytes stimmen überein. Die Bedeutung der Zusatzinformationen ist nicht vollständig bestätigt.',
    }
  }
  return {
    status: 'verified',
    detail: 'Text, Nutzbytes und erkennbare Inhaltsmerkmale stimmen überein.',
  }
}
