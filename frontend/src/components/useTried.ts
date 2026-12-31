/* A form's button is never off for something missing: pressed, it says under each such field what to do and goes to the first
   (invalidFields.ts). From then on every sentence follows its field: it goes as soon as the field is right. */
import { useEffect, useState, type RefObject } from 'react'
import { invalidFields } from './invalidFields'

export function useTried<K extends string>(root: RefObject<HTMLElement | null>, problems: Partial<Record<K, string>>) {
  const [tried, setTried] = useState(0)
  useEffect(() => {
    if (tried) invalidFields(root.current)
  }, [tried, root])
  return {
    /** what to do in this field, once the button was pressed */
    wrong: (k: K): string | undefined => (tried ? problems[k] : undefined),
    /** the button was pressed: true when nothing is missing */
    check: () => {
      if (!Object.values(problems).some(Boolean)) return true
      setTried((n) => n + 1)
      return false
    },
  }
}
