// saves and restores each page's scroll position
const { decodeParam } = require('./urls')

// saves the scroll position of the page being left, along with those of any scrolling child containers that have ids
function saveScroll (app, { currentRoute }) {
  if (!app.scrollRestoration) return
  const scrollingChildContainers = {}
  for (const el of document.querySelectorAll('[id]')) {
    if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) scrollingChildContainers[el.id] = { scrollX: el.scrollLeft, scrollY: el.scrollTop }
  }
  app.urls[currentRoute] = { scrollX: window.scrollX, scrollY: window.scrollY, scrollingChildContainers }
}

// claims the scrolling of a navigation's page so that only one render does it, returning the function that scrolls; it does nothing if another render has claimed it already
function claimScroll (app, navigation) {
  if (!navigation || navigation.scrollClaimed) return () => {}
  navigation.scrollClaimed = true
  return () => {
    const { hash, pageKey, res, traversing } = navigation
    const saved = app.urls[pageKey]
    const hashElement = hash && !traversing ? document.getElementById(decodeParam(hash.slice(1))) : null
    if (hashElement) hashElement.scrollIntoView()
    else if (res.resetScroll || app.alwaysScrollTop || (app.scrollRestoration && !saved)) {
      window.scrollTo(0, 0)
      if (res.resetScroll && saved) app.urls[pageKey] = {}
    } else if (app.scrollRestoration) {
      window.scrollTo(saved.scrollX || 0, saved.scrollY || 0)
      for (const [id, position] of Object.entries(saved.scrollingChildContainers || {})) document.getElementById(id)?.scrollTo(position.scrollX, position.scrollY)
    }
    res.resetScroll = null
  }
}

module.exports = { claimScroll, saveScroll }
