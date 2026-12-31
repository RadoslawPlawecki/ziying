/* Phones: "‹ More" above the pages that open from the More page (pages/More.tsx). It always leads to More: back in
   the history when More led here, so its scroll position is kept. */
import { useState } from 'react'
import { navigate } from '../App'
import { readEntry } from '../entry'
import { MORE } from '../nav'
import { BackLink } from './Icon'
import { PHONE, useMedia } from './media'

export default function MoreBack() {
  const phone = useMedia(PHONE)
  const [from] = useState(() => readEntry().from)
  if (!phone) return null
  return (
    <BackLink
      href={`#${MORE}`}
      onLeave={() => {
        if (from === MORE) window.history.back()
        else navigate(MORE)
      }}
    >
      More
    </BackLink>
  )
}
