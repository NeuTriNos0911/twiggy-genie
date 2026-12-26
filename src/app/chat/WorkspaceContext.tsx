"use client";

import { createContext, useContext } from "react";

export const WorkspaceRefreshContext = createContext<(() => Promise<void>) | null>(null);

export function useWorkspaceRefresh() {
  const refresh = useContext(WorkspaceRefreshContext);
  if (!refresh) throw new Error("Workspace refresh requires the shared workspace layout.");
  return refresh;
}
