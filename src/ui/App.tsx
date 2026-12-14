import { useCallback, useEffect, useRef, useState } from 'react'
import { BookMarked, Check, Grid2X2Plus, Monitor, Moon, ScanLine, Settings2, Sun, X } from 'lucide-react'
import { payloadIdentity } from '../engine'
import { listCodes } from '../storage'
import type { Payload, SavedCode } from '../types'
import Scanner from '../scanner/Scanner'
import { useOfflineStatus } from '../pwa/useOfflineStatus'
import { routeFromHash, ui, type Route } from './locale'
import { errorText, Modal } from './common'
import { Collection, SaveDialog } from './collection'
import { Create, type Draft } from './workbench'
import { Results, type ScanResult } from './results'

const navIcons = { scan: ScanLine, create: Grid2X2Plus, collection: BookMarked }
const modes = ['system', 'light', 'dark'] as const
type Theme = (typeof modes)[number]
function getTheme(): Theme {
  try {
    const value = localStorage.getItem('codedock-theme')
    if (value === 'light' || value === 'dark') return value
  } catch {
    /* System colours also work when storage is disabled. */
  }
  return 'system'
}
export default function App() {
  const [route, setRoute] = useState(routeFromHash)
  const [settings, setSettings] = useState(false)
  const [theme, setTheme] = useState<Theme>(getTheme)
  const [codes, setCodes] = useState<SavedCode[]>([])
  const [loading, setLoading] = useState(true)
  const [storageError, setStorageError] = useState('')
  const [save, setSave] = useState<{ draft: Draft; existing?: SavedCode } | null>(null)
  const [results, setResults] = useState<ScanResult[]>([])
  const [restartCamera, setRestartCamera] = useState(false)
  const [message, setMessage] = useState('')
  const titleRef = useRef<HTMLHeadingElement>(null)
  const scanCameraId = useRef('')
  const offline = useOfflineStatus()
  const offlineLabel = {
    ready: 'Offline bereit',
    preparing: 'Offline-Cache wird geladen',
    unavailable: 'Offline-Cache nicht bereit',
    development: 'Entwicklungsmodus',
  }[offline]
  const refresh = useCallback(async () => {
    try {
      setCodes((await listCodes()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
      setStorageError('')
    } catch (e) {
      setStorageError(errorText(e))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    function change() {
      setRoute(routeFromHash())
      setResults([])
      setRestartCamera(false)
      scanCameraId.current = ''
      setSave(null)
      setSettings(false)
      window.scrollTo(0, 0)
      requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }))
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('codedock-theme', theme)
    } catch {
      /* Theme remains active for this tab. */
    }
  }, [theme])
  useEffect(() => {
    document.title = ui.routes[route] + ' · CodeDock'
  }, [route])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 4500)
    return () => clearTimeout(timer)
  }, [message])
  function onResults(payloads: Payload[], original?: Blob, source?: 'camera' | 'image') {
    if (!payloads.length) return
    setRestartCamera(source === 'camera')
    setResults(
      payloads.map((payload) => {
        const identity = payloadIdentity(payload)
        const existing = codes.find(
          (code) => code.payload.format === payload.format && payloadIdentity(code.payload) === identity,
        )
        return { payload, original, groupId: existing?.groupId ?? crypto.randomUUID() }
      }),
    )
  }
  function edit(existing: SavedCode) {
    const { payload, source, options, groupId, render } = existing
    setSave({ existing, draft: { payload, source, options, groupId, render } })
  }
  const openSave = (draft: Draft) => setSave({ draft })
  const hasResult = route === 'scan' && results.length > 0
  return (
    <div className="app">
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          titleRef.current?.focus()
        }}
      >
        Zum Inhalt
      </a>
      <header className="app-header">
        <div className="header-inner">
          <span className="brand" aria-label="CodeDock">
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              CodeDock<span className="brand-stop">.</span>
            </span>
          </span>
          <nav className="app-nav" aria-label="Hauptnavigation">
            {(Object.keys(ui.routes) as Route[]).map((key) => {
              const Icon = navIcons[key]
              return (
                <a href={'#' + key} key={key} tabIndex={0} aria-current={key === route ? 'page' : undefined}>
                  <Icon aria-hidden="true" />
                  <span>{ui.routes[key]}</span>
                </a>
              )
            })}
          </nav>
          <div className="header-tools">
            <span className="device-status">
              <i className={offline === 'ready' ? 'ready' : ''} />
              <small>{offlineLabel}</small>
            </span>
            <button
              className="icon-btn"
              onClick={() => setSettings(true)}
              aria-label="Geräteeinstellungen öffnen"
            >
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main id="main" className={'content view-' + route + (hasResult ? ' has-result' : '')}>
        <h1 className={hasResult ? 'visually-hidden' : 'view-heading'} tabIndex={-1} ref={titleRef}>
          {ui.titles[route]}
        </h1>
        {route === 'create' && <Create onSave={openSave} />}
        {route === 'scan' &&
          (hasResult ? (
            <Results items={results} onSave={openSave} onNext={() => setResults([])} />
          ) : (
            <Scanner
              onResults={onResults}
              autoStart={restartCamera}
              initialDeviceId={scanCameraId.current}
              onDeviceChange={(id) => {
                scanCameraId.current = id
              }}
            />
          ))}
        {route === 'collection' && (
          <>
            {storageError && (
              <div role="alert" className="error">
                Sammlung nicht verfügbar. {storageError} <button onClick={refresh}>Erneut laden</button>
              </div>
            )}
            <Collection
              codes={codes}
              refresh={refresh}
              onSave={openSave}
              onEdit={edit}
              notify={setMessage}
              loading={loading}
            />
          </>
        )}
      </main>
      {settings && (
        <Modal title="Geräteeinstellungen" onClose={() => setSettings(false)}>
          <h3>Farbschema</h3>
          <div className="theme-switch" role="group" aria-label="Farbschema">
            {modes.map((mode, i) => {
              const Icon = [Monitor, Sun, Moon][i]
              const label = ['System', 'Hell', 'Dunkel'][i]
              return (
                <button
                  key={mode}
                  aria-label={'Farbschema ' + label}
                  aria-pressed={theme === mode}
                  onClick={() => setTheme(mode)}
                >
                  <Icon />
                  {label}
                </button>
              )
            })}
          </div>
          <details className="inspector">
            <summary>Installation und Offline-Betrieb</summary>
            <p>{offlineLabel}</p>
            <p>
              Öffne die private Adresse auf dem iPhone in Safari und wähle im Teilen-Menü «Zum
              Home-Bildschirm». In Edge oder Chrome findest du die Installation im Browsermenü.
            </p>
            <p>
              Starte die installierte App einmal mit Verbindung und warte auf «Offline bereit». Danach
              kannst du Codes auch im Flugmodus erstellen und scannen.
            </p>
          </details>
          <details className="inspector">
            <summary>Datenschutz und Lizenzen</summary>
            <p>
              Nur «Speichern» legt einen Code in deiner Sammlung ab. Unter «Backup und Speicher» kannst
              du Einträge sichern oder löschen.
            </p>
            <a
              className="license-link"
              href="/THIRD-PARTY-NOTICES.json"
              download="CodeDock-Lizenzen.json"
            >
              Lizenzen herunterladen
            </a>
          </details>
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          <Check />
          {message}
          <button aria-label="Meldung schliessen" onClick={() => setMessage('')}>
            <X />
          </button>
        </div>
      )}
      {save && (
        <SaveDialog
          draft={save.draft}
          existing={save.existing}
          onClose={() => setSave(null)}
          onDone={() => {
            setSave(null)
            setMessage('In der Sammlung gespeichert.')
            void refresh()
          }}
        />
      )}
    </div>
  )
}
