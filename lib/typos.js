// finds typos and suggests corrections for them

// returns a suggestion to append to a message, or an empty string if no candidate is within a few typos of the name
function didYouMean (name, candidates) {
  name = '' + name
  let closest
  let closestDistance = Math.min(3, Math.ceil(name.length / 3)) + 1 // shorter names are allowed fewer typos
  for (const candidate of candidates) {
    // levenshtein distance, computed one row at a time
    let row = Array.from({ length: candidate.length + 1 }, (_, index) => index)
    for (let i = 1; i <= name.length; i++) {
      const nextRow = [i]
      for (let j = 1; j <= candidate.length; j++) {
        nextRow[j] = Math.min(row[j] + 1, nextRow[j - 1] + 1, row[j - 1] + (name[i - 1] === candidate[j - 1] ? 0 : 1))
      }
      row = nextRow
    }
    if (row[candidate.length] < closestDistance) {
      closest = candidate
      closestDistance = row[candidate.length]
    }
  }
  return closest === undefined ? '' : ` did you mean '${closest}'?`
}

// warns about unknown params that look like a typo of a known one; other unknown params are ignored
function warnAboutTypos (params, knownParams, description) {
  for (const name of Object.keys(params)) {
    if (knownParams.includes(name)) continue
    const suggestion = didYouMean(name, knownParams)
    if (suggestion) console.warn(`single-page-express: unknown ${description} '${name}';${suggestion}`)
  }
}

module.exports = { didYouMean, warnAboutTypos }
