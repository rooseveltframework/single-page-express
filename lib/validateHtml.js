// checks post-rendered markup with the html validator supplied to the app, if there is one, and logs what it finds; returns its report, or a promise of one
function validateHtml (app, template, markup) {
  if (!app.htmlValidator) return null
  const validateMethod = ['validateStringSync', 'validateString'].find(name => typeof app.htmlValidator[name] === 'function')
  if (!validateMethod) {
    console.error('single-page-express: the htmlValidator supplied has neither a `validateStringSync` nor a `validateString` method; supply an html-validate instance or something with a compatible api.')
    app.htmlValidator = null // so this is only reported once
    return null
  }

  const logReport = (report) => {
    if (!report || report.valid) return
    for (const message of (report.results || []).flatMap(result => result.messages || [])) {
      const text = `single-page-express: invalid html in the post-rendered template '${template}' at line ${message.line}, column ${message.column}: ${message.message}${message.ruleId ? ` [${message.ruleId}]` : ''}`
      if (message.severity === 1) console.warn(text) // html-validate uses 1 for warnings and 2 for errors
      else console.error(text)
    }
  }

  let report = null
  try {
    report = app.htmlValidator[validateMethod](markup)
  } catch (error) {
    console.error(`single-page-express: the htmlValidator threw while checking the template: ${template}`)
    console.error(error)
  }
  if (typeof report?.then === 'function') {
    report.then(logReport, error => {
      console.error(`single-page-express: the htmlValidator rejected while checking the template: ${template}`)
      console.error(error)
    })
  } else logReport(report)
  return report
}

module.exports = validateHtml
