// shows and hides the top bar; see https://buunguyen.github.io/topbar/
const topbarFadeDuration = 120 // milliseconds

// schedules the top bar rather than showing it right away, so a fast navigation never shows one
function scheduleTopbar (app, internals, navigation) {
  const usesTopbar = app.topbarRoutes ? app.topbarRoutes.includes?.(navigation.routeWithoutQuery) : app.topbarEnabled
  if (!usesTopbar) return

  internals.topbarOwner = navigation
  window.clearTimeout(internals.topbarTimer)
  internals.topbarTimer = window.setTimeout(() => {
    internals.topbarShowing = true
    app.topbar.show()
  }, parseInt(app.topbarDelay) || 0)
}

// cancels a top bar that has not appeared yet, or fades out one that has
//
// this has to finish before a view transition starts, since the transition would capture the bar and freeze it on screen
function hideTopbar (app, internals) {
  window.clearTimeout(internals.topbarTimer)
  if (!internals.topbarShowing) return Promise.resolve()
  internals.topbarShowing = false

  const canvas = document.querySelector('canvas[role=presentation]')
  if (!canvas) {
    app.topbar.hide()
    return Promise.resolve()
  }

  // topbar's own hide animation takes several hundred milliseconds, so a shorter fade is used
  canvas.style.transition = `opacity ${topbarFadeDuration}ms`
  canvas.style.opacity = 0

  return new Promise(resolve => window.setTimeout(() => {
    canvas.hidden = true
    canvas.style.transition = '' // so the next navigation's bar appears at once instead of fading in
    app.topbar.hide() // resets topbar's own state for the next navigation
    resolve()
  }, topbarFadeDuration))
}

module.exports = { hideTopbar, scheduleTopbar }
