import { describe, expect, it } from "vitest";
import { SPECIES } from "../src/species";
import { anchorFor, isWetHabitat, nightAnchorFor } from "../src/world";

// v0.6.1: wet-habitat species must flee back into their wet
// ground, never out onto dry land where they can be caught
// without boots. The flee code draws its destination from these
// anchors and rejects anything outside isWetHabitat, so the
// anchors themselves must live inside it.
describe("wet habitat flee ground", () => {
  const wetSpecies = SPECIES.filter(
    (s) => s.zone === "paddy" || s.zone === "waterside",
  );

  it("covers the paddy and waterside species", () => {
    expect(wetSpecies.map((s) => s.id).sort()).toEqual(
      ["himegisu", "kobane", "kuma", "kusakiri", "usuiro"].sort(),
    );
  });

  it("keeps habitat anchors inside the wet habitat", () => {
    for (const species of wetSpecies) {
      for (let i = 0; i < 500; i++) {
        const anchor = anchorFor(species);
        expect(
          isWetHabitat(species.zone, anchor.x, anchor.z),
          `${species.id} anchor ${anchor.x},${anchor.z}`,
        ).toBe(true);
      }
    }
  });

  it("keeps the paddy night anchor inside the paddy", () => {
    const kobane = SPECIES.find((s) => s.id === "kobane");
    if (!kobane) throw new Error("kobane missing");
    for (let i = 0; i < 200; i++) {
      const anchor = nightAnchorFor(kobane);
      expect(isWetHabitat("paddy", anchor.x, anchor.z)).toBe(true);
    }
  });

  it("fences off dry land", () => {
    // Path / grassland east of the paddy and inland of the banks.
    expect(isWetHabitat("paddy", -4, 29.5)).toBe(false);
    expect(isWetHabitat("paddy", -13, 24)).toBe(false);
    expect(isWetHabitat("waterside", -16, 5)).toBe(false);
    expect(isWetHabitat("waterside", 0, 30)).toBe(false);
    // Levee and bank edge stay allowed (net reach from dry ground).
    expect(isWetHabitat("paddy", -13, 26.8)).toBe(true);
    expect(isWetHabitat("waterside", -18.6, 5)).toBe(true);
  });
});
