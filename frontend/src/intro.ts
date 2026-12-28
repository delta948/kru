// The page mounts immediately behind the opaque overlay. No React work per frame.
const overlay = document.getElementById('kru-intro')
const root = document.getElementById('root')
if (overlay && root) {
  root.inert = true
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let frame = 0, last = 0, samples = 0, missed = 0
  function sample(time: number) {
    if (last && !document.hidden) {
      if (time - last > 23) missed++
      if (++samples === 24) {
        if (missed >= 5) {
          overlay!.dataset.lite = ''
          return
        }
        samples = missed = 0
      }
    }
    last = document.hidden ? 0 : time
    frame = requestAnimationFrame(sample)
  }
  if (reduced || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) {
    overlay.dataset.lite = ''
  } else {
    frame = requestAnimationFrame(sample)
  }

  // Wait for the first committed UI, independently of subsequent catalog requests.
  const mounted = new Promise<void>(resolve => {
    if (root.firstElementChild) return resolve()
    const observer = new MutationObserver(() => {
      if (root.firstElementChild) {
        observer.disconnect()
        resolve()
      }
    })
    observer.observe(root, { childList: true })
  })
  const progress = overlay.querySelector('.kru-track div')?.getAnimations()[0]
  const hold = progress?.finished.catch(() => undefined) ?? Promise.resolve()
  Promise.all([mounted, hold]).then(() => {
    cancelAnimationFrame(frame)
    // Let the browser paint the workspace before blending the overlay over it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      overlay.classList.add('is-leaving')
      const fade = overlay.getAnimations().find(a => (a as CSSAnimation).animationName === 'kru-exit')
      function finish() {
        overlay!.remove()
        root!.inert = false
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#f5f6f8')
      }
      if (fade) fade.finished.then(finish, finish)
      else finish()
    }))
  })
}
