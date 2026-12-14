import { beforeEach, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import {
  clearCodes,
  deleteCode,
  exportBackup,
  importBackup,
  listCodes,
  originalImageDataUrl,
  putCode,
} from '../src/storage'
import { readFile } from 'node:fs/promises'
import type { SavedCode } from '../src/types'

const now = '2026-01-20T04:30:19.023Z'
function make(id: string): SavedCode {
  return {
    id,
    groupId: 'group',
    name: 'Beleg ' + id,
    favorite: true,
    category: 'Privat',
    tags: ['Reise', 'ä'],
    createdAt: now,
    updatedAt: now,
    options: { ecc: 'M', label: false },
    source: 'scanned',
    payload: {
      text: ' 00' + id + '\u001d\r\nü🍋 ',
      bytesBase64: 'AP8=',
      format: 'qr',
      formatLabel: 'QR Code',
      symbologyIdentifier: ']Q3',
      isGS1: true,
      contentType: 'GS1',
      bytesECIBase64: 'AAE=',
      hasECI: true,
      metadata: { extra: '{"test":true}', sequenceIndex: 0, sequenceSize: 2, sequenceId: '555' },
    },
  }
}
const backup = (codes: unknown[], version = 1) =>
  JSON.stringify({ application: 'CodeDock', version, exportedAt: now, codes })

describe('explicit local collection', () => {
  beforeEach(clearCodes)
  it('edits metadata, keeps the group, exports a versioned JSON snapshot and restores every byte', async () => {
    const code = make('first')
    await putCode(code)
    const second = { ...make('second'), source: 'converted' as const }
    await putCode(second)
    const edited = { ...code, name: 'Neu', category: '', favorite: false }
    await putCode(edited)
    const json = await exportBackup()
    expect(JSON.parse(json)).toMatchObject({ application: 'CodeDock', version: 1 })
    await clearCodes()
    expect(await listCodes()).toEqual([])
    expect(await importBackup(json)).toBe(2)
    expect(await listCodes()).toEqual([edited, second])
    expect(await importBackup(json)).toBe(0)
    await deleteCode(code.id)
    expect(await listCodes()).toEqual([second])
  })
  it('detects concurrent duplicate insertions atomically', async () => {
    const code = make('first')
    const results = await Promise.allSettled([
      putCode(code),
      putCode({ ...code, id: 'other', name: 'Zweiter Name' }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await listCodes()).length).toBe(1)
  })
  it('recognises a second photograph with a different QR mask and correction score', async () => {
    const code = make('qr-mask')
    code.payload = {
      ...code.payload,
      hasECI: false,
      isGS1: false,
      contentType: 'Text',
      symbologyIdentifier: ']Q1',
      metadata: {
        extra: '{"DataMask":0,"UEC":0.9}',
        sequenceId: '',
        sequenceIndex: -1,
        sequenceSize: -1,
      },
    }
    await putCode(code)
    await expect(
      putCode({
        ...code,
        id: 'other',
        payload: {
          ...code.payload,
          metadata: {
            ...code.payload.metadata!,
            extra: '{"DataMask":6,"UEC":0.7}',
          },
        },
      }),
    ).rejects.toThrow('bereits')
  })
  it('preserves genuinely different semantics for otherwise equal data', async () => {
    const base = make('first')
    await putCode(base)
    await putCode({
      ...base,
      id: 'other',
      payload: { ...base.payload, isGS1: false, symbologyIdentifier: ']Q1' },
    })
    expect(await listCodes()).toHaveLength(2)
  })
  it('keeps conversion recipes distinct from the independent reader payload', async () => {
    const code = make('first')
    code.payload = { ...code.payload, format: 'ean13', text: '0012345678905', isGS1: false }
    await putCode(code)
    const alias: SavedCode = {
      ...code,
      id: 'alias',
      source: 'converted',
      render: { format: 'upca', text: '012345678905', gs1: false },
    }
    await putCode(alias)
    const file = await exportBackup()
    await clearCodes()
    await importBackup(file)
    expect(await listCodes()).toEqual([alias, code])
    const same: SavedCode = {
      ...code,
      id: 'identical-recipe',
      source: 'converted',
      render: { format: 'ean13', text: code.payload.text, gs1: false },
    }
    await expect(putCode(same)).rejects.toThrow('bereits')
  })
  it('rolls back every insert on a conflicting ID following a new record', async () => {
    const first = make('first')
    await putCode(first)
    await expect(importBackup(backup([make('insert'), { ...first, favorite: false }]))).rejects.toThrow(
      'abgebrochen',
    )
    expect(await listCodes()).toEqual([first])
  })
  it('rolls back conflicting identities with different IDs', async () => {
    const first = make('first')
    await putCode(first)
    await expect(importBackup(backup([make('insert'), { ...first, id: 'third' }]))).rejects.toThrow(
      'abgebrochen',
    )
    expect(await listCodes()).toEqual([first])
  })
  it('accepts valid originals only when present and preserves their bytes', async () => {
    const bytes = new Uint8Array(await readFile(new URL('../public/icon-192.png', import.meta.url)))
    const originalImage = await originalImageDataUrl(new Blob([bytes], { type: 'image/png' }))
    const first = { ...make('photo'), originalImage }
    await putCode(first)
    const json = await exportBackup()
    await clearCodes()
    expect(await importBackup(json)).toBe(1)
    expect((await listCodes())[0]).toEqual(first)
  })
  it.each([
    ['invalid JSON', '{'],
    ['future version', backup([], 2)],
    ['missing fields', backup([{}])],
    ['ambiguous ID', backup([make('x'), make('x')])],
    ['oversized tag', backup([{ ...make('x'), tags: ['a'.repeat(129)] }])],
    [
      'invalid base64',
      backup([{ ...make('x'), payload: { ...make('x').payload, bytesBase64: 'ab=/' } }]),
    ],
    ['invalid timestamp', backup([{ ...make('x'), createdAt: '2025-02-30T00:00:00.000Z' }])],
    ['SVG original', backup([{ ...make('x'), originalImage: 'data:image/svg+xml;base64,PHN2Zy8+' }])],
    ['disguised image', backup([{ ...make('x'), originalImage: 'data:image/png;base64,PHN2Zy8+' }])],
    ['external URL', backup([{ ...make('x'), originalImage: 'https://example.invalid/' }])],
    ['unknown metadata', backup([{ ...make('x'), payload: { ...make('x').payload, extras: [] } }])],
    [
      'recipe on scanned code',
      backup([{ ...make('x'), render: { format: 'qr', text: 'test', gs1: false } }]),
    ],
    [
      'unknown recipe format',
      backup([
        { ...make('x'), source: 'converted', render: { format: 'unknown', text: 'test', gs1: false } },
      ]),
    ],
    [
      'wrong header',
      JSON.stringify({
        application: 'CodeDock',
        version: 1,
        exportedAt: now,
        codes: [],
        extra: 'false',
      }),
    ],
  ])('rejects %s without touching the collection', async (_label, data) => {
    const keep = make('keep')
    await putCode(keep)
    await expect(importBackup(data)).rejects.toThrow()
    expect(await listCodes()).toEqual([keep])
  })
})
