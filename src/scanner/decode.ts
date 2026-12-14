import type { Payload } from '../types'
import { imagePixels } from './image'

const decoderError = () =>
  new Error(
    'Der lokale Decoder ist nicht verfügbar. Bitte die Offline-Bereitschaft prüfen und erneut versuchen.',
  )
type Reply = { ok: true; results: Payload[] } | { ok: false }

/** One frame at a time. Stop releases WASM memory and interrupts a pending frame. */
export class ScanDecoder {
  private worker: Worker | null = null
  private cancel: (() => void) | null = null
  private stopped = false

  async read(pixels: ImageData): Promise<Payload[]> {
    if (this.stopped || this.cancel) throw decoderError()
    this.worker ??= new Worker(new URL('./decoder.worker.ts', import.meta.url), { type: 'module' })
    const worker = this.worker
    return new Promise<Payload[]>((resolve, reject) => {
      const timeout = setTimeout(() => this.stop(), 30_000)
      const finish = () => {
        clearTimeout(timeout)
        this.cancel = null
        worker.onmessage = null
        worker.onerror = null
      }
      this.cancel = () => {
        finish()
        reject(decoderError())
      }
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        finish()
        if (data.ok) resolve(data.results)
        else reject(decoderError())
      }
      worker.onerror = () => this.stop()
      try {
        worker.postMessage(pixels, [pixels.data.buffer as ArrayBuffer])
      } catch {
        this.stop()
      }
    })
  }

  stop(): void {
    this.stopped = true
    this.cancel?.()
    this.worker?.terminate()
    this.worker = null
  }
}

export async function decodeImage(image: Blob, signal?: AbortSignal): Promise<Payload[]> {
  const pixels = await imagePixels(image)
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError')
  const decoder = new ScanDecoder()
  const stop = () => decoder.stop()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    return await decoder.read(pixels)
  } finally {
    signal?.removeEventListener('abort', stop)
    decoder.stop()
  }
}
