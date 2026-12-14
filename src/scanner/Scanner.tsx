import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  CircleAlert,
  ChevronDown,
  Clipboard,
  Flashlight,
  ImagePlus,
  SlidersHorizontal,
  LoaderCircle,
  Square,
} from 'lucide-react'
import type { Payload } from '../types'
import { decodeImage, ScanDecoder } from './decode'
import { canvasPixels, frameCanvas } from './image'
import './scanner.css'

export type ScanSource = 'camera' | 'image'
interface Props {
  onResults: (results: Payload[], original?: Blob, source?: ScanSource) => void
  autoStart?: boolean
  initialDeviceId?: string
  onDeviceChange?: (deviceId: string) => void
}
type CameraPhase = 'off' | 'requesting' | 'on'
type LampConstraints = MediaTrackConstraintSet & { torch: boolean }
const stopTracks = (stream?: MediaStream | null) =>
  stream?.getTracks().forEach((track) => track.stop())

function cameraError(error: unknown): string {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Kamerazugriff verweigert. In den Website-Einstellungen erlauben oder ein Bild importieren.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Keine passende Kamera gefunden. Bitte eine Webcam verbinden oder ein Bild importieren.'
    case 'NotReadableError':
    case 'AbortError':
      return 'Die Kamera ist belegt oder wurde getrennt. Andere Kamera-Apps schliessen und erneut versuchen.'
    default:
      return 'Die Kamera konnte nicht gestartet werden. Bitte ein Bild importieren oder erneut versuchen.'
  }
}

export default function Scanner({
  onResults,
  autoStart = false,
  initialDeviceId = '',
  onDeviceChange,
}: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const pendingCamera = useRef(false)
  const decoder = useRef<ScanDecoder | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const generation = useRef(0)
  const importJob = useRef<AbortController | null>(null)
  const importFromPaste = useRef<(image: File) => void>(() => {})
  const keep = useRef(false)
  const latest = useRef(onResults)
  const [phase, setPhase] = useState<CameraPhase>('off')
  const [loadingImage, setLoadingImage] = useState(false)
  const [keepImage, setKeepImage] = useState(false)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selected, setSelected] = useState(initialDeviceId)
  const [hasTorch, setHasTorch] = useState(false)
  const [torch, setTorch] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    latest.current = onResults
  }, [onResults])

  const release = useCallback(() => {
    generation.current++
    pendingCamera.current = false
    clearTimeout(timer.current)
    importJob.current?.abort()
    importJob.current = null
    decoder.current?.stop()
    decoder.current = null
    stopTracks(stream.current)
    stream.current = null
    if (video.current) video.current.srcObject = null
  }, [])

  const reset = useCallback(() => {
    release()
    setPhase('off')
    setHasTorch(false)
    setTorch(false)
    setLoadingImage(false)
    setError('')
  }, [release])

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) reset()
    }
    const onDialog = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('dialog[open]') &&
        (stream.current || pendingCamera.current)
      )
        reset()
    }
    document.addEventListener('focusin', onDialog)
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', reset)
    return () => {
      document.removeEventListener('focusin', onDialog)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', reset)
      release()
    }
  }, [release, reset])

  const publish = (results: Payload[], source: ScanSource, original?: Blob) => {
    // Release tracks and decoder before the result becomes visible.
    reset()
    latest.current(results, original, source)
  }

  const start = async (deviceId: string) => {
    reset()
    latest.current([])
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        window.isSecureContext
          ? 'Dieser Browser stellt keine Kamerafunktion bereit. Bitte ein Bild importieren oder einen Browser mit Kamerazugriff verwenden.'
          : 'Für die Kamera ist ein sicherer Zugang über HTTPS oder localhost erforderlich. Bildimport ist verfügbar.',
      )
      return
    }
    const ticket = generation.current
    pendingCamera.current = true
    setPhase('requesting')
    try {
      const source = deviceId
        ? { deviceId: { exact: deviceId } }
        : { facingMode: { ideal: 'environment' } }
      const captured = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...source, width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      if (ticket !== generation.current || !video.current) {
        stopTracks(captured)
        return
      }
      if (document.hidden || document.querySelector('dialog[open]')) {
        stopTracks(captured)
        reset()
        return
      }
      pendingCamera.current = false
      stream.current = captured
      video.current.srcObject = captured
      await video.current.play()
      if (ticket !== generation.current) return
      const track = captured.getVideoTracks()[0]
      if (!track) throw new DOMException('', 'NotFoundError')
      const capabilities = track.getCapabilities?.() as
        (MediaTrackCapabilities & { torch?: boolean }) | undefined
      setHasTorch(Boolean(capabilities?.torch))
      const activeDeviceId = track.getSettings().deviceId || deviceId
      setSelected(activeDeviceId)
      onDeviceChange?.(activeDeviceId)
      track.addEventListener(
        'ended',
        () => {
          if (ticket === generation.current) {
            reset()
            setError('Die Kamera wurde getrennt. Bitte erneut verbinden.')
          }
        },
        { once: true },
      )
      void navigator.mediaDevices
        .enumerateDevices?.()
        .then((all) => {
          if (ticket === generation.current)
            setDevices(all.filter((device) => device.kind === 'videoinput'))
        })
        .catch(() => {})
      const reader = new ScanDecoder()
      decoder.current = reader
      setPhase('on')
      const nextFrame = async () => {
        if (ticket !== generation.current || !video.current) return
        try {
          if (video.current.readyState >= 2 && video.current.videoWidth > 0) {
            const frame = frameCanvas(
              video.current,
              video.current.videoWidth,
              video.current.videoHeight,
              1600,
            )
            const results = await reader.read(canvasPixels(frame))
            if (ticket !== generation.current) return
            if (results.length) {
              const original = keep.current
                ? await new Promise<Blob | null>((done) => frame.toBlob(done, 'image/png'))
                : null
              if (ticket === generation.current) publish(results, 'camera', original ?? undefined)
              return
            }
          }
          timer.current = setTimeout(() => void nextFrame(), 190)
        } catch (issue) {
          if (ticket === generation.current) {
            reset()
            setError(
              issue instanceof Error ? issue.message : 'Kamerabild konnte nicht gelesen werden.',
            )
          }
        }
      }
      void nextFrame()
    } catch (issue) {
      if (ticket === generation.current) {
        reset()
        if (
          deviceId &&
          issue instanceof DOMException &&
          ['NotFoundError', 'OverconstrainedError'].includes(issue.name)
        ) {
          setSelected('')
          onDeviceChange?.('')
          setError(
            'Die gewählte Kamera ist nicht mehr verfügbar. Mit «Kamera starten» wird die Standardkamera angefragt.',
          )
        } else setError(cameraError(issue))
      }
    }
  }

  const restart = useRef(() => {})
  useEffect(() => {
    restart.current = () => void start(selected)
  })
  useEffect(() => {
    if (!autoStart) return
    // Deferring one task lets React's development remount cancel the first request.
    const scheduled = setTimeout(() => restart.current(), 0)
    return () => clearTimeout(scheduled)
  }, [autoStart])

  const importFile = async (file: Blob) => {
    reset()
    latest.current([])
    const controller = new AbortController()
    importJob.current = controller
    setLoadingImage(true)
    try {
      const results = await decodeImage(file, controller.signal)
      if (controller.signal.aborted) return
      if (results.length) publish(results, 'image', keep.current ? file : undefined)
      else
        setError(
          'Kein lesbarer Code gefunden. Den vollständigen Code mit Rand und guter Schärfe aufnehmen.',
        )
    } catch (issue) {
      if (!controller.signal.aborted)
        setError(
          issue instanceof Error ? issue.message : 'Dieses Bild konnte nicht gelesen werden.',
        )
    } finally {
      if (!controller.signal.aborted) {
        importJob.current = null
        setLoadingImage(false)
      }
    }
  }

  useEffect(() => {
    importFromPaste.current = (image: File) => void importFile(image)
  })

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest('dialog, input, textarea, [contenteditable="true"]'))
      )
        return
      const image = Array.from(event.clipboardData?.files ?? []).find((file) =>
        file.type.startsWith('image/'),
      )
      if (image) {
        event.preventDefault()
        importFromPaste.current(image)
      }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [])

  const fromClipboard = async () => {
    reset()
    latest.current([])
    const ticket = generation.current
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((value) =>
          ['image/png', 'image/jpeg', 'image/webp'].includes(value),
        )
        if (type) {
          const blob = await item.getType(type)
          if (ticket === generation.current) await importFile(blob)
          return
        }
      }
      if (ticket === generation.current)
        setError('Die Zwischenablage enthält kein unterstütztes Bild.')
    } catch {
      if (ticket === generation.current)
        setError('Kein Zugriff auf die Zwischenablage. Bitte das Bild als Datei importieren.')
    }
  }

  const toggleTorch = async () => {
    const ticket = generation.current
    const track = stream.current?.getVideoTracks()[0]
    if (!track) return
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as LampConstraints] })
      if (ticket === generation.current) setTorch(!torch)
    } catch {
      if (ticket === generation.current) setError('Das Kameralicht ist momentan nicht verfügbar.')
    }
  }

  return (
    <section
      className={'scan-workbench scan-import' + (dragging ? ' scan-over' : '')}
      aria-label="Code einlesen"
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) void importFile(file)
      }}
    >
      <div className={'scan-view' + (phase === 'on' ? ' scan-view--live' : '')}>
        <video ref={video} muted playsInline autoPlay aria-label="Livebild der Kamera" />
        <div className="scan-status">
          <span className={phase === 'on' ? 'scan-led active' : 'scan-led'} />
          {phase === 'on'
            ? 'Kamera aktiv'
            : phase === 'requesting'
              ? 'Kamerazugriff'
              : 'Sucher bereit'}
        </div>
        <div className="scan-guide" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <span className="scan-sight" />
        </div>
        {phase === 'on' ? (
          <button type="button" className="scan-stop" onClick={reset}>
            <Square />
            Stoppen
          </button>
        ) : (
          <div className="scan-start">
            {phase === 'requesting' && <span role="status">Kamera im Browser freigeben</span>}
            <button
              type="button"
              onClick={phase === 'requesting' ? reset : () => void start(selected)}
            >
              {phase === 'requesting' ? <LoaderCircle className="scan-spinner" /> : <Camera />}
              {phase === 'requesting' ? 'Abbrechen' : 'Kamera starten'}
            </button>
          </div>
        )}
      </div>
      <div className="scan-import-row">
        <div className="scan-actions">
          <input
            ref={picker}
            type="file"
            aria-label="Barcode-Bild wählen"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void importFile(file)
            }}
          />
          <button type="button" className="scan-file" onClick={() => picker.current?.click()}>
            <ImagePlus />
            Bild importieren
          </button>
          {typeof navigator.clipboard?.read === 'function' && (
            <button
              type="button"
              className="scan-clipboard"
              onClick={() => void fromClipboard()}
              title="Bild aus Zwischenablage"
              aria-label="Bild aus Zwischenablage"
            >
              <Clipboard />
            </button>
          )}
        </div>
        <small>
          PNG, JPEG oder WebP<span> · bis 12 MiB</span>
        </small>
      </div>
      {dragging && (
        <div className="scan-drop-note" role="status">
          <ImagePlus />
          Bild hier ablegen
        </div>
      )}
      {(error || loadingImage) && (
        <p
          className={'scan-feedback' + (error ? ' scan-error' : '')}
          role={error ? 'alert' : 'status'}
        >
          {error ? <CircleAlert /> : <LoaderCircle className="scan-spinner" />}
          {error || 'Bild wird gelesen …'}
        </p>
      )}
      <details className="scan-options">
        <summary>
          <SlidersHorizontal />
          Scan-Optionen
          <ChevronDown />
        </summary>
        <div className="scan-options-body">
          {phase === 'on' && (devices.length > 1 || hasTorch) && (
            <div className="scan-tools">
              {devices.length > 1 && (
                <label>
                  Kamera
                  <select
                    aria-label="Kamera auswählen"
                    value={selected}
                    onChange={(event) => void start(event.target.value)}
                  >
                    {devices.map((device, index) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.label || 'Kamera ' + (index + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {hasTorch && (
                <button type="button" aria-pressed={torch} onClick={() => void toggleTorch()}>
                  <Flashlight />
                  Licht {torch ? 'ausschalten' : 'einschalten'}
                </button>
              )}
            </div>
          )}
          <label className="scan-original">
            <input
              type="checkbox"
              checked={keepImage}
              onChange={(event) => {
                keep.current = event.target.checked
                setKeepImage(keep.current)
              }}
            />
            Originalbild zum späteren Speichern übernehmen
          </label>
        </div>
      </details>
    </section>
  )
}
