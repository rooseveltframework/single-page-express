// creates the request object for a navigation
const { decodeParam } = require('./urls')

// turns form or query string entries into an object; a key that appears more than once gets an array of its values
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

function createRequest (app, navigation) {
  const { params } = navigation
  const req = {}

  // request object properties
  req.app = app
  req.baseUrl = '' // set by the dispatcher to the path a router or sub-app was mounted at

  // req.body
  if (params.parseBody || params.body) {
    const form = params.form || (params.event?.target?.tagName === 'FORM' ? params.event.target : null) // there is no form if app.triggerRoute was used
    if (form) {
      const entries = [...new FormData(form).entries()]
      const submitter = params.submitter || params.event?.submitter
      if (submitter?.name) entries.push([submitter.name, submitter.value]) // add which button was clicked to req.body
      req.body = entriesToObject(entries)
    } else req.body = params.body || {}
    if (app.expressVersion > 4 && Object.keys(req.body).length === 0) req.body = undefined // express 5 leaves an empty body undefined
  }

  // req.cookies
  req.cookies = {}
  for (const cookie of document.cookie.split('; ')) {
    const separator = cookie.indexOf('=')
    if (separator < 1) continue // skip an empty cookie jar and any malformed entries
    const name = decodeParam(cookie.slice(0, separator))
    if (Object.prototype.hasOwnProperty.call(req.cookies, name)) continue // the browser lists the cookie with the most specific path first
    let value = decodeParam(cookie.slice(separator + 1))
    if (value.startsWith('j:')) { // a json cookie, as res.cookie writes an object
      try {
        value = JSON.parse(value.slice(2))
      } catch {}
    }
    req.cookies[name] = value
  }

  req.fresh = true // stubbed out
  req.hostname = window.location.hostname
  req.ip = '127.0.0.1' // stubbed out
  req.ips = [] // stubbed out
  req.method = navigation.method
  req.originalUrl = navigation.route
  req.params = {} // set by the dispatcher for each layer that matches
  req.path = navigation.pathname
  req.protocol = window.location.protocol.replace(':', '') // express reports the protocol without a trailing colon
  if (app.appVars['query parser']) req.query = entriesToObject(new URLSearchParams(navigation.search)) // convert the query string into key/value pairs
  // req.res is set when the response object is created, and req.route by the dispatcher
  req.secure = req.protocol === 'https'
  req.signedCookies = {} // stubbed out
  req.stale = false // stubbed out

  // express reports no subdomains for an ip address
  const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(req.hostname) || req.hostname.includes(':')
  req.subdomains = isIpAddress ? [] : req.hostname.split('.').reverse().slice(Math.max(0, parseInt(app.appVars['subdomain offset']) || 0))

  req.xhr = true // stubbed out

  // request object methods
  for (const name of ['accepts', 'acceptsCharsets', 'acceptsEncodings', 'acceptsLanguages', 'get', 'is', 'range']) req[name] = () => {} // stubbed out
  req.param = function (name, defaultValue) { // deprecated in express
    for (const source of [this.params, this.body, this.query]) {
      if (source?.[name] !== undefined) return source[name]
    }
    return defaultValue
  }

  // stubs for what express's request object inherits from http.IncomingMessage; see https://nodejs.org/api/http.html#class-httpincomingmessage
  req.aborted = false
  req.complete = true
  req.connection = null
  req.headers = {}
  req.headersDistinct = {}
  req.httpVersion = '1.1'
  req.httpVersionMajor = 1
  req.httpVersionMinor = 1
  req.rawHeaders = []
  req.rawTrailers = []
  req.socket = null
  req.statusCode = null
  req.statusMessage = null
  req.trailers = {}
  req.trailersDistinct = {}
  req.url = navigation.routeWithoutQuery

  // stubs for what http.IncomingMessage inherits from stream.Readable; see https://nodejs.org/api/stream.html#class-streamreadable
  req.destroyed = false
  req.readable = false
  req.readableEnded = true
  req.emit = () => false
  req.isPaused = () => false
  req.pipe = (destination) => destination
  req.read = () => null
  req.unshift = () => {}
  for (const name of ['addListener', 'destroy', 'off', 'on', 'once', 'pause', 'removeAllListeners', 'removeListener', 'resume', 'setEncoding', 'setTimeout', 'unpipe', 'wrap']) req[name] = function () { return this }

  // new properties
  req.backButtonPressed = params.backButtonPressed
  req.forwardButtonPressed = params.forwardButtonPressed
  req.signal = navigation.controller.signal // aborted once a later navigation supersedes this one
  req.singlePageExpress = true
  req.singlePageExpressCalledParams = new Map() // tracks which param callbacks have already run for this request

  return req
}

module.exports = createRequest
