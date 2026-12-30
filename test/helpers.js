// shared browser setup for the test suites that exercise the router API directly against the built bundle
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const esbuild = require('esbuild')
const playwright = require('playwright')

const bundle = path.join(__dirname, '..', 'dist', 'single-page-express.js')
const origin = 'http://single-page-express.test'

// the browsers the suites run against
const browsers = ['chromium', 'firefox']

// c8 sets NODE_V8_COVERAGE to the directory it reads coverage data from; only chromium can record it
const recordsCoverage = (page) => process.env.NODE_V8_COVERAGE && page.context().browser().browserType().name() === 'chromium'

// opens a page on a real origin with the built bundle loaded, so history, cookies and the DOM all behave normally
async function openPage (browser) {
  const page = await browser.newPage()
  if (recordsCoverage(page)) await page.coverage.startJSCoverage({ resetOnNavigation: false })
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.route(origin + '/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<html><head><title>test</title></head><body><div id="app"></div></body></html>'
  }))
  await page.goto(origin + '/')
  await page.addScriptTag({ path: bundle })
  page.pageErrors = pageErrors
  return page
}

// the bundle's source map in the format node saves it in; c8 ignores the coverage of sources that don't have absolute urls
function getSourceMapCache () {
  const sourceMap = JSON.parse(fs.readFileSync(bundle + '.map', 'utf8'))
  sourceMap.sources = sourceMap.sources.map(source => new URL(source, pathToFileURL(bundle)).href)
  return { [pathToFileURL(bundle).href]: { data: sourceMap } }
}

// closes a page opened with openPage, saving the bundle's coverage for c8 if it is being recorded
async function closePage (page) {
  if (recordsCoverage(page)) {
    const entries = await page.coverage.stopJSCoverage()
    const result = entries
      .filter(entry => path.basename(entry.url) === path.basename(bundle))
      .map(({ scriptId, functions }) => ({ scriptId, url: pathToFileURL(bundle).href, functions }))
    fs.writeFileSync(path.join(process.env.NODE_V8_COVERAGE, `coverage-browser-${randomUUID()}.json`), JSON.stringify({ result, 'source-map-cache': getSourceMapCache() }))
  }
  await page.close()
}

// bundles html-validate's browser build so it can be loaded into a page
async function bundleHtmlValidate () {
  const result = await esbuild.build({
    absWorkingDir: path.join(__dirname, '..'),
    entryPoints: ['html-validate/browser'],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'htmlValidate',
    write: false
  })
  return result.outputFiles[0].text
}

// starts one of the sample apps and waits for it to report that it is listening; they all bind the same port, so only one runs at a time
function startSampleApp ({ command, args, cwd }) {
  const sampleApp = path.join(__dirname, '..', cwd)
  if (cwd !== '.' && !fs.existsSync(path.join(sampleApp, 'node_modules'))) {
    throw new Error(`the sample app in ${cwd} has dependencies of its own that are not installed; run \`npm ci\` in ${sampleApp}`)
  }
  const server = spawn(command, args, { cwd: cwd === '.' ? path.join(__dirname, '..') : sampleApp })
  const stderr = []
  server.stderr.on('data', data => stderr.push(data.toString()))
  const ready = new Promise((resolve, reject) => {
    server.on('error', reject)
    server.on('exit', code => reject(new Error(`the sample app exited early with code ${code}\n${stderr.join('')}`)))
    server.stdout.on('data', (data) => { if (data.toString().includes('server is running on')) resolve() })
  })
  return {
    ready,
    stop: () => new Promise((resolve) => {
      if (server.exitCode !== null || server.signalCode !== null) return resolve()
      server.on('exit', resolve)
      server.kill()
    })
  }
}

// leaves a marker on the window so a later check can tell a client side navigation from a full page load
const markPage = (page) => page.evaluate(() => { window.singlePageExpressTestMarker = true })

// true only if the page has not been reloaded since markPage was called
const pageWasNotReloaded = (page) => page.evaluate(() => window.singlePageExpressTestMarker === true)

module.exports = { browsers, bundleHtmlValidate, closePage, markPage, openPage, origin, pageWasNotReloaded, playwright, startSampleApp }
