import type { EncodeOptions, Payload, SavedCode } from '../types'
import { inspectImage } from '../scanner/image'

export const MAX_BACKUP_BYTES = 64 * 1024 * 1024
const MAX_IMAGE_BYTES = 12 * 1024 * 1024
const FORMATS = new Set([
  'qr',
  'microqr',
  'rmqr',
  'datamatrix',
  'datamatrixrect',
  'dmre',
  'aztec',
  'pdf417',
  'code128',
  'code39',
  'ean13',
  'ean8',
  'upca',
  'itf',
  'unknown',
])
const formatError = () => new Error('Der Eintrag enthält ungültige oder unbekannte Daten.')
const validKeys = (data: unknown, keys: string[]): data is Record<string, unknown> =>
  typeof data === 'object' &&
  data !== null &&
  !Array.isArray(data) &&
  Object.keys(data).every((key) => keys.includes(key))
const string = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max
const id = (value: unknown): value is string => string(value, 128) && /^[A-Za-z0-9_-]+$/.test(value)
const isoDate = (value: unknown): value is string =>
  string(value, 24) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value

function base64(value: unknown, limit: number): value is string {
  if (!string(value, limit) || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value))
    return false
  // Canonical padding can be checked with a single quartet even for a 12 MiB image.
  const tail = value.slice(-4)
  try {
    return btoa(atob(tail)) === tail
  } catch {
    return false
  }
}

function payload(value: unknown): value is Payload {
  if (
    !validKeys(value, [
      'text',
      'bytesBase64',
      'format',
      'formatLabel',
      'symbologyIdentifier',
      'contentType',
      'hasECI',
      'bytesECIBase64',
      'isGS1',
      'metadata',
    ])
  )
    return false
  if (value.metadata !== undefined) {
    const metadata = value.metadata
    if (
      !validKeys(metadata, ['extra', 'sequenceSize', 'sequenceIndex', 'sequenceId']) ||
      !string(metadata.extra, 65536) ||
      !string(metadata.sequenceId, 4096) ||
      typeof metadata.sequenceSize !== 'number' ||
      !Number.isSafeInteger(metadata.sequenceSize) ||
      typeof metadata.sequenceIndex !== 'number' ||
      !Number.isSafeInteger(metadata.sequenceIndex)
    )
      return false
  }
  return (
    string(value.text, 1024 * 1024) &&
    string(value.format, 50) &&
    FORMATS.has(value.format) &&
    string(value.formatLabel, 128) &&
    string(value.symbologyIdentifier, 32) &&
    string(value.contentType, 128) &&
    typeof value.hasECI === 'boolean' &&
    typeof value.isGS1 === 'boolean' &&
    (value.bytesBase64 === null || base64(value.bytesBase64, 2 * 1024 * 1024)) &&
    (value.bytesECIBase64 === null || base64(value.bytesECIBase64, 2 * 1024 * 1024))
  )
}

function options(value: unknown): value is EncodeOptions {
  return (
    validKeys(value, ['ecc', 'label', 'qrStyle']) &&
    (value.qrStyle === undefined ||
      (typeof value.qrStyle === 'string' && ['classic', 'rounded', 'circle'].includes(value.qrStyle))) &&
    (value.ecc === undefined ||
      (typeof value.ecc === 'string' && ['L', 'M', 'Q', 'H'].includes(value.ecc))) &&
    (value.label === undefined || typeof value.label === 'boolean')
  )
}

export async function originalImageDataUrl(blob: Blob): Promise<string> {
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('Das Originalbild ist grösser als 12 MiB.')
  const { mime } = await inspectImage(blob)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const chunks: string[] = []
  // The chunk size is divisible by three, so padding occurs only at the end.
  for (let i = 0; i < bytes.length; i += 0x6000)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000))))
  return 'data:' + mime + ';base64,' + chunks.join('')
}

async function validateOriginal(value: unknown): Promise<void> {
  if (!string(value, 4 * Math.ceil(MAX_IMAGE_BYTES / 3) + 30)) throw formatError()
  const comma = value.indexOf(',')
  const header = value.slice(0, comma)
  const match = /^data:(image\/(?:png|jpeg|webp));base64$/.exec(header)
  const encoded = value.slice(comma + 1)
  if (!match || !encoded || !base64(encoded, 4 * Math.ceil(MAX_IMAGE_BYTES / 3))) throw formatError()
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  const bytes = new Uint8Array((encoded.length / 4) * 3 - padding)
  let offset = 0
  for (let i = 0; i < encoded.length; i += 0x8000) {
    const part = atob(encoded.slice(i, i + 0x8000))
    for (let j = 0; j < part.length; j++) bytes[offset++] = part.charCodeAt(j)
  }
  const details = await inspectImage(new Blob([bytes], { type: match[1] }))
  if (details.mime !== match[1]) throw formatError()
  // A valid raster header alone does not prove the compressed frame can decode.
  if (typeof Image !== 'undefined') {
    const url = URL.createObjectURL(new Blob([bytes], { type: details.mime }))
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      if (!image.naturalWidth || !image.naturalHeight) throw formatError()
    } catch {
      throw formatError()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

export async function validateRecord(value: unknown): Promise<SavedCode> {
  if (
    !validKeys(value, [
      'id',
      'groupId',
      'name',
      'favorite',
      'category',
      'tags',
      'createdAt',
      'updatedAt',
      'payload',
      'options',
      'source',
      'originalImage',
      'render',
    ]) ||
    !id(value.id) ||
    !id(value.groupId) ||
    !string(value.name, 256) ||
    !value.name.trim() ||
    typeof value.favorite !== 'boolean' ||
    !string(value.category, 128) ||
    !Array.isArray(value.tags) ||
    value.tags.length > 64 ||
    !value.tags.every((tag) => string(tag, 128)) ||
    !isoDate(value.createdAt) ||
    !isoDate(value.updatedAt) ||
    !payload(value.payload) ||
    !options(value.options) ||
    typeof value.source !== 'string' ||
    !['created', 'scanned', 'converted'].includes(value.source)
  )
    throw formatError()
  if (value.render !== undefined) {
    const recipe = value.render
    if (
      value.source !== 'converted' ||
      !validKeys(recipe, ['text', 'format', 'gs1']) ||
      !string(recipe.text, 1024 * 1024) ||
      !recipe.text.length ||
      !string(recipe.format, 50) ||
      !FORMATS.has(recipe.format) ||
      recipe.format === 'unknown' ||
      typeof recipe.gs1 !== 'boolean'
    )
      throw formatError()
  }
  if (value.originalImage !== undefined) await validateOriginal(value.originalImage)
  return value as unknown as SavedCode
}

export async function backupRecords(json: string): Promise<SavedCode[]> {
  if (json.length > MAX_BACKUP_BYTES || new Blob([json]).size > MAX_BACKUP_BYTES)
    throw new Error('Die Sicherung überschreitet 64 MiB.')
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    throw new Error('Diese Datei enthält kein gültiges JSON.')
  }
  if (
    !validKeys(file, ['application', 'version', 'exportedAt', 'codes']) ||
    file.application !== 'CodeDock' ||
    file.version !== 1 ||
    !isoDate(file.exportedAt) ||
    !Array.isArray(file.codes) ||
    file.codes.length > 50000
  )
    throw new Error('Unbekanntes Sicherungsformat oder nicht unterstützte Version.')
  const ids = new Set<string>()
  const codes: SavedCode[] = []
  for (const entry of file.codes) {
    const record = await validateRecord(entry)
    if (ids.has(record.id)) throw new Error('Die Sicherung enthält mehrfach vergebene IDs.')
    ids.add(record.id)
    codes.push(record)
  }
  return codes
}
