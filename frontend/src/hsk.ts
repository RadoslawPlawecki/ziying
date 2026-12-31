/* The HSK level of a character or a word, as it is shown everywhere (the server looks it up: src/ziying/hsk.py). Always "HSK 1",
   never "Level 1": the levels of the app are the user's own. */
export const HSK_LEVELS = [1, 2, 3, 4, 5, 6, 7] as const
/** "HSK 1"; 7 is the band "HSK 7–9", which the syllabus lists as one; null: "Not in HSK". */
/** Under the heading HSK, the number alone: "1", "7–9"; "–" outside the lists. */
export const hskNumber = (level: number | null) => (level == null ? '–' : level >= 7 ? '7–9' : String(level))
export const hskLabel = (level: number | null) => (level == null ? 'Not in HSK' : level >= 7 ? 'HSK 7–9' : `HSK ${level}`)
/** The HSK levels of a Characters filter ("1,2", "none" left out), in order. */
export const hskLevelsOf = (v: string | null | undefined) =>
  (v ? v.split(',') : [])
    .map(Number)
    .filter((n) => (HSK_LEVELS as readonly number[]).includes(n))
    .sort((a, b) => a - b)
/** Their characters that are not added yet (Characters' Missing), or null without a level. */
export const missingUrl = (levels: number[]) => (levels.length ? `/api/hsk/missing?levels=${levels.join(',')}` : null)
/** "HSK 1", "HSK 1 and HSK 2", "HSK 1, HSK 2 and HSK 3" */
export const hskLabels = (levels: number[]) => {
  const l = levels.map(hskLabel)
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? '')
}
