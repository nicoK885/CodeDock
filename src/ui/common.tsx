import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, X, Maximize2, ScanLine } from 'lucide-react'
import type { Payload, SymbolImage } from '../types'
import { applyTextareaChange, textareaOffsets } from './text'
import { eciDescription } from './eci'
import { payloadHex } from '../engine'

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Die Aktion konnte nicht abgeschlossen werden.'
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function Modal({
  title,
  children,
  onClose,
  large = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  large?: boolean
}) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const last = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (last instanceof HTMLElement) last.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      aria-labelledby={titleId}
      ref={ref}
      className={large ? 'modal presentation' : 'modal'}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section>
        <div className="modal-top">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schliessen">
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
export function CodeImage({ symbol, className = '' }: { symbol: SymbolImage; className?: string }) {
  const [asset, setAsset] = useState<{ symbol: SymbolImage; url: string } | null>(null)
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([symbol.svg], { type: 'image/svg+xml' }))
    setAsset({ symbol, url })
    return () => URL.revokeObjectURL(url)
  }, [symbol])
  return asset?.symbol === symbol ? (
    <img
      className={'code-image ' + className}
      src={asset.url}
      width={symbol.width}
      height={symbol.height}
      alt="Erzeugtes Code-Symbol"
    />
  ) : null
}
export function Preview({
  symbol,
  problem,
  title = 'Vorschau',
}: {
  symbol?: SymbolImage
  problem?: string
  title?: string
}) {
  const [full, setFull] = useState(false)
  return (
    <div className="preview">
      <div className="panel-head">
        <h2>{title}</h2>
        <button
          disabled={!symbol}
          className="icon-btn"
          aria-label="Vollbild"
          onClick={() => setFull(true)}
        >
          <Maximize2 />
        </button>
      </div>
      <div className="preview-stage">
        {symbol ? (
          <CodeImage symbol={symbol} />
        ) : (
          <div className="empty-preview">
            <ScanLine />
            <span>{problem ? 'Vorschau nicht verfügbar' : 'Dein Code erscheint hier'}</span>
          </div>
        )}
      </div>
      {full && symbol && (
        <Modal large title="Code im Vollbild" onClose={() => setFull(false)}>
          <div className="full-stage">
            <CodeImage symbol={symbol} />
          </div>
        </Modal>
      )}
    </div>
  )
}
export function ExactText({
  value,
  onChange,
  id,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  id: string
  placeholder?: string
}) {
  return (
    <textarea
      id={id}
      value={value}
      onChange={(e) => onChange(applyTextareaChange(value, e.target.value))}
      placeholder={placeholder}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onPaste={(e) => {
        const pasted = e.clipboardData.getData('text/plain')
        if (!pasted) return
        e.preventDefault()
        const area = e.currentTarget
        const offsets = textareaOffsets(value)
        const start = area.selectionStart
        onChange(value.slice(0, offsets[start]) + pasted + value.slice(offsets[area.selectionEnd]))
        requestAnimationFrame(() => {
          const pos = start + pasted.replace(/\r\n/g, '\n').length
          area.setSelectionRange(pos, pos)
        })
      }}
    />
  )
}
export function CopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState('')
  useEffect(() => setStatus(''), [text])
  return (
    <>
      <button
        className="btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            setStatus('Kopiert')
          } catch {
            setStatus('Kopieren gesperrt. Markiere den Inhalt und kopiere ihn manuell.')
          }
        }}
      >
        {status === 'Kopiert' ? <Check /> : <Copy />}
        {status === 'Kopiert' ? status : 'Text kopieren'}
      </button>
      {status && status !== 'Kopiert' && <p role="status">{status}</p>}
    </>
  )
}
export function Inspector({ payload: p, created = false }: { payload: Payload; created?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="inspector" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Technische Details</summary>
      {open && (
        <dl>
          <dt>{created ? 'Erzeugtes Format' : 'Erkanntes Format'}</dt>
          <dd>{p.formatLabel}</dd>
          <dt>Symbologie-ID</dt>
          <dd>{p.symbologyIdentifier || 'Nicht angegeben'}</dd>
          <dt>Inhaltstyp</dt>
          <dd>{p.contentType || 'Unbekannt'}</dd>
          <dt>GS1 / FNC1</dt>
          <dd>{p.isGS1 ? 'GS1 erkannt' : 'Kein GS1 gemeldet'}</dd>
          <dt>Zeichencodierung</dt>
          <dd>{eciDescription(p, created)}</dd>
          <dt>{created ? 'Eingabebytes' : 'Rohbytes'} · Hex</dt>
          <dd>{payloadHex(p) ?? 'Nicht verfügbar'}</dd>
          <dt>{created ? 'Eingabebytes' : 'Rohbytes'} · Base64</dt>
          <dd>{p.bytesBase64 ?? 'Nicht verfügbar'}</dd>
          {p.bytesECIBase64 && (
            <>
              <dt>ECI-Datenstrom · Base64</dt>
              <dd>{p.bytesECIBase64}</dd>
            </>
          )}
          {p.metadata && (
            <>
              <dt>Decoder-Metadaten</dt>
              <dd>{JSON.stringify(p.metadata, null, 2)}</dd>
            </>
          )}
          <dt>Text mit Steuerzeichen</dt>
          <dd>{JSON.stringify(p.text)}</dd>
        </dl>
      )}
    </details>
  )
}
export function Counts({
  text,
  bytes,
  label = 'UTF-8',
}: {
  text: string
  bytes?: number
  label?: string
}) {
  return (
    <span className="mono counts">
      {Array.from(text).length} Zeichen <span>·</span> {bytes ?? new TextEncoder().encode(text).length}{' '}
      Bytes · {label}
    </span>
  )
}
