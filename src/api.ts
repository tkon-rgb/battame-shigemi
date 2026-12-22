// Save API for the static build.
//
// In the Muse Space version these were typed server actions; here
// the same calls run against localStorage (see save.ts) and resolve
// immediately. App.tsx only ever sees this interface, so the game
// code is identical in both builds.

import { browserStorage, createSaveStore, type SaveStore } from "./save";

const store: SaveStore = createSaveStore(browserStorage());

export const api = {
  recordCapture: async (
    args: Parameters<SaveStore["recordCapture"]>[0],
  ) => store.recordCapture(args),
  listCaptures: async (args: Parameters<SaveStore["listCaptures"]>[0]) =>
    store.listCaptures(args),
  getWallet: async (_args: Record<string, never>) => store.getWallet(),
  buyTool: async (args: Parameters<SaveStore["buyTool"]>[0]) =>
    store.buyTool(args),
  equipTool: async (args: Parameters<SaveStore["equipTool"]>[0]) =>
    store.equipTool(args),
  getProgress: async (_args: Record<string, never>) => store.getProgress(),
  setProgress: async (args: Parameters<SaveStore["setProgress"]>[0]) =>
    store.setProgress(args),
  resetSave: async (_args: Record<string, never>) => store.resetSave(),
};
