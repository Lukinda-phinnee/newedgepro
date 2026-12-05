export type TraderNotesUser = {
  name: string | null;
  email: string;
};

export type TraderWorkspaceSummary = {
  id: string;
  title: string;
  description: string | null;
  emoji: string | null;
  coverImageUrl: string | null;
  /** ISO timestamp — used for keys/tooltips only. */
  updatedAt: string;
  /** Human label formatted on the server to keep SSR and CSR identical. */
  updatedLabel: string;
  lastOpenedLabel: string;
  pinned: boolean;
  pageCount: number;
  sidebarPages: Array<{ id: string; title: string; emoji: string | null }>;
};

export type TraderWorkspacePage = {
  id: string;
  title: string;
  emoji: string | null;
  coverImageUrl: string | null;
  lastOpenedLabel: string;
};
