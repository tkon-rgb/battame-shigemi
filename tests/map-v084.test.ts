import { describe, expect, it } from "vitest";
import { SPECIES } from "../src/species";
import {
  BAMBOO_AREA,
  PADDY_CHANNEL,
  PADDY_PLOTS,
  WEIR,
  anchorFor,
  channelWaterY,
  clearOfPaths,
  groundSurfaceAt,
  inBambooGrove,
  inBushThicket,
  randomAnchor,
  terrainHeight,
} from "../src/world";

// v0.8.4: the bamboo grove thinned (58 -> 34 culms, placed in
// buildWorld) and stretched south, and the 藪 was rebuilt as
// kudzu vines and tall grass instead of shrub masses. The
// blob geometry and the insect anchors are what tests can
// pin down without building the world.
describe("v0.8.4 bamboo grove", () => {
  it("keeps the north edge and reaches further south", () => {
    // North edge unchanged from v0.8.3 (cz - rz = -6.7).
    expect(BAMBOO_AREA.cz - BAMBOO_AREA.rz).toBeCloseTo(-6.7, 5);
    expect(inBambooGrove(45.2, -7.5)).toBe(false);
    // South tip moved from z 9.3 to 13.7, into the southeast
    // forest patch's west side.
    expect(BAMBOO_AREA.cz + BAMBOO_AREA.rz).toBeCloseTo(13.7, 5);
    expect(inBambooGrove(45.2, 12.5)).toBe(true);
    expect(inBambooGrove(45.2, 1.3)).toBe(true); // old centre
  });

  it("grew in area, so the thinned culms stand sparser", () => {
    const area = Math.PI * BAMBOO_AREA.rx * BAMBOO_AREA.rz;
    const oldArea = Math.PI * 3.0 * 8.0;
    expect(area).toBeGreaterThan(oldArea * 1.2);
    // 34 culms over the new area is under half the old
    // density of 58 over the old area.
    expect(34 / area).toBeLessThan(0.5 * (58 / oldArea));
  });

  it("keeps sasa anchors in the stretched grove, clear of paths", () => {
    for (const id of ["sasakiri", "hoshi", "matsumushi"]) {
      const species = SPECIES.find((sp) => sp.id === id);
      if (!species) throw new Error(`${id} missing`);
      for (let i = 0; i < 200; i++) {
        const a = anchorFor(species);
        expect(inBambooGrove(a.x, a.z, 0.6), `${id} ${a.x},${a.z}`).toBe(true);
        expect(clearOfPaths(a.x, a.z, 0), `${id} ${a.x},${a.z}`).toBe(true);
      }
    }
  });
});

describe("v0.8.4 bush thicket", () => {
  it("keeps the 藪 singers' anchors inside the blob", () => {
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

// v0.8.4 additional fixes: channel hydraulics, footstep
// surfaces, and first-person grounding of ground anchors.
describe("v0.8.4 irrigation hydraulics", () => {
  it("takes water in above the top plot and falls the whole way", () => {
    const topPlot = Math.max(...PADDY_PLOTS.map((p) => p.level));
    // Intake pond and channel mouth both stand over the top
    // plot's water surface (mud + 0.03).
    expect(WEIR.pondY).toBeGreaterThan(topPlot + 0.03);
    expect(channelWaterY(0)).toBeGreaterThan(topPlot + 0.03);
    expect(channelWaterY(1)).toBeGreaterThan(topPlot + 0.03);
    // Strictly falling, no uphill reach.
    let prev = Infinity;
    for (let i = 0; i <= 20; i++) {
      const y = channelWaterY(i / 20);
      expect(y).toBeLessThan(prev);
      prev = y;
    }
    // The intake sits upstream (north) of the weir, and the
    // weir upstream of the paddy.
    const intake = PADDY_CHANNEL[0]!;
    expect(intake[1]).toBeLessThan(WEIR.z);
    expect(WEIR.z).toBeLessThan(PADDY_PLOTS[1]!.z0);
  });

  it("keeps the channel bed below its water and banks above", () => {
    // Centreline bed vs a bank point beside the north reach.
    const bed = terrainHeight(-20.6, 9.8);
    expect(bed).toBeLessThan(channelWaterY(0.3));
    expect(terrainHeight(-20.15, 9.45)).toBeGreaterThan(bed);
  });
});

describe("v0.8.4 footstep surfaces", () => {
  it("classifies the ground by place", () => {
    expect(groundSurfaceAt(19.5, 21.5, true)).toBe("wood");
    expect(groundSurfaceAt(0, 0)).toBe("dirt"); // main path
    expect(groundSurfaceAt(-11, 0)).toBe("grass"); // west field
    expect(groundSurfaceAt(-11.4, 18.7)).toBe("water"); // top plot
    expect(groundSurfaceAt(39.9, 3.6)).toBe("water"); // 藪 pond
    expect(groundSurfaceAt(-14.4, 18.6)).toBe("mud"); // levee
    expect(groundSurfaceAt(40.3, -2)).toBe("bush"); // 藪 tangle
    expect(groundSurfaceAt(45.2, 3.5)).toBe("litter"); // bamboo floor
    expect(groundSurfaceAt(42, -15)).toBe("litter"); // east forest
    expect(groundSurfaceAt(17, 0)).toBe("soil"); // crop field
    expect(groundSurfaceAt(20, 31.5)).toBe("gravel"); // south bare
  });
});

describe("v0.8.4 grounding", () => {
  it("keeps ground-zone anchors within 2cm of the terrain", () => {
    for (const zone of ["grass", "waterside", "shade", "ground",
      "riverbank", "shortgrass", "bare", "dryground"] as const) {
      for (let i = 0; i < 120; i++) {
        const a = randomAnchor(zone, 0.1);
        const above = a.y - terrainHeight(a.x, a.z);
        expect(above, `${zone} ${a.x},${a.z}`).toBeGreaterThanOrEqual(0);
        expect(above, `${zone} ${a.x},${a.z}`).toBeLessThanOrEqual(0.021);
      }
    }
  });
});
