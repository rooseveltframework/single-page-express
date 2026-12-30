// creates app.render, which implements the express api on the surface, then updates the DOM with the rendered template unless the user supplied their own render method
//
// it returns a promise that settles once the render is on the page and its callback, if it returned a promise, has settled. a render belonging to a superseded navigation is not written to the page
const announcePageChange = require('./announce')
const { moveFocus } = require('./focus')
const { headTagOptions, updateHead } = require('./head')
const { supersede } = require('./navigation')
const { claimScroll } = require('./scroll')
const { hideTopbar } = require('./topbar')
const { didYouMean } = require('./typos')
const validateHtml = require('./validateHtml')

const createRender = (app, internals, options) => function (template, model, callback) {
  if (typeof model === 'function') { // res.render(view, callback)
    callback = model
    model = undefined
  }

  // the response or app this was called on, which holds the options for this render; outside strict mode `this` is the window if it was called detached
  const context = this && typeof this === 'object' && this !== window ? this : {}

  // the template sees app.locals, then res.locals, then the model, each overriding the one before
  model = { ...app.locals, ...(context !== app ? context.locals : undefined), ...model }

  // the navigation this render belongs to, if it was called as res.render rather than app.render
  const navigation = internals.navigationOf.get(context)
  if (navigation?.controller.signal.aborted) return Promise.resolve()
  if (navigation) {
    supersede(internals, navigation)
    internals.currentRoute = navigation.pageKey
  }
  let finish
  let fail
  const rendered = new Promise((resolve, reject) => { finish = resolve; fail = reject })
  navigation?.renders.push(rendered)

  // move the render options off the context so they do not persist into the next render
  const renderOptions = {}
  for (const name of ['title', 'beforeRender', 'target', 'appendTargets', 'focus', 'announce', 'skipViewTransition', 'updateDelay', 'afterRender', ...Object.keys(headTagOptions)]) {
    renderOptions[name] = context[name]
    if (context !== app || name !== 'updateDelay') context[name] = null // app.updateDelay is a constructor param, so it has to persist
  }
  const updateDelay = parseInt(renderOptions.updateDelay) || parseInt(app.updateDelay) || 0

  const runPostRenderCallbacks = () => {
    const wildcard = Object.keys(app.postRenderCallbacks).find(key => key.startsWith('*')) // allows both the * and *all syntax
    for (const key of [template, wildcard]) {
      if (!app.postRenderCallbacks[key]) continue
      if (typeof app.postRenderCallbacks[key] === 'function') app.postRenderCallbacks[key](model)
      else console.error(`single-page-express: post-render callback for ${key} is not a function.`)
    }
  }

  // execute user-supplied render method if it is provided; if it returns a promise, the render is done once that settles
  if (options.renderMethod) {
    let result
    try {
      result = options.renderMethod(template, model, callback)
    } catch (error) {
      fail(error)
      return rendered
    }
    runPostRenderCallbacks()
    Promise.resolve(result).then(() => {
      if (navigation) navigation.customRender = true
      finish()
    }, fail)
    return rendered
  }

  // execute default render method if the user does not supply one
  let err
  let markup = ''
  let htmlValidation = null
  let doc
  if (!app.templates) {
    err = 'single-page-express: no templates are loaded.'
    console.log('template:', template)
    console.log('model:', model)
  } else if (typeof app.templatingEngine?.render !== 'function') {
    err = 'single-page-express: no template engine is loaded or the engine supplied does not have a `render` method; please use a templating engine that is compatible with Express'
    console.error(err)
  } else if (!app.templates[template]) {
    err = `single-page-express: attempted to render template which does not exist: ${template}`
    const suggestion = didYouMean(template, Object.keys(app.templates))
    if (suggestion) err += `;${suggestion}`
    console.error(err)
  } else {
    try {
      markup = app.templatingEngine.render(template, model)
      htmlValidation = validateHtml(app, template, markup) // validation never blocks a render
      doc = new window.DOMParser().parseFromString(markup, 'text/html')
    } catch (error) {
      const msg = `single-page-express: error parsing post-rendered template: ${template}`
      console.error(msg)
      console.error(error.message)
      err = msg + '\n' + error.message
    }
  }

  // if there is nothing to write to the page, only the callback is left to run
  if (err) {
    try {
      Promise.resolve(typeof callback === 'function' ? callback(err, markup) : undefined).then(finish, fail)
    } catch (error) {
      fail(error)
    }
    return rendered
  }

  // replace the page title with res.title, or else with the template's <title>
  const titleEl = document.querySelector('title')
  const newTitle = renderOptions.title || doc.querySelector('title')?.textContent
  if (titleEl && newTitle !== undefined) titleEl.textContent = newTitle

  // determine the targets
  const targets = renderOptions.target ? (renderOptions.appendTargets ? app.defaultTargets : []).concat(renderOptions.target) : app.defaultTargets

  // call beforeRender methods if they exist
  const renderHookParams = { model, markup, doc, targets, htmlValidation }
  if (typeof app.beforeEveryRender === 'function') app.beforeEveryRender(renderHookParams)
  if (typeof renderOptions.beforeRender === 'function') renderOptions.beforeRender(renderHookParams)

  // update the DOM once the new stylesheets and scripts have loaded
  updateHead(doc, renderOptions).then(() => {
    window.setTimeout(async () => {
      if (navigation?.controller.signal.aborted) return finish() // a later navigation has its own render to show
      let callbackResult
      let updateError = null
      const attempt = (work) => {
        try {
          work()
        } catch (error) {
          updateError = updateError || error
        }
      }
      const updateDom = () => {
        attempt(() => {
          // write the new markup into each target
          let updatedATarget = false
          for (const target of targets) {
            const targetEl = document.querySelector(target)
            if (!targetEl) {
              err = `single-page-express: invalid target supplied: ${target}`
              console.error(err)
              continue
            }
            updatedATarget = true
            // write the template's matching element, or else the contents of its body; a body tag's innerHTML is updated rather than its outerHTML to prevent duplicate head tags
            targetEl[targetEl.nodeName === 'BODY' ? 'innerHTML' : 'outerHTML'] = doc.querySelector(target)?.outerHTML ?? doc.body.innerHTML
          }

          // the remaining work applies to the render as a whole, so it happens once after every target has been written
          if (updatedATarget) {
            if (app.announcePageChange && renderOptions.announce !== false) announcePageChange()
            if (app.manageFocus && renderOptions.focus !== false) moveFocus(app, navigation, renderOptions.focus, targets[0])

            // call afterRender methods if they exist
            if (typeof app.afterEveryRender === 'function') app.afterEveryRender(renderHookParams)
            if (typeof renderOptions.afterRender === 'function') renderOptions.afterRender(renderHookParams)
          }
        })

        // call user-defined callback supplied to the render method if it exists; a promise it returns is awaited later so that it doesn't hold up a view transition
        attempt(() => { if (typeof callback === 'function') callbackResult = callback(updateError || err, markup) })
        attempt(runPostRenderCallbacks)
      }

      // claimed before the update starts, so a transition interrupted by the next navigation settles its own page
      const settlePage = claimScroll(app, navigation || internals.lastDispatchedNavigation)
      await hideTopbar(app, internals)

      const reducedMotion = !app.viewTransitionsWithReducedMotion && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (document.startViewTransition && !renderOptions.skipViewTransition && !app.alwaysSkipViewTransition && !reducedMotion) {
        const viewTransition = document.startViewTransition(updateDom)
        viewTransition.finished.then(settlePage, settlePage) // a transition that is skipped or interrupted still has to settle the page
        await viewTransition.updateCallbackDone.catch(() => {})
      } else {
        updateDom()
        window.setTimeout(settlePage, updateDelay) // give a css animation the same amount of time the update itself was given
      }
      if (updateError) return fail(updateError)
      Promise.resolve(callbackResult).then(finish, fail)
    }, updateDelay)
  })
  return rendered
}

module.exports = createRender
