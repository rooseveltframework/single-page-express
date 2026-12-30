// compiles a route pattern into a function that tests a path, returning the portion of it that matched plus any params captured, or false
const pathToRegexpMatch = require('path-to-regexp').match // route parser for express 5+
const pathToRegexpMatchExpress4 = require('path-to-regexp-express4') // route parser for express 4; express 3 and below are not supported
const { decodeParam } = require('./urls')

const matcherCache = new Map() // compiled matchers, keyed by the pattern plus the settings it was compiled with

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
    // capture groups become params named by their position, along with any named groups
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
    matcher = () => ({ path: '', params: {} }) // middleware mounted at the root matches every path
  } else if (expressVersion >= 5) {
    try {
      matcher = pathToRegexpMatch(path, { sensitive, end, trailing: !strict, decode: decodeParam })
    } catch (error) {
      console.error(`single-page-express: failed to register the route '${path}' because it could not be parsed.`)
      if (path.includes('*')) console.error('single-page-express: routes with \'*\' in them should be written like \'*all\' instead in Express 5+ syntax.')
      console.error(error)
      matcher = () => false
    }
  } else {
    // the express 4 parser returns a regular expression and fills in the names of the params it found
    const keys = []
    const regexp = pathToRegexpMatchExpress4(path, keys, { sensitive, strict, end })
    matcher = (pathname) => {
      const result = regexp.exec(pathname)
      if (!result) return false
      const params = {}
      for (const [index, key] of keys.entries()) {
        if (result[index + 1] !== undefined) params[key.name] = decodeParam(result[index + 1])
      }
      return { path: result[0], params }
    }
  }

  matcherCache.set(cacheKey, matcher)
  return matcher
}

module.exports = compileMatcher
