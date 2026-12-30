// creates the routers that routes and middleware are registered on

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

let nextRouteId = 0 // handlers registered together share a route id, so next('route') can skip the rest of them

// true if the argument is a path a route or middleware can be registered at: a string, a regular expression, or an array of them
function isPathArgument (arg) {
  if (typeof arg === 'string' || arg instanceof RegExp) return true
  return Array.isArray(arg) && arg.length > 0 && arg.every(item => typeof item === 'string' || item instanceof RegExp)
}

// true if the handler is a router or an app rather than a plain middleware function
function isRouterLike (handle) {
  return !!handle && (handle.singlePageExpressRouter === true || handle.singlePageExpressApp === true)
}

// extracts the handlers from the arguments accepted by app.use and the routing methods, which can be nested arrays
function flattenHandlers (args) {
  return args.flat(Infinity).filter(handler => typeof handler === 'function' || isRouterLike(handler))
}

// express identifies error handlers by their arity; see https://expressjs.com/en/guide/error-handling.html
function isErrorHandler (handle) {
  return typeof handle === 'function' && handle.length === 4
}

// creates a router: an ordered stack of middleware and route layers that a request gets walked through; see https://expressjs.com/en/5x/api.html#router
function createRouter (routerOptions = {}) {
  const router = {}
  router.singlePageExpressRouter = true
  router.stack = [] // the layers, in the order they were registered
  router.paramCallbacks = {} // callbacks registered with router.param(), keyed by param name
  router.routerOptions = routerOptions

  // registers one or more handlers for a path and method; a method of null matches every method
  function addRoute (method, path, args, routeId = nextRouteId++) {
    const handlers = flattenHandlers(args)
    if (!handlers.length) console.error(`single-page-express: no handler function was supplied for the route '${path}'.`)
    for (const handle of handlers) router.stack.push({ kind: 'route', routeId, method, path, handle, isErrorHandler: isErrorHandler(handle) })
  }

  router.use = (...args) => {
    const path = isPathArgument(args[0]) ? args[0] : '/'
    const handlers = flattenHandlers(args)
    if (!handlers.length) console.error(`single-page-express: no middleware function was supplied to use('${path}').`)
    for (const handle of handlers) router.stack.push({ kind: 'middleware', path, handle, isErrorHandler: isErrorHandler(handle) })
    return router
  }

  router.all = (path, ...handlers) => { addRoute(null, path, handlers); return router }
  for (const verb of httpVerbs) {
    router[verb] = (path, ...handlers) => { addRoute(verb, path, handlers); return router }
  }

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

module.exports = { createRouter, flattenHandlers, httpVerbs, isPathArgument, isRouterLike }
