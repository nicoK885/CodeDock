import { describe, expect, it } from 'vitest'
import { templatePayload } from '../src/ui/templates'
import { applyTextareaChange, textareaOffsets } from '../src/ui/text'
describe('Content templates', () => {
  it('preserves unformatted text', () =>
    expect(templatePayload('text', { text: ' 00\r\nä\t ' })).toBe(' 00\r\nä\t '))
  it('accepts only complete web URLs with no hidden whitespace', () => {
    expect(templatePayload('url', { url: 'https://example.test/p?q=01#z' })).toBe(
      'https://example.test/p?q=01#z',
    )
    for (const url of ['file:///temp', 'site.example', 'https://example.test/\nq'])
      expect(() => templatePayload('url', { url })).toThrow()
  })
  it('escapes Wi-Fi delimiters and omits password from open networks', () => {
    expect(templatePayload('wifi', { ssid: 'a;b,c', password: 'x"\\:;', hidden: 'yes' })).toBe(
      'WIFI:T:WPA;S:a\\;b\\,c;P:x\\"\\\\\\:\\;;H:true;;',
    )
    expect(templatePayload('wifi', { ssid: 'open', auth: 'nopass', password: 'old' })).toBe(
      'WIFI:T:nopass;S:open;;',
    )
  })
  it('prevents contact fields from becoming new vCard properties and folds by UTF-8 octets', () => {
    const name = 'Ä'.repeat(90) + ';\r\nTEL:,\\'
    const card = templatePayload('contact', { name, tel: '+41 00 01' })
    expect(card.replace(/\r\n /g, '')).toContain('FN:' + 'Ä'.repeat(90) + '\\;\\nTEL:\\,\\\\\r\n')
    for (const line of card.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  })
  it('encodes SMS and mail query characters exactly', () => {
    expect(templatePayload('sms', { tel: '+41 01', body: 'Hi & 👋' })).toBe(
      'sms:+4101?body=Hi%20%26%20%F0%9F%91%8B',
    )
    expect(templatePayload('email', { email: 'x+y@example.test', subject: 'A & B', body: '1\n2' })).toBe(
      'mailto:x%2By@example.test?subject=A%20%26%20B&body=1%0D%0A2',
    )
    expect(templatePayload('telephone', { tel: '0800 000 001' })).toBe('tel:0800000001')
  })
})
describe('Original line ending preservation', () => {
  it('retains existing CRLF and CR when editing, inserting or deleting other text', () => {
    expect(textareaOffsets('A\r\nB\rC')).toEqual([0, 1, 3, 4, 5, 6])
    expect(applyTextareaChange('A\r\nB\rC', 'A\nB\nCx')).toBe('A\r\nB\rCx')
    expect(applyTextareaChange('A\r\nB\rC', 'A\nBe\nC')).toBe('A\r\nBe\rC')
    expect(applyTextareaChange('A\r\nB\rC', 'AB\nC')).toBe('AB\rC')
  })
})
