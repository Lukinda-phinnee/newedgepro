"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock3, ExternalLink, Grid2X2, Link2, List, Loader2, Pencil, Plus, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { renameWorkspaceAction } from "@/app/(dashboard)/trader-notes/actions";
import type { TraderWorkspacePage, TraderWorkspaceSummary } from "@/components/trader-notes/types";
import { DEFAULT_WORKSPACE_COVER, WORKSPACE_COVERS, WORKSPACE_ICONS } from "@/components/trader-notes/workspace-options";
import { WorkspaceItemMenu } from "@/components/trader-notes/workspace-item-menu";

export function WorkspaceView({ workspace, pages }: { workspace: TraderWorkspaceSummary; pages: TraderWorkspacePage[] }) {
  const router = useRouter();
  const iconPickerRef = useRef<HTMLDivElement>(null);
  const coverPickerRef = useRef<HTMLDivElement>(null);
  const [icon, setIcon] = useState(workspace.emoji || "📁");
  const [cover, setCover] = useState(workspace.coverImageUrl || DEFAULT_WORKSPACE_COVER);
  const [iconPicker, setIconPicker] = useState(false);
  const [coverPicker, setCoverPicker] = useState(false);
  const [coverUrl, setCoverUrl] = useState("");
  const [coverError, setCoverError] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [busy, setBusy] = useState(false);
  const [creatingPage, setCreatingPage] = useState(false);
  const [title, setTitle] = useState(workspace.title);

  useEffect(() => {
    if (!iconPicker && !coverPicker) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target instanceof Element && target.closest(".tn-icon-trigger, .tn-cover-trigger")) return;
      if (!iconPickerRef.current?.contains(target) && !coverPickerRef.current?.contains(target)) {
        setIconPicker(false);
        setCoverPicker(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setIconPicker(false); setCoverPicker(false); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [iconPicker, coverPicker]);

  async function saveMedia(data: { emoji?: string; coverImageUrl?: string }) {
    setBusy(true);
    try {
      const response = await fetch(`/api/notes/${workspace.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (!response.ok) throw new Error("Could not save workspace appearance.");
      if (data.emoji) setIcon(data.emoji);
      if (data.coverImageUrl) setCover(data.coverImageUrl);
      router.refresh();
    } catch (error) { window.alert(error instanceof Error ? error.message : "Could not save workspace appearance."); }
    finally { setBusy(false); }
  }

  async function applyCoverUrl() {
    setCoverError("");
    let parsed: URL;
    try { parsed = new URL(coverUrl.trim()); } catch { setCoverError("Enter a valid image link."); return; }
    if (parsed.protocol !== "https:") { setCoverError("Use a secure HTTPS image link."); return; }
    const image = new window.Image();
    image.onload = async () => { setCoverPicker(false); setCoverUrl(""); await saveMedia({ coverImageUrl: parsed.href }); };
    image.onerror = () => setCoverError("That link did not load an image. Paste a direct image address.");
    image.src = parsed.href;
  }

  async function uploadCover(file: File) {
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) { setCoverError("Choose an image up to 8 MB."); return; }
    setCoverError(""); setBusy(true);
    try {
      const body = new FormData(); body.set("file", file);
      const response = await fetch(`/api/notes/${workspace.id}/cover-upload`, { method: "POST", body });
      const result = await response.json();
      if (!response.ok || typeof result.url !== "string") throw new Error(result.error || "Could not upload cover.");
      await saveMedia({ coverImageUrl: result.url }); setCoverPicker(false);
    } catch (error) { setCoverError(error instanceof Error ? error.message : "Could not upload cover."); }
    finally { setBusy(false); }
  }

  async function createPage() {
    if (creatingPage) return;
    setCreatingPage(true);
    try {
      const response = await fetch(`/api/notes/${workspace.id}/documents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Untitled", emoji: "📝", coverImageUrl: DEFAULT_WORKSPACE_COVER }) });
      const result = await response.json();
      if (!response.ok || !result.document?.id) throw new Error(result.error || "Could not create page.");
      router.push(`/trader-notes/workspace/${workspace.id}/${result.document.id}`);
      router.refresh();
    } catch (error) { window.alert(error instanceof Error ? error.message : "Could not create page."); }
    finally { setCreatingPage(false); }
  }

  return <div className="tn-scope min-h-full w-full pb-16">
    <div className="tn-cover-hero group">
      <Image src={cover} alt="" fill unoptimized priority sizes="100vw" className="object-cover" />
      <button type="button" title="Change workspace icon" className="tn-workspace-hero-icon tn-icon-trigger" aria-label="Change workspace icon" aria-expanded={iconPicker} onClick={() => { setIconPicker(!iconPicker); setCoverPicker(false); }}><span>{icon}</span><span aria-hidden="true" className="tn-icon-edit-hint"><Pencil size={13}/></span></button>
      <button type="button" onClick={() => { setCoverPicker(!coverPicker); setIconPicker(false); }} className="tn-btn-secondary tn-cover-hero-action tn-cover-trigger"><Pencil size={14} />Update cover</button>
      {iconPicker && <div ref={iconPickerRef} className="tn-media-picker tn-icon-picker" style={{ left: 24, top: "calc(100% + 48px)" }}><p className="tn-label mb-2">Choose an icon</p><div className="grid grid-cols-7 gap-2">{WORKSPACE_ICONS.map((choice) => <button key={choice} type="button" className="tn-icon-choice" aria-label={`Use ${choice}`} aria-pressed={icon === choice} onClick={() => { setIconPicker(false); void saveMedia({ emoji: choice }); }}>{choice}</button>)}</div></div>}
      {coverPicker && <div ref={coverPickerRef} className="tn-media-picker tn-cover-picker" style={{ right: 16, bottom: 62 }}><p className="tn-label mb-2">Update cover</p><div className="tn-cover-library grid grid-cols-2 gap-2">{WORKSPACE_COVERS.map((choice) => <button key={choice} type="button" className="tn-cover-choice h-14" onClick={() => { setCoverPicker(false); void saveMedia({ coverImageUrl: choice }); }} aria-label="Use this cover"><Image src={choice} alt="" fill unoptimized sizes="140px" className="object-cover" /></button>)}</div><form className="mt-3" onSubmit={(event) => { event.preventDefault(); void applyCoverUrl(); }}><label className="tn-label" htmlFor="workspace-cover-link">Image link</label><div className="flex gap-2"><input id="workspace-cover-link" type="url" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="https://…" className="tn-input min-w-0"/><button className="tn-btn-primary" type="submit"><Link2 size={14}/>Use</button></div>{coverError && <p role="alert" className="mt-1 text-xs text-[var(--tn-danger)]">{coverError}</p>}</form><label className="tn-cover-upload tn-btn-secondary mt-3 w-full cursor-pointer"><Upload size={14}/>Upload image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadCover(file); event.currentTarget.value = ""; }}/></label><div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--tn-text-secondary)]"><a href="https://unsplash.com/wallpapers" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[var(--tn-accent)]">Unsplash <ExternalLink size={11}/></a><a href="https://www.pexels.com/search/wallpaper/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[var(--tn-accent)]">Pexels <ExternalLink size={11}/></a><a href="https://pixabay.com/images/search/wallpaper/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[var(--tn-accent)]">Pixabay <ExternalLink size={11}/></a></div><p className="mt-1 text-[11px] text-[var(--tn-text-tertiary)]">Copy a direct image address from a wallpaper site and paste it above.</p></div>}
    </div>
    <div className="mx-auto w-full max-w-[1184px] px-5 pt-14 sm:px-8 lg:px-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><div className="flex items-center gap-2"><input aria-label="Workspace title" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} onBlur={async () => { const nextTitle = title.trim(); if (nextTitle && nextTitle !== workspace.title) { const result = await renameWorkspaceAction({ workspaceId: workspace.id, name: nextTitle }); if (!result.ok) { setTitle(workspace.title); window.alert(result.error); } else { setTitle(result.workspace.title); router.refresh(); } } else if (!nextTitle) setTitle(workspace.title); }} className="tn-title-editable tn-workspace-title w-full max-w-2xl border-0 bg-transparent p-0 text-[26px] font-semibold tracking-[-0.025em] text-[var(--tn-text)] sm:text-[30px]"/><span className="text-xs text-[var(--tn-text-tertiary)]">{busy ? "Saving…" : ""}</span></div>
          {workspace.description && <p className="mt-1.5 text-[13.5px] leading-6 text-[var(--tn-text-secondary)]">{workspace.description}</p>}
        </div>
        <button type="button" onClick={() => void createPage()} disabled={creatingPage} className="tn-btn-primary">{creatingPage ? <><Loader2 size={14} className="animate-spin"/>Opening page…</> : <><Plus size={15} />New page</>}</button>
      </div>
      <section aria-labelledby="workspace-pages-heading" className="mt-5">
        <div className="mb-3 flex items-center justify-between gap-3"><div className="flex items-center gap-2"><h2 id="workspace-pages-heading" className="tn-section-heading text-[15px] font-semibold text-[var(--tn-text)]">Pages</h2><span className="tn-workspace-count" aria-label={`${pages.length} pages`}>{pages.length}</span></div><div className="flex rounded-lg border border-[var(--tn-border)] bg-[var(--tn-surface)] p-0.5"><button type="button" aria-label="Show pages as cards" aria-pressed={view === "grid"} onClick={() => setView("grid")} className={`tn-icon-btn size-8 ${view === "grid" ? "bg-[var(--tn-accent-soft)] text-[var(--tn-accent)]" : ""}`}><Grid2X2 size={15}/></button><button type="button" aria-label="Show pages as a list" aria-pressed={view === "list"} onClick={() => setView("list")} className={`tn-icon-btn size-8 ${view === "list" ? "bg-[var(--tn-accent-soft)] text-[var(--tn-accent)]" : ""}`}><List size={15}/></button></div></div>
        {pages.length === 0 ? <div className="tn-empty-surface flex flex-col items-center px-6 py-12 text-center"><span className="text-3xl">📝</span><h3 className="tn-empty-heading mt-3 text-[15px] font-semibold text-[var(--tn-text)]">No pages yet</h3><p className="mt-1 text-[13px] text-[var(--tn-text-secondary)]">Create a page to start organizing this workspace.</p><button type="button" onClick={() => void createPage()} disabled={creatingPage} className="tn-btn-secondary mt-4">{creatingPage ? <><Loader2 size={14} className="animate-spin"/>Opening page…</> : <><Plus size={14}/>New page</>}</button></div> : view === "grid" ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{pages.map((page) => <PageCard key={page.id} page={page} workspaceId={workspace.id}/>)}</div> : <div className="overflow-hidden rounded-xl border border-[var(--tn-border)] bg-[var(--tn-surface)]">{pages.map((page) => <div key={page.id} className="tn-page-list-item group"><Link href={`/trader-notes/workspace/${workspace.id}/${page.id}`} className="tn-page-list-link"><span className="text-xl">{page.emoji || "📝"}</span><span className="min-w-0 flex-1 truncate text-sm text-[var(--tn-text)]">{page.title}</span><span className="flex items-center gap-1 text-xs text-[var(--tn-text-tertiary)]"><Clock3 size={12}/>Opened {page.lastOpenedLabel}</span></Link><WorkspaceItemMenu variant="inline" page={{ id: page.id, workspaceId: workspace.id, title: page.title }}/></div>)}</div>}
      </section>
    </div>
  </div>;
}

function PageCard({ page, workspaceId }: { page: TraderWorkspacePage; workspaceId: string }) {
  return <article className="tn-card tn-workspace-cover-card tn-page-card-wrap group">
    <Link href={`/trader-notes/workspace/${workspaceId}/${page.id}`} className="tn-workspace-card-link">
      <div className="tn-workspace-card-cover"><Image src={page.coverImageUrl || DEFAULT_WORKSPACE_COVER} alt="" fill unoptimized sizes="(max-width: 640px) 100vw, 360px" className="object-cover"/></div>
      <div className="tn-workspace-card-details"><span className="tn-workspace-card-icon">{page.emoji || "📝"}</span><div className="min-w-0 flex-1"><h3 className="truncate font-semibold text-[var(--tn-text)]">{page.title}</h3><p className="mt-1 flex items-center gap-1 text-xs text-[var(--tn-text-tertiary)]"><Clock3 size={11}/>Opened {page.lastOpenedLabel}</p></div></div>
    </Link>
    <WorkspaceItemMenu page={{ id: page.id, workspaceId, title: page.title }}/>
  </article>;
}
