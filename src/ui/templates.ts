export const templateNames = {
  text: 'Freitext',
  url: 'Website',
  wifi: 'WLAN',
  contact: 'Kontakt',
  email: 'E-Mail',
  telephone: 'Telefon',
  sms: 'SMS',
}
export type Template = keyof typeof templateNames
export type Fields = Record<string, string>
export const fieldSpecs: Record<Exclude<Template, 'text'>, [string, string, string?][]> = {
  url: [['url', 'Website-Adresse', 'https://']],
  wifi: [
    ['ssid', 'Netzwerkname (SSID)'],
    ['auth', 'Verschlüsselung'],
    ['password', 'WLAN-Passwort'],
    ['hidden', 'Verstecktes Netzwerk'],
  ],
  contact: [
    ['name', 'Vollständiger Name'],
    ['tel', 'Telefonnummer (optional)'],
    ['email', 'E-Mail-Adresse (optional)'],
  ],
  email: [
    ['email', 'E-Mail-Adresse'],
    ['subject', 'Betreff (optional)'],
    ['body', 'Nachricht (optional)'],
  ],
  telephone: [['tel', 'Telefonnummer', '+41…']],
  sms: [
    ['tel', 'Telefonnummer', '+41…'],
    ['body', 'Nachricht (optional)'],
  ],
}
function escapeWifi(value: string) {
  return value.replace(/[\\;,":]/g, '\\$&')
}
function card(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&')
}
function tel(value: string) {
  if (!/^\+?[\d() .-]+$/.test(value) || !/\d/.test(value))
    throw Error('Gib eine gültige Telefonnummer ein.')
  return value.replace(/[ ().-]/g, '')
}
function address(value: string) {
  if (!/^[^@\s?,&#]+@[^@\s?,&#]+$/.test(value)) throw Error('Prüfe die E-Mail-Adresse.')
  return value.split('@').map(encodeURIComponent).join('@')
}
function fold(line: string) {
  let result = '',
    size = 0
  const encoder = new TextEncoder()
  for (const char of line) {
    const length = encoder.encode(char).length
    if (size + length > 75) {
      result += '\r\n '
      size = 1
    }
    result += char
    size += length
  }
  return result
}
export function templatePayload(template: Template, f: Fields): string {
  const {
    name = '',
    tel: number = '',
    email = '',
    body = '',
    subject = '',
    ssid = '',
    password = '',
    auth = 'WPA',
    hidden = '',
  } = f
  switch (template) {
    case 'text':
      return f.text || ''
    case 'url': {
      if (!f.url) return ''
      try {
        const url = new URL(f.url)
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          Array.from(f.url).some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127)
        )
          throw Error()
      } catch {
        throw Error('Gib eine vollständige HTTP- oder HTTPS-Adresse ein.')
      }
      return f.url
    }
    case 'wifi':
      if (!ssid) return ''
      if (auth !== 'nopass' && !password) throw Error('Gib das WLAN-Passwort ein.')
      return (
        'WIFI:T:' +
        auth +
        ';S:' +
        escapeWifi(ssid) +
        ';' +
        (auth === 'nopass' ? '' : 'P:' + escapeWifi(password) + ';') +
        (hidden === 'yes' ? 'H:true;' : '') +
        ';'
      )
    case 'contact':
      if (!name) return ''
      if (email) address(email)
      return [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:' + card(name),
        ...(number ? ['TEL;VALUE=uri:tel:' + tel(number)] : []),
        ...(email ? ['EMAIL:' + card(email)] : []),
        'END:VCARD',
      ]
        .map(fold)
        .join('\r\n')
    case 'telephone':
      return number ? 'tel:' + tel(number) : ''
    case 'sms':
      return number ? 'sms:' + tel(number) + (body ? '?body=' + encodeURIComponent(body) : '') : ''
    case 'email': {
      if (!email) return ''
      const query = [
        ...(subject ? ['subject=' + encodeURIComponent(subject)] : []),
        ...(body ? ['body=' + encodeURIComponent(body.replace(/\r\n|\r|\n/g, '\r\n'))] : []),
      ]
      return 'mailto:' + address(email) + (query.length ? '?' + query.join('&') : '')
    }
  }
}
