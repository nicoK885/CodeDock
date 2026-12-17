import { useEffect, useState } from 'react'

export type OfflineStatus = 'development' | 'unavailable' | 'preparing' | 'ready'

function checked(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const finish = (ready: boolean) => {
      clearTimeout(timer)
      port1.close()
      resolve(ready)
    }
    const timer = setTimeout(() => finish(false), 30_000)
    port1.onmessage = (event) => finish(event.data === true)
    const scripts = Array.from(
      document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'),
      (script) => new URL(script.src).pathname,
    )
    try {
      worker.postMessage({ type: 'codedock:offline-status', scripts }, [port2])
    } catch {
      finish(false)
    }
  })
}

export function useOfflineStatus(): OfflineStatus {
  const supported =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext
  const initial = import.meta.env.DEV ? 'development' : supported ? 'preparing' : 'unavailable'
  const [status, setStatus] = useState<OfflineStatus>(initial)
  useEffect(() => {
    if (initial !== 'preparing') return
    let alive = true
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const verify = async (retries = 0) => {
      clearTimeout(retry)
      const ticket = ++attempt
      const current = () => alive && ticket === attempt
      try {
        const controller = navigator.serviceWorker.controller
        if (controller) {
          // Navigations already let the browser schedule worker updates. A
          // cached launch never needs to register again or contact the server.
          const ready = await checked(controller)
          if (!current()) return
          setStatus(ready ? 'ready' : 'unavailable')
          // The page can receive "online" before the worker can fetch again.
          // Retry only a failed reconnect, never a normal offline launch.
          if (!ready && retries > 0 && navigator.onLine) {
            retry = setTimeout(() => {
              if (current() && navigator.onLine) void verify(retries - 1)
            }, 1000)
          }
          return
        }
        const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
        const worker = registration.installing
        if (worker) {
          const stateChanged = () => {
            if (worker.state === 'redundant' || worker.state === 'activated') {
              worker.removeEventListener('statechange', stateChanged)
              if (current() && worker.state === 'redundant' && !navigator.serviceWorker.controller)
                setStatus('unavailable')
            }
          }
          worker.addEventListener('statechange', stateChanged)
          stateChanged()
        }
      } catch {
        if (current()) setStatus('unavailable')
      }
    }
    const update = () => {
      void verify()
    }
    const invalidated = (event: MessageEvent) => {
      if (
        event.source === navigator.serviceWorker.controller &&
        event.data === 'codedock:cache-incomplete'
      ) {
        attempt++
        setStatus('unavailable')
      }
    }
    navigator.serviceWorker.addEventListener('message', invalidated)
    navigator.serviceWorker.addEventListener('controllerchange', update)
    window.addEventListener('pageshow', update)
    // Retry the entire registration after a failed initial download as well
    // as missing-cache repair for an already installed worker.
    const reconnect = () => { void verify(2) }
    window.addEventListener('online', reconnect)
    const timeout = setTimeout(() => {
      if (alive && !navigator.serviceWorker.controller) setStatus('unavailable')
    }, 90_000)
    update()
    return () => {
      alive = false
      clearTimeout(timeout)
      clearTimeout(retry)
      navigator.serviceWorker.removeEventListener('message', invalidated)
      navigator.serviceWorker.removeEventListener('controllerchange', update)
      window.removeEventListener('pageshow', update)
      window.removeEventListener('online', reconnect)
    }
  }, [initial])
  return status
}
