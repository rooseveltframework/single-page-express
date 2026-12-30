// decodes and resolves urls

// percent decodes a value, returning it unchanged if it isn't valid percent encoding
function decodeParam (value) {
  if (typeof value !== 'string' || !value.includes('%')) return value
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// resolves a route, link or form action to a url the way the browser resolves a link; returns null if it is invalid or names another origin
function resolveUrl (value) {
  value = '' + value
  let url
  try {
    const base = new URL(document.baseURI)
    // a path from the root is resolved against the origin because a windows file url would otherwise keep its drive letter, turning `/page` into `/C:/page`
    url = new URL(value, value.startsWith('/') && !value.startsWith('//') ? base.protocol + '//' + base.host + '/' : base)
  } catch {
    return null
  }
  return url.protocol === window.location.protocol && url.host === window.location.host ? url : null
}

module.exports = { decodeParam, resolveUrl }
