/* The session that has just ended in this tab. Its summary, opened by the review itself, is the only one whose ratings
   can be changed; leaving it (or reloading) closes them for good, so a session from Recent sessions is read-only. The
   server refuses anything else too (check_rating_open() in reviews.py). */
export const justEnded: { id: number | null } = { id: null }
