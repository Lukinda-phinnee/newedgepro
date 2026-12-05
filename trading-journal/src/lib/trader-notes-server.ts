import type { TraderWorkspacePage, TraderWorkspaceSummary } from "@/components/trader-notes/types";
import type { TraderWorkspacePageRow, TraderWorkspaceRow } from "@/lib/db/notes";
import { formatUpdatedLabel, toIsoString } from "@/lib/trader-notes-format";

export function mapWorkspaceRow(row: TraderWorkspaceRow): TraderWorkspaceSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    emoji: row.emoji,
    coverImageUrl: row.coverImageUrl,
    updatedAt: toIsoString(row.updatedAt),
    updatedLabel: formatUpdatedLabel(row.updatedAt),
    lastOpenedLabel: formatUpdatedLabel(row.lastOpenedAt),
    pinned: row.pinned,
    pageCount: Number(row.pageCount ?? 0),
    sidebarPages: row.sidebarPages ?? [],
  };
}

export function mapWorkspacePageRow(row: TraderWorkspacePageRow): TraderWorkspacePage {
  return {
    id: row.id,
    title: row.title,
    emoji: row.emoji,
    coverImageUrl: row.coverImageUrl,
    lastOpenedLabel: formatUpdatedLabel(row.lastOpenedAt),
  };
}
