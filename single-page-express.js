const { canTraverse, traverse } = require('./lib/history')
const { createNavigationHandlers } = require('./lib/navigation')
const listenForNavigations = require('./lib/pageEvents')
const createRender = require('./lib/render')
const { createRouter, flattenHandlers, httpVerbs, isPathArgument } = require('./lib/router')
const { didYouMean, warnAboutTypos } = require('./lib/typos')

const constructorParams = [
  'afterEveryRender',
  'alwaysScrollTop',
  'alwaysSkipViewTransition',
  'announcePageChange',
  'beforeEveryRender',
  'defaultTarget',
  'defaultTargets',
  'disableTopbar',
  'expressVersion',
  'history',
  'htmlValidator',
  'manageFocus',
  'postRenderCallbacks',
  'renderMethod',
  'scrollRestoration',
  'templates',
  'templatingEngine',
  'topbarConfig',
  'topbarDelay',
  'topbarRoutes',
  'updateDelay',
  'viewTransitionsWithReducedMotion'
]
const historyModes = ['browser', 'memory', 'none']

function singlePageExpress (options = {}) {
  // #region constructor params
  warnAboutTypos(options, constructorParams, 'constructor param')

  const app = {} // instance of the router app
  app.expressVersion = Math.max(4, parseInt(options.expressVersion) || 5) // which version of the express api to target
  app.appVars = {} // for app.set() / app.get()
  app.templatingEngine = options.templatingEngine // which templating engine to use
  app.templates = options.templates // templates to render
  app.htmlValidator = options.htmlValidator // optional html validator to check post-rendered templates with, e.g. an html-validate instance
  if (!app.templates) console.warn('single-page-express: no templates are loaded; as such the default render method will just print the template name and model to the console.')
  app.router = createRouter() // the root router: every route and piece of middleware registered on the app lands in its stack
  app.defaultTarget = options.defaultTarget // which element to replace by default
  app.defaultTargets = [].concat(options.defaultTarget || [], options.defaultTargets || []) // which elements to replace by default
  if (!app.defaultTargets.length) app.defaultTargets = ['body'] // body tag is the default target if none is set
  app.beforeEveryRender = options.beforeEveryRender // function to execute before every DOM update if using the default render method
  app.updateDelay = options.updateDelay // how long to delay after executing app.beforeEveryRender or this.beforeRender before performing the DOM update
  app.afterEveryRender = options.afterEveryRender // function to execute after every DOM update if using the default render method
  app.postRenderCallbacks = options.postRenderCallbacks || {} // list of callback functions to execute after a render event occurs
  app.topbarEnabled = !options.disableTopbar // whether to use topbar https://buunguyen.github.io/topbar/
  app.topbarRoutes = options.topbarRoutes // which routes to use the topbar on; defaults to all if this option is not supplied
  app.topbarDelay = options.topbarDelay ?? 250 // how many milliseconds a navigation has to still be working before the top bar appears
  if (app.topbarEnabled || app.topbarRoutes) {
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
  app.viewTransitionsWithReducedMotion = options.viewTransitionsWithReducedMotion // wrap dom updates in view transitions even for users whose system asks for reduced motion
  app.alwaysScrollTop = options.alwaysScrollTop // always scroll to the top of the page after every render
  app.scrollRestoration = options.scrollRestoration ?? true // remember each page's scroll position and restore it on returning to the page
  app.manageFocus = options.manageFocus ?? true // move focus to the new content after every render
  app.announcePageChange = options.announcePageChange ?? true // announce the new page to screen readers after every render

  // where navigations are recorded: 'browser' uses the browser's own history, 'memory' uses a history of the app's own that leaves the url alone, and 'none' records nothing
  app.historyMode = historyModes.includes(options.history) ? options.history : 'browser'
  if (options.history !== undefined && app.historyMode !== options.history) console.warn(`single-page-express: unknown history mode '${options.history}', so 'browser' is used instead;${didYouMean(options.history, historyModes) || ` valid modes are: ${historyModes.join(', ')}.`}`)
  app.urls = {} // list of URLs that have been visited and metadata about them, keyed by route, query and body

  // #endregion

  // #region internal state

  // state shared by every app and every copy of this module on the page: the apps, the position in the browser's history, the pending app.back() or app.forward() call, and whether the event listeners have been added
  const shared = window.singlePageExpressShared || (window.singlePageExpressShared = { apps: [], currentIndex: 0, highestIndex: 0, pendingTraversal: null, listening: false })

  // state of this app that isn't part of its api
  const internals = {
    currentRoute: window.location.pathname + window.location.search, // the key in app.urls of the page currently on screen
    focusOnLeaving: new Map(), // what had focus on each page when it was left, keyed the same way as app.urls
    lastDispatchedNavigation: null, // whose scrolling an app.render call takes care of, since it has no navigation of its own
    latestNavigation: null, // the one that superseded those before it
    memoryHistory: { entries: [], index: -1 }, // where navigations are recorded if app.historyMode is 'memory'
    navigationOf: new WeakMap(), // response object => the navigation it belongs to
    shared,
    topbarOwner: null, // the navigation that scheduled the bar, so an earlier navigation finishing late doesn't take down a later one's
    topbarShowing: false,
    topbarTimer: null,
    warned: new Set() // warnings that have already been given once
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

  // express app object events; only the mount event is fired by this module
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
  for (const method of httpVerbs) { // app.METHOD
    app[method] = (route, ...handlers) => { app.router[method](route, ...handlers); return app }
  }
  app.get = (route, ...handlers) => {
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
    app.router.use(...args)
    // tell each app being mounted where it was mounted
    for (const handle of flattenHandlers(args)) {
      if (!handle.singlePageExpressApp) continue
      handle.mountpath = isPathArgument(args[0]) ? args[0] : '/'
      handle.parent = app
      handle.emit('mount', app)
    }
    return app
  }

  // #endregion

  // #region single-page-express methods

  const { appHandles, handleRoute, handleRouteFromPage } = createNavigationHandlers(app, internals)
  app.triggerRoute = async (params) => {
    warnAboutTypos(params, ['route', 'method', 'body', 'history'], 'app.triggerRoute param')
    return handleRoute(params)
  }
  app.render = createRender(app, internals, options)
  app.back = () => traverse(app, internals, handleRoute, -1)
  app.forward = () => traverse(app, internals, handleRoute, 1)
  app.canGoBack = () => canTraverse(app, internals, -1)
  app.canGoForward = () => canTraverse(app, internals, 1)

  // #endregion

  // #region start the router

  shared.apps.push({ app, appHandles, handleRoute, handleRouteFromPage })

  // the page the user started on has no history state of its own, and the back button cannot return to it without one
  if (app.historyMode === 'browser' && typeof window.history.state?.index !== 'number') {
    try {
      window.history.replaceState({ ...window.history.state, index: 0 }, '', window.location.href)
    } catch {} // a browser that refuses is dealt with on the first navigation
  }

  if (!shared.listening) {
    shared.listening = true
    shared.currentIndex = window.history.state?.index ?? 0
    shared.highestIndex = shared.currentIndex // how far forward the history goes
    listenForNavigations(shared)
  }

  // #endregion

  return app
}

// see https://expressjs.com/en/5x/api.html#router
singlePageExpress.Router = createRouter

// an html-validate config to hand the htmlValidator param
//
// the two rules turned off cannot be satisfied by markup from a templating engine that renders through the DOM, which writes `defer` back as `defer=""`
singlePageExpress.htmlValidateConfig = Object.freeze({
  extends: ['html-validate:recommended'],
  rules: Object.freeze({
    'attribute-boolean-style': 'off',
    'attribute-empty-style': 'off'
  })
})

module.exports = singlePageExpress
