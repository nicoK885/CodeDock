import type { QrStyle } from '../types'

type Point = [number, number]

// BWIPP emits orthogonal contours on a 6px module grid. Round only
// contour corners, without changing module centres or the quiet zone.
function roundContour(contour: string, size: number) {
  const points = [...contour.matchAll(/[ML]([0-9]+) ([0-9]+)/g)].map(
    (match): Point => [Number(match[1]), Number(match[2])],
  )
  if (points.length < 3 || points.map(([x,y], i) => (i ? 'L' : 'M') + x + ' ' + y).join('') + 'Z' !== contour)
    return contour
  // Keep all three finder patterns square, including their inner rings.
  const corner = (left: number, top: number) => points.every(([x,y]) =>
    x >= left && x <= left + 42 && y >= top && y <= top + 42,
  )
  if (corner(24,24) || corner(size-66,24) || corner(24,size-66)) return contour
  const near = (a: Point, b: Point): Point => {
    const distance = Math.hypot(b[0]-a[0], b[1]-a[1])
    const t = Math.min(1.8, distance / 2) / (distance || 1)
    return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t]
  }
  const xy = (point: Point) => point.map(n => Number(n.toFixed(3))).join(' ')
  let result = ''
  for (let i=0; i<points.length; i++) {
    const at = points[i]
    const before = near(at, points[(i+points.length-1)%points.length])
    const after = near(at, points[(i+1)%points.length])
    result += (i ? 'L' : 'M') + xy(before) + 'Q' + xy(at) + ' ' + xy(after)
  }
  return result + 'Z'
}

export function styleQr(svg: string, size: number, style: QrStyle) {
  if (style === 'classic') return { svg, size }
  if (style === 'rounded') {
    return {
      svg: svg.replace(/<path d="([^"]+)" fill-rule="evenodd"\s*\/>/g, (_whole, d: string) =>
        '<path d="' + d.replace(/M[^Z]+Z/g, contour => roundContour(contour, size)) + '" fill-rule="evenodd" />',
      ),
      size,
    }
  }
  // The entire original square, including four quiet modules, is inside
  // the circular white field. Nothing overlays or clips the QR symbol.
  const diameter = Math.ceil((Math.SQRT2 * size + 24) / 12) * 12
  const offset = (diameter-size)/2
  const center = diameter/2
  const body = svg.slice(svg.indexOf('>')+1, svg.lastIndexOf('</svg>'))
    .replace('width="100%" height="100%"', 'width="'+size+'" height="'+size+'"')
  return {
    size: diameter,
    svg: '<svg viewBox="0 0 '+diameter+' '+diameter+'" xmlns="http://www.w3.org/2000/svg">' +
      '<circle cx="'+center+'" cy="'+center+'" r="'+(center-2)+'" fill="#ffffff" stroke="#6236e8" stroke-width="4"/>' +
      '<g transform="translate('+offset+' '+offset+')">'+body+'</g></svg>',
  }
}
