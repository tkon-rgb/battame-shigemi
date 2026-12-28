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
  getCage: async (_args: Record<string, never>) => store.getCage(),
  addToCage: async (args: Parameters<SaveStore["addToCage"]>[0]) =>
    store.addToCage(args),
  consumeEatenNotices: async (_args: Record<string, never>) =>
    store.consumeEatenNotices(),
  releaseCageItem: async (
    args: Parameters<SaveStore["releaseCageItem"]>[0],
  ) => store.releaseCageItem(args),
  recordCage: async (_args: Record<string, never>) => store.recordCage(),
  tickCagePredation: async (_args: Record<string, never>) =>
    store.tickCagePredation(),
  getWallet: async (_args: Record<string, never>) => store.getWallet(),
  equipTool: async (args: Parameters<SaveStore["equipTool"]>[0]) =>
    store.equipTool(args),
  orderTool: async (args: Parameters<SaveStore["orderTool"]>[0]) =>
    store.orderTool(args),
  orderItem: async (args: Parameters<SaveStore["orderItem"]>[0]) =>
    store.orderItem(args),
  deliverOrders: async (_args: Record<string, never>) =>
    store.deliverOrders(),
  openDelivery: async (_args: Record<string, never>) =>
    store.openDelivery(),
  sleep: async (args: Parameters<SaveStore["sleep"]>[0]) =>
    store.sleep(args),
  endWeekend: async (args: Parameters<SaveStore["endWeekend"]>[0]) =>
    store.endWeekend(args),
  debugSetOwnership: async (
    args: Parameters<SaveStore["debugSetOwnership"]>[0],
  ) => store.debugSetOwnership(args),
  debugAddPoints: async (
    args: Parameters<SaveStore["debugAddPoints"]>[0],
  ) => store.debugAddPoints(args),
  getProgress: async (_args: Record<string, never>) => store.getProgress(),
  setProgress: async (args: Parameters<SaveStore["setProgress"]>[0]) =>
    store.setProgress(args),
  resetSave: async (_args: Record<string, never>) => store.resetSave(),
};
