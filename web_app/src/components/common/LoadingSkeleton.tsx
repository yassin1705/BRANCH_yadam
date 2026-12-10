export function LoadingSkeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-[#E6EBF2]/80 ${className}`} />
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="grid grid-cols-6 gap-4 items-center">
          <LoadingSkeleton className="h-4 w-20" />
          <LoadingSkeleton className="h-4 w-32" />
          <LoadingSkeleton className="h-4 w-24" />
          <LoadingSkeleton className="h-4 w-28" />
          <LoadingSkeleton className="h-5 w-16" />
          <LoadingSkeleton className="h-5 w-20" />
        </div>
      ))}
    </div>
  )
}
