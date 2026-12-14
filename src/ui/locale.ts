export const deCH = {
  locale: 'de-CH',
  routes: { scan: 'Scannen', create: 'Erstellen', collection: 'Sammlung' },
  titles: { scan: 'Code scannen', create: 'Code erstellen', collection: 'Deine Sammlung' },
}
export type Route = keyof typeof deCH.routes
export const locales = { 'de-CH': deCH }
export const ui = locales['de-CH']
export function routeFromHash(): Route {
  const name = location.hash.slice(1)
  if (Object.hasOwn(ui.routes, name)) return name as Route
  if (name === 'transfer') return 'create'
  return matchMedia('(max-width: 700px), (pointer: coarse) and (max-width: 1024px)').matches
    ? 'scan'
    : 'create'
}
