// remembers what had focus on each page, and moves focus once a page is rendered

// finds the elements that share a tag, href, and name
function elementsMatching ({ tag, href, name }) {
  return [...document.getElementsByTagName(tag)].filter(el => el.getAttribute('href') === href && el.getAttribute('name') === name)
}

// remembers what has focus on the page being left: the link that was clicked, the button that submitted the form, or else whatever had focus
//
// a page left by going back or forward keeps what it had, since focus there is usually just where the last render put it
function rememberFocus (app, { currentRoute, focusOnLeaving }, { params, traversing }) {
  if (!app.manageFocus || traversing) return
  const trigger = (params.event?.type === 'click' ? params.event.target.closest?.('a[href]') : params.event?.submitter) || document.activeElement
  let description = null
  if (trigger && trigger !== document.body && trigger !== document.documentElement) {
    // renders replace elements, so the trigger is described by its id, or else by its tag, href, name, and position among the elements that share those
    if (trigger.id) description = { id: trigger.id }
    else {
      description = { tag: trigger.tagName, href: trigger.getAttribute('href'), name: trigger.getAttribute('name') }
      description.index = elementsMatching(description).indexOf(trigger)
    }
  }
  focusOnLeaving.set(currentRoute, description)
}

// focuses res.focus, or else what had focus when the page was left if going back or forward, or else an autofocus element, or else the first target
function moveFocus (app, navigation, selector, target) {
  const inertSelector = '[inert], [aria-disabled="true"], [aria-hidden="true"]'
  let focusEl = selector ? document.querySelector(selector) : null
  const returnFocusTo = navigation?.returnFocusTo
  if (!focusEl && returnFocusTo) {
    const returnEl = returnFocusTo.id ? document.getElementById(returnFocusTo.id) : elementsMatching(returnFocusTo)[returnFocusTo.index]
    if (returnEl && !returnEl.closest(inertSelector)) {
      returnEl.focus({ preventScroll: app.scrollRestoration }) // scroll restoration sets the scroll position itself
      if (document.activeElement === returnEl) return // otherwise the element can't take focus
    }
  }
  focusEl = focusEl || document.body.querySelector('[autofocus]')
  if (focusEl?.closest(inertSelector)) focusEl = null
  const focusingTarget = !focusEl
  if (focusingTarget) {
    focusEl = document.querySelector(target)
    if (focusEl && focusEl.tabIndex < 0) focusEl.setAttribute('tabindex', '-1') // makes a non-focusable element focusable; removing it afterward would lose focus
  }
  if (focusEl && (focusingTarget || focusEl !== document.activeElement)) {
    focusEl.focus({ preventScroll: focusingTarget })
    if (focusEl.tabIndex < 0) focusEl.style.outline = 'none' // safari outlines everything that is focused, but only elements reachable with the keyboard need an outline
  }
}

module.exports = { moveFocus, rememberFocus }
