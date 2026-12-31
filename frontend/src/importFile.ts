/* What Import and backup knows about files: the kinds a CSV can hold, with their columns (CSV_HEADERS in importer.py; a test compares
   them), which kind a file's name says, and the file read into memory once. */
export const CSV_COLUMNS = {
  characters: 'hanzi, keyword, pinyin, tone, level, order, guest, place, objects, scene, notes, audio, sketch_path, stroke_gif_path, source_url',
  words: 'word, pinyin, meaning, level, order, notes',
  guests: 'initial, name, category, level, notes',
  places: 'final, name, level, notes',
  spots: 'final, tone, name, notes',
  objects: 'glyph, meaning, level, notes, character',
} as const
export type CsvKind = keyof typeof CSV_COLUMNS
export const CSV_KINDS = Object.keys(CSV_COLUMNS) as CsvKind[]

/** The kind a CSV's name says ("my-words.csv"), as the command line guesses it (guess_csv_entity() in importer.py). */
const GUESS_ORDER: CsvKind[] = ['guests', 'places', 'spots', 'objects', 'characters', 'words']
export function guessKind(name: string): CsvKind | null {
  const n = name.toLowerCase()
  return GUESS_ORDER.find((k) => n.includes(k.slice(0, -1))) ?? null
}
export const isCsv = (name: string) => name.toLowerCase().endsWith('.csv')

/** The file with its content in memory: the preview and Apply send the same bytes, whatever happens to it on disk. */
export async function readFile(file: File): Promise<File> {
  return new File([await file.arrayBuffer()], file.name, { type: file.type })
}
