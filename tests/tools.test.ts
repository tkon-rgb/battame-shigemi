import { describe, expect, it } from "vitest";
import { TOOL_DEFS } from "../src/tools";

// v0.6.2: the catch band is centred on where the hoop centre
// actually crosses the front during the swing (measured from the
// swing pose in game.ts / the head geometry in world.ts), ±0.3m
// for the rim radius. The old bands sat inside the hoop's path:
// the long net's hoop passes at ~2.6m while the band ended at
// 2.35m, so a visibly touched insect was missed and a nearer one
// the hoop overshot was caught.
describe("net catch bands match the hoop trajectory", () => {
  it("centres the plain net band on the 1.8m hoop crossing", () => {
    const net = TOOL_DEFS.net;
    expect((net.minReach + net.reach) / 2).toBeCloseTo(1.8);
    expect(net.minReach).toBeCloseTo(1.5);
    expect(net.reach).toBeCloseTo(2.1);
  });

  it("centres the long net band on the 2.6m hoop crossing", () => {
    const longnet = TOOL_DEFS.longnet;
    expect((longnet.minReach + longnet.reach) / 2).toBeCloseTo(2.6);
    expect(longnet.minReach).toBeCloseTo(2.3);
    expect(longnet.reach).toBeCloseTo(2.9);
    // Near insects still cannot be taken with the long net.
    expect(longnet.minReach).toBeGreaterThan(TOOL_DEFS.net.reach);
  });
});
