/* Placeholders for a page whose data takes longer than 300 ms (App waits that long before it shows the page). */

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="page-skeleton" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <span key={i} className={`skeleton-line${i % 3 === 2 ? ' short' : ''}`} />)}
    </div>
  )
}

export function PageSkeleton() {
  return (
    <div className="page">
      <div className="page-skeleton" role="status" aria-label="Loading">
        <span className="skeleton-line title" />
        <span className="skeleton-line short" />
        {Array.from({ length: 6 }, (_, i) => <span key={i} className="skeleton-line" />)}
      </div>
    </div>
  )
}
