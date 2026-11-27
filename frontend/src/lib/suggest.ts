/** Progressively longer prefixes of a name, each ending on a word with 2+ non-space chars. Max 4. */
export function getSuggestionStrings(str: string): string[] {
  const suggestions: string[] = []
  let index = 0
  for (;;) {
    const result = new RegExp(`.{${index}}.*?\\S{2,}`).exec(str)
    if (result && result[0].length > index) {
      suggestions.push(result[0])
      index = result[0].length
    } else break
  }
  return suggestions.slice(0, 4)
}

/** Strips common processor prefixes like "SQ *" / "TST* " / "SP " before suggesting. */
export function cleanName(name: string): string {
  name = name.replace(/^[A-Za-z]{1,3} *\* */, '')
  if (name.startsWith('SP ')) name = name.replace(/SP +/, '')
  return name
}

/** Prefers a longer suggestion (up to the 3rd) if the added text is plain words. */
export function getBestSuggestion<T extends { text: string }>(infos: T[]): T {
  let best = infos[0]
  for (let i = 1; i < Math.min(3, infos.length); i++) {
    const added = infos[i].text.slice(infos[i - 1].text.length)
    if (/^[A-Za-z\- ']+$/.test(added)) best = infos[i]
    else break
  }
  return best
}
