// listens for the navigations that start from the page: links, forms, and the back and forward buttons
const { resolveUrl } = require('./urls')

function listenForNavigations (shared) {
  // the app that handles a request the page makes: the most recently made app that isn't mounted on another one and has a route for it
  const appFor = (route, method, historyMode) => {
    for (let index = shared.apps.length - 1; index >= 0; index--) {
      const entry = shared.apps[index]
      if (entry.app.parent || (historyMode && entry.app.historyMode !== historyMode)) continue
      if (entry.appHandles(route, method)) return entry
    }
    return null
  }

  // listen for link navigation events
  document.addEventListener('click', (event) => {
    // leave alone clicks that have already been handled, that use a modifier key or a button other than the main one, or that are on a link to another window, a download, or another origin
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest?.('a[href]')
    if (!link) return
    const target = link.getAttribute('target')
    if ((target && target !== '_self') || link.hasAttribute('download')) return
    const url = resolveUrl(link.getAttribute('href'))
    if (!url) return
    if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return // the browser scrolls to a place on the current page
    const route = url.pathname + url.search + url.hash
    appFor(route, 'get')?.handleRouteFromPage({ route, event })
  })

  // listen for form submits
  document.addEventListener('submit', (event) => {
    if (event.defaultPrevented) return // something else, such as validation, has stopped it
    const form = event.target
    const submitter = event.submitter
    // a button can override its form's target, method, and action
    const target = submitter?.getAttribute('formtarget') ?? form.getAttribute('target')
    if (target && target !== '_self') return
    const method = (submitter?.getAttribute('formmethod') || form.getAttribute('method') || 'get').toLowerCase()
    if (method === 'dialog') return
    const url = resolveUrl(submitter?.getAttribute('formaction') ?? form.getAttribute('action') ?? '') // a form with no action submits to the page it's on
    if (!url) return
    if (method === 'get') {
      // a get puts the form's fields in the query string, replacing any the action had
      const fields = new URLSearchParams()
      for (const [name, value] of new FormData(form).entries()) fields.append(name, typeof value === 'string' ? value : value.name)
      if (submitter?.name) fields.append(submitter.name, submitter.value)
      const route = url.pathname + '?' + fields.toString()
      appFor(route, 'get')?.handleRouteFromPage({ route, event, method })
    } else {
      const route = url.pathname + url.search
      appFor(route, method)?.handleRouteFromPage({ route, event, form, submitter, parseBody: true, method })
    }
  })

  // listen for back/forward button properly
  window.addEventListener('popstate', (event) => {
    const state = event.state
    const traversal = shared.pendingTraversal
    shared.pendingTraversal = null
    // an entry without an index was made by the browser for a link to a place on the current page, so there is nothing to render
    if (typeof state?.index !== 'number' || state.index === shared.currentIndex) return traversal?.(true)
    const backButtonPressed = state.index < shared.currentIndex
    shared.currentIndex = state.index
    const route = state.route ?? window.location.pathname + window.location.search
    const entry = appFor(route, 'get', 'browser') || [...shared.apps].reverse().find(candidate => !candidate.app.parent && candidate.app.historyMode === 'browser')
    if (!entry) return traversal?.(true)
    entry.handleRoute({
      route,
      method: 'get',
      body: state.body,
      fromPage: true,
      skipHistory: true, // prevents adding a new entry to the history
      reloadIfUnhandled: true,
      backButtonPressed,
      forwardButtonPressed: !backButtonPressed
    }).catch(error => {
      console.error('single-page-express: unhandled error while handling a navigation:')
      console.error(error)
    }).then(() => traversal?.(true))
  })
}

module.exports = listenForNavigations
