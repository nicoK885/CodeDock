import { useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bookmark,
  Check,
  ChevronRight,
  FolderOpen,
  Pencil,
  Search,
  Star,
  Trash2,
} from 'lucide-react'
import {
  clearCodes,
  deleteCode,
  exportBackup,
  importBackup,
  MAX_BACKUP_BYTES,
  originalImageDataUrl,
  putCode,
} from '../storage'
import { comparePayloads, formats, generate, generateFromPayload, textPayload, toPng } from '../engine'
import { decodeImage } from '../scanner/decode'
import type { SavedCode, SymbolImage } from '../types'
import { CopyButton, download, errorText, ExactText, Inspector, Modal, Preview } from './common'
import { Conversion } from './results'
import { FormatSelect, SymbolActions, type Draft, type SaveAction } from './workbench'

export function SaveDialog({
  draft,
  existing,
  onClose,
  onDone,
}: {
  draft: Draft
  existing?: SavedCode
  onClose: () => void
  onDone: () => void
}) {
  const [name, setName] = useState(existing?.name ?? ''),
    [category, setCategory] = useState(existing?.category ?? ''),
    [tags, setTags] = useState(existing?.tags.join(', ') ?? ''),
    [favorite, setFavorite] = useState(existing?.favorite ?? false),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('')
  const [editedFormat, setEditedFormat] = useState(
    draft.payload.format === 'unknown' ? 'qr' : draft.payload.format,
  )
  const [editedText, setEditedText] = useState(draft.payload.text)
  const editContent = existing?.source === 'created'
  return (
    <Modal
      title={existing ? 'Eintrag bearbeiten' : 'In Sammlung speichern'}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setProblem('')
          try {
            const id = existing?.id ?? crypto.randomUUID(),
              now = new Date().toISOString()
            const image = draft.original
              ? await originalImageDataUrl(draft.original)
              : existing?.originalImage
            let payload = draft.payload
            if (
              editContent &&
              (editedFormat !== draft.payload.format || editedText !== draft.payload.text)
            ) {
              generate(editedFormat, editedText, draft.options)
              payload = textPayload(editedFormat, editedText)
            }
            await putCode({
              id,
              groupId: existing?.groupId ?? draft.groupId ?? id,
              name: name.trim(),
              category: category.trim(),
              favorite,
              tags: [
                ...new Set(
                  tags
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                ),
              ],
              createdAt: existing?.createdAt ?? now,
              updatedAt: now,
              payload,
              options: draft.options,
              source: draft.source,
              ...(draft.render ? { render: draft.render } : {}),
              ...(image ? { originalImage: image } : {}),
            })
            onDone()
          } catch (e) {
            setProblem(errorText(e))
            setBusy(false)
          }
        }}
      >
        <label htmlFor="record-name">Name</label>
        <input
          autoFocus
          required
          id="record-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="z. B. Gast-WLAN"
        />
        <details className="inspector">
          <summary>Einordnen</summary>
          <label htmlFor="record-category">Kategorie</label>
          <input
            id="record-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Optional"
          />
          <label htmlFor="record-tags">Tags</label>
          <input
            id="record-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Mit Kommas trennen"
          />
          <label className="check">
            <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
            Als Favorit markieren
          </label>
        </details>
        {editContent && (
          <details className="inspector">
            <summary>Code-Inhalt bearbeiten</summary>
            <label htmlFor="edit-format">Codeformat</label>
            <FormatSelect value={editedFormat} onChange={setEditedFormat} id="edit-format" />
            <label htmlFor="edit-content">Gespeicherter Inhalt</label>
            <ExactText id="edit-content" value={editedText} onChange={setEditedText} />
          </details>
        )}
        {draft.original && <p className="notice">Das ausgewählte Originalbild wird mitgespeichert.</p>}
        {problem && (
          <p role="alert" className="error">
            {problem}
          </p>
        )}
        <button className="btn primary" disabled={busy || !name.trim()}>
          <Check />
          {busy ? 'Wird gespeichert …' : 'Speichern'}
        </button>
      </form>
    </Modal>
  )
}
function SavedDetail({
  code,
  onSave,
  onEdit,
  onClose,
}: {
  code: SavedCode
  onSave: SaveAction
  onEdit: () => void
  onClose: () => void
}) {
  const [showOriginal, setShowOriginal] = useState(false)
  const [checked, setChecked] = useState<SymbolImage | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  const created = useMemo(() => {
    if (code.source === 'created' && code.payload.format !== 'unknown')
      try {
        return generate(code.payload.format, code.payload.text, code.options)
      } catch {
        /* Data from an older build may no longer render. */
      }
    return null
  }, [code])
  async function reproduce() {
    setBusy(true)
    setMessage('')
    try {
      const format = code.render?.format ?? code.payload.format
      if (format === 'unknown') throw Error('Dieses Format lässt sich nicht neu erzeugen.')
      const symbol =
        code.render && !code.render.gs1
          ? generate(format, code.render.text, code.options)
          : generateFromPayload(format, code.payload, code.options)
      const decoded = await decodeImage(await toPng(symbol))
      if (decoded.length !== 1 || comparePayloads(code.payload, decoded[0]).status !== 'verified')
        throw Error(
          'Das Symbol lässt sich aus dem Lesetext nicht verifiziert wiederherstellen. Über «Format umwandeln» kannst du eine neue Variante prüfen.',
        )
      setChecked(symbol)
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const symbol = created || checked
  return (
    <Modal title={code.name} onClose={onClose}>
      <p className="muted">
        {code.render ? formats[code.render.format] : code.payload.formatLabel} ·{' '}
        {code.category || 'Ohne Kategorie'}
        {code.tags.length ? ' · ' + code.tags.join(', ') : ''}
      </p>
      {code.originalImage && (
        <details className="inspector">
          <summary>Gespeichertes Originalbild</summary>
          <img className="original" src={code.originalImage} alt="Gespeichertes Original" />
          <button className="btn" onClick={() => setShowOriginal(true)}>
            Originalbild im Vollbild
          </button>
        </details>
      )}
      {showOriginal && code.originalImage && (
        <Modal large title="Originalbild" onClose={() => setShowOriginal(false)}>
          <div className="full-stage">
            <img src={code.originalImage} alt="Gespeichertes Original im Vollbild" />
          </div>
        </Modal>
      )}
      {symbol ? (
        <>
          <Preview symbol={symbol} />
          <SymbolActions symbol={symbol} />
        </>
      ) : (
        <button className="btn" onClick={reproduce} disabled={busy}>
          {busy ? 'Prüfung läuft …' : 'Symbol rekonstruieren und prüfen'}
        </button>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <pre className="payload-text">{code.payload.text}</pre>
      <div className="actions">
        <CopyButton text={code.payload.text} />
        <button className="btn" onClick={onEdit}>
          <Pencil />
          Bearbeiten
        </button>
      </div>
      <Inspector payload={code.payload} created={code.source === 'created'} />
      <Conversion
        payload={code.payload}
        groupId={code.groupId}
        onSave={onSave}
        originalSymbol={created ?? undefined}
      />
    </Modal>
  )
}
export function Collection({
  codes,
  refresh,
  onSave,
  onEdit,
  notify,
  loading,
}: {
  codes: SavedCode[]
  refresh: () => Promise<void>
  onSave: SaveAction
  onEdit: (code: SavedCode) => void
  notify: (text: string) => void
  loading: boolean
}) {
  const [query, setQuery] = useState(''),
    [onlyFav, setOnlyFav] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [remove, setRemove] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const groups = new Map<string, SavedCode[]>()
  for (const code of codes) {
    if (onlyFav && !code.favorite) continue
    const haystack = [
      code.name,
      code.category,
      ...code.tags,
      code.payload.formatLabel,
      code.payload.text,
    ]
      .join(' ')
      .toLocaleLowerCase('de-CH')
    if (!haystack.includes(query.toLocaleLowerCase('de-CH'))) continue
    groups.set(code.groupId, [...(groups.get(code.groupId) || []), code])
  }
  const open = codes.find((c) => c.id === selected)
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await action()
      await refresh()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {codes.length > 0 && (
        <div className="collection-tools">
          <label className="searchbox">
            <Search />
            <input
              aria-label="Sammlung durchsuchen"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Sammlung durchsuchen …"
            />
          </label>
          <button aria-pressed={onlyFav} className="btn" onClick={() => setOnlyFav(!onlyFav)}>
            <Star />
            Favoriten
          </button>
        </div>
      )}
      {!groups.size ? (
        <div className="empty-state">
          <span className="empty-icon">
            <Bookmark />
          </span>
          <h2>
            {loading
              ? 'Sammlung wird geladen …'
              : codes.length
                ? 'Keine passenden Einträge'
                : 'Deine Sammlung ist noch leer'}
          </h2>
          <p>
            {codes.length
              ? 'Passe die Suche oder den Filter an.'
              : 'Hier findest du die Codes, die du beim Erstellen oder Scannen speicherst.'}
          </p>
          {!codes.length && !loading && (
            <a className="btn" href="#create">
              Ersten Code erstellen
              <ChevronRight />
            </a>
          )}
        </div>
      ) : (
        [...groups.entries()].map(([group, entries]) => (
          <div className="record-group" key={group}>
            {entries.length > 1 && (
              <div className="group-title">
                <FolderOpen />
                {entries.length} zusammengehörige Codes
              </div>
            )}
            {entries.map((c) => (
              <div className="record" key={c.id}>
                <button className="record-open" onClick={() => setSelected(c.id)}>
                  <span className="record-icon">
                    <Bookmark />
                  </span>
                  <span>
                    <b>{c.name}</b>
                    <small>
                      {c.render ? formats[c.render.format] : c.payload.formatLabel}
                      {c.category ? ' · ' + c.category : ''}
                      {c.tags.length ? ' · ' + c.tags.join(', ') : ''}
                    </small>
                  </span>
                </button>
                <button
                  className="icon-btn"
                  disabled={busy}
                  aria-pressed={c.favorite}
                  aria-label={'Favorit ' + c.name}
                  onClick={() =>
                    run(async () => {
                      await putCode({ ...c, favorite: !c.favorite, updatedAt: new Date().toISOString() })
                    })
                  }
                >
                  <Star fill={c.favorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={'Löschen ' + c.name}
                  onClick={() => setRemove(c.id)}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        ))
      )}
      <details className="collection-backup inspector">
        <summary>Backup und Speicher</summary>
        <p>
          Die Sammlung liegt unverschlüsselt in diesem Browserprofil. Der Browser kann lokale Daten
          entfernen. Ein JSON-Backup enthält auch gespeicherte Passwörter und Bilder im Klartext.
        </p>
        <div className="actions">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () =>
                download(
                  new Blob([await exportBackup()], { type: 'application/json' }),
                  'CodeDock-Backup.json',
                ),
              )
            }
          >
            <ArrowDownToLine />
            Backup exportieren
          </button>
          <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
            <ArrowUpFromLine />
            Backup importieren
          </button>
          <button
            className="btn danger"
            disabled={!codes.length || busy}
            onClick={() => setRemove('all')}
          >
            Sammlung leeren
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Backup-Datei"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f)
              void run(async () => {
                if (f.size > MAX_BACKUP_BYTES) throw Error('Die Backupdatei ist zu gross.')
                const added = await importBackup(await f.text())
                notify(added + ' Einträge importiert.')
              })
          }}
        />
      </details>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {open && (
        <SavedDetail
          key={open.id}
          code={open}
          onSave={onSave}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setSelected(null)
            onEdit(open)
          }}
        />
      )}
      {remove && (
        <Modal
          title={remove === 'all' ? 'Sammlung leeren?' : 'Eintrag löschen?'}
          onClose={() => setRemove(null)}
        >
          <p>
            {remove === 'all'
              ? 'Alle gespeicherten Codes und Originalbilder auf diesem Gerät werden dauerhaft gelöscht.'
              : 'Dieser Eintrag wird dauerhaft von diesem Gerät gelöscht.'}
          </p>
          <button
            className="btn danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (remove === 'all') await clearCodes()
                else await deleteCode(remove)
                setRemove(null)
                notify('Gelöscht.')
              })
            }
          >
            <Trash2 />
            Endgültig löschen
          </button>
        </Modal>
      )}
    </>
  )
}
