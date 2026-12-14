export type Format =
  | 'qr'
  | 'microqr'
  | 'rmqr'
  | 'datamatrix'
  | 'datamatrixrect'
  | 'dmre'
  | 'aztec'
  | 'pdf417'
  | 'code128'
  | 'code39'
  | 'ean13'
  | 'ean8'
  | 'upca'
  | 'itf'
export type Ecc = 'L' | 'M' | 'Q' | 'H'
export type QrStyle = 'classic' | 'rounded' | 'circle'
export interface EncodeOptions {
  qrStyle?: QrStyle
  ecc?: Ecc
  label?: boolean
}
export interface SymbolImage {
  svg: string
  width: number
  height: number
  format: Format
}
export interface Payload {
  text: string
  bytesBase64: string | null
  format: Format | 'unknown'
  formatLabel: string
  symbologyIdentifier: string
  contentType: string
  hasECI: boolean
  bytesECIBase64: string | null
  metadata?: { extra: string; sequenceSize: number; sequenceIndex: number; sequenceId: string }
  isGS1: boolean
}
export interface SavedCode {
  id: string
  groupId: string
  name: string
  favorite: boolean
  category: string
  tags: string[]
  createdAt: string
  updatedAt: string
  payload: Payload
  options: EncodeOptions
  source: 'created' | 'scanned' | 'converted'
  render?: { format: Format; text: string; gs1: boolean }
  originalImage?: string
}
