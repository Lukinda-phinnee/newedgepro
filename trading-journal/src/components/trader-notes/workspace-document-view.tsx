"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Pencil } from "lucide-react";
import { DEFAULT_WORKSPACE_COVER, WORKSPACE_COVERS, WORKSPACE_ICONS } from "@/components/trader-notes/workspace-options";
import { LoopRichTextEditor } from "@/components/trader-notes/loop-rich-text-editor";

export type WorkspaceDocument = { id: string; workspaceId: string; title: string; emoji: string | null; coverImageUrl: string | null; content: string };

export function WorkspaceDocumentView({ document, pages = [] }: { document: WorkspaceDocument; pages?: Array<{ id: string; title: string }> }) {
  const documentId = document.id;
  const [title, setTitle] = useState(document.title);
  const [content, setContent] = useState(document.content || "");
  const [emoji, setEmoji] = useState(document.emoji || "📝");
  const [cover, setCover] = useState(document.coverImageUrl || DEFAULT_WORKSPACE_COVER);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(true);
  const [picker, setPicker] = useState<"icon" | "cover" | null>(null);
  const [coverUrl, setCoverUrl] = useState("");
  const [coverError, setCoverError] = useState("");
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!picker) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target instanceof Element && target.closest(".tn-icon-trigger, .tn-cover-trigger")) return;
      if (!pickerRef.current?.contains(target)) setPicker(null);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setPicker(null); };
    window.document.addEventListener("pointerdown", onPointerDown);
    window.document.addEventListener("keydown", onKeyDown);
    return () => { window.document.removeEventListener("pointerdown", onPointerDown); window.document.removeEventListener("keydown", onKeyDown); };
  }, [picker]);

  function applyCoverUrl() {
    setCoverError("");
    let parsed: URL;
    try { parsed = new URL(coverUrl.trim()); } catch { setCoverError("Enter a valid image link."); return; }
    if (parsed.protocol !== "https:") { setCoverError("Use a secure HTTPS image link."); return; }
    const image = new window.Image();
    image.onload = () => { setCover(parsed.href); setCoverUrl(""); setSaved(false); setPicker(null); };
    image.onerror = () => setCoverError("That link did not load an image. Paste a direct image address.");
    image.src = parsed.href;
  }

  async function uploadCover(file: File) {
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) { setCoverError("Choose an image up to 8 MB."); return; }
    setCoverError("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(`/api/notes/documents/${documentId}/uploads`, { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok || typeof result.url !== "string") throw new Error(result.error || "Could not upload cover.");
      setCover(result.url); setSaved(false); setPicker(null);
    } catch (error) { setCoverError(error instanceof Error ? error.message : "Could not upload cover."); }
  }

  async function uploadEditorImage(file: File): Promise<string> {
    const form = new FormData(); form.set("file", file);
    const response = await fetch(`/api/notes/documents/${documentId}/uploads`, { method: "POST", body: form });
    const result = await response.json();
    if (!response.ok || typeof result.url !== "string") throw new Error(result.error || "Could not upload image.");
    return result.url;
  }

  useEffect(() => {
    if (saved) return;
    const timer = window.setTimeout(async () => {
      setSaving(true);
      try {
        const response = await fetch(`/api/notes/documents/${documentId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim() || "Untitled", content, emoji, coverImageUrl: cover }) });
        setSaved(response.ok);
      } finally { setSaving(false); }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [title, content, emoji, cover, documentId, saved]);

  return <div className="tn-scope flex min-h-full flex-col pb-8">
    <div className="tn-cover-hero tn-page-cover group"><Image src={cover} alt="" fill unoptimized priority sizes="100vw" className="object-cover" />
      <button type="button" title="Change page icon" className="tn-workspace-hero-icon tn-page-hero-icon tn-icon-trigger" aria-label="Change page icon" aria-expanded={picker === "icon"} onClick={() => setPicker(picker === "icon" ? null : "icon")}><span>{emoji}</span><span aria-hidden="true" className="tn-icon-edit-hint"><Pencil size={13}/></span></button>
      <button type="button" className="tn-btn-secondary tn-cover-hero-action tn-cover-trigger" onClick={() => setPicker(picker === "cover" ? null : "cover")}>Update cover</button>
      {picker === "icon" && <div ref={pickerRef} className="tn-media-picker tn-icon-picker" style={{ left: 24, top: "calc(100% + 48px)" }}><p className="tn-label">Choose an icon</p><div className="grid grid-cols-7 gap-2">{WORKSPACE_ICONS.map((value) => <button key={value} className="tn-icon-choice" type="button" aria-label={`Use ${value}`} aria-pressed={emoji === value} onClick={() => { setEmoji(value); setSaved(false); setPicker(null); }}>{value}</button>)}</div></div>}
      {picker === "cover" && <div ref={pickerRef} className="tn-media-picker tn-cover-picker" style={{ right: 16, bottom: 62 }}><p className="tn-label">Choose a cover</p><div className="tn-cover-library grid grid-cols-2 gap-2">{WORKSPACE_COVERS.map((value) => <button key={value} className="tn-cover-choice" type="button" onClick={() => { setCover(value); setSaved(false); setPicker(null); }}><Image src={value} alt="" fill unoptimized sizes="140px" className="object-cover" /></button>)}</div><form className="mt-3" onSubmit={(event) => { event.preventDefault(); applyCoverUrl(); }}><label className="tn-label" htmlFor="page-cover-link">Image link</label><div className="flex gap-2"><input id="page-cover-link" type="url" value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="https://…" className="tn-input min-w-0"/><button type="submit" className="tn-btn-primary">Use</button></div>{coverError && <p role="alert" className="mt-1 text-xs text-[var(--tn-danger)]">{coverError}</p>}</form><label className="tn-cover-upload tn-btn-secondary mt-3 w-full cursor-pointer">Upload image<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadCover(file); event.currentTarget.value = ""; }}/></label><div className="mt-3 flex flex-wrap gap-x-3 text-xs text-[var(--tn-text-secondary)]"><a href="https://unsplash.com/wallpapers" target="_blank" rel="noreferrer">Unsplash</a><a href="https://www.pexels.com/search/wallpaper/" target="_blank" rel="noreferrer">Pexels</a><a href="https://pixabay.com/images/search/wallpaper/" target="_blank" rel="noreferrer">Pixabay</a></div><p className="mt-1 text-[11px] text-[var(--tn-text-tertiary)]">Paste a direct image address from a wallpaper site.</p></div>}
    </div>
    <div className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col px-5 pt-14 sm:px-8">
      <div className="flex items-center justify-between gap-3"><input aria-label="Page title" value={title} onChange={(event) => { setTitle(event.target.value); setSaved(false); }} placeholder="Untitled" className="tn-title-editable tn-page-title min-w-0 flex-1 border-0 bg-transparent p-0 text-[28px] font-semibold tracking-[-0.025em] text-[var(--tn-text)]"/><span className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--tn-text-tertiary)]">{saving ? <><Loader2 size={13} className="animate-spin"/>Saving</> : saved ? <><Check size={13}/>Saved</> : "Unsaved"}</span></div>
      <LoopRichTextEditor content={content} onChange={(html) => { setContent(html); setSaved(false); }} onImageUpload={uploadEditorImage} pages={pages.filter((page) => page.id !== documentId)} serializeAsHtml className="tn-rich-editor mt-5 flex-1" />
    </div>
  </div>;
}
