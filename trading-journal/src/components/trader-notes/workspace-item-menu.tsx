"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Pencil, Pin, PinOff, Trash2, Loader2 } from "lucide-react";
import { renameWorkspaceAction } from "@/app/(dashboard)/trader-notes/actions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

export type WorkspaceMenuItem = { id: string; title: string; pinned: boolean };
export type PageMenuItem = { id: string; workspaceId: string; title: string };

export function WorkspaceItemMenu({
  workspace,
  page,
  variant = "menu",
}: {
  workspace?: WorkspaceMenuItem;
  page?: PageMenuItem;
  variant?: "menu" | "inline" | "header";
}) {
  const router = useRouter();
  const { confirmAction, showFeedback } = useOperationFeedback();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<"workspace" | "page" | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [localPinned, setLocalPinned] = useState<boolean | null>(null);
  const pinned = localPinned ?? workspace?.pinned ?? false;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.document.addEventListener("pointerdown", onPointerDown);
    window.document.addEventListener("keydown", onKeyDown);
    return () => { window.document.removeEventListener("pointerdown", onPointerDown); window.document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  function beginEdit(target: "workspace" | "page") {
    const item = target === "workspace" ? workspace : page;
    if (!item) return;
    setDraft(item.title);
    setEditTarget(target);
    setOpen(false);
  }

  async function saveTitle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.trim();
    if (!title || pending) return;
    setPending(true);
    try {
      if (editTarget === "workspace" && workspace) {
        const result = await renameWorkspaceAction({ workspaceId: workspace.id, name: title });
        if (!result.ok) throw new Error(result.error);
      } else if (editTarget === "page" && page) {
        const response = await fetch(`/api/notes/documents/${page.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "The page title could not be changed.");
      }
      setEditTarget(null);
      showFeedback({ kind: "success", title: "Title updated", description: `Changed to “${title}”.` });
      router.refresh();
    } catch (error) {
      showFeedback({ kind: "failure", title: "Could not update title", description: error instanceof Error ? error.message : "Please try again." });
    } finally { setPending(false); }
  }

  async function togglePin() {
    if (!workspace || pending) return;
    setPending(true);
    try {
      const response = await fetch(`/api/notes/${workspace.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: !pinned }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update the pinned workspace.");
      setLocalPinned(!pinned);
      setOpen(false);
      showFeedback({ kind: "success", title: pinned ? "Workspace unpinned" : "Workspace pinned", description: pinned ? "It will return to its usual place in the list." : "It will stay at the top of your workspaces." });
      router.refresh();
    } catch (error) {
      showFeedback({ kind: "failure", title: "Could not update workspace", description: error instanceof Error ? error.message : "Please try again." });
    } finally { setPending(false); }
  }

  async function deleteItem(target: "workspace" | "page") {
    const item = target === "workspace" ? workspace : page;
    if (!item) return;
    const label = target === "workspace" ? "workspace" : "page";
    const confirmed = await confirmAction({ title: `Delete ${label}?`, description: `“${item.title}” will be permanently deleted. This cannot be undone.`, confirmLabel: `Delete ${label}` });
    if (!confirmed) return;
    setPending(true);
    try {
      const response = await fetch(target === "workspace" ? `/api/notes/${item.id}` : `/api/notes/documents/${item.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not delete ${label}.`);
      showFeedback({ kind: "success", title: `${label[0].toUpperCase()}${label.slice(1)} deleted`, description: `“${item.title}” was deleted.` });
      setOpen(false);
      if (target === "workspace") router.push("/trader-notes");
      else router.push(`/trader-notes/workspace/${page?.workspaceId}`);
      router.refresh();
    } catch (error) {
      showFeedback({ kind: "failure", title: `Could not delete ${label}`, description: error instanceof Error ? error.message : "Please try again." });
    } finally { setPending(false); }
  }

  return <>
    <div ref={rootRef} className={`tn-item-menu ${variant === "inline" ? "tn-item-menu-inline" : ""}`}>
      {variant === "inline" ? <div className="tn-inline-item-actions">
        {page && <button type="button" aria-label={`Edit ${page.title}`} title="Edit title" className="tn-inline-action" onClick={() => beginEdit("page")}><Pencil size={13}/></button>}
        <button type="button" aria-label={`Delete ${page?.title ?? workspace?.title ?? "item"}`} title="Delete" className="tn-inline-action tn-inline-action-danger" onClick={() => void deleteItem(page ? "page" : "workspace")}><Trash2 size={13}/></button>
      </div> : <>
        <button type="button" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-expanded={open} disabled={pending} className={`tn-icon-btn tn-item-menu-trigger ${variant === "header" ? "tn-header-item-trigger" : ""}`} onClick={() => setOpen((value) => !value)}>{pending ? <Loader2 size={17} className="animate-spin"/> : <MoreHorizontal size={18}/>}</button>
        {open && <div role="menu" className="tn-item-menu-popover">
          {workspace && <>
            <button type="button" role="menuitem" onClick={() => beginEdit("workspace")}><Pencil size={14}/>Edit workspace</button>
            <button type="button" role="menuitem" onClick={() => void togglePin()}>{pinned ? <PinOff size={14} /> : <Pin size={14} />}{pinned ? "Unpin workspace" : "Pin workspace"}</button>
            {page && <div className="tn-menu-divider"/>}
            <button type="button" role="menuitem" className="tn-menu-danger" onClick={() => void deleteItem("workspace")}><Trash2 size={14}/>Delete workspace</button>
          </>}
          {page && <>
            {workspace && <div className="tn-menu-divider"/>}
            <button type="button" role="menuitem" onClick={() => beginEdit("page")}><Pencil size={14}/>Edit page title</button>
            <button type="button" role="menuitem" className="tn-menu-danger" onClick={() => void deleteItem("page")}><Trash2 size={14}/>Delete page</button>
          </>}
        </div>}
      </>}
    </div>
    <Dialog open={Boolean(editTarget)} onOpenChange={(nextOpen) => { if (!nextOpen && !pending) setEditTarget(null); }}>
      <DialogContent className="tn-scope tn-dialog tn-title-dialog max-w-[440px]">
        <div className="tn-title-dialog-heading"><span className="tn-title-dialog-icon"><Pencil size={17}/></span><div><DialogTitle className="text-lg font-semibold tracking-[-0.015em] text-[var(--tn-text)]">Edit {editTarget === "workspace" ? "workspace" : "page"} title</DialogTitle><DialogDescription className="mt-1 text-[13px] leading-5 text-[var(--tn-text-secondary)]">Change the name shown in your workspace list.</DialogDescription></div></div>
        <form onSubmit={saveTitle} className="mt-5">
          <label htmlFor="trader-notes-item-title" className="tn-label">Title</label>
          <input id="trader-notes-item-title" autoFocus maxLength={editTarget === "workspace" ? 80 : 200} value={draft} onChange={(event) => setDraft(event.target.value)} className="tn-input tn-title-editable" />
          <div className="mt-5 flex justify-end gap-2"><button type="button" className="tn-btn-secondary" onClick={() => setEditTarget(null)} disabled={pending}>Cancel</button><button type="submit" className="tn-btn-primary" disabled={pending || !draft.trim()}>{pending ? <Loader2 size={14} className="animate-spin"/> : null}Save title</button></div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
