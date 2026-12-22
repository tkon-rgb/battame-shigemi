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

function recordOne(
  store: ReturnType<typeof createSaveStore>,
  speciesId: Parameters<typeof store.recordCapture>[0]["speciesId"],
  sizeMm = 20,
  morph: Parameters<typeof store.recordCapture>[0]["morph"] = null,
) {
  return store.recordCapture({
    speciesId,
    sizeMm,
    sex: "male",
    morph,
    habitat: "茂み",
    gameTime: "20:00",
  });
}

/** Catch and choose カゴに入れる on the card. */
function catchOne(
  store: ReturnType<typeof createSaveStore>,
  speciesId: Parameters<typeof store.recordCapture>[0]["speciesId"],
  sizeMm = 20,
  morph: Parameters<typeof store.recordCapture>[0]["morph"] = null,
) {
  const result = recordOne(store, speciesId, sizeMm, morph);
  const { cage } = store.addToCage({ item: result.cageItem });
  return { ...result, cage };
}

describe("static save store", () => {
  it("starts bare-handed with the default season date and an empty cage", () => {
    const store = createSaveStore(memoryStorage());
    expect(store.getWallet().wallet).toMatchObject({
      points: 0,
      ownedTool: "hand",
      equippedTool: "hand",
      justGranted: false,
    });
    expect(store.getProgress()).toEqual({
      dayOfYear: 201, // Jul 20
      clockMin: 360, // 6:00
      debugMode: false,
    });
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getCage()).toEqual({ cage: [], capacity: 5 });
  });

  it("fixes the sale price at capture and pays only when sold", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    const first = catchOne(store, "suzumushi", 18, "longwing");
    // First record: base 40 x5, even though the morph is rare.
    expect(first.points).toMatchObject({
      sellPoints: 200,
      isNewSpecies: true,
      isRareMorph: true,
    });
    // No points yet: the insect is only in the cage.
    expect(store.getWallet().wallet.points).toBe(0);
    expect(first.cage).toHaveLength(1);

    const again = catchOne(store, "suzumushi", 17, "normal");
    // A bonus carrier of this species is already in the cage, so
    // the second catch is repeat-priced even though its morph is
    // new; the morph bonus stays pending until actually sold.
    expect(again.points).toMatchObject({
      sellPoints: 2,
      isNewSpecies: false,
      isNewMorph: false,
    });

    const repeat = catchOne(store, "suzumushi", 17, "normal");
    // Plain repeat of a high-base species: 2 points.
    expect(repeat.points.sellPoints).toBe(2);

    // Cage and records survive a reload.
    const reloaded = createSaveStore(storage);
    expect(reloaded.getCage().cage).toHaveLength(3);
    expect(
      reloaded.listCaptures({ limit: 500 }).captures.map((c) => c.id),
    ).toEqual([repeat.capture.id, again.capture.id, first.capture.id]);

    const sold = reloaded.sellCage();
    expect(sold.total).toBe(204);
    expect(sold.sold).toEqual([
      { speciesId: "suzumushi", count: 3, points: 204 },
    ]);
    expect(sold.wallet.points).toBe(204);
    expect(reloaded.getCage().cage).toEqual([]);
    // Selling an empty cage pays nothing.
    expect(reloaded.sellCage().total).toBe(0);

    // The normal-morph bonus was never sold (its carrier was
    // repeat-priced), so it pays now: base 40 x3.
    const morphBonus = catchOne(reloaded, "suzumushi", 17, "normal");
    expect(morphBonus.points).toMatchObject({
      sellPoints: 120,
      isNewSpecies: false,
      isNewMorph: true,
    });
    reloaded.sellCage();
    // Once sold, both the morph and the rare morph are repeats.
    expect(recordOne(reloaded, "suzumushi", 17, "normal").points.sellPoints).toBe(2);
    expect(recordOne(reloaded, "suzumushi", 17, "longwing").points.sellPoints).toBe(2);
  });

  it("pays the base points on every tenth capture of a species", () => {
    const store = createSaveStore(memoryStorage());
    let tenthSell = 0;
    for (let i = 1; i <= 10; i++) {
      const result = catchOne(store, "onbu", 25);
      if (i === 1) expect(result.points.sellPoints).toBe(40); // 8 x5
      if (i === 2) expect(result.points.sellPoints).toBe(1); // repeat, low base
      if (i === 10) tenthSell = result.points.sellPoints;
      // Keep the cage from filling up.
      store.sellCage();
    }
    expect(tenthSell).toBe(8);
  });

  it("releasing on the card keeps the record but skips the cage", () => {
    const store = createSaveStore(memoryStorage());
    const released = recordOne(store, "onbu", 25);
    // Not in the cage until カゴに入れる is chosen.
    expect(released.cage).toEqual([]);
    expect(store.getCage().cage).toEqual([]);
    // The zukan record stays, and there is nothing to sell.
    expect(store.listCaptures({ limit: 500 }).captures).toHaveLength(1);
    expect(store.sellCage().total).toBe(0);
    // The bonus is consumed only by selling: released on the
    // card, it carries over to the next onbu at full price.
    const next = recordOne(store, "onbu", 25);
    expect(next.points).toMatchObject({
      sellPoints: 40,
      isNewSpecies: true,
    });
  });

  it("a full cage still records catches and swaps cage-mates", () => {
    const store = createSaveStore(memoryStorage());
    for (const id of ["emma", "kantan", "mitsukado", "kuma", "shoryo"] as const) {
      catchOne(store, id);
    }
    expect(store.getCage().cage).toHaveLength(5);

    // Catching still works when full; the record is kept.
    const extra = recordOne(store, "onbu");
    expect(store.listCaptures({ limit: 500 }).captures).toHaveLength(6);
    expect(extra.cage).toHaveLength(5);

    // Keeping it without a swap choice is refused.
    expect(() => store.addToCage({ item: extra.cageItem })).toThrow(
      "かごがいっぱいです",
    );
    // Swapping releases the chosen cage-mate and keeps the new one.
    const first = store.getCage().cage[0]!;
    const swapped = store.addToCage({
      item: extra.cageItem,
      replaceCaptureId: first.captureId,
    });
    expect(swapped.cage).toHaveLength(5);
    expect(swapped.cage.map((c) => c.speciesId)).toEqual([
      "kantan",
      "mitsukado",
      "kuma",
      "shoryo",
      "onbu",
    ]);
    // Adding the same insect twice does not duplicate it.
    expect(store.addToCage({ item: extra.cageItem }).cage).toHaveLength(5);

    const after = store.releaseCageItem({
      captureId: extra.cageItem.captureId,
    });
    expect(after.cage).toHaveLength(4);
    // The emma swapped out above still carries its unsold bonus.
    expect(recordOne(store, "emma").points).toMatchObject({
      sellPoints: 60,
      isNewSpecies: true,
    });
  });

  it("a carnivore sometimes eats a smaller cage-mate, silently", () => {
    const store = createSaveStore(memoryStorage());
    catchOne(store, "kirigirisu", 35);
    catchOne(store, "onbu", 25);
    catchOne(store, "aburazemi", 30); // cicada: never eaten
    // Force the roll to succeed and pick the first prey.
    const rolls = [0.1, 0];
    const result = store.tickCagePredation({
      random: () => rolls.shift() ?? 0,
    });
    expect(result.cage.map((c) => c.speciesId)).toEqual([
      "kirigirisu",
      "aburazemi",
    ]);
    // The capture record itself stays in the zukan.
    expect(store.listCaptures({ limit: 500 }).captures).toHaveLength(3);
    // The loss is reported once, when the cage panel opens.
    expect(store.consumeEatenNotices().eaten).toEqual([
      { captureId: 2, speciesId: "onbu" },
    ]);
    expect(store.consumeEatenNotices().eaten).toEqual([]);

    // A failed roll eats nothing.
    const store2 = createSaveStore(memoryStorage());
    catchOne(store2, "kirigirisu", 35);
    catchOne(store2, "onbu", 25);
    expect(
      store2.tickCagePredation({ random: () => 0.9 }).cage,
    ).toHaveLength(2);

    // Prey bigger than the predator is safe.
    const store3 = createSaveStore(memoryStorage());
    catchOne(store3, "sasakiri", 20);
    catchOne(store3, "tonosama", 45);
    expect(
      store3.tickCagePredation({ random: () => 0 }).cage,
    ).toHaveLength(2);
    expect(store3.consumeEatenNotices().eaten).toEqual([]);
  });

  it("herbivorous katydids never eat cage-mates", () => {
    for (const herbivore of [
      "tsuyumushi",
      "sesuji",
      "heriguro",
      "aomatsu",
      "kusakiri",
    ] as const) {
      const store = createSaveStore(memoryStorage());
      catchOne(store, herbivore, 35);
      catchOne(store, "onbu", 25);
      expect(
        store.tickCagePredation({ random: () => 0 }).cage,
      ).toHaveLength(2);
      expect(store.consumeEatenNotices().eaten).toEqual([]);
    }
  });

  it("keeps unreported eaten notices across a reload", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    catchOne(store, "kirigirisu", 35);
    catchOne(store, "onbu", 25);
    catchOne(store, "onbu", 24);
    store.tickCagePredation({ random: () => 0 });
    store.tickCagePredation({ random: () => 0 });
    expect(store.getCage().cage.map((c) => c.speciesId)).toEqual([
      "kirigirisu",
    ]);
    // Both losses wait in the save until the panel opens.
    const reloaded = createSaveStore(storage);
    expect(reloaded.consumeEatenNotices().eaten.map((n) => n.speciesId)).toEqual([
      "onbu",
      "onbu",
    ]);
    expect(createSaveStore(storage).consumeEatenNotices().eaten).toEqual([]);
  });


  it("carries the first-record bonus over when the carrier is eaten", () => {
    const store = createSaveStore(memoryStorage());
    catchOne(store, "kirigirisu", 35);
    const first = catchOne(store, "onbu", 25);
    expect(first.points.sellPoints).toBe(40);
    store.tickCagePredation({ random: () => 0 });
    expect(store.getCage().cage.map((c) => c.speciesId)).toEqual([
      "kirigirisu",
    ]);
    // Eaten before selling: the next onbu earns the bonus again.
    const next = recordOne(store, "onbu", 25);
    expect(next.points).toMatchObject({
      sellPoints: 40,
      isNewSpecies: true,
    });
    // And once that one is sold, the bonus is gone.
    store.addToCage({ item: next.cageItem });
    store.sellCage();
    expect(recordOne(store, "onbu", 25).points.sellPoints).toBe(1);
  });

  it("carries morph and rare-morph bonuses until they are sold", () => {
    const store = createSaveStore(memoryStorage());
    // Sell the species bonus with the green morph.
    catchOne(store, "shoryo", 40, "green");
    store.sellCage();
    // Brown morph bonus, released from the cage unsold...
    const brown = catchOne(store, "shoryo", 40, "brown");
    expect(brown.points).toMatchObject({
      sellPoints: 42,
      isNewMorph: true,
    });
    store.releaseCageItem({ captureId: brown.capture.id });
    // ...so the next brown earns it again; after selling, repeats.
    const brownAgain = catchOne(store, "shoryo", 40, "brown");
    expect(brownAgain.points.sellPoints).toBe(42);
    store.sellCage();
    expect(recordOne(store, "shoryo", 40, "brown").points.sellPoints).toBe(1);
    expect(recordOne(store, "shoryo", 40, "green").points.sellPoints).toBe(1);

    // Rare morph: released on the card, then re-earned and sold.
    catchOne(store, "suzumushi", 17, "normal");
    store.sellCage();
    const rare = recordOne(store, "suzumushi", 17, "longwing");
    expect(rare.points).toMatchObject({
      sellPoints: 200,
      isRareMorph: true,
    });
    const rareAgain = catchOne(store, "suzumushi", 17, "longwing");
    expect(rareAgain.points.sellPoints).toBe(200);
    store.sellCage();
    expect(recordOne(store, "suzumushi", 17, "longwing").points.sellPoints).toBe(2);
  });

  it("keeps a bonus pending in a pre-v0.3.2 cage across migration", () => {
    const oldSave = (storage: SaveStorage) =>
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
          wallet: { points: 0, ownedTool: "hand", equippedTool: "hand" },
          dayOfYear: 217,
          nextCaptureId: 2,
          cage: [
            {
              captureId: 1,
              speciesId: "emma",
              sizeMm: 25,
              sex: "male",
              morph: null,
              sellPoints: 60,
              isNewSpecies: true,
              isNewMorph: false,
              isRareMorph: false,
            },
          ],
          eaten: [],
        }),
      );
    // Released after migration: the bonus carries to the next catch.
    const storage = memoryStorage();
    oldSave(storage);
    const store = createSaveStore(storage);
    store.releaseCageItem({ captureId: 1 });
    expect(recordOne(store, "emma", 25).points).toMatchObject({
      sellPoints: 60,
      isNewSpecies: true,
    });
    // Sold after migration: consumed, next catch is a repeat.
    const storage2 = memoryStorage();
    oldSave(storage2);
    const store2 = createSaveStore(storage2);
    expect(store2.sellCage().total).toBe(60);
    expect(recordOne(store2, "emma", 25).points.sellPoints).toBe(1);
  });

  it("buys and equips tools at the new prices", () => {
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

    // Two first records: 40x5 + 40x5 = 400; the net costs 300.
    catchOne(store, "matsumushi");
    catchOne(store, "suzumushi");
    store.sellCage();
    const bought = store.buyTool({ tool: "net" }).wallet;
    expect(bought).toMatchObject({
      points: 100,
      ownedTool: "net",
      equippedTool: "net",
    });
    expect(store.equipTool({ tool: "hand" }).wallet.equippedTool).toBe(
      "hand",
    );
    expect(createSaveStore(storage).getWallet().wallet).toMatchObject({
      points: 100,
      ownedTool: "net",
      equippedTool: "hand",
    });
  });

  it("keeps tools and points from a pre-v0.3.0 save without a cage", () => {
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
        wallet: { points: 500, ownedTool: "longnet", equippedTool: "net" },
        dayOfYear: 240,
        nextCaptureId: 2,
      }),
    );
    const store = createSaveStore(storage);
    expect(store.getWallet().wallet).toMatchObject({
      points: 500,
      ownedTool: "longnet",
      equippedTool: "net",
    });
    expect(store.getCage().cage).toEqual([]);
    expect(store.getProgress().dayOfYear).toBe(240);
    // Migration: a species recorded before the sold registry
    // existed counts as sold, so its bonus is not paid twice.
    expect(recordOne(store, "emma", 25).points).toMatchObject({
      sellPoints: 1,
      isNewSpecies: false,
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

  it("saves the season date and resets everything including the cage", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    catchOne(store, "emma", 25);
    store.setProgress({ dayOfYear: 255, clockMin: 1234, debugMode: true });
    expect(createSaveStore(storage).getProgress()).toEqual({
      dayOfYear: 255,
      clockMin: 1234,
      debugMode: true,
    });
    // Partial updates leave the other fields alone.
    store.setProgress({ clockMin: 60 });
    expect(createSaveStore(storage).getProgress()).toEqual({
      dayOfYear: 255,
      clockMin: 60,
      debugMode: true,
    });
    expect(() => store.setProgress({ clockMin: 1440 })).toThrow();
    expect(() => store.setProgress({ dayOfYear: 100 })).toThrow();

    const reset = store.resetSave();
    expect(reset.dayOfYear).toBe(201);
    expect(reset.clockMin).toBe(360);
    expect(reset.debugMode).toBe(false);
    expect(reset.wallet).toMatchObject({
      points: 0,
      ownedTool: "hand",
      equippedTool: "hand",
    });
    expect(storage.data.has(SAVE_KEY)).toBe(false);
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getCage().cage).toEqual([]);
    expect(store.getWallet().wallet.ownedTool).toBe("hand");
  });

  it("survives a damaged save entry", () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, "{not json");
    const store = createSaveStore(storage);
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getWallet().wallet.points).toBe(0);
    expect(store.getCage().cage).toEqual([]);
  });
});
