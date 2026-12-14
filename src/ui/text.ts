// Textareas expose LF even when the receiving application needs the original CRLF.
export function textareaOffsets(value: string) {
  const positions = [0]
  for (let index = 0; index < value.length; index++) {
    if (value[index] === '\r' && value[index + 1] === '\n') index++
    positions.push(index + 1)
  }
  return positions
}
export function applyTextareaChange(previous: string, next: string) {
  if (!previous.includes('\r')) return next
  const shown = previous.replace(/\r\n|\r/g, '\n')
  let start = 0,
    end = 0
  while (start < shown.length && start < next.length && shown[start] === next[start]) start++
  while (
    end < shown.length - start &&
    end < next.length - start &&
    shown[shown.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  const offsets = textareaOffsets(previous)
  return (
    previous.slice(0, offsets[start]) +
    next.slice(start, next.length - end) +
    previous.slice(offsets[shown.length - end])
  )
}
