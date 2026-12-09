## API

### Default render method behavior

The default render method will handle both full page renders as well as rendering partials:

- If you set `res.title`, the page's title will be updated with its contents. Alternatively, if the template render output contains a `<title>` tag, the page's title will be updated with its contents.
  - When the new page is rendered, it will be announced to screen readers. The content to read to screen readers will be sourced from one of the following querySelectors: `[data-page-title]`, `h1[aria-label]`, `h1`, or `title` in that order.

- If the template render contains an `<html>` or `<head>` tag and there are new attributes on the `<html>` or `<head>` tags that aren't present in the current document, those attributes will be set on the current document. This behavior is additive or replacement-level only. Attributes cannot be removed simply by omitting them in the template render. If you want to remove an attribute, do it with JavaScript, or set it to a different value in your template render.

- If there are any new children for the `<head>` in the template render, they will be inserted into the current document's `<head>` tag if they are not present already.
  - If any of the new tags are `<link>` or `<script>` tags, the DOM update will be delayed until those external files load to prevent a [flash of unstyled content](https://en.wikipedia.org/wiki/Flash_of_unstyled_content).
  - If you set `res.removeMetaTags`, all `<meta>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeStyleTags`, all `<style>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeLinkTags`, all `<link>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeScriptTags`, all `<script>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeBaseTags`, all `<base>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeTemplateTags`, all `<template>` tags will be removed from the `<head>` before adding any new ones.
  - If you set `res.removeHeadTags`, all tags except `<title>` will be removed from the `<head>` before adding any new ones.

- If you set `res.target`, the DOM will be updated at that spot. `res.target` is a query selector, so an example value you could give it would be `#my-container`. That would replace the contents of the element with the id "my-container" with the output of your rendered template.
  - If the output of your rendered template also has an element matching the same query selector, then the contents of that portion of the output will be all that is used to replace the target.
  - If you do not set `res.target` and neither `app.defaultTarget` nor `app.defaultTargets` is set, then the contents of the `<body>` tag will be replaced with the output of your rendered template.
  - You can also supply an array of query selectors to `res.target`. Elements found matching the query selectors in the array will be replaced with the corresponding query selectors from the rendered template.
  - If you set `res.appendTargets = true`, any new target(s) you add will be in addition to whatever is set by `app.defaultTarget` or `app.defaultTargets`.

- If you set `res.focus`, the browser's focus will be set to that element after the page is rendered. If you do not set `res.focus` and the page was reached with the back or forward button, or `app.back()` or `app.forward()`, focus goes back to what had it when the page was left, usually the link that was followed, so a keyboard user carries on from where they were. Otherwise, the browser's focus will be set to the first non-inert element in the DOM with the `autofocus` attribute, or, if none are present, it will be set to whatever the target element was set to for the DOM update. If there are multiple targets, the first target on the list will be what is selected. Set `res.focus = false` to leave focus where it is for one render, or the `manageFocus` constructor param to `false` to do so for every render, for example in an app whose navigation happens beside content the user is working in.
  - What had focus is remembered by its `id` if it has one, or else by its tag, `href`, `name`, and position among the elements that share those, since every render replaces the elements themselves. If it can't be found or can't take focus, focus moves as it would otherwise.
  - A target element that can't take focus on its own is given `tabindex="-1"` so it can, and it keeps it: an element that stops being focusable while it has focus loses it, which would undo the move.

- After the page is rendered, its title is announced to screen readers through a visually hidden live region: the first element with a `data-page-title` attribute, or else an `<h1>`, or else the `<title>`. Set `res.announce = false` to skip this for one render, or the `announcePageChange` constructor param to `false` to skip it for every render.

- If you set `res.skipViewTransition`, the DOM update will not be wrapped in a `document.startViewTransition()` call, which is useful in improving performance if you're not doing an animation.

- If the user's system asks for reduced motion (`prefers-reduced-motion: reduce`), the DOM update is not wrapped in a view transition either. If your transitions are fit for someone who asked for reduced motion, such as a plain crossfade, set the `viewTransitionsWithReducedMotion` constructor param to `true`. Animations you run yourself from `beforeEveryRender` or `afterEveryRender` are yours to gate behind `prefers-reduced-motion`; see the `express-complex` sample app for one way to do it.

- There are also hooks for setting animations as well. See "Hooks for setting animations" below.

If this DOM manipulation behavior is undesirable to you, you can supply your own render method instead and do whatever you like. To supply your own render method, see the constructor parameter documentation below.

### Constructor parameters

#### Basic configuration

- `expressVersion` *[Number]*: Optionally set which version of the Express API to use for route string parsing. Supports values `4` or `5`, given as a number or a string; anything above `5` uses the Express 5 parser. Express 3 and below are not supported. Defaults to `5`.
- `templatingEngine` *[String]*: Which Express templating system to use. You must include the package in your app and supply the module as an argument to this param. This param is required if you use the default render method and do not supply your own.
- `templates` *[Object]*: Supply an object with keys that are template names and values that are template strings. This param is required if you use the default render method and do not supply your own.
- `htmlValidator` *[Object]*: Optionally supply an HTML validator to check the markup your templates render. Anything with a `validateStringSync(markup)` or `validateString(markup)` method will do; an [html-validate](https://html-validate.org/) instance is what this was built against, and `singlePageExpress.htmlValidateConfig` is a config for one that accounts for what a templating engine does to your markup. Only relevant if you use the default render method. Default: none.
- `renderMethod(template, model callback)` *[Function]*: Optionally supply a function to execute when `res.render` is called in your routes. If you do not provide one, a default one will be used that will render your template with your chosen templating engine and make appropriate updates to the DOM. See below for details about what the default render method does specifically and how to customize its behavior.
- `disableTopbar` *[Boolean]*: Disable the [top bar](https://buunguyen.github.io/topbar/) loading bar. Default: `false` (the loading bar is enabled by default)
- `topbarConfig` *[Object]*: Options to supply to [top bar](https://buunguyen.github.io/topbar/) to customize its aesthetics and behavior. See the site's documentation for a list of options.
- `topBarRoutes` *[Array of Strings]*: Which routes to use [top bar](https://buunguyen.github.io/topbar/) on. Defaults to all if this option is not supplied.
- `topbarDelay` *[Number]*: How long in milliseconds a navigation has to still be working before the [top bar](https://buunguyen.github.io/topbar/) appears at all. A navigation that has its content ready sooner never shows one. Set it to `0` to show the bar the moment a navigation starts. Default: `250`.
- `alwaysSkipViewTransition` *[Boolean]*: When set to true, if using the default render method, the DOM update will not be wrapped in a `document.startViewTransition()` call, which is useful in improving performance if you're not doing an animation. Default: `false`.
- `viewTransitionsWithReducedMotion` *[Boolean]*: Wrap DOM updates in view transitions even for a user whose system asks for reduced motion. Only set this if your transitions are fit for them. Default: `false`.
- `alwaysScrollTop` *[Boolean]*: Always scroll to the top of the page after every render instead of remembering the scroll position of each page visited and restoring that scroll position when you revisit those pages. Default: `false`.
- `scrollRestoration` *[Boolean]*: Remember the scroll position of each page visited and restore it when you revisit the page. Set it to `false` to leave the scroll position alone instead, which also saves measuring every element with an `id` on every navigation. Default: `true`.
- `manageFocus` *[Boolean]*: Move the browser's focus to the new content after every render, if using the default render method. See "Default render method behavior" above. Default: `true`.
- `announcePageChange` *[Boolean]*: Announce the new page's title to screen readers after every render, if using the default render method. Default: `true`.
- `history` *[String]*: Where navigations are recorded: `'browser'` in the browser's own history, `'memory'` in a history of the app's own that leaves the url alone, or `'none'`. See "History" in the usage docs. `'memory'` suits a page loaded from a file, as in an Electron app. Default: `'browser'`.

#### Customizing the default render method's behavior

These constructor params are only relevant if you're not supplying a custom render method.

##### Pre-render

- `beforeEveryRender(params)` *[Function]*: Optionally supply a function to execute just before your template is rendered and written to the DOM. Useful for beginning a CSS transition.
  - You can also set `res.beforeRender(params)` *[Function]* on a per request basis.
  - The `params` argument contains:
    - `model` *[Object]*: The data model supplied to the template to be rendered.
    - `doc` *[String]*: The document object created from the template after it is rendered.
    - `markup` *[String]*: The HTML string that will be written to the page.
    - `targets` *[Array of Strings]*: The list of DOM nodes that will be updated.
    - `htmlValidation` *[Object]*: The report from the `htmlValidator`, if one is supplied; `null` otherwise.
- `defaultTarget` *[String]*: Query string representing the default element to target if one is not supplied by `res.target`. Defaults to the `<body>` tag if neither `res.target` or `app.defaultTarget` is supplied.
- `defaultTargets` *[Array of Strings]*: Array of query strings representing elements to target for replacement if such an array is not supplied by `res.target`. Elements found matching the query strings in the array will be replaced with the corresponding query string from the rendered template.
- `updateDelay` *[Number]*: How long to wait in milliseconds between rendering the template and writing its contents to the DOM. This is useful to give your animations time to animate if you're using animations. Default: `0`.
  - You can also set `res.updateDelay` on a per request basis.

##### Post-render

- `afterEveryRender(params)` *[Function]*: Optionally supply a function to execute just after your template is rendered and written to the DOM. Useful for finishing a CSS transition.
  - You can also set `res.afterRender(params)` *[Function]* on a per request basis.
  - The `params` argument contains:
    - `model` *[Object]*: The data model supplied to the template rendered.
    - `doc` *[String]*: The document object created from the template after it was rendered.
    - `markup` *[String]*: The HTML string that was written to the page.
    - `targets` *[Array of Strings]*: The list of DOM nodes that were updated.
- `postRenderCallbacks` *[Object]*: Optionally supply an object with keys that are template names and values that are functions to execute after that template renders. You can also supply `*` as a key to execute a post-render callback after every template render.

### Application object

When you call the constructor, it will return an `app` object.

#### Properties

- `afterEveryRender(params)` *[Function]*: Function to execute after every template render sourced from the constructor params.
- `alwaysScrollTop` *[Boolean]*: If true, the app will not remember scroll position on a per-page basis.
- `announcePageChange` *[Boolean]*: Whether the new page's title is announced to screen readers after every render, sourced from the constructor params.
- `historyMode` *[String]*: Where navigations are recorded: `'browser'`, `'memory'`, or `'none'`, sourced from the `history` constructor param, or `'memory'` if the browser refused to record one.
- `manageFocus` *[Boolean]*: Whether focus is moved to the new content after every render, sourced from the constructor params.
- `scrollRestoration` *[Boolean]*: Whether scroll positions are remembered and restored, sourced from the constructor params.
- `alwaysSkipViewTransition` *[Boolean]*: When set to true, if using the default render method, the DOM update will not be wrapped in a `document.startViewTransition()` call.
- `viewTransitionsWithReducedMotion` *[Boolean]*: Whether DOM updates are wrapped in view transitions even for a user whose system asks for reduced motion, sourced from the constructor params.
- `appVars` *[Object]*: List of variables stored via `app.set()` and retrieved with `app.get()`.
- `beforeEveryRender(params)` *[Function]*: Function to execute before every template render sourced from the constructor params.
- `defaultTarget` *[String]*: Query string representing the default element to target if one is not supplied by `res.target`.
- `defaultTargets` *[Array of Strings]*: Optional array of query strings representing elements to target for replacement if such an array is not supplied by `res.target`.
- `expressVersion` *[Number]*: Which version of the Express API to use for route string parsing sourced from the constructor params.
- `postRenderCallbacks` *[Object]*: List of callback functions to execute after a render event occurs sourced from the constructor params.
- `routes` *[Object]*: List of routes registered with `single-page-express`.
- `routeCallbacks` *[Object]*: List of callback functions executed when a given route is visited.
- `templates` *[Object]*: List of templates loaded into into `single-page-express` sourced from the constructor params.
- `templatingEngine` *[String]*: The templating engine module loaded into `single-page-express` sourced from the constructor params.
- `topbarEnabled` *[Boolean]*: Whether or not the top loading bar is enabled.
- `topbarRoutes` *[Array of Strings]*: Which routes to use the top loading bar on; defaults to all if this option is not supplied.
- `updateDelay` *[Number]*: How long to wait before rendering a template sourced from constructor params.
- `urls` *[Object]*: List of URLs that have been visited and metadata about them, keyed by route, query string included, and the body the page was asked for with, if any.

## Express API implementation

`single-page-express` is a *partial* frontend implementation of the [Express 5 API](https://expressjs.com/en/5x/api.html). Below is a full list of Express API methods and the degree to which it is implemented.

These docs describe the Express 5 API, which is what `single-page-express` targets by default. Set the `expressVersion` constructor param to `4` to target the [Express 4 API](https://expressjs.com/en/4x/api.html) instead; where the two differ, it is noted below.

### App constructor methods

**Not supported**: None from Express are implemented. `single-page-express` implements its own constructor which is described above.

### Application object

#### Settings

- `case sensitive routing` *[Boolean]*: Supported. Defaults to `false`.
- `env` *[String]*: Supported. Defaults to `production`.
- `etag`: **Not supported** because there is no request cycle concept in single page app contexts.
- `jsonp callback name`: **Not supported** because it is not useful in single page app contexts.
- `json escape`:  **Not supported** because it is not useful in single page app contexts.
- `json replacer`:  **Not supported** because it is not useful in single page app contexts.
- `json spaces`:  **Not supported** because it is not useful in single page app contexts.
- `query parser` *[Boolean]*: Partially supported. In Express there are multiple options, but in `single-page-express` you can set it to either `true` or `false`. It defaults to `true`.
- `strict routing` *[Boolean]*: Supported. Defaults to `false`.
- `subdomain offset` *[Number]*: Supported. Defaults to `2`.
- `trust proxy`: **Not supported** because there is no request cycle concept in single page app contexts.
- `views`: **Not supported** because there is no concept of a "view engine" in `single-page-express`. Instead, you supply a templating system to `single-page-express`'s constructor if you're using the default render method or author your own render method and wire up templating systems yourself.
- `view cache`: **Not supported** because there is no concept of a "view engine" in `single-page-express`. Instead, you supply a templating system to `single-page-express`'s constructor if you're using the default render method or author your own render method and wire up templating systems yourself.
- `view engine`: **Not supported** because there is no concept of a "view engine" in `single-page-express`. Instead, you supply a templating system to `single-page-express`'s constructor if you're using the default render method or author your own render method and wire up templating systems yourself.
- `x-powered-by`: **Not supported** because there is no request cycle concept in single page app contexts.

#### Properties

- `app.locals` *[Object]*: Supported. As in Express, what you store on it is handed to every template along with the model, which overrides it.
- `app.mountpath` *[String]*: Supported. Returns the path this app was mounted at with `app.use()`, or `''` if it is not mounted on another app.
- `app.parent` *[Object]*: The app this one is mounted on, or `null`.

#### Events

- `mount`: Supported. Fires on an app when it is mounted on another app with `app.use()`, with the parent app as its argument. Apps also support `on()`, `once()`, `off()`, `removeListener()` and `emit()` for this purpose; they are not full Node.js event emitters, and `mount` is the only event `single-page-express` itself fires.

#### Methods

- `app.all()`: Supported.
- `app.delete()`: Supported.
- `app.disable()`: Supported.
- `app.disabled()`: Supported.
- `app.enable()`: Supported.
- `app.enabled()`: Supported.
- `app.engine()`: **Stubbed out** but does nothing because there is no concept of a "view engine" in `single-page-express`. Instead, you supply a templating system to `single-page-express`'s constructor if you're using the default render method or author your own render method and wire up templating systems yourself.
- `app.get()`: Supported. (Both versions.)
- `app.listen()`: **Stubbed out** but does nothing because there is no "server" concept in single page app contexts.
- `app.METHOD()`: Supported.
- `app.param()`: Supported. The callback is called as `(req, res, next, value, name)` when a route captures that param, before the route's own handlers, and runs once per request per param. The Express signature that takes an array of names is **not supported**; register each name separately.
- `app.path()`: Supported. Returns the full path this app was mounted at, walking up through any parent apps.
- `app.post()`: Supported.
- `app.put()`: Supported.
- `app.render()`: Supported.
- `app.route()`: Supported.
- `app.set()`: Supported.
- `app.use()`: Supported. Accepts an optional path, then any number of middleware functions, arrays of them, routers, or other `single-page-express` apps. Middleware runs in registration order for every request whose path it matches, and error handling middleware is identified by its arity of four, as in Express.
  - One difference from Express, by design: middleware alone will never cause a link or form submit to be captured. `single-page-express` only hijacks an event when a *route* matches it, because middleware registered at `/` would otherwise turn every link on the page, including links to other sites, into a single page app navigation.

##### New methods defined by single-page-express

- `app.triggerRoute(params)`: This will activate the route callback registered for a given route, as though a link was clicked or a form was POSTed. Returns a promise that resolves once the route callback has finished and what it rendered is on the page, its render callback included, so you can `await` it. A handler that returns without calling `next()` counts as finished; if it calls `next()` later from a timer or a callback, the rest of the stack still runs, but the promise doesn't wait for it. It rejects with any error the route or a render callback threw that nothing handled, and a route nothing handles is warned about.
  - Params accepted by `app.triggerRoute` include:
    - `route` *[String]*: Which route you're triggering.
    - `method` *[String]*: e.g. GET, POST, etc. (Case insensitive.)
    - `body` *[Object]*: What to supply to `req.body`, for any method. A GET's body is kept in the history, so going back to the page asks for it with the same body.
    - `history` *[String]*: How a GET is recorded in the history: `'push'` (the default), `'replace'`, or `'none'`.
- `app.back()` and `app.forward()`: Move back or forward through the history, as the browser's buttons do, in any history mode. Each returns a promise that resolves with `true` once the page moved to has rendered, or `false` if there was nowhere to go.
- `app.canGoBack()` and `app.canGoForward()`: Whether there's an entry in the history to move back or forward to.

### Request object

#### Properties

- `req.app` *[Object]*: Supported, however the app object returned will not have all the same properties and methods as Express itself due to the API differences documented above.
- `req.baseUrl` *[String]*: Supported. The path a router or sub-app was mounted at, or `''` for routes registered directly on the app.
- `req.body` *[Object]*: Supported.
- `req.cookies` *[Object]*: Supported.
- `req.fresh` *[Boolean]*: **Stubbed out**. This will always be `true` because there is no request cycle concept in single page app contexts.
- `req.hostname` *[String]*: Supported.
- `req.ip` *[String]*: **Stubbed out**. This will always be `127.0.0.1` because there is no request cycle concept in single page app contexts.
- `req.ips` *[Array of Strings]*: **Stubbed out**. This will always be `[]` because there is no request cycle concept in single page app contexts.
- `req.method` *[String]*: Supported.
- `req.originalUrl` *[String]*: Supported.
- `req.params` *[Object]*: Supported.
- `req.path` *[String]*: Supported.
- `req.protocol` *[String]*: Supported.
- `req.query` *[String]*: Supported.
- `req.res` *[Object]*: Supported.
- `req.route` *[Object]*: Supported. An object with the matched route's `path` and a `methods` object. Express also exposes a `stack` on it; that is **not supported**.
- `req.secure` *[Boolean]*: Supported.
- `req.signedCookies` *[Object]*: **Stubbed out**. This will always be `{}` because there is no request cycle concept in single page app contexts.
- `req.stale` *[Boolean]*: **Stubbed out**. This will always be `false` because there is no request cycle concept in single page app contexts.
- `req.subdomains` *[Array of Strings]*: Supported.
- `req.url` *[String]*: Supported. The path being handled, with any mount path removed; `req.originalUrl` keeps the whole thing.
- `req.xhr` *[Boolean]*: **Stubbed out**. This will always be `true` because there is no request cycle concept in single page app contexts.
- Other `req` properties [from the Node.js API](https://nodejs.org/api/http.html#class-httpincomingmessage): **Stubbed out**. They are uncommonly used in Express applications, so they return inert values rather than doing anything, but they are present so that a route written against them does not crash when it is reused on the frontend. This covers `aborted`, `complete`, `connection`, `headers`, `headersDistinct`, `httpVersion`, `httpVersionMajor`, `httpVersionMinor`, `rawHeaders`, `rawTrailers`, `socket`, `statusCode`, `statusMessage`, `trailers`, `trailersDistinct`, and the readable stream properties `destroyed`, `readable` and `readableEnded`.

#### Methods

- `req.param()`: Supported. Reads the named value from `req.params`, then `req.body`, then `req.query`, falling back to the default value you pass. It is deprecated in Express, but it is still there, so it is still here.
- All other Express request object methods (`req.accepts()`, `req.acceptsCharsets()`, `req.acceptsEncodings()`, `req.acceptsLanguages()`, `req.get()`, `req.is()` and `req.range()`) are **stubbed out** but do nothing, because they all pertain to the HTTP traffic flowing back and forth between the server and client, and there is no request cycle in single page app contexts.

Likewise all other `req` methods [from the Node.js API](https://nodejs.org/api/http.html#class-httpincomingmessage) are **stubbed out**: `destroy()` and `setTimeout()`, along with the readable stream methods `isPaused()`, `pause()`, `pipe()`, `read()`, `resume()`, `setEncoding()`, `unpipe()`, `unshift()`, `wrap()` and the event emitter methods `addListener()`, `emit()`, `off()`, `on()`, `once()`, `removeAllListeners()` and `removeListener()`. There is no request body stream in the browser, so they do nothing; the ones that return the request in Node.js return it here too, so chaining still works.

#### New properties defined by single-page-express

- `req.backButtonPressed` *[Boolean]*: This will be `true` when the browser back button was pressed. A class `backButtonPressed` will also be added to the `<html>` element.
- `req.forwardButtonPressed` *[Boolean]*: This will be `true` when the browser forward button was pressed. A class `forwardButtonPressed` will also be added to the `<html>` element.
- `req.signal` *[AbortSignal]*: Aborted once a later navigation supersedes this one. A route doing slow work can check `req.signal.aborted`, or pass it to `fetch()`, to stop early; whatever a superseded navigation renders isn't written to the page either way.
- `req.singlePageExpress` *[Boolean]*: This property will always be set to `true`. You can use it to detect whether your route is executing in the `single-page-express` context or not.

### Response object

#### Properties

- `res.app` *[Object]*: Supported, however the app object returned will not have all the same properties and methods as Express itself due to the API differences documented above.
- `res.headersSent` *[Boolean]*: **Stubbed out**. This will always be `false` because nothing is ever sent over the wire in single page app contexts.
- `res.locals` *[Object]*: Supported. As in Express, what you store on it for the duration of a request is handed to the template `res.render()` renders, overriding `app.locals`, and overridden by the model.
- `res.req` *[Object]*: Supported.
- Other `res` properties [from the Node.js API](https://nodejs.org/api/http.html#class-httpserverresponse): **Stubbed out**. They are uncommonly used in Express applications, so they return inert values rather than doing anything, but they are present so that a route written against them does not crash when it is reused on the frontend. This covers `connection`, `destroyed`, `finished`, `sendDate`, `socket`, `strictContentLength`, `writable`, `writableEnded` and `writableFinished`. `statusCode` and `statusMessage` are real: they record whatever you set, including through `res.status()` and `res.writeHead()`.

##### New properties defined by single-page-express

- `res.appendTargets` *[Boolean]*: If using the default render method, set this to `true` to make the target(s) you set with `res.target` apply *in addition to* whatever is set by `app.defaultTarget` or `app.defaultTargets`, rather than replacing them. Has no effect unless `res.target` is also set.
- `res.afterRender(params)` *[Function]*: If using the default render method, you can set this to a function that will execute after every render.
- `res.beforeRender(params)` *[Function]*: If using the default render method, you can set this to a function that will execute before every render.
- `res.announce` *[Boolean]*: If using the default render method, set this to `false` to skip announcing the new page to screen readers for this render.
- `res.focus` *[String or Boolean]*: If using the default render method, if you set `res.focus`, the browser's focus will be set to that element after the page is rendered. If you do not set `res.focus`, then the browser's focus will be set to the first non-inert element in the DOM with the `autofocus` attribute, or, if none are present, it will be set to whatever the target element was set to for the DOM update. Set it to `false` to leave focus where it is for this render.
- `res.removeBaseTags` *[Boolean]*: If using the default render method, this will remove any `<base>` tags from the page before doing the DOM update.
- `res.removeHeadTags` *[Boolean]*: If using the default render method, this will remove all children of the `<head>` tag except the title element from the page before doing the DOM update.
- `res.removeLinkTags` *[Boolean]*: If using the default render method, this will remove any `<link>` tags from the page before doing the DOM update.
- `res.removeMetaTags` *[Boolean]*: If using the default render method, this will remove any `<meta>` tags from the page before doing the DOM update.
- `res.removeScriptTags` *[Boolean]*: If using the default render method, this will remove any `<script>` tags from the page before doing the DOM update.
- `res.removeStyleTags` *[Boolean]*: If using the default render method, this will remove any `<style>` tags from the page before doing the DOM update.
- `res.removeTemplateTags` *[Boolean]*: If using the default render method, this will remove any `<template>` tags from the page before doing the DOM update.
- `res.skipViewTransition` *[Boolean]*: If using the default render method, this will prevent DOM updates from being wrapped in `document.startViewTransition()` calls.
- `res.target` *[String or Array of Strings]*: If using the default render method, use this variable to set a query selector or array of query selectors to determine which DOM node contents will be replaced by your template render's contents. If none is supplied, and neither `app.defaultTarget` nor `app.defaultTargets` is set, then the contents of the `<body>` tag will be replaced with the output of your rendered template.
- `res.title` *[String]*: If using the default render method, use this variable to set a page title for the new render.
- `res.updateDelay` *[Number]*: If using the default render method, use this variable to set a delay in milliseconds before the render occurs. If not using the default render method, this property will still allow you to specify a delay before resetting the scroll position.
- `res.resetScroll` *[Boolean]*: Purges the memory of the scroll position for this route so that scroll position is reset to the top for this page and all its child containers.

#### Methods

- `res.append()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set. Appends to an existing header, turning it into an array as Express does.
- `res.attachment()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.cookie()`: Supported, and chainable. As in Express, `maxAge` is in milliseconds and an object is stored as JSON, which `req.cookies` reads back. A cookie set from the browser can't be `HttpOnly` or signed, so those options are left off, with a warning.
- `res.clearCookie()`: Supported, and chainable.
- `res.download()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.end()`: **Stubbed out** because nothing is ever sent over the wire, but it does set `res.writableEnded` and `res.writableFinished` so that code checking those behaves consistently.
- `res.format()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.get()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set.
- `res.json()`: Supported, but behaves differently than Express. This method will log the JSON data to the console.
- `res.jsonp()`: **Stubbed out** but does nothing because it is not useful in single page app contexts.
- `res.links()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.location()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set.
- `res.redirect()`: Supported. A redirect from a GET takes the place of the page that redirected in the history, as a server redirect does, and a redirect to a url no route handles, such as one only the server has or one on another origin, is left to the browser to load.
- `res.render()`: Supported.
- `res.send()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.sendFile()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.sendStatus()`: **Stubbed out** but does nothing because there is no request cycle concept in single page app contexts.
- `res.set()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set. Also accepts an object of several headers at once, and is aliased as `res.header()`.
- `res.status()`: Supported in the sense that no status is ever sent, but the code is recorded on `res.statusCode` and can be read back.
- `res.type()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set. Sets `Content-Type` verbatim; unlike Express it does not look up MIME types from an extension.
- `res.vary()`: Supported in the sense that headers have no meaning in the browser, but they are recorded, so a route that sets a header and reads it back gets what it set.
- Other `res` methods [from the Node.js API](https://nodejs.org/api/http.html#class-httpserverresponse): **Stubbed out**, so that a route written against them does not crash when it is reused on the frontend. The header methods `appendHeader()`, `getHeader()`, `getHeaderNames()`, `getHeaders()`, `hasHeader()`, `removeHeader()`, `setHeader()` and `writeHead()` are backed by the same store as their Express equivalents, so a route that sets a header and reads it back gets what it set. Nothing is ever sent over the wire, so `addTrailers()`, `cork()`, `uncork()`, `destroy()`, `flushHeaders()`, `setTimeout()`, `write()`, `writeContinue()`, `writeEarlyHints()` and `writeProcessing()` do nothing, as do the event emitter methods `addListener()`, `emit()`, `off()`, `on()`, `once()`, `removeAllListeners()` and `removeListener()`.

### Router

`singlePageExpress.Router([options])` creates a router, which holds its own stack of middleware and routes and is mounted on an app or another router with `use()`. See [the Express docs](https://expressjs.com/en/5x/api.html#router).

#### Options

- `caseSensitive` *[Boolean]*: Supported. Overrides the app's `case sensitive routing` setting for this router's own routes.
- `strict` *[Boolean]*: Supported. Overrides the app's `strict routing` setting for this router's own routes.
- `mergeParams` *[Boolean]*: **Not supported** as an option, because params captured by a mount path are always visible to the routes beneath it, which is what `mergeParams: true` does in Express.

#### Methods

- `router.all()`: Supported.
- `router.METHOD()`: Supported.
- `router.param()`: Supported. Works the same way as `app.param()`, for the routes this router holds.
- `router.route()`: Supported.
- `router.use()`: Supported.

#### Properties

- `router.stack` *[Array]*: The layers registered on this router, in order. The shape of a layer is an implementation detail and differs from Express's.
