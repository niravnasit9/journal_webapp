import { create } from "zustand";

export type DisplayUnitMode = "CURRENCY" | "PERCENT" | "R";

interface UiState {
  activeWorkspace: "GLOBAL" | "DOMESTIC";
  setWorkspace: (workspace: "GLOBAL" | "DOMESTIC") => void;
  unitMode: DisplayUnitMode;
  setUnitMode: (mode: DisplayUnitMode) => void;
  privacyHideAmounts: boolean;
  setPrivacyHideAmounts: (hide: boolean) => void;
  selectedAccountFilter: string;
  setSelectedAccountFilter: (accountId: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeWorkspace: "GLOBAL",
  setWorkspace: (workspace) => set({ activeWorkspace: workspace }),
  unitMode: "CURRENCY",
  setUnitMode: (mode) => set({ unitMode: mode }),
  privacyHideAmounts: false,
  setPrivacyHideAmounts: (hide) => set({ privacyHideAmounts: hide }),
  selectedAccountFilter: "ALL",
  setSelectedAccountFilter: (accountId) => set({ selectedAccountFilter: accountId }),
}));
