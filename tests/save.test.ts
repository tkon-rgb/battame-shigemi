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

/** Give the normal-mode wallet points by editing the stored save,
 *  the way recorded catches would have. (Debug grants no longer
 *  persist, so tests cannot fund purchases through debug mode.) */
function seedPoints(
  storage: ReturnType<typeof memoryStorage>,
  store: ReturnType<typeof createSaveStore>,
  points: number,
) {
  store.getWallet();
  const raw = JSON.parse(storage.data.get(SAVE_KEY) ?? "{}");
  raw.wallet.points = points;
  storage.setItem(SAVE_KEY, JSON.stringify(raw));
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
      clockMin: 1050, // Friday 17:30
      weekday: 0,
      debugMode: false,
    });
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.getCage()).toEqual({ cage: [], capacity: 5, cageCount: 1 });
  });

  it("fixes the record points at capture and pays only when recorded at home", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    const first = catchOne(store, "suzumushi", 18, "longwing");
    // First record: base 40 x5, even though the morph is rare.
    expect(first.points).toMatchObject({
      recordPoints: 200,
      isNewSpecies: true,
      isRareMorph: true,
    });
    // No points yet: the insect is only in the cage.
    expect(store.getWallet().wallet.points).toBe(0);
    expect(first.cage).toHaveLength(1);

    const again = catchOne(store, "suzumushi", 17, "normal");
    // The first-record carrier (longwing) is still in the cage,
    // but morph claims are per morph (v0.5.3): this different
    // morph earns its own new-morph bonus, base 40 x3.
    expect(again.points).toMatchObject({
      recordPoints: 120,
      isNewSpecies: false,
      isNewMorph: true,
    });

    const repeat = catchOne(store, "suzumushi", 17, "normal");
    // Same morph as the bonus carrier already in the cage:
    // plain repeat of a high-base species, 2 points.
    expect(repeat.points).toMatchObject({
      recordPoints: 2,
      isNewSpecies: false,
      isNewMorph: false,
    });

    // Cage survives a reload; unrecorded catches are not in the
    // zukan yet.
    const reloaded = createSaveStore(storage);
    expect(reloaded.getCage().cage).toHaveLength(3);
    expect(reloaded.listCaptures({ limit: 500 }).captures).toEqual([]);

    const result = reloaded.recordCage();
    // 200 (first record) + 120 (new morph) + 2 (repeat).
    expect(result.total).toBe(322);
    // Recording at home is what puts them in the zukan.
    expect(
      reloaded.listCaptures({ limit: 500 }).captures.map((c) => c.id),
    ).toEqual([repeat.capture.id, again.capture.id, first.capture.id]);
    expect(result.recorded).toEqual([
      { speciesId: "suzumushi", count: 3, points: 322 },
    ]);
    expect(result.wallet.points).toBe(322);
    expect(reloaded.getCage().cage).toEqual([]);
    // Recording an empty cage pays nothing.
    expect(reloaded.recordCage().total).toBe(0);

    // Both morph bonuses were consumed by recording, so both the
    // normal morph and the rare morph are repeats now.
    expect(recordOne(reloaded, "suzumushi", 17, "normal").points.recordPoints).toBe(2);
    expect(recordOne(reloaded, "suzumushi", 17, "longwing").points.recordPoints).toBe(2);
  });

  it("pays a morph bonus caught alongside the first-record carrier", () => {
    const store = createSaveStore(memoryStorage());
    // First record (green) rides in the cage: base 14 x5.
    const first = catchOne(store, "shoryo", 60, "green");
    expect(first.points).toMatchObject({
      recordPoints: 70,
      isNewSpecies: true,
    });
    // A different morph caught before recording still earns its
    // new-morph bonus: base 14 x3 (v0.5.3).
    const brown = catchOne(store, "shoryo", 58, "brown");
    expect(brown.points).toMatchObject({
      recordPoints: 42,
      isNewSpecies: false,
      isNewMorph: true,
    });
    // The same morph again is a repeat while its bonus carrier
    // is in the cage.
    expect(catchOne(store, "shoryo", 55, "brown").points).toMatchObject({
      recordPoints: 1,
      isNewMorph: false,
    });
    // Recording pays all three and consumes both morph bonuses.
    expect(store.recordCage().total).toBe(113);
    expect(recordOne(store, "shoryo", 60, "green").points.recordPoints).toBe(1);
    expect(recordOne(store, "shoryo", 58, "brown").points.recordPoints).toBe(1);

    // A rare morph caught alongside a first-record carrier earns
    // the rare-morph bonus: base 14 x5.
    catchOne(store, "himegisu", 25, "green");
    const rare = catchOne(store, "himegisu", 27, "longwing");
    expect(rare.points).toMatchObject({
      recordPoints: 70,
      isNewSpecies: false,
      isNewMorph: true,
      isRareMorph: true,
    });
    expect(store.recordCage().total).toBe(140);

    // Recording the first-record carrier does not consume a
    // different morph's pending bonus: the brown caught (and
    // released on the card) before recording still pays after.
    catchOne(store, "kusakiri", 45, "green");
    recordOne(store, "kusakiri", 44, "brown"); // released, not caged
    store.recordCage();
    expect(catchOne(store, "kusakiri", 44, "brown").points).toMatchObject({
      recordPoints: 72, // base 24 x3
      isNewSpecies: false,
      isNewMorph: true,
    });
  });

  it("pays the base points on every tenth capture of a species", () => {
    const store = createSaveStore(memoryStorage());
    let tenthPoints = 0;
    for (let i = 1; i <= 10; i++) {
      const result = catchOne(store, "onbu", 25);
      if (i === 1) expect(result.points.recordPoints).toBe(40); // 8 x5
      if (i === 2) expect(result.points.recordPoints).toBe(1); // repeat, low base
      if (i === 10) tenthPoints = result.points.recordPoints;
      // Keep the cage from filling up.
      store.recordCage();
    }
    expect(tenthPoints).toBe(8);
  });

  it("releasing on the card keeps it out of the cage and the zukan", () => {
    const store = createSaveStore(memoryStorage());
    const released = recordOne(store, "onbu", 25);
    // Not in the cage until カゴに入れる is chosen.
    expect(released.cage).toEqual([]);
    expect(store.getCage().cage).toEqual([]);
    // No zukan entry, and there is nothing to record.
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(store.recordCage().total).toBe(0);
    // The bonus is consumed only by recording: released on the
    // card, it carries over to the next onbu at full price.
    const next = recordOne(store, "onbu", 25);
    expect(next.points).toMatchObject({
      recordPoints: 40,
      isNewSpecies: true,
    });
  });

  it("a full cage still catches and swaps cage-mates", () => {
    const store = createSaveStore(memoryStorage());
    for (const id of ["emma", "kantan", "mitsukado", "kuma", "shoryo"] as const) {
      catchOne(store, id);
    }
    expect(store.getCage().cage).toHaveLength(5);

    // Catching still works when full; nothing is in the zukan
    // until recorded at home.
    const extra = recordOne(store, "onbu");
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
    expect(extra.cage).toHaveLength(5);

    // Keeping it without a swap choice is refused.
    expect(() => store.addToCage({ item: extra.cageItem })).toThrow(
      "かごがいっぱい",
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
    // The emma swapped out above still carries its unrecorded bonus.
    expect(recordOne(store, "emma").points).toMatchObject({
      recordPoints: 60,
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
    // None of them was recorded at home, so the zukan is empty:
    // the eaten onbu never gets an entry.
    expect(store.listCaptures({ limit: 500 }).captures).toEqual([]);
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

  it("an eaten insect of an already-recorded species leaves the zukan entry", () => {
    const store = createSaveStore(memoryStorage());
    catchOne(store, "onbu", 25);
    store.recordCage();
    expect(store.listCaptures({ limit: 500 }).captures).toHaveLength(1);
    catchOne(store, "kirigirisu", 35);
    catchOne(store, "onbu", 24);
    store.tickCagePredation({ random: () => 0 });
    expect(store.getCage().cage.map((c) => c.speciesId)).toEqual([
      "kirigirisu",
    ]);
    // The earlier recorded onbu is still in the zukan.
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["onbu"]);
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
    expect(first.points.recordPoints).toBe(40);
    store.tickCagePredation({ random: () => 0 });
    expect(store.getCage().cage.map((c) => c.speciesId)).toEqual([
      "kirigirisu",
    ]);
    // Eaten before recording: the next onbu earns the bonus again.
    const next = recordOne(store, "onbu", 25);
    expect(next.points).toMatchObject({
      recordPoints: 40,
      isNewSpecies: true,
    });
    // And once that one is recorded, the bonus is gone.
    store.addToCage({ item: next.cageItem });
    store.recordCage();
    expect(recordOne(store, "onbu", 25).points.recordPoints).toBe(1);
  });

  it("carries morph and rare-morph bonuses until they are recorded", () => {
    const store = createSaveStore(memoryStorage());
    // Record the species bonus with the green morph.
    catchOne(store, "shoryo", 40, "green");
    store.recordCage();
    // Brown morph bonus, released from the cage unrecorded...
    const brown = catchOne(store, "shoryo", 40, "brown");
    expect(brown.points).toMatchObject({
      recordPoints: 42,
      isNewMorph: true,
    });
    store.releaseCageItem({ captureId: brown.capture.id });
    // ...so the next brown earns it again; after recording, repeats.
    const brownAgain = catchOne(store, "shoryo", 40, "brown");
    expect(brownAgain.points.recordPoints).toBe(42);
    store.recordCage();
    expect(recordOne(store, "shoryo", 40, "brown").points.recordPoints).toBe(1);
    expect(recordOne(store, "shoryo", 40, "green").points.recordPoints).toBe(1);

    // Rare morph: released on the card, then re-earned and recorded.
    catchOne(store, "suzumushi", 17, "normal");
    store.recordCage();
    const rare = recordOne(store, "suzumushi", 17, "longwing");
    expect(rare.points).toMatchObject({
      recordPoints: 200,
      isRareMorph: true,
    });
    const rareAgain = catchOne(store, "suzumushi", 17, "longwing");
    expect(rareAgain.points.recordPoints).toBe(200);
    store.recordCage();
    expect(recordOne(store, "suzumushi", 17, "longwing").points.recordPoints).toBe(2);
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
              recordPoints: 60,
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
      recordPoints: 60,
      isNewSpecies: true,
    });
    // Recorded after migration: consumed, next catch is a repeat.
    const storage2 = memoryStorage();
    oldSave(storage2);
    const store2 = createSaveStore(storage2);
    expect(store2.recordCage().total).toBe(60);
    expect(recordOne(store2, "emma", 25).points.recordPoints).toBe(1);
  });

  it("orders tools, receives them by opening the box, without auto-equip", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    expect(() => store.orderTool({ tool: "net" })).toThrow(
      "ポイント不足",
    );
    expect(() => store.orderTool({ tool: "longnet" })).toThrow(
      "先に網",
    );
    expect(() => store.equipTool({ tool: "net" })).toThrow(
      "網は未所持",
    );

    // Two first records: 40x5 + 40x5 = 400; the net costs 300.
    catchOne(store, "matsumushi");
    catchOne(store, "suzumushi");
    store.recordCage();
    // Ordering pays now but the net is unusable until delivery.
    const ordered = store.orderTool({ tool: "net" }).wallet;
    expect(ordered.points).toBe(100);
    expect(ordered.ownedTools.net).toBe(false);
    expect(ordered.orders).toEqual([{ kind: "tool", id: "net" }]);
    expect(() => store.orderTool({ tool: "net" })).toThrow("来週金曜日にお届け");
    expect(() => store.equipTool({ tool: "net" })).toThrow("網は未所持");
    // Orders survive a reload.
    expect(createSaveStore(storage).getWallet().wallet.orders).toEqual([
      { kind: "tool", id: "net" },
    ]);
    // Friday delivery only drops the box at the doorstep: not
    // owned, not equipped, and it survives a reload unopened.
    const delivered = store.deliverOrders();
    expect(delivered.delivered).toEqual(["網"]);
    expect(delivered.wallet).toMatchObject({
      points: 100,
      ownedTool: "hand",
      equippedTool: "hand",
      orders: [],
      delivered: [{ kind: "tool", id: "net" }],
    });
    expect(delivered.wallet.ownedTools.net).toBe(false);
    expect(() => store.equipTool({ tool: "net" })).toThrow("網は未所持");
    expect(() => store.orderTool({ tool: "net" })).toThrow(
      "玄関に届いている",
    );
    expect(createSaveStore(storage).getWallet().wallet.delivered).toEqual([
      { kind: "tool", id: "net" },
    ]);
    // Opening the box receives it, still without auto-equipping.
    const opened = store.openDelivery();
    expect(opened.received).toEqual(["網"]);
    expect(opened.wallet).toMatchObject({
      points: 100,
      ownedTool: "net",
      equippedTool: "hand",
      orders: [],
      delivered: [],
    });
    expect(store.equipTool({ tool: "net" }).wallet.equippedTool).toBe(
      "net",
    );
    expect(store.equipTool({ tool: "hand" }).wallet.equippedTool).toBe(
      "hand",
    );
    expect(createSaveStore(storage).getWallet().wallet).toMatchObject({
      points: 100,
      ownedTool: "net",
      equippedTool: "hand",
      delivered: [],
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
    // Migration: a species in the zukan before the bonus registry
    // existed counts as consumed, so its bonus is not paid twice.
    // The old capture itself stays in the zukan.
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["emma"]);
    expect(recordOne(store, "emma", 25).points).toMatchObject({
      recordPoints: 1,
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
    store.setProgress({ dayOfYear: 255, clockMin: 1234, weekday: 1 });
    expect(createSaveStore(storage).getProgress()).toEqual({
      dayOfYear: 255,
      clockMin: 1234,
      weekday: 1,
      debugMode: false,
    });
    // Partial updates leave the other fields alone.
    store.setProgress({ clockMin: 60 });
    expect(createSaveStore(storage).getProgress()).toEqual({
      dayOfYear: 255,
      clockMin: 60,
      weekday: 1,
      debugMode: false,
    });
    expect(() => store.setProgress({ clockMin: 1440 })).toThrow();
    expect(() => store.setProgress({ dayOfYear: 100 })).toThrow();

    const reset = store.resetSave();
    expect(reset.dayOfYear).toBe(201);
    expect(reset.clockMin).toBe(1050);
    expect(reset.weekday).toBe(0);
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
  it("orders gear and guides at the decided prices, in order", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    // Not enough points yet, and the advanced guide needs basic.
    expect(() => store.orderItem({ item: "gloves" })).toThrow("ポイント不足");
    expect(() => store.orderItem({ item: "guideAdvanced" })).toThrow(
      "先にフィールドガイド入門",
    );
    seedPoints(storage, store, 10000);
    const prices = {
      guideBasic: 400,
      gloves: 500,
      boots: 500,
      bushwear: 500,
      cage2: 500,
      headlamp: 750,
      cageExpand: 900,
      guideAdvanced: 1050,
    } as const;
    let points = 10000;
    for (const [item, price] of Object.entries(prices)) {
      const wallet = store.orderItem({
        item: item as keyof typeof prices,
      }).wallet;
      points -= price;
      expect(wallet.points).toBe(points);
      // Paid, but not usable until the Friday delivery.
      expect(wallet.items[item as keyof typeof prices]).toBe(false);
    }
    expect(() => store.orderItem({ item: "gloves" })).toThrow("来週金曜日にお届け");
    const delivered = store.deliverOrders();
    expect(delivered.delivered).toHaveLength(8);
    // In the box, nothing is owned yet.
    expect(delivered.wallet.items.gloves).toBe(false);
    expect(delivered.wallet.delivered).toHaveLength(8);
    expect(() => store.orderItem({ item: "gloves" })).toThrow(
      "玄関に届いている",
    );
    const opened = store.openDelivery();
    expect(opened.received).toHaveLength(8);
    expect(opened.wallet.delivered).toEqual([]);
    expect(() => store.orderItem({ item: "gloves" })).toThrow("手袋は所持している");
    // Ownership persists across reload.
    const reloaded = createSaveStore(storage).getWallet().wallet;
    expect(reloaded.points).toBe(points);
    expect(reloaded.items).toEqual({
      guideBasic: true,
      gloves: true,
      boots: true,
      bushwear: true,
      cage2: true,
      headlamp: true,
      cageExpand: true,
      guideAdvanced: true,
    });
    expect(store.getCage()).toMatchObject({ capacity: 10, cageCount: 2 });
  });

  it("keeps two cages separate for capacity, predation and recording", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    seedPoints(storage, store, 10000);
    // Without the second cage, cage 2 is not available.
    const early = recordOne(store, "emma", 25);
    expect(() =>
      store.addToCage({ item: early.cageItem, cageIndex: 1 }),
    ).toThrow("そのカゴは持っていない");
    store.orderItem({ item: "cage2" });
    store.deliverOrders();
    store.openDelivery();
    expect(store.getCage()).toMatchObject({ capacity: 5, cageCount: 2 });

    // Carnivore in cage 1, small prey in cage 2: no predation.
    const predator = recordOne(store, "kirigirisu", 35);
    store.addToCage({ item: predator.cageItem, cageIndex: 0 });
    const prey = recordOne(store, "onbu", 25);
    store.addToCage({ item: prey.cageItem, cageIndex: 1 });
    for (let i = 0; i < 50; i++) store.tickCagePredation({ random: () => 0 });
    expect(store.getCage().cage).toHaveLength(2);
    expect(store.getCage().cage.map((c) => c.cageIndex).sort()).toEqual([
      0, 1,
    ]);

    // Fill cage 2 (5) while cage 1 still has room.
    for (let i = 0; i < 4; i++) {
      const item = recordOne(store, "emma", 25).cageItem;
      store.addToCage({ item, cageIndex: 1 });
    }
    const overflow = recordOne(store, "emma", 25).cageItem;
    expect(() => store.addToCage({ item: overflow, cageIndex: 1 })).toThrow(
      "かごがいっぱい",
    );
    store.addToCage({ item: overflow, cageIndex: 0 });

    // Recording takes both cages together.
    const recorded = store.recordCage();
    expect(recorded.recorded.reduce((n, r) => n + r.count, 0)).toBe(7);
    expect(store.getCage().cage).toEqual([]);
  });

  it("expands each cage to ten and still eats within one cage", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    seedPoints(storage, store, 10000);
    store.orderItem({ item: "cageExpand" });
    store.deliverOrders();
    store.openDelivery();
    expect(store.getCage()).toMatchObject({ capacity: 10, cageCount: 1 });
    for (let i = 0; i < 10; i++) catchOne(store, "emma", 25);
    const overflow = recordOne(store, "emma", 25).cageItem;
    expect(() => store.addToCage({ item: overflow })).toThrow(
      "かごがいっぱい",
    );

    // Same-cage predation still happens (deterministic enough
    // over many ticks at 30% each).
    const store2 = createSaveStore(memoryStorage());
    catchOne(store2, "kirigirisu", 35);
    catchOne(store2, "onbu", 25);
    store2.tickCagePredation({ random: () => 0 });
    expect(store2.getCage().cage).toHaveLength(1);
  });

  it("toggles ownership and points freely in debug mode only", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    expect(() =>
      store.debugSetOwnership({ item: "gloves", owned: true }),
    ).toThrow("デバッグモードではない");
    expect(() => store.debugAddPoints({})).toThrow(
      "デバッグモードではない",
    );

    store.setProgress({ debugMode: true });
    expect(store.debugAddPoints({}).wallet.points).toBe(10000);
    // Net and long net toggle independently.
    let wallet = store.debugSetOwnership({
      tool: "longnet",
      owned: true,
    }).wallet;
    expect(wallet.ownedTools).toEqual({ net: false, longnet: true });
    wallet = store.equipTool({ tool: "longnet" }).wallet;
    expect(wallet.equippedTool).toBe("longnet");
    // Turning off the equipped tool falls back to hand.
    wallet = store.debugSetOwnership({
      tool: "longnet",
      owned: false,
    }).wallet;
    expect(wallet.equippedTool).toBe("hand");
    wallet = store.debugSetOwnership({ tool: "net", owned: true }).wallet;
    expect(wallet.ownedTools).toEqual({ net: true, longnet: false });
    for (const item of [
      "guideBasic",
      "gloves",
      "boots",
      "bushwear",
      "cage2",
      "headlamp",
      "cageExpand",
      "guideAdvanced",
    ] as const) {
      wallet = store.debugSetOwnership({ item, owned: true }).wallet;
      expect(wallet.items[item]).toBe(true);
    }
    wallet = store.debugSetOwnership({ item: "boots", owned: false }).wallet;
    expect(wallet.items.boots).toBe(false);

    // Nothing from the debug session is saved: a reload during
    // debug, and returning to normal, both see the pre-debug save
    // (here: no save at all, so a fresh bare-handed wallet).
    expect(storage.data.has(SAVE_KEY)).toBe(false);
    const duringReload = createSaveStore(storage);
    expect(duringReload.getProgress().debugMode).toBe(false);
    expect(duringReload.getWallet().wallet.points).toBe(0);
    store.setProgress({ debugMode: false });
    const reloaded = createSaveStore(storage).getWallet().wallet;
    expect(reloaded.points).toBe(0);
    expect(reloaded.ownedTools).toEqual({ net: false, longnet: false });
    expect(reloaded.items.gloves).toBe(false);
    expect(reloaded.items.guideAdvanced).toBe(false);
  });

  it("migrates a pre-v0.5.0 save without losing anything", () => {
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
        wallet: { points: 1234, ownedTool: "longnet", equippedTool: "net" },
        dayOfYear: 240,
        clockMin: 1200,
        debugMode: false,
        nextCaptureId: 3,
        cage: [
          {
            captureId: 2,
            speciesId: "suzumushi",
            sizeMm: 18,
            sex: "male",
            morph: null,
            recordPoints: 200,
            isNewSpecies: true,
            isNewMorph: false,
            isRareMorph: false,
          },
        ],
        eaten: [],
      }),
    );
    const store = createSaveStore(storage);
    const wallet = store.getWallet().wallet;
    expect(wallet.points).toBe(1234);
    expect(wallet.ownedTools).toEqual({ net: true, longnet: true });
    expect(wallet.equippedTool).toBe("net");
    expect(wallet.items).toEqual({
      guideBasic: false,
      gloves: false,
      boots: false,
      bushwear: false,
      cage2: false,
      headlamp: false,
      cageExpand: false,
      guideAdvanced: false,
    });
    expect(store.getCage()).toMatchObject({ capacity: 5, cageCount: 1 });
    expect(store.getCage().cage).toHaveLength(1);
    expect(store.getCage().cage[0]?.cageIndex).toBe(0);
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["emma"]);
    // The pending first-record bonus in the cage still pays out.
    expect(store.recordCage().total).toBe(200);
  });

  it("discards everything done in debug mode when it ends", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    // A normal-mode state worth returning to.
    catchOne(store, "emma", 25);
    store.recordCage();
    store.setProgress({ dayOfYear: 230, clockMin: 1050 });
    const before = storage.data.get(SAVE_KEY);
    const pointsBefore = store.getWallet().wallet.points;
    expect(pointsBefore).toBeGreaterThan(0);

    store.setProgress({ debugMode: true });
    expect(store.getProgress().debugMode).toBe(true);
    // Ownership, points, date/time, captures and recording all
    // change inside the session...
    store.debugAddPoints({ amount: 10000 });
    store.debugSetOwnership({ tool: "longnet", owned: true });
    store.debugSetOwnership({ item: "headlamp", owned: true });
    store.setProgress({ dayOfYear: 300, clockMin: 1200 });
    catchOne(store, "suzumushi", 18);
    store.recordCage();
    expect(store.getWallet().wallet.points).toBeGreaterThan(10000);
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toContain("suzumushi");
    // ...but storage still holds the exact pre-debug save, and a
    // reload lands in normal mode on that save.
    expect(storage.data.get(SAVE_KEY)).toBe(before);
    const reloaded = createSaveStore(storage);
    expect(reloaded.getProgress()).toEqual({
      dayOfYear: 230,
      clockMin: 1050,
      weekday: 0,
      debugMode: false,
    });
    expect(reloaded.getWallet().wallet.points).toBe(pointsBefore);
    expect(
      reloaded.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["emma"]);

    // Ending debug returns this store to the pre-debug state too.
    store.setProgress({ debugMode: false });
    expect(store.getProgress()).toEqual({
      dayOfYear: 230,
      clockMin: 1050,
      weekday: 0,
      debugMode: false,
    });
    expect(store.getWallet().wallet.points).toBe(pointsBefore);
    expect(store.getWallet().wallet.ownedTools.longnet).toBe(false);
    expect(store.getWallet().wallet.items.headlamp).toBe(false);
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["emma"]);
    expect(store.getCage().cage).toEqual([]);

    // A reset inside debug only resets the session.
    store.setProgress({ debugMode: true });
    const reset = store.resetSave();
    expect(reset.debugMode).toBe(true);
    expect(store.getWallet().wallet.points).toBe(0);
    store.setProgress({ debugMode: false });
    expect(store.getWallet().wallet.points).toBe(pointsBefore);
    expect(
      store.listCaptures({ limit: 500 }).captures.map((c) => c.speciesId),
    ).toEqual(["emma"]);
  });

  it("sleeps through the weekend and skips workdays to Friday", () => {
    const store = createSaveStore(memoryStorage());
    // Before 21:00 and after 6:00 there is no sleeping.
    expect(() =>
      store.sleep({ dayOfYear: 201, weekday: 0, clockMin: 1200 }),
    ).toThrow("まだ眠くない。21時以降に寝れます");
    expect(() =>
      store.sleep({ dayOfYear: 202, weekday: 1, clockMin: 600 }),
    ).toThrow("まだ眠くない。21時以降に寝れます");
    // Friday at 21:00 -> Saturday 6:00, Saturday night -> Sunday 6:00.
    expect(
      store.sleep({ dayOfYear: 201, weekday: 0, clockMin: 1260 }),
    ).toMatchObject({
      dayOfYear: 202,
      weekday: 1,
      clockMin: 360,
      fridayDelivery: false,
      delivered: [],
    });
    // Small hours of Sunday (Saturday night) -> Sunday 6:00.
    expect(
      store.sleep({ dayOfYear: 203, weekday: 2, clockMin: 120 }),
    ).toMatchObject({ dayOfYear: 203, weekday: 2, clockMin: 360 });
    // Sunday night -> next Friday 17:30, a week after the last.
    expect(
      store.sleep({ dayOfYear: 203, weekday: 2, clockMin: 1380 }),
    ).toMatchObject({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
      fridayDelivery: true,
    });
    expect(store.getProgress()).toMatchObject({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
    });
    // Month rollover: Fri Aug 30 (day 242) weekend ends Sep 1,
    // sleeping Sunday lands Fri Sep 6 (day 249).
    expect(
      store.sleep({ dayOfYear: 244, weekday: 2, clockMin: 1400 }),
    ).toMatchObject({ dayOfYear: 249, weekday: 0 });
    // Past the season end wraps to the next summer's first Friday.
    expect(
      store.sleep({ dayOfYear: 314, weekday: 1, clockMin: 1400 }),
    ).toMatchObject({
      dayOfYear: 201,
      weekday: 0,
      clockMin: 1050,
      fridayDelivery: true,
    });
  });

  it("delivers orders when sleeping into Friday, not before", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    seedPoints(storage, store, 5000);
    store.orderTool({ tool: "net" });
    store.orderItem({ item: "gloves" });
    // Friday and Saturday nights deliver nothing.
    let result = store.sleep({ dayOfYear: 201, weekday: 0, clockMin: 1400 });
    expect(result.delivered).toEqual([]);
    expect(result.wallet.ownedTools.net).toBe(false);
    result = store.sleep({ dayOfYear: 202, weekday: 1, clockMin: 1400 });
    expect(result.delivered).toEqual([]);
    // Sunday night: Friday delivery at the doorstep, unopened.
    result = store.sleep({ dayOfYear: 203, weekday: 2, clockMin: 1400 });
    expect(result.delivered).toEqual(["網", "手袋"]);
    expect(result.wallet.ownedTools.net).toBe(false);
    expect(result.wallet.equippedTool).toBe("hand");
    expect(result.wallet.items.gloves).toBe(false);
    expect(result.wallet.orders).toEqual([]);
    expect(result.wallet.delivered).toEqual([
      { kind: "tool", id: "net" },
      { kind: "item", id: "gloves" },
    ]);
    // The unopened box persists across reload; opening receives
    // both at once, without auto-equipping the net.
    const reloaded = createSaveStore(storage);
    expect(reloaded.getWallet().wallet.delivered).toHaveLength(2);
    const opened = reloaded.openDelivery();
    expect(opened.received).toEqual(["網", "手袋"]);
    expect(opened.wallet.ownedTools.net).toBe(true);
    expect(opened.wallet.equippedTool).toBe("hand");
    expect(opened.wallet.items.gloves).toBe(true);
    expect(reloaded.getProgress()).toMatchObject({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
    });
  });

  it("orders and delivers inside a debug session without saving", () => {
    const storage = memoryStorage();
    const store = createSaveStore(storage);
    store.getWallet();
    const before = storage.data.get(SAVE_KEY);
    store.setProgress({ debugMode: true });
    store.debugAddPoints({ amount: 10000 });
    // Ordering works in debug (v0.6.1), so the delivery can be
    // checked with the time skip; it is session-only like the rest.
    const ordered = store.orderTool({ tool: "net" }).wallet;
    expect(ordered.orders).toEqual([{ kind: "tool", id: "net" }]);
    expect(ordered.ownedTools.net).toBe(false);
    const delivered = store.deliverOrders();
    expect(delivered.delivered).toEqual(["網"]);
    expect(delivered.wallet.ownedTools.net).toBe(false);
    expect(delivered.wallet.delivered).toEqual([
      { kind: "tool", id: "net" },
    ]);
    const opened = store.openDelivery();
    expect(opened.received).toEqual(["網"]);
    expect(opened.wallet.ownedTools.net).toBe(true);
    expect(opened.wallet.equippedTool).toBe("hand");
    expect(storage.data.get(SAVE_KEY)).toBe(before);
    store.setProgress({ debugMode: false });
    const wallet = store.getWallet().wallet;
    expect(wallet.ownedTools.net).toBe(false);
    expect(wallet.orders).toEqual([]);
    expect(wallet.delivered).toEqual([]);
    expect(wallet.points).toBe(0);
  });

  it("continues a pre-v0.6.0 save as a Friday evening", () => {
    const storage = memoryStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: 1,
        captures: [],
        wallet: {
          points: 777,
          ownedTool: "net",
          ownedTools: { net: true, longnet: false },
          equippedTool: "net",
          items: { gloves: true },
        },
        dayOfYear: 240,
        clockMin: 1200,
        nextCaptureId: 1,
        cage: [],
        eaten: [],
        bonusSpecies: [],
        bonusMorphs: [],
      }),
    );
    const store = createSaveStore(storage);
    // Same date, Friday 17:30; wallet and items intact, no orders.
    expect(store.getProgress()).toEqual({
      dayOfYear: 240,
      clockMin: 1050,
      weekday: 0,
      debugMode: false,
    });
    const wallet = store.getWallet().wallet;
    expect(wallet.points).toBe(777);
    expect(wallet.ownedTools.net).toBe(true);
    expect(wallet.items.gloves).toBe(true);
    expect(wallet.orders).toEqual([]);
  });
});
