"use client";

import { useState } from "react";
import Image from "next/image";
import { Loader2, X } from "lucide-react";
import { createWorkspaceAction } from "@/app/(dashboard)/trader-notes/actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import {
  DEFAULT_WORKSPACE_COVER,
  DEFAULT_WORKSPACE_ICON,
  WORKSPACE_COVERS,
  WORKSPACE_ICONS,
  type WorkspaceCover,
} from "@/components/trader-notes/workspace-options";

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (workspaceId: string) => void;
}) {
  const { showFeedback } = useOperationFeedback();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState(DEFAULT_WORKSPACE_ICON);
  const [coverImageUrl, setCoverImageUrl] = useState<WorkspaceCover>(DEFAULT_WORKSPACE_COVER);
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState<"name" | "description" | undefined>();
  const [pending, setPending] = useState(false);

  const resetForm = () => {
    setName("");
    setDescription("");
    setEmoji(DEFAULT_WORKSPACE_ICON);
    setCoverImageUrl(DEFAULT_WORKSPACE_COVER);
    setError("");
    setErrorField(undefined);
    setPending(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorField("name");
      setError("Enter a workspace name.");
      return;
    }

    setPending(true);
    setError("");
    setErrorField(undefined);

    try {
      const result = await createWorkspaceAction({
        name: trimmedName,
        description: description.trim() || undefined,
        emoji,
        coverImageUrl,
      });

      if (!result.ok) {
        setError(result.error);
        setErrorField(result.field);
        return;
      }

      showFeedback({
        kind: "success",
        title: "Workspace created",
        description: `“${result.workspace.title}” is ready for your notes.`,
      });
      handleOpenChange(false);
      onCreated(result.workspace.id);
    } catch {
      setError("The workspace could not be created. Please try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="tn-scope tn-dialog max-h-[calc(100dvh-32px)] max-w-[520px] overflow-y-auto p-0">
        <div className="relative h-32 overflow-hidden bg-[var(--tn-canvas-soft)] sm:h-40">
          <Image
            src={coverImageUrl}
            alt=""
            fill
            sizes="(max-width: 520px) 100vw, 520px"
            className="object-cover"
            priority
          />
          <span
            aria-hidden="true"
            className="absolute bottom-3 left-5 flex size-12 items-center justify-center rounded-xl border border-[var(--tn-border)] bg-[var(--tn-surface)] text-[23px] shadow-sm"
          >
            {emoji}
          </span>
          <button
            type="button"
            onClick={() => handleOpenChange(false)}
            aria-label="Close dialog"
            className="tn-icon-btn tn-cover-close absolute right-3 top-3"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 pb-1 pt-5 sm:px-6">
          <DialogTitle className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--tn-text)]">
            Create a workspace
          </DialogTitle>
          <DialogDescription className="mt-1 text-[13px] leading-5 text-[var(--tn-text-secondary)]">
            A space for your trading plans, reviews and notes.
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} noValidate className="px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
          <fieldset className="mb-5">
            <legend className="tn-label mb-2">Workspace icon</legend>
            <div className="tn-icon-library grid grid-cols-7 gap-2" aria-label="Choose a workspace icon">
              {WORKSPACE_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  aria-label={`Use ${icon} as the workspace icon`}
                  aria-pressed={emoji === icon}
                  onClick={() => setEmoji(icon)}
                  className="tn-icon-choice"
                  data-selected={emoji === icon}
                >
                  {icon}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="mb-5">
            <legend className="tn-label mb-2">Workspace cover</legend>
            <div className="grid grid-cols-4 gap-2">
              {WORKSPACE_COVERS.map((cover) => (
                <button key={cover} type="button" onClick={() => setCoverImageUrl(cover)} aria-label="Choose workspace cover" aria-pressed={coverImageUrl === cover} className="tn-cover-choice" data-selected={coverImageUrl === cover}>
                  <Image src={cover} alt="" fill sizes="110px" className="object-cover" />
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="tn-label" htmlFor="workspace-name">
              Workspace name
            </label>
            <input
              id="workspace-name"
              name="name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorField === "name") {
                  setError("");
                  setErrorField(undefined);
                }
              }}
              placeholder="e.g. London Session Playbook"
              maxLength={80}
              autoFocus
              autoComplete="off"
              aria-invalid={errorField === "name" || undefined}
              aria-describedby={errorField === "name" ? "workspace-name-error" : undefined}
              className="tn-input"
            />
            {errorField === "name" && error && (
              <p id="workspace-name-error" role="alert" className="mt-1.5 text-[12px] text-[var(--tn-danger)]">
                {error}
              </p>
            )}
          </div>

          <div className="mt-4">
            <label className="tn-label" htmlFor="workspace-description">
              Description <span className="font-normal text-[var(--tn-text-tertiary)]">(optional)</span>
            </label>
            <textarea
              id="workspace-description"
              name="description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What will you use this workspace for?"
              rows={3}
              maxLength={280}
              className="tn-textarea"
            />
          </div>

          {error && errorField !== "name" && (
            <p role="alert" className="tn-danger-surface mt-3 rounded-lg px-3 py-2 text-[12px] text-[var(--tn-danger)]">
              {error}
            </p>
          )}

          <div className="mt-6 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => handleOpenChange(false)}
              className="tn-btn-secondary"
              disabled={pending}
            >
              Cancel
            </button>
            <button type="submit" className="tn-btn-primary" disabled={pending || !name.trim()}>
              {pending ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                  Creating…
                </>
              ) : (
                "Create workspace"
              )}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
