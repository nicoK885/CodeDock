import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import readerWasm from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { readerOptions, resultToPayload } from './payload'

prepareZXingModule({
  overrides: {
    locateFile: () => new URL(readerWasm, self.location.href).href,
    print: () => {},
    printErr: () => {},
  },
})
self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  try {
    const found = await readBarcodes(data, readerOptions)
    self.postMessage({
      ok: true,
      results: found.filter((result) => result.isValid).map(resultToPayload),
    })
  } catch {
    self.postMessage({ ok: false })
  }
}
