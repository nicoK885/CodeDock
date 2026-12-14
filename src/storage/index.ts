import type { SavedCode } from '../types'
import { payloadIdentity } from '../engine/payload'
import { backupRecords, MAX_BACKUP_BYTES, validateRecord } from './validation'
export { MAX_BACKUP_BYTES, originalImageDataUrl } from './validation'

const STORE = 'codes'
const USAGE = 'backup-usage'
type Stored = SavedCode & { identity: string }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('codedock-collection', 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore(USAGE)
      const store = open.result.createObjectStore(STORE, { keyPath: 'id' })
      store.createIndex('identity', 'identity', { unique: true })
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () =>
      reject(
        new Error(
          'Die lokale Sammlung konnte nicht geöffnet werden. Prüfe die Speichereinstellungen des Browsers.',
        ),
      )
  })
}

function read<T>(query: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    query.onsuccess = () => resolve(query.result)
    query.onerror = () => reject(query.error)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await openDatabase()
  try {
    const tx = db.transaction(mode === 'readwrite' ? [STORE, USAGE] : STORE, mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Der Speichervorgang wurde abgebrochen.'))
    })
    // Observe aborts even if a failed individual request rejects first.
    void done.catch(() => {})
    try {
      const result = await action(tx.objectStore(STORE))
      await done
      return result
    } catch (error) {
      try {
        tx.abort()
      } catch {
        /* The transaction already ended. */
      }
      await done.catch(() => {})
      if (error instanceof DOMException && error.name === 'QuotaExceededError')
        throw new Error(
          'Der lokale Speicher ist voll. Exportiere deine Sammlung und schaffe Speicherplatz.',
          { cause: error },
        )
      throw error
    }
  } finally {
    db.close()
  }
}

function canonical(data: unknown): string {
  return JSON.stringify(data, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
    const obj = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((key) => [key, obj[key]]),
    )
  })
}

async function withIdentity(record: SavedCode): Promise<Stored> {
  const { render, payload } = record
  const distinctRecipe =
    render &&
    (render.format !== payload.format || render.text !== payload.text || render.gs1 !== payload.isGS1)
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      payloadIdentity(payload),
      distinctRecipe ? [render.format, render.text, render.gs1] : null,
    ]),
  )
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const identity = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  return { ...record, identity }
}

function unpack(stored: Stored): SavedCode {
  const record: Partial<Stored> = { ...stored }
  delete record.identity
  return record as SavedCode
}

interface StorageUsage {
  bytes: number
  count: number
}
const emptyUsage: StorageUsage = { bytes: 0, count: 0 }

function backupSize(record?: SavedCode) {
  return record ? new Blob([JSON.stringify(record)]).size + 1 : 0
}

// Keep every accepted collection exportable. The budget includes UTF-8,
// record delimiters and space for the versioned backup envelope.
async function reserve(store: IDBObjectStore, before?: SavedCode, after?: SavedCode) {
  const usageStore = store.transaction.objectStore(USAGE)
  const current: StorageUsage = (await read(usageStore.get('total'))) ?? emptyUsage
  const next = {
    bytes: current.bytes - backupSize(before) + backupSize(after),
    count: current.count - Number(Boolean(before)) + Number(Boolean(after)),
  }
  if (next.bytes + 256 > MAX_BACKUP_BYTES || next.count > 50000)
    throw new Error(
      'Die Sammlung ist voll. Sichere sie zuerst und entferne nicht mehr benötigte Einträge oder Originalbilder.',
    )
  await read(usageStore.put(next, 'total'))
}

export async function listCodes(): Promise<SavedCode[]> {
  const codes = await transaction('readonly', (store) => read<Stored[]>(store.getAll()))
  return codes
    .map(unpack)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
}

export async function putCode(record: SavedCode): Promise<void> {
  const stored = await withIdentity(await validateRecord(record))
  await transaction('readwrite', async (store) => {
    const duplicate = await read(store.index('identity').getKey(stored.identity))
    if (duplicate !== undefined && duplicate !== stored.id)
      throw new Error('Dieser Code ist bereits in der Sammlung.')
    const previous: Stored | undefined = await read(store.get(stored.id))
    await reserve(store, previous && unpack(previous), record)
    await read(store.put(stored))
  })
}

export async function deleteCode(id: string): Promise<void> {
  await transaction('readwrite', async (store) => {
    const previous: Stored | undefined = await read(store.get(id))
    if (!previous) return
    await reserve(store, unpack(previous))
    await read(store.delete(id))
  })
}

export async function clearCodes(): Promise<void> {
  await transaction('readwrite', async (store) => {
    await read(store.clear())
    await read(store.transaction.objectStore(USAGE).clear())
  })
}

export async function exportBackup(): Promise<string> {
  const result = JSON.stringify({
    application: 'CodeDock',
    version: 1,
    exportedAt: new Date().toISOString(),
    codes: await listCodes(),
  })
  if (new Blob([result]).size > MAX_BACKUP_BYTES)
    throw new Error('Die Sammlung überschreitet 64 MiB. Die Sicherung wäre zu gross für den Import.')
  return result
}

export async function importBackup(json: string): Promise<number> {
  const records = await backupRecords(json)
  const prepared: Stored[] = []
  for (const record of records) prepared.push(await withIdentity(record))
  return transaction('readwrite', async (store) => {
    let inserted = 0
    for (const record of prepared) {
      const existing: Stored | undefined = await read(store.get(record.id))
      if (existing) {
        if (canonical(record) !== canonical(existing))
          throw new Error(
            'Eine ID gehört bereits zu einem anderen Stand. Der Import wurde vollständig abgebrochen.',
          )
        continue
      }
      const duplicate = await read(store.index('identity').getKey(record.identity))
      if (duplicate !== undefined)
        throw new Error(
          'Ein Code mit gleichem Inhalt besitzt bereits eine andere ID. Der Import wurde vollständig abgebrochen.',
        )
      await reserve(store, undefined, unpack(record))
      await read(store.add(record))
      inserted++
    }
    return inserted
  })
}
