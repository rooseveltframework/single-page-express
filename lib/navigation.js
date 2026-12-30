// handles an app's navigations: finds the route, runs its handlers, and waits for what they render
const { dispatchRouter, routerHandlesRequest } = require('./dispatch')
const { rememberFocus } = require('./focus')
const { recordNavigation } = require('./history')
const createRequest = require('./request')
const createResponse = require('./response')
const { claimScroll, saveScroll } = require('./scroll')
const { hideTopbar, scheduleTopbar } = require('./topbar')
const { didYouMean } = require('./typos')
const { resolveUrl } = require('./urls')

// a navigation that starts while an earlier one is still working supersedes it: the earlier one's req.signal is aborted, and anything it goes on to render is not written to the page
//
// a get supersedes as it starts. any other method supersedes only once it renders, since it may render nothing
function supersede (internals, navigation) {
  if (internals.latestNavigation && internals.latestNavigation !== navigation) internals.latestNavigation.controller.abort()
  internals.latestNavigation = navigation
}

function createNavigationHandlers (app, internals) {
  // splits a route into what routing needs from it; null if it is invalid, names another origin, or isn't handled by a route in this app. middleware alone does not capture an event
  function matchRoute (route, method) {
    const url = resolveUrl(route)
    if (!url) return null

    // read fresh so that changing them later still takes effect
    const settings = {
      expressVersion: app.expressVersion,
      sensitive: !!app.appVars['case sensitive routing'],
      strict: !!app.appVars['strict routing']
    }
    const routeWithoutQuery = !settings.strict && url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname // what the routes are matched against
    if (!routerHandlesRequest(app.router, routeWithoutQuery, method, settings)) return null

    return {
      route: url.pathname + url.search, // what is asked for, and recorded in the history
      pathname: url.pathname,
      routeWithoutQuery,
      search: url.search,
      hash: url.hash,
      settings
    }
  }

  // if it's a registered route, fire its event; if it's not, let the browser handle it natively
  async function handleRoute (params) {
    const method = params.method ? ('' + params.method).toLowerCase() : 'get' // http method from the request
    const matched = matchRoute(params.route, method)

    if (!matched) {
      if (params.reloadIfUnhandled) window.location.reload()
      else if (params.browserFallback) window.location.assign(new URL('' + params.route, document.baseURI).href)
      else if (!params.event && !params.fromPage) {
        const routePaths = app.router.stack.filter(layer => layer.kind === 'route' && typeof layer.path === 'string').map(layer => layer.path)
        console.warn(`single-page-express: app.triggerRoute was asked for ${method.toUpperCase()} ${params.route}, which no route handles, so nothing happened.${didYouMean(params.route, routePaths)}`)
      }
      return
    }

    // it's a registered route, so hijack the event
    params.event?.preventDefault()

    const navigation = {
      ...matched,
      params,
      method,
      traversing: !!(params.backButtonPressed || params.forwardButtonPressed), // whether it goes back or forward
      controller: new window.AbortController(),
      renders: [] // tracked so that awaiting app.triggerRoute waits for what the route renders
    }

    // pages are keyed by route and body, since a route can show a different page for each body
    navigation.pageKey = navigation.route
    if (params.body !== undefined) {
      try {
        navigation.pageKey += ` ${JSON.stringify(params.body)}`
      } catch {} // a body that can't be serialized shares its route's key
    }

    scheduleTopbar(app, internals, navigation)
    try {
      saveScroll(app, internals)
      rememberFocus(app, internals, navigation)
      if (method === 'get') {
        internals.currentRoute = navigation.pageKey // any other method makes its page current only once it renders
        recordNavigation(app, internals, navigation)
        supersede(internals, navigation)
      }
      if (navigation.traversing) navigation.returnFocusTo = internals.focusOnLeaving.get(navigation.pageKey)

      navigation.req = createRequest(app, navigation)
      navigation.res = createResponse(app, internals, navigation, handleRouteFromPage)
      internals.navigationOf.set(navigation.res, navigation)
      internals.lastDispatchedNavigation = navigation

      // add back/forward button classes to the html element
      document.documentElement.classList.toggle('backButtonPressed', !!params.backButtonPressed)
      document.documentElement.classList.toggle('forwardButtonPressed', !params.backButtonPressed && !!params.forwardButtonPressed)

      // walk the middleware and route stack; resolves with the error nothing handled, if any, once the stack is exhausted or a handler has gone quiet without calling next()
      const unhandledError = await new Promise((resolve) => {
        let settled = false
        const settle = (error) => {
          if (!settled) {
            settled = true
            resolve(error || null)
          } else if (error) {
            console.error('single-page-express: unhandled error in a route or middleware:')
            console.error(error)
          }
        }
        dispatchRouter(app.router, navigation.req, navigation.res, navigation.settings, { pathname: navigation.routeWithoutQuery, baseUrl: '', params: {}, error: null, quiet: () => settle(null) }, settle)
      })
      if (unhandledError) {
        if (!params.event && !params.fromPage) throw unhandledError
        console.error('single-page-express: unhandled error in a route or middleware:')
        console.error(unhandledError)
      }

      await Promise.all(navigation.renders)
      if (navigation.customRender && !navigation.controller.signal.aborted) claimScroll(app, navigation)()
    } finally {
      // take down the bar of a navigation that rendered nothing or failed
      if (internals.topbarOwner === navigation) hideTopbar(app, internals)
    }
  }

  // handles a navigation nothing is awaiting, so errors are logged rather than thrown
  function handleRouteFromPage (params) {
    handleRoute({ ...params, fromPage: true }).catch(error => {
      console.error('single-page-express: unhandled error while handling a navigation:')
      console.error(error)
    })
  }

  return {
    appHandles: (route, method) => !!matchRoute(route, method),
    handleRoute,
    handleRouteFromPage
  }
}

module.exports = { createNavigationHandlers, supersede }
