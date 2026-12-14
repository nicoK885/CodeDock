import { useState, useEffect, useRef, useId } from 'react'
import {
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  LoaderCircle,
  QrCode,
  Repeat2,
  ScanLine,
} from 'lucide-react'
import { comparePayloads, conversionWarnings, formats, generateFromPayload, toPng } from '../engine'
import { decodeImage } from '../scanner/decode'
import type { Format, Payload, SymbolImage } from '../types'
import { CodeImage, errorText, Inspector, Modal, Preview } from './common'
import './scan-result.css'
import { Advisor, SymbolActions, type SaveAction } from './workbench'

interface CheckedSymbol {
  symbol: SymbolImage
  decoded: Payload
  report: ReturnType<typeof comparePayloads>
}

async function checkSymbol(
  payload: Payload,
  target: Format,
  original?: SymbolImage,
  signal?: AbortSignal,
): Promise<CheckedSymbol> {
  let baseline = payload
  if (original) {
    const matches = await decodeImage(await toPng(original), signal)
    if (matches.length !== 1)
      throw Error('Das ursprüngliche Symbol liess sich nicht eindeutig lesen.')
    baseline = matches[0]
  }
  const symbol = generateFromPayload(target, payload)
  const matches = await decodeImage(await toPng(symbol), signal)
  if (matches.length !== 1)
    throw Error('Die unabhängige Prüfung konnte kein eindeutiges Symbol lesen.')
  const decoded = matches[0]
  return { symbol, decoded, report: comparePayloads(baseline, decoded) }
}

export function Conversion({
  payload,
  groupId,
  onSave,
  originalSymbol,
}: {
  payload: Payload
  groupId: string
  onSave: SaveAction
  originalSymbol?: SymbolImage
}) {
  const [target, setTarget] = useState<Format>('qr'),
    [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CheckedSymbol | null>(null),
    [problem, setProblem] = useState('')
  const warnings = conversionWarnings(payload, target)
  async function convert() {
    setBusy(true)
    setResult(null)
    setProblem('')
    try {
      setResult(await checkSymbol(payload, target, originalSymbol))
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="conversion">
      <summary>
        <Repeat2 />
        Format umwandeln
        <ChevronRight />
      </summary>
      <p className="muted">
        CodeDock erzeugt ein Symbol aus dem angezeigten Text und liest es erneut. Eine Annahme durch
        Händler oder Aussteller lässt sich damit nicht prüfen.
      </p>
      <label htmlFor={'target-' + groupId}>Zielformat</label>
      <select
        disabled={busy}
        id={'target-' + groupId}
        value={target}
        onChange={(e) => {
          setTarget(e.target.value as Format)
          setAccepted(false)
          setResult(null)
          setProblem('')
        }}
      >
        {Object.entries(formats).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <Advisor
        text={payload.text}
        original={payload.format}
        onPick={(f) => {
          if (!busy) {
            setTarget(f)
            setAccepted(false)
            setResult(null)
            setProblem('')
          }
        }}
      />
      {!!warnings.length && (
        <div className="notice">
          <ul>
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <label className="check">
            <input
              disabled={busy}
              type="checkbox"
              checked={accepted}
              onChange={(e) => {
                setAccepted(e.target.checked)
                setResult(null)
              }}
            />
            Mit diesen Einschränkungen umwandeln
          </label>
        </div>
      )}
      <button
        className="btn primary"
        onClick={convert}
        disabled={busy || (warnings.length > 0 && !accepted)}
      >
        <Repeat2 />
        {busy ? 'Prüfung läuft …' : 'Erzeugen und prüfen'}
      </button>
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
      {result && (
        <div className="conversion-result">
          <div
            role="status"
            className={result.report.status === 'verified' ? 'notice success' : 'notice'}
          >
            <b>
              {
                {
                  verified: 'Nutzdaten verifiziert',
                  differs: 'Nutzdaten weichen ab',
                  unverified: 'Nur teilweise prüfbar',
                }[result.report.status]
              }
            </b>
            <p>{result.report.detail}</p>
          </div>
          <Preview symbol={result.symbol} title="Erzeugte Variante" />
          <SymbolActions
            symbol={result.symbol}
            onSave={() =>
              onSave({
                payload: result.decoded,
                groupId,
                source: 'converted',
                options: {},
                render: { format: target, text: payload.text, gs1: result.decoded.isGS1 },
              })
            }
          />
        </div>
      )}
    </details>
  )
}
export interface ScanResult {
  payload: Payload
  groupId: string
  original?: Blob
}
function QrPresentation({ payload, onClose }: { payload: Payload; onClose: () => void }) {
  const [checked, setChecked] = useState<CheckedSymbol | null>(null)
  const [problem, setProblem] = useState('')
  const [accepted, setAccepted] = useState(false)
  useEffect(() => {
    const job = new AbortController()
    void checkSymbol(payload, 'qr', undefined, job.signal).then(
      (result) => {
        if (!job.signal.aborted) setChecked(result)
      },
      (issue) => {
        if (!job.signal.aborted) setProblem(errorText(issue))
      },
    )
    return () => job.abort()
  }, [payload])
  const show = checked && (checked.report.status === 'verified' || accepted)
  return (
    <Modal title="Als QR zeigen" onClose={onClose} large={Boolean(show)}>
      {show ? (
        <>
          <div className="full-stage">
            <CodeImage symbol={checked.symbol} />
          </div>
          {accepted && (
            <p className="scan-qr-caption">
              Textvariante · Originaldaten nicht vollständig bestätigt
            </p>
          )}
        </>
      ) : problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : checked ? (
        <div className="scan-qr-warning">
          <h3>
            {checked.report.status === 'differs'
              ? 'Die Nutzdaten weichen ab'
              : 'Nicht vollständig prüfbar'}
          </h3>
          <p>{checked.report.detail}</p>
          {conversionWarnings(payload, 'qr').length > 0 && (
            <ul>
              {conversionWarnings(payload, 'qr').map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          <button className="btn" type="button" onClick={() => setAccepted(true)}>
            Textvariante trotzdem zeigen
          </button>
        </div>
      ) : (
        <p className="scan-qr-progress" role="status">
          <LoaderCircle className="scan-spinner" />
          QR-Code wird geprüft …
        </p>
      )}
    </Modal>
  )
}

interface ResultContentProps {
  item: ScanResult
  index: number
  total: number
  onPage: (index: number) => void
  onNext: () => void
  onSave: SaveAction
}

function ResultContent({ item, index, total, onPage, onNext, onSave }: ResultContentProps) {
  const { payload, groupId, original } = item
  const heading = useRef<HTMLHeadingElement>(null)
  const detailsId = useId()
  const [more, setMore] = useState(false)
  const [qr, setQr] = useState(false)
  const [copy, setCopy] = useState<'idle' | 'done' | 'denied'>('idle')
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const bytes = payload.bytesBase64 !== null ? atob(payload.bytesBase64).length : null
  const chars = Array.from(payload.text).length
  async function copyText() {
    try {
      await navigator.clipboard.writeText(payload.text)
      setCopy('done')
    } catch {
      setCopy('denied')
    }
  }
  return (
    <article className="result scan-slip">
      <header className="scan-slip-head">
        <div className="scan-slip-kind">
          <span className="scan-done-icon" aria-hidden="true">
            <Check />
          </span>
          <h2 tabIndex={-1} ref={heading} aria-label={'Gelesene Codes · ' + payload.formatLabel}>
            {payload.formatLabel}
          </h2>
        </div>
        {total > 1 && (
          <div className="scan-pager" aria-label="Erkannte Codes">
            <button
              type="button"
              aria-label="Vorheriger Code"
              disabled={index === 0}
              onClick={() => onPage(index - 1)}
            >
              <ChevronLeft />
            </button>
            <span aria-live="polite">
              {index + 1} / {total}
            </span>
            <button
              type="button"
              aria-label="Weiterer Code"
              disabled={index + 1 === total}
              onClick={() => onPage(index + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </header>
      <pre className="payload-text" tabIndex={0} aria-label="Gelesener Inhalt" dir="auto">
        {payload.text}
      </pre>
      {!payload.text && (
        <p className="scan-empty-text">Der Code enthält keine darstellbaren Textzeichen.</p>
      )}
      <p className="scan-slip-count">
        {chars} Zeichen
        {bytes !== null && (
          <>
            {' '}
            <span>·</span> {bytes} Bytes
          </>
        )}
      </p>
      <div className="scan-result-actions">
        <button type="button" className="scan-action-primary" onClick={() => void copyText()}>
          {copy === 'done' ? <Check /> : <Copy />}
          {copy === 'done' ? 'Kopiert' : 'Kopieren'}
        </button>
        <button type="button" onClick={onNext}>
          <ScanLine />
          Nächster Scan
        </button>
        <button type="button" onClick={() => setQr(true)}>
          <QrCode />
          Als QR zeigen
        </button>
        <button
          type="button"
          aria-expanded={more}
          aria-controls={detailsId}
          onClick={() => setMore(!more)}
        >
          <Ellipsis />
          Mehr
        </button>
      </div>
      {copy === 'denied' && (
        <p className="scan-copy-error" role="status">
          Kopieren gesperrt. Markiere den Inhalt und kopiere ihn manuell.
        </p>
      )}
      <div className="scan-result-more" id={detailsId} hidden={!more}>
        {more && (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => onSave({ payload, groupId, original, source: 'scanned', options: {} })}
            >
              <BookmarkPlus />
              Speichern
            </button>
            <Inspector payload={payload} />
            <Conversion payload={payload} groupId={groupId} onSave={onSave} />
          </>
        )}
      </div>
      {qr && <QrPresentation payload={payload} onClose={() => setQr(false)} />}
    </article>
  )
}

export function Results({
  items,
  onSave,
  onNext,
}: {
  items: ScanResult[]
  onSave: SaveAction
  onNext: () => void
}) {
  const [page, setPage] = useState(0)
  if (!items.length) return null
  const index = Math.min(page, items.length - 1)
  const item = items[index]
  return (
    <section className="scan-results" aria-label="Scanergebnis">
      <ResultContent
        key={item.groupId + '-' + index}
        item={item}
        index={index}
        total={items.length}
        onPage={setPage}
        onNext={onNext}
        onSave={onSave}
      />
    </section>
  )
}
