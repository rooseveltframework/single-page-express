// bundles the module into the dist directory; used by `npm run build`
const path = require('node:path')
const esbuild = require('esbuild')

// the iife builds are standalone (directly includable in a <script> tag)
const builds = [
  { outfile: 'dist/single-page-express.mjs', format: 'esm' },
  { outfile: 'dist/single-page-express.min.mjs', format: 'esm', minify: true },
  { outfile: 'dist/single-page-express.cjs', format: 'cjs' },
  { outfile: 'dist/single-page-express.js', format: 'iife', globalName: 'singlePageExpress' },
  { outfile: 'dist/single-page-express.min.js', format: 'iife', globalName: 'singlePageExpress', minify: true }
]

for (const build of builds) {
  esbuild.buildSync({
    absWorkingDir: path.join(__dirname, '..'),
    entryPoints: ['single-page-express.js'],
    bundle: true,
    sourcemap: true,
    logLevel: 'info',
    ...build
  })
}
