import { useEffect, useRef } from 'react'

/** Re-run `fn` every `ms` while someone is actually using the page. Pauses when the tab is hidden and after
 *  `idleMin` minutes without a tap, click, key or scroll; catches up as soon as they come back. Keeps database reads down. */
export function useLivePoll(fn: () => void, ms: number, idleMin = 20) {
  const last = useRef(Date.now())
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const idle = () => Date.now() - last.current > idleMin * 60_000
    const tick = () => { if (document.visibilityState === 'visible' && !idle()) ref.current() }
    const wake = () => { const was = idle(); last.current = Date.now(); if (was) ref.current() }
    const back = () => { if (document.visibilityState === 'visible') { last.current = Date.now(); ref.current() } }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    window.addEventListener('focus', back); document.addEventListener('visibilitychange', back)
    const t = window.setInterval(tick, ms)
    return () => { window.clearInterval(t); evs.forEach((e) => window.removeEventListener(e, wake)); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [ms, idleMin])
}
