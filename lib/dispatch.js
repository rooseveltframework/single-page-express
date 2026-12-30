// finds out whether a router handles a request, and walks requests through routers
const compileMatcher = require('./compileMatcher')
const { isRouterLike } = require('./router')

// a router may override the app's case sensitivity and strict routing settings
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
  return rest.startsWith('/') ? rest : '/' + rest
}

// true if any route in this router, or in any router or app mounted under it, would handle this method and path
function routerHandlesRequest (router, pathname, method, settings) {
  const routerSettings = routerSettingsFor(router, settings)
  for (const layer of router.stack) {
    if (layer.kind === 'route') {
      if (layer.isErrorHandler) continue
      if (layer.method !== null && layer.method !== method) continue
      if (compileMatcher(layer.path, { ...routerSettings, end: true })(pathname)) return true
    } else if (isRouterLike(layer.handle)) {
      const match = compileMatcher(layer.path, { ...routerSettings, end: false })(pathname)
      if (match && routerHandlesRequest(layer.handle.router || layer.handle, remainingPath(pathname, match.path), method, settings)) return true
    }
  }
  return false
}

// calls a handler or param callback, handing it a next() that only works once
//
// quiet() is called if it returns, or its promise settles, without having called next(). a next() that comes later still carries on down the stack
//
// if settlingIsNext is true, a promise settling counts as calling next()
function invokeHandler (call, next, quiet, settlingIsNext) {
  let advanced = false
  const once = (value) => {
    if (advanced) return
    advanced = true
    next(value)
  }
  const failed = (thrown) => {
    if (advanced) console.error(thrown) // the request has already moved on, so there is no error handler left to send it to
    else once(thrown)
  }
  let result
  try {
    result = call(once)
  } catch (thrown) {
    failed(thrown)
    return
  }
  if (typeof result?.then === 'function') {
    result.then(() => {
      if (settlingIsNext) once()
      else if (!advanced) quiet()
    }, failed)
  } else if (!advanced) quiet()
}

// walks a request through a router's stack, calling done with the error still in flight, if any, once the stack is exhausted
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

      // while an error is in flight, only error handlers and mounted routers and apps run; otherwise, error handlers are skipped
      if (error ? !(layer.isErrorHandler || mounted) : layer.isErrorHandler) continue

      if (isRoute && layer.method !== null && layer.method !== req.method) continue

      const match = compileMatcher(layer.path, { ...routerSettings, end: isRoute })(state.pathname)
      if (!match) continue

      // params captured by a mount path stay visible to everything mounted beneath it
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

      // collect the router.param() callbacks for the params this route captured; each param's callbacks run once per request
      const pendingParamCallbacks = []
      if (isRoute) {
        req.route = { path: layer.path, methods: layer.method === null ? { _all: true } : { [layer.method]: true } }
        for (const name of Object.keys(params)) {
          if (!router.paramCallbacks[name]) continue
          if (!req.singlePageExpressCalledParams.has(router)) req.singlePageExpressCalledParams.set(router, new Set())
          const called = req.singlePageExpressCalledParams.get(router)
          if (called.has(name)) continue
          called.add(name)
          for (const callback of router.paramCallbacks[name]) pendingParamCallbacks.push({ callback, name })
        }
      }

      // run the param callbacks one at a time, then the handler
      const step = (value) => {
        if (value) return handlerNext(value)
        const pending = pendingParamCallbacks.shift()
        if (pending) invokeHandler(once => pending.callback(req, res, once, req.params[pending.name], pending.name), step, state.quiet, true)
        else invokeHandler(once => error ? layer.handle(error, req, res, once) : layer.handle(req, res, once), handlerNext, state.quiet)
      }
      step()
      return
    }

    done(error)
  }

  next(state.error)
}

module.exports = { dispatchRouter, routerHandlesRequest }
