export default function Loading() {
  return (
    <div className="animate-pulse space-y-6">
      {/* PageHeader Skeleton */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <div className="h-8 w-48 bg-slate-200 dark:bg-slate-700 rounded-lg mb-2" />
          <div className="h-4 w-72 bg-slate-100 dark:bg-slate-800 rounded-md" />
        </div>
        <div className="h-10 w-32 bg-slate-200 dark:bg-slate-700 rounded-lg" />
      </div>

      {/* Table Card Skeleton */}
      <div className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
        {/* Toolbar */}
        <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="h-6 w-32 bg-slate-200 dark:bg-slate-700 rounded-md" />
          <div className="h-8 w-64 bg-slate-100 dark:bg-slate-800 rounded-lg" />
        </div>

        {/* Header row */}
        <div className="flex gap-4 mb-4 px-2">
          <div className="h-4 w-8 bg-slate-200 dark:bg-slate-700 rounded" />
          <div className="h-4 w-32 bg-slate-200 dark:bg-slate-700 rounded" />
          <div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded ml-auto" />
        </div>

        {/* Data rows */}
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4 py-2 px-2 rounded-lg">
              <div className="h-4 w-8 bg-slate-100 dark:bg-slate-800 rounded" />
              <div className="h-4 w-40 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="hidden sm:flex gap-3 ml-auto">
                <div className="h-7 w-7 bg-slate-200 dark:bg-slate-700 rounded-md" />
                <div className="h-7 w-7 bg-slate-100 dark:bg-slate-800 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
