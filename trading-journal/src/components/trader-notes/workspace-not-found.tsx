import Link from "next/link";

export function WorkspaceNotFound() {
  return (
    <div className="apple-ui mx-auto flex w-full max-w-[720px] flex-col items-center px-5 py-24 text-center sm:px-8">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--tn-text)]">
        Workspace not found
      </h1>
      <p className="mt-2 max-w-md text-[13.5px] leading-6 text-[var(--tn-text-secondary)]">
        This workspace may have been removed, or it belongs to a different
        trader.
      </p>
      <Link href="/trader-notes" className="tn-btn-secondary mt-5">
        Back to workspaces
      </Link>
    </div>
  );
}
