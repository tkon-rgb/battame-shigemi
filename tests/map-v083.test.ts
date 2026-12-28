import { describe, expect, it } from "vitest";
import { SPECIES } from "../src/species";
import { ITEM_DEFS, ITEM_ORDER } from "../src/tools";
import {
  PADDY_CHANNEL,
  PADDY_PLOTS,
  anchorFor,
  distToPaddyChannel,
  inBambooGrove,
  inBushThicket,
  inEastForest,
  inPaddy,
  inPond,
  isWetArea,
  isWetHabitat,
  terrainHeight,
} from "../src/world";

// v0.8.3 map rework: the bamboo grove moved east of the new
// 藪 (old east field, with a pond), the paddy extended north
// over the grove's old ground to four plots, and the east
// forest became walkable. Anchors are drawn without
// buildWorld here, so the fallbacks must already land in the
// new ground.
describe("v0.8.3 east side zones", () => {
  it("orders meadow -> bush -> bamboo -> forest west to east", () => {
    expect(inBushThicket(34, 2)).toBe(false); // east meadow
    expect(inBushThicket(40.3, 2)).toBe(true); // 藪 centre
    expect(inBambooGrove(45.2, 1.3)).toBe(true); // grove centre
    expect(inBushThicket(45.2, 1.3)).toBe(false);
    expect(inEastForest(43, -12)).toBe(true); // northeast block
    expect(inEastForest(45, 15)).toBe(true); // southeast patch
    expect(inEastForest(34, 2)).toBe(false);
  });

  it("puts the pond inside the bush", () => {
    expect(inPond(39.9, 3.6)).toBe(true);
    expect(inBushThicket(39.9, 3.6)).toBe(true);
    expect(isWetHabitat("waterside", 39.9, 3.6)).toBe(true);
  });

  it("keeps sasakiri and hoshi anchors in the relocated grove", () => {
    for (const id of ["sasakiri", "hoshi", "matsumushi"]) {
      const species = SPECIES.find((sp) => sp.id === id);
      if (!species) throw new Error(`${id} missing`);
      for (let i = 0; i < 200; i++) {
        const a = anchorFor(species);
        expect(inBambooGrove(a.x, a.z, 0.6), `${id} ${a.x},${a.z}`).toBe(true);
      }
    }
  });

  it("perches most tsuyumushi inside the bush", () => {
    for (const id of ["sesuji", "tsuyumushi"]) {
      const species = SPECIES.find((sp) => sp.id === id);
      if (!species) throw new Error(`${id} missing`);
      let inside = 0;
      for (let i = 0; i < 200; i++) {
        const a = anchorFor(species);
        if (inBushThicket(a.x, a.z, 0.4)) inside++;
      }
      expect(inside).toBeGreaterThan(120);
    }
  });
});

describe("v0.8.3 paddy extension", () => {
  it("has four plots, the northern ones on the old grove ground", () => {
    expect(PADDY_PLOTS).toHaveLength(4);
    expect(inPaddy(-18, 16.5)).toBe(true); // northwest, old bamboo ground
    expect(inPaddy(-11, 18)).toBe(true); // northeast plot
    expect(inPaddy(-17, 26)).toBe(true); // southwest plot
    expect(inPaddy(-11, 26)).toBe(true); // southeast plot
    expect(inPaddy(-6, 18)).toBe(false); // meadow east of the plots
    expect(inPaddy(-14.2, 26)).toBe(false); // cross levee stays dry
    expect(isWetHabitat("paddy", -18, 16.5)).toBe(true);
    expect(isWetHabitat("waterside", -17.4, 22.3)).toBe(true); // cross levee
  });

  it("keeps kobane anchors in the four plots", () => {
    const kobane = SPECIES.find((sp) => sp.id === "kobane");
    if (!kobane) throw new Error("kobane missing");
    for (let i = 0; i < 300; i++) {
      const a = anchorFor(kobane);
      expect(inPaddy(a.x, a.z, 0.5), `${a.x},${a.z}`).toBe(true);
    }
  });
});

// The plots are terraces: northeast highest (fed by the
// channel), northwest/southeast a step down, southwest
// lowest by the river corner. terrainHeight carries the
// steps so player and insect heights follow.
describe("v0.8.3 paddy terraces", () => {
  const centres = PADDY_PLOTS.map((p) => ({
    x: (p.x0 + p.x1) / 2,
    z: (p.z0 + p.z1) / 2,
    level: p.level,
  }));

  it("steps down toward the river corner", () => {
    const [nw, ne, sw, se] = centres as [
      (typeof centres)[number],
      (typeof centres)[number],
      (typeof centres)[number],
      (typeof centres)[number],
    ];
    expect(ne.level).toBeGreaterThan(nw.level);
    expect(nw.level).toBe(se.level);
    expect(se.level).toBeGreaterThan(sw.level);
    for (const c of centres) {
      expect(terrainHeight(c.x, c.z)).toBeCloseTo(c.level, 2);
    }
    // The meadow east of the top plot is back at plain height,
    // so the terrace bank is a real rise.
    expect(terrainHeight(-6.5, 18)).toBeCloseTo(0, 2);
    expect(terrainHeight(-8.72, 18)).toBeGreaterThan(ne.level);
  });

  it("keeps levee crossings walkable and continuous", () => {
    // Walk the cross levee from the top plot to the northwest
    // plot: no cliff, and the saddle stays over the lower
    // plot's water.
    let prev = terrainHeight(-13.5, 18.6);
    for (let x = -13.6; x >= -15.4; x -= 0.1) {
      const h = terrainHeight(x, 18.6);
      expect(Math.abs(h - prev), `x=${x}`).toBeLessThan(0.09);
      prev = h;
    }
    expect(terrainHeight(-14.4, 18.6)).toBeGreaterThan(0.25);
    // Levee anchors sit on the crest at each plot's height.
    const kobane = SPECIES.find((sp) => sp.id === "kobane");
    if (!kobane) throw new Error("kobane missing");
    for (let i = 0; i < 300; i++) {
      const a = anchorFor(kobane);
      // Rice-top anchors float over the plot; levee anchors
      // hug the terrain. Neither may sit under the ground.
      expect(a.y).toBeGreaterThanOrEqual(terrainHeight(a.x, a.z) - 0.01);
    }
  });

  it("runs the irrigation channel from the river to the top plot", () => {
    const [intake] = PADDY_CHANNEL as [(typeof PADDY_CHANNEL)[number]];
    const mouth = PADDY_CHANNEL[PADDY_CHANNEL.length - 1]!;
    expect(intake[0]).toBeLessThan(-22); // at the west river bank
    expect(inPaddy(mouth[0], mouth[1], 0.3)).toBe(true); // top plot edge
    // The channel bed stands over the meadow on its embankment,
    // banks higher than the bed, all walkable heights.
    // On the v0.8.4 route (intake moved upstream to the weir).
    const bed = terrainHeight(-18.2, 12.65);
    const bank = terrainHeight(-18.02, 12.24);
    expect(distToPaddyChannel(-18.2, 12.65)).toBeLessThan(0.25);
    expect(bed).toBeGreaterThan(0.35);
    expect(bank).toBeGreaterThan(bed);
  });

  it("keeps the boots rule: plot water wet, levees dry", () => {
    for (const c of centres) {
      expect(isWetArea(c.x, c.z)).toBe(true);
    }
    expect(isWetArea(-14.4, 18.6)).toBe(false); // cross levee
    expect(isWetArea(-17.4, 22.3)).toBe(false); // cross levee, north-south
    expect(isWetArea(-8.6, 18)).toBe(false); // east levee of the top plot
  });
});

describe("藪漕ぎウェア item", () => {
  it("costs 500 and sits with the other exploration gear", () => {
    expect(ITEM_DEFS.bushwear.price).toBe(500);
    expect(ITEM_DEFS.bushwear.name).toBe("藪漕ぎウェア");
    expect(ITEM_ORDER).toContain("bushwear");
  });
});
