import type { TraderWorkspaceSummary } from "@/components/trader-notes/types";
import Image from "next/image";
import { ArrowUpRight, Clock3 } from "lucide-react";
import Link from "next/link";
import { Pin } from "lucide-react";
import { WorkspaceItemMenu } from "@/components/trader-notes/workspace-item-menu";

export function WorkspaceCard({ workspace }: { workspace: TraderWorkspaceSummary }) {
  return (
    <article className="tn-card tn-workspace-cover-card tn-workspace-card-wrap group">
    <Link href={`/trader-notes/workspace/${workspace.id}`} className="tn-workspace-card-link focus-visible:outline-none" aria-label={`Open workspace ${workspace.title}`}>
      <div className="tn-workspace-card-cover">
        <Image src={workspace.coverImageUrl || "/trader-notes/workspacecover.webp"} alt="" fill unoptimized sizes="(max-width: 640px) 100vw, 360px" className="object-cover" />
        <ArrowUpRight size={16} aria-hidden="true" className="tn-card__open absolute right-3 top-3 rounded-full bg-black/30 p-1 text-white" />
        {workspace.pinned && <span className="tn-pinned-badge" title="Pinned workspace"><Pin size={13} fill="currentColor"/></span>}
      </div>
      <div className="tn-workspace-card-details">
        <span className="tn-workspace-card-icon" aria-hidden="true">{workspace.emoji || "📁"}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--tn-text)]">{workspace.title}</h3>
          {workspace.description && <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--tn-text-secondary)]">{workspace.description}</p>}
        </div>
      <div className="tn-workspace-card-opened flex shrink-0 items-center gap-1.5 text-[12px] text-[var(--tn-text-tertiary)]">
        <Clock3 size={12} aria-hidden="true" />
        <span>Opened {workspace.lastOpenedLabel}</span>
      </div>
      </div>
    </Link>
    <WorkspaceItemMenu workspace={{ id: workspace.id, title: workspace.title, pinned: workspace.pinned }} />
    </article>
  );
}
