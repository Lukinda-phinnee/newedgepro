"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import {
  DEFAULT_WORKSPACE_COVER,
  DEFAULT_WORKSPACE_ICON,
  WORKSPACE_COVERS,
  WORKSPACE_ICONS,
  type WorkspaceCover,
  type WorkspaceIcon,
} from "@/components/trader-notes/workspace-options";
import {
  createTraderWorkspace,
  findTraderWorkspaceByTitle,
  renameTraderWorkspace,
} from "@/lib/db/notes";

const workspaceNameSchema = z
  .string({ error: "Enter a workspace name." })
  .trim()
  .min(1, "Enter a workspace name.")
  .max(80, "Workspace names can be up to 80 characters.");

const workspaceDescriptionSchema = z
  .string()
  .trim()
  .max(280, "Keep the description under 280 characters.");

const workspaceIconSchema = z.enum(WORKSPACE_ICONS);
const workspaceCoverSchema = z.enum(WORKSPACE_COVERS);

const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  description: workspaceDescriptionSchema.optional(),
  emoji: workspaceIconSchema.default(DEFAULT_WORKSPACE_ICON),
  coverImageUrl: workspaceCoverSchema.default(DEFAULT_WORKSPACE_COVER),
});

const renameWorkspaceSchema = z.object({
  workspaceId: z.string().uuid("That workspace link is no longer valid."),
  name: workspaceNameSchema,
});

export type WorkspaceActionResult =
  | {
      ok: true;
      workspace: {
        id: string;
        title: string;
        description: string | null;
        emoji: string | null;
        coverImageUrl: string | null;
      };
    }
  | { ok: false; error: string; field?: "name" | "description" };

function fieldForPath(path: PropertyKey[] | undefined): "name" | "description" | undefined {
  const key = path?.[0];
  return key === "name" || key === "description" ? key : undefined;
}

function duplicateNameError(name: string): WorkspaceActionResult {
  return {
    ok: false,
    field: "name",
    error: `You already have a workspace named “${name}”. Choose a different name.`,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export async function createWorkspaceAction(input: {
  name: string;
  description?: string;
  emoji?: WorkspaceIcon;
  coverImageUrl?: WorkspaceCover;
}): Promise<WorkspaceActionResult> {
  const parsed = createWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: fieldForPath(issue?.path),
      error: issue?.message ?? "Check the workspace details and try again.",
    };
  }

  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return { ok: false, error: "Your session has expired. Sign in again to create a workspace." };
  }

  const name = parsed.data.name;
  const description = parsed.data.description ? parsed.data.description : null;

  try {
    if (await findTraderWorkspaceByTitle(session.user.id, name)) {
      return duplicateNameError(name);
    }

    const workspace = await createTraderWorkspace(
      session.user.id,
      name,
      description,
      parsed.data.emoji,
      parsed.data.coverImageUrl,
    );
    if (!workspace) {
      return { ok: false, error: "The workspace could not be created. Please try again." };
    }

    revalidatePath("/trader-notes", "layout");
    return {
      ok: true,
      workspace: {
        id: workspace.id,
        title: workspace.title,
        description: workspace.description,
        emoji: workspace.emoji,
        coverImageUrl: workspace.coverImageUrl,
      },
    };
  } catch (error) {
    if (isUniqueViolation(error)) return duplicateNameError(name);
    console.error("createWorkspaceAction failed", error);
    return { ok: false, error: "The workspace could not be created. Please try again." };
  }
}

export async function renameWorkspaceAction(input: {
  workspaceId: string;
  name: string;
}): Promise<WorkspaceActionResult> {
  const parsed = renameWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: fieldForPath(issue?.path),
      error: issue?.message ?? "Check the workspace name and try again.",
    };
  }

  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return { ok: false, error: "Your session has expired. Sign in again to rename this workspace." };
  }

  const { workspaceId, name } = parsed.data;

  try {
    if (await findTraderWorkspaceByTitle(session.user.id, name, workspaceId)) {
      return duplicateNameError(name);
    }

    const workspace = await renameTraderWorkspace(session.user.id, workspaceId, name);
    if (!workspace) {
      return { ok: false, error: "That workspace no longer exists." };
    }

    revalidatePath("/trader-notes", "layout");
    return {
      ok: true,
      workspace: {
        id: workspace.id,
        title: workspace.title,
        description: workspace.description,
        emoji: workspace.emoji,
        coverImageUrl: workspace.coverImageUrl,
      },
    };
  } catch (error) {
    if (isUniqueViolation(error)) return duplicateNameError(name);
    console.error("renameWorkspaceAction failed", error);
    return { ok: false, error: "The workspace could not be renamed. Please try again." };
  }
}
