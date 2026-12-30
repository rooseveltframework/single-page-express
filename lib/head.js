// updates the head tag with the one from the template; returns a promise that resolves once its new stylesheets and scripts finish loading, or fail to

// the render options that remove tags from the head tag, and what each one removes
const headTagOptions = {
  removeMetaTags: 'head meta',
  removeStyleTags: 'head style',
  removeLinkTags: 'head link',
  removeScriptTags: 'head script',
  removeBaseTags: 'head base',
  removeTemplateTags: 'head template',
  removeHeadTags: 'head > :not(title)'
}

function updateHead (doc, renderOptions) {
  // remove tags from the head tag if any res.remove* properties are set
  for (const [name, selector] of Object.entries(headTagOptions)) {
    if (renderOptions[name]) for (const tag of document.querySelectorAll(selector)) tag.remove()
  }

  // update the attributes of the html tag and head tag; preexisting attributes will not be removed; only new ones added or old ones updated
  for (const attrib of doc.documentElement.attributes) document.documentElement.setAttribute(attrib.name, attrib.value)
  for (const attrib of doc.head.attributes) document.head.setAttribute(attrib.name, attrib.value)

  // add any new tags to the head tag from the new page that aren't present in the previous page; the title has been dealt with already
  const oldHeadTags = [...document.head.children].map(el => el.outerHTML)
  const newHeadTags = [...doc.head.children].filter(el => !oldHeadTags.includes(el.outerHTML) && !(el.nodeName === 'TITLE' && document.querySelector('title')))

  // the render waits for these before updating the DOM to prevent a FOUC https://en.wikipedia.org/wiki/Flash_of_unstyled_content
  const loadPromises = []
  const waitToLoad = (el) => loadPromises.push(new Promise(resolve => {
    el.addEventListener('load', resolve)
    el.addEventListener('error', resolve)
  }))
  for (const tag of newHeadTags) {
    if (tag.nodeName === 'SCRIPT' && !(tag.src && [...document.scripts].some(script => script.src === tag.src))) {
      // a script from a parsed template is inert, so a copy is made to run it
      const script = document.createElement('script')
      for (const attrib of tag.attributes) script.setAttribute(attrib.name, attrib.value)
      script.textContent = tag.textContent
      if (tag.src) {
        script.async = tag.hasAttribute('async') // new scripts run in the order the template lists them, unless they ask not to
        if (!tag.noModule) waitToLoad(script) // browsers never load a nomodule script
      }
      document.head.appendChild(script)
    } else {
      if (tag.nodeName === 'LINK' && tag.relList.contains('stylesheet') && tag.hasAttribute('href') && !tag.hasAttribute('disabled')) waitToLoad(tag) // other links may never fire a load event
      document.head.appendChild(tag)
    }
  }

  return Promise.all(loadPromises)
}

module.exports = { headTagOptions, updateHead }
