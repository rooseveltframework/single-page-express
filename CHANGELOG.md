## 2.3.4

- Fixed the package being published without the built files in `dist`, which made requiring or importing it fail; `npm pack` and `npm publish` now run the build first, so a publish can't leave them out again.

## 2.3.3

- Changed the standalone builds from UMD to plain scripts that declare the `singlePageExpress` global, so they can no longer be loaded with AMD or `require()`. Use the `.cjs` or `.mjs` builds instead.
- Fixed `app.triggerRoute` never settling when a render hook throws or a target or focus selector is invalid.
- Fixed `app.back()` and `app.forward()` never settling when called again before the previous call finishes.
- Fixed the scroll position not updating when a route keeps working after it renders.
- Fixed a `nomodule` script, or a stylesheet with no `href` or a `disabled` attribute, in a template's head holding the page back forever.
- Fixed `app.render` clearing the `updateDelay` constructor param.
- Fixed errors thrown by an async handler after it calls `next()` being swallowed.
- Fixed `req.cookies` using the least specific cookie when several share a name.
- Fixed a render target that can already take focus, such as a button, being removed from the tab order.
- Fixed the focus outline being removed from elements that can be reached with the keyboard.
- Updated dependencies.

## 2.3.2

- Changed `res.render` to hand templates `app.locals` and `res.locals` along with the model, as Express does. The model overrides `res.locals`, which overrides `app.locals`.
- Changed form handling to work the way the browser does. A form with no `action` submits to the page it's on. A GET form puts its fields in `req.query` rather than `req.body`. A submit button's `formaction`, `formmethod` and `formtarget` are honored, and a submit that something else has already prevented is left alone.
- Changed link handling to capture relative urls, absolute urls to the same origin, and links with a hash, which is scrolled to once the page renders.
- Changed `res.redirect` so that a redirect from a GET takes the place of the page that redirected in the history, and a redirect to a url no route handles is left to the browser to load.
- Changed a memory history to give the page the app started on an entry of its own, so the back button can return to it. Going back or forward to a page no route handles now loads it in the browser.
- Changed `res.cookie` and `res.clearCookie` to return `res` so they chain, to read `maxAge` in milliseconds as Express does, and to store an object as JSON, which `req.cookies` reads back. `HttpOnly` is left off with a warning, since the browser drops any cookie set from the page that asks for it.
- Changed a key repeated in the query string or a form to be read as an array, as Express does.
- Fixed `next('route')` running the rest of the current route's handlers instead of skipping them.
- Fixed a handler that calls `next()` later, from a timer or a callback, stopping the request.
- Fixed errors not reaching the error handlers of a router or app mounted where they happened, or a route's own error handlers.
- Fixed a new `<link>` in a template's head that never loads anything, such as a canonical link, holding the page back forever.
- Fixed the top bar staying on screen after a navigation that rendered nothing, failed, or rendered a template that doesn't exist.
- Fixed links and forms going to whichever app was made first, so a sub-app made before the app it's mounted on took them.
- Fixed one cookie that isn't valid percent encoding breaking every navigation.
- Fixed an `expressVersion` given as a string, or above `5`, using the Express 4 route parser.
- Fixed params not being decoded in Express 4 mode.
- Fixed `req.path` reporting the url's path rather than the one asked for, which differ for a POST and in a memory history.
- Fixed the constructor throwing when called with no options.
- Fixed a render callback never hearing about a template that doesn't exist or failed to render.
- Fixed a new `<script>` in a template's head losing its contents, its `type` and its other attributes.
- Fixed requiring the module throwing where there is no DOM, such as from routes shared with the server.
- Fixed `app.use()` with an array of paths mounting its middleware at `/`, and added support for regular expressions as route paths.
- Fixed `req.subdomains` for a `subdomain offset` of `0` and for an ip address.
- Fixed `package.json`'s `main` pointing at a file that isn't published.
- Updated dependencies.

## 2.3.1

- Changed the default render method to skip view transitions for users whose system asks for reduced motion. Added the `viewTransitionsWithReducedMotion` constructor param to keep them.
- Changed the default render method to put focus back where it was when a page was left, usually the link that was followed, on going back or forward to that page.
- Changed the `express-complex` sample app to animate only for users who have not asked for reduced motion.
- Updated dependencies.

## 2.3.0

- Added the `history` constructor param: `'browser'` (the default), `'memory'`, which records navigations in a history of the app's own and leaves the url alone, as suits a page loaded from a file in an Electron app, or `'none'`. Also added a `history` param for `app.triggerRoute`: `'push'`, `'replace'`, or `'none'`. A browser that refuses to record a navigation switches the app to a memory history, with a warning, rather than the navigation failing.
- Added `app.back()`, `app.forward()`, `app.canGoBack()`, and `app.canGoForward()`, which work in any history mode.
- Added `req.signal`, which is aborted once a later navigation supersedes the request.
- Added the `scrollRestoration`, `manageFocus`, and `announcePageChange` constructor params, and `res.focus = false` and `res.announce = false` to skip moving focus or announcing the page for one render.
- Fixed `app.triggerRoute` return behavior that could cause race conditions.
- Fixed overlapping navigations causing race conditions.
- Fixed the back and forward buttons asking for a page without its query string or the body it was asked for with. Both are kept in the history now.
- Fixed a click on an element inside a link, such as an icon, not being captured, and fixed clicks the browser gives a meaning of its own being captured: with a modifier key or a button other than the main one, or on a link with a `target`, a `download` attribute, or another origin.
- Fixed a query string with a `?` in a value being read with a `, ` in its place.
- Fixed scroll positions being remembered by path alone, so every page a route showed for a different query string or body shared one.
- Fixed a custom `renderMethod` never restoring the scroll position, and a `<link>` or `<script>` in a new page's head that failed to load holding the page back forever.
- Updated dependencies.

## 2.2.0

- Added `singlePageExpress.htmlValidateConfig`, an [html-validate](https://html-validate.org/) config to hand the `htmlValidator` param. It is `html-validate:recommended` with `attribute-boolean-style` and `attribute-empty-style` turned off, by default.
- Added `topbarDelay`, which is how long a navigation has to still be working before the top bar appears at all, defaulting to 250ms. Set it to `0` for the previous behavior of showing the bar the moment a navigation starts.
- Fixed the top bar vanishing the moment a view transition started and reappearing when it ended.
- Fixed the listener that scrolled the page after a view transition never being removed. Each navigation added another one, so the tenth navigation ran ten of them, each restoring the scroll position of whichever page it had been created for.
- Updated dependencies.

## 2.1.0

- Added support for Express middleware. `app.use()` accepts an optional path followed by any number of middleware functions, arrays of them, routers, or other apps, and error handling middleware is identified by its arity of four, as in Express. Middleware alone will never cause a link or form submit to be captured; only a matching route does that.
- Added support for the Express Router. `singlePageExpress.Router([options])` creates a router that holds its own middleware, routes and param callbacks, and is mounted with `use()` on an app or another router.
- Added support for mounting apps. A `single-page-express` app can be mounted on another one with `app.use()`, which sets `app.mountpath` and `app.parent`, makes `app.path()` report the full mount path, fires the `mount` event, and sets `req.baseUrl` and `req.url` for requests it handles.
- Added support for `app.param()` and `router.param()`.
- Added optional HTML validation of post-rendered templates via the new `htmlValidator` constructor param. Supply an [html-validate](https://html-validate.org/) instance, or anything with a `validateStringSync()` or `validateString()` method, and the markup your templates produce is checked on every render, with problems reported to the console and the full report handed to your render hooks as `params.htmlValidation`.
- Added stubs for the native Node.js `http.IncomingMessage` and `http.ServerResponse` properties and methods that Express's request and response objects inherit, so that a route written against them does not crash when it is reused on the frontend.
- Added support for `req.param()`, `res.locals`, `app.locals`, and the header methods `res.set()`, `res.get()`, `res.append()`, `res.header()`, `res.location()`, `res.type()`, `res.vary()` and `res.status()`, which now record what they are given so a route that sets a header or a status and reads it back gets what it set.
- Added support for changing `case sensitive routing` and `strict routing` after routes have been registered; route patterns are now compiled on demand rather than at registration time.
- Fixed a bug that caused the remembered scroll position of a page to be lost whenever it was returned to with the back or forward button. The browser updates `window.location` before firing `popstate`, so the scroll position being saved for the page being left was written under the key of the page being returned to, overwriting the very position that was about to be restored. Scroll positions are now saved under the route that is actually on screen.
- Fixed a bug that caused a page's scroll position to be remembered separately per query string rather than per path.
- Fixed a bug that caused the back button to fail to restore the page the user started on. The history entry the page loads on has no state of its own, and the popstate handler ignores entries without one, so the first press of the back button changed the URL without re-rendering.
- Fixed a bug that caused `app.all` to register unusable routes, making routes declared with it never fire.
- Fixed a bug that caused the `case sensitive routing` setting to be applied backwards; routes are now matched case insensitively by default and case sensitively when the setting is enabled, as in Express.
- Fixed a bug that caused route params to be lowercased when case insensitive routing was in effect.
- Fixed a bug that caused `req.cookies` to contain a phantom entry when no cookies were set, and to truncate cookie values containing `=`.
- Fixed a bug that caused `req.protocol` to include a trailing colon rather than reporting the protocol the way Express does.
- Fixed a bug that caused `res.appendTargets` to persist across renders instead of being cleared after each one.
- Fixed a bug that caused the default render method to throw instead of logging an error when no templating engine was supplied.
- Fixed a bug that caused the default render method to skip focusing elements it should focus and focus elements declared inert.
- Fixed a bug that caused `app.afterEveryRender`, `res.afterRender`, and the screen reader announcement to fire once per target rather than once per render.
- Fixed a bug that caused a crash when `res.resetScroll` was set on a page that had not been visited before.
- Fixed a bug that caused Express 4 route params to be extracted with a fragile pattern instead of the route parser's own key names.
- Fixed the Teddy example in the usage docs, which never registered its templates with Teddy and so rendered template names instead of templates.
- Fixed the Express 5 wildcard route example in the usage docs, which used a route pattern the route parser rejects.
- Fixed the documented type and description of `res.appendTargets`, which is a boolean flag rather than a list of selectors, and corrected its name where the docs called it `res.addTargets`.
- Updated dependencies.

## 2.0.5

- Added `app.alwaysSkipViewTransition` and `res.skipViewTransition` options. When set to true, if using the default render method, the DOM update will not be wrapped in a `document.startViewTransition()` call, which is useful in improving performance if you're not doing an animation. Default: `false`.
- Fixed a bug that caused some `app.get` calls to fail despite correctly matching the API.
- Updated dependencies.

## 2.0.4

- Fixed a bug that caused a race condition related to view transitions and afterRender methods and render callbacks.
- Fixed a bug that caused Single Page Express to trigger on `<a>` elements that do not have `href` attributes.
- Fixed a bug that caused Single Page Express to trigger on `<form>` elements that do not have `action` attributes.
- Fixed a bug that caused history state to be modified in ways that could cause crashes.
- Updated dependencies.

## 2.0.3

- Fixed regression that caused after-render actions to break in Chrome in the default render method.
- Updated dependencies.

## 2.0.2

- Fixed regression that caused middleware support to break routes without middleware.
- Updated dependencies.

## 2.0.1

- Added support for middleware on routes.
- Updated dependencies.

## 2.0.0

- Breaking: Changed default Express API version to 5.
  - To migrate:
    - Most apps probably only need to change `*` routes to `*all`.
    - Apps that use more complex routing may need other changes.
    - Full list of considerations for migrating to Express 5: https://expressjs.com/en/guide/migrating-5.html
- Fixed a bug that caused `req.body` to populate `{}` instead of `undefined` in Express 5 mode.
- Fixed a bug that caused the default `/` route to not load in some situations.
- Fixed a bug that caused extra `<head>` tags to get inserted into the DOM with the default render method in some situations.
- Fixed issues in sample app 2.
- Updated dependencies.

## 1.2.0

- Added view transition support in the default render method.
- Added support for multiple DOM update targets in the default render method.
- Added `req.backButtonPressed` and `req.forwardButtonPressed` to `app`.
- Added classes `backButtonPressed` and `forwardButtonPressed` which will populate on the `<html>` element if either button was pressed.
- Added `[data-page-title]` to the top of the list of accepted query selectors for sourcing content to announce to screen readers when a new page is rendered.
- Added new params to the `res.beforeRender(params)`, `beforeEveryRender(params)`, `res.afterRender(params)`, and `afterEveryRender(params)` methods:
  - It now supplies an object with:
    - `model`: The data model supplied to the template to be rendered.
    - `doc`: The document object created from the template after it is rendered.
    - `markup`: The HTML string that will be written to the page.
    - `targets`: The list of DOM nodes that will be updated.
- Fixed a bug that caused `postRenderCallbacks` not to function properly.
- Fixed a bug related to script tags from the rendered page being executed unnecessarily.
- Fixed a bug causing unnecessary outlines to appear on page transitions in Safari.
- Updated dependencies.

## 1.1.1

- Fixed crash related to unfinished HTML validation feature.
- Updated dependencies.

## 1.1.0

- Added feature which will allow `single-page-express` to remember the scroll position of pages that have been visited. It will also remember the scroll position of child containers on each page as well, but only if those containers have assigned `id` attributes.
  - Added `alwaysScrollTop` param which will let you disable this behavior app wide and `res.resetScroll` which will let you disable this behavior on a per-route basis.
- Added new behaviors to the default render method. It will now:
  - Update the attributes of the `<html>` and `<head>` tags.
  - Add new children to the `<head>` tag if anything new is in the template render.
  - Delay the DOM update until any new `<link>` or `<script>` tags load to prevent a FOUC.
  - Set browser focus appropriately after the DOM update. Also added `res.focus` to let you set it manually.
  - Announce page changes to screen readers.
- Added `res` properties which will let you remove elements from the `<head>` tag on a per route basis: `res.removeMetaTags`, `res.removeStyleTags`, `res.removeLinkTags`, `res.removeScriptTags`, `res.removeBaseTags`, `res.removeTemplateTags`. There is also `res.removeHeadTags` to remove all children of the `<head>` tag except the `<title>` tag.
- Added `topBarRoutes` param to allow restricting the top bar to certain routes.
- Added `req.singlePageExpress` which you can use to detect if your route is executing in the `single-page-express` context.
- Fixed a bug which caused back/forward buttons to not function properly sometimes.
- Fixed a bug which would cause the top bar not to ever hide if it was enabled but the default render method was replaced.
- Fixed a bug in the Express sample app that would cause server-rendering to fail on routes with more than one `/`.
- Added a new sample app.
- Added an automated test suite and a few starter tests.
- Refactored some code to simplify it.
- Removed some unneeded dependencies.
- Updated dependencies.

## 1.0.3

- Fixed missing exports so you can require/import Single Page Express less verbosely in your projects.
- Updated docs to clarify what the different builds of Single Page Express are meant to be used for.
- Updated dependencies.

## 1.0.2

- Fixed bug causing custom `res` variables to not be set properly during certain default render method calls.
- Fixed broken Express 5 support.
- Updated dependencies.

## 1.0.1

- Fixed broken postinstall script.

## 1.0.0

- Initial version.
