import { Skeleton, SkeletonCard } from '@/components/ui/SkeletonCard'

export default function RunDetailLoading() {
  return (
    <div className="p-6" aria-busy="true" aria-label="Loading run details">
      {/* Breadcrumb skeleton */}
      <div className="flex items-center gap-2 mb-4">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-2" />
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-2" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-2" />
        <Skeleton className="h-4 w-20" />
      </div>

      {/* Header skeleton */}
      <div className="flex items-start justify-between mb-6">
        <div className="space-y-2">
          <Skeleton className="h-6 w-72" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      </div>

      {/* Tab list skeleton */}
      <div className="flex gap-1 border-b border-[oklch(0.25_0.010_250)] mb-4 pb-0">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-16 rounded-none rounded-t" />
        ))}
      </div>

      {/* Content skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-3 space-y-2"
          >
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>

      <SkeletonCard />
    </div>
  )
}
