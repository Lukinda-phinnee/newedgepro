"use client";

import { createContext, useContext } from "react";

export type TraderNotesUiContextValue = {
  openCreateWorkspace: () => void;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
};

export const TraderNotesUiContext = createContext<TraderNotesUiContextValue | null>(null);

export function useTraderNotesUi(): TraderNotesUiContextValue {
  const value = useContext(TraderNotesUiContext);
  if (!value) {
    throw new Error("useTraderNotesUi must be used inside TraderNotesShell");
  }
  return value;
}
