export const MAX_IMAGE_BYTES = 12 * 1024 * 1024
const maxPixels = 20_000_000
const maxSide = 12_000
type Raster = 'image/png' | 'image/jpeg' | 'image/webp'
export interface ImageInfo {
  mime: Raster
  width: number
  height: number
}

function invalid(): never {
  throw new Error(
    'Dieses Bild ist beschädigt oder sein Format wird nicht unterstützt. Bitte ein PNG, JPEG oder WebP wählen.',
  )
}

function dimensions(mime: Raster, width: number, height: number): ImageInfo {
  if (!width || !height) invalid()
  if (width > maxSide || height > maxSide || width * height > maxPixels) {
    throw new Error(
      'Das Bild ist zu gross. Bitte auf höchstens 20 Megapixel und 12’000 Pixel pro Seite zuschneiden.',
    )
  }
  return { mime, width, height }
}

function jpeg(bytes: Uint8Array, view: DataView): ImageInfo {
  let index = 2
  let frame: ImageInfo | undefined
  let scan = false
  while (index < bytes.length) {
    if (bytes[index++] !== 0xff) invalid()
    while (bytes[index] === 0xff) index++
    const marker = bytes[index++]
    if (marker === 0xd9 && frame && scan) return frame
    if (!marker || marker === 0xd8 || index + 2 > bytes.length) invalid()
    const length = view.getUint16(index)
    if (length < 2 || index + length > bytes.length) invalid()
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 8 || frame) invalid()
      frame = dimensions('image/jpeg', view.getUint16(index + 5), view.getUint16(index + 3))
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xcc].includes(marker)) {
      return invalid()
    }
    index += length
    if (marker === 0xda) {
      if (!frame) invalid()
      scan = true
      // Skip entropy-coded data, byte-stuffed FF and restart markers.
      while (index < bytes.length) {
        const prefix = bytes.indexOf(0xff, index)
        if (prefix < 0) invalid()
        index = prefix + 1
        while (bytes[index] === 0xff) index++
        const next = bytes[index]
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) {
          index++
          continue
        }
        index = prefix
        break
      }
    }
  }
  return invalid()
}

function fourCC(bytes: Uint8Array, index: number): string {
  return String.fromCharCode(...bytes.subarray(index, index + 4))
}

function webp(bytes: Uint8Array, view: DataView): ImageInfo {
  if (view.getUint32(4, true) !== bytes.length - 8) invalid()
  let frame: ImageInfo | undefined
  let canvas: ImageInfo | undefined
  for (let index = 12; index + 8 <= bytes.length;) {
    const length = view.getUint32(index + 4, true)
    const start = index + 8
    if (start + length > bytes.length) invalid()
    const name = fourCC(bytes, index)
    if (name === 'ANIM' || name === 'ANMF')
      throw new Error('Bitte ein Einzelbild des animierten WebP importieren.')
    if (name === 'VP8X') {
      if (length !== 10 || canvas || bytes[start] & 2) invalid()
      const read24 = (offset: number) => view.getUint16(offset, true) + bytes[offset + 2] * 65536 + 1
      canvas = dimensions('image/webp', read24(start + 4), read24(start + 7))
    }
    if (name === 'VP8L') {
      if (length < 5 || frame || bytes[start] !== 0x2f) invalid()
      const bits = view.getUint32(start + 1, true)
      frame = dimensions('image/webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    }
    if (name === 'VP8 ') {
      if (
        length < 10 ||
        frame ||
        bytes[start + 3] !== 0x9d ||
        bytes[start + 4] !== 1 ||
        bytes[start + 5] !== 0x2a
      )
        invalid()
      frame = dimensions(
        'image/webp',
        view.getUint16(start + 6, true) & 0x3fff,
        view.getUint16(start + 8, true) & 0x3fff,
      )
    }
    index = start + length + (length % 2)
  }
  if (!frame || (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))) invalid()
  return frame
}

export async function inspectImage(file: Blob): Promise<ImageInfo> {
  if (!file.size || file.size > MAX_IMAGE_BYTES)
    throw new Error('Bitte eine Bilddatei mit höchstens 12 MiB wählen.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length < 24) return invalid()
  const view = new DataView(bytes.buffer)
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    fourCC(bytes, 12) === 'IHDR'
  ) {
    if (view.getUint32(8) !== 13) invalid()
    const info = dimensions('image/png', view.getUint32(16), view.getUint32(20))
    let hasData = false
    for (let index = 8; index + 12 <= bytes.length;) {
      const length = view.getUint32(index)
      if (index + length + 12 > bytes.length) invalid()
      const name = fourCC(bytes, index + 4)
      if (name === 'acTL') throw new Error('Bitte ein Einzelbild des animierten PNG importieren.')
      if (name === 'IHDR' && index !== 8) invalid()
      if (name === 'IDAT' && length) hasData = true
      if (name === 'IEND' && length === 0 && hasData && index + 12 === bytes.length) return info
      index += length + 12
    }
    return invalid()
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes, view)
  if (fourCC(bytes, 0) === 'RIFF' && fourCC(bytes, 8) === 'WEBP') return webp(bytes, view)
  return invalid()
}

export function frameCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxDimension = maxSide,
): HTMLCanvasElement {
  const factor = Math.min(
    1,
    maxDimension / Math.max(width, height),
    Math.sqrt(6_000_000 / (width * height)),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * factor))
  canvas.height = Math.max(1, Math.round(height * factor))
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw new Error('Der Browser kann das Bild nicht lesen.')
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

export function canvasPixels(canvas: HTMLCanvasElement): ImageData {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Das Kamerabild ist noch nicht verfügbar.')
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

export async function imagePixels(file: Blob): Promise<ImageData> {
  const info = await inspectImage(file)
  const image = new Image()
  const url = URL.createObjectURL(file.slice(0, file.size, info.mime))
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () =>
        reject(new Error('Der Browser konnte das Bild nicht öffnen. Bitte die Datei prüfen.'))
      image.src = url
    })
    dimensions(info.mime, image.naturalWidth, image.naturalHeight)
    return canvasPixels(frameCanvas(image, image.naturalWidth, image.naturalHeight))
  } finally {
    URL.revokeObjectURL(url)
  }
}
