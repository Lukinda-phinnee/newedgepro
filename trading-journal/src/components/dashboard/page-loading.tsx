function Block({ className = "" }: { className?: string }) {
  return <div className={`motion-safe:animate-pulse motion-reduce:animate-none rounded-xl border border-border/60 bg-card/50 ${className}`} />;
}

function Metrics({ count = 4 }: { count?: number }) {
  return <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: count }, (_, i) => <Block key={i} className="h-28" />)}</div>;
}

export function DashboardPageLoading() {
  return (
    <div role="status" aria-label="Loading dashboard" className="apple-ui space-y-5">
      <span className="sr-only">Loading dashboard</span>
      <Block className="h-20 w-full" />
      <Metrics />
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-5">
        <Block className="h-[340px] lg:col-span-2" />
        <Block className="h-[340px] lg:col-span-3" />
      </div>
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-5">
        <Block className="h-[340px] lg:col-span-3" />
        <Block className="h-[340px] lg:col-span-2" />
      </div>
      <Block className="h-[280px] w-full" />
    </div>
  );
}

export function TradeLogPageLoading() {
  return <div className="space-y-5"><div className="flex h-10 items-center justify-between"><Block className="h-9 w-40" /><Block className="h-9 w-56" /></div><div className="grid grid-cols-7 gap-2">{Array.from({ length: 35 }, (_, i) => <Block key={i} className="h-24" />)}</div></div>;
}

export function TradeReviewPageLoading() {
  return <div className="space-y-5"><Metrics /><Block className="h-11 w-56" /><Block className="h-[460px] w-full" /></div>;
}

export function PortfolioHubPageLoading() {
  return (
    <div role="status" aria-label="Loading portfolio overview" className="apple-ui space-y-5">
      <span className="sr-only">Loading portfolio overview</span>
      <Metrics />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Block className="h-[300px] lg:col-span-8" />
        <Block className="h-[300px] lg:col-span-4" />
      </div>
      <div className="flex flex-col gap-3 border-y border-border py-3 sm:flex-row sm:items-center sm:justify-between">
        <Block className="h-10 w-full max-w-[420px]" />
        <div className="flex gap-2">
          <Block className="h-9 w-52" />
          <Block className="h-9 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => <Block key={index} className="h-60" />)}
      </div>
    </div>
  );
}

export function EdgePageLoading() {
  return <div className="grid min-h-[70vh] grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]"><Block className="h-[600px]" /><div className="space-y-4"><Block className="h-20" /><Block className="h-48" /><Block className="h-64" /></div></div>;
}

export function RuleEnginePageLoading() {
  return <div className="space-y-5"><div className="flex items-center justify-between"><Block className="h-9 w-56" /><Block className="h-9 w-36" /></div><Metrics /><div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Block className="h-[420px]" /><Block className="h-[420px]" /></div></div>;
}

export function PlanPageLoading() {
  return (
    <div role="status" aria-label="Loading trading plan" className="apple-ui flex min-h-[70vh] flex-col gap-3 lg:flex-row lg:gap-4">
      <span className="sr-only">Loading trading plan</span>
      <div className="hidden w-64 shrink-0 space-y-3 lg:block xl:w-72">
        <Block className="h-12 w-full" />
        <Block className="h-20 w-full" />
        <Block className="h-20 w-full" />
        <Block className="h-20 w-full" />
      </div>
      <div className="flex min-h-[70vh] min-w-0 flex-1 flex-col gap-3">
        <div className="grid h-11 grid-cols-3 gap-1 lg:hidden">
          {Array.from({ length: 3 }, (_, index) => <Block key={index} className="h-10" />)}
        </div>
        <Block className="h-12 w-full" />
        <Block className="flex-1" />
      </div>
      <Block className="hidden h-[70vh] w-80 shrink-0 lg:block xl:w-96" />
    </div>
  );
}

export function SectionPageLoading() {
  return <div className="mx-auto max-w-3xl space-y-5 py-8"><Block className="h-8 w-36" /><Block className="h-12 w-72" /><Block className="h-5 w-full max-w-xl" /><Block className="mt-10 h-64 w-full" /></div>;
}

export function NavigationPageLoading({ href }: { href: string }) {
  if (href === "/dashboard") return <DashboardPageLoading />;
  if (href === "/trade-log") return <TradeLogPageLoading />;
  if (href === "/trade-review") return <TradeReviewPageLoading />;
  if (href === "/portfolio-hub") return <PortfolioHubPageLoading />;
  if (href === "/edge") return <EdgePageLoading />;
  if (href === "/rule-engine") return <RuleEnginePageLoading />;
  if (href === "/plan") return <PlanPageLoading />;
  return <SectionPageLoading />;
}
