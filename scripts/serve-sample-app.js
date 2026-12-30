// serves one of the sample apps in the sampleApps directory; used by the `npm run sample*` scripts
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const port = 3000
const rootDir = path.join(__dirname, '..')
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json; charset=utf-8' }

// each sample app declares a label for the startup message and which directories to serve statically
const sampleApps = {
  basicFrontendOnly: {
    label: 'basic frontend-only',
    staticDirs: ['sampleApps/basicFrontendOnly', 'dist']
  },
  basicFrontendOnlyWithTemplating: {
    label: 'basic frontend-only with templating',
    staticDirs: ['sampleApps/basicFrontendOnlyWithTemplating', 'dist', 'node_modules/teddy/dist']
  }
}

const name = process.argv[2]
const sampleApp = sampleApps[name]
if (!sampleApp) {
  console.error(`Unknown sample app: ${name}. Valid options: ${Object.keys(sampleApps).join(', ')}`)
  process.exit(1)
}

// index the files by url, so only files in the static directories can be requested; the first directory with a given file wins
const files = new Map()
for (const staticDir of sampleApp.staticDirs) {
  for (const file of fs.readdirSync(path.join(rootDir, staticDir))) {
    const url = file === 'index.html' ? '/' : `/${file}`
    if (contentTypes[path.extname(file)] && !files.has(url)) files.set(url, path.join(rootDir, staticDir, file))
  }
}

http.createServer((req, res) => {
  const file = files.get(req.url.split('?')[0])
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
    return
  }
  res.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] }).end(fs.readFileSync(file))
}).listen(port, () => {
  console.log(`\n🎧 single-page-express ${sampleApp.label} sample app server is running on http://localhost:${port}`)
})
