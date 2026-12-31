export default function ShowroomLoading() {
  return (
    <div className="flex h-screen overflow-hidden bg-neutral-950 text-white">
      <aside className="hidden w-64 shrink-0 border-r border-neutral-800 bg-neutral-950 p-4 md:block">
        <div className="h-10 w-36 animate-pulse rounded-lg bg-neutral-800" />
        <div className="mt-8 space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-9 w-full animate-pulse rounded-lg bg-neutral-900" />
          ))}
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="h-14 border-b border-neutral-800 px-5" />
        <div className="flex min-h-0 flex-1 gap-6 px-6 py-5">
          <div className="hidden w-64 shrink-0 animate-pulse rounded-xl bg-neutral-900 lg:block" />
          <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="relative h-[420px] overflow-hidden rounded-md border border-white/10 bg-neutral-900"
              >
                <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-neutral-800 via-neutral-900 to-neutral-800" />
                <div className="relative z-10 flex h-full flex-col justify-between p-5">
                  <div className="space-y-2">
                    <div className="h-6 w-2/3 animate-pulse rounded bg-neutral-700/60" />
                    <div className="h-4 w-1/3 animate-pulse rounded bg-neutral-800" />
                  </div>
                  <div className="space-y-3">
                    <div className="h-7 w-1/2 animate-pulse rounded bg-neutral-700/60" />
                    <div className="flex gap-2">
                      <div className="h-8 w-20 animate-pulse rounded-xl bg-neutral-800" />
                      <div className="h-8 w-24 animate-pulse rounded-xl bg-neutral-800" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
