// creates the response object for a navigation
const returnThis = function () { return this }

// gives a warning only the first time an app has cause to
function warnOnce ({ warned }, message) {
  if (warned.has(message)) return
  warned.add(message)
  console.warn(message)
}

// serializes a cookie for document.cookie using the options express's res.cookie accepts
function serializeCookie (internals, name, value, options) {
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
  if (httpOnly) warnOnce(internals, 'single-page-express: a cookie set from the browser cannot be HttpOnly, and the browser ignores any cookie that asks to be, so the HttpOnly flag was left off.')
  if (signed) warnOnce(internals, 'single-page-express: signed cookies are not supported in the browser, so the cookie was set unsigned.')
  return cookieString
}

function createResponse (app, internals, navigation, handleRouteFromPage) {
  const { controller, method, params, req } = navigation
  const res = {}

  // response object properties
  res.app = app
  res.headersSent = false // stubbed out
  res.locals = {}
  res.req = req
  req.res = res

  // headers are recorded so that a route that sets one and reads it back behaves consistently
  const headers = new Map() // keyed by lowercased header name
  const headerKey = (name) => ('' + name).toLowerCase()
  res.set = (name, value) => {
    if (name && typeof name === 'object') { // res.set() accepts an object of several headers at once
      for (const [key, val] of Object.entries(name)) res.set(key, val)
    } else headers.set(headerKey(name), value)
    return res
  }
  res.header = res.set
  res.setHeader = res.set
  res.get = (name) => headers.get(headerKey(name))
  res.getHeader = res.get
  res.append = (name, value) => {
    const existing = res.get(name)
    return res.set(name, existing === undefined ? value : [].concat(existing, value))
  }
  res.appendHeader = res.append
  res.getHeaderNames = () => [...headers.keys()]
  res.getHeaders = () => Object.fromEntries(headers)
  res.hasHeader = (name) => headers.has(headerKey(name))
  res.removeHeader = (name) => { headers.delete(headerKey(name)) }
  res.location = (url) => res.set('Location', url)
  res.type = (type) => res.set('Content-Type', type)
  res.vary = (field) => res.append('Vary', field)
  res.writeHead = (statusCode, statusMessage, suppliedHeaders) => {
    res.statusCode = statusCode
    if (typeof statusMessage === 'string') res.statusMessage = statusMessage
    else suppliedHeaders = statusMessage
    if (suppliedHeaders) res.set(suppliedHeaders)
    return res
  }

  res.cookie = (name, value, options = {}) => {
    // as in express, an object is stored as json, marked with a `j:` prefix
    const stored = value !== null && typeof value === 'object' ? 'j:' + JSON.stringify(value) : String(value)
    document.cookie = serializeCookie(internals, name, stored, options)
    return res
  }
  res.clearCookie = (name, options = {}) => {
    document.cookie = serializeCookie(internals, name, '', { ...options, maxAge: undefined, expires: new Date(0) }) // an expiry date in the past removes it
    return res
  }
  res.end = () => { res.writableEnded = true; res.writableFinished = true; return res }
  res.json = (json) => { console.log(json); return res }
  res.redirect = (status, url) => {
    if (url === undefined) url = status // res.redirect(url) or res.redirect(status, url)
    else if (typeof status === 'number') res.statusCode = status
    res.set('Location', url)
    if (controller.signal.aborted) return res // a later navigation has taken over
    // a redirect from a get takes the place of the page that redirected in the history
    const history = method !== 'get' ? 'push' : params.history === 'none' && !params.skipHistory ? 'none' : 'replace'
    handleRouteFromPage({ route: url, history, browserFallback: true })
    return res
  }
  res.render = app.render
  res.status = (code) => { res.statusCode = code; return res }
  for (const name of ['attachment', 'download', 'format', 'jsonp', 'links', 'send', 'sendFile', 'sendStatus']) res[name] = returnThis // stubbed out

  // stubs for what express's response object inherits from http.ServerResponse and http.OutgoingMessage; see https://nodejs.org/api/http.html#class-httpserverresponse
  res.connection = null
  res.destroyed = false
  res.finished = false
  res.sendDate = true
  res.socket = null
  res.statusCode = 200
  res.statusMessage = 'OK'
  res.strictContentLength = false
  res.writable = true
  res.writableEnded = false
  res.writableFinished = false
  res.emit = () => false
  res.write = () => true
  for (const name of ['addTrailers', 'cork', 'flushHeaders', 'uncork', 'writeContinue', 'writeEarlyHints', 'writeProcessing']) res[name] = () => {}
  for (const name of ['addListener', 'destroy', 'off', 'on', 'once', 'removeAllListeners', 'removeListener', 'setTimeout']) res[name] = returnThis

  return res
}

module.exports = createResponse
