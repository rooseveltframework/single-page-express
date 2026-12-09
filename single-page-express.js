const pathToRegexpMatch = require('path-to-regexp').match // route parser for express 5+
const pathToRegexpMatchExpress4 = require('path-to-regexp-express4') // route parser for express 4; express 3 and below are not supported
let parser // used by the default render method; created on first use, so that requiring the module where there is no DOM, such as from routes shared with the server, does not throw

// the visually hidden live region the default render method uses to announce page changes to screen readers
const ariaLiveRegionId = 'singlePageExpressDefaultRenderMethodAriaLiveRegion'
const ariaLiveRegionStyles = {
  position: 'absolute',
  top: '-9999px',
  left: '-9999px',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  border: '0',
  margin: '-1px',
  padding: '0',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap'
}

// #region routing engine

// taken from https://expressjs.com/en/5x/api.html#routing-methods
const httpVerbs = [
  'checkout',
  'copy',
  'delete',
  'get',
  'head',
  'lock',
  'merge',
  'mkactivity',
  'mkcol',
  'move',
  'm-search',
  'notify',
  'options',
  'patch',
  'post',
  'purge',
  'put',
  'report',
  'search',
  'subscribe',
  'trace',
  'unlock',
  'unsubscribe'
]

const matcherCache = new Map() // compiled matchers, keyed by the pattern plus the settings it was compiled with

// decodes a captured param as express does, leaving one that isn't valid percent encoding as it was rather than throwing
function decodeParam (value) {
  if (typeof value !== 'string' || !value.includes('%')) return value
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// true if the argument is a path a route or middleware can be registered at: a string, a regular expression, or an array of them
function isPathArgument (arg) {
  if (typeof arg === 'string' || arg instanceof RegExp) return true
  return Array.isArray(arg) && arg.length > 0 && arg.every(item => typeof item === 'string' || item instanceof RegExp)
}

// compiles a route pattern into a function that tests a path, returning the portion of it that matched plus any params captured, or false
function compileMatcher (path, { sensitive, strict, end, expressVersion }) {
  // an array of paths matches whichever of them matches first
  if (Array.isArray(path)) {
    const matchers = path.map(item => compileMatcher(item, { sensitive, strict, end, expressVersion }))
    return (pathname) => {
      for (const matcher of matchers) {
        const match = matcher(pathname)
        if (match) return match
      }
      return false
    }
  }

  const cacheKey = `${expressVersion}|${sensitive ? 1 : 0}|${strict ? 1 : 0}|${end ? 1 : 0}|${path instanceof RegExp ? 'regexp:' : ''}${path}`
  const cached = matcherCache.get(cacheKey)
  if (cached) return cached

  let matcher
  if (path instanceof RegExp) {
    // a regular expression is used as it is, as express does; its capture groups become params named by their position, along with any named groups
    matcher = (pathname) => {
      path.lastIndex = 0
      const result = path.exec(pathname)
      if (!result || result.index !== 0) return false
      const params = {}
      for (let index = 1; index < result.length; index++) {
        if (result[index] !== undefined) params[index - 1] = decodeParam(result[index])
      }
      for (const [name, value] of Object.entries(result.groups || {})) {
        if (value !== undefined) params[name] = decodeParam(value)
      }
      return { path: result[0], params }
    }
  } else if (!end && (path === '/' || path === '')) {
    matcher = () => ({ path: '', params: {} }) // middleware mounted at the root matches every path; the express 5 parser does not treat `/` as a prefix on its own
  } else if (expressVersion >= 5) {
    try {
      const match = pathToRegexpMatch(path, { sensitive, end, trailing: !strict, decode: decodeParam }) // the newer version of path-to-regexp returns a matching function
      matcher = (pathname) => match(pathname)
    } catch (error) {
      console.error(`single-page-express: failed to register the route '${path}' because it could not be parsed.`)
      if (path.includes('*')) console.error('single-page-express: routes with \'*\' in them should be written like \'*all\' instead in Express 5+ syntax.')
      console.error(error)
      matcher = () => false
    }
  } else {
    // the older version of path-to-regexp returns a regular expression along with the names of the params it found
    const keys = []
    const regexp = pathToRegexpMatchExpress4(path, keys, { sensitive, strict, end })
    matcher = (pathname) => {
      const result = regexp.exec(pathname)
      if (!result) return false
      const params = {}
      for (const [index, key] of keys.entries()) {
        if (result[index + 1] !== undefined) params[key.name] = decodeParam(result[index + 1]) // express 4 decodes params too
      }
      return { path: result[0], params }
    }
  }

  matcherCache.set(cacheKey, matcher)
  return matcher
}

// turns form or query string entries into an object, as express's body and query parsers do: a key that appears more than once gets an array of its values
function entriesToObject (entries) {
  const result = {}
  for (const [key, value] of entries) {
    if (key === '__proto__') continue
    if (!Object.prototype.hasOwnProperty.call(result, key)) result[key] = value
    else if (Array.isArray(result[key])) result[key].push(value)
    else result[key] = [result[key], value]
  }
  return result
}

// resolves a route, link or form action to a url the way the browser resolves a link, except for a path from the root, such as `/page` but not `//host/page`, which is taken from the root of the origin
//
// on a page loaded from a file on windows, the url standard keeps the drive letter when it resolves a path from the root, so `/page` becomes `/C:/page`, which no route matches
function resolveRoute (route) {
  const value = '' + route
  const base = new URL(document.baseURI)
  if (value.startsWith('/') && !value.startsWith('//')) return new URL(value, base.protocol + '//' + base.host + '/')
  return new URL(value, base)
}

// true if the handler is a router or an app rather than a plain middleware function
function isRouterLike (handle) {
  return !!handle && (handle.singlePageExpressRouter === true || handle.singlePageExpressApp === true)
}

// flattens the handler arguments accepted by app.use and the routing methods, which allow arrays and any number of arguments
function flattenHandlers (args) {
  return args.flat(Infinity).filter(handler => typeof handler === 'function' || isRouterLike(handler))
}

// express identifies error handling middleware and route handlers by their arity; see https://expressjs.com/en/guide/error-handling.html
function isErrorHandler (handle) {
  return typeof handle === 'function' && handle.length === 4
}

let nextRouteId = 0 // every call that registers a route gets an id, which its handlers share, so next('route') can skip the rest of them

// creates a router: an ordered stack of middleware and route layers that a request gets walked through; see https://expressjs.com/en/5x/api.html#router
function createRouter (routerOptions = {}) {
  const router = {}
  router.singlePageExpressRouter = true
  router.stack = [] // the layers, in the order they were registered
  router.paramCallbacks = {} // callbacks registered with router.param(), keyed by param name
  router.routerOptions = routerOptions

  // registers one or more handlers for a path and method; a method of null matches every method, as app.all does
  function addRoute (method, path, args, routeId = nextRouteId++) {
    const handlers = flattenHandlers(args)
    if (!handlers.length) {
      console.error(`single-page-express: no handler function was supplied for the route '${path}'.`)
      return
    }
    for (const handle of handlers) router.stack.push({ kind: 'route', routeId, method, path, handle, isErrorHandler: isErrorHandler(handle) })
  }

  router.use = (...args) => {
    const path = isPathArgument(args[0]) ? args.shift() : '/'
    const handlers = flattenHandlers(args)
    if (!handlers.length) {
      console.error(`single-page-express: no middleware function was supplied to use('${path}').`)
      return router
    }
    for (const handle of handlers) router.stack.push({ kind: 'middleware', path, handle, isErrorHandler: isErrorHandler(handle) })
    return router
  }

  router.all = (path, ...handlers) => { addRoute(null, path, handlers); return router }
  for (const verb of httpVerbs) {
    router[verb] = (path, ...handlers) => { addRoute(verb, path, handlers); return router }
  }

  // every handler registered through one route object is skipped together by next('route'), as if they had been registered in one call
  router.route = (path) => {
    const route = { path }
    const routeId = nextRouteId++
    route.all = (...handlers) => { addRoute(null, path, handlers, routeId); return route }
    for (const verb of httpVerbs) {
      route[verb] = (...handlers) => { addRoute(verb, path, handlers, routeId); return route }
    }
    return route
  }

  // see https://expressjs.com/en/5x/api.html#app.param
  router.param = (name, callback) => {
    if (typeof callback !== 'function') {
      console.error(`single-page-express: the callback supplied to param('${name}') is not a function.`)
      return router
    }
    if (!router.paramCallbacks[name]) router.paramCallbacks[name] = []
    router.paramCallbacks[name].push(callback)
    return router
  }

  return router
}

// true if any route in this router, or in any router or app mounted under it, would handle this method and path
function routerHandlesRequest (router, pathname, method, settings) {
  const routerSettings = routerSettingsFor(router, settings)
  for (const layer of router.stack) {
    if (layer.kind === 'route') {
      if (layer.isErrorHandler) continue // an error handler only runs for a request something else is already handling
      if (layer.method !== null && layer.method !== method) continue
      if (compileMatcher(layer.path, { ...routerSettings, end: true })(pathname)) return true
    } else if (isRouterLike(layer.handle)) {
      const match = compileMatcher(layer.path, { ...routerSettings, end: false })(pathname)
      if (!match) continue
      if (routerHandlesRequest(layer.handle.router || layer.handle, remainingPath(pathname, match.path), method, settings)) return true
    }
  }
  return false
}

// a router may override the app's case sensitivity and strict routing settings, as express routers can
function routerSettingsFor (router, settings) {
  return {
    expressVersion: settings.expressVersion,
    sensitive: router.routerOptions?.caseSensitive ?? settings.sensitive,
    strict: router.routerOptions?.strict ?? settings.strict
  }
}

// what is left of a path after a mount point has consumed its prefix
function remainingPath (pathname, consumed) {
  const rest = pathname.slice(consumed.length)
  if (!rest) return '/'
  return rest.startsWith('/') ? rest : '/' + rest
}

// calls a handler or param callback with a next() that only works once
//
// as in express, the stack only moves on when next() is called, whenever that is, so a handler can call it from a timer or a callback. one that returns without having called it, or whose promise settles without it, has gone quiet: quiet() is called, which lets whatever is awaiting the request carry on, but a next() that comes later still carries on down the stack
function invokeHandler (handle, args, next, quiet) {
  let advanced = false
  const once = (value) => {
    if (advanced) return
    advanced = true
    next(value)
  }
  let result
  try {
    result = handle(...args, once)
  } catch (thrown) {
    if (!advanced) once(thrown)
    else console.error(thrown) // (it threw after handing off, so there's nowhere left to send it)
    return
  }
  if (result && typeof result.then === 'function') {
    result.then(
      () => { if (!advanced) quiet() },
      (thrown) => { if (!advanced) once(thrown) }
    )
  } else if (!advanced) quiet()
}

// walks a request through a router's stack the way express does, calling done with the error still in flight, if any, once the stack is exhausted
function dispatchRouter (router, req, res, settings, state, done) {
  const routerSettings = routerSettingsFor(router, settings)
  const layers = router.stack
  let index = 0
  let skipRouteId = null

  const next = (value, fromLayer) => {
    if (value === 'router') return done(null) // next('router') leaves this router entirely
    let error = value || null
    if (value === 'route') {
      error = null
      if (fromLayer?.kind === 'route') skipRouteId = fromLayer.routeId // next('route') skips the rest of this route's handlers
    }

    while (index < layers.length) {
      const layer = layers[index++]
      const isRoute = layer.kind === 'route'
      const mounted = !isRoute && isRouterLike(layer.handle)

      if (isRoute && layer.routeId === skipRouteId) continue

      // while an error is in flight only error handlers run, and routers and apps mounted here, which get the chance to handle it with their own; the rest of the time error handlers are skipped
      if (error ? !(layer.isErrorHandler || mounted) : layer.isErrorHandler) continue

      if (isRoute && layer.method !== null && layer.method !== req.method) continue

      const match = compileMatcher(layer.path, { ...routerSettings, end: isRoute })(state.pathname)
      if (!match) continue

      // params captured by a mount path stay visible to everything mounted beneath it, as express does
      const params = { ...state.params, ...match.params }

      if (mounted) {
        const previousBaseUrl = req.baseUrl
        const previousUrl = req.url
        req.baseUrl = state.baseUrl + match.path
        req.url = remainingPath(state.pathname, match.path)
        dispatchRouter(layer.handle.router || layer.handle, req, res, settings, {
          pathname: req.url,
          baseUrl: req.baseUrl,
          params,
          error,
          quiet: state.quiet
        }, (childError) => {
          req.baseUrl = previousBaseUrl
          req.url = previousUrl
          next(childError)
        })
        return
      }

      req.params = params
      req.baseUrl = state.baseUrl
      const handlerNext = (nextValue) => next(nextValue, layer)
      const invoke = () => invokeHandler(layer.handle, error ? [error, req, res] : [req, res], handlerNext, state.quiet)
      if (isRoute) {
        req.route = { path: layer.path, methods: layer.method === null ? { _all: true } : { [layer.method]: true } }
        runParamCallbacks(router, req, res, state.quiet, (paramValue) => paramValue ? handlerNext(paramValue) : invoke())
      } else invoke()
      return
    }

    done(error)
  }

  next(state.error)
}

// walks a request through the whole stack; resolves with the error nothing handled, if any, once the stack is exhausted or a handler has gone quiet without calling next(). anything that goes wrong after that is reported to the console, since nothing is waiting for it any longer
function dispatchRequest (router, req, res, settings, pathname) {
  return new Promise((resolve) => {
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
    dispatchRouter(router, req, res, settings, { pathname, baseUrl: '', params: {}, error: null, quiet: () => settle(null) }, settle)
  })
}

// runs the callbacks registered with router.param() for whichever params this request captured, once per request per param, then calls done with whatever the last of them passed to next()
function runParamCallbacks (router, req, res, quiet, done) {
  const callbacks = router.paramCallbacks
  const pending = []
  if (callbacks && req.params) {
    for (const name of Object.keys(req.params)) {
      const registered = callbacks[name]
      if (!registered) continue
      if (!req.singlePageExpressCalledParams.has(router)) req.singlePageExpressCalledParams.set(router, new Set())
      const called = req.singlePageExpressCalledParams.get(router)
      if (called.has(name)) continue
      called.add(name)
      for (const callback of registered) pending.push({ callback, name })
    }
  }

  let index = 0
  const step = (value) => {
    if (value) return done(value)
    if (index >= pending.length) return done(null)
    const { callback, name } = pending[index++]
    let advanced = false
    const once = (nextValue) => {
      if (advanced) return
      advanced = true
      step(nextValue)
    }
    let result
    try {
      result = callback(req, res, once, req.params[name], name)
    } catch (thrown) {
      once(thrown)
      return
    }
    if (result && typeof result.then === 'function') result.then(() => once(null), (thrown) => once(thrown)) // an async callback that settles has finished, whether or not it called next()
    else if (!advanced) quiet() // otherwise, as in express, the request waits for next()
  }
  step(null)
}

// #endregion

function singlePageExpress (options = {}) {
  // #region constructor params and top-level variable declarations
  const app = {} // instance of the router app
  const requestedExpressVersion = parseInt(options.expressVersion) // which version of the express api to target, which may be supplied as a string
  app.expressVersion = Number.isNaN(requestedExpressVersion) ? 5 : requestedExpressVersion <= 4 ? 4 : requestedExpressVersion // permit express 4 and 5+, defaulting to express 5
  app.appVars = {} // for app.set() / app.get()
  app.templatingEngine = options.templatingEngine // which templating engine to use
  app.templates = options.templates // templates to render
  app.htmlValidator = options.htmlValidator // optional html validator to check post-rendered templates with, e.g. an html-validate instance
  if (!app.templates) console.warn('single-page-express: no templates are loaded; as such the default render method will just print the template name and model to the console.')
  app.router = createRouter() // the root router: every route and piece of middleware registered on the app lands in its stack
  app.mounted = [] // apps and routers mounted on this app, for app.path() and the mount event
  app.defaultTarget = options.defaultTarget // which element to replace by default
  app.defaultTargets = app.defaultTarget ? [app.defaultTarget].concat(options.defaultTargets || []) : options.defaultTargets || [] // which elements to replace by default
  if (!app.defaultTargets.length) app.defaultTargets = ['body'] // body tag is the default target if none is set
  app.beforeEveryRender = options.beforeEveryRender // function to execute before every DOM update if using the default render method
  app.updateDelay = options.updateDelay // how long to delay after executing app.beforeEveryRender or this.beforeRender before performing the DOM update
  app.afterEveryRender = options.afterEveryRender // function to execute after every DOM update if using the default render method
  app.postRenderCallbacks = options.postRenderCallbacks || {} // list of callback functions to execute after a render event occurs
  app.topbarEnabled = !options.disableTopbar // whether to use topbar https://buunguyen.github.io/topbar/
  app.topBarRoutes = options.topBarRoutes // which routes to use the topbar on; defaults to all if this option is not supplied
  app.topbarDelay = options.topbarDelay ?? 250 // how long a navigation has to be still working before the top bar appears at all; set it to 0 to show the bar the moment a navigation starts
  if (app.topbarEnabled || app.topBarRoutes) {
    app.topbar = require('topbar')
    app.topbar.config(options.topbarConfig || {
      // default options
      barColors: {
        0: 'rgba(0,  0, 0, .7)',
        '1.0': 'rgba(0, 0,  0,  .7)'
      }
    })
  }
  app.alwaysSkipViewTransition = options.alwaysSkipViewTransition // never wrap dom updates in document.startViewTransition() calls
  app.viewTransitionsWithReducedMotion = options.viewTransitionsWithReducedMotion // wrap dom updates in view transitions even for someone whose system asks for reduced motion; off by default, since most view transitions move things about
  app.alwaysScrollTop = options.alwaysScrollTop // always scroll to the top of the page after every render
  app.scrollRestoration = options.scrollRestoration ?? true // remember each page's scroll position, and put it back on returning to the page
  app.manageFocus = options.manageFocus ?? true // move focus to the new content after every render, for keyboard and screen reader users
  app.announcePageChange = options.announcePageChange ?? true // announce the new page to screen readers after every render

  // where navigations are recorded: 'browser' records them in the browser's own history, so the url changes and the back and forward buttons work; 'memory' records them in a history of the app's own, which app.back() and app.forward() move through without touching the url, which suits a page loaded from a file, as in an electron app, where a url changed by pushState names a file that isn't there; 'none' records nothing
  app.historyMode = ['browser', 'memory', 'none'].includes(options.history) ? options.history : 'browser'
  const memoryHistory = { entries: [], index: -1 }
  app.urls = {} // list of URLs that have been visited and metadata about them, keyed by route, query and body
  let currentRoute = window.location.pathname + window.location.search // the route currently on screen, keyed as pageKeyFor keys it; the back and forward buttons update window.location before popstate fires, so this is what says which page is being left

  // a page has one browser history and one set of link, form and back button listeners however many apps it has, and however many copies of this module are loaded, so what they need is kept on the window and shared: every app, so each event can go to the app that should handle it, where in the history the page is, and an app.back() or app.forward() waiting for its page
  const shared = window.singlePageExpressShared || (window.singlePageExpressShared = { apps: [], currentIndex: 0, highestIndex: 0, pendingTraversal: null, listening: false })
  const warned = new Set() // warnings that have already been given once
  function warnOnce (key, message) {
    if (warned.has(key)) return
    warned.add(key)
    console.warn(message)
  }
  let currentViewTransition // a global reference to the current view transition so we can know when it has ended
  const focusOnLeaving = new Map() // what had focus on each page when it was left, usually the link that was followed, keyed the same way as app.urls, so going back or forward to the page can put focus back there

  // elements are replaced on every render, so what had focus is remembered by what it is rather than by reference: its id if it has one, or else its tag, its href and name, and which of the elements that share those it was
  const sameKind = (el, description) => el.getAttribute('href') === description.href && el.getAttribute('name') === description.name
  function describeElement (el) {
    if (!el || el === document.body || el === document.documentElement) return null
    if (el.id) return { id: el.id }
    const description = { tag: el.tagName, href: el.getAttribute('href'), name: el.getAttribute('name') }
    description.index = [...document.getElementsByTagName(description.tag)].filter(candidate => sameKind(candidate, description)).indexOf(el)
    return description
  }
  function findDescribedElement (description) {
    if (!description) return null
    if (description.id) return document.getElementById(description.id)
    return [...document.getElementsByTagName(description.tag)].filter(candidate => sameKind(candidate, description))[description.index] || null
  }

  // a client side navigation usually has its content ready in a few milliseconds, and a progress bar that appears for something already finished reads as a glitch rather than as progress: it crawls along on its own timer, then jumps to the end the moment it is told to hide
  //
  // so the bar is scheduled rather than shown, and a navigation that produces its update before the delay is up cancels it and never shows anything at all
  let topbarTimer = null
  let topbarShowing = false
  let topbarOwner = null // the navigation that scheduled the bar, which is the only one that may take it down once it's done, so an earlier navigation finishing late doesn't take down a later one's
  const topbarFadeDuration = 120 // long enough to read as a fade, short enough that holding the page back for it does not matter

  function topbarWantedFor (route) {
    return (app.topbarEnabled && !app.topBarRoutes) || app.topBarRoutes?.includes?.(route)
  }

  function scheduleTopbar (route, navigation) {
    if (!topbarWantedFor(route)) return
    topbarOwner = navigation
    window.clearTimeout(topbarTimer)
    topbarTimer = window.setTimeout(() => {
      topbarTimer = null
      topbarShowing = true
      app.topbar.show()
    }, parseInt(app.topbarDelay) || 0)
  }

  // the navigation has something to show, so a bar that has not appeared yet is no longer needed, and one that has is finished reporting
  //
  // this is also the last moment it can be taken off screen: a view transition paints its capture of the page rather than the live document, so a bar still showing when one starts freezes for the length of the animation and then disappears when the live page comes back, which reads as a flash
  //
  // nothing can keep painting through a transition, not a z-index and not the top layer, so the only fix is to be gone before it starts
  function contentReady () {
    window.clearTimeout(topbarTimer)
    topbarTimer = null
    if (!topbarShowing) return Promise.resolve()
    topbarShowing = false

    const canvas = document.querySelector('canvas[role=presentation]')
    if (!canvas) {
      app.topbar.hide()
      return Promise.resolve()
    }

    // the bar fades out where it stands rather than running out to the right hand edge first
    //
    // it has to be gone before the page changes, because a view transition paints its capture of the page rather than the live document, and a bar still on screen when one starts freezes where it is and then vanishes when the live page comes back
    //
    // that makes every millisecond it spends finishing a millisecond the reader waits for content that is already there, so this is kept short: letting topbar play its own hide out in full costs several hundred
    canvas.style.transition = `opacity ${topbarFadeDuration}ms`
    canvas.style.opacity = 0

    return new Promise(resolve => window.setTimeout(() => {
      canvas.hidden = true
      canvas.style.transition = '' // so the next navigation's bar appears at once instead of fading in
      app.topbar.hide() // resets topbar's own state for the next navigation, on a canvas that is already off screen
      resolve()
    }, topbarFadeDuration))
  }

  // each navigation a route handles is tracked, so that awaiting app.triggerRoute waits for what it renders, and a navigation that starts while an earlier one is still working supersedes it: the earlier one's req.signal is aborted, and anything it goes on to render is not written to the page
  //
  // a get request is a page navigation, so it supersedes the navigations before it as it starts. any other method supersedes them only once it renders, since a form posted to a route that only does some work and renders nothing shouldn't stop a page from rendering
  let latestNavigation = null
  const navigationOf = new WeakMap() // response object => the navigation it belongs to
  function supersede (navigation) {
    if (latestNavigation && latestNavigation !== navigation) latestNavigation.controller.abort()
    latestNavigation = navigation
  }

  let pageSettledCallback
  function claimPageSettledCallback () {
    const callback = pageSettledCallback
    pageSettledCallback = null
    return () => { if (typeof callback === 'function') callback() }
  }

  // #endregion

  // #region express app

  // express app object settings
  app.appVars['case sensitive routing'] = false
  app.appVars.env = 'production'
  app.appVars['query parser'] = true
  app.appVars['strict routing'] = false
  app.appVars['subdomain offset'] = 2
  // the other settings are not supported

  // express app object properties
  app.singlePageExpressApp = true
  app.locals = {}
  app.mountpath = '' // set when this app is mounted on another app with app.use()
  app.parent = null // the app this one is mounted on, if any

  // express app object events; apps are event emitters in express, but only the mount event is meaningful here
  const eventListeners = {}
  app.on = (event, listener) => {
    if (typeof listener !== 'function') return app
    if (!eventListeners[event]) eventListeners[event] = []
    eventListeners[event].push(listener)
    return app
  }
  app.once = (event, listener) => {
    const wrapper = (...args) => {
      app.off(event, wrapper)
      listener(...args)
    }
    return app.on(event, wrapper)
  }
  app.off = (event, listener) => {
    if (eventListeners[event]) eventListeners[event] = eventListeners[event].filter(registered => registered !== listener)
    return app
  }
  app.removeListener = app.off
  app.emit = (event, ...args) => {
    if (!eventListeners[event]?.length) return false
    for (const listener of [...eventListeners[event]]) listener(...args)
    return true
  }

  // express app object methods
  app.all = (route, ...handlers) => { app.router.all(route, ...handlers); return app }
  app.disable = (name) => { app.appVars[name] = false; return app }
  app.disabled = (name) => { return !app.appVars[name] }
  app.enable = (name) => { app.appVars[name] = true; return app }
  app.enabled = (name) => { return !!app.appVars[name] }
  app.engine = () => app // stubbed out
  app.listen = () => {} // stubbed out
  httpVerbs.forEach(method => { // app.METHOD
    app[method] = (route, ...handlers) => { app.router[method](route, ...handlers); return app }
  })
  app.get = (route, ...handlers) => { // in the express docs, this method is overloaded and can be used for more than one thing based on the number of arguments
    if (!handlers.length) return app.appVars[route] // app.get('setting name') reads a setting
    app.router.get(route, ...handlers)
    return app
  }
  app.param = (name, callback) => { app.router.param(name, callback); return app }
  app.path = () => (app.parent ? app.parent.path() : '') + app.mountpath // see https://expressjs.com/en/5x/api.html#app.path
  // app.render will be defined below
  app.route = (route) => app.router.route(route)
  app.set = (name, val) => { app.appVars[name] = val; return app }
  app.use = (...args) => {
    const hasPath = isPathArgument(args[0])
    const path = hasPath ? args[0] : '/'
    app.router.use(...args)
    // mounting an app on another app makes it a sub-app, which gets told where it was mounted
    for (const handle of flattenHandlers(hasPath ? args.slice(1) : args)) {
      if (handle?.singlePageExpressApp) {
        handle.mountpath = path
        handle.parent = app
        app.mounted.push(handle)
        handle.emit('mount', app)
      }
    }
    return app
  }
  app.triggerRoute = handleRoute // single-page-express-exclusive method

  // #endregion

  // #region request object

  const defaultReq = {} // this is later extended during a "request" cycle

  // request object properties
  defaultReq.app = app
  defaultReq.baseUrl = '' // set at runtime to the path a router or sub-app was mounted at
  // req.body is defined at runtime below
  // req.cookies is defined at runtime below
  defaultReq.fresh = true // stubbed out
  defaultReq.hostname = window.location.hostname
  defaultReq.ip = '127.0.0.1' // stubbed out
  defaultReq.ips = [] // stubbed out
  // req.method is defined at runtime below
  // req.originalUrl is defined at runtime below
  // req.params is defined at runtime below
  // req.path is defined at runtime below
  // req.protocol is defined at runtime below
  // req.query is defined at runtime below
  // req.res is set for each request, along with the response object it gets
  // req.route is defined at runtime below
  // req.secure is defined at runtime below
  defaultReq.signedCookies = {} // stubbed out
  defaultReq.stale = false // stubbed out
  // req.subdomains is defined at runtime below
  defaultReq.xhr = true // stubbed out

  // request object methods
  defaultReq.accepts = () => {} // stubbed out
  defaultReq.acceptsCharsets = () => {} // stubbed out
  defaultReq.acceptsEncodings = () => {} // stubbed out
  defaultReq.acceptsLanguages = () => {} // stubbed out
  defaultReq.get = () => {} // stubbed out
  defaultReq.is = () => {} // stubbed out
  defaultReq.param = function (name, defaultValue) { // deprecated in express, but it is still there, so it is still here
    if (this.params?.[name] !== undefined) return this.params[name]
    if (this.body?.[name] !== undefined) return this.body[name]
    if (this.query?.[name] !== undefined) return this.query[name]
    return defaultValue
  }
  defaultReq.range = () => {} // stubbed out

  // properties and methods from the native Node.js http.IncomingMessage API that express's request object inherits from; they are stubbed out so that a route written against them does not crash when it is reused on the frontend; see https://nodejs.org/api/http.html#class-httpincomingmessage
  defaultReq.aborted = false
  defaultReq.complete = true
  defaultReq.connection = null
  defaultReq.headers = {}
  defaultReq.headersDistinct = {}
  defaultReq.httpVersion = '1.1'
  defaultReq.httpVersionMajor = 1
  defaultReq.httpVersionMinor = 1
  defaultReq.rawHeaders = []
  defaultReq.rawTrailers = []
  defaultReq.socket = null
  defaultReq.statusCode = null
  defaultReq.statusMessage = null
  defaultReq.trailers = {}
  defaultReq.trailersDistinct = {}
  // req.url is defined at runtime below
  defaultReq.destroy = function () { return this }
  defaultReq.setTimeout = function () { return this }

  // the readable stream methods http.IncomingMessage inherits; there is no request body stream in the browser, so they do nothing; see https://nodejs.org/api/stream.html#class-streamreadable
  defaultReq.destroyed = false
  defaultReq.readable = false
  defaultReq.readableEnded = true
  defaultReq.isPaused = () => false
  defaultReq.pause = function () { return this }
  defaultReq.pipe = (destination) => destination
  defaultReq.read = () => null
  defaultReq.resume = function () { return this }
  defaultReq.setEncoding = function () { return this }
  defaultReq.unpipe = function () { return this }
  defaultReq.unshift = () => {}
  defaultReq.wrap = function () { return this }
  defaultReq.addListener = function () { return this }
  defaultReq.emit = () => false
  defaultReq.off = function () { return this }
  defaultReq.on = function () { return this }
  defaultReq.once = function () { return this }
  defaultReq.removeAllListeners = function () { return this }
  defaultReq.removeListener = function () { return this }

  // new properties
  defaultReq.singlePageExpress = true

  // #endregion

  // #region response object

  // writes a cookie the way express's res.cookie does, for document.cookie
  function serializeCookie (name, value, options) {
    const { domain, encode = encodeURIComponent, expires, httpOnly, maxAge, path = '/', partitioned, priority, secure, signed, sameSite } = options
    let cookieString = `${encode(name)}=${encode(value)}`
    if (maxAge !== undefined && maxAge !== null && !Number.isNaN(Number(maxAge))) {
      // express takes maxAge in milliseconds, and sets both an expiry date and a max-age in seconds from it
      cookieString += `; max-age=${Math.floor(Number(maxAge) / 1000)}`
      cookieString += `; expires=${new Date(Date.now() + Number(maxAge)).toUTCString()}`
    } else if (expires instanceof Date) cookieString += `; expires=${expires.toUTCString()}`
    if (domain) cookieString += `; domain=${domain}`
    if (path) cookieString += `; path=${path}`
    if (secure) cookieString += '; secure'
    if (sameSite) cookieString += `; SameSite=${sameSite === true ? 'Strict' : sameSite}`
    if (partitioned) cookieString += '; Partitioned'
    if (priority) cookieString += `; Priority=${priority}`
    if (httpOnly) warnOnce('httpOnly', 'single-page-express: a cookie set from the browser cannot be HttpOnly, and the browser ignores any cookie that asks to be, so the HttpOnly flag was left off.')
    if (signed) warnOnce('signed', 'single-page-express: signed cookies are not supported in the browser, so the cookie was set unsigned.')
    return cookieString
  }

  // every request gets a response object of its own, so a navigation that starts while another is still rendering cannot change what the other one renders, or where
  function createResponse () {
    const res = {}

    // response object properties
    res.app = app
    res.headersSent = false // nothing is ever sent over the wire, so headers are never sent
    res.locals = {}

    // headers have no meaning in the browser, but they are recorded so that a route that sets one and reads it back behaves consistently
    const headers = new Map() // keyed by lowercased header name, holding the name as written and its value
    const headerKey = (name) => ('' + name).toLowerCase()
    // res.req defined at runtime below

    // response object methods
    res.append = (name, value) => {
      const existing = headers.get(headerKey(name))?.value
      if (existing === undefined) return res.set(name, value)
      return res.set(name, [].concat(existing).concat(value))
    }
    res.attachment = () => { return res } // stubbed out
    res.cookie = (name, value, options = {}) => {
      // as in express, an object is stored as json, marked with a `j:` prefix that req.cookies reads back
      const stored = value !== null && typeof value === 'object' ? 'j:' + JSON.stringify(value) : String(value)
      document.cookie = serializeCookie(name, stored, options)
      return res
    }
    res.clearCookie = (name, options = {}) => {
      document.cookie = serializeCookie(name, '', { ...options, maxAge: undefined, expires: new Date(0) }) // an expiry date in the past removes it
      return res
    }
    res.download = () => { return res } // stubbed out
    res.end = () => { res.writableEnded = true; res.writableFinished = true; return res } // nothing is sent over the wire, but the flags it sets are observable
    res.format = () => { return res } // stubbed out
    res.get = (name) => headers.get(headerKey(name))?.value
    res.json = (json) => {
      console.log(json)
      return res
    }
    res.jsonp = () => { return res } // stubbed out
    res.links = () => { return res } // stubbed out
    res.location = (url) => res.set('Location', url)
    res.redirect = (status, url) => {
      if (url === undefined) url = status // res.redirect(url) or res.redirect(status, url)
      else if (typeof status === 'number') res.statusCode = status
      res.set('Location', url)
      const navigation = navigationOf.get(res)
      if (navigation?.controller.signal.aborted) return res // a later navigation has taken over
      // a redirect takes the place of the page that redirected in the history, as it does when a server redirects, so the back button doesn't land on a page that sends you straight forward again
      const history = res.req?.method !== 'get' ? 'push' : navigation?.history === 'none' ? 'none' : 'replace'
      handleRouteFromPage({ route: url, history, browserFallback: true }) // a url no route handles is left to the browser to load
      return res
    }
    // res.render is defined below
    res.send = () => { return res } // stubbed out
    res.sendFile = () => { return res } // stubbed out
    res.sendStatus = () => { return res } // stubbed out
    res.set = (name, value) => {
      if (name && typeof name === 'object') { // res.set() accepts an object of several headers at once
        for (const [key, val] of Object.entries(name)) res.set(key, val)
        return res
      }
      headers.set(headerKey(name), { name, value })
      return res
    }
    res.header = res.set // express aliases these
    res.status = (code) => { res.statusCode = code; return res }
    res.type = (type) => res.set('Content-Type', type)
    res.vary = (field) => res.append('Vary', field)

    // properties and methods from the native Node.js http.ServerResponse and http.OutgoingMessage APIs that express's response object inherits from; nothing is ever written to a socket in the browser, so these record what they are given where that is observable and otherwise do nothing; see https://nodejs.org/api/http.html#class-httpserverresponse
    res.connection = null
    res.finished = false
    res.sendDate = true
    res.socket = null
    res.statusCode = 200
    res.statusMessage = 'OK'
    res.strictContentLength = false
    res.writableEnded = false
    res.writableFinished = false
    res.addTrailers = () => {}
    res.appendHeader = (name, value) => res.append(name, value)
    res.cork = () => {}
    res.uncork = () => {}
    res.flushHeaders = () => {}
    res.getHeader = (name) => headers.get(headerKey(name))?.value
    res.getHeaderNames = () => [...headers.values()].map(header => headerKey(header.name))
    res.getHeaders = () => Object.fromEntries([...headers.values()].map(header => [headerKey(header.name), header.value]))
    res.hasHeader = (name) => headers.has(headerKey(name))
    res.removeHeader = (name) => { headers.delete(headerKey(name)) }
    res.setHeader = (name, value) => { headers.set(headerKey(name), { name, value }); return res }
    res.setTimeout = () => res
    res.write = () => true
    res.writeContinue = () => {}
    res.writeEarlyHints = () => {}
    res.writeHead = (statusCode, statusMessage, suppliedHeaders) => {
      res.statusCode = statusCode
      if (typeof statusMessage === 'string') res.statusMessage = statusMessage
      else suppliedHeaders = statusMessage
      if (suppliedHeaders) for (const [name, value] of Object.entries(suppliedHeaders)) res.setHeader(name, value)
      return res
    }
    res.writeProcessing = () => {}
    res.destroy = () => res
    res.destroyed = false
    res.writable = true
    res.addListener = () => res
    res.emit = () => false
    res.off = () => res
    res.on = () => res
    res.once = () => res
    res.removeAllListeners = () => res
    res.removeListener = () => res

    res.render = app.render // they are slightly different methods in express but there is no reason to differentiate between them here
    return res
  }

  // #endregion

  // #region single-page-express methods

  // the routing settings the route matchers are compiled against, read fresh so that changing them later still takes effect
  function routingSettings () {
    return {
      expressVersion: app.expressVersion,
      sensitive: !!app.appVars['case sensitive routing'], // express matches routes case insensitively unless case sensitive routing is enabled
      strict: !!app.appVars['strict routing']
    }
  }

  // what a page's scroll position is remembered under: its route, query string included, and the body it was requested with, if any, since a route showing whatever its body names is a different page for each body
  function pageKeyFor (route, body) {
    if (body === undefined) return route
    try {
      return `${route} ${JSON.stringify(body)}`
    } catch {
      return route // (a body that can't be written out shares its route's scroll position)
    }
  }

  // records a navigation in the history: kind is 'push' for a new entry, 'replace' to replace the current one, or 'none'
  function recordHistory (kind, entry) {
    if (kind === 'none' || app.historyMode === 'none') return
    if (app.historyMode === 'memory') {
      // the page the app started on gets an entry of its own, as it does in the browser's history, so the back button can return to it; the url is left alone in a memory history, so it still names that page
      if (!memoryHistory.entries.length) {
        memoryHistory.entries.push({ route: window.location.pathname + window.location.search, method: 'get' })
        memoryHistory.index = 0
      }
      if (kind === 'replace') memoryHistory.entries[memoryHistory.index] = entry
      else {
        memoryHistory.entries.splice(memoryHistory.index + 1) // a new entry drops the ones that were ahead of the current one, as a browser does
        memoryHistory.entries.push(entry)
        memoryHistory.index++
      }
      return
    }
    const index = kind === 'replace' ? shared.currentIndex : shared.currentIndex + 1
    const state = { index, route: entry.route, method: entry.method } // the route, query string included, and the body are kept so the back and forward buttons can ask for the page again exactly as it was asked for
    if (entry.body !== undefined) state.body = entry.body
    const write = (state) => kind === 'replace' ? window.history.replaceState(state, '', entry.route) : window.history.pushState(state, '', entry.route)
    try {
      try {
        write(state)
      } catch (error) {
        if (error.name !== 'DataCloneError') throw error
        delete state.body // a body the history can't store is left out of it, so going back to the page asks for it without one
        write(state)
      }
    } catch (error) {
      // a browser that won't let the url be changed, as some won't for a page loaded from a file, is given a history of the app's own instead
      warnOnce('historyRefused', `single-page-express: the browser refused to record a navigation in its history (${error.message}), so navigations are recorded in a history of the app's own from now on, which app.back() and app.forward() move through. pass history: 'memory' to start out that way.`)
      app.historyMode = 'memory'
      recordHistory(kind, entry)
      return
    }
    shared.currentIndex = index
    if (kind === 'push') shared.highestIndex = index
  }

  // moves through the history by step entries, as the back and forward buttons do; resolves with true once the page moved to has rendered, or false if there was no entry to move to
  function traverse (step) {
    if (app.historyMode === 'memory') {
      const entry = memoryHistory.entries[memoryHistory.index + step]
      if (!entry) return Promise.resolve(false)
      memoryHistory.index += step
      return handleRoute({ ...entry, skipHistory: true, reloadIfUnhandled: true, backButtonPressed: step < 0, forwardButtonPressed: step > 0 }).then(() => true)
    }
    if (app.historyMode === 'browser' && (step < 0 ? shared.currentIndex > 0 : shared.currentIndex < shared.highestIndex)) {
      return new Promise(resolve => {
        shared.pendingTraversal = resolve
        window.history.go(step)
      })
    }
    return Promise.resolve(false)
  }
  app.back = () => traverse(-1)
  app.forward = () => traverse(1)
  app.canGoBack = () => app.historyMode === 'memory' ? memoryHistory.index > 0 : app.historyMode === 'browser' && shared.currentIndex > 0
  app.canGoForward = () => app.historyMode === 'memory' ? memoryHistory.index < memoryHistory.entries.length - 1 : app.historyMode === 'browser' && shared.currentIndex < shared.highestIndex

  // splits a route into what routing needs from it, resolving it the way the browser resolves a link, so a relative or absolute url works as well as a path; null if it names another origin
  function parseRoute (route, settings) {
    let url
    try {
      url = resolveRoute(route)
    } catch {
      return null
    }
    if (url.protocol !== window.location.protocol || url.host !== window.location.host) return null
    let routeWithoutQuery = url.pathname
    if (!settings.strict && routeWithoutQuery.length > 1 && routeWithoutQuery.endsWith('/')) routeWithoutQuery = routeWithoutQuery.slice(0, -1) // remove trailing `/` if it exists and if strict routing is disabled
    return {
      route: url.pathname + url.search, // what is asked for, and recorded in the history
      pathname: url.pathname,
      routeWithoutQuery, // what the routes are matched against
      search: url.search,
      hash: url.hash // never sent to a server, so it's not part of the request, but it says where on the page to scroll to
    }
  }

  // true if a route in this app handles this method and route; only a route decides whether to hijack an event, since middleware alone must not turn every link into a single page navigation
  function appHandles (route, method) {
    const settings = routingSettings()
    const parsed = parseRoute(route, settings)
    return !!parsed && routerHandlesRequest(app.router, parsed.routeWithoutQuery, method, settings)
  }

  // if it's a registered route, fire its event; if it's not, let the browser handle it natively
  async function handleRoute (params) {
    const method = params.method ? ('' + params.method).toLowerCase() : 'get' // http method from the request
    const settings = routingSettings()
    const parsed = parseRoute(params.route, settings)

    if (!parsed || !routerHandlesRequest(app.router, parsed.routeWithoutQuery, method, settings)) {
      if (params.reloadIfUnhandled) window.location.reload() // a page gone back or forward to that no route shows is loaded by the browser, as it would have been without the app
      else if (params.browserFallback) window.location.assign(new URL('' + params.route, document.baseURI).href) // a redirect to somewhere no route handles is too
      else if (!params.event && !params.fromPage) console.warn(`single-page-express: app.triggerRoute was asked for ${method.toUpperCase()} ${params.route}, which no route handles, so nothing happened.`)
      return
    }

    // it's a registered route, so hijack the event
    params.event?.preventDefault()
    const { route, routeWithoutQuery, hash } = parsed

    // each navigation is tracked; see supersede
    const navigation = { controller: new window.AbortController(), renders: [], history: params.skipHistory ? 'traversal' : (params.history || 'push') }

    // show top bar
    scheduleTopbar(routeWithoutQuery, navigation)

    try {
      // save scroll position of current page before moving to the next page, unless scroll restoration is off, which saves measuring every element with an id on every navigation
      if (app.scrollRestoration) {
        app.urls[currentRoute] = {
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          scrollingChildContainers: {}
        }

        // save scroll position of child containers that scroll too, so long as they have ids
        for (const scrollingChildContainer of document.querySelectorAll('[id]')) {
          if (scrollingChildContainer.scrollHeight > scrollingChildContainer.clientHeight || scrollingChildContainer.scrollWidth > scrollingChildContainer.clientWidth) {
            app.urls[currentRoute].scrollingChildContainers[scrollingChildContainer.id] = {
              scrollX: scrollingChildContainer.scrollLeft,
              scrollY: scrollingChildContainer.scrollTop
            }
          }
        }
      }
      // remember what has focus on the page being left: the link that was clicked, the button that submitted the form, or else whatever had focus, such as a button whose handler called app.triggerRoute
      //
      // a page left by going back or forward keeps what it had, since focus there is usually just where the last render put it, and recording that would forget the link that was actually followed from the page
      if (app.manageFocus && !params.backButtonPressed && !params.forwardButtonPressed) {
        const trigger = (params.event?.type === 'click' ? params.event.target.closest?.('a[href]') : params.event?.submitter) || document.activeElement
        focusOnLeaving.set(currentRoute, describeElement(trigger))
      }

      const pageKey = pageKeyFor(route, params.body)
      navigation.pageKey = pageKey
      if (method === 'get') currentRoute = pageKey // from here on, this is the page on screen; any other method makes its page current only once it renders, since a form posted to a route that renders nothing leaves the page it was on showing

      // record the navigation in the history; a hash is kept in the url, as the browser would keep it
      if (method === 'get') recordHistory(params.skipHistory ? 'none' : (params.history || 'push'), { route: route + hash, method, body: params.body })

      // build request and response objects
      const req = { ...defaultReq }
      const res = createResponse()
      req.res = res
      navigationOf.set(res, navigation)
      req.signal = navigation.controller.signal // aborted once a later navigation supersedes this one, so a route doing slow work can stop
      if (params.backButtonPressed || params.forwardButtonPressed) navigation.returnFocusTo = focusOnLeaving.get(pageKey) // going back or forward to a page puts focus back where it was when the page was left
      if (method === 'get') supersede(navigation)

      // req.body
      if (params.parseBody || params.body) {
        const form = params.form || (params.event?.target?.tagName === 'FORM' ? params.event.target : null) // it's possible to submit the form using app.triggerRoute, in which case there won't be form data
        if (form) {
          const entries = [...new FormData(form).entries()]
          const submitter = params.submitter || params.event?.submitter
          if (submitter?.name) entries.push([submitter.name, submitter.value]) // add which button was clicked to req.body
          req.body = entriesToObject(entries) // convert the form entries into key/value pairs
        } else if (params.body) req.body = params.body // use manually submitted request body if it is provided instead
        else req.body = {} // otherwise set req.body to an empty object
        if (app.expressVersion > 4 && req.body && Object.keys(req.body).length === 0) req.body = undefined // if req.body is an empty object and the express version is 5+ then set req.body to undefined to match the express api
      }

      // req.cookies
      req.cookies = {}
      for (const cookie of document.cookie.split('; ')) {
        const separator = cookie.indexOf('=')
        if (separator < 1) continue // skip an empty cookie jar and any malformed entries
        let value = decodeParam(cookie.slice(separator + 1)) // cookie values are allowed to contain `=`; one that isn't valid percent encoding, which other code on the page may have set, is left as it is
        if (value.startsWith('j:')) { // a json cookie, as res.cookie writes an object
          try {
            value = JSON.parse(value.slice(2))
          } catch {}
        }
        req.cookies[decodeParam(cookie.slice(0, separator))] = value
      }

      req.method = method
      req.originalUrl = route

      req.params = {} // the dispatcher fills this in from each layer that matches as it walks the stack

      // req.path and req.protocol
      req.path = parsed.pathname // the path asked for, which the url may not show: a memory history leaves it alone, and only a get changes it
      req.protocol = window.location.protocol.replace(':', '') // express reports the protocol without a trailing colon

      // req.query
      if (app.appVars['query parser']) req.query = entriesToObject(new URLSearchParams(parsed.search)) // convert the query string into key/value pairs

      req.secure = req.protocol === 'https'

      // req.subdomains; express reports none for an ip address
      const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(req.hostname) || req.hostname.includes(':')
      const hostnameParts = req.hostname.split('.')
      const subdomainOffset = Math.max(0, parseInt(app.appVars['subdomain offset']) || 0)
      req.subdomains = isIpAddress ? [] : hostnameParts.slice(0, Math.max(0, hostnameParts.length - subdomainOffset)).reverse()

      // attach req object to res
      res.req = req

      // pass along whether the back button or forward button was pressed
      req.backButtonPressed = params.backButtonPressed
      req.forwardButtonPressed = params.forwardButtonPressed

      // add back/forward button classes to the html element
      const htmlEl = document.querySelector('html')
      if (params.backButtonPressed) {
        htmlEl.classList.add('backButtonPressed')
        htmlEl.classList.remove('forwardButtonPressed')
      } else if (params.forwardButtonPressed) {
        htmlEl.classList.remove('backButtonPressed')
        htmlEl.classList.add('forwardButtonPressed')
      } else {
        htmlEl.classList.remove('backButtonPressed')
        htmlEl.classList.remove('forwardButtonPressed')
      }

      // walk the middleware and route stack
      req.url = routeWithoutQuery
      req.baseUrl = ''
      req.singlePageExpressCalledParams = new Map() // tracks which param callbacks have already run for this request
      const unhandledError = await dispatchRequest(app.router, req, res, settings, routeWithoutQuery)
      if (unhandledError) { // nothing in the stack handled the error: a navigation triggered by app.triggerRoute rejects with it, and one triggered by the page is reported the way express's default error handler would
        if (!params.event && !params.fromPage) throw unhandledError
        console.error('single-page-express: unhandled error in a route or middleware:')
        console.error(unhandledError)
      }

      // scroll the page appropriately
      const scrollPage = () => {
        // a new visit to a url with a hash goes to the element it names, as the browser would
        const hashElement = hash && !params.backButtonPressed && !params.forwardButtonPressed ? document.getElementById(decodeParam(hash.slice(1))) : null
        if (hashElement) hashElement.scrollIntoView()
        else if (!app.scrollRestoration) { // with scroll restoration off, the page is only scrolled when asked to be
          if (res.resetScroll || app.alwaysScrollTop) window.scrollTo(0, 0)
        } else if (!app.urls[pageKey] || res.resetScroll || app.alwaysScrollTop) { // if this page has never been visited before or res.resetScroll or app.alwaysScrollTop is present
          window.scrollTo(0, 0) // scroll to the top
          if (res.resetScroll && app.urls[pageKey]) {
            delete app.urls[pageKey].scrollX
            delete app.urls[pageKey].scrollY
            delete app.urls[pageKey].scrollingChildContainers
          }
        } else if (app.urls[pageKey]) { // if this page has been visited before
          window.scrollTo(app.urls[pageKey].scrollX || 0, app.urls[pageKey].scrollY || 0) // restore the previous scroll position
          // restore the position of scrollable containers
          for (const scrollingChildContainer in app.urls[pageKey].scrollingChildContainers) {
            if (document.getElementById(scrollingChildContainer)) {
              document.getElementById(scrollingChildContainer).scrollTo(app.urls[pageKey].scrollingChildContainers[scrollingChildContainer].scrollX || 0, app.urls[pageKey].scrollingChildContainers[scrollingChildContainer].scrollY || 0)
            }
          }
        }
        res.resetScroll = null // clear this var so it does not persist on the next request; allow routes to opt-in

        // a backstop: the bar is normally taken down the moment the render has markup, which is well before this, but a navigation that settles without having got that far should not leave one on screen
        contentReady()
      }
      // the render runs this once its update is done, because it is the only thing that knows when that is
      pageSettledCallback = scrollPage

      // awaiting app.triggerRoute waits for whatever the route rendered to be on the page, render callback included
      await Promise.all(navigation.renders)
      if (navigation.customRender && !navigation.controller.signal.aborted) claimPageSettledCallback()() // a custom render method can't settle the page itself, so it's settled once it's done
    } finally {
      // a navigation that rendered nothing, failed, or whose render failed has nothing more to report, so its bar comes down
      if (topbarOwner === navigation) contentReady()
    }
  }

  // a navigation triggered by the page itself rather than by app.triggerRoute: nothing is waiting on it, so what goes wrong is reported rather than thrown
  function handleRouteFromPage (params) {
    handleRoute({ ...params, fromPage: true }).catch(error => {
      console.error('single-page-express: unhandled error while handling a navigation:')
      console.error(error)
    })
  }

  // runs the supplied html validator against post-rendered markup and reports whatever it finds; the validator is supplied by the user rather than bundled, so that people who do not want it pay nothing for it; see the docs for htmlValidator
  function validateMarkup (markup, template) {
    if (!app.htmlValidator) return null

    let report
    try {
      if (typeof app.htmlValidator.validateStringSync === 'function') report = app.htmlValidator.validateStringSync(markup)
      else if (typeof app.htmlValidator.validateString === 'function') report = app.htmlValidator.validateString(markup)
      else {
        console.error('single-page-express: the htmlValidator supplied has neither a `validateStringSync` nor a `validateString` method; supply an html-validate instance or something with a compatible api.')
        app.htmlValidator = null // there is no point complaining about this on every render
        return null
      }
    } catch (error) {
      console.error(`single-page-express: the htmlValidator threw while checking the template: ${template}`)
      console.error(error)
      return null
    }

    // a validator that works asynchronously is still reported, but it never delays the render
    if (report && typeof report.then === 'function') {
      report.then(resolved => reportHtmlValidation(resolved, template), error => {
        console.error(`single-page-express: the htmlValidator rejected while checking the template: ${template}`)
        console.error(error)
      })
      return report
    }

    reportHtmlValidation(report, template)
    return report
  }

  // logs the messages in an html validation report; validation never blocks a render, it only tells you what is wrong
  function reportHtmlValidation (report, template) {
    if (!report || report.valid) return
    for (const result of report.results || []) {
      for (const message of result.messages || []) {
        const rule = message.ruleId ? ` [${message.ruleId}]` : ''
        const text = `single-page-express: invalid html in the post-rendered template '${template}' at line ${message.line}, column ${message.column}: ${message.message}${rule}`
        if (message.severity === 1) console.warn(text) // html-validate uses 1 for warnings and 2 for errors
        else console.error(text)
      }
    }
  }

  // app.render implements the express api on the surface, then prescribes some default behavior specific to this module, provides a default method for dom manipulation, and allows for a user to override the default dom manipulation behaviors
  //
  // it returns a promise that settles once the render is on the page and its callback, if it returned a promise, has settled, which is what awaiting app.triggerRoute waits for. a render belonging to a navigation that a later one has superseded is not written to the page
  app.render = function (template, model, callback) {
    if (typeof model === 'function') { // res.render(view, callback)
      callback = model
      model = undefined
    }

    // what the render reads its options from and clears them on: the response it was called on, or the app. called detached, there is neither, and the window, which a function called without a `this` gets outside strict mode, mustn't stand in for them
    const context = this && typeof this === 'object' && this !== window ? this : {}

    // as in express, the template sees app.locals, then res.locals for res.render, then the model, each overriding the one before
    model = { ...app.locals, ...(context !== app ? context.locals : undefined), ...model }

    // the navigation this render belongs to, if it's being called as res.render rather than as app.render
    const navigation = navigationOf.get(context)
    if (navigation?.controller.signal.aborted) return Promise.resolve()
    if (navigation) {
      supersede(navigation)
      currentRoute = navigation.pageKey // the page it renders is the one on screen now, whatever the method that asked for it
    }
    let finish
    let fail
    const rendered = new Promise((resolve, reject) => { finish = resolve; fail = reject })
    navigation?.renders.push(rendered)
    const superseded = () => !!navigation?.controller.signal.aborted

    // clear all `this` variables so they do not persist but store local copies for this method invocation's use
    const thisTitle = context.title
    const thisBeforeRender = context.beforeRender
    const thisTarget = context.target
    const thisAppendTargets = context.appendTargets
    const thisFocus = context.focus
    const thisAnnounce = context.announce
    const thisRemoveMetaTags = context.removeMetaTags
    const thisRemoveStyleTags = context.removeStyleTags
    const thisRemoveLinkTags = context.removeLinkTags
    const thisRemoveScriptTags = context.removeScriptTags
    const thisRemoveBaseTags = context.removeBaseTags
    const thisRemoveTemplateTags = context.removeTemplateTags
    const thisRemoveHeadTags = context.removeHeadTags
    const thisSkipViewTransition = context.skipViewTransition
    const thisUpdateDelay = context.updateDelay
    const thisAfterRender = context.afterRender
    context.title = null
    context.beforeRender = null
    context.target = null
    context.appendTargets = null
    context.focus = null
    context.announce = null
    context.removeMetaTags = null
    context.removeStyleTags = null
    context.removeLinkTags = null
    context.removeScriptTags = null
    context.removeBaseTags = null
    context.removeTemplateTags = null
    context.removeHeadTags = null
    context.skipViewTransition = null
    context.updateDelay = null
    context.afterRender = null

    const postRenderCallbacks = () => {
      // fire post-render callback for this template if it exists
      if (app.postRenderCallbacks[template]) {
        if (typeof app.postRenderCallbacks[template] === 'function') {
          app.postRenderCallbacks[template](model)
        } else console.error(`single-page-express: post-render callback for ${template} is not a function.`)
      }

      // fire a post-render callback registered for all templates if it exists
      for (const key in app.postRenderCallbacks) {
        if (key.startsWith('*')) { // this allows both * and *all syntax for both express 4 and 5 compatibility
          if (typeof app.postRenderCallbacks[key] === 'function') app.postRenderCallbacks[key](model)
          else console.error(`single-page-express: post-render callback for ${key} is not a function.`)
          break
        }
      }
    }

    if (options.renderMethod) {
      // execute user-supplied render method if it is provided; if it returns a promise, the render is done once that settles
      let result
      try {
        result = options.renderMethod(template, model, callback)
      } catch (error) {
        fail(error)
        return rendered
      }
      postRenderCallbacks()
      Promise.resolve(result).then(() => {
        if (navigation) navigation.customRender = true // (so the navigation settles the page itself, since a custom render method has no way to)
        finish()
      }, fail)
    } else {
      // execute default render method if the user does not supply one
      let err

      // if no templates exist at all, log the render method arguments to the console and display a warning that no templates are loaded
      if (!err && !app.templates) {
        err = 'single-page-express: no templates are loaded.'
        console.log('template:', template)
        console.log('model:', model)
      }

      if (!err && typeof app.templatingEngine?.render !== 'function') {
        err = 'single-page-express: no template engine is loaded or the engine supplied does not have a `render` method; please use a templating engine that is compatible with Express'
        console.error(err)
      }

      if (!err && !app.templates[template]) {
        err = `single-page-express: attempted to render template which does not exist: ${template}`
        console.error(err)
      }

      let markup = ''
      let htmlValidation = null
      let updating = false // whether the page is going to be updated, which finishes the render once it has been
      if (!err) {
        // render the template with the chosen templating system
        try {
          markup = app.templatingEngine.render(template, model)
          htmlValidation = validateMarkup(markup, template) // check the post-rendered markup if a validator was supplied
        } catch (error) {
          const msg = `single-page-express: error parsing post-rendered template: ${template}`
          console.error(msg)
          console.error(error.message)
          err = msg + '\n' + error.message
        }

        if (!err) {
          // build a dom from the rendered markup
          let doc
          try {
            parser = parser || new window.DOMParser()
            doc = parser.parseFromString(markup, 'text/html')
          } catch (error) {
            const msg = `single-page-express: error parsing post-rendered template: ${template}`
            console.error(msg)
            console.error(error.message)
            err = msg + '\n' + error.message
          }

          if (!err) {
            // replace title tag with the new one
            if (thisTitle) { // check if res.title is set
              if (document.querySelector('title')) { // check if the title element exists
                document.querySelector('title').textContent = thisTitle // replace the page title with the new title from res.title
              }
            } else if (doc.querySelector('title') && document.querySelector('title')) { // otherwise check if a <title> tag exists in the template
              document.querySelector('title').textContent = doc.querySelector('title').textContent // if so, replace the page title with the new title from the <title> tag
            }

            // determine the targets
            let targets
            if (thisTarget) {
              if (Array.isArray(thisTarget)) targets = thisAppendTargets ? app.defaultTargets.concat(thisTarget) : thisTarget
              else targets = thisAppendTargets ? app.defaultTargets.concat([thisTarget]) : [thisTarget]
            } else targets = app.defaultTargets

            // call beforeRender methods if they exist
            const beforeAfterRenderArg = {
              model,
              markup,
              doc,
              targets,
              htmlValidation
            }
            if (app.beforeEveryRender && typeof app.beforeEveryRender === 'function') app.beforeEveryRender(beforeAfterRenderArg) // call app.beforeEveryRender function if it exists
            if (thisBeforeRender && typeof thisBeforeRender === 'function') thisBeforeRender(beforeAfterRenderArg) // call res.beforeRender function if it exists

            // remove tags from the head tag if any res.remove* properties are set
            if (thisRemoveMetaTags) for (const tag of document.querySelectorAll('head meta')) tag.remove() // res.removeMetaTags
            if (thisRemoveStyleTags) for (const tag of document.querySelectorAll('head style')) tag.remove() // res.removeStyleTags
            if (thisRemoveLinkTags) for (const tag of document.querySelectorAll('head link')) tag.remove() // res.removeLinkTags
            if (thisRemoveScriptTags) for (const tag of document.querySelectorAll('head script')) tag.remove() // res.removeScriptTags
            if (thisRemoveBaseTags) for (const tag of document.querySelectorAll('head base')) tag.remove() // res.removeBaseTags
            if (thisRemoveTemplateTags) for (const tag of document.querySelectorAll('head template')) tag.remove() // res.removeTemplateTags
            if (thisRemoveHeadTags) for (const tag of document.querySelectorAll('head > :not(title)')) tag.remove() // res.removeHeadTags

            // update the attributes of the html tag and head tag; preexisting attributes will not be removed; only new ones added or old ones updated
            for (const attrib of doc.documentElement.attributes) document.documentElement.setAttribute(attrib.name, attrib.value)
            for (const attrib of doc.head.attributes) document.head.setAttribute(attrib.name, attrib.value)

            // add any new tags to the head tag from the new page that aren't present in the previous page
            const oldHeadElements = Array.from(document.head.children)
            const newHeadElements = Array.from(doc.head.children)
            const oldHeadElementsStrings = oldHeadElements.map(el => el.outerHTML) // for comparison
            const diffElements = newHeadElements.filter(el => !oldHeadElementsStrings.includes(el.outerHTML) && !(el.nodeName === 'TITLE' && document.querySelector('title'))) // figure out which head elements are new; the title has been dealt with already

            // wait until new stylesheets finish loading before updating the DOM to prevent a FOUC https://en.wikipedia.org/wiki/Flash_of_unstyled_content
            //
            // only a stylesheet is waited for: most other kinds of link, such as canonical, alternate, prev and next, fetch nothing and so never fire a load or error event at all
            const loadPromises = []
            for (const linkTag of diffElements) {
              if (linkTag.nodeName !== 'LINK' || !linkTag.relList.contains('stylesheet')) continue
              loadPromises.push(new Promise((resolve) => { linkTag.addEventListener('load', () => resolve()); linkTag.addEventListener('error', () => resolve()) })) // (one that fails to load mustn't hold the page back forever)
            }

            for (const tag of diffElements) {
              // a script from the parsed template is inert, so a new one is made in its place, with all of its attributes and its contents, which is what runs it
              if (tag.nodeName === 'SCRIPT' && !(tag.src && [...document.scripts].some(script => script.src === tag.src))) {
                const script = document.createElement('script')
                for (const attrib of tag.attributes) script.setAttribute(attrib.name, attrib.value)
                script.textContent = tag.textContent
                if (tag.src) {
                  script.async = tag.hasAttribute('async') // new scripts run in the order the template lists them, unless they ask not to
                  loadPromises.push(new Promise((resolve) => { script.addEventListener('load', () => resolve()); script.addEventListener('error', () => resolve()) })) // wait until it loads before updating the DOM, so the new page doesn't appear without it
                }
                document.head.appendChild(script)
              } else document.head.appendChild(tag) // if it's a script we've already seen before, it isn't run again
            }

            // update DOM after all link tags and script tags have finished loading
            updating = true
            Promise.all(loadPromises).then(() => {
              window.setTimeout(async () => {
                if (superseded()) return finish() // a later navigation has its own render to show
                let callbackResult
                let callbackError = null
                const domUpdate = () => {
                  let updatedATarget = false

                  // write the new markup into each target
                  for (const target of targets) {
                    const targetEl = document.querySelector(target)
                    if (!targetEl) { // the target must be a valid DOM element
                      const msg = `single-page-express: invalid target supplied: ${target}`
                      console.error(msg)
                      err = msg
                      continue
                    }
                    updatedATarget = true
                    const propertyToUpdate = targetEl.nodeName === 'BODY' ? 'innerHTML' : 'outerHTML' // if targetEl is a body tag, update innerHTML, otherwise outerHTML; this prevents duplicate head tags from being inserted into the DOM
                    if (doc.querySelector(target)) { // if the new template has an element with the same id as the target container, then that's the container we're writing to
                      targetEl[propertyToUpdate] = doc.querySelector(target).outerHTML // replace the target with the contents of the template's target id
                    } else if (doc.body) {
                      targetEl[propertyToUpdate] = doc.body.innerHTML // replace the target with the contents of body from the template
                    } else {
                      targetEl[propertyToUpdate] = doc.innerHTML // replace the target with the contents of the entire template
                    }
                  }

                  // the remaining work applies to the render as a whole, so it happens once after every target has been written
                  if (updatedATarget) {
                    if (app.announcePageChange && thisAnnounce !== false) announcePageChange() // res.announce = false skips this for one render
                    if (app.manageFocus && thisFocus !== false) setFocus() // res.focus = false skips this for one render

                    // call afterRender methods if they exist
                    if (typeof app.afterEveryRender === 'function') app.afterEveryRender(beforeAfterRenderArg) // call app.afterEveryRender function if it exists
                    if (typeof thisAfterRender === 'function') thisAfterRender(beforeAfterRenderArg) // call res.afterRender function if it exists
                  }

                  // call user-defined callback supplied to the render method if it exists. it's run here, as part of the update, but a promise it returns is waited for outside it, since a view transition waits on whatever its update returns
                  try {
                    if (callback && typeof callback === 'function') callbackResult = callback(err, markup)
                  } catch (error) {
                    callbackError = error
                  }

                  postRenderCallbacks()
                }

                // announce the page change to screen readers
                function announcePageChange () {
                  const announcementContentElement = document.querySelector('[data-page-title]') || document.querySelector('h1[aria-label]') || document.querySelector('h1') || document.querySelector('title')
                  if (!announcementContentElement) return // there is nothing meaningful to announce
                  let liveRegion = document.getElementById(ariaLiveRegionId)
                  if (!liveRegion) {
                    liveRegion = document.createElement('p')
                    liveRegion.id = ariaLiveRegionId
                    liveRegion.setAttribute('aria-live', 'assertive')
                    liveRegion.setAttribute('aria-atomic', 'true')
                    Object.assign(liveRegion.style, ariaLiveRegionStyles)
                    document.body.appendChild(liveRegion)
                  }
                  liveRegion.textContent = '' // clear before announcing
                  liveRegion.textContent = announcementContentElement.textContent
                }

                // set browser focus to the declared focus element, or else, on going back or forward, to what had focus when the page was left, or else to an autofocus element, or else to the first target
                function setFocus () {
                  const validElementsForOutline = ['A', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'FIELDSET'] // list of elements that are okay to have a visible outline (mostly a problem in just safari; other browsers' default styles don't apply outlines to literally everything that is `focus()`ed)
                  const declaredFocusEl = thisFocus ? document.querySelector(thisFocus) : null
                  if (!declaredFocusEl && returnFocus()) return
                  let focusEl = declaredFocusEl || document.body.querySelector('[autofocus]') // see if there's a declared focus element
                  if (focusEl?.closest('[inert], [aria-disabled="true"], [aria-hidden="true"]')) focusEl = null // don't focus elements that have been declared inert
                  if (focusEl && focusEl !== document.activeElement) {
                    focusEl.focus() // only focus if not already focused
                    if (!validElementsForOutline.includes(focusEl.tagName)) focusEl.style.outline = 'none'
                  } else if (!focusEl) { // focus the target element instead (defined as the first element that appears in the targets array)
                    const targetEl = document.querySelector(targets[0])
                    if (!targetEl) return
                    // apply a tabindex attribute to allow focusing non-focusable elements. it stays on afterwards: an element that stops being focusable while it has focus loses it, which would undo this
                    const originalTabindex = targetEl.getAttribute('tabindex')
                    targetEl.setAttribute('tabindex', '-1')
                    targetEl.focus({ preventScroll: true })
                    if (!validElementsForOutline.includes(targetEl.tagName)) targetEl.style.outline = 'none'
                    if (originalTabindex !== null) targetEl.setAttribute('tabindex', originalTabindex)
                  }
                }
                // on going back or forward to a page, puts focus back on what had it when the page was left, so a keyboard user carries on from the link they followed rather than from the top of the page; says whether it could
                function returnFocus () {
                  const returnEl = findDescribedElement(navigation?.returnFocusTo)
                  if (!returnEl || returnEl.closest('[inert], [aria-disabled="true"], [aria-hidden="true"]')) return false
                  returnEl.focus({ preventScroll: app.scrollRestoration }) // with scroll restoration on, the page is about to be put back where it was, which focusing must not undo
                  return document.activeElement === returnEl // an element that can't take focus, or no longer can, is passed over
                }

                // this render claims whatever navigation is waiting on it, so that a transition interrupted by the next navigation settles its own page rather than consuming the one that interrupted it
                const settleThisPage = claimPageSettledCallback()
                await contentReady() // there is markup to show, so the top bar has finished reporting; let it play out before anything captures the page

                // someone whose system asks for reduced motion gets the update without a transition, unless the app says its transitions are fit for them
                const reducedMotion = !app.viewTransitionsWithReducedMotion && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                if (document.startViewTransition && !thisSkipViewTransition && !app.alwaysSkipViewTransition && !reducedMotion) {
                  currentViewTransition = document.startViewTransition(domUpdate)
                  currentViewTransition.finished.then(settleThisPage, settleThisPage) // a transition that is skipped or interrupted still has to settle the page
                  await currentViewTransition.updateCallbackDone.catch(() => {}) // (the update has run once this settles, whether or not the transition animates)
                } else {
                  domUpdate()
                  window.setTimeout(settleThisPage, parseInt(thisUpdateDelay) || parseInt(app.updateDelay) || 0) // give a css animation the same amount of time the update itself was given
                }
                if (callbackError) return fail(callbackError)
                Promise.resolve(callbackResult).then(finish, fail)
              }, parseInt(thisUpdateDelay) || parseInt(app.updateDelay) || 0)
            })
          }
        }
      }
      if (!updating) { // nothing is going to be written to the page, which has already been said; the callback still hears why, as it would in express
        if (typeof callback !== 'function') finish()
        else {
          try {
            Promise.resolve(callback(err, markup)).then(finish, fail)
          } catch (error) {
            fail(error)
          }
        }
      }
    }
    return rendered
  }

  // #endregion

  // #region start the router

  // this app gets the page's events, along with every other app on it; see shared
  shared.apps.push({ app, appHandles, handleRoute, handleRouteFromPage })

  // the page the user started on has no history state of its own, and without giving it one the back button cannot return to it
  if (app.historyMode === 'browser' && typeof window.history.state?.index !== 'number') {
    try {
      window.history.replaceState({ ...window.history.state, index: 0 }, '', window.location.href)
    } catch {} // (a browser that refuses is dealt with on the first navigation; see recordHistory)
  }

  if (!shared.listening) {
    shared.listening = true // the listeners are added once per page, however many apps are made, and however many copies of this module are loaded
    shared.currentIndex = window.history.state?.index ?? 0
    shared.highestIndex = shared.currentIndex // how far forward the history goes, which a new entry cuts back to itself

    // the app that handles a request the page makes: the most recently made app that isn't mounted on another one and has a route for it, so a sub-app made before the app it's mounted on doesn't get events meant for its parent
    const appFor = (route, method, historyMode) => {
      for (let index = shared.apps.length - 1; index >= 0; index--) {
        const entry = shared.apps[index]
        if (entry.app.parent || (historyMode && entry.app.historyMode !== historyMode)) continue
        if (entry.appHandles(route, method)) return entry
      }
      return null
    }
    const sameOrigin = (url) => url.protocol === window.location.protocol && url.host === window.location.host

    // listen for link navigation events
    document.addEventListener('click', (event) => {
      // a click anywhere inside a link follows it, unless it's a click the browser gives a meaning of its own: one that's already been handled, one with a modifier key or a button other than the main one (opening the link in a new tab or window), or one on a link to another window, a download, or another origin
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target.closest?.('a[href]')
      if (!link) return
      const target = link.getAttribute('target')
      if ((target && target !== '_self') || link.hasAttribute('download')) return
      let url
      try {
        url = resolveRoute(link.getAttribute('href')) // resolved as the browser would resolve it, so a relative or absolute url to this origin works as well as a path
      } catch {
        return
      }
      if (!sameOrigin(url)) return
      if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return // a link to a place on the page that's showing is left to the browser, which scrolls to it
      const route = url.pathname + url.search + url.hash
      appFor(route, 'get')?.handleRouteFromPage({ route, event })
    })

    // listen for form submits
    document.addEventListener('submit', (event) => {
      if (event.defaultPrevented) return // something else, such as validation, has stopped it
      const form = event.target
      const submitter = event.submitter
      // a button can override where its form goes, how, and to which window, as it can in the browser
      const target = submitter?.getAttribute('formtarget') ?? form.getAttribute('target')
      if (target && target !== '_self') return
      const method = (submitter?.getAttribute('formmethod') || form.getAttribute('method') || 'get').toLowerCase()
      if (method === 'dialog') return
      let url
      try {
        url = resolveRoute((submitter?.hasAttribute('formaction') ? submitter.getAttribute('formaction') : form.getAttribute('action')) ?? '') // a form with no action submits to the page it's on
      } catch {
        return
      }
      if (!sameOrigin(url)) return
      if (method === 'get') {
        // a get puts the form's fields in the query string, replacing any the action had, as the browser does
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
      // an entry without state of its own was made by the browser, for a link to a place on a page, so moving to or from one stays on the page that's showing, which the browser has already scrolled
      if (!state || typeof state.index !== 'number' || state.index === shared.currentIndex) return traversal?.(true)
      const backButtonPressed = state.index < shared.currentIndex
      const forwardButtonPressed = !backButtonPressed
      shared.currentIndex = state.index
      // the page is asked for again exactly as it was the first time: by its route, query string included, and with its body, if it had one
      const route = state.route ?? window.location.pathname + window.location.search
      const entry = appFor(route, 'get', 'browser') || [...shared.apps].reverse().find(candidate => !candidate.app.parent && candidate.app.historyMode === 'browser')
      if (!entry) return traversal?.(true)
      entry.handleRoute({
        route,
        method: 'get',
        body: state.body,
        fromPage: true,
        skipHistory: true, // skipHistory prevents adding a new entry to history when responding to a back/forward button request
        reloadIfUnhandled: true,
        backButtonPressed,
        forwardButtonPressed
      }).then(() => traversal?.(true), error => {
        console.error('single-page-express: unhandled error while handling a navigation:')
        console.error(error)
        traversal?.(true)
      })
    })
  }

  // #endregion

  return app
}

// see https://expressjs.com/en/5x/api.html#router
singlePageExpress.Router = (routerOptions) => createRouter(routerOptions)

// an html-validate config to hand the htmlValidator param, for anyone who does not want to work out which of its rules a rendered template can actually satisfy
//
// the two rules turned off here are about how markup is written by hand, and what gets checked is markup a templating engine produced rather than anything anybody typed: an engine that renders through the DOM, which most of them do in a browser, gets every boolean attribute written back with an empty value, so `defer` arrives as `defer=""` however the template spelled it and no edit to a template could satisfy them
//
// pass it as it is, or spread it into a config of your own; every rule that finds a real problem is left on
singlePageExpress.htmlValidateConfig = Object.freeze({
  extends: ['html-validate:recommended'],
  rules: Object.freeze({
    'attribute-boolean-style': 'off',
    'attribute-empty-style': 'off'
  })
})

module.exports = singlePageExpress
