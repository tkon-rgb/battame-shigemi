import { describe, expect, it } from "vitest";
import {
  isWeekendOver,
  nextAfterWeekendEnd,
} from "../src/calendar";
import { SAVE_KEY, createSaveStore, type SaveStorage } from "../src/save";
import { SPECIES, activeWindows, songFadeFactor } from "../src/species";
import {
  BUSH_AREA,
  clearOfPaths,
  groundSurfaceAt,
  inBambooGrove,
  inBushThicket,
  inCropField,
  inPond,
} from "../src/world";

// v0.8.5: the 藪 grew into the east meadow, and singing
// windows fade per individual instead of switching as a
// species. The footstep retune and the house-floor fix are
// audio/visual and have no unit-testable surface; the
// ツクツクボウシ full chorus is an asset swap.
describe("v0.8.5 bush expansion", () => {
  it("grew about 27% over the v0.8.4 blob, westward", () => {
    const area = Math.PI * BUSH_AREA.rx * BUSH_AREA.rz;
    const oldArea = Math.PI * 3.2 * 7.0;
    expect(area / oldArea).toBeGreaterThan(1.2);
    expect(area / oldArea).toBeLessThan(1.35);
    // West edge moved into the meadow; the old west fringe
    // ground (x 36.6) is inside now, the meadow further west
    // is still meadow, and the east fringe barely moved.
    expect(inBushThicket(36.6, 2)).toBe(true);
    expect(inBushThicket(34, 2)).toBe(false); // east meadow
    expect(inBushThicket(45.2, 1.3)).toBe(false); // bamboo centre
    expect(inBambooGrove(45.2, 1.3)).toBe(true);
  });

  it("keeps the pond inside and the paths clear", () => {
    expect(inPond(39.9, 3.6)).toBe(true);
    expect(inBushThicket(39.9, 3.6)).toBe(true);
    // Sample the blob edge: no point of the 藪 may sit on a
    // path or in the crop field (the scatter exclusions and
    // the entry push-out all read this same blob).
    for (let i = 0; i < 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const x = BUSH_AREA.cx + Math.cos(a) * BUSH_AREA.rx;
      const z = BUSH_AREA.cz + Math.sin(a) * BUSH_AREA.rz;
      if (!inBushThicket(x, z)) continue;
      expect(clearOfPaths(x, z, 0), `${x},${z}`).toBe(true);
      expect(inCropField(x, z), `${x},${z}`).toBe(false);
    }
    expect(groundSurfaceAt(36.6, 2)).toBe("bush");
  });
});

describe("v0.8.5 song fade", () => {
  const kumazemi = SPECIES.find((sp) => sp.id === "kumazemi")!;
  const windows = activeWindows(kumazemi, 285, 1125, 213); // 5:30-11:30

  it("keeps the species window itself unchanged", () => {
    expect(windows).toEqual([[330, 690]]);
  });

  it("is full strength well inside the window, silent well outside", () => {
    expect(songFadeFactor(windows, 500, 0, 20)).toBe(1);
    expect(songFadeFactor(windows, 200, 0, 20)).toBe(0);
    expect(songFadeFactor(windows, 800, 0, 20)).toBe(0);
  });

  it("fades across the edge instead of switching", () => {
    const at = (t: number) => songFadeFactor(windows, t, 0, 20);
    expect(at(320)).toBe(0);
    expect(at(325)).toBeGreaterThan(0);
    expect(at(325)).toBeLessThan(0.5);
    expect(at(330)).toBeCloseTo(0.5, 5);
    expect(at(335)).toBeGreaterThan(0.5);
    expect(at(340)).toBe(1);
    // The 11:30 end mirrors it.
    expect(at(680)).toBe(1);
    expect(at(690)).toBeCloseTo(0.5, 5);
    expect(at(700)).toBe(0);
  });

  it("staggers individuals by their offset", () => {
    // At the nominal 11:30 end, an early singer (offset -20)
    // is already done while a late one (+20) still sings.
    expect(songFadeFactor(windows, 690, -20, 20)).toBe(0);
    expect(songFadeFactor(windows, 690, 20, 20)).toBe(1);
    // And at the 5:30 start the early one is already full.
    expect(songFadeFactor(windows, 330, -20, 20)).toBe(1);
    expect(songFadeFactor(windows, 330, 20, 20)).toBe(0);
  });

  it("handles windows past midnight", () => {
    const night: [number, number][] = [[1140, 1440 + 150]]; // 19:00-2:30
    expect(songFadeFactor(night, 60, 0, 20)).toBe(1); // 1:00
    expect(songFadeFactor(night, 150, 0, 20)).toBeCloseTo(0.5, 5);
    expect(songFadeFactor(night, 300, 0, 20)).toBe(0); // 5:00
  });

  it("covers the two-window cicadas", () => {
    const higurashi = SPECIES.find((sp) => sp.id === "higurashi")!;
    const w = activeWindows(higurashi, 285, 1125, 213);
    expect(w).toHaveLength(2);
    // Midday between the twilight windows stays silent.
    expect(songFadeFactor(w, 720, 0, 20)).toBe(0);
    expect(songFadeFactor(w, 285, 0, 20)).toBe(1);
  });
});

describe("v0.8.5 forced weekend end", () => {
  it("ends at Monday 6:00, not in Monday's small hours", () => {
    expect(isWeekendOver(2, 1439)).toBe(false); // Sunday 23:59
    expect(isWeekendOver(3, 0)).toBe(false); // Monday 0:00
    expect(isWeekendOver(3, 359)).toBe(false); // Monday 5:59
    expect(isWeekendOver(3, 360)).toBe(true); // Monday 6:00
    expect(isWeekendOver(3, 1200)).toBe(true);
    // A pre-rule save already on a workday is over too.
    expect(isWeekendOver(4, 100)).toBe(true); // Tuesday small hours
    expect(isWeekendOver(0, 1050)).toBe(false); // Friday 17:30
    expect(isWeekendOver(1, 360)).toBe(false); // Saturday 6:00
  });

  it("lands on the next Friday 17:30, like Sunday-night sleep", () => {
    // Monday Jul 23 (day 204) 6:00 -> Friday Jul 27 (day 208).
    expect(
      nextAfterWeekendEnd({ dayOfYear: 204, weekday: 3, clockMin: 360 }),
    ).toEqual({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
      fridayDelivery: true,
    });
    // Still the weekend: no landing.
    expect(
      nextAfterWeekendEnd({ dayOfYear: 204, weekday: 3, clockMin: 359 }),
    ).toBeNull();
    expect(
      nextAfterWeekendEnd({ dayOfYear: 203, weekday: 2, clockMin: 1400 }),
    ).toBeNull();
  });

  it("wraps past the season end instead of landing after Nov 10", () => {
    // Monday Nov 10 (day 314): Friday would be Nov 14, so the
    // next summer's first Friday, deliveries included.
    expect(
      nextAfterWeekendEnd({ dayOfYear: 314, weekday: 3, clockMin: 360 }),
    ).toMatchObject({
      dayOfYear: 201,
      weekday: 0,
      clockMin: 1050,
      fridayDelivery: true,
    });
    // Monday Nov 6 (day 310) lands exactly on Fri Nov 10.
    expect(
      nextAfterWeekendEnd({ dayOfYear: 310, weekday: 3, clockMin: 360 }),
    ).toMatchObject({ dayOfYear: 314, weekday: 0, clockMin: 1050 });
  });

  it("delivers orders and saves progress through the save layer", () => {
    const data = new Map<string, string>();
    const storage: SaveStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
      removeItem: (key) => {
        data.delete(key);
      },
    };
    const store = createSaveStore(storage);
    store.getWallet();
    const raw = JSON.parse(data.get(SAVE_KEY) ?? "{}");
    raw.wallet.points = 5000;
    storage.setItem(SAVE_KEY, JSON.stringify(raw));
    store.orderTool({ tool: "net" });
    // Not yet Monday 6:00: refuses, nothing moves.
    expect(() =>
      store.endWeekend({ dayOfYear: 204, weekday: 3, clockMin: 359 }),
    ).toThrow("まだ週末");
    const result = store.endWeekend({
      dayOfYear: 204,
      weekday: 3,
      clockMin: 360,
    });
    expect(result).toMatchObject({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
      fridayDelivery: true,
      delivered: ["網"],
    });
    // Delivered to the box, not owned/equipped, and persisted.
    expect(result.wallet.ownedTools.net).toBe(false);
    expect(store.getProgress()).toMatchObject({
      dayOfYear: 208,
      weekday: 0,
      clockMin: 1050,
    });
    expect(
      createSaveStore(storage).getWallet().wallet.delivered,
    ).toEqual([{ kind: "tool", id: "net" }]);
  });
});
