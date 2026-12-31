// behaviors that have to match express for a route shared with the server to work the same in the browser, and the navigation and render bugs found alongside them
const { after, afterEach, before, beforeEach, describe, test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { browsers, closePage, openPage, origin, playwright } = require('./helpers')

const timeout = 60000

describe('the module outside a browser', () => {
  test('can be required where there is no DOM, such as from routes shared with the server', () => {
    const singlePageExpress = require(path.join(__dirname, '..', 'dist', 'single-page-express.cjs'))
    assert.equal(typeof singlePageExpress, 'function')
    assert.equal(typeof singlePageExpress.Router, 'function')
  })
})

for (const browserName of browsers) {
  describe(`express fidelity (${browserName})`, () => {
    let browser
    let page

    before(async () => { browser = await playwright[browserName].launch() }, { timeout })
    after(async () => await browser?.close())

    beforeEach(async () => {
      page = await openPage(browser)
    })
    afterEach(async () => await closePage(page))

    // runs a function in the page with a fresh app whose templates write the model's text into #app, and returns whatever it returns
    const run = (fn) => page.evaluate(`(async () => {
      const log = []
      const makeApp = (options) => window.singlePageExpress({
        disableTopbar: true,
        alwaysSkipViewTransition: true,
        defaultTarget: '#app',
        templates: { page: 'page' },
        templatingEngine: { render: (template, model) => '<html><body><div id="app">' + (model.text || '') + '</div></body></html>' },
        ...options
      })
      const shown = () => document.getElementById('app').textContent
      const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
      return await (${fn.toString()})({ log, makeApp, shown, wait, Router: window.singlePageExpress.Router })
    })()`)

    describe('routing', () => {
      test('next(\'route\') skips the rest of the route\'s handlers and carries on with the next route', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          const app = makeApp()
          app.get('/users/:id', (req, res, next) => { log.push('check'); next(req.params.id === '0' ? 'route' : undefined) }, (req, res) => { log.push('regular') })
          app.get('/users/:id', (req, res) => { log.push('special') })
          await app.triggerRoute({ route: '/users/0' })
          await app.triggerRoute({ route: '/users/1' })
          return log
        })
        assert.deepEqual(result, ['check', 'special', 'check', 'regular'])
      })

      test('next(\'route\') skips every handler registered through one app.route() chain', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          const app = makeApp()
          app.route('/page').all((req, res, next) => { log.push('all'); next('route') }).get((req, res) => { log.push('skipped') })
          app.get('/page', (req, res) => { log.push('next route') })
          await app.triggerRoute({ route: '/page' })
          return log
        })
        assert.deepEqual(result, ['all', 'next route'])
      })

      test('middleware can call next() later, from a timer or a callback', { timeout }, async () => {
        const result = await run(async ({ log, makeApp, shown, wait }) => {
          const app = makeApp()
          app.use((req, res, next) => { setTimeout(() => { log.push('middleware'); next() }, 20) })
          app.param('id', (req, res, next) => { setTimeout(() => { log.push('param'); next() }, 20) })
          app.get('/page/:id', (req, res) => { log.push('route'); res.render('page', { text: 'shown' }) })
          await app.triggerRoute({ route: '/page/1' })
          await wait(150)
          return [log, shown()]
        })
        assert.deepEqual(result, [['middleware', 'param', 'route'], 'shown'])
      })

      test('an error reaches the error handlers of a router mounted where it happened, and of a route', { timeout }, async () => {
        const result = await run(async ({ log, makeApp, Router }) => {
          const app = makeApp()
          app.use((req, res, next) => next(new Error('early')))
          const router = Router()
          router.use((err, req, res, next) => { log.push('router handler: ' + err.message); next(err) })
          app.use('/area', router)
          app.get('/area/page', (req, res) => { log.push('should not run') }, (err, req, res, next) => { log.push('route handler: ' + err.message) })
          await app.triggerRoute({ route: '/area/page' })
          return log
        })
        assert.deepEqual(result, ['router handler: early', 'route handler: early'])
      })

      test('use() accepts an array of paths, and routes accept a regular expression', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          const app = makeApp()
          app.use(['/a', '/b'], (req, res, next) => { log.push('middleware ' + req.path); next() })
          app.get(/^\/(a|b|c)$/, (req, res) => { log.push('route ' + req.params[0]) })
          await app.triggerRoute({ route: '/a' })
          await app.triggerRoute({ route: '/b' })
          await app.triggerRoute({ route: '/c' })
          return log
        })
        assert.deepEqual(result, ['middleware /a', 'route a', 'middleware /b', 'route b', 'route c'])
      })

      test('an expressVersion given as a string, or above 5, uses express 5 route syntax', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          for (const expressVersion of ['5', 6, '4']) {
            const app = makeApp({ expressVersion })
            app.get(expressVersion === '4' ? '/files/*' : '/files/*splat', (req, res) => { log.push(app.expressVersion) })
            await app.triggerRoute({ route: '/files/a/b' })
          }
          return log
        })
        assert.deepEqual(result, [5, 6, 4])
      })

      test('params are decoded in express 4 mode as they are in express 5 mode', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          for (const expressVersion of [4, 5]) {
            const app = makeApp({ expressVersion })
            app.get('/users/:name', (req, res) => { log.push(req.params.name) })
            await app.triggerRoute({ route: '/users/john%20doe' })
            await app.triggerRoute({ route: '/users/bad%E0%A4%A' }) // (not valid percent encoding, so it's left as it is)
          }
          return log
        })
        assert.deepEqual(result, ['john doe', 'bad%E0%A4%A', 'john doe', 'bad%E0%A4%A'])
      })

      test('an error thrown after an async handler has called next() is logged', { timeout }, async () => {
        const result = await run(async ({ log, makeApp, wait }) => {
          console.error = (error) => log.push(error.message)
          const app = makeApp()
          app.use(async (req, res, next) => { next(); throw new Error('late') })
          app.get('/page', (req, res) => {})
          await app.triggerRoute({ route: '/page' })
          await wait(20)
          return log
        })
        assert.deepEqual(result, ['late'])
      })
    })

    describe('request and response', () => {
      test('the constructor can be called with no options, as express() can', { timeout }, async () => {
        const result = await run(async () => typeof window.singlePageExpress().get)
        assert.equal(result, 'function')
      })

      test('res.render gives the template app.locals and res.locals along with the model, and accepts a callback in place of the model', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          let seen
          let called = false
          const app = makeApp({ templatingEngine: { render: (template, model) => { seen = model; return '<div id="app"></div>' } } })
          app.locals.site = 'site'
          app.locals.overridden = 'by app'
          app.use((req, res, next) => { res.locals.user = 'user'; res.locals.overridden = 'by res'; next() })
          app.get('/page', (req, res) => res.render('page', { text: 'model' }))
          app.get('/callback', (req, res) => res.render('page', () => { called = true }))
          await app.triggerRoute({ route: '/page' })
          const first = seen
          await app.triggerRoute({ route: '/callback' })
          return [first, called]
        })
        assert.deepEqual(result, [{ site: 'site', overridden: 'by res', user: 'user', text: 'model' }, true])
      })

      test('res.cookie chains, takes maxAge in milliseconds, leaves off HttpOnly rather than losing the cookie, and stores objects as json', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          const app = makeApp()
          let chained
          let cookies
          app.get('/set', (req, res) => {
            chained = res.cookie('plain', 'value', { httpOnly: true, maxAge: 60000 }).cookie('object', { a: 1 }) === res
          })
          app.get('/read', (req, res) => { cookies = req.cookies })
          await app.triggerRoute({ route: '/set' })
          await app.triggerRoute({ route: '/read' })
          return [chained, cookies.plain, cookies.object]
        })
        assert.deepEqual(result, [true, 'value', { a: 1 }])
      })

      test('a cookie that isn\'t valid percent encoding doesn\'t break navigation', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          document.cookie = 'broken=%E0%A4%A'
          const app = makeApp()
          let cookies
          app.get('/page', (req, res) => { cookies = req.cookies })
          await app.triggerRoute({ route: '/page' })
          return cookies.broken
        })
        assert.equal(result, '%E0%A4%A')
      })

      test('req.path is the path asked for, whatever the method or the url', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          const app = makeApp()
          app.post('/submit', (req, res) => { log.push(req.path) })
          app.get('/memory/page', (req, res) => { log.push(req.path) })
          await app.triggerRoute({ route: '/submit', method: 'post' })
          const memoryApp = makeApp({ history: 'memory' })
          memoryApp.get('/memory/page', (req, res) => { log.push(req.path) })
          await memoryApp.triggerRoute({ route: '/memory/page' })
          return log
        })
        assert.deepEqual(result, ['/submit', '/memory/page'])
      })

      test('a key repeated in the query string or a form is read as an array, as express reads it', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp()
          let query
          let body
          app.get('/search', (req, res) => { query = req.query })
          app.post('/form', (req, res) => { body = req.body })
          await app.triggerRoute({ route: '/search?tag=a&tag=b&one=1' })
          document.body.insertAdjacentHTML('beforeend', '<form id="form" action="/form" method="post"><input type="checkbox" name="pick" value="x" checked><input type="checkbox" name="pick" value="y" checked><button>go</button></form>')
          document.querySelector('#form button').click()
          await wait(100)
          return [query, body]
        })
        assert.deepEqual(result, [{ tag: ['a', 'b'], one: '1' }, { pick: ['x', 'y'] }])
      })

      test('res.redirect takes the place of the page that redirected in the history', { timeout }, async () => {
        const result = await run(async ({ makeApp, shown, wait }) => {
          const app = makeApp()
          app.get('/start', (req, res) => res.render('page', { text: 'start' }))
          app.get('/old', (req, res) => res.redirect('/new'))
          app.get('/new', (req, res) => res.render('page', { text: 'new' }))
          await app.triggerRoute({ route: '/start' })
          const length = window.history.length
          await app.triggerRoute({ route: '/old' })
          await wait(100)
          const seen = [window.location.pathname, shown(), window.history.length - length]
          await app.back()
          seen.push(window.location.pathname, shown())
          return seen
        })
        assert.deepEqual(result, ['/new', 'new', 1, '/start', 'start'])
      })

      test('res.redirect to a url no route handles leaves it to the browser to load', { timeout }, async () => {
        await Promise.all([
          page.waitForURL(origin + '/handled-by-the-server'),
          run(async ({ makeApp }) => {
            const app = makeApp()
            app.get('/page', (req, res) => res.redirect('/handled-by-the-server'))
            app.triggerRoute({ route: '/page' })
          })
        ])
      })

      test('the most specific of several cookies with the same name is used', { timeout }, async () => {
        await page.goto(origin + '/deep/page')
        await page.addScriptTag({ path: path.join(__dirname, '..', 'dist', 'single-page-express.js') })
        const result = await run(async ({ makeApp }) => {
          document.cookie = 'shared=general; path=/'
          document.cookie = 'shared=specific; path=/deep'
          const app = makeApp()
          let cookies
          app.get('/deep/page', (req, res) => { cookies = req.cookies })
          await app.triggerRoute({ route: '/deep/page' })
          return cookies.shared
        })
        assert.equal(result, 'specific')
      })
    })

    describe('navigation', () => {
      test('links go to the app that has a route for them, even when a sub-app was made before it', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const subApp = makeApp()
          const app = makeApp()
          let hit = false
          app.get('/main', (req, res) => { hit = true })
          app.use('/sub', subApp)
          window.notReloaded = true
          document.body.insertAdjacentHTML('beforeend', '<a id="link" href="/main">main</a>')
          document.getElementById('link').click()
          await wait(100)
          return [hit, window.notReloaded]
        })
        assert.deepEqual(result, [true, true])
      })

      test('links with a hash, or as an absolute url to this origin, are captured, and a hash is scrolled to', { timeout }, async () => {
        const result = await run(async ({ log, makeApp, wait }) => {
          const app = makeApp({ templatingEngine: { render: () => '<div id="app"><div style="height: 5000px"></div><p id="section">here</p></div>' } })
          app.get('/page', (req, res) => { log.push(req.originalUrl); res.render('page') })
          document.body.insertAdjacentHTML('beforeend', `<a id="hash" href="/page#section">hash</a><a id="absolute" href="${window.location.origin}/page?a=1">absolute</a>`)
          window.notReloaded = true
          document.getElementById('hash').click()
          await wait(200)
          const scrolled = window.scrollY > 1000
          const url = window.location.pathname + window.location.hash
          document.getElementById('absolute')?.click()
          await wait(100)
          return [log, scrolled, url, window.notReloaded]
        })
        assert.deepEqual(result, [['/page', '/page?a=1'], true, '/page#section', true])
      })

      test('a form submit something else has prevented is left alone', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp()
          let hit = false
          app.post('/form', (req, res) => { hit = true })
          document.body.insertAdjacentHTML('beforeend', '<form id="form" action="/form" method="post"><button>go</button></form>')
          document.getElementById('form').addEventListener('submit', event => event.preventDefault())
          document.querySelector('#form button').click()
          await wait(100)
          return hit
        })
        assert.equal(result, false)
      })

      test('forms submit as the browser would: with no action to the page they\'re on, a get to the query string, and a button\'s formaction and formmethod honored', { timeout }, async () => {
        const result = await run(async ({ log, makeApp, wait }) => {
          const app = makeApp()
          await app.triggerRoute({ route: '/' }) // (no route, so nothing happens, but it's where the forms are)
          app.post('/', (req, res) => { log.push('post / ' + JSON.stringify(req.body)) })
          app.get('/search', (req, res) => { log.push('get /search ' + JSON.stringify(req.query) + ' ' + JSON.stringify(req.body)) })
          app.put('/other', (req, res) => { log.push('put /other') })
          document.body.insertAdjacentHTML('beforeend', `
            <form id="noAction" method="post"><input name="a" value="1"><button>go</button></form>
            <form id="get" action="/search?dropped=1"><input name="q" value="hello world"><button name="go" value="yes">go</button></form>
            <form id="override" action="/nowhere" method="post"><button formaction="/other" formmethod="put">go</button></form>`)
          for (const id of ['noAction', 'get', 'override']) {
            document.querySelector(`#${id} button`).click()
            await wait(100)
          }
          return [log, window.location.pathname + window.location.search]
        })
        assert.deepEqual(result, [['post / {"a":"1"}', 'get /search {"q":"hello world","go":"yes"} undefined', 'put /other'], '/search?q=hello+world&go=yes'])
      })

      test('a memory history can go back to the page the app started on', { timeout }, async () => {
        const result = await run(async ({ makeApp, shown }) => {
          const app = makeApp({ history: 'memory' })
          app.get('/', (req, res) => res.render('page', { text: 'start' }))
          app.get('/one', (req, res) => res.render('page', { text: 'one' }))
          await app.triggerRoute({ route: '/one' })
          const canGoBack = app.canGoBack()
          await app.back()
          return [canGoBack, shown()]
        })
        assert.deepEqual(result, [true, 'start'])
      })

      test('the top bar comes down after a navigation that renders nothing', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp({ disableTopbar: false, topbarDelay: 0 })
          app.post('/save', async () => { await wait(300) }) // (does some work and renders nothing)
          await app.triggerRoute({ route: '/save', method: 'post' })
          await wait(400)
          const canvas = document.querySelector('canvas[role=presentation]')
          return !!canvas && (canvas.hidden || Number(canvas.style.opacity) === 0)
        })
        assert.equal(result, true)
      })

      test('a page scrolls to the top even if its route keeps working after it renders', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp({ templatingEngine: { render: () => '<div id="app"><div style="height: 5000px"></div></div>' } })
          app.get('/one', (req, res) => res.render('page'))
          app.get('/two', async (req, res) => { res.render('page'); await wait(100) })
          await app.triggerRoute({ route: '/one' })
          await wait(50)
          window.scrollTo(0, 900)
          await app.triggerRoute({ route: '/two' })
          await wait(50)
          return window.scrollY
        })
        assert.equal(result, 0)
      })

      test('calling app.back() twice in a row settles both calls', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp()
          for (const route of ['/one', '/two', '/three']) {
            app.get(route, (req, res) => res.render('page'))
            await app.triggerRoute({ route })
          }
          return Promise.race([Promise.all([app.back(), app.back()]), wait(3000).then(() => 'never settled')])
        })
        assert.deepEqual(result, [true, true])
      })
    })

    describe('rendering', () => {
      test('a new link in the head that loads nothing, such as a canonical link, doesn\'t hold the page back', { timeout }, async () => {
        const result = await run(async ({ makeApp, shown }) => {
          const app = makeApp({ templatingEngine: { render: () => '<html><head><link rel="canonical" href="/canonical"><link rel="alternate" href="/alternate"></head><body><div id="app">rendered</div></body></html>' } })
          app.get('/page', (req, res) => res.render('page'))
          const outcome = await Promise.race([app.triggerRoute({ route: '/page' }).then(() => shown()), new Promise(resolve => setTimeout(() => resolve('held back'), 3000))])
          return outcome
        })
        assert.equal(result, 'rendered')
      })

      test('a new script in the head runs with its contents and attributes', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          const app = makeApp({ templatingEngine: { render: () => '<html><head><script>window.inlineRan = true</script><script type="module" data-kept="yes">window.moduleRan = true</script></head><body><div id="app"></div></body></html>' } })
          app.get('/page', (req, res) => res.render('page'))
          await app.triggerRoute({ route: '/page' })
          await new Promise(resolve => setTimeout(resolve, 100))
          const module = document.querySelector('head script[data-kept]')
          return [window.inlineRan, window.moduleRan, module?.type]
        })
        assert.deepEqual(result, [true, true, 'module'])
      })

      test('a render callback hears about a template that doesn\'t exist, as it would in express', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          const app = makeApp()
          let error
          app.get('/page', (req, res) => res.render('missing', {}, (err) => { error = err }))
          await app.triggerRoute({ route: '/page' })
          return typeof error === 'string' && error.includes('missing')
        })
        assert.equal(result, true)
      })

      test('an error in a render hook or an invalid selector rejects app.triggerRoute rather than hanging it', { timeout }, async () => {
        const result = await run(async ({ makeApp, wait }) => {
          const app = makeApp()
          app.get('/hook', (req, res) => { res.afterRender = () => { throw new Error('hook failed') }; res.render('page') })
          app.get('/selector', (req, res) => { res.target = '#1invalid'; res.render('page') })
          const outcome = (route) => Promise.race([app.triggerRoute({ route }).then(() => 'resolved', error => error.name), wait(3000).then(() => 'never settled')])
          return [await outcome('/hook'), await outcome('/selector')]
        })
        assert.deepEqual(result, ['Error', 'SyntaxError'])
      })

      test('head tags the browser never loads don\'t hold the page back', { timeout }, async () => {
        const result = await run(async ({ makeApp, shown, wait }) => {
          const app = makeApp({ templatingEngine: { render: () => '<html><head><script nomodule src="/legacy.js"></script><link rel="stylesheet"><link rel="stylesheet" href="/off.css" disabled></head><body><div id="app">rendered</div></body></html>' } })
          app.get('/page', (req, res) => res.render('page'))
          return Promise.race([app.triggerRoute({ route: '/page' }).then(shown), wait(3000).then(() => 'held back')])
        })
        assert.equal(result, 'rendered')
      })

      test('app.render leaves app.updateDelay alone', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          const app = makeApp({ updateDelay: 5 })
          await app.render('page', {})
          return app.updateDelay
        })
        assert.equal(result, 5)
      })

      test('a target that can already take focus stays in the tab order and keeps its outline', { timeout }, async () => {
        const result = await run(async ({ makeApp }) => {
          document.getElementById('app').innerHTML = '<button id="target">before</button>'
          const app = makeApp({ defaultTarget: '#target', templatingEngine: { render: () => '<button id="target">after</button>' } })
          app.get('/page', (req, res) => res.render('page'))
          await app.triggerRoute({ route: '/page' })
          return [document.activeElement.id, document.activeElement.tabIndex, document.activeElement.style.outline]
        })
        assert.deepEqual(result, ['target', 0, ''])
      })
    })

    describe('typo suggestions', () => {
      test('likely typos are warned about with a suggestion, and nothing else is', { timeout }, async () => {
        const result = await run(async ({ log, makeApp }) => {
          console.warn = console.error = (message) => log.push(message)
          const app = makeApp({ topbarroutes: undefined, history: 'memroy', somethingOfMyOwn: true })
          app.get('/about', (req, res) => res.render('pgae'))
          await app.triggerRoute({ route: '/about', metod: 'get' })
          await app.triggerRoute({ route: '/abuot' })
          await app.triggerRoute({ route: '/unrelated' })
          return log
        })
        assert.deepEqual(result.map(message => message.match(/did you mean '(.+)'\?/)?.[1]), ['topbarRoutes', 'memory', 'method', 'page', '/about', undefined])
      })
    })
  })
}
