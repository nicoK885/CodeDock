import { useMemo, useState, useId, useDeferredValue, useEffect } from 'react'
import {
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  FileImage,
  FileCode2,
  SlidersHorizontal,
  Download,
  TextCursorInput,
  Maximize2,
} from 'lucide-react'
import type { EncodeOptions, Format, Payload, SavedCode, SymbolImage } from '../types'
import { advise, formats, generate, purposes, textPayload, toPng, type Purpose } from '../engine'
import { Counts, download, errorText, ExactText, CodeImage, Modal } from './common'
import { fieldSpecs, templateNames, templatePayload, type Fields, type Template } from './templates'
import './create.css'

export interface Draft {
  payload: Payload
  source: SavedCode['source']
  options: EncodeOptions
  groupId?: string
  original?: Blob
  render?: SavedCode['render']
}
export type SaveAction = (draft: Draft) => void
export function FormatSelect({
  value,
  onChange,
  id = 'barcode-format',
}: {
  value: Format
  onChange: (f: Format) => void
  id?: string
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as Format)}>
      {Object.entries(formats).map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  )
}
export function SymbolActions({
  symbol,
  onSave,
  onFull,
}: {
  symbol?: SymbolImage
  onSave?: () => void
  onFull?: () => void
}) {
  const [problem, setProblem] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const exportId = useId()
  async function exportSymbol(extension: 'png' | 'svg') {
    if (!symbol) return
    try {
      const file =
        extension === 'png'
          ? await toPng(symbol)
          : new Blob([symbol.svg], { type: 'image/svg+xml' })
      download(file, 'CodeDock-' + symbol.format + '.' + extension)
      setProblem('')
    } catch (error) {
      setProblem(errorText(error))
    }
  }
  const exportButtons = (
    <>
      <button className="btn" onClick={() => exportSymbol('png')}>
        <FileImage />
        PNG
      </button>
      <button className="btn" onClick={() => exportSymbol('svg')}>
        <FileCode2 />
        SVG
      </button>
    </>
  )
  return (
    <div className="symbol-actions">
      <div className="actions">
        {onFull && (
          <button className="btn primary" disabled={!symbol} onClick={onFull}>
            <Maximize2 />
            Vollbild
          </button>
        )}
        {onSave && (
          <button className={onFull ? 'btn' : 'btn primary'} disabled={!symbol} onClick={onSave}>
            <BookmarkPlus />
            Speichern
          </button>
        )}
        {onFull ? (
          <button
            className="btn"
            disabled={!symbol}
            aria-expanded={!!symbol && exportOpen}
            aria-controls={exportId}
            onClick={() => setExportOpen(!exportOpen)}
          >
            <Download />
            Exportieren
          </button>
        ) : (
          exportButtons
        )}
      </div>
      {onFull && symbol && exportOpen && (
        <div id={exportId} className="create-export-choices" role="group" aria-label="Exportformat">
          {exportButtons}
        </div>
      )}
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
    </div>
  )
}
function build(
  format: Format,
  text: string,
  options: EncodeOptions,
): { symbol?: SymbolImage; problem?: string } {
  if (!text) return {}
  try {
    return { symbol: generate(format, text, options) }
  } catch (e) {
    return { problem: errorText(e) }
  }
}
export function Advisor({
  text,
  onPick,
  original,
}: {
  text: string
  onPick: (f: Format) => void
  original?: Format | 'unknown'
}) {
  const id = useId()
  const [purpose, setPurpose] = useState<Purpose>('phone')
  const [open, setOpen] = useState(false)
  const choices = useMemo(
    () => (open && text ? advise(purpose, text, original) : []),
    [purpose, text, open, original],
  )
  return (
    <details className="advisor" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <SlidersHorizontal /> Formatberater <ChevronDown />
      </summary>
      <label htmlFor={id}>Verwendungszweck</label>
      <select id={id} value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}>
        {Object.entries(purposes)
          .filter(([key]) => key !== 'original' || original)
          .map(([key, value]) => (
            <option key={key} value={key}>
              {value}
            </option>
          ))}
      </select>
      {choices.map((c) => (
        <button className="suggestion" key={c.format} onClick={() => onPick(c.format)}>
          <span>
            <b>{formats[c.format]}</b>
            <small>{c.reason}</small>
          </span>
          <ArrowRight />
        </button>
      ))}
      {!choices.length && (
        <p className="muted">
          {text
            ? 'Für diesen Inhalt und Zweck ist kein geprüftes Format verfügbar.'
            : 'Gib zuerst deinen Inhalt ein.'}
        </p>
      )}
    </details>
  )
}
export function Create({ onSave }: { onSave: SaveAction }) {
  const [format, setFormat] = useState<Format>('qr'),
    [template, setTemplate] = useState<Template>('text'),
    [fields, setFields] = useState<Fields>({})
  const [options, setOptions] = useState<EncodeOptions>({ ecc: 'M', label: false })
  const update = (key: string, value: string) => setFields((prev) => ({ ...prev, [key]: value }))
  let current = '',
    inputError = ''
  try {
    current = templatePayload(template, fields)
  } catch (e) {
    inputError = errorText(e)
  }
  const text = useDeferredValue(current)
  const result = useMemo(() => build(format, text, options), [format, text, options])
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [full, setFull] = useState(false)
  const [limitedHeight, setLimitedHeight] = useState(false)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    const viewport = window.visualViewport
    function resize() {
      const available = viewport?.height ?? window.innerHeight
      setLimitedHeight(
        window.innerHeight <= 670 || (available < 600 && window.innerHeight - available > 120),
      )
    }
    resize()
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
    }
  }, [])
  const optionsId = useId()
  const pending = text !== current
  const problem = inputError || (!pending ? result.problem : undefined)
  const symbol = !pending && !inputError ? result.symbol : undefined
  return (
    <div
      className={
        'create-workspace' +
        (template === 'text' && !optionsOpen && editing && limitedHeight ? ' is-compact' : '')
      }
    >
      <div
        className="create-editor"
        onFocus={() => setEditing(true)}
        onBlur={(e) => {
            // Safari may blur the field before the pending button tap fires,
            // with no next focus target. Keep the controls in the same place.
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setEditing(false)
        }}
      >
        <div className="create-field-head">
          {template === 'text' ? (
            <label htmlFor="payload">Text oder Zahlen</label>
          ) : (
            <h2>{templateNames[template]}</h2>
          )}
          <button
            className="create-options-trigger"
            aria-expanded={optionsOpen}
            aria-controls={optionsId}
            onClick={() => setOptionsOpen(!optionsOpen)}
          >
            <SlidersHorizontal />
            Optionen
          </button>
        </div>
        {template === 'text' ? (
          <ExactText
            id="payload"
            value={fields.text || ''}
            onChange={(v) => update('text', v)}
            placeholder="Text eingeben oder einfügen …"
          />
        ) : (
          fieldSpecs[template].map(([key, label, placeholder]) => {
            if (key === 'password' && fields.auth === 'nopass') return null
            if (key === 'hidden')
              return (
                <label className="check" key={key}>
                  <input
                    type="checkbox"
                    checked={fields.hidden === 'yes'}
                    onChange={(e) => update(key, e.target.checked ? 'yes' : '')}
                  />
                  {label}
                </label>
              )
            return (
              <div key={key}>
                <label htmlFor={'field-' + key}>{label}</label>
                {key === 'auth' ? (
                  <select
                    id={'field-' + key}
                    value={fields.auth || 'WPA'}
                    onChange={(e) => update(key, e.target.value)}
                  >
                    <option value="WPA">WPA / WPA2</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">Offen</option>
                  </select>
                ) : key === 'body' ? (
                  <ExactText
                    id={'field-' + key}
                    value={fields[key] || ''}
                    onChange={(v) => update(key, v)}
                  />
                ) : (
                  <input
                    id={'field-' + key}
                    autoComplete="off"
                    type={key === 'password' ? 'password' : 'text'}
                    value={fields[key] || ''}
                    onChange={(e) => update(key, e.target.value)}
                    placeholder={placeholder}
                  />
                )}
              </div>
            )
          })
        )}
        <Counts
          text={current}
          {...((format === 'microqr' || format === 'code128') && symbol
            ? { bytes: current.length, label: 'ISO-8859-1' }
            : {})}
        />
        {template !== 'text' && current && (
          <details className="inspector">
            <summary>Formatierten Inhalt ansehen</summary>
            <pre>{current}</pre>
          </details>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        {format === 'upca' && (
          <p className="notice">
            Der Leser gibt UPC-A als GTIN-13 mit einer zusätzlichen führenden Null aus.
          </p>
        )}
        {format === 'itf' && current.length === 2 && (
          <p className="notice">
            Der lokale Leser kann zweistellige ITF-Symbole in den Tests nicht erkennen.
          </p>
        )}
        <SymbolActions
          symbol={symbol}
          onFull={() => setFull(true)}
          onSave={() =>
            onSave({ payload: textPayload(format, current), source: 'created', options })
          }
        />
        <div id={optionsId} className="create-options" hidden={!optionsOpen}>
          <div className="field-row">
            <div>
              <label htmlFor="barcode-format">Codeformat</label>
              <FormatSelect value={format} onChange={setFormat} />
            </div>
            <div>
              <label htmlFor="template">Vorlage</label>
              <select
                id="template"
                value={template}
                onChange={(e) => setTemplate(e.target.value as Template)}
              >
                {Object.entries(templateNames).map(([key, value]) => (
                  <option value={key} key={key}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {format === 'qr' && (
            <>
              <label htmlFor="qr-style">QR-Design</label>
              <select className="qr-style-select" id="qr-style" value={options.qrStyle ?? 'classic'}
                onChange={(e) => setOptions({ ...options, qrStyle: e.target.value as EncodeOptions['qrStyle'] })}>
                <option value="classic">Klassisch</option>
                <option value="rounded">Abgerundete Module</option>
                <option value="circle">Rund · Badge</option>
              </select>
              <p className="qr-style-hint">{options.qrStyle === 'rounded' ? 'Stilisierter QR-Code. Vor dem Einsatz mit dem Zielscanner testen.' : options.qrStyle === 'circle' ? 'Kreisform mit unverändertem QR-Kern. Vor dem Einsatz testen.' : 'Standardformat für maximale Kompatibilität.'}</p>
              <label htmlFor="ecc">QR-Fehlerkorrektur</label>
              <select
                id="ecc"
                value={options.ecc}
                onChange={(e) =>
                  setOptions({ ...options, ecc: e.target.value as EncodeOptions['ecc'] })
                }
              >
                <option value="L">L · niedrig</option>
                <option value="M">M · mittel</option>
                <option value="Q">Q · erhöht</option>
                <option value="H">H · hoch</option>
              </select>
            </>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={!!options.label}
              onChange={(e) => setOptions({ ...options, label: e.target.checked })}
            />
            Lesbare Beschriftung anzeigen
          </label>
          {optionsOpen && <Advisor text={text} onPick={setFormat} />}
        </div>
      </div>
      <section className="create-proof" aria-label="Code-Vorschau">
        <div className="create-proof-head">
          <h2>Vorschau</h2>
          <span>{formats[format]}</span>
        </div>
        <div className="create-print-stage" aria-busy={pending}>
          <div
            className={
              'create-print-sheet' +
              (!symbol ? ' is-empty' : symbol.width > symbol.height * 1.5 ? ' is-wide' : '') +
              (symbol && format === 'qr' && options.qrStyle === 'circle' && !options.label ? ' is-circle' : '')
            }
          >
            {symbol ? (
              <CodeImage symbol={symbol} />
            ) : (
              <div className="create-empty">
                <TextCursorInput aria-hidden="true" />
                <span>
                  {problem
                    ? 'Inhalt prüfen'
                    : pending
                      ? 'Wird erstellt …'
                      : 'Dein Code erscheint hier'}
                </span>
              </div>
            )}
          </div>
        </div>
      </section>
      {full && symbol && (
        <Modal title="Code im Vollbild" large onClose={() => setFull(false)}>
          <div className="full-stage">
            <CodeImage symbol={symbol} />
          </div>
        </Modal>
      )}
    </div>
  )
}
