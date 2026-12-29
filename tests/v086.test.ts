import { describe, expect, it } from "vitest";
import { ambientMix, type AmbientInput } from "../src/audio";
import { HOUSE, riverNearest } from "../src/world";

// v0.8.6: synthesized ambient bed (wind / river / distant
// insects) so a singer stopping no longer takes the whole
// soundscape with it. The synthesis itself is not unit
// testable; the balance function and the river geometry are.
const base: AmbientInput = {
  clockMin: 720, // noon
  sunriseMin: 285,
  sunsetMin: 1125,
  dayOfYear: 232, // mid-August
  riverDist: 11,
  indoor: false,
  scale: 1,
};

describe("v0.8.6 ambient mix", () => {
  it("stays well under a singing insect", () => {
    // A voice a few metres off runs at gain 0.25-0.5; the
    // whole bed together must stay an order below that, even
    // standing on the bank at noon in high summer.
    const bank = ambientMix({ ...base, riverDist: 2.5 });
    expect(bank.wind).toBeLessThan(0.035);
    expect(bank.river).toBeLessThan(0.04);
    expect(bank.distant).toBeLessThan(0.01);
    expect(bank.wind + bank.river + bank.distant).toBeLessThan(0.075);
  });

  it("river follows distance to the water", () => {
    const bank = ambientMix({ ...base, riverDist: 2.5 });
    const house = ambientMix({ ...base, riverDist: 11.3 });
    const east = ambientMix({ ...base, riverDist: 36 });
    expect(bank.river).toBeGreaterThan(house.river * 1.8);
    expect(house.river).toBeGreaterThan(east.river * 2.5);
    expect(east.river).toBeGreaterThan(0); // never fully gone
  });

  it("day is wind-led, night is river-led, twilight thins out", () => {
    const noon = ambientMix(base);
    const night = ambientMix({ ...base, clockMin: 60 }); // 1:00
    const dawn = ambientMix({ ...base, clockMin: 285 });
    const dusk = ambientMix({ ...base, clockMin: 1125 });
    expect(noon.wind).toBeGreaterThan(night.wind * 1.4);
    expect(night.river).toBeGreaterThan(noon.river);
    expect(dawn.wind).toBeLessThan(noon.wind);
    expect(dusk.wind).toBeLessThan(noon.wind);
    expect(dawn.distant).toBeLessThan(noon.distant);
    // Distant haze: cicada-bright by day, lower at night.
    expect(noon.distantHz).toBeGreaterThan(night.distantHz + 800);
  });

  it("season shifts the balance", () => {
    const summerNoon = ambientMix(base);
    const autumnNoon = ambientMix({
      ...base,
      dayOfYear: 300,
      sunriseMin: 370,
      sunsetMin: 1010,
      clockMin: 720,
    });
    // Insect haze fades into autumn; the wind picks up.
    expect(autumnNoon.distant).toBeLessThan(summerNoon.distant * 0.7);
    expect(autumnNoon.wind).toBeGreaterThan(summerNoon.wind);
    // Night cricket haze peaks toward September.
    const augNight = ambientMix({ ...base, clockMin: 60 });
    const sepNight = ambientMix({
      ...base,
      clockMin: 60,
      dayOfYear: 258,
      sunriseMin: 335,
      sunsetMin: 1060,
    });
    expect(sepNight.distant).toBeGreaterThan(augNight.distant);
  });

  it("indoors drops and muffles; the catch card ducks to 1/4", () => {
    const out = ambientMix(base);
    const inside = ambientMix({ ...base, indoor: true });
    expect(inside.wind).toBeCloseTo(out.wind * 0.12, 6);
    expect(inside.river).toBeCloseTo(out.river * 0.12, 6);
    expect(inside.muffleHz).toBeLessThan(1200);
    expect(out.muffleHz).toBeGreaterThan(8000);
    const ducked = ambientMix({ ...base, scale: 0.25 });
    expect(ducked.wind).toBeCloseTo(out.wind * 0.25, 6);
    expect(ducked.river).toBeCloseTo(out.river * 0.25, 6);
    expect(ducked.distant).toBeCloseTo(out.distant * 0.25, 6);
  });
});

describe("v0.8.6 river geometry", () => {
  it("finds the west and south water", () => {
    // West bank: nearest water is due west.
    const west = riverNearest(-20, 0);
    expect(west.x).toBeCloseTo(-24.4, 5);
    expect(west.z).toBeCloseTo(0, 5);
    expect(west.dist).toBeCloseTo(4.4, 5);
    // South bank: due south.
    const south = riverNearest(10, 33);
    expect(south.z).toBeCloseTo(36.4, 5);
    expect(south.dist).toBeCloseTo(3.4, 5);
    // The house hears the south river, ~11m off.
    const house = riverNearest(HOUSE.doorstep.x, HOUSE.doorstep.z);
    expect(house.z).toBeCloseTo(36.4, 5);
    expect(house.dist).toBeGreaterThan(10);
    expect(house.dist).toBeLessThan(12.5);
    // East forest: far from both arms.
    expect(riverNearest(44, -10).dist).toBeGreaterThan(40);
  });
});
