// records an app's navigations, and moves back and forward through them

// true if the history has an entry step entries away from the current one
function canTraverse (app, { memoryHistory, shared }, step) {
  if (app.historyMode === 'memory') return !!memoryHistory.entries[memoryHistory.index + step]
  return app.historyMode === 'browser' && (step < 0 ? shared.currentIndex > 0 : shared.currentIndex < shared.highestIndex)
}

// moves through the history by step entries; resolves with true once the page moved to has rendered, or false if there was no entry to move to
function traverse (app, internals, handleRoute, step) {
  if (!canTraverse(app, internals, step)) return Promise.resolve(false)
  const { memoryHistory, shared } = internals
  if (app.historyMode === 'memory') {
    memoryHistory.index += step
    return handleRoute({ ...memoryHistory.entries[memoryHistory.index], skipHistory: true, reloadIfUnhandled: true, backButtonPressed: step < 0, forwardButtonPressed: step > 0 }).then(() => true)
  }
  return new Promise(resolve => {
    const earlierTraversal = shared.pendingTraversal
    shared.pendingTraversal = (moved) => {
      earlierTraversal?.(moved) // one that hasn't finished yet resolves along with this one
      resolve(moved)
    }
    window.history.go(step)
  })
}

// records a navigation in the history
function recordNavigation (app, { memoryHistory, shared }, { params, route, hash, method }) {
  const historyAction = params.skipHistory ? 'none' : (params.history || 'push')
  if (historyAction === 'none') return

  const entry = { route: route + hash, method, body: params.body }

  if (app.historyMode === 'browser') {
    const index = historyAction === 'replace' ? shared.currentIndex : shared.currentIndex + 1
    const state = { index, route: entry.route, method }
    if (params.body !== undefined) state.body = params.body
    const write = () => window.history[historyAction === 'replace' ? 'replaceState' : 'pushState'](state, '', entry.route)
    try {
      try {
        write()
      } catch (error) {
        if (error.name !== 'DataCloneError') throw error
        delete state.body // the history can't store this body
        write()
      }
      shared.currentIndex = index
      if (historyAction !== 'replace') shared.highestIndex = index
    } catch (error) {
      // some browsers won't let the url be changed for a page loaded from a file
      console.warn(`single-page-express: the browser refused to record a navigation in its history (${error.message}), so navigations are recorded in a history of the app's own from now on, which app.back() and app.forward() move through. pass history: 'memory' to start out that way.`)
      app.historyMode = 'memory'
    }
  }

  if (app.historyMode === 'memory') {
    // the page the app started on gets an entry of its own
    if (!memoryHistory.entries.length) {
      memoryHistory.entries.push({ route: window.location.pathname + window.location.search, method: 'get' })
      memoryHistory.index = 0
    }
    if (historyAction === 'replace') memoryHistory.entries[memoryHistory.index] = entry
    else {
      memoryHistory.index++
      memoryHistory.entries.splice(memoryHistory.index, Infinity, entry) // a new entry drops the ones that were ahead of the current one
    }
  }
}

module.exports = { canTraverse, recordNavigation, traverse }
