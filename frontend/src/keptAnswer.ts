/* The one answer that could not be saved because the server was not there (Review.tsx). It stays on screen and is sent
   again with the same idempotency key and its original time until it is stored. In sessionStorage, so a reload keeps
   it; in memory only where the browser refuses storage. It is dropped when it is saved, or when the user leaves without
   saving it. */
import type { AnswerSide, DrawingMode, NextResponse, Rating } from './api'

export interface KeptAnswer {
  /** the idempotency key: every attempt is the same answer */
  key: string
  sid: number
  body: { card_id: number; rating: Rating; answered_at: string } & Record<string, unknown>
  /** it was sent once and no reply came: it may be stored already */
  sent: boolean
  /** the review's address, and the card as it stood */
  hash: string
  data: NextResponse
  answer: AnswerSide | null
  typed: string
  typedPinyin: string
  drawing: DrawingMode
  /** the session timer, in seconds */
  elapsed: number
}

const KEY = 'ziying-kept-answer'
let memory: KeptAnswer | null = null

export const keptAnswer = {
  get(): KeptAnswer | null {
    if (memory) return memory
    try {
      memory = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null')
    } catch {
      memory = null
    }
    return memory
  },
  set(a: KeptAnswer) {
    memory = a
    try {
      window.sessionStorage.setItem(KEY, JSON.stringify(a))
    } catch {
      /* no storage: in memory */
    }
  },
  drop() {
    memory = null
    try {
      window.sessionStorage.removeItem(KEY)
    } catch {
      /* no storage */
    }
  },
  /** forget the copy in memory, as a reload does (tests) */
  forget() {
    memory = null
  },
}
