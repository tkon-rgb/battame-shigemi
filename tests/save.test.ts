import { describe, expect, it } from "vitest";
import { SAVE_KEY, createSaveStore, type SaveStorage } from "../src/save";

function memoryStorage(): SaveStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe("static save store", () => {
  it("starts bare-handed with the default season date", () => {
    const store = createSaveStore(memoryStorage());
    expect(store.getWallet().wallet).toMatchObject({
      points: 0,
      ownedTool: "hand",
      equippedTool: "hand",
      justGranted: false,
    });
    expect(store.getProgress().dayOfYear).toBe(217);
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
  });

  it("records captures with points and keeps them across store instances", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    const first = store.recordCapture({
      speciesId: "suzumushi",
      sizeMm: 18,
      sex: "male",
      morph: "longwing",
      habitat: "茂み",
      gameTime: "20:10",
    });
    // Base 40 + first-record 20 + rare-morph 20.
    expect(first.points).toMatchObject({ base: 40, bonus: 40, total: 80 });
    expect(first.points.affordableTool).toBe("net");

    const again = store.recordCapture({
      speciesId: "suzumushi",
      sizeMm: 17,
      sex: "female",
      morph: "normal",
      habitat: "茂み",
      gameTime: "20:20",
    });
    // Base 40 + first record of this morph 15.
    expect(again.points).toMatchObject({ base: 40, bonus: 15, total: 55 });
    expect(again.capture.id).toBe(first.capture.id + 1);

    // A fresh store over the same storage is a page reload.
    const reloaded = createSaveStore(storage);
    const captures = reloaded.listCaptures({ limit: 500 }).captures;
    expect(captures.map((c) => c.id)).toEqual([
      again.capture.id,
      first.capture.id,
    ]);
    expect(captures[1]?.morph).toBe("longwing");
    expect(reloaded.getWallet().wallet.points).toBe(135);
  });

  it("buys and equips tools with the same rules as the server version", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    expect(() => store.buyTool({ tool: "net" })).toThrow(
      "ポイントが足りません",
    );
    expect(() => store.buyTool({ tool: "longnet" })).toThrow(
      "先に網を買ってください",
    );
    expect(() => store.equipTool({ tool: "net" })).toThrow(
      "網はまだ持っていません",
    );

    store.recordCapture({
      speciesId: "matsumushi",
      sizeMm: 20,
      sex: "male",
      morph: null,
      habitat: "茂み",
      gameTime: "19:40",
    });
    store.recordCapture({
      speciesId: "suzumushi",
      sizeMm: 18,
      sex: "male",
      morph: null,
      habitat: "茂み",
      gameTime: "20:00",
    });
    // (40+20) + (40+20) = 120 points; the net costs 80.
    const bought = store.buyTool({ tool: "net" }).wallet;
    expect(bought).toMatchObject({
      points: 40,
      ownedTool: "net",
      equippedTool: "net",
    });
    expect(store.equipTool({ tool: "hand" }).wallet.equippedTool).toBe(
      "hand",
    );
    expect(createSaveStore(storage).getWallet().wallet).toMatchObject({
      points: 40,
      ownedTool: "net",
      equippedTool: "hand",
    });
  });

  it("grants the net when records exist before any wallet", () => {
    const storage = memoryStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        captures: [
          {
            id: 1,
            speciesId: "emma",
            sizeMm: 25,
            sex: "male",
            morph: null,
            habitat: "草地",
            gameTime: "20:00",
            caughtAt: "2026-08-05T00:00:00.000Z",
          },
        ],
        wallet: null,
        dayOfYear: null,
        nextCaptureId: 2,
      }),
    );
    const wallet = createSaveStore(storage).getWallet().wallet;
    expect(wallet).toMatchObject({
      ownedTool: "net",
      equippedTool: "net",
      justGranted: true,
      grantPoints: 14,
      points: 14,
    });
  });

  it("saves the season date and resets everything", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    store.recordCapture({
      speciesId: "emma",
      sizeMm: 25,
      sex: "male",
      morph: null,
      habitat: "草地",
      gameTime: "20:00",
    });
    store.setProgress({ dayOfYear: 255 });
    expect(createSaveStore(storage).getProgress().dayOfYear).toBe(255);
    expect(() => store.setProgress({ dayOfYear: 100 })).toThrow();

    const reset = store.resetSave();
    expect(reset.dayOfYear).toBe(217);
    expect(reset.wallet).toMatchObject({
      points: 0,
      ownedTool: "hand",
      equippedTool: "hand",
    });
    expect(storage.data.has(SAVE_KEY)).toBe(false);
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getWallet().wallet.ownedTool).toBe("hand");
  });

  it("survives a damaged save entry", () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, "{not json");
    const store = createSaveStore(storage);
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getWallet().wallet.points).toBe(0);
  });
});
