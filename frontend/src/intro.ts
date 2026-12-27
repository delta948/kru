// The overlay belongs to the HTML document, not to a React route or API request.
const overlay = document.getElementById('kru-intro')
const root = document.getElementById('root')
if (overlay && root) {
  const finish = () => {
    overlay.remove()
    root.inert = false
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#f5f6f8')
  }
  const exit = overlay.getAnimations().find(animation =>
    animation instanceof CSSAnimation && animation.animationName === 'kru-exit'
  )
  if (exit && exit.playState !== 'finished') {
    root.inert = true
    // Release the interface even if the animation is cancelled.
    exit.finished.then(finish, finish)
  } else {
    finish()
  }
}
