/**
 * Static skeleton for the Trader Notes shell. Used by route-level loading.tsx
 * files so navigation into the module feels immediate while server data loads.
 */
export function TraderNotesSkeleton({ variant = "overview" }: { variant?: "overview" | "workspace" }) {
  return (
    <div className="apple-ui tn-scope flex h-dvh w-full overflow-hidden bg-[var(--tn-canvas)]">
      <aside className="tn-sidebar hidden w-[264px] shrink-0 flex-col p-3 lg:flex" aria-hidden="true">
        <div className="flex items-center gap-2.5 px-1 py-1">
          <div className="tn-skeleton size-7 rounded-lg" />
          <div className="space-y-1.5">
            <div className="tn-skeleton h-3 w-24" />
            <div className="tn-skeleton h-2 w-14" />
          </div>
        </div>
        <div className="tn-skeleton mt-6 h-9 w-full" />
        <div className="mt-6 px-1">
          <div className="tn-skeleton h-2.5 w-20" />
        </div>
        <div className="mt-3 space-y-1.5">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="flex items-center gap-2 rounded-md px-2 py-1.5">
              <div className="tn-skeleton size-5 rounded-md" />
              <div className="tn-skeleton h-3 flex-1" style={{ maxWidth: `${68 - item * 7}%` }} />
            </div>
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="tn-header flex h-14 shrink-0 items-center gap-3 px-5" aria-hidden="true">
          <div className="tn-skeleton h-3.5 w-44" />
          <div className="tn-skeleton ml-auto hidden h-8 w-[260px] sm:block" />
          <div className="tn-skeleton size-8 rounded-full" />
        </div>

        <div className="flex-1 overflow-hidden px-5 py-7 sm:px-8 sm:py-9 lg:px-12 lg:py-11">
          <div className="mx-auto w-full max-w-[1200px]">
            <div className="tn-skeleton h-3 w-24" aria-hidden="true" />
            <div className="tn-skeleton mt-3 h-8 w-64" aria-hidden="true" />
            <div className="tn-skeleton mt-3 h-3.5 w-full max-w-md" aria-hidden="true" />

            {variant === "workspace" ? (
              <>
                <div className="mt-10 flex items-center gap-3" aria-hidden="true">
                  <div className="tn-skeleton size-11 rounded-xl" />
                  <div className="space-y-2">
                    <div className="tn-skeleton h-6 w-56" />
                    <div className="tn-skeleton h-3 w-36" />
                  </div>
                </div>
                <div className="tn-skeleton mt-8 h-px w-full" aria-hidden="true" />
                <div className="tn-skeleton mt-6 h-3.5 w-20" aria-hidden="true" />
                <div className="tn-skeleton mt-3 h-52 w-full rounded-xl" aria-hidden="true" />
              </>
            ) : (
              <>
                <div className="tn-skeleton mt-10 h-4 w-32" aria-hidden="true" />
                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className="min-h-[176px] rounded-[14px] border border-[var(--tn-border)] bg-[var(--tn-surface)] p-[18px]"
                    >
                      <div className="tn-skeleton size-10 rounded-[10px]" />
                      <div className="tn-skeleton mt-4 h-3.5 w-3/5" />
                      <div className="tn-skeleton mt-2.5 h-3 w-full" />
                      <div className="tn-skeleton mt-1.5 h-3 w-4/5" />
                      <div className="tn-skeleton mt-6 h-2.5 w-24" />
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        Loading Trader Notes…
      </span>
    </div>
  );
}
