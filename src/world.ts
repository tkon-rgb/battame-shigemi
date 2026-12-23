import * as THREE from "three";
import { morphDef, type HabitatZone, type MorphId, type Species, type SpeciesId } from "./species";

export interface Collider {
  x: number;
  z: number;
  /** Radius of the visible footprint; the game adds the player's
   *  own radius. Keep this at what the eye sees — oversized
   *  colliders sealed gaps between thin trunks that looked wide
   *  open (2026-12-17 player report). */
  r: number;
  /** Capsule end point (fallen logs, fence rails): the collider
   *  runs from (x, z) to (x2, z2) with radius r, so it blocks
   *  along the object instead of in a circle around its middle. */
  x2?: number;
  z2?: number;
  /** Box half-extents (the house): r is 0 and the footprint is the
   *  rectangle, so there is no invisible halo beside the walls. */
  hx?: number;
  hz?: number;
}

export const MAP_HALF = 30;

/**
 * Playable ground. The satoyama is a bend of land wrapped by a river on
 * the west, south and east, while the north rises into a walkable
 * mountain forest (2026-12-17: the north used to close with a stream
 * behind the forest, which read as being fenced in by water on all
 * four sides; now the ground climbs from the forest edge at z=-13.5
 * up a slope the player can walk, through the north forest to the
 * deep tree line at the top). The player stops at the bank or the
 * tree line (PLAY), the painted ground ends a little beyond it
 * (GROUND), water fills the west/south/east, and the mountain keeps
 * rising behind the tree line as forested backdrop.
 */
export const PLAY = { x0: -21.6, x1: 24.0, z0: -33.5, z1: 34.0 };

/**
 * The house (v0.6.0): south-facing front door, walkable interior
 * with a bed, a desk with a PC (net shop) and a bookshelf (the
 * recording zukan). The interior lives inside the same footprint;
 * entering/leaving is a context button at the door, and while
 * indoors the game clamps the player to `interior` and collides
 * only with the furniture.
 */
export const HOUSE = {
  cx: 19.5,
  cz: 21.5,
  hx: 3.2,
  hz: 2.5,
  /** Just outside the south door, on the spur path. */
  doorstep: { x: 19.5, z: 25.1 },
  /** Just inside the south door. */
  entry: { x: 19.5, z: 23.15 },
  interior: { x0: 16.75, x1: 22.25, z0: 19.45, z1: 23.55 },
  bed: { x: 17.45, z: 20.45 },
  /** Where the player stands after waking, beside the bed. */
  bedside: { x: 18.55, z: 20.45 },
  pc: { x: 21.2, z: 20.0 },
  zukan: { x: 22.05, z: 22.35 },
  /** Cardboard delivery box on the east edge of the door spur
   *  path (v0.6.3): right where the player steps out, clear of
   *  the flower bed east of the path (x >= 20.55) — at its old
   *  spot inside that bed it went unnoticed. Stays there,
   *  unopened, until the player opens it (v0.6.2). */
  deliveryBox: { x: 20.0, z: 25.35 },
};

export function isInHouse(x: number, z: number): boolean {
  return (
    x > HOUSE.cx - HOUSE.hx &&
    x < HOUSE.cx + HOUSE.hx &&
    z > HOUSE.cz - HOUSE.hz &&
    z < HOUSE.cz + HOUSE.hz
  );
}

/**
 * Wet ground the player can only enter with 長靴 (boots): the two
 * paddy plots (the levees between/around them stay walkable) and
 * the river shallows along the west, east and south banks. The
 * game pushes the player out of these rectangles while boots are
 * not owned; insects anchored there stay catchable from the edge.
 */
export const WET_AREAS: { x0: number; x1: number; z0: number; z1: number }[] = [
  { x0: -19.0, x1: -13.4, z0: 26.9, z1: 32.1 }, // paddy plot west
  { x0: -12.6, x1: -7.0, z0: 26.9, z1: 32.1 }, // paddy plot east
  { x0: -22.5, x1: -19.35, z0: -36, z1: 36.6 }, // west shallows
  { x0: 23.35, x1: 25.5, z0: -36, z1: 36.6 }, // east shallows
  { x0: -22.5, x1: 25.5, z0: 33.35, z1: 36.6 }, // south shallows
];

export function isWetArea(x: number, z: number): boolean {
  return WET_AREAS.some(
    (a) => x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1,
  );
}

/**
 * Wet habitat a waterside / paddy species may flee to (v0.6.1):
 * the paddy plots including their levees, and the damp west /
 * south bank strips their anchors draw from. Fleeing must stay
 * inside this ground — a コバネイナゴ that hops out onto dry
 * land can be caught bare-handed from the path, which erases
 * the boots' point. Landing on a levee or bank edge within net
 * reach from dry ground is still fine; leaving the wet habitat
 * altogether is what this fences off.
 */
export function isWetHabitat(zone: HabitatZone, x: number, z: number): boolean {
  if (zone === "paddy") {
    return x >= -19.4 && x <= -6.6 && z >= 26.5 && z <= 32.5;
  }
  if (zone === "waterside") {
    return (
      (x >= -21.6 && x <= -18.4 && z >= -13 && z <= 17) || // west bank
      (x >= -17 && x <= 11 && z >= 32.4 && z <= 34) // south bank
    );
  }
  return false;
}
const GROUND = { x0: -24.2, x1: 26.6, z0: -35.8, z1: 36.6 };

/**
 * Ground height at (x, z). Flat across the fields, garden and south
 * habitats; from the forest edge (z=-13.5) it climbs in three smooth
 * stages — the forest slope to the old forest row, the steeper
 * mountain-forest slope the player walks up to the tree line
 * (z=-33.2, about 4.7m up), then the backdrop mountain behind it.
 * A slight sideways undulation keeps the slope from reading as a
 * ramp. Everything that stands on the ground — player, insects,
 * trees, bushes, stones — takes its y from here.
 */
export function terrainHeight(x: number, z: number): number {
  const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  const foot = smooth((-13.5 - z) / 12.1);
  const slope = smooth((-25.6 - z) / 8.4);
  const deep = smooth((-33.2 - z) / 15);
  return (
    foot * 2.3 +
    slope * 2.4 +
    deep * 4.6 +
    Math.sin(x * 0.11) * 0.18 * foot +
    (Math.sin(x * 0.14 + 1.3) * 0.9 + Math.sin(x * 0.05) * 0.6) * deep
  );
}

/**
 * Height of the backdrop mountain mesh behind the tree line: the
 * terrain height, tapered down at its far west/east ends near the
 * seam so the ridge settles into the river valley instead of ending
 * in a floating cliff over the far banks.
 */
function mountainHeight(x: number, z: number): number {
  const side = Math.min(1, Math.max(0, (Math.abs(x - 1) - 25) / 14));
  const south = Math.min(1, Math.max(0, (GROUND.z0 - z) / 6));
  return terrainHeight(x, z) * (1 - side * (1 - south) * 0.92);
}

/** Trees an insect can sing from: forest edge, scattered, garden, field. */
export const TREE_SPOTS: { x: number; z: number; scale: number }[] = [
  { x: -18, z: -21.5, scale: 1.1 },
  { x: -8, z: -21.8, scale: 1.0 },
  { x: 2, z: -21.5, scale: 1.15 },
  { x: 12, z: -21.8, scale: 1.0 },
  { x: 20, z: -21.5, scale: 1.1 },
  { x: -20, z: 8, scale: 1.05 },
  { x: 19, z: -11, scale: 0.95 },
  { x: 22.5, z: 12.5, scale: 1.0 },
  { x: 14.5, z: 24.5, scale: 0.9 },
  { x: -13, z: -16.5, scale: 0.95 },
];

/**
 * Flat stones a burrowing cricket can sing from under. The player can
 * slide one aside (石をどける) when close; the dark disc beside each
 * stone is the burrow mouth the song comes from.
 */
export const FLIP_STONE_SPOTS: { x: number; z: number }[] = [
  { x: -2.6, z: -14 },
  { x: 2.7, z: -6 },
  { x: -2.8, z: 2 },
  { x: 2.6, z: 10 },
  { x: -3.0, z: 18 },
  { x: 6, z: 19.2 },
  { x: 12.5, z: 24.2 },
  { x: 11.8, z: 15.8 },
  { x: -8, z: 6 },
  { x: -14, z: -4 },
  { x: 12.3, z: -8 },
  { x: -4, z: -18.5 },
];

/**
 * A perch anchor: where an insect sits, with y = the height of the
 * surface its feet rest on. Leaf, hedge, bush, canopy and crop
 * anchors are drawn from the actual vegetation geometry buildWorld
 * placed (recorded in perchSurfaces), never from a bare rectangle:
 * a fixed perch height over a random point in a hedge-shaped area
 * left insects hovering beside or above the leaves whenever the
 * point fell outside a foliage blob (2026-12-16 player report).
 */
export interface Anchor {
  x: number;
  y: number;
  z: number;
  /** Facing the insect takes at this anchor (cicadas cling to a
   *  trunk head-up, back outward); random when omitted. */
  heading?: number;
  /** Index into TREE_SPOTS when the anchor is on a specific tree
   *  trunk (cicadas), so the game knows which tree an individual
   *  holds and can keep クマゼミ and アブラゼミ off the same one. */
  treeIndex?: number;
}

type PerchKind = "hedge" | "garden" | "thicket" | "tree" | "bamboo" | "crop" | "kudzu" | "broadleaf" | "rice";

interface PerchSurface {
  kind: PerchKind;
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  /** Tree spot key ("x,z") for canopy surfaces, so colonies can
   *  hold specific trees. */
  group?: string;
}

/** Foliage ellipsoids an insect can sit on, filled by buildWorld. */
const perchSurfaces: PerchSurface[] = [];

function pickSurface(
  kind: PerchKind,
  accept?: (s: PerchSurface) => boolean,
): PerchSurface | null {
  const pool = perchSurfaces.filter(
    (s) => s.kind === kind && (!accept || accept(s)),
  );
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)] as PerchSurface;
}

/**
 * Point on a foliage ellipsoid at about the species' perch height,
 * facing `angle` (radians, atan2(z, x) convention), pulled 8% into
 * the leaves so the feet sit in the foliage instead of tangent to
 * its silhouette.
 */
function surfacePoint(
  s: PerchSurface,
  targetY: number,
  angle: number,
): Anchor {
  const y = Math.min(
    s.cy + s.ry * 0.82,
    Math.max(s.cy - s.ry * 0.82, targetY),
  );
  const t = (y - s.cy) / s.ry;
  const horiz = Math.sqrt(Math.max(0.04, 1 - t * t)) * 0.92;
  return {
    x: s.cx + Math.cos(angle) * s.rx * horiz,
    y,
    z: s.cz + Math.sin(angle) * s.rz * horiz,
  };
}

/** Point near the top of a low mound / leaf cluster (crops, sasa). */
function topPoint(s: PerchSurface): Anchor {
  const angle = Math.random() * Math.PI * 2;
  const off = 0.2 + Math.random() * 0.3;
  const y =
    s.cy + s.ry * Math.sqrt(Math.max(0.1, 1 - off * off)) * 0.96;
  return {
    x: s.cx + Math.cos(angle) * s.rx * off,
    y,
    z: s.cz + Math.sin(angle) * s.rz * off,
  };
}

/** Hedge-face anchor: on the west or east face of a hedge segment. */
function hedgeAnchor(perch: number): Anchor | null {
  const s = pickSurface("hedge");
  if (!s) return null;
  const side = Math.random() < 0.5 ? Math.PI : 0;
  return surfacePoint(
    s,
    perch + terrainHeight(s.cx, s.cz),
    side + (Math.random() - 0.5) * 0.9,
  );
}

/** Garden-bush anchor (the bushes along the house fence). */
function gardenAnchor(perch: number): Anchor | null {
  const s = pickSurface("garden");
  if (!s) return null;
  return surfacePoint(
    s,
    perch + terrainHeight(s.cx, s.cz),
    Math.random() * Math.PI * 2,
  );
}

/** Canopy anchor on a recorded tree blob, on the side facing the
 *  middle of the map so the player can stand under it and shake. */
function treeSurfaceAnchor(
  perch: number,
  accept?: (s: PerchSurface) => boolean,
): Anchor | null {
  const s = pickSurface("tree", accept);
  if (!s) return null;
  const toward = Math.atan2(-s.cz, -s.cx);
  return surfacePoint(
    s,
    perch + terrainHeight(s.cx, s.cz),
    toward + (Math.random() - 0.5) * 1.1,
  );
}

/**
 * Trees each cicada holds, by species: ミンミンゼミ and ヒグラシ
 * keep to the shaded forest edge, ニイニイゼミ to the garden and
 * field trees where a low trunk is within reach, ツクツクボウシ
 * to scattered trees, アブラゼミ anywhere. Indices into TREE_SPOTS.
 */
const CICADA_TREES: Partial<Record<SpeciesId, number[]>> = {
  aburazemi: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  minmin: [0, 1, 2, 3, 9, 5],
  higurashi: [0, 1, 2, 3, 4, 9],
  tsukutsuku: [5, 6, 7, 8, 3, 4],
  niinii: [7, 8, 6, 5, 2],
  kumazemi: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
};

/**
 * Cicadas clump by grove, the way they do in a real park: each
 * stand of trees has its dominant species, and most individuals
 * gather where their kind already holds sway — ヒグラシ and
 * ミンミンゼミ in the shaded northwest forest, クマゼミ in the
 * northeast forest and the southeast garden trees, アブラゼミ
 * around the lone west tree and the northwest edge, ニイニイゼミ
 * on the garden trees, ツクツクボウシ on the scattered east trees.
 * The affinity is a weight, not a fence: every grove still gets
 * the odd visitor of another species ("ある程度固まる", not
 * exclusive), but クマゼミ and アブラゼミ — which rarely share a
 * tree in life — hold opposite ends of the satoyama, with only a
 * trace weight in each other's groves. The groves keep their
 * character across weeks, like the Orthoptera colonies below, so
 * learning which grove sings with which voice is part of finding
 * them. Fleeing and respawning draw from the same weights, so a
 * flushed cicada usually lands back among its own kind.
 */
const CICADA_GROVES: {
  name: string;
  trees: number[];
  affinity: Partial<Record<SpeciesId, number>>;
}[] = [
  {
    name: "北西の林",
    trees: [0, 9, 1],
    affinity: { higurashi: 3.2, minmin: 2.6, aburazemi: 1.1, kumazemi: 0.12 },
  },
  {
    name: "北東の林",
    trees: [2, 3, 4],
    affinity: {
      kumazemi: 3.2,
      minmin: 2.0,
      higurashi: 1.1,
      tsukutsuku: 1.1,
      niinii: 0.5,
      aburazemi: 0.1,
    },
  },
  {
    name: "西の木立",
    trees: [5],
    affinity: {
      aburazemi: 3.2,
      tsukutsuku: 1.4,
      niinii: 1.4,
      minmin: 0.7,
      kumazemi: 0.1,
    },
  },
  {
    name: "東の木立",
    trees: [6],
    affinity: { tsukutsuku: 2.6, niinii: 2.0, kumazemi: 1.1, aburazemi: 0.7 },
  },
  {
    name: "南東の庭木",
    trees: [7, 8],
    affinity: { niinii: 3.2, kumazemi: 2.4, tsukutsuku: 1.4, aburazemi: 0.35 },
  },
];

/** How strongly a cicada species is drawn to one tree: its grove's
 *  affinity for the species. A species in the tree pool but with
 *  no affinity listed is an occasional visitor, never excluded. */
function groveAffinity(speciesId: SpeciesId, treeIndex: number): number {
  for (const grove of CICADA_GROVES) {
    if (grove.trees.includes(treeIndex)) {
      return grove.affinity[speciesId] ?? 0.25;
    }
  }
  return 0.25;
}

/**
 * Anchor on a tree trunk's surface (cicadas): a height rolled in
 * the species' perch range — some individuals within net reach,
 * others above it — on the side facing the middle of the map so
 * the player can stand in front of the trunk and look up. The
 * trunk is a tapered cylinder (radius 0.26*scale at the ground,
 * 0.16*scale at 3.0*scale up); the body sits just off its surface.
 */
function trunkAnchor(species: Species): Anchor {
  const pool = (CICADA_TREES[species.id] ?? [0]).filter(
    (i) => TREE_SPOTS[i] !== undefined,
  );
  // Weighted by grove affinity: the tree is drawn from the
  // species' own groves most of the time, so each stand of trees
  // ends up dominated by its resident species (see CICADA_GROVES).
  const weights = pool.map((i) => groveAffinity(species.id, i));
  let roll = Math.random() * weights.reduce((sum, w) => sum + w, 0);
  let treeIndex = pool[pool.length - 1] ?? 0;
  for (let k = 0; k < pool.length; k++) {
    roll -= weights[k] ?? 0;
    if (roll <= 0) {
      treeIndex = pool[k] ?? treeIndex;
      break;
    }
  }
  const tree = TREE_SPOTS[treeIndex] ?? TREE_SPOTS[0];
  if (!tree) return { x: -18, y: species.perch, z: -20.2 };
  const lo = species.perchMin ?? species.perch;
  const hi = species.perchMax ?? species.perch;
  // Perch heights are above the local ground, which climbs the
  // mountain slope under the north forest trees.
  const relY = lo + Math.random() * (hi - lo);
  const y = terrainHeight(tree.x, tree.z) + relY;
  const toward = Math.atan2(-tree.z, -tree.x);
  const angle = toward + (Math.random() - 0.5) * 1.5;
  const trunkR =
    (0.26 - 0.1 * Math.min(1, relY / (3.0 * tree.scale))) * tree.scale + 0.04;
  return {
    x: tree.x + Math.cos(angle) * trunkR,
    y,
    z: tree.z + Math.sin(angle) * trunkR,
    // Head-up on the trunk: with the model's pitch (game.ts) the
    // heading that puts its back facing outward, away from the bark.
    heading: Math.atan2(Math.cos(angle), Math.sin(angle)) + Math.PI,
    treeIndex,
  };
}

/** Random anchor point inside a habitat zone, away from the path
 *  center. `perch` is the species' nominal sitting height; the
 *  returned y is the real surface height under its feet. */
export function randomAnchor(zone: HabitatZone, perch = 0.8): Anchor {
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  // Anchor at a height above the local ground (the north habitats
  // sit on the mountain slope, so y is never a bare constant).
  const at = (x: number, aboveGround: number, z: number): Anchor => ({
    x,
    y: terrainHeight(x, z) + aboveGround,
    z,
  });
  switch (zone) {
    case "grass":
      // Low in the grass tufts, not at the nominal perch height.
      return at(rnd(-20, -6), 0.05, rnd(-13, 18));
    case "waterside":
      // Damp grass along the west and south banks.
      return Math.random() < 0.65
        ? at(rnd(-21.2, -18.6), 0.05, rnd(-12, 16))
        : at(rnd(-16, 10), 0.05, rnd(32.6, 33.6));
    case "thicket": {
      const s = pickSurface("thicket");
      if (s)
        return surfacePoint(
          s,
          perch + terrainHeight(s.cx, s.cz),
          Math.random() * Math.PI * 2,
        );
      return at(rnd(-20, -12), perch, rnd(-24, -15));
    }
    case "hedge":
      return hedgeAnchor(perch) ?? at(7.8, perch, rnd(-11, 11));
    case "leaf":
      // On the hedge leaves or the garden bushes — the actual
      // foliage, not the rectangle the bushes happen to stand in.
      if (Math.random() < 0.6) {
        return hedgeAnchor(perch) ?? at(7.8, perch, rnd(-11, 11));
      }
      return gardenAnchor(perch) ?? hedgeAnchor(perch) ?? at(13.5, perch, 15);
    case "shade":
      // Forest floor on the mountain slope, or the garden shade.
      return Math.random() < 0.65
        ? at(rnd(-9, 22), 0.02, rnd(-25, -19.5))
        : at(rnd(14, 23), 0.02, rnd(12.5, 15));
    case "ground":
      return Math.random() < 0.55
        ? at((Math.random() < 0.5 ? -1 : 1) * rnd(2.0, 3.2), 0.02, rnd(-17, 24))
        : at(rnd(12, 23), 0.02, rnd(17, 24));
    case "bamboo": {
      // On a low sasa leaf cluster in the grove.
      const s = pickSurface("bamboo");
      if (s) return topPoint(s);
      return at(rnd(-20.4, -15.2), perch, rnd(13.5, 21.5));
    }
    case "field": {
      if (perch < 0.3) {
        // Ground singer between the crop rows.
        const row = Math.floor(rnd(0, 9));
        return at(13.45 + row * 1.15, 0.02, rnd(-11, 9.5));
      }
      const s = pickSurface("crop");
      if (s) return topPoint(s);
      return at(rnd(13, 22.5), perch, rnd(-11, 9.5));
    }
    case "stone": {
      const spot = FLIP_STONE_SPOTS[
        Math.floor(Math.random() * FLIP_STONE_SPOTS.length)
      ] as { x: number; z: number };
      // At the burrow mouth beside the stone, hidden under its edge.
      return at(spot.x + 0.35, 0.02, spot.z + 0.15);
    }
    case "tree":
      return (
        treeSurfaceAnchor(perch) ?? at(-18, perch, -20.2)
      );
    case "riverbank":
      // South riverbank: low grass and bare patches （トノサマバッタ）.
      return at(rnd(-5, 10), 0.05, rnd(27, 33.2));
    case "shortgrass":
      // Southeast short grass, plus the east field margin
      // （クルマバッタモドキ）.
      return Math.random() < 0.8
        ? at(rnd(11, 23), 0.05, rnd(26.5, 30.8))
        : at(rnd(10.8, 12.2), 0.05, rnd(-11, 10));
    case "paddy": {
      // Rice tops and the levees between plots （コバネイナゴ）.
      if (Math.random() < 0.55) {
        const surf = pickSurface("rice");
        if (surf) return topPoint(surf);
      }
      const levee = Math.random();
      if (levee < 0.4) return at(rnd(-19, -7), 0.14, 29.5 + rnd(-0.25, 0.25));
      if (levee < 0.7) return at(-13 + rnd(-0.25, 0.25), 0.14, rnd(27, 32));
      return at(
        rnd(-19, -7),
        0.14,
        (Math.random() < 0.5 ? 26.8 : 32.2) + rnd(-0.25, 0.25),
      );
    }
    case "broadleaf": {
      // On a broadleaf plant's leaves （オンブバッタ）.
      const surf = pickSurface("broadleaf");
      if (surf) return topPoint(surf);
      return gardenAnchor(perch) ?? at(13.5, perch, 15);
    }
    case "bare":
      // Gravelly bare ground by the south bank, and the dirt path
      // （イボバッタ）.
      return Math.random() < 0.75
        ? at(rnd(14, 22.5), 0.03, rnd(31, 33.6))
        : at((Math.random() < 0.5 ? -1 : 1) * rnd(1.6, 3.0), 0.03, rnd(-16, 30));
    case "dryground":
      // Dry ground surface and dead grass: the strip south of the
      // garden/grassland and the path edges （ヒシバッタ）.
      return Math.random() < 0.6
        ? at(rnd(-4, 11), 0.03, rnd(24, 27.2))
        : at((Math.random() < 0.5 ? -1 : 1) * rnd(1.6, 3.2), 0.03, rnd(-14, 30));
    case "kudzu": {
      // On a kudzu mound at the forest edge （ツチイナゴ）.
      const surf = pickSurface("kudzu");
      if (surf)
        return surfacePoint(
          surf,
          perch + terrainHeight(surf.cx, surf.cz),
          Math.random() * Math.PI * 2,
        );
      return at(rnd(-16, 14), perch, rnd(-19.5, -17.8));
    }
    case "trunk": {
      // Generic trunk point (anchorFor rolls the species' own
      // height range and tree pool; this is the fallback).
      const treeIndex = Math.floor(Math.random() * TREE_SPOTS.length);
      const tree = TREE_SPOTS[treeIndex] ?? TREE_SPOTS[0];
      if (!tree) return { x: -18, y: perch, z: -20.2 };
      const angle = Math.atan2(-tree.z, -tree.x);
      return {
        x: tree.x + Math.cos(angle) * 0.28,
        y: terrainHeight(tree.x, tree.z) + perch,
        z: tree.z + Math.sin(angle) * 0.28,
        heading: Math.atan2(Math.cos(angle), Math.sin(angle)) + Math.PI,
        treeIndex,
      };
    }
  }
}

/**
 * Habitat-choosy species do not spread over their whole zone: like
 * real colonies they hold one suitable patch and are absent
 * elsewhere, so knowing "the place" is part of finding them. The
 * patch is fixed for this satoyama (a colony persists across weeks),
 * and respawns / perch-to-perch flights stay inside it.
 */
const COLONIES: Partial<
  Record<SpeciesId, { x: number; z: number; spreadX: number; spreadZ: number }>
> = {
  // One good stretch of the west grassland, not the whole field.
  kirigirisu: { x: -15.5, z: -7, spreadX: 3, spreadZ: 3.5 },
  // The east thicket only; the west thicket stays quiet of them.
  // On the thicket's field-side edge, not the far northeast corner:
  // at (18, -19.5) the chorus never reached the path or the field
  // loudly enough to be noticed (2026-12-16 player report).
  kutsuwamushi: { x: 16.5, z: -18, spreadX: 2.8, spreadZ: 2 },
  // One damp stretch of the west bank.
  kusakiri: { x: -19.9, z: 5, spreadX: 0.9, spreadZ: 3 },
  // Garden bushes by the house, not the hedge: カネタタキ holds the
  // garden trees while クサヒバリ takes the hedge interior, so the
  // two small hedge singers separate by place as well as voice.
  kanetataki: { x: 17, z: 15.1, spreadX: 4, spreadZ: 0.7 },
  // The mown south lawn in front of the south-facing door,
  // apart from クチナガコオロギ's dry patch.
  shibasuzu: { x: 14.5, z: 24.8, spreadX: 2.5, spreadZ: 1.0 },
  // Northwest forest floor leaf litter.
  moriokame: { x: -14, z: -20.5, spreadX: 3, spreadZ: 1.2 },
  // Damp low grass on the south stretch of the west bank, below
  // the クサキリ colony, so the three Conocephalus separate by place.
  usuiro: { x: -19.9, z: 11, spreadX: 0.9, spreadZ: 3 },
  // Dry short grass at the garden's east edge, near the house.
  kuchinaga: { x: 20.5, z: 18.5, spreadX: 2, spreadZ: 1.5 },
};

/** Trees the ハヤシノウマオイ colony holds: the northwest forest edge. */
const HAYASHI_TREES = [TREE_SPOTS[0], TREE_SPOTS[9], TREE_SPOTS[1]].filter(
  (s): s is (typeof TREE_SPOTS)[number] => s !== undefined,
);

/** Anchor for one individual of a species: its colony patch if it has
 *  one, otherwise anywhere in its habitat zone. Colony species that
 *  sit in foliage draw from the actual bushes / canopy of their
 *  patch, so their feet rest on leaves, not on the patch rectangle. */
export function anchorFor(species: Species): Anchor {
  if (species.zone === "trunk") return trunkAnchor(species);
  if (species.id === "hayashi") {
    const keys = new Set(HAYASHI_TREES.map((s) => `${s.x},${s.z}`));
    const anchor = treeSurfaceAnchor(
      species.perch,
      (s) => s.group !== undefined && keys.has(s.group),
    );
    if (anchor) return anchor;
  }
  if (species.id === "kutsuwamushi") {
    // East thicket bushes near the colony patch.
    const colony = COLONIES.kutsuwamushi;
    const s =
      pickSurface(
        "thicket",
        (b) =>
          colony !== undefined &&
          Math.hypot(b.cx - colony.x, b.cz - colony.z) < 6,
      ) ?? pickSurface("thicket", (b) => b.cx > 12);
    if (s)
      return surfacePoint(
        s,
        species.perch + terrainHeight(s.cx, s.cz),
        Math.random() * Math.PI * 2,
      );
  }
  if (species.id === "kanetataki") {
    const anchor = gardenAnchor(species.perch);
    if (anchor) return anchor;
  }
  const colony = COLONIES[species.id];
  if (colony) {
    // Triangular jitter: denser toward the patch center. These are
    // the ground / grass colonies; y is the ground contact height.
    const jitter = (spread: number) =>
      ((Math.random() + Math.random()) / 2 - 0.5) * 2 * spread;
    const cx = colony.x + jitter(colony.spreadX);
    const cz = colony.z + jitter(colony.spreadZ);
    return {
      x: cx,
      y:
        terrainHeight(cx, cz) +
        (species.zone === "grass" || species.zone === "waterside"
          ? 0.05
          : 0.02),
      z: cz,
    };
  }
  return randomAnchor(species.zone, species.perch);
}

/**
 * Night resting anchor for the silent grasshoppers: after dark they
 * climb onto plants and sit still, findable in the headlamp beam.
 * Each species rests near its own daytime habitat — コバネイナゴ on
 * the rice, ツチイナゴ on the kudzu, オンブバッタ on broadleaf
 * leaves, the ground species on nearby low plants and hedge faces.
 */
export function nightAnchorFor(species: Species): Anchor {
  const kinds: PerchKind[] =
    species.id === "kobane"
      ? ["rice"]
      : species.id === "tsuchi"
        ? ["kudzu", "broadleaf"]
        : species.id === "onbu"
          ? ["broadleaf", "garden", "hedge"]
          : species.id === "hishi"
            ? ["broadleaf", "rice"]
            : species.id === "tonosama"
              ? ["broadleaf", "rice", "hedge"]
              : ["broadleaf", "hedge", "garden"];
  for (const kind of kinds) {
    const surf = pickSurface(kind);
    if (!surf) continue;
    if (kind === "hedge" || kind === "garden" || kind === "kudzu") {
      return surfacePoint(
        surf,
        0.7 + terrainHeight(surf.cx, surf.cz),
        Math.random() * Math.PI * 2,
      );
    }
    return topPoint(surf);
  }
  return randomAnchor(species.zone, species.perch);
}

/**
 * The painted ground: one canvas texture over the whole map.
 * Zones (meadow, crop field, garden, paddy, short grass, bare
 * gravel, dry strip, paths, banks) keep their old footprints —
 * habitats and colliders are unchanged — but every boundary is
 * feathered over ~0.5-1.5m and every surface gets fine, low-
 * contrast grain instead of hard-edged rects and chunky speckle.
 * The old 1024x1024 canvas stretched over a 50.8x72.4m map made
 * each 3px speckle a 15x21cm rectangle; the bare gravel south of
 * the house read as a beige foot-massage mat. The canvas now
 * matches the map's aspect (~20px/m both ways) and the gravel is
 * grey-tan with thousands of pebble-sized grains, so it reads as
 * the riverbank bare ground （イボバッタ's place) it is. Grain
 * stays muted everywhere so ground insects still stand out.
 */
function groundTexture(): THREE.CanvasTexture {
  const sizeX = 1024;
  const sizeZ = 1458;
  const canvas = document.createElement("canvas");
  canvas.width = sizeX;
  canvas.height = sizeZ;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const rand = seededRandom(20261223);
  const px = (x: number) => ((x - GROUND.x0) / (GROUND.x1 - GROUND.x0)) * sizeX;
  const pz = (z: number) => ((z - GROUND.z0) / (GROUND.z1 - GROUND.z0)) * sizeZ;
  const sx = sizeX / (GROUND.x1 - GROUND.x0); // px per metre, x
  const sz = sizeZ / (GROUND.z1 - GROUND.z0); // px per metre, z

  type RGBA = readonly [number, number, number, number];
  const css = (c: RGBA, alpha = c[3]) =>
    `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  const smooth = (t: number) => t * t * (3 - 2 * t);

  const roundedRectPath = (
    x0: number, z0: number, x1: number, z1: number, r: number,
  ) => {
    const a = px(x0), b = pz(z0), w = px(x1) - a, h = pz(z1) - b;
    const rr = Math.max(0, Math.min(r * sx, w / 2, h / 2));
    g.beginPath();
    g.moveTo(a + rr, b);
    g.lineTo(a + w - rr, b);
    g.arcTo(a + w, b, a + w, b + rr, rr);
    g.lineTo(a + w, b + h - rr);
    g.arcTo(a + w, b + h, a + w - rr, b + h, rr);
    g.lineTo(a + rr, b + h);
    g.arcTo(a, b + h, a, b + h - rr, rr);
    g.lineTo(a, b + rr);
    g.arcTo(a, b, a + rr, b, rr);
    g.closePath();
  };

  /**
   * A zone rect whose alpha ramps smoothly from 0 half a feather
   * outside the boundary to full half a feather inside it, drawn
   * as nested rounded rects. No more ruler-straight colour cuts.
   */
  const softRect = (
    x0: number, z0: number, x1: number, z1: number,
    color: RGBA, feather = 0.9,
  ) => {
    const steps = 14;
    let prev = 0;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1); // 0 = outermost layer
      const d = feather / 2 - t * feather; // expansion beyond the rect
      const target = color[3] * smooth(t);
      const delta = (target - prev) / Math.max(0.0001, 1 - prev);
      prev = target;
      if (delta <= 0.001) continue;
      g.fillStyle = css(color, delta);
      roundedRectPath(
        x0 - d, z0 - d, x1 + d, z1 + d,
        Math.max(0.25, feather * 0.9 - d),
      );
      g.fill();
    }
  };

  /** One soft radial blotch (metre radius), fading to nothing. */
  const blob = (x: number, z: number, r: number, color: RGBA) => {
    const grad = g.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), r * sx);
    grad.addColorStop(0, css(color));
    grad.addColorStop(1, css(color, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(px(x), pz(z), r * sx, r * sz, 0, 0, Math.PI * 2);
    g.fill();
  };

  /** Scattered soft blotches inside a rect: large-scale mottling. */
  const mottle = (
    x0: number, z0: number, x1: number, z1: number,
    count: number, rMin: number, rMax: number, colors: readonly RGBA[],
  ) => {
    for (let i = 0; i < count; i++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      const r = rMin + rand() * (rMax - rMin);
      blob(x, z, r, colors[Math.floor(rand() * colors.length)]!);
    }
  };

  /**
   * Fine grain: tiny low-contrast ellipses (sizes in metres).
   * This is the texture a surface is read by at walking distance;
   * keep alpha low so it never swallows a ground insect.
   */
  const speckle = (
    x0: number, z0: number, x1: number, z1: number,
    count: number, rMin: number, rMax: number,
    colors: readonly RGBA[], alphaMin: number, alphaMax: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      const r = rMin + rand() * (rMax - rMin);
      const c = colors[Math.floor(rand() * colors.length)]!;
      g.fillStyle = css(c, alphaMin + rand() * (alphaMax - alphaMin));
      g.beginPath();
      g.ellipse(
        px(x), pz(z), r * sx, r * sz * (0.55 + rand() * 0.5),
        rand() * Math.PI, 0, Math.PI * 2,
      );
      g.fill();
    }
  };

  /** Short straw-like strokes (dry grass, leaf litter, soil clods). */
  const strokes = (
    x0: number, z0: number, x1: number, z1: number,
    count: number, lenMin: number, lenMax: number,
    colors: readonly RGBA[], alpha: number,
  ) => {
    g.lineWidth = Math.max(1, 0.035 * sx);
    g.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      const a = rand() * Math.PI * 2;
      const len = lenMin + rand() * (lenMax - lenMin);
      const c = colors[Math.floor(rand() * colors.length)]!;
      g.strokeStyle = css(c, alpha * (0.6 + rand() * 0.7));
      g.beginPath();
      g.moveTo(px(x), pz(z));
      g.lineTo(px(x + Math.cos(a) * len), pz(z + Math.sin(a) * len));
      g.stroke();
    }
  };

  /** A dirt path as layered strokes: worn centre, feathered edges. */
  const path = (
    points: readonly (readonly [number, number])[],
    width: number, color: RGBA, feather = 0.55,
  ) => {
    const steps = 10;
    let prev = 0;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const target = color[3] * smooth(t);
      const delta = (target - prev) / Math.max(0.0001, 1 - prev);
      prev = target;
      if (delta <= 0.001) continue;
      g.strokeStyle = css(color, delta);
      g.lineWidth = (width + feather - t * feather * 2) * sx;
      g.beginPath();
      points.forEach(([x, z], j) => {
        if (j === 0) g.moveTo(px(x), pz(z));
        else g.lineTo(px(x), pz(z));
      });
      g.stroke();
    }
  };

  // Base meadow, with broad tonal drift instead of hard circles.
  g.fillStyle = "#5d7d3c";
  g.fillRect(0, 0, sizeX, sizeZ);
  mottle(GROUND.x0, GROUND.z0, GROUND.x1, GROUND.z1, 420, 1.2, 3.6, [
    [72, 102, 44, 0.16], [122, 152, 78, 0.14], [88, 118, 52, 0.15],
  ]);
  // West grass field, lighter and yellower (late-summer susuki tones)
  softRect(-22, -15, -4, 22, [133, 158, 80, 0.5], 2.2);
  mottle(-21, -14, -5, 21, 130, 0.8, 2.4, [
    [150, 168, 88, 0.16], [112, 140, 66, 0.16],
  ]);
  // Bamboo grove floor, southwest
  softRect(-21.5, 12.5, -14, 22.5, [56, 84, 44, 0.75], 1.4);
  strokes(-21, 13, -14.5, 22, 500, 0.15, 0.4, [
    [120, 104, 62, 1], [74, 96, 52, 1], [96, 84, 50, 1],
  ], 0.3);
  // Forest floor, north band, and thicket ground up the slope
  softRect(GROUND.x0, GROUND.z0, GROUND.x1, -18, [52, 72, 40, 0.8], 2.4);
  softRect(-22, GROUND.z0, -11, -13, [62, 88, 44, 0.65], 1.8);
  softRect(13, GROUND.z0, 25, -13, [62, 88, 44, 0.65], 1.8);
  // Mountain forest floor deepens toward the tree line: dark leaf
  // litter under the canopy, so the slope reads as 山林 from above.
  const litter = g.createLinearGradient(0, pz(-18), 0, pz(GROUND.z0));
  litter.addColorStop(0, "rgba(58,66,38,0)");
  litter.addColorStop(1, "rgba(44,52,32,0.9)");
  g.fillStyle = litter;
  g.fillRect(0, pz(GROUND.z0), sizeX, pz(-18) - pz(GROUND.z0));
  strokes(GROUND.x0, GROUND.z0, GROUND.x1, GROUND.z0 + 20, 1600, 0.1, 0.3, [
    [96, 78, 46, 1], [70, 92, 50, 1], [80, 66, 42, 1],
  ], 0.32);

  // Crop field east of the hedge: tilled soil. The ridges
  // themselves are low 3D mounds (built with the crops below,
  // rows at x = 12.9 + 1.15k); the texture only shades the
  // furrows between them — dark in the trough, pale dry soil
  // on the ridge shoulders — and paints the two cross paths
  // that split the field into three plots. The old green row
  // stripes are gone: the crops themselves are the green now.
  softRect(12, -13, 23.5, 11, [116, 92, 60, 0.88], 0.7);
  mottle(12.2, -12.8, 23.3, 10.8, 90, 0.7, 1.8, [
    [128, 102, 68, 0.2], [100, 78, 52, 0.2],
  ]);
  for (let x = 12.9; x < 23.4; x += 1.15) {
    const grad = g.createLinearGradient(px(x - 0.575), 0, px(x + 0.575), 0);
    grad.addColorStop(0, "rgba(70,52,34,0.55)");
    grad.addColorStop(0.3, "rgba(122,96,64,0.18)");
    grad.addColorStop(0.5, "rgba(152,122,84,0.32)");
    grad.addColorStop(0.7, "rgba(122,96,64,0.18)");
    grad.addColorStop(1, "rgba(70,52,34,0.55)");
    g.fillStyle = grad;
    g.fillRect(px(x - 0.575), pz(-12.9), px(x + 0.575) - px(x - 0.575), pz(10.9) - pz(-12.9));
  }
  speckle(12.1, -12.9, 23.4, 10.9, 2600, 0.03, 0.08, [
    [88, 68, 44, 1], [140, 114, 78, 1], [104, 84, 56, 1],
  ], 0.18, 0.4);
  // Cross paths between the three crop plots (cabbage /
  // komatsuna / daikon greens), worn pale where feet pass.
  path([[12.1, -4.5], [23.4, -4.5]], 0.55, [152, 124, 86, 0.75], 0.3);
  path([[12.1, 3.4], [23.4, 3.4]], 0.55, [152, 124, 86, 0.75], 0.3);
  // Garden soil, southeast, under the lawn painted next
  softRect(11, 13, 25, 27, [122, 96, 66, 0.7], 1.1);
  speckle(11.2, 13.2, 24.8, 26.8, 1400, 0.03, 0.08, [
    [96, 74, 48, 1], [146, 118, 82, 1],
  ], 0.16, 0.36);
  // Mown lawn in the front and side garden: a maintained green
  // base under the low lawn tufts, with faint mowing stripes.
  // The flower beds stay soil, and the dirt path painted below
  // crosses the side garden to the west-facing door.
  softRect(11.25, 13.35, 23.65, 18.95, [92, 138, 66, 0.88], 0.55);
  softRect(11.25, 24.15, 23.65, 25.85, [96, 140, 68, 0.82], 0.55);
  mottle(11.4, 13.5, 23.5, 18.8, 60, 0.5, 1.4, [
    [104, 150, 74, 0.16], [80, 126, 58, 0.16],
  ]);
  for (let x = 11.25; x < 23.65; x += 1.55) {
    for (const [z0, z1] of [[13.35, 18.95], [24.15, 25.85]] as const) {
      const grad = g.createLinearGradient(px(x), 0, px(x + 0.78), 0);
      grad.addColorStop(0, "rgba(255,255,220,0)");
      grad.addColorStop(0.5, "rgba(255,255,220,0.07)");
      grad.addColorStop(1, "rgba(255,255,220,0)");
      g.fillStyle = grad;
      g.fillRect(px(x), pz(z0), px(x + 0.78) - px(x), pz(z1) - pz(z0));
    }
  }
  // Flower beds: soil with a soft rim, mulchy grain
  for (const [x0, z0, x1, z1] of [
    [12.35, 14.05, 17.15, 16.55],
    [21.35, 14.05, 23.65, 16.55],
    [16.8, 24.3, 18.45, 25.7],
    [20.55, 24.3, 22.4, 25.7],
  ] as const) {
    softRect(x0, z0, x1, z1, [112, 86, 58, 0.85], 0.3);
    speckle(x0, z0, x1, z1, 320, 0.03, 0.07, [
      [84, 62, 40, 1], [138, 110, 76, 1],
    ], 0.2, 0.42);
  }

  // River banks: pale sand/gravel easing into a dark wet edge at the
  // waterline, on the west, south and east. The rivers end at the
  // mountain foot; north is slope and forest floor all the way up.
  const bank = (
    x0: number, z0: number, x1: number, z1: number,
    grad: CanvasGradient,
  ) => {
    g.fillStyle = grad;
    g.fillRect(px(x0), pz(z0), px(x1) - px(x0), pz(z1) - pz(z0));
  };
  let grad = g.createLinearGradient(px(-19.5), 0, px(GROUND.x0), 0);
  grad.addColorStop(0, "rgba(168,152,104,0)");
  grad.addColorStop(0.55, "rgba(178,160,110,0.85)");
  grad.addColorStop(0.85, "rgba(140,124,88,0.95)");
  grad.addColorStop(1, "rgba(92,88,66,1)");
  bank(GROUND.x0, -19, -19.5, GROUND.z1, grad);
  grad = g.createLinearGradient(px(22), 0, px(GROUND.x1), 0);
  grad.addColorStop(0, "rgba(168,152,104,0)");
  grad.addColorStop(0.55, "rgba(178,160,110,0.85)");
  grad.addColorStop(0.85, "rgba(140,124,88,0.95)");
  grad.addColorStop(1, "rgba(92,88,66,1)");
  bank(22, -19, GROUND.x1, GROUND.z1, grad);
  grad = g.createLinearGradient(0, pz(33.2), 0, pz(GROUND.z1));
  grad.addColorStop(0, "rgba(168,152,104,0)");
  grad.addColorStop(0.55, "rgba(178,160,110,0.85)");
  grad.addColorStop(0.85, "rgba(140,124,88,0.95)");
  grad.addColorStop(1, "rgba(92,88,66,1)");
  bank(GROUND.x0, 33.2, GROUND.x1, GROUND.z1, grad);
  // Bank grain: fine sand and small stones, low contrast
  speckle(GROUND.x0, -19, -19.8, GROUND.z1, 2600, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.16, 0.38);
  speckle(22.3, -19, GROUND.x1, GROUND.z1, 2600, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.16, 0.38);
  speckle(GROUND.x0, 33.4, GROUND.x1, GROUND.z1, 2600, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.16, 0.38);

  // Silent-grasshopper habitats in the southern extension, painted
  // after the banks so their ground reads clearly: paddy mud
  // southwest, riverbank low grass center, short grass southeast,
  // bare gravel by the bank, dry ground strip north of them.
  // Paddy: wet mud with standing-water sheen and grassy levees
  // around the two plots, so it reads as 田んぼ from above.
  softRect(-19.4, 26.6, -6.6, 32.4, [74, 96, 74, 0.92], 0.9);
  mottle(-19.2, 26.8, -6.8, 32.2, 110, 0.5, 1.5, [
    [96, 118, 104, 0.3], [62, 84, 66, 0.3], [116, 134, 116, 0.22],
  ]);
  speckle(-19.2, 26.8, -6.8, 32.2, 1500, 0.03, 0.08, [
    [58, 76, 60, 1], [104, 124, 104, 1],
  ], 0.14, 0.32);
  const levee: RGBA = [128, 142, 84, 0.85];
  path([[-19.2, 26.85], [-6.8, 26.85]], 0.42, levee, 0.35);
  path([[-19.2, 32.15], [-6.8, 32.15]], 0.42, levee, 0.35);
  path([[-19.15, 26.85], [-19.15, 32.15]], 0.42, levee, 0.35);
  path([[-13.0, 26.85], [-13.0, 32.15]], 0.42, levee, 0.35);
  path([[-6.85, 26.85], [-6.85, 32.15]], 0.42, levee, 0.35);
  // Riverbank low grass with worn sandy patches
  softRect(-5.5, 26.6, 10.5, 33.8, [140, 162, 84, 0.62], 1.6);
  mottle(-5, 27, 10, 33.4, 130, 0.5, 1.6, [
    [156, 174, 92, 0.2], [120, 146, 72, 0.2], [178, 160, 110, 0.18],
  ]);
  speckle(-5, 27, 10, 33.4, 1600, 0.03, 0.08, [
    [110, 134, 64, 1], [168, 186, 104, 1], [178, 160, 110, 1],
  ], 0.14, 0.32);
  // Southeast short grass: dry yellow-green, patchy
  softRect(10.8, 26.2, 23.4, 31.0, [150, 164, 88, 0.68], 1.5);
  mottle(11.2, 26.6, 23, 30.7, 110, 0.5, 1.5, [
    [164, 176, 96, 0.2], [132, 150, 76, 0.2], [172, 164, 104, 0.16],
  ]);
  speckle(11.2, 26.6, 23, 30.7, 1800, 0.03, 0.08, [
    [120, 140, 68, 1], [180, 192, 112, 1],
  ], 0.14, 0.3);
  // Bare gravel by the south bank （イボバッタ's ground): grey-tan
  // riverbank shingle, not beige matting. Broad sand/grey drift,
  // thousands of pebble-sized grains, a sparse scatter of larger
  // stones, and dry-grass tint creeping in from the short-grass
  // edge so the boundary is a gradient, not a line. Real pebble
  // instances are scattered over it in buildWorld.
  softRect(13.6, 30.8, 23.2, 34.0, [166, 154, 130, 0.95], 1.3);
  mottle(13.8, 31, 23, 33.9, 90, 0.6, 1.8, [
    [178, 166, 140, 0.22], [150, 142, 120, 0.22], [162, 150, 124, 0.2],
  ]);
  speckle(13.7, 30.9, 23.1, 34.0, 6500, 0.025, 0.065, [
    [138, 130, 112, 1], [188, 176, 150, 1], [158, 146, 122, 1],
    [120, 114, 100, 1], [200, 188, 162, 1],
  ], 0.2, 0.45);
  speckle(13.8, 31, 23, 33.9, 420, 0.07, 0.13, [
    [132, 124, 108, 1], [182, 170, 146, 1], [150, 140, 118, 1],
  ], 0.3, 0.55);
  mottle(13.8, 30.5, 23, 31.8, 46, 0.4, 1.1, [
    [150, 162, 92, 0.2], [168, 164, 104, 0.18],
  ]);
  strokes(13.9, 30.7, 22.9, 32.4, 260, 0.12, 0.3, [
    [168, 158, 102, 1], [140, 150, 88, 1],
  ], 0.3);
  // Dry ground strip （ヒシバッタ): parched grass and dead thatch
  softRect(-4.5, 23.8, 11, 26.8, [168, 152, 96, 0.52], 1.4);
  mottle(-4, 24.1, 10.5, 26.5, 80, 0.5, 1.5, [
    [180, 164, 104, 0.2], [148, 148, 88, 0.2], [130, 146, 80, 0.18],
  ]);
  strokes(-4.2, 24, 10.8, 26.6, 900, 0.12, 0.32, [
    [190, 172, 110, 1], [156, 152, 92, 1], [128, 142, 80, 1],
  ], 0.34);

  // Dirt paths, painted last over the habitats: south bank up the
  // mountain slope into the forest, branch east along the
  // front-garden fence, then a spur north through the gate to the
  // south-facing door (v0.6.0). The centreline wanders a touch and
  // the edges feather into the grass; a paler worn strip runs
  // down the middle.
  const mainPath: [number, number][] = [];
  for (let z = -33; z <= 34.4; z += 4.2) {
    mainPath.push([Math.sin(z * 0.32) * 0.16, z]);
  }
  const dirt: RGBA = [169, 138, 95, 0.96];
  path(mainPath, 2.5, dirt, 0.6);
  path([[0, 26.6], [9.5, 26.55], [19.5, 26.6]], 1.4, dirt, 0.5);
  path([[19.5, 27.1], [19.5, 24.2]], 1.6, dirt, 0.45);
  const worn: RGBA = [188, 160, 116, 0.5];
  path(mainPath, 1.15, worn, 0.7);
  path([[0, 26.6], [19.5, 26.6]], 0.65, worn, 0.55);
  path([[19.5, 27.1], [19.5, 24.2]], 0.75, worn, 0.5);
  speckle(-1.3, -33, 1.3, 34.4, 2400, 0.025, 0.07, [
    [140, 112, 76, 1], [196, 168, 124, 1], [156, 128, 88, 1],
  ], 0.16, 0.36);
  speckle(0, 25.95, 19.5, 27.25, 700, 0.025, 0.07, [
    [140, 112, 76, 1], [196, 168, 124, 1],
  ], 0.16, 0.36);
  speckle(18.75, 24.2, 20.25, 27.1, 260, 0.025, 0.07, [
    [140, 112, 76, 1], [196, 168, 124, 1],
  ], 0.16, 0.36);
  // A whisper of large-scale variation over everything, so no
  // zone sits at one flat value.
  mottle(GROUND.x0, GROUND.z0, GROUND.x1, GROUND.z1, 160, 2.2, 5.5, [
    [255, 250, 220, 0.045], [40, 56, 30, 0.05],
  ]);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Striped water texture; offset is scrolled to suggest a slow current. */
function waterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = "#2e5a6e";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 220; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const len = 14 + Math.random() * 46;
    g.strokeStyle =
      Math.random() < 0.5 ? "rgba(150,200,215,0.20)" : "rgba(20,48,64,0.25)";
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + (Math.random() - 0.5) * 3);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

/**
 * Crossed-card grass placement (2026-12-18): the trial tufts the
 * player approved in the front garden, spread over the satoyama's
 * grassy places with the height each place calls for. The front
 * garden is a mown lawn (10-16cm tufts, dense and even), the west
 * field / hedge bases / forest edge grow tall, the southeast
 * short grass stays low, and the mountain forest floor gets only
 * sparse undergrowth. Heights and widths below are real metres;
 * counts sum to 5,985 tufts across two InstancedMeshes (lawn
 * and tall weed). The tufts are narrower and far denser than
 * the first spread (2,800 wide tufts): from overhead each wide
 * tuft stood alone and its crossed cards read as a starfish,
 * so now neighbouring tufts overlap into a continuous sward
 * and no single tuft's outline survives. Lawn zones keep
 * upright blades; weed zones grow as clumps, dozens of thin
 * blades rooting in one crown and arcing out to droop.
 */
interface GrassZone {
  name: string;
  /** "lawn": short, upright blades (garden, short grass).
   *  "weed": tall clumps whose blades arc out and droop. */
  kind: "lawn" | "weed";
  count: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Tuft height range in metres. */
  height: readonly [number, number];
  /** Tuft card width range in metres. */
  width: readonly [number, number];
  hue: readonly [number, number];
  saturation: readonly [number, number];
  lightness: readonly [number, number];
  /** Random lean, radians; lawn tufts stay nearly upright. */
  tilt: number;
  accept?: (x: number, z: number) => boolean;
}

const inRect = (
  x: number,
  z: number,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
) => x >= x0 && x <= x1 && z >= z0 && z <= z1;

const nearAny = (
  x: number,
  z: number,
  spots: readonly (readonly [number, number, number])[],
) => spots.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r);

const GRASS_ZONES: GrassZone[] = [
  {
    // Front garden lawn, inside the fence north of the house.
    // Flower beds and the centres of the garden bushes /
    // broadleaf plants stay clear of tufts.
    name: "front garden lawn",
    kind: "lawn",
    count: 420,
    x0: 11.45, x1: 23.55, z0: 13.45, z1: 18.85,
    height: [0.1, 0.16], width: [0.5, 0.64],
    hue: [0.245, 0.285], saturation: [0.3, 0.44], lightness: [0.8, 0.94],
    tilt: 0.035,
    accept: (x, z) =>
      !inRect(x, z, 12.35, 17.15, 14.05, 16.55) &&
      !inRect(x, z, 21.35, 23.65, 14.05, 16.55) &&
      !nearAny(x, z, [
        [13.5, 15, 0.72], [16.2, 15.1, 0.72], [18.8, 15, 0.72],
        [21.5, 15.2, 0.72], [12.5, 16.8, 0.58], [15.2, 17.6, 0.58],
        [22.2, 17.2, 0.58],
      ]),
  },
  {
    // Front garden south of the house: kept lawn either side of
    // the door spur. The spur, flower beds and house are cut out
    // by the global exclusions / accept below.
    name: "front garden south lawn",
    kind: "lawn",
    count: 300,
    x0: 11.2, x1: 23.3, z0: 24.2, z1: 25.8,
    height: [0.1, 0.16], width: [0.5, 0.64],
    hue: [0.245, 0.285], saturation: [0.3, 0.44], lightness: [0.8, 0.94],
    tilt: 0.035,
    accept: (x, z) =>
      !inRect(x, z, 16.8, 18.45, 24.3, 25.7) &&
      !inRect(x, z, 20.55, 22.4, 24.3, 25.7) &&
      !nearAny(x, z, [[23, 25.2, 0.62], [14.5, 24.5, 0.45]]),
  },
  {
    // West side garden beside the house.
    name: "side garden lawn",
    kind: "lawn",
    count: 120,
    x0: 11.2, x1: 16.1, z0: 19.2, z1: 24.1,
    height: [0.12, 0.22], width: [0.52, 0.66],
    hue: [0.235, 0.285], saturation: [0.3, 0.46], lightness: [0.78, 0.94],
    tilt: 0.045,
  },
  {
    // West grass field: the tall meadow the susuki rise from.
    name: "west grass field",
    kind: "weed",
    count: 1350,
    x0: -19.2, x1: -4.1, z0: -13.8, z1: 12.1,
    height: [0.48, 0.78], width: [0.52, 0.72],
    hue: [0.205, 0.27], saturation: [0.34, 0.56], lightness: [0.72, 0.96],
    tilt: 0.1,
  },
  {
    // Meadow south of the west field, east of the bamboo grove.
    name: "southwest meadow",
    kind: "weed",
    count: 330,
    x0: -13.9, x1: -4.1, z0: 12.1, z1: 23.45,
    height: [0.42, 0.68], width: [0.5, 0.68],
    hue: [0.21, 0.275], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.1,
  },
  {
    // Grassy strip south of the bamboo, north of the paddy levee.
    name: "southwest meadow south",
    kind: "weed",
    count: 85,
    x0: -19.2, x1: -13.9, z0: 22.6, z1: 26.15,
    height: [0.34, 0.58], width: [0.46, 0.64],
    hue: [0.215, 0.28], saturation: [0.33, 0.52], lightness: [0.72, 0.94],
    tilt: 0.09,
  },
  {
    // Sparse undergrowth on the bamboo grove floor, under the
    // sasa clusters; the grove itself is unchanged.
    name: "bamboo undergrowth",
    kind: "weed",
    count: 80,
    x0: -19.3, x1: -14.3, z0: 12.9, z1: 22.1,
    height: [0.28, 0.5], width: [0.44, 0.6],
    hue: [0.25, 0.31], saturation: [0.32, 0.48], lightness: [0.68, 0.88],
    tilt: 0.08,
  },
  {
    // Central meadow either side of the dirt path, up to the hedge.
    name: "central meadow",
    kind: "weed",
    count: 900,
    x0: -4.1, x1: 7.55, z0: -13.4, z1: 23.45,
    height: [0.34, 0.62], width: [0.48, 0.66],
    hue: [0.215, 0.28], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.09,
  },
  {
    // Meadow between the hedge / crop field and the garden fence.
    name: "garden approach meadow",
    kind: "weed",
    count: 210,
    x0: 7.55, x1: 11.15, z0: 12.2, z1: 23.45,
    height: [0.32, 0.58], width: [0.46, 0.64],
    hue: [0.22, 0.285], saturation: [0.33, 0.52], lightness: [0.72, 0.94],
    tilt: 0.09,
  },
  {
    // Tall grass along both bases of the hedge row; the hedge
    // interior itself is excluded globally, so tufts root in the
    // two strips beside it.
    name: "hedge bases",
    kind: "weed",
    count: 250,
    x0: 7.35, x1: 10.65, z0: -12.3, z1: 12.3,
    height: [0.42, 0.72], width: [0.48, 0.66],
    hue: [0.23, 0.3], saturation: [0.33, 0.52], lightness: [0.7, 0.92],
    tilt: 0.09,
  },
  {
    // Forest edge and thicket fringe, around (not inside) the
    // kudzu mounds and broadleaf plants.
    name: "forest edge",
    kind: "weed",
    count: 720,
    x0: -19.3, x1: 22.9, z0: -19.3, z1: -13.2,
    height: [0.45, 0.8], width: [0.5, 0.7],
    hue: [0.235, 0.305], saturation: [0.32, 0.5], lightness: [0.68, 0.9],
    tilt: 0.1,
    accept: (x, z) =>
      !nearAny(x, z, [
        [-16, -18.6, 1.05], [-6, -18.2, 0.95], [4, -18.6, 1.0],
        [14, -18.2, 0.95], [20.5, -15.5, 0.9], [-10.5, -17.2, 0.55],
        [0.5, -17.5, 0.55], [10.5, -17.2, 0.55],
      ]),
  },
  {
    // Mountain forest floor: sparse, lower undergrowth among the
    // leaf litter, not a meadow up the slope.
    name: "mountain undergrowth",
    kind: "weed",
    count: 300,
    x0: -19.3, x1: 22.9, z0: -32.9, z1: -19.3,
    height: [0.24, 0.5], width: [0.44, 0.62],
    hue: [0.24, 0.31], saturation: [0.3, 0.46], lightness: [0.62, 0.84],
    tilt: 0.08,
  },
  {
    // Southeast short grass: low and dense, stopping where the
    // bare gravel begins.
    name: "southeast short grass",
    kind: "lawn",
    count: 520,
    x0: 11.15, x1: 23.2, z0: 26.45, z1: 30.6,
    height: [0.18, 0.3], width: [0.48, 0.62],
    hue: [0.2, 0.26], saturation: [0.36, 0.54], lightness: [0.74, 0.95],
    tilt: 0.06,
  },
  {
    // Dry fringe where the short grass gives way to bare gravel:
    // sparse parched tufts rooting into the shingle's north edge,
    // so the boundary is a gradient of plants, not a line.
    name: "bare gravel fringe",
    kind: "lawn",
    count: 120,
    x0: 13.9, x1: 23.0, z0: 30.15, z1: 31.9,
    height: [0.12, 0.26], width: [0.4, 0.56],
    hue: [0.15, 0.22], saturation: [0.3, 0.46], lightness: [0.68, 0.9],
    tilt: 0.08,
  },
  {
    // Dry fringe on the north edge of the dry-ground strip,
    // thinning out of the central meadow into the thatch.
    name: "dry strip fringe",
    kind: "weed",
    count: 130,
    x0: -4.0, x1: 10.5, z0: 23.2, z1: 25.2,
    height: [0.24, 0.46], width: [0.42, 0.6],
    hue: [0.16, 0.23], saturation: [0.32, 0.48], lightness: [0.68, 0.9],
    tilt: 0.09,
  },
  {
    // Short grass on the crop field's west margin, beside the hedge.
    name: "crop west margin",
    kind: "lawn",
    count: 150,
    x0: 10.7, x1: 11.65, z0: -11.5, z1: 10.8,
    height: [0.2, 0.34], width: [0.46, 0.6],
    hue: [0.21, 0.27], saturation: [0.34, 0.52], lightness: [0.72, 0.94],
    tilt: 0.07,
  },
  {
    // Grassy strip between the crop field and the garden fence.
    name: "crop south margin",
    kind: "weed",
    count: 80,
    x0: 11.2, x1: 23.3, z0: 11.35, z1: 12.85,
    height: [0.3, 0.55], width: [0.44, 0.62],
    hue: [0.215, 0.28], saturation: [0.33, 0.52], lightness: [0.72, 0.94],
    tilt: 0.09,
  },
];

/**
 * Places grass never grows, whatever zone a sample fell in: the
 * dirt paths, the crop field, the paddy, the south riverbank and
 * bare gravel, the dry-ground strip, the river banks, the house,
 * and the hedge interior. Roots stay off these; blades may still
 * lean over an edge, as real grass does.
 */
function grassExcluded(x: number, z: number): boolean {
  return (
    Math.abs(x) < 1.72 || // north-south dirt path
    inRect(x, z, -0.5, 19.9, 25.55, 27.65) || // branch path to the gate
    inRect(x, z, 18.35, 20.65, 23.8, 27.65) || // door spur
    inRect(x, z, 11.75, 23.75, -13.25, 11.25) || // crop field
    inRect(x, z, -19.75, -6.25, 26.25, 32.75) || // paddy
    inRect(x, z, -5.75, 10.75, 26.25, 34.5) || // south riverbank
    inRect(x, z, 13.35, 24.5, 31.95, 34.5) || // bare gravel (fringe tufts root north of this)
    inRect(x, z, -4.75, 11.05, 25.3, 27.05) || // dry ground strip (fringe tufts root north of this)
    inRect(x, z, 15.95, 23.05, 18.65, 24.35) || // house (south-facing: 6.4 wide, 5 deep)
    inRect(x, z, 7.85, 10.15, -12.6, 12.6) || // hedge interior
    x < -19.35 || x > 23.35 || z > 33.35 // river banks
  );
}

/** Small deterministic RNG so the grass layout is stable. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One small alpha-cutout texture atlas shared by every grass
 * tuft, drawn once on a 512x256 canvas instead of shipping an
 * image asset. The left half is lawn: many thin blades standing
 * almost straight up, crowding toward the card's middle and
 * shortening toward its edges, so a short tuft is a soft
 * vertical thicket with no radiating tips. The right half is
 * tall weed, and it grows the way a real clump does — like a
 * hair transplant: every blade roots in one tight crown at the
 * card's bottom centre, rises, then arcs outward and droops,
 * dozens of thin lines of uneven length, reach and droop
 * spreading from the one base. The lines stay thin and their
 * lengths and directions irregular, so even though a weed tuft
 * spreads, it never resolves into the solid symmetric arms that
 * made the first spread read as starfish from overhead. Tips
 * are kept muted so tuft tops blend into the ground instead of
 * glowing against it. A few transparent pixels of gutter
 * separate the halves so mipmaps do not bleed one into the
 * other; the geometry's UVs stay inside its own half.
 */
function grassBladeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size * 2;
  canvas.height = size;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const rand = seededRandom(0x5eed);
  const gradient = g.createLinearGradient(0, size, 0, 0);
  gradient.addColorStop(0, "#223d1a");
  gradient.addColorStop(0.38, "#40652c");
  gradient.addColorStop(0.72, "#6f9c48");
  gradient.addColorStop(1, "#a9c96e");

  // Lawn blades get a lighter gradient than weed: squashed to
  // 10-16cm, the weed gradient's dark root dominated and the
  // tufts read as dark scratches on the mown ground.
  const lawnGradient = g.createLinearGradient(0, size, 0, 0);
  lawnGradient.addColorStop(0, "#35582a");
  lawnGradient.addColorStop(0.38, "#5d8a3e");
  lawnGradient.addColorStop(0.72, "#8ab85c");
  lawnGradient.addColorStop(1, "#b7d67f");

  /** One upright lawn blade, base at (baseX, bottom). */
  const drawBlade = (
    baseX: number,
    height: number,
    lean: number,
    width: number,
    alpha: number,
  ) => {
    const baseY = size + 4;
    const tipX = baseX + lean;
    const tipY = size - height;
    g.globalAlpha = alpha;
    g.fillStyle = lawnGradient;
    g.beginPath();
    g.moveTo(baseX - width / 2, baseY);
    g.quadraticCurveTo(
      baseX - width * 0.28 + lean * 0.18,
      baseY - height * 0.58,
      tipX,
      tipY,
    );
    g.quadraticCurveTo(
      baseX + width * 0.28 + lean * 0.18,
      baseY - height * 0.58,
      baseX + width / 2,
      baseY,
    );
    g.closePath();
    g.fill();
    // A pale centre vein keeps individual blades readable up close.
    g.strokeStyle = "rgba(232,246,184,0.18)";
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(baseX, baseY);
    g.quadraticCurveTo(baseX + lean * 0.22, baseY - height * 0.58, tipX, tipY);
    g.stroke();
  };

  /**
   * One weed blade: roots at baseX, rises to `peak`, then arcs
   * out to baseX + lean and droops `drop` below the peak. The
   * blade is a tapered ribbon along a cubic curve, widest at
   * the root and narrowing to the tip.
   */
  const drawArcBlade = (
    baseX: number,
    peak: number,
    lean: number,
    drop: number,
    width: number,
    alpha: number,
  ) => {
    const p0: [number, number] = [baseX, size + 4];
    const p1: [number, number] = [baseX + lean * 0.08, size - peak * 0.72];
    const p2: [number, number] = [baseX + lean * 0.72, size - peak];
    const p3: [number, number] = [baseX + lean, size - peak + drop];
    const steps = 7;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const spine: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x =
        mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] +
        3 * mt * t * t * p2[0] + t * t * t * p3[0];
      const y =
        mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] +
        3 * mt * t * t * p2[1] + t * t * t * p3[1];
      const dx =
        3 * mt * mt * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) +
        3 * t * t * (p3[0] - p2[0]);
      const dy =
        3 * mt * mt * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) +
        3 * t * t * (p3[1] - p2[1]);
      const len = Math.hypot(dx, dy) || 1;
      const half = (width / 2) * Math.pow(1 - t, 0.6);
      left.push([x + (-dy / len) * half, y + (dx / len) * half]);
      right.push([x - (-dy / len) * half, y - (dx / len) * half]);
      spine.push([x, y]);
    }
    g.globalAlpha = alpha;
    g.fillStyle = gradient;
    g.beginPath();
    left.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    right.reverse().forEach(([x, y]) => g.lineTo(x, y));
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(232,246,184,0.15)";
    g.lineWidth = 0.7;
    g.beginPath();
    spine.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.stroke();
  };

  // Left half — lawn. Blades crowd toward the card's middle
  // (triangular spread) and shorten toward its edges, so the
  // card fades out at both ends instead of finishing in a solid
  // arm. Lean stays within a few degrees of vertical.
  const bladeX = () => 14 + ((rand() + rand()) / 2) * (size - 28);
  const edgeFade = (x: number) =>
    1 - 0.38 * Math.abs(x - size / 2) / (size / 2);
  // Broad, crowded blades: at lawn height the card is squashed
  // flat, so thin sparse blades vanish into scratches; these
  // overlap into a near-solid patch of cut grass.
  for (let i = 0; i < 90; i++) {
    const x = bladeX();
    drawBlade(
      x,
      (135 + rand() * 80) * edgeFade(x),
      (rand() - 0.5) * 26,
      7 + rand() * 3,
      0.85 + rand() * 0.15,
    );
  }
  for (let i = 0; i < 110; i++) {
    const x = bladeX();
    drawBlade(
      x,
      (168 + rand() * 78) * edgeFade(x),
      (rand() - 0.5) * 32,
      5.5 + rand() * 2.5,
      0.92 + rand() * 0.08,
    );
  }

  // Right half — tall weed. Every blade roots in the one tight
  // crown at the bottom centre; most arc out and droop, a
  // quarter stay near upright in the middle of the clump, and
  // no two share a length, reach or droop, so the fan has no
  // clean envelope to read as arms.
  const ox = size;
  const crownX = () =>
    ox + size / 2 + ((rand() + rand() + rand()) / 3 - 0.5) * 84;
  const weedBlade = (width: number, alpha: number) => {
    const baseX = crownX();
    let lean: number;
    let peak: number;
    let drop: number;
    if (rand() < 0.25) {
      lean = (rand() - 0.5) * 40;
      peak = 185 + rand() * 62;
      drop = rand() * 14;
    } else {
      const dir = rand() < 0.5 ? -1 : 1;
      lean = dir * (20 + Math.pow(rand(), 1.35) * 100);
      peak = 145 + rand() * 92;
      drop = Math.abs(lean) * (0.22 + rand() * 0.55);
    }
    // Keep tips inside this half of the atlas.
    lean = Math.max(ox + 8 - baseX, Math.min(ox + size - 8 - baseX, lean));
    drawArcBlade(baseX, peak, lean, drop, width, alpha);
  };
  for (let i = 0; i < 52; i++) weedBlade(4 + rand() * 2, 0.78 + rand() * 0.14);
  for (let i = 0; i < 58; i++) weedBlade(3.2 + rand() * 1.6, 0.9 + rand() * 0.1);
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * One grass tuft: three blade-textured cards crossed at
 * irregular angles, UV-mapped to its half of the texture atlas.
 * Each card is duplicated with the opposite winding, so both
 * faces render with upward normals (even lighting like the
 * ground, instead of one bright card and one near-black card)
 * while the material stays opaque alpha-cutout.
 *
 * The first version crossed three identical cards at exactly 60
 * degrees and bowed each one outward, which from overhead drew
 * a perfect six-armed star — a field of starfish. So nothing
 * here is symmetric: crossing angles are uneven, each card has
 * its own width and height, and their centres are offset so
 * they share no common middle to radiate from. A lawn tuft's
 * cards stay near vertical (bow of at most 2cm), projecting to
 * thin broken lines from above. A weed tuft's cards bow
 * outward 10-15cm toward the top, giving the clump its spread
 * and droop in three dimensions; overhead that footprint is
 * safe now because the texture on it is dozens of thin arcing
 * lines from one crown, not a solid arm. One column and three
 * rows per card keep a tuft at 36 triangles, so the denser
 * spread costs fewer triangles than the old 2,800 wide tufts.
 */
function grassTuftGeometry(kind: "lawn" | "weed"): THREE.BufferGeometry {
  const cols = 1;
  const rows = 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // angle, width, height, offset along the card, offset across
  // it, outward bow at the tip — all metres except the angle.
  // Lawn: widest card 0.64m, tallest 0.62m, near vertical.
  // Weed: widest 0.74m, tallest 0.58m, bowing out into the
  // clump's drooping spread. Instance scales are reckoned
  // from those widest/tallest cards.
  const cards: readonly (readonly [number, number, number, number, number, number])[] =
    kind === "lawn"
      ? [
          [0, 0.64, 0.62, -0.015, 0.028, 0.02],
          [1.24, 0.5, 0.54, 0.03, -0.035, 0.014],
          [2.08, 0.57, 0.585, -0.025, 0.018, 0.017],
        ]
      : [
          [0.1, 0.74, 0.58, -0.02, 0.03, 0.15],
          [1.32, 0.58, 0.5, 0.035, -0.04, 0.1],
          [2.18, 0.67, 0.55, -0.03, 0.02, 0.125],
        ];
  // This kind's half of the atlas, inside the gutter.
  const u0 = kind === "lawn" ? 6 / 512 : 262 / 512;
  const u1 = kind === "lawn" ? 250 / 512 : 506 / 512;
  for (const [angle, width, height, along, across, bow] of cards) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const flip of [false, true]) {
      const base = positions.length / 3;
      for (let row = 0; row <= rows; row++) {
        const v = row / rows;
        const y = height * v;
        const localZ = across + bow * v * v;
        for (let col = 0; col <= cols; col++) {
          const u = col / cols;
          const localX = (u - 0.5) * width + along;
          positions.push(localX * cos + localZ * sin, y, -localX * sin + localZ * cos);
          normals.push(0, 1, 0);
          uvs.push(u0 + (u1 - u0) * u, v);
        }
      }
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const a = base + row * (cols + 1) + col;
          const b = a + 1;
          const c = a + cols + 1;
          const d = c + 1;
          if (flip) indices.push(a, c, b, b, c, d);
          else indices.push(a, b, c, b, d, c);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/** A reachable tree the player can shake. */
export interface ShakeableTree {
  group: THREE.Group;
  x: number;
  z: number;
  scale: number;
}

/** A fallen log the player can roll aside (倒木をめくる, gloves). */
export interface FlipLog {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  /** Unit axis along the log in xz, for distance-to-segment. */
  ax: number;
  az: number;
  /** Half length, meters. */
  half: number;
  baseY: number;
  baseRotZ: number;
  /** 0 = in place, 1 = rolled aside. Animated by the game. */
  offset: number;
  target: number;
  timer: number;
}

/** A flat stone the player can slide aside to expose what sings under it. */
export interface FlipStone {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  /** Direction the stone slides when flipped, radians. */
  slideAngle: number;
  /** 0 = in place, 1 = slid aside. Animated by the game. */
  offset: number;
  target: number;
  /** Seconds until a flipped stone slides back on its own. */
  timer: number;
}

export interface World {
  group: THREE.Group;
  colliders: Collider[];
  /** Every tree inside the playable area (far-shore trees excluded). */
  trees: ShakeableTree[];
  flipStones: FlipStone[];
  flipLogs: FlipLog[];
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** Shadowless bounce light from opposite the sun, so the shade
   *  side of trunks and canopy (where cicadas sit) never crushes
   *  to black. Aimed and dimmed by the game with the time of day. */
  fill: THREE.DirectionalLight;
  lampLight: THREE.PointLight;
  lampBulb: THREE.Mesh;
  windowMat: THREE.MeshStandardMaterial;
  /** House wall/roof/window/door materials. The overhead camera
   *  looks from the south, so the game fades these while the
   *  player is on the house's north side or inside it, where the
   *  house would hide them from the camera. */
  houseMats: THREE.MeshStandardMaterial[];
  /** Furniture colliders inside the house (bed, desk, bookshelf);
   *  the game collides with these only while indoors. */
  furnitureColliders: Collider[];
  /** Cardboard delivery box by the door; shown from Friday
   *  delivery until the player opens it (v0.6.2). */
  deliveryBox: THREE.Group;
  setDeliveryBox: (visible: boolean) => void;
  stars: THREE.Points;
  /** Crossed-card grass tufts across the satoyama (see
   *  GRASS_ZONES): the lawn mesh and the tall-weed mesh. */
  grass: THREE.InstancedMesh[];
  waterTex: THREE.CanvasTexture;
  waterMat: THREE.MeshStandardMaterial;
  /** Materials tinted as the season turns from summer to autumn. */
  tint: {
    ground: THREE.MeshStandardMaterial;
    grass: THREE.MeshStandardMaterial;
    /** Leaf-cluster, trimmed-hedge, broadleaf, kudzu-leaf and
     *  crop-leaf materials, in that order (game.ts tints them
     *  by index). */
    leaves: THREE.MeshStandardMaterial[];
  };
  /** Advance the grass wind sway (elapsed seconds). */
  updateGrass: (elapsedSeconds: number) => void;
  /**
   * Grow the susuki in the west field: 0 = not yet up (hidden),
   * 1 = full height. Stalks and plumes scale up from the ground
   * together, so the plumes never hover or turn translucent.
   */
  setSusukiGrowth: (t: number) => void;
}

export function buildWorld(scene: THREE.Scene): World {
  // Foliage surfaces are re-recorded from the geometry placed below,
  // so insect anchors always match this build's vegetation.
  perchSurfaces.length = 0;
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const trees: ShakeableTree[] = [];
  const flipStones: FlipStone[] = [];
  const flipLogs: FlipLog[] = [];

  // Water first: one big plane under everything; the painted ground
  // sits above it and the river shows wherever the ground ends.
  const waterTex = waterTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: "#b9d4de",
    roughness: 0.32,
    metalness: 0.08,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.38;
  group.add(water);

  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTexture(),
    roughness: 1,
  });
  const groundW = GROUND.x1 - GROUND.x0;
  const groundH = GROUND.z1 - GROUND.z0;
  const groundCx = (GROUND.x0 + GROUND.x1) / 2;
  const groundCz = (GROUND.z0 + GROUND.z1) / 2;
  // The painted ground is a displaced plane: flat over the fields,
  // climbing the mountain slope to the north (terrainHeight). Plane
  // local (x, y) maps to world (cx + x, cz - y) once rotated flat,
  // and the local z becomes the height.
  const groundGeo = new THREE.PlaneGeometry(groundW, groundH, 56, 80);
  {
    const pos = groundGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const wx = groundCx + pos.getX(i);
      const wz = groundCz - pos.getY(i);
      pos.setZ(i, terrainHeight(wx, wz));
    }
    groundGeo.computeVertexNormals();
  }
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(groundCx, 0, groundCz);
  ground.receiveShadow = true;
  group.add(ground);

  // Backdrop mountain behind the tree line: the slope keeps rising
  // into a forested ridge, vertex-colored in deep greens, so the
  // north closes with 山林 instead of water. One displaced plane,
  // flat-shaded like the rest of the low-poly world.
  {
    const mtnW = 92;
    const mtnH = 15;
    const mtnCx = 1;
    const mtnCz = GROUND.z0 - mtnH / 2;
    const mtnGeo = new THREE.PlaneGeometry(mtnW, mtnH, 72, 24);
    const pos = mtnGeo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const cDark = new THREE.Color("#39512e");
    const cMid = new THREE.Color("#4a6838");
    const cHigh = new THREE.Color("#5d7d42");
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const wx = mtnCx + pos.getX(i);
      const wz = mtnCz - pos.getY(i);
      const h = mountainHeight(wx, wz);
      pos.setZ(i, h);
      // Mottled by a hash of the vertex, lighter toward the ridge.
      const hash = Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1;
      c.copy(cDark).lerp(cMid, hash);
      c.lerp(cHigh, Math.min(1, Math.max(0, (h - 6) / 5)) * 0.7);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    mtnGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    mtnGeo.computeVertexNormals();
    const mountain = new THREE.Mesh(
      mtnGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        flatShading: true,
      }),
    );
    mountain.rotation.x = -Math.PI / 2;
    mountain.position.set(mtnCx, 0, mtnCz);
    mountain.receiveShadow = true;
    group.add(mountain);
  }

  // Sloped bank skirt from the ground edge down to the water, so the
  // shore has a visible drop instead of a floating paper edge. The
  // west/east edges follow the terrain — the slope's sides fall to
  // the river — so they are ribbons from the ground edge height down
  // to below the waterline. The south edge is flat. North needs no
  // skirt: the mountain continues there.
  const skirtMat = new THREE.MeshStandardMaterial({
    color: "#6e6248",
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const addEdgeRibbon = (edgeX: number, outward: number) => {
    const steps = 48;
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const z = GROUND.z0 + (i / steps) * groundH;
      verts.push(edgeX, terrainHeight(edgeX, z) + 0.02, z);
      verts.push(edgeX + outward * 1.0, -0.45, z);
      if (i < steps) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, skirtMat));
  };
  addEdgeRibbon(GROUND.x0, -1);
  addEdgeRibbon(GROUND.x1, 1);
  const southSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(groundW + 1, 1.1),
    skirtMat,
  );
  southSkirt.position.set(1.2, -0.19, GROUND.z1 + 0.22);
  southSkirt.rotation.set(-Math.PI / 2 + 0.62, 0, 0, "YXZ");
  group.add(southSkirt);

  // Distant hills ring so the horizon never shows a void
  const hillMat = new THREE.MeshStandardMaterial({ color: "#46603a", roughness: 1, flatShading: true });
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + 0.2;
    const dist = 66 + (i % 3) * 10;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(22 + (i % 4) * 5, 13 + (i % 3) * 5, 7), hillMat);
    hill.position.set(Math.cos(angle) * dist, -0.4, Math.sin(angle) * dist);
    group.add(hill);
  }

  const trunkMat = new THREE.MeshStandardMaterial({ color: "#7d5f42", roughness: 1, flatShading: true });

  // Diorama vegetation (v0.6.9): every tree, bush and hedge
  // segment in the satoyama uses the build prototyped at the
  // house corner. The recorded perch surfaces, colliders and
  // blob envelopes are unchanged — each old blob is subdivided
  // into a cluster of smaller, uneven leaf masses inside the
  // same envelope, darker toward the middle and lighter on top,
  // so insects sit exactly where they did. Clusters and
  // branches are instanced throughout: one pair of draw calls
  // per shakeable tree (the canopy has to move with the shake),
  // and single batched meshes for everything static (all
  // bushes, the far-shore trees, the backdrop forest), so the
  // whole map is not heavier than the blobs it replaces.
  // Distant foliage (far shore, backdrop) uses a coarser
  // cluster geometry and fewer satellites per blob.
  const dioramaLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
  });
  const makeLeafClusterGeo = (detail: number): THREE.BufferGeometry => {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Hash of the rounded direction: duplicated vertices of the
      // non-indexed polyhedron displace identically, so no cracks.
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
      let h = 0;
      for (let k = 0; k < key.length; k++) h = (h * 31 + key.charCodeAt(k)) >>> 0;
      const jitter = 0.9 + ((h % 1000) / 1000) * 0.2;
      v.multiplyScalar(jitter);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const leafClusterGeo = makeLeafClusterGeo(1);
  const leafClusterGeoFar = makeLeafClusterGeo(0);
  // Unit branch: origin at the thick end, tip at y=1, tapering.
  const dioramaBranchGeo = new THREE.CylinderGeometry(0.42, 1, 1, 6);
  dioramaBranchGeo.translate(0, 0.5, 0);

  interface LeafCluster {
    x: number; y: number; z: number;
    sx: number; sy: number; sz: number;
    rotY: number;
    color: THREE.Color;
  }
  interface BranchSeg {
    from: THREE.Vector3;
    to: THREE.Vector3;
    radius: number;
  }
  const clusterColor = new THREE.Color();
  /** Subdivide one old foliage blob (centre + radius) into uneven
   *  leaf clusters inside the same envelope. `hue` is the plant's
   *  own base hue so each tree/bush reads slightly different.
   *  Distant plants pass fewer `sats`; the backdrop forest also
   *  lifts the lightness a little so the ridge stays hazier than
   *  the playable trees, and kudzu mounds pass `flatten` < 1. */
  const addLeafClusters = (
    list: LeafCluster[],
    cx: number, cy: number, cz: number,
    r: number,
    hue: number,
    sats = 6,
    lightBoost = 0,
    flatten = 1,
  ) => {
    // Dark core first, then satellites around it.
    clusterColor.setHSL(hue, 0.45, 0.14 + lightBoost + Math.random() * 0.025);
    list.push({
      x: cx, y: cy, z: cz,
      sx: r * 0.74, sy: r * 0.66 * flatten, sz: r * 0.74,
      rotY: Math.random() * Math.PI,
      color: clusterColor.clone(),
    });
    for (let i = 0; i < sats; i++) {
      const angle = (i / sats) * Math.PI * 2 + Math.random() * 0.7;
      const lift = (Math.random() - 0.35) * 0.85; // -0.3..0.55 of r
      const dist = r * (0.34 + Math.random() * 0.13);
      const sr = r * (0.48 + Math.random() * 0.16);
      const topness = Math.min(1, Math.max(0, lift + 0.35));
      clusterColor.setHSL(
        hue + (Math.random() - 0.5) * 0.025,
        0.42 + Math.random() * 0.12,
        0.16 + lightBoost + topness * 0.08 + Math.random() * 0.03,
      );
      list.push({
        x: cx + Math.cos(angle) * dist,
        y: cy + lift * r * flatten,
        z: cz + Math.sin(angle) * dist,
        sx: sr * (0.9 + Math.random() * 0.35),
        sy: sr * (0.66 + Math.random() * 0.22) * flatten,
        sz: sr * (0.9 + Math.random() * 0.35),
        rotY: Math.random() * Math.PI,
        color: clusterColor.clone(),
      });
    }
  };
  const buildClusterMesh = (
    list: LeafCluster[],
    geo: THREE.BufferGeometry = leafClusterGeo,
    shadow = true,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, dioramaLeafMat, list.length);
    const d = new THREE.Object3D();
    list.forEach((c, i) => {
      d.position.set(c.x, c.y, c.z);
      d.rotation.set(0, c.rotY, 0);
      d.scale.set(c.sx, c.sy, c.sz);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      mesh.setColorAt(i, c.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    return mesh;
  };
  const buildBranchMesh = (
    list: BranchSeg[],
    mat: THREE.Material,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(dioramaBranchGeo, mat, list.length);
    const d = new THREE.Object3D();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((b, i) => {
      dir.subVectors(b.to, b.from);
      const len = dir.length();
      d.position.copy(b.from);
      d.quaternion.setFromUnitVectors(up, dir.normalize());
      d.scale.set(b.radius, len, b.radius);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    return mesh;
  };
  // Plants that get a ring of undergrowth tufts at their feet
  // (built after the hedge, below). `h` is the tuft height
  // range: kept low in the garden, taller in the forest.
  const undergrowthPlants: {
    x: number; z: number; r0: number; r1: number; n: number;
    h: readonly [number, number];
  }[] = [];
  // Far-shore trees never move and are never shaken, so their
  // trunks / clusters / branches are collected in world space
  // and instanced once (three draw calls for all of them)
  // instead of a group per tree.
  const farClusters: LeafCluster[] = [];
  const farBranches: BranchSeg[] = [];
  const farTrunks: { x: number; y: number; z: number; scale: number; rotY: number }[] = [];
  const addTree = (
    x: number,
    z: number,
    scale: number,
    collide = true,
    record = false,
    // Trees stand on the terrain (the north forest climbs the
    // mountain slope); far-shore trees pass their bank height.
    baseY = terrainHeight(x, z),
  ) => {
    const rotY = Math.random() * Math.PI * 2;
    const hue = 0.252 + Math.random() * 0.035;
    const clusters: LeafCluster[] = [];
    const branches: BranchSeg[] = [];
    // Root flare: five roots gripping the ground, tops below
    // the lowest cicada perch (0.6m).
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.5;
      branches.push({
        from: new THREE.Vector3(0, 0.44 * scale, 0),
        to: new THREE.Vector3(
          Math.cos(a) * 0.52 * scale,
          -0.04 * scale,
          Math.sin(a) * 0.52 * scale,
        ),
        radius: 0.085 * scale,
      });
    }
    const blobs = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < blobs; i++) {
      const r = (1.25 - i * 0.18) * scale;
      const lx = (Math.random() - 0.5) * 1.1 * scale;
      const ly = (3.25 + i * 0.75) * scale;
      const lz = (Math.random() - 0.5) * 1.1 * scale;
      // Far-shore canopies get fewer satellites per blob; they
      // are only ever seen across the river.
      addLeafClusters(clusters, lx, ly, lz, r, hue, collide ? 6 : 4);
      // A branch from the upper trunk into each canopy mass.
      branches.push({
        from: new THREE.Vector3(0, (1.95 + i * 0.32) * scale, 0),
        to: new THREE.Vector3(lx * 0.82, ly - r * 0.32, lz * 0.82),
        radius: (0.1 - i * 0.014) * scale,
      });
      if (record) {
        // Canopy surface in world space (tree rotation applied), so
        // canopy insects sit on these leaves, not beside them.
        perchSurfaces.push({
          kind: "tree",
          cx: x + lx * Math.cos(rotY) + lz * Math.sin(rotY),
          cy: baseY + ly,
          cz: z - lx * Math.sin(rotY) + lz * Math.cos(rotY),
          rx: r,
          ry: r,
          rz: r,
          group: `${x},${z}`,
        });
      }
    }
    if (!collide) {
      // Bake the tree transform into the batched lists.
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      for (const c of clusters) {
        farClusters.push({
          ...c,
          x: x + c.x * cos + c.z * sin,
          y: baseY + c.y,
          z: z - c.x * sin + c.z * cos,
          rotY: c.rotY + rotY,
        });
      }
      for (const b of branches) {
        const bake = (p: THREE.Vector3) =>
          new THREE.Vector3(
            x + p.x * cos + p.z * sin,
            baseY + p.y,
            z - p.x * sin + p.z * cos,
          );
        farBranches.push({ from: bake(b.from), to: bake(b.to), radius: b.radius });
      }
      farTrunks.push({ x, y: baseY, z, scale, rotY });
      return;
    }
    const tree = new THREE.Group();
    // The trunk is a little thicker and nine-sided than the old
    // blob-era one, but stays inside the cicada anchor radius
    // (old surface + 0.04) so trunk singers are not swallowed;
    // the root flare carries the "thick trunk" read instead.
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.185 * scale, 0.29 * scale, 3.0 * scale, 9),
      trunkMat,
    );
    trunk.position.y = 1.5 * scale;
    trunk.castShadow = true;
    tree.add(trunk);
    // Inside the tree group, so the shake animation moves the
    // canopy and branches with the trunk.
    tree.add(buildClusterMesh(clusters));
    tree.add(buildBranchMesh(branches, trunkMat));
    tree.position.set(x, baseY, z);
    tree.rotation.y = rotY;
    group.add(tree);
    // The trunk itself (base radius 0.26 * scale), not the canopy:
    // a fatter collider sealed the visible gaps between trunks in
    // the mountain rows.
    colliders.push({ x, z, r: 0.27 * scale });
    trees.push({ group: tree, x, z, scale });
    // The two garden trees keep the prototype's dense, low
    // ring; forest trees get a sparser, taller one.
    const garden = x >= 14 && z >= 12;
    undergrowthPlants.push({
      x, z,
      r0: 0.45 * scale, r1: (garden ? 1.1 : 0.95) * scale,
      n: garden ? 26 : 6,
      h: garden ? [0.16, 0.32] : [0.2, 0.42],
    });
  };
  // Mountain forest, north: rows of trees up the walkable slope —
  // the old forest row, then two more inside the deep forest the
  // player climbs into, keeping a gap where the path runs — and a
  // dense tree line at the top where the slope steepens away.
  // Sideways jitter stays small enough that neighbouring trunks
  // always leave a walkable gap between them, whatever the random
  // draw: the rows must never seal shut across the slope.
  for (let x = -23; x <= 25; x += 3.4) {
    addTree(x + (Math.random() - 0.5) * 0.9, -25.6 - Math.random() * 1.6, 1.2 + Math.random() * 0.5);
  }
  for (const [rowZ, step] of [[-29.3, 3.8], [-32.4, 4.2]] as const) {
    for (let x = -22; x <= 24; x += step) {
      const tx = x + (Math.random() - 0.5) * 1.1;
      if (Math.abs(tx) < 2.3) continue; // the path climbs through
      addTree(tx, rowZ + (Math.random() - 0.5) * 1.4, 1.25 + Math.random() * 0.5);
    }
  }
  for (const spot of TREE_SPOTS) {
    addTree(spot.x, spot.z, spot.scale, true, true, terrainHeight(spot.x, spot.z));
  }
  addTree(-5.5, -18.5, 0.9);
  addTree(6.5, -17, 0.95);
  // Backdrop forest on the mountain behind the tree line:
  // instanced trunks and leaf clusters (a few draw calls for
  // the whole ridge), standing on the mountain mesh. The first
  // trees form the dense tree line at the top of the walkable
  // slope; those are close enough to read, so they also get
  // root flares and branches. The rest are pure backdrop:
  // coarser cluster geometry, three satellites per canopy
  // mass, no shadows, and a slightly lifted lightness so the
  // ridge stays hazier than the playable forest.
  {
    const backdropCount = 178;
    const trunkGeo = new THREE.CylinderGeometry(0.185, 0.29, 3.0, 7);
    trunkGeo.translate(0, 1.5, 0);
    const backdropTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, backdropCount);
    const backdropClusters: LeafCluster[] = [];
    const backdropBranches: BranchSeg[] = [];
    const d = new THREE.Object3D();
    for (let i = 0; i < backdropCount; i++) {
      const treeLine = i < 28;
      const x = treeLine
        ? -23 + (i / 27) * 48 + (Math.random() - 0.5) * 1.2
        : -43 + Math.random() * 88;
      const z = treeLine
        ? // Just past the walkable bound (PLAY.z0), so the trunks
          // themselves are the wall the player stops at, not an
          // invisible line well in front of them.
          -34.05 - Math.random() * 0.55
        : GROUND.z0 - 0.8 - Math.random() * 13.5;
      const scale = treeLine
        ? 1.5 + Math.random() * 0.45
        : 1.3 + Math.random() * 0.9;
      const baseY =
        (treeLine ? terrainHeight(x, z) : mountainHeight(x, z)) - 0.15;
      d.position.set(x, baseY, z);
      d.rotation.set(0, Math.random() * Math.PI, 0);
      d.scale.set(scale, scale, scale);
      d.updateMatrix();
      backdropTrunks.setMatrixAt(i, d.matrix);
      const hue = 0.252 + Math.random() * 0.035;
      for (let j = 0; j < 3; j++) {
        const r = (1.25 - j * 0.18) * scale;
        const lx = x + (Math.random() - 0.5) * 1.1 * scale;
        const ly = baseY + (3.25 + j * 0.75) * scale;
        const lz = z + (Math.random() - 0.5) * 1.1 * scale;
        addLeafClusters(backdropClusters, lx, ly, lz, r, hue, 3, 0.07);
        if (treeLine) {
          backdropBranches.push({
            from: new THREE.Vector3(x, baseY + (1.95 + j * 0.32) * scale, z),
            to: new THREE.Vector3(
              x + (lx - x) * 0.82,
              ly - r * 0.32,
              z + (lz - z) * 0.82,
            ),
            radius: (0.1 - j * 0.014) * scale,
          });
        }
      }
      if (treeLine) {
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + Math.random() * 0.5;
          backdropBranches.push({
            from: new THREE.Vector3(x, baseY + 0.44 * scale, z),
            to: new THREE.Vector3(
              x + Math.cos(a) * 0.52 * scale,
              baseY - 0.04 * scale,
              z + Math.sin(a) * 0.52 * scale,
            ),
            radius: 0.085 * scale,
          });
        }
      }
    }
    backdropTrunks.instanceMatrix.needsUpdate = true;
    group.add(backdropTrunks);
    group.add(buildClusterMesh(backdropClusters, leafClusterGeoFar, false));
    group.add(buildBranchMesh(backdropBranches, trunkMat));
  }
  // Far shore: trees across the river, west, south and east, so the
  // water reads as a river between banks, not the edge of the world.
  for (let z = -20; z <= 38; z += 4.2) {
    // baseY matches the far-bank strips (-0.12) so trunks meet them.
    addTree(-33 - Math.random() * 4, z + (Math.random() - 0.5) * 2, 1.25 + Math.random() * 0.6, false, false, -0.12);
    addTree(35 + Math.random() * 4, z + (Math.random() - 0.5) * 2, 1.25 + Math.random() * 0.6, false, false, -0.12);
  }
  for (let x = -30; x <= 34; x += 4.4) {
    addTree(x + (Math.random() - 0.5) * 2, 45 + Math.random() * 4, 1.25 + Math.random() * 0.6, false, false, -0.12);
  }
  // The far-shore trees collected by addTree, instanced once:
  // trunks, coarse leaf clusters and branches, three draws.
  {
    const trunkGeo = new THREE.CylinderGeometry(0.185, 0.29, 3.0, 7);
    trunkGeo.translate(0, 1.5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, farTrunks.length);
    const d = new THREE.Object3D();
    farTrunks.forEach((t, i) => {
      d.position.set(t.x, t.y, t.z);
      d.rotation.set(0, t.rotY, 0);
      d.scale.set(t.scale, t.scale, t.scale);
      d.updateMatrix();
      trunks.setMatrixAt(i, d.matrix);
    });
    trunks.instanceMatrix.needsUpdate = true;
    trunks.castShadow = true;
    group.add(trunks);
    group.add(buildClusterMesh(farClusters, leafClusterGeoFar));
    group.add(buildBranchMesh(farBranches, trunkMat));
  }
  // Far bank ground strips under those trees
  const farBankMat = new THREE.MeshStandardMaterial({ color: "#55703e", roughness: 1 });
  const farBank = (cx: number, cz: number, w: number, h: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), farBankMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, -0.12, cz);
    group.add(m);
  };
  farBank(-38, 4, 16, 92);
  farBank(40, 4, 16, 92);
  farBank(1, 50, 96, 16);

  // Crossed-card grass across the satoyama (see GRASS_ZONES):
  // two InstancedMeshes (lawn and tall weed, one draw call
  // each) sharing one blade-texture atlas and material,
  // rendered as an opaque alpha cutout (alphaTest, no
  // transparent overdraw). A vertex-shader sway bends each tuft
  // by height squared, phased by its instance position so gusts
  // travel across a field; the roots stay planted, tall tips move
  // a couple of cm, and the mown lawn barely stirs because the
  // sway scales with each instance's own height.
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const grassTime = { value: 0 };
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassBladeTexture(),
    roughness: 1,
    alphaTest: 0.34,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassTime = grassTime;
    shader.vertexShader = `uniform float uGrassTime;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        float grassBend = pow(clamp(position.y / 0.62, 0.0, 1.0), 2.0);
        #ifdef USE_INSTANCING
          float grassPhase = instanceMatrix[3].x * 0.73 + instanceMatrix[3].z * 1.17;
          float grassSway = clamp(length(instanceMatrix[1].xyz), 0.14, 1.2);
        #else
          float grassPhase = 0.0;
          float grassSway = 1.0;
        #endif
        float grassGust = sin(uGrassTime * 1.7 + grassPhase)
          + 0.45 * sin(uGrassTime * 3.1 + grassPhase * 1.7);
        transformed.x += grassGust * 0.018 * grassBend * grassSway;
        transformed.z += cos(uGrassTime * 1.3 + grassPhase) * 0.012 * grassBend * grassSway;
      }`,
    );
  };
  grassMat.customProgramCacheKey = () => "crossed-card-grass-wind";
  const grassMeshes: Record<"lawn" | "weed", THREE.InstancedMesh> = {
    lawn: new THREE.InstancedMesh(
      grassTuftGeometry("lawn"),
      grassMat,
      GRASS_ZONES.filter((z) => z.kind === "lawn").reduce(
        (sum, z) => sum + z.count,
        0,
      ),
    ),
    weed: new THREE.InstancedMesh(
      grassTuftGeometry("weed"),
      grassMat,
      GRASS_ZONES.filter((z) => z.kind === "weed").reduce(
        (sum, z) => sum + z.count,
        0,
      ),
    ),
  };
  const grass = [grassMeshes.lawn, grassMeshes.weed];
  for (const mesh of grass) mesh.receiveShadow = true;
  {
    // Deterministic layout: the same lawn, meadow and forest-edge
    // tufts every visit, at each zone's own height and density.
    // Zone heights/widths in metres become instance scales
    // directly, reckoned from each kind's widest/tallest card
    // (lawn 0.64/0.62m, weed 0.74/0.58m).
    const rand = seededRandom(20261218);
    const range = (r: readonly [number, number]) => r[0] + rand() * (r[1] - r[0]);
    const placed: Record<"lawn" | "weed", number> = { lawn: 0, weed: 0 };
    for (const zone of GRASS_ZONES) {
      const mesh = grassMeshes[zone.kind];
      const nominalWidth = zone.kind === "lawn" ? 0.64 : 0.74;
      const nominalHeight = zone.kind === "lawn" ? 0.62 : 0.58;
      let zonePlaced = 0;
      let attempts = 0;
      while (zonePlaced < zone.count && attempts < zone.count * 160) {
        attempts++;
        const x = zone.x0 + rand() * (zone.x1 - zone.x0);
        const z = zone.z0 + rand() * (zone.z1 - zone.z0);
        if (grassExcluded(x, z)) continue;
        if (zone.accept && !zone.accept(x, z)) continue;
        const widthScale = range(zone.width) / nominalWidth;
        dummy.position.set(x, terrainHeight(x, z) - 0.015, z);
        dummy.rotation.set(
          (rand() - 0.5) * 2 * zone.tilt,
          rand() * Math.PI,
          (rand() - 0.5) * 2 * zone.tilt,
        );
        // Deliberately lopsided footprints (0.72-1.27 across):
        // a round, even tuft is the one that reads as a star.
        dummy.scale.set(
          widthScale,
          range(zone.height) / nominalHeight,
          widthScale * (0.72 + rand() * 0.55),
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(placed[zone.kind], dummy.matrix);
        // Pale tints multiply the blade texture: hue and brightness
        // vary per tuft without darkening the painted gradient twice.
        color.setHSL(range(zone.hue), range(zone.saturation), range(zone.lightness));
        mesh.setColorAt(placed[zone.kind], color);
        placed[zone.kind]++;
        zonePlaced++;
      }
    }
    grassMeshes.lawn.count = placed.lawn;
    grassMeshes.weed.count = placed.weed;
  }
  for (const mesh of grass) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }
  const updateGrass = (elapsedSeconds: number) => {
    grassTime.value = elapsedSeconds;
  };

  // Susuki in the west field: a thin stalk with a pale plume on top.
  // They grow up out of the grass as autumn comes on (setSusukiGrowth)
  // instead of fading in — a half-transparent plume with no stalk
  // reads as ghost grass floating over the field.
  const plumeGeo = new THREE.ConeGeometry(0.085, 0.85, 5);
  plumeGeo.translate(0, 0.72, 0);
  const plumeMat = new THREE.MeshStandardMaterial({
    color: "#e8dcc0",
    roughness: 1,
    flatShading: true,
  });
  const stalkGeo = new THREE.CylinderGeometry(0.014, 0.024, 0.8, 5);
  stalkGeo.translate(0, 0.4, 0);
  const stalkMat = new THREE.MeshStandardMaterial({
    color: "#8a8548",
    roughness: 1,
    flatShading: true,
  });
  const susukiCount = 160;
  const susukiPlumes = new THREE.InstancedMesh(plumeGeo, plumeMat, susukiCount);
  const susukiStalks = new THREE.InstancedMesh(stalkGeo, stalkMat, susukiCount);
  const susukiBases: { x: number; z: number; rx: number; ry: number; rz: number; s: number }[] =
    [];
  for (let i = 0; i < susukiCount; i++) {
    susukiBases.push({
      x: -20.5 + Math.random() * 15,
      z: -12 + Math.random() * 32,
      rx: (Math.random() - 0.5) * 0.3,
      ry: Math.random() * Math.PI,
      rz: (Math.random() - 0.5) * 0.3,
      s: 0.8 + Math.random() * 0.7,
    });
  }
  group.add(susukiStalks);
  group.add(susukiPlumes);
  let susukiGrowth = -1;
  const setSusukiGrowth = (t: number) => {
    if (Math.abs(t - susukiGrowth) < 0.001) return;
    susukiGrowth = t;
    const visible = t > 0.02;
    susukiPlumes.visible = visible;
    susukiStalks.visible = visible;
    if (!visible) return;
    // Width follows height partway so young plumes are slim shoots,
    // not full-width cones squashed into the grass.
    const w = 0.45 + 0.55 * t;
    const d = new THREE.Object3D();
    for (let i = 0; i < susukiCount; i++) {
      const b = susukiBases[i] as (typeof susukiBases)[number];
      d.position.set(b.x, terrainHeight(b.x, b.z), b.z);
      d.rotation.set(b.rx, b.ry, b.rz);
      d.scale.set(b.s * w, b.s * t, b.s * w);
      d.updateMatrix();
      susukiPlumes.setMatrixAt(i, d.matrix);
      susukiStalks.setMatrixAt(i, d.matrix);
    }
    susukiPlumes.instanceMatrix.needsUpdate = true;
    susukiStalks.instanceMatrix.needsUpdate = true;
  };
  setSusukiGrowth(0);

  // Bamboo grove, southwest by the river bend (sasakiri country).
  // Each culm carries pale node rings up its length and, over its
  // upper half, side branches whose tips droop under big overlapping
  // leaf clusters — a bare stalk with a few flat blobs threaded on it
  // reads as a skewer, not bamboo. All parts are instanced: culms,
  // node rings, branches, and leaf clusters (the low sasa clusters
  // included) are one draw call each.
  const bambooCount = 34;
  const culmGeo = new THREE.CylinderGeometry(0.062, 0.085, 1, 7);
  culmGeo.translate(0, 0.5, 0);
  const culms = new THREE.InstancedMesh(
    culmGeo,
    new THREE.MeshStandardMaterial({ color: "#6da34f", roughness: 0.8, flatShading: true }),
    bambooCount,
  );
  culms.castShadow = true;
  // Node ring: a unit torus lying flat, scaled to hug the culm.
  const nodeGeo = new THREE.TorusGeometry(1, 0.17, 5, 10);
  nodeGeo.rotateX(Math.PI / 2);
  const nodes = new THREE.InstancedMesh(
    nodeGeo,
    new THREE.MeshStandardMaterial({ color: "#cfe0ae", roughness: 0.9, flatShading: true }),
    bambooCount * 10,
  );
  const branchGeo = new THREE.CylinderGeometry(0.007, 0.014, 1, 5);
  branchGeo.translate(0, 0.5, 0);
  const branches = new THREE.InstancedMesh(
    branchGeo,
    new THREE.MeshStandardMaterial({ color: "#4c7a3c", roughness: 1, flatShading: true }),
    bambooCount * 9,
  );
  const bambooLeaves = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.5, 0),
    new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true }),
    bambooCount * 12,
  );
  bambooLeaves.castShadow = true;
  let nodeIdx = 0;
  let branchIdx = 0;
  let leafIdx = 0;
  const culmMatrix = new THREE.Matrix4();
  const partMatrix = new THREE.Matrix4();
  const leafColor = new THREE.Color();
  const setLeaf = (
    parent: THREE.Matrix4 | null,
    px: number,
    py: number,
    pz: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
  ) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(0, ry, rz, "XYZ");
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    if (parent) {
      partMatrix.multiplyMatrices(parent, dummy.matrix);
      bambooLeaves.setMatrixAt(leafIdx, partMatrix);
    } else {
      bambooLeaves.setMatrixAt(leafIdx, dummy.matrix);
    }
    leafColor.setHSL(0.26 + Math.random() * 0.04, 0.42, 0.27 + Math.random() * 0.11);
    bambooLeaves.setColorAt(leafIdx, leafColor);
    leafIdx++;
  };
  for (let i = 0; i < bambooCount; i++) {
    const x = -20.8 + Math.random() * 6.6;
    const z = 12.8 + Math.random() * 9.6;
    const h = 3.4 + Math.random() * 1.8;
    // The culm's own lean; every part below is placed in culm space
    // and carried by this matrix, so rings and branches stay attached.
    dummy.position.set(x, 0, z);
    dummy.rotation.set((Math.random() - 0.5) * 0.05, Math.random() * Math.PI, (Math.random() - 0.5) * 0.07, "XYZ");
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    culmMatrix.copy(dummy.matrix);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    culms.setMatrixAt(i, dummy.matrix);
    // Node rings every ~0.55 up the culm, sized to its taper.
    for (let y = 0.5 + Math.random() * 0.2; y < h - 0.15; y += 0.5 + Math.random() * 0.14) {
      const r = 0.085 + (0.062 - 0.085) * (y / h);
      dummy.position.set(0, y, 0);
      dummy.rotation.set(0, 0, 0, "XYZ");
      dummy.scale.set(r * 1.04, r * 0.75, r * 1.04);
      dummy.updateMatrix();
      partMatrix.multiplyMatrices(culmMatrix, dummy.matrix);
      nodes.setMatrixAt(nodeIdx++, partMatrix);
    }
    // Side branches over the upper half, at uneven heights and
    // bearings; each tip droops under a leaf cluster big enough to
    // overlap its neighbours, so the crown reads as one mass.
    const branchCount = 7 + Math.floor(Math.random() * 3);
    for (let j = 0; j < branchCount; j++) {
      const y0 = h * (0.52 + 0.44 * ((j + Math.random() * 0.8) / branchCount));
      const theta = Math.random() * Math.PI * 2;
      const phi = 0.45 + Math.random() * 0.45; // rise above horizontal
      const len = 0.75 + Math.random() * 0.55;
      dummy.position.set(0, y0, 0);
      dummy.rotation.set(0, -theta, -(Math.PI / 2 - phi), "YZX");
      dummy.scale.set(1, len, 1);
      dummy.updateMatrix();
      partMatrix.multiplyMatrices(culmMatrix, dummy.matrix);
      branches.setMatrixAt(branchIdx++, partMatrix);
      const tipX = Math.cos(theta) * Math.cos(phi) * len;
      const tipY = y0 + Math.sin(phi) * len;
      const tipZ = Math.sin(theta) * Math.cos(phi) * len;
      const s = 0.85 + Math.random() * 0.45;
      setLeaf(
        culmMatrix,
        tipX,
        tipY - 0.14 - Math.random() * 0.1,
        tipZ,
        -theta + (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 0.35,
        1.7 * s,
        0.62 * s,
        1.0 * s,
      );
    }
    // Crown cluster swallowing the culm tip, leaning off to one side.
    const crownTheta = Math.random() * Math.PI * 2;
    setLeaf(
      culmMatrix,
      Math.cos(crownTheta) * 0.22,
      h - 0.05,
      Math.sin(crownTheta) * 0.22,
      Math.random() * Math.PI,
      (Math.random() - 0.5) * 0.3,
      1.9,
      0.75,
      1.15,
    );
    // Low sasa leaf cluster at singing height; ササキリ sits on
    // these, so the cluster is recorded as a perch surface. A second
    // smaller cluster overlaps it so the perch reads as a leafy tuft
    // rather than a flat disc; the recorded surface is unchanged.
    const lowX = x + (Math.random() - 0.5) * 0.5;
    const lowY = 0.78 + Math.random() * 0.3;
    const lowZ = z + (Math.random() - 0.5) * 0.5;
    setLeaf(null, lowX, lowY, lowZ, Math.random() * Math.PI, 0, 1.09, 0.32, 0.71);
    setLeaf(
      null,
      lowX + (Math.random() - 0.5) * 0.45,
      lowY + 0.09,
      lowZ + (Math.random() - 0.5) * 0.45,
      Math.random() * Math.PI,
      (Math.random() - 0.5) * 0.3,
      0.78,
      0.3,
      0.55,
    );
    perchSurfaces.push({
      kind: "bamboo",
      cx: lowX,
      cy: lowY,
      cz: lowZ,
      rx: 0.42 * 1.3,
      ry: 0.42 * 0.38,
      rz: 0.42 * 0.85,
    });
    if (i % 3 === 0) colliders.push({ x, z, r: 0.14 });
  }
  nodes.count = nodeIdx;
  branches.count = branchIdx;
  bambooLeaves.count = leafIdx;
  for (const mesh of [culms, nodes, branches, bambooLeaves]) {
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }
  if (bambooLeaves.instanceColor) bambooLeaves.instanceColor.needsUpdate = true;

  // Thicket and garden bushes. Every bush's leaf clusters and
  // twigs are collected in world space and instanced once
  // (after the kudzu mounds below, which share the lists), so
  // all ~49 bushes cost two draw calls. Garden bushes keep the
  // prototype's six satellites per mass; the rest get five.
  const bushClusters: LeafCluster[] = [];
  const bushTwigs: BranchSeg[] = [];
  const addBush = (
    x: number,
    z: number,
    scale: number,
    kind: PerchKind = "thicket",
    record = true,
  ) => {
    const baseY = terrainHeight(x, z);
    const hue = 0.252 + Math.random() * 0.035;
    const blobs = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < blobs; i++) {
      const r = (0.75 - i * 0.08) * scale;
      // First blob is the grounded base; the rest stay low and
      // close enough to merge with it instead of hovering beside it.
      const lx = i === 0 ? 0 : (Math.random() - 0.5) * 0.9 * scale;
      const ly =
        i === 0 ? 0.5 * scale : (0.5 + Math.random() * 0.38) * scale;
      const lz = i === 0 ? 0 : (Math.random() - 0.5) * 0.9 * scale;
      addLeafClusters(
        bushClusters, x + lx, baseY + ly, z + lz, r, hue,
        kind === "garden" ? 6 : 5,
      );
      if (i > 0) {
        bushTwigs.push({
          from: new THREE.Vector3(x, baseY + 0.06, z),
          to: new THREE.Vector3(x + lx * 0.8, baseY + ly - r * 0.3, z + lz * 0.8),
          radius: 0.035 * scale,
        });
      }
      if (record) {
        perchSurfaces.push({
          kind,
          cx: x + lx,
          cy: baseY + ly,
          cz: z + lz,
          rx: r,
          ry: r,
          rz: r,
        });
      }
    }
    // The grounded base blob (radius 0.75 * scale); the side blobs
    // are soft leaves the player can brush past.
    colliders.push({ x, z, r: 0.68 * scale });
    undergrowthPlants.push({
      x, z,
      r0: (kind === "garden" ? 0.78 : 0.68) * scale,
      r1: (kind === "garden" ? 1.18 : 1.08) * scale,
      n: kind === "garden" ? 20 : 5,
      h: kind === "garden" ? [0.16, 0.32] : [0.2, 0.42],
    });
  };
  for (let i = 0; i < 14; i++) addBush(-20 + Math.random() * 9, -24 + Math.random() * 9, 0.9 + Math.random() * 0.7);
  for (let i = 0; i < 11; i++) addBush(15 + Math.random() * 8, -24 + Math.random() * 9, 0.9 + Math.random() * 0.7);
  addBush(-5, 23.5, 1.1);
  addBush(5.5, -16, 1.0);
  // Undergrowth in the walkable mountain forest. Not recorded as
  // perch surfaces: the thicket singers keep to their established
  // patches below, so the deep forest stays quieter than the edge.
  for (let i = 0; i < 18; i++) {
    let bx = -21 + Math.random() * 44;
    if (Math.abs(bx) < 2.4) bx += bx < 0 ? -3 : 3;
    addBush(bx, -32.8 + Math.random() * 6.6, 0.9 + Math.random() * 0.6, "thicket", false);
  }
  // Garden bushes along the fence: カネタタキ's colony and the
  // leaf perchers' garden half sit on these.
  addBush(13.5, 15, 1.0, "garden");
  addBush(16.2, 15.1, 0.95, "garden");
  addBush(18.8, 15, 1.0, "garden");
  addBush(21.5, 15.2, 1.05, "garden");

  // Paddy fields, southwest of the southern extension: two plots
  // of shallow water and rice tufts divided by levees （コバネイナゴ
  // country). The player can wade in; the levees are low ridges.
  const paddyWaterMat = new THREE.MeshStandardMaterial({
    color: "#4a6a5e",
    roughness: 0.25,
    metalness: 0.05,
  });
  for (const [cx, w] of [
    [-16.2, 5.6],
    [-9.8, 5.6],
  ] as const) {
    const plot = new THREE.Mesh(new THREE.PlaneGeometry(w, 5.2), paddyWaterMat);
    plot.rotation.x = -Math.PI / 2;
    plot.position.set(cx, 0.02, 29.5);
    plot.receiveShadow = true;
    group.add(plot);
  }
  const leveeMat = new THREE.MeshStandardMaterial({ color: "#7a8a52", roughness: 1, flatShading: true });
  const addLevee = (cx: number, cz: number, w: number, d: number) => {
    const levee = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), leveeMat);
    levee.position.set(cx, 0.09, cz);
    levee.castShadow = true;
    levee.receiveShadow = true;
    group.add(levee);
  };
  addLevee(-13, 26.8, 13.4, 0.7);
  addLevee(-13, 32.2, 13.4, 0.7);
  addLevee(-19.4, 29.5, 0.7, 6.1);
  addLevee(-13, 29.5, 0.7, 6.1);
  addLevee(-6.6, 29.5, 0.7, 6.1);
  const riceMat = new THREE.MeshStandardMaterial({ color: "#6da653", roughness: 1, flatShading: true });
  const riceGeo = new THREE.ConeGeometry(0.16, 0.62, 5);
  riceGeo.translate(0, 0.3, 0);
  const riceCount = 260;
  const rice = new THREE.InstancedMesh(riceGeo, riceMat, riceCount);
  let riceIdx = 0;
  for (const plotCx of [-16.2, -9.8]) {
    for (let rx = plotCx - 2.4; rx <= plotCx + 2.4 && riceIdx < riceCount; rx += 0.85) {
      for (let rz = 27.3; rz <= 31.8 && riceIdx < riceCount; rz += 0.8) {
        const cx = rx + (Math.random() - 0.5) * 0.25;
        const cz = rz + (Math.random() - 0.5) * 0.25;
        dummy.position.set(cx, 0.02, cz);
        dummy.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI, (Math.random() - 0.5) * 0.25);
        const s = 0.85 + Math.random() * 0.4;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        rice.setMatrixAt(riceIdx, dummy.matrix);
        // Every few tufts is a perch surface: コバネイナゴ sits on
        // the rice by day and rests on it at night.
        if (riceIdx % 3 === 0) {
          perchSurfaces.push({
            kind: "rice",
            cx,
            cy: 0.42,
            cz,
            rx: 0.2,
            ry: 0.26,
            rz: 0.2,
          });
        }
        riceIdx++;
      }
    }
  }
  rice.count = riceIdx;
  rice.instanceMatrix.needsUpdate = true;
  group.add(rice);

  // One big leaf (shared by the broadleaf plants and, scaled
  // down, the kudzu mounds): origin at the petiole, extending +Z with
  // length 1. Heart-shaped base, widest a little before the
  // middle, pointed tip; the blade arches up then droops, the
  // edges fold down from a raised midrib, and vertex colours
  // lighten the midrib vein against darker edges.
  const makeLeafGeo = (lenSegs: number, widSegs: number, width: number) => {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= lenSegs; i++) {
      const t = i / lenSegs;
      const halfW =
        width * Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * t)), 0.75);
      const arch = 0.16 * Math.sin(t * Math.PI * 0.8) - 0.22 * t * t;
      for (let j = 0; j <= widSegs; j++) {
        const u = (j / widSegs) * 2 - 1;
        const x = u * halfW;
        const y =
          arch -
          0.09 * Math.pow(Math.abs(u), 1.6) * (halfW / width) +
          0.015 * (1 - Math.abs(u));
        positions.push(x, y, t);
        const vein = Math.max(0, 1 - Math.abs(u) / 0.16);
        colors.push(
          0.8 + 0.2 * vein,
          0.88 + 0.12 * vein,
          0.76 + 0.14 * vein,
        );
      }
    }
    for (let i = 0; i < lenSegs; i++) {
      for (let j = 0; j < widSegs; j++) {
        const a = i * (widSegs + 1) + j;
        const b = a + widSegs + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };
  const bigLeafGeo = makeLeafGeo(9, 6, 0.3);
  // Crop leaves: same blade, wider and rounder, far fewer
  // segments — a field of rosettes instances ~2000 of these.
  const cropLeafGeo = makeLeafGeo(5, 4, 0.37);

  // Kudzu mounds along the forest edge: vine heaps （ツチイナゴ
  // country), distinct from the thicket bushes. The mound body
  // uses the same leaf clusters as the bushes (flattened, barely
  // lighter — the v0.6.9 mounds read pale mint next to them),
  // and the whole surface is covered with many small kudzu
  // leaves (the broadleaf leaf geometry scaled down) overlapping
  // at uneven angles and heights, with a few vine stems snaking
  // over the top, so it reads as a vine heap rather than a bush
  // with a few flat lily-pad leaves stuck on. Clusters join the
  // shared bush lists; leaves and vines are instanced separately
  // with per-instance colour. Perch surfaces and the collider
  // are unchanged.
  const kudzuLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const kudzuStemMat = new THREE.MeshStandardMaterial({
    color: "#6b7a44",
    roughness: 1,
    flatShading: true,
  });
  interface KudzuLeaf {
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    len: number;
    color: THREE.Color;
  }
  const kudzuLeaves: KudzuLeaf[] = [];
  const kudzuVines: BranchSeg[] = [];
  const addKudzu = (x: number, z: number, scale: number) => {
    const baseY = terrainHeight(x, z);
    const hue = 0.254 + Math.random() * 0.03;
    const blobs: { x: number; y: number; z: number; r: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const r = (0.85 - i * 0.06) * scale;
      const lx = i === 0 ? 0 : (Math.random() - 0.5) * 1.7 * scale;
      const ly = i === 0 ? 0.55 * scale : (0.4 + Math.random() * 0.55) * scale;
      const lz = i === 0 ? 0 : (Math.random() - 0.5) * 1.1 * scale;
      addLeafClusters(
        bushClusters, x + lx, baseY + ly, z + lz, r, hue, 5, 0.005, 0.72,
      );
      perchSurfaces.push({
        kind: "kudzu",
        cx: x + lx,
        cy: baseY + ly,
        cz: z + lz,
        rx: r,
        ry: r * 0.72,
        rz: r,
      });
      blobs.push({ x: x + lx, y: baseY + ly, z: z + lz, r });
    }
    // Small leaves over the whole surface. Half are scattered
    // over the mound's dome (so the top is evenly covered from
    // overhead), half over the individual blob surfaces (so the
    // sides are covered too). Each leaf points roughly outward
    // and droops more the lower it sits, with enough scatter in
    // yaw, pitch, roll and height that none of them look pasted
    // flat. Colour stays in the bushes' range, a touch lighter
    // toward the top.
    const pushKudzuLeaf = (
      px: number, py: number, pz: number, azimuth: number, topness: number,
    ) => {
      clusterColor.setHSL(
        hue + (Math.random() - 0.5) * 0.03,
        0.38 + Math.random() * 0.12,
        0.145 + topness * 0.065 + Math.random() * 0.035,
      );
      kudzuLeaves.push({
        x: px,
        y: Math.max(baseY + 0.06 * scale, py),
        z: pz,
        yaw: Math.PI / 2 - azimuth + (Math.random() - 0.5) * 0.9,
        pitch: -0.15 + (1 - topness) * 0.75 + (Math.random() - 0.5) * 0.45,
        roll: (Math.random() - 0.5) * 1.1,
        len: (0.28 + Math.random() * 0.16) * scale,
        color: clusterColor.clone(),
      });
    };
    for (let i = 0; i < 34; i++) {
      const azimuth = Math.random() * Math.PI * 2;
      const f = Math.sqrt(Math.random()) * 0.95;
      const dome = Math.sqrt(Math.max(0, 1 - f * f));
      pushKudzuLeaf(
        x + Math.cos(azimuth) * f * 1.5 * scale,
        baseY + (0.22 + 0.96 * dome + (Math.random() - 0.5) * 0.12) * scale,
        z + Math.sin(azimuth) * f * 1.0 * scale,
        azimuth,
        dome,
      );
    }
    for (let i = 0; i < 42; i++) {
      const blob = blobs[
        Math.floor(Math.pow(Math.random(), 0.8) * blobs.length)
      ] as (typeof blobs)[number];
      const azimuth = Math.random() * Math.PI * 2;
      const elev = -0.12 + Math.pow(Math.random(), 0.65) * 1.45;
      const ce = Math.cos(elev);
      const se = Math.sin(elev);
      const surf = 0.8 + Math.random() * 0.14;
      pushKudzuLeaf(
        blob.x + Math.cos(azimuth) * ce * blob.r * surf,
        blob.y + se * blob.r * 0.72 * surf,
        blob.z + Math.sin(azimuth) * ce * blob.r * surf,
        azimuth,
        Math.min(1, Math.max(0, se)),
      );
    }
    // A few young shoots standing up near the top, smaller and
    // lighter, like kudzu tips still unfurling.
    for (let i = 0; i < 6; i++) {
      const azimuth = Math.random() * Math.PI * 2;
      const f = Math.random() * 0.45;
      clusterColor.setHSL(
        hue + 0.01,
        0.4 + Math.random() * 0.1,
        0.24 + Math.random() * 0.04,
      );
      kudzuLeaves.push({
        x: x + Math.cos(azimuth) * f * 1.5 * scale,
        y: baseY + (1.02 + Math.random() * 0.18) * scale,
        z: z + Math.sin(azimuth) * f * 1.0 * scale,
        yaw: Math.PI / 2 - azimuth + (Math.random() - 0.5) * 0.8,
        pitch: -0.7 + Math.random() * 0.35,
        roll: (Math.random() - 0.5) * 0.7,
        len: (0.2 + Math.random() * 0.09) * scale,
        color: clusterColor.clone(),
      });
    }
    // Vine stems snaking from near the top down over the dome,
    // drifting sideways as they go, half-buried in the leaf
    // layer so the heap reads as something that crawled up.
    for (let i = 0; i < 7; i++) {
      let azimuth = Math.random() * Math.PI * 2;
      let f = 0.12 + Math.random() * 0.15;
      const vinePoint = (): THREE.Vector3 => {
        const dome = Math.sqrt(Math.max(0, 1 - f * f));
        return new THREE.Vector3(
          x + Math.cos(azimuth) * f * 1.5 * scale,
          baseY + (0.2 + 0.96 * dome) * scale,
          z + Math.sin(azimuth) * f * 1.0 * scale,
        );
      };
      let prev = vinePoint();
      for (let s = 0; s < 3; s++) {
        f += 0.2 + Math.random() * 0.08;
        azimuth += (Math.random() - 0.5) * 0.55;
        const next = vinePoint();
        kudzuVines.push({ from: prev, to: next, radius: 0.016 * scale });
        prev = next;
      }
    }
    colliders.push({ x, z, r: 1.05 * scale });
    undergrowthPlants.push({
      x, z, r0: 0.95 * scale, r1: 1.35 * scale, n: 8, h: [0.2, 0.42],
    });
  };
  addKudzu(-16, -18.6, 1.15);
  addKudzu(-6, -18.2, 1.0);
  addKudzu(4, -18.6, 1.1);
  addKudzu(14, -18.2, 1.0);
  addKudzu(20.5, -15.5, 0.9);
  // All bushes and kudzu mounds, instanced once.
  group.add(buildClusterMesh(bushClusters));
  group.add(buildBranchMesh(bushTwigs, trunkMat));
  {
    const leaves = new THREE.InstancedMesh(
      bigLeafGeo,
      kudzuLeafMat,
      kudzuLeaves.length,
    );
    const d = new THREE.Object3D();
    d.rotation.order = "YXZ";
    kudzuLeaves.forEach((leaf, i) => {
      d.position.set(leaf.x, leaf.y, leaf.z);
      d.rotation.set(leaf.pitch, leaf.yaw, leaf.roll);
      d.scale.setScalar(leaf.len);
      d.updateMatrix();
      leaves.setMatrixAt(i, d.matrix);
      leaves.setColorAt(i, leaf.color);
    });
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    group.add(leaves);
  }
  group.add(buildBranchMesh(kudzuVines, kudzuStemMat));

  // Broadleaf plants （オンブバッタ country): low leafy plants in
  // the garden, along the hedge and forest edge, and by the
  // southern habitats so night-resting grasshoppers have
  // somewhere to climb. Kudzu / itadori-like: a handful of big
  // leaves on stems, drooping and overlapping at uneven heights
  // and angles, so the plant reads as broad leaves (with a
  // surface on top for the grasshopper to sit on) rather than
  // another bush blob — and not as a succulent, which the old
  // flat bright radial leaves did. One instanced leaf geometry
  // for all 14 plants; the perch surface and collider are
  // unchanged.
  const broadleafLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const broadleafStemMat = new THREE.MeshStandardMaterial({
    color: "#55663a",
    roughness: 1,
    flatShading: true,
  });
  const broadleafLeafGeo = bigLeafGeo;
  interface BroadleafLeaf {
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    len: number;
    color: THREE.Color;
  }
  const broadleafLeaves: BroadleafLeaf[] = [];
  const broadleafStems: BranchSeg[] = [];
  const addBroadleaf = (x: number, z: number, scale = 1) => {
    const baseY = terrainHeight(x, z);
    const hue = 0.262 + Math.random() * 0.03;
    // Big drooping leaves at uneven angles and heights — the
    // azimuth advances by a random step each time so the plant
    // never settles into radial symmetry. Lower leaves are
    // longer and droop more; the top ones lie flatter, keeping
    // a leaf surface around the perch height.
    const leaves = 8 + Math.floor(Math.random() * 2);
    let angle = Math.random() * Math.PI * 2;
    for (let i = 0; i < leaves; i++) {
      angle += (Math.PI * 2 / leaves) * (0.55 + Math.random() * 0.9);
      const h = 0.34 + Math.random() * 0.28;
      const topness = (h - 0.34) / 0.28;
      const baseDist = (0.04 + Math.random() * 0.1) * scale;
      const bx = x + Math.cos(angle) * baseDist;
      const bz = z + Math.sin(angle) * baseDist;
      const by = baseY + h * scale;
      clusterColor.setHSL(
        hue + (Math.random() - 0.5) * 0.02,
        0.4 + Math.random() * 0.12,
        0.19 + topness * 0.07 + Math.random() * 0.03,
      );
      broadleafLeaves.push({
        x: bx, y: by, z: bz,
        yaw: Math.PI / 2 - angle,
        pitch: 0.05 + Math.random() * 0.34 - topness * 0.16,
        roll: (Math.random() - 0.5) * 0.7,
        len: (0.48 + Math.random() * 0.18 - topness * 0.05) * scale,
        color: clusterColor.clone(),
      });
      broadleafStems.push({
        from: new THREE.Vector3(
          x + Math.cos(angle) * 0.03 * scale,
          baseY + 0.02,
          z + Math.sin(angle) * 0.03 * scale,
        ),
        to: new THREE.Vector3(bx, by, bz),
        radius: 0.022 * scale,
      });
    }
    // A couple of young upright leaves in the middle, smaller
    // and lighter, like a kudzu shoot still unfurling.
    const young = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < young; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = 0.44 + Math.random() * 0.16;
      const bx = x + Math.cos(a) * 0.05 * scale;
      const bz = z + Math.sin(a) * 0.05 * scale;
      const by = baseY + h * scale;
      clusterColor.setHSL(
        hue + 0.01,
        0.42 + Math.random() * 0.1,
        0.26 + Math.random() * 0.04,
      );
      broadleafLeaves.push({
        x: bx, y: by, z: bz,
        yaw: Math.PI / 2 - a,
        pitch: -0.55 + Math.random() * 0.3,
        roll: (Math.random() - 0.5) * 0.6,
        len: (0.3 + Math.random() * 0.1) * scale,
        color: clusterColor.clone(),
      });
      broadleafStems.push({
        from: new THREE.Vector3(x, baseY + 0.02, z),
        to: new THREE.Vector3(bx, by, bz),
        radius: 0.018 * scale,
      });
    }
    perchSurfaces.push({
      kind: "broadleaf",
      cx: x,
      cy: baseY + 0.55 * scale,
      cz: z,
      rx: 0.62 * scale,
      ry: 0.3 * scale,
      rz: 0.62 * scale,
    });
    colliders.push({ x, z, r: 0.32 * scale });
  };
  addBroadleaf(12.5, 16.8, 1.1);
  addBroadleaf(15.2, 17.6, 1.0);
  addBroadleaf(22.2, 17.2, 1.05);
  addBroadleaf(7.5, -8, 1.0);
  addBroadleaf(7.5, 0.5, 1.1);
  addBroadleaf(7.5, 8.5, 1.0);
  addBroadleaf(-10.5, -17.2, 1.05);
  addBroadleaf(0.5, -17.5, 1.0);
  addBroadleaf(10.5, -17.2, 1.05);
  addBroadleaf(-6.2, 25.6, 1.0);
  addBroadleaf(11.2, 25.4, 1.05);
  addBroadleaf(23, 25.2, 1.0);
  addBroadleaf(-5.8, 32.8, 1.0);
  addBroadleaf(12.8, 33.2, 1.0);
  {
    const mesh = new THREE.InstancedMesh(
      broadleafLeafGeo,
      broadleafLeafMat,
      broadleafLeaves.length,
    );
    const d = new THREE.Object3D();
    d.rotation.order = "YXZ";
    broadleafLeaves.forEach((leaf, i) => {
      d.position.set(leaf.x, leaf.y, leaf.z);
      d.rotation.set(leaf.pitch, leaf.yaw, leaf.roll);
      d.scale.setScalar(leaf.len);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      mesh.setColorAt(i, leaf.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.add(buildBranchMesh(broadleafStems, broadleafStemMat));

  // The crop field east of the hedge （ハタケノウマオイ country).
  // It used to be green icosahedron mounds in a grid — a mystery
  // field. Now the soil ridges （畝） are real low mounds running
  // north-south, split by the two cross paths painted in the
  // ground texture into three plots, and each plot grows a
  // different leafy vegetable as a rosette of individual leaves:
  // cabbage (flat outer leaves, pale heart) in the north,
  // komatsuna (upright leaves on pale petioles) in the middle,
  // daikon greens (long drooping blue-green leaves) in the
  // south. Plant positions, sizes and the recorded perch
  // surfaces are exactly the old mounds'; only the look changed.
  // Ridges, leaves and petioles are three instanced meshes.
  const cropLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const cropStemMat = new THREE.MeshStandardMaterial({
    color: "#a8bf7e",
    roughness: 1,
    flatShading: true,
  });
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: "#7d6248",
    roughness: 1,
    flatShading: true,
    vertexColors: true,
  });
  {
    // One ridge segment, 8m long: a rounded-top soil mound
    // (0.78 wide, 0.14 high) tapering at both ends where it
    // meets a cross path, with clod-sized height and colour
    // jitter along its length so it is not an extruded bar.
    const cross: readonly (readonly [number, number, number])[] = [
      // x, height, shade multiplier (dark furrow edge, pale top)
      [-0.39, 0.0, 0.52], [-0.34, 0.07, 0.72], [-0.22, 0.12, 0.92],
      [0, 0.14, 1.05],
      [0.22, 0.12, 0.92], [0.34, 0.07, 0.72], [0.39, 0.0, 0.52],
    ];
    const hash = (a: number, b: number) =>
      Math.abs(Math.sin(a * 127.1 + b * 311.7) * 43758.5453) % 1;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const zSegs = 16;
    for (let i = 0; i <= zSegs; i++) {
      const z = -4 + (i / zSegs) * 8;
      const endDist = Math.min(z + 4, 4 - z);
      const taper = Math.min(1, endDist / 0.45);
      const hF = 0.18 + 0.82 * taper * taper * (3 - 2 * taper);
      cross.forEach(([cx, cy, shade], j) => {
        const jitter = 1 + (hash(i, j) - 0.5) * 0.14;
        positions.push(
          cx * (0.75 + 0.25 * hF) + (hash(j, i + 40) - 0.5) * 0.02,
          cy * hF * jitter,
          z,
        );
        const m = shade * (0.86 + hash(i + 80, j) * 0.26);
        colors.push(m, m * (0.94 + hash(i, j + 9) * 0.08), m * 0.88);
      });
    }
    for (let i = 0; i < zSegs; i++) {
      for (let j = 0; j < cross.length - 1; j++) {
        const a = i * cross.length + j;
        const b = a + cross.length;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const ridgeGeo = new THREE.BufferGeometry();
    ridgeGeo.setAttribute(
      "position", new THREE.Float32BufferAttribute(positions, 3),
    );
    ridgeGeo.setAttribute(
      "color", new THREE.Float32BufferAttribute(colors, 3),
    );
    ridgeGeo.setIndex(indices);
    ridgeGeo.computeVertexNormals();
    // Ten rows, three plots each (gaps at the cross paths).
    const plots: readonly (readonly [number, number])[] = [
      [-8.75, 8], [-0.55, 7.4], [7.25, 7.2],
    ];
    const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, 30);
    const d = new THREE.Object3D();
    let ridgeIdx = 0;
    for (let row = 0; row < 10; row++) {
      for (const [cz, len] of plots) {
        d.position.set(12.9 + row * 1.15, 0, cz);
        d.rotation.set(0, Math.random() < 0.5 ? 0 : Math.PI, 0);
        d.scale.set(0.96 + Math.random() * 0.08, 0.92 + Math.random() * 0.16, len / 8);
        d.updateMatrix();
        ridges.setMatrixAt(ridgeIdx, d.matrix);
        clusterColor.setHSL(0.08, 0.18, 0.9 + Math.random() * 0.12);
        ridges.setColorAt(ridgeIdx, clusterColor);
        ridgeIdx++;
      }
    }
    ridges.instanceMatrix.needsUpdate = true;
    if (ridges.instanceColor) ridges.instanceColor.needsUpdate = true;
    ridges.castShadow = true;
    ridges.receiveShadow = true;
    group.add(ridges);
  }
  interface CropLeaf {
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    len: number; wid: number;
    color: THREE.Color;
  }
  const cropLeaves: CropLeaf[] = [];
  const cropStems: BranchSeg[] = [];
  for (let x = 12.9; x < 23.4; x += 1.15) {
    const rowHue = (Math.random() - 0.5) * 0.02;
    for (let z = -12.4; z < 10.6; z += 1.05) {
      const cx = x + (Math.random() - 0.5) * 0.2;
      const cz = z + (Math.random() - 0.5) * 0.3;
      const s = 0.8 + Math.random() * 0.55;
      // ハタケノウマオイ sings from on top of a crop plant;
      // the recorded surface is the old mound's, unchanged.
      perchSurfaces.push({
        kind: "crop",
        cx,
        cy: 0.16,
        cz,
        rx: 0.34 * s,
        ry: 0.34 * s * 0.62,
        rz: 0.34 * s,
      });
      const ps = 0.85 + (s - 0.8) * 0.6; // rosette scale
      const plantHue = rowHue + (Math.random() - 0.5) * 0.015;
      let angle = Math.random() * Math.PI * 2;
      const leaf = (
        count: number,
        baseY: number,
        baseDist: number,
        lenMin: number, lenMax: number,
        pitchMin: number, pitchMax: number,
        wid: number,
        hue: number, sat: number, lightMin: number, lightMax: number,
        stems = false,
      ) => {
        for (let i = 0; i < count; i++) {
          angle += (Math.PI * 2 / count) * (0.55 + Math.random() * 0.9);
          const bx = cx + Math.cos(angle) * baseDist * ps;
          const bz = cz + Math.sin(angle) * baseDist * ps;
          clusterColor.setHSL(
            hue + plantHue + (Math.random() - 0.5) * 0.015,
            sat + (Math.random() - 0.5) * 0.08,
            lightMin + Math.random() * (lightMax - lightMin),
          );
          cropLeaves.push({
            x: bx, y: baseY, z: bz,
            yaw: Math.PI / 2 - angle,
            pitch: pitchMin + Math.random() * (pitchMax - pitchMin),
            roll: (Math.random() - 0.5) * 0.55,
            len: (lenMin + Math.random() * (lenMax - lenMin)) * ps,
            wid: wid * (0.85 + Math.random() * 0.3),
            color: clusterColor.clone(),
          });
          if (stems) {
            cropStems.push({
              from: new THREE.Vector3(cx, 0.11, cz),
              to: new THREE.Vector3(bx, baseY, bz),
              radius: 0.013 * ps,
            });
          }
        }
      };
      if (cz < -4.5) {
        // Cabbage: blue-green outer leaves lying flat, paler
        // leaves cupping up, a pale heart in the middle.
        leaf(7, 0.1, 0.04, 0.44, 0.54, 0.18, 0.42, 1.3, 0.305, 0.38, 0.16, 0.22);
        leaf(5, 0.15, 0.03, 0.3, 0.38, -0.45, -0.12, 1.15, 0.31, 0.34, 0.24, 0.3);
        leaf(3, 0.18, 0.01, 0.17, 0.22, -0.85, -0.55, 0.95, 0.3, 0.28, 0.34, 0.4);
      } else if (cz < 3.4) {
        // Komatsuna: narrower leaves standing up on pale
        // petioles, brighter and yellower than the cabbage.
        leaf(8, 0.16, 0.06, 0.34, 0.44, -0.72, -0.34, 0.55, 0.265, 0.48, 0.21, 0.29, true);
        leaf(2, 0.18, 0.02, 0.2, 0.27, -0.95, -0.65, 0.5, 0.27, 0.46, 0.3, 0.36, true);
      } else {
        // Daikon greens: long blue-green leaves drooping out
        // over the ridge, younger ones up in the middle.
        leaf(8, 0.11, 0.04, 0.48, 0.58, 0.05, 0.34, 0.95, 0.295, 0.42, 0.15, 0.22);
        leaf(4, 0.15, 0.02, 0.3, 0.38, -0.55, -0.25, 0.8, 0.29, 0.42, 0.23, 0.29);
      }
    }
  }
  {
    const mesh = new THREE.InstancedMesh(
      cropLeafGeo, cropLeafMat, cropLeaves.length,
    );
    const d = new THREE.Object3D();
    d.rotation.order = "YXZ";
    cropLeaves.forEach((leaf, i) => {
      d.position.set(leaf.x, leaf.y, leaf.z);
      d.rotation.set(leaf.pitch, leaf.yaw, leaf.roll);
      d.scale.set(leaf.len * leaf.wid, leaf.len, leaf.len);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      mesh.setColorAt(i, leaf.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.add(buildBranchMesh(cropStems, cropStemMat));

  // Hedge row east of the path: every segment is the trimmed
  // hedge prototyped at the southern end — flat-ish faces and
  // a level top, clearly different from the uneven bush
  // clusters. Width matches the old blob's face (and the
  // unchanged collider), so hedge-face insects sit on the
  // trimmed face. The segment geometries (each with its own
  // mottling seed) are merged into one mesh below.
  const hedgeTrimMat = new THREE.MeshStandardMaterial({
    color: "#47703a",
    roughness: 1,
    flatShading: true,
    vertexColors: true,
  });
  const trimmedHedgeGeo = (seed: number): THREE.BufferGeometry => {
    // A rounded box, not a crate: vertices are pulled onto the
    // surface of a box whose edges are rounded with a generous
    // radius across the top and sides (where the eye reads the
    // silhouette) and a small one at the segment ends, so the
    // row still reads as one continuous hedge. The dense grid
    // plus flat shading turns the surface into small leaf-sized
    // facets; the faces and the level top stay flat enough to
    // read as clipped, unlike the uneven bush clusters.
    const half = { x: 1.14, y: 0.89, z: 1.04 };
    const round = { x: 0.5, y: 0.44, z: 0.18 };
    const geo = new THREE.BoxGeometry(
      half.x * 2, half.y * 2, half.z * 2, 14, 10, 12,
    );
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const hash3 = (x: number, y: number, z: number): number =>
      Math.abs(
        Math.sin(x * 37.7 + y * 61.3 + z * 23.9) * 43758.5453,
      ) % 1;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const t01 = (py + half.y) / (half.y * 2);
      // Clamp to the inner box; the offset beyond it, scaled by
      // the rounding radii, decides how far the vertex is pulled
      // in. On a face centre the pull is nil, at an edge or
      // corner it rounds the silhouette off.
      const ix = THREE.MathUtils.clamp(px, -(half.x - round.x), half.x - round.x);
      const iy = THREE.MathUtils.clamp(py, -(half.y - round.y), half.y - round.y);
      const iz = THREE.MathUtils.clamp(pz, -(half.z - round.z), half.z - round.z);
      const ox = px - ix;
      const oy = py - iy;
      const oz = pz - iz;
      const q = Math.hypot(ox / round.x, oy / round.y, oz / round.z);
      const pull = q > 1 ? 1 / q : 1;
      let x = ix + ox * pull;
      let y = iy + oy * pull;
      let z = iz + oz * pull;
      // Approximate outward normal of the rounded surface.
      const nx = ox / (round.x * round.x);
      const ny = oy / (round.y * round.y);
      const nz = oz / (round.z * round.z);
      const nl = Math.hypot(nx, ny, nz) || 1;
      // Clipped-leaf unevenness: leaf-clump patches (~0.45 m)
      // plus fine per-vertex jitter, hashed by position so the
      // duplicated vertices of adjoining faces agree and no
      // cracks open. Mostly inward, so the surface never bulges
      // past the old envelope the perch anchors were set for.
      const clump = hash3(
        Math.floor(px * 3.2) + seed, Math.floor(py * 3.2), Math.floor(pz * 3.2),
      );
      const fine = hash3(
        Math.round(px * 40) + seed * 7, Math.round(py * 40), Math.round(pz * 40),
      );
      const bump = Math.min(0.03, (clump - 0.62) * 0.095 + (fine - 0.5) * 0.04);
      x += (nx / nl) * bump;
      y += (ny / nl) * bump;
      z += (nz / nl) * bump;
      // Slight taper toward the top, as before.
      x *= 1 - 0.13 * t01;
      pos.setXYZ(i, x, y, z);
      // Vertex tint multipliers: bright clipped top, darker
      // sides, with strong patch-to-patch mottling and a hint of
      // hue drift (yellow-green patches against deep green) so
      // the surface reads as a mass of leaves. Multiplies the
      // material colour, so the autumn tint keeps working.
      const topness = Math.max(0, ny / nl);
      const face = 0.8 + topness * 0.62 + Math.abs(nx / nl) * 0.1;
      const mottle =
        (0.6 + clump * 0.68) * (0.84 + fine * 0.3) * (0.8 + t01 * 0.34);
      const m = face * mottle;
      const hueDrift = hash3(
        Math.floor(px * 3.2) + 17 + seed, Math.floor(py * 3.2), Math.floor(pz * 3.2),
      );
      colors[i * 3] = m * (0.84 + hueDrift * 0.34);
      colors[i * 3 + 1] = m;
      colors[i * 3 + 2] = m * (0.72 + (1 - hueDrift) * 0.3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  };
  {
    const segGeos: THREE.BufferGeometry[] = [];
    for (let z = -12; z <= 12; z += 2.05) {
      const geo = trimmedHedgeGeo(Math.round(z * 10));
      geo.translate(9, terrainHeight(9, z) + 0.89, z);
      segGeos.push(geo);
      colliders.push({ x: 9, z, r: 1.15 });
      perchSurfaces.push({
        kind: "hedge",
        cx: 9,
        cy: terrainHeight(9, z) + 0.85,
        cz: z,
        rx: 1.35 * 0.95,
        ry: 1.35 * 0.82,
        rz: 1.35 * 0.95,
      });
    }
    // Merge the segments into one geometry (one draw call for
    // the whole row) without losing each segment's mottling.
    const attrs = ["position", "normal", "color", "uv"] as const;
    const merged = new THREE.BufferGeometry();
    for (const name of attrs) {
      const itemSize = (segGeos[0] as THREE.BufferGeometry)
        .getAttribute(name).itemSize;
      const total = segGeos.reduce(
        (sum, g) => sum + g.getAttribute(name).count, 0,
      );
      const array = new Float32Array(total * itemSize);
      let offset = 0;
      for (const g of segGeos) {
        const attr = g.getAttribute(name);
        array.set(attr.array as Float32Array, offset);
        offset += attr.count * itemSize;
      }
      merged.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
    }
    const indices: number[] = [];
    let vertexOffset = 0;
    for (const g of segGeos) {
      const index = g.getIndex() as THREE.BufferAttribute;
      for (let i = 0; i < index.count; i++) {
        indices.push(index.getX(i) + vertexOffset);
      }
      vertexOffset += g.getAttribute("position").count;
    }
    merged.setIndex(indices);
    const hedge = new THREE.Mesh(merged, hedgeTrimMat);
    hedge.castShadow = true;
    hedge.receiveShadow = true;
    group.add(hedge);
  }

  // Undergrowth at the feet of the trees, bushes and kudzu
  // mounds (registered in undergrowthPlants as they were
  // placed) and along both faces of the hedge: the same
  // crossed-card tufts as the meadows (shared material, so
  // wind sway and autumn tint apply), in one instanced mesh.
  // Kept low in the garden, taller in the forest.
  {
    const spots: { x: number; z: number; h: readonly [number, number] }[] = [];
    for (const p of undergrowthPlants) {
      for (let i = 0; i < p.n; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = p.r0 + Math.random() * (p.r1 - p.r0);
        spots.push({
          x: p.x + Math.cos(a) * r,
          z: p.z + Math.sin(a) * r,
          h: p.h,
        });
      }
    }
    for (let i = 0; i < 110; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      spots.push({
        x: 9 + side * (1.28 + Math.random() * 0.35),
        z: -12.8 + Math.random() * 25.6,
        h: [0.16, 0.32],
      });
    }
    const kept = spots.filter((s) => !grassExcluded(s.x, s.z));
    const tufts = new THREE.InstancedMesh(
      grassTuftGeometry("lawn"),
      grassMat,
      kept.length,
    );
    kept.forEach((s, i) => {
      const widthScale = (0.42 + Math.random() * 0.16) / 0.64;
      dummy.position.set(s.x, terrainHeight(s.x, s.z) - 0.015, s.z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.16,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.16,
      );
      dummy.scale.set(
        widthScale,
        (s.h[0] + Math.random() * (s.h[1] - s.h[0])) / 0.62,
        widthScale * (0.72 + Math.random() * 0.55),
      );
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
      color.setHSL(
        0.23 + Math.random() * 0.06,
        0.34 + Math.random() * 0.18,
        0.72 + Math.random() * 0.2,
      );
      tufts.setColorAt(i, color);
    });
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    tufts.receiveShadow = true;
    group.add(tufts);
  }

  // House in the southeast garden, front door facing south
  // (v0.6.0): the group is rotated a half turn so the door and
  // windows, modelled on the local north wall (-z), end up on
  // the south wall facing the front garden and the path spur.
  // Footprint is 6.4 (x) by 5 (z). The interior (floor, bed,
  // desk + PC, bookshelf) lives inside the same footprint; the
  // walls are double-sided so first person indoors sees them,
  // and overhead the game fades wall/roof away.
  const house = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({
    color: "#e6dbc4",
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const walls = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.1, 5), wallMat);
  walls.position.y = 1.55;
  walls.castShadow = true;
  house.add(walls);
  const roofMat = new THREE.MeshStandardMaterial({
    color: "#6b4a3a",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Rotate the 4-sided cone in geometry space BEFORE scaling it
  // to the footprint's proportions. Doing rotation.y + scale on
  // the mesh composes as R*S, so the scale axes rotate with the
  // cone and the roof base comes out as a skewed diamond whose
  // corners overhang the walls unevenly (the visible ズレ).
  // Baked in this order the base is an axis-aligned rectangle:
  // half-extents 3.88 (x) by 3.05 (z) over walls of 3.2 by 2.5,
  // i.e. even eaves all round, base flush with the wall top.
  const roofGeo = new THREE.ConeGeometry(4.9, 2.1, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.scale(1.12, 1, 0.88);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 4.15;
  roof.castShadow = true;
  house.add(roof);
  const windowMat = new THREE.MeshStandardMaterial({
    color: "#3a3f4a",
    emissive: "#ffb84d",
    emissiveIntensity: 0,
    roughness: 0.4,
  });
  for (const dx of [-1.9, 1.9]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.05, 0.08), windowMat);
    win.position.set(dx, 1.75, -2.54);
    house.add(win);
  }
  const doorMat = new THREE.MeshStandardMaterial({ color: "#7a5a3c", roughness: 0.9 });
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.9, 0.08), doorMat);
  door.position.set(0, 0.95, -2.54);
  house.add(door);
  const houseMats = [wallMat, roofMat, windowMat, doorMat];
  house.position.set(HOUSE.cx, 0, HOUSE.cz);
  house.rotation.y = Math.PI;
  group.add(house);
  colliders.push({ x: HOUSE.cx, z: HOUSE.cz, r: 0, hx: HOUSE.hx, hz: HOUSE.hz });

  // Interior: wooden floor and a rug over the painted ground.
  const interior = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(6.2, 4.8),
    new THREE.MeshStandardMaterial({ color: "#9a7648", roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(HOUSE.cx, 0.03, HOUSE.cz);
  floor.receiveShadow = true;
  interior.add(floor);
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.8),
    new THREE.MeshStandardMaterial({ color: "#7a4a52", roughness: 1 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(19.6, 0.045, 21.9);
  interior.add(rug);
  const woodMat = new THREE.MeshStandardMaterial({ color: "#7a5a3c", roughness: 0.9 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: "#5d4430", roughness: 0.9 });
  const furnitureColliders: Collider[] = [];
  const addBox = (
    parent: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  // Bed along the west wall: frame, mattress, blanket, pillow.
  addBox(interior, 1.15, 0.32, 2.15, HOUSE.bed.x, 0.16, HOUSE.bed.z, darkWoodMat);
  addBox(
    interior, 1.05, 0.22, 2.05, HOUSE.bed.x, 0.42, HOUSE.bed.z,
    new THREE.MeshStandardMaterial({ color: "#e8e2d2", roughness: 1 }),
  );
  addBox(
    interior, 1.08, 0.12, 1.35, HOUSE.bed.x, 0.52, HOUSE.bed.z + 0.32,
    new THREE.MeshStandardMaterial({ color: "#5d7a9a", roughness: 1 }),
  );
  addBox(
    interior, 0.7, 0.16, 0.45, HOUSE.bed.x, 0.58, HOUSE.bed.z - 0.72,
    new THREE.MeshStandardMaterial({ color: "#f4efe2", roughness: 1 }),
  );
  addBox(interior, 1.15, 0.85, 0.1, HOUSE.bed.x, 0.55, HOUSE.bed.z - 1.1, darkWoodMat);
  furnitureColliders.push({ x: HOUSE.bed.x, z: HOUSE.bed.z, r: 0, hx: 0.58, hz: 1.08 });
  // Desk with a PC against the north wall, east side.
  addBox(interior, 1.7, 0.08, 0.85, HOUSE.pc.x, 0.74, HOUSE.pc.z, woodMat);
  for (const [lx, lz] of [[-0.78, -0.34], [0.78, -0.34], [-0.78, 0.34], [0.78, 0.34]] as const) {
    addBox(interior, 0.08, 0.72, 0.08, HOUSE.pc.x + lx, 0.36, HOUSE.pc.z + lz, darkWoodMat);
  }
  addBox(interior, 0.95, 0.62, 0.06, HOUSE.pc.x, 1.18, HOUSE.pc.z - 0.24, darkWoodMat);
  const screen = addBox(
    interior, 0.86, 0.53, 0.03, HOUSE.pc.x, 1.18, HOUSE.pc.z - 0.2,
    new THREE.MeshStandardMaterial({
      color: "#1c2a3a",
      emissive: "#7ab8d8",
      emissiveIntensity: 0.85,
      roughness: 0.35,
    }),
  );
  screen.castShadow = false;
  addBox(interior, 0.8, 0.04, 0.3, HOUSE.pc.x, 0.8, HOUSE.pc.z + 0.16, darkWoodMat);
  // Chair in front of the desk.
  addBox(interior, 0.48, 0.07, 0.46, HOUSE.pc.x, 0.46, HOUSE.pc.z + 0.78, woodMat);
  addBox(interior, 0.48, 0.55, 0.07, HOUSE.pc.x, 0.78, HOUSE.pc.z + 1.0, woodMat);
  furnitureColliders.push({ x: HOUSE.pc.x, z: HOUSE.pc.z + 0.25, r: 0, hx: 0.85, hz: 0.75 });
  // Bookshelf against the east wall: the recording zukan lives
  // here. Built as an open frame (back, sides, top, shelf
  // boards) with rows of book spines facing the room (-x).
  // The old build was a solid box with the books modelled
  // INSIDE it, so only the one book on top was ever visible.
  // Footprint and collider are unchanged.
  const shelfX = HOUSE.zukan.x + 0.18; // frame centre, 0.42 deep
  addBox(interior, 0.05, 1.7, 1.9, shelfX + 0.185, 0.85, HOUSE.zukan.z, darkWoodMat); // back
  for (const dz of [-0.92, 0.92]) {
    addBox(interior, 0.42, 1.7, 0.06, shelfX, 0.85, HOUSE.zukan.z + dz, darkWoodMat); // sides
  }
  addBox(interior, 0.42, 0.06, 1.9, shelfX, 1.67, HOUSE.zukan.z, darkWoodMat); // top
  addBox(interior, 0.42, 0.1, 1.9, shelfX, 0.05, HOUSE.zukan.z, darkWoodMat); // plinth
  const bookColors = ["#a84a3a", "#3a6a8a", "#5d8a4a", "#c8a44a", "#7a4a7a", "#4a7a72"];
  // Shelf surfaces the books stand on (plinth top + two boards).
  const shelfSurfaces = [0.1, 0.645, 1.165];
  for (const sy of shelfSurfaces.slice(1)) {
    addBox(interior, 0.38, 0.05, 1.78, shelfX + 0.01, sy - 0.025, HOUSE.zukan.z, woodMat);
  }
  shelfSurfaces.forEach((sy, shelf) => {
    // A row of upright books with varied thickness/height and
    // the odd gap, spines recessed just behind the frame front.
    let z = HOUSE.zukan.z - 0.86;
    for (let i = 0; z < HOUSE.zukan.z + 0.78; i++) {
      const bw = 0.11 + ((i * 29 + shelf * 7) % 5) * 0.018;
      const bh = 0.36 + ((i * 37 + shelf * 13) % 6) * 0.016;
      addBox(
        interior, 0.26, bh, bw,
        shelfX - 0.02, sy + bh / 2, z + bw / 2,
        new THREE.MeshStandardMaterial({
          color: bookColors[(i + shelf * 2) % bookColors.length],
          roughness: 0.9,
        }),
      );
      z += bw + (((i * 17 + shelf * 11) % 7 === 3) ? 0.09 : 0.012);
    }
  });
  furnitureColliders.push({ x: HOUSE.zukan.x + 0.18, z: HOUSE.zukan.z, r: 0, hx: 0.24, hz: 0.96 });
  // Warm ceiling light so the room reads at night too.
  const interiorLight = new THREE.PointLight("#ffd9a8", 13, 10, 1.7);
  interiorLight.position.set(HOUSE.cx, 2.7, HOUSE.cz);
  interior.add(interiorLight);
  group.add(interior);

  // Cardboard delivery box beside the door (Friday deliveries).
  const deliveryBox = new THREE.Group();
  const boxMat = new THREE.MeshStandardMaterial({ color: "#b08a5a", roughness: 1 });
  addBox(deliveryBox, 0.58, 0.44, 0.58, 0, 0.22, 0, boxMat);
  addBox(
    deliveryBox, 0.6, 0.05, 0.16, 0, 0.45, 0,
    new THREE.MeshStandardMaterial({ color: "#e67e22", roughness: 0.8 }),
  );
  // White shipping label on the south face.
  addBox(
    deliveryBox, 0.3, 0.2, 0.02, 0, 0.24, 0.3,
    new THREE.MeshStandardMaterial({ color: "#f5f2ea", roughness: 0.9 }),
  );
  deliveryBox.position.set(HOUSE.deliveryBox.x, 0, HOUSE.deliveryBox.z);
  deliveryBox.rotation.y = 0.35;
  deliveryBox.visible = false;
  group.add(deliveryBox);
  const setDeliveryBox = (visible: boolean) => {
    deliveryBox.visible = visible;
  };

  // Front-garden fence along the south edge, gate gap where the
  // spur path crosses to the door.
  const fenceMat = new THREE.MeshStandardMaterial({ color: "#8a6a4a", roughness: 1 });
  for (let x = 11.5; x <= 23.5; x += 1.6) {
    if (x > 18.2 && x < 20.8) continue; // gate gap
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), fenceMat);
    post.position.set(x, 0.42, 25.95);
    group.add(post);
  }
  for (const [x0, x1] of [[11.3, 18.4], [20.6, 23.7]] as const) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(x1 - x0, 0.09, 0.07),
      fenceMat,
    );
    rail.position.set((x0 + x1) / 2, 0.68, 25.95);
    group.add(rail);
    colliders.push({ x: x0, z: 25.95, x2: x1, z2: 25.95, r: 0.08 });
  }
  const flowerColors = ["#e07856", "#e8b4c8", "#f2d06b", "#c86a9a", "#f5f0e0"];
  for (let i = 0; i < 70; i++) {
    // North beds plus the two beds flanking the door spur.
    const bedKind = i % 3;
    const x =
      bedKind === 0
        ? 12.5 + Math.random() * 4.5
        : bedKind === 1
          ? 16.95 + Math.random() * 1.35
          : 20.7 + Math.random() * 1.55;
    const z =
      bedKind === 0 ? 14.2 + Math.random() * 2.2 : 24.45 + Math.random() * 1.1;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.4, 4),
      new THREE.MeshStandardMaterial({ color: "#4c7038" }),
    );
    stem.position.set(x, 0.2, z);
    group.add(stem);
    const head = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({
        color: flowerColors[Math.floor(Math.random() * flowerColors.length)],
        roughness: 0.8,
        flatShading: true,
      }),
    );
    head.position.set(x, 0.45, z);
    group.add(head);
  }
  // Stones near the path (emma country) and along the banks
  const stoneMat = new THREE.MeshStandardMaterial({ color: "#8d8d84", roughness: 1, flatShading: true });
  for (let i = 0; i < 22; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 + Math.random() * 0.3, 0), stoneMat);
    const sx = side * (2.1 + Math.random() * 1.6);
    const sz = -18 + Math.random() * 42;
    stone.position.set(sx, terrainHeight(sx, sz) + 0.12, sz);
    stone.scale.y = 0.6;
    stone.castShadow = true;
    group.add(stone);
  }
  for (let i = 0; i < 26; i++) {
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18 + Math.random() * 0.34, 0), stoneMat);
    const side = Math.random();
    let sx: number, sz: number;
    if (side < 0.45) { sx = -21.9 + Math.random() * 0.9; sz = -20 + Math.random() * 52; }
    else if (side < 0.75) { sx = 23.6 + Math.random() * 0.9; sz = -20 + Math.random() * 52; }
    else { sx = -20 + Math.random() * 42; sz = 33.7 + Math.random() * 0.9; }
    stone.position.set(sx, terrainHeight(sx, sz) + 0.05, sz);
    stone.scale.y = 0.55;
    stone.castShadow = true;
    group.add(stone);
  }
  // Riverbank shingle: hundreds of small flattened pebbles over
  // the bare gravel and along the banks, one InstancedMesh. This
  // is what makes the south bare ground read as 河原の裸地 rather
  // than a beige mat; the painted grain alone was too flat. They
  // sit 2-5cm proud, no colliders, and the ground insects that
  // live there （イボバッタ) pick their way between them.
  {
    const pebbleCount = 640;
    const pebbles = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
      pebbleCount,
    );
    const pebbleRand = seededRandom(20261224);
    const pebbleTones = [0x9a917c, 0xafa284, 0xc2b69c, 0x948b78, 0xd0c4aa, 0xa3967e];
    for (let i = 0; i < pebbleCount; i++) {
      let pxPos: number, pzPos: number;
      if (i < 430) {
        // Bare gravel south of the house, thinning toward the
        // short-grass edge so the transition stays gradual.
        pxPos = 13.9 + pebbleRand() * 9.1;
        pzPos = 30.9 + Math.pow(pebbleRand(), 0.72) * 3.0;
      } else if (i < 510) {
        pxPos = -21.6 + pebbleRand() * 1.5;
        pzPos = -18 + pebbleRand() * 50;
      } else if (i < 580) {
        pxPos = 22.6 + pebbleRand() * 1.5;
        pzPos = -18 + pebbleRand() * 50;
      } else {
        pxPos = -19 + pebbleRand() * 32;
        pzPos = 33.3 + pebbleRand() * 1.1;
      }
      const r = 0.032 + pebbleRand() * 0.062;
      dummy.position.set(pxPos, terrainHeight(pxPos, pzPos) + r * 0.32, pzPos);
      dummy.rotation.set(
        pebbleRand() * 0.6, pebbleRand() * Math.PI * 2, pebbleRand() * 0.6,
      );
      dummy.scale.set(r * (0.8 + pebbleRand() * 0.7), r * 0.45, r * (0.8 + pebbleRand() * 0.7));
      dummy.updateMatrix();
      pebbles.setMatrixAt(i, dummy.matrix);
      color.setHex(pebbleTones[Math.floor(pebbleRand() * pebbleTones.length)]!);
      color.offsetHSL(0, 0, (pebbleRand() - 0.5) * 0.06);
      pebbles.setColorAt(i, color);
    }
    pebbles.instanceMatrix.needsUpdate = true;
    if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    pebbles.receiveShadow = true;
    group.add(pebbles);
  }
  // Rocks and fallen logs in the mountain forest, so the deep
  // slope reads as 山林 underfoot, not just trees on a ramp.
  for (let i = 0; i < 20; i++) {
    let rx = -21 + Math.random() * 44;
    if (Math.abs(rx) < 2) rx += rx < 0 ? -2.6 : 2.6;
    const rz = -33 + Math.random() * 13;
    const rockR = 0.35 + Math.random() * 0.55;
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(rockR, 0),
      stoneMat,
    );
    rock.position.set(rx, terrainHeight(rx, rz) + 0.16, rz);
    rock.scale.y = 0.65;
    rock.rotation.y = Math.random() * Math.PI;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    colliders.push({ x: rx, z: rz, r: rockR * 0.8 });
  }
  const logMat = new THREE.MeshStandardMaterial({ color: "#6e5138", roughness: 1, flatShading: true });
  for (let i = 0; i < 6; i++) {
    let lx = -19 + Math.random() * 40;
    if (Math.abs(lx) < 3) lx += lx < 0 ? -4 : 4;
    const lz = -32.5 + Math.random() * 11;
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.3, 3.2, 7),
      logMat,
    );
    log.position.set(lx, terrainHeight(lx, lz) + 0.24, lz);
    const logAngle = Math.random() * Math.PI;
    log.rotation.set(Math.PI / 2, 0, logAngle);
    log.castShadow = true;
    log.receiveShadow = true;
    group.add(log);
    // A capsule along the log's own axis (the Euler above lays the
    // cylinder along (-sin, cos) in xz). The old circle (r 0.85)
    // blocked empty ground beside the log while its ends, 1.6m
    // out, could be walked through.
    const ax = -Math.sin(logAngle) * 1.6;
    const az = Math.cos(logAngle) * 1.6;
    colliders.push({
      x: lx - ax,
      z: lz - az,
      x2: lx + ax,
      z2: lz + az,
      r: 0.3,
    });
    flipLogs.push({
      mesh: log,
      x: lx,
      z: lz,
      ax: ax / 1.6,
      az: az / 1.6,
      half: 1.6,
      baseY: terrainHeight(lx, lz) + 0.24,
      baseRotZ: logAngle,
      offset: 0,
      target: 0,
      timer: 0,
    });
  }
  // Flip stones: larger flat stones with a burrow mouth beside each.
  // Tsuzure-sase crickets sing from under these; sliding one aside
  // (石をどける) is how the player gets at them.
  const flipStoneMat = new THREE.MeshStandardMaterial({
    color: "#7d7d74",
    roughness: 1,
    flatShading: true,
  });
  const burrowMat = new THREE.MeshStandardMaterial({ color: "#2e2418", roughness: 1 });
  for (const spot of FLIP_STONE_SPOTS) {
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 0), flipStoneMat);
    stone.position.set(spot.x, terrainHeight(spot.x, spot.z) + 0.16, spot.z);
    stone.scale.set(1.15, 0.42, 0.95);
    stone.rotation.y = Math.random() * Math.PI;
    stone.castShadow = true;
    stone.receiveShadow = true;
    group.add(stone);
    const burrow = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), burrowMat);
    burrow.rotation.x = -Math.PI / 2;
    burrow.position.set(
      spot.x + 0.42,
      terrainHeight(spot.x + 0.42, spot.z + 0.18) + 0.02,
      spot.z + 0.18,
    );
    group.add(burrow);
    flipStones.push({
      mesh: stone,
      x: spot.x,
      z: spot.z,
      slideAngle: Math.random() * Math.PI * 2,
      offset: 0,
      target: 0,
      timer: 0,
    });
  }
  // Reeds at the waterline
  const reedMat = new THREE.MeshStandardMaterial({ color: "#6a8a4e", roughness: 1, flatShading: true });
  const reedGeo = new THREE.ConeGeometry(0.05, 1.15, 4);
  reedGeo.translate(0, 0.5, 0);
  const reeds = new THREE.InstancedMesh(reedGeo, reedMat, 240);
  for (let i = 0; i < 240; i++) {
    const side = Math.random();
    let x: number, z: number;
    if (side < 0.42) { x = -22.4 + Math.random() * 1.1; z = -16 + Math.random() * 50; }
    else if (side < 0.72) { x = 24.6 + Math.random() * 1.1; z = -16 + Math.random() * 50; }
    else { x = -22 + Math.random() * 47; z = 34.6 + Math.random() * 1.1; }
    dummy.position.set(x, -0.12, z);
    dummy.rotation.set((Math.random() - 0.5) * 0.22, Math.random() * Math.PI, (Math.random() - 0.5) * 0.22);
    const s = 0.75 + Math.random() * 0.8;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    reeds.setMatrixAt(i, dummy.matrix);
  }
  reeds.instanceMatrix.needsUpdate = true;
  group.add(reeds);

  // Street lamp by the path junction
  const lampGroup = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 3.6, 8),
    new THREE.MeshStandardMaterial({ color: "#4a4a52", roughness: 0.6, metalness: 0.4 }),
  );
  pole.position.y = 1.8;
  lampGroup.add(pole);
  const lampBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 14, 12),
    new THREE.MeshStandardMaterial({
      color: "#fff3d6",
      emissive: "#ffb84d",
      emissiveIntensity: 0,
      roughness: 0.3,
    }),
  );
  lampBulb.position.y = 3.65;
  lampGroup.add(lampBulb);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 10), pole.material);
  cap.position.y = 3.92;
  lampGroup.add(cap);
  lampGroup.position.set(2.9, 0, 25.1);
  group.add(lampGroup);
  colliders.push({ x: 2.9, z: 25.1, r: 0.1 });
  const lampLight = new THREE.PointLight("#ffb84d", 0, 17, 1.6);
  lampLight.position.set(2.9, 3.6, 25.1);
  group.add(lampLight);

  // Stars
  const starCount = 700;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.46;
    const r = 120;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 4;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: "#e8ecff",
      size: 0.85,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  group.add(stars);

  const hemi = new THREE.HemisphereLight("#bcd3ff", "#5d6b45", 0.85);
  group.add(hemi);
  const sun = new THREE.DirectionalLight("#ffd9a0", 2.0);
  sun.position.set(-30, 34, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.camera.far = 110;
  sun.shadow.bias = -0.0006;
  group.add(sun);
  group.add(sun.target);
  // Bounce fill: sky light wrapping around from the opposite side.
  // Without it the shade side of a trunk gets only the hemisphere
  // light's ground half and reads pitch black, hiding the cicadas
  // clinging there. No shadows, so it never doubles the sun's.
  const fill = new THREE.DirectionalLight("#cfe0f2", 0.5);
  fill.position.set(30, 18, -12);
  group.add(fill);
  group.add(fill.target);

  scene.add(group);
  return {
    group,
    colliders,
    trees,
    flipStones,
    flipLogs,
    sun,
    hemi,
    fill,
    lampLight,
    lampBulb,
    windowMat,
    houseMats,
    furnitureColliders,
    deliveryBox,
    setDeliveryBox,
    stars,
    grass,
    waterTex,
    waterMat,
    tint: {
      ground: groundMat,
      grass: grassMat,
      leaves: [dioramaLeafMat, hedgeTrimMat, broadleafLeafMat, kudzuLeafMat, cropLeafMat],
    },
    updateGrass,
    setSusukiGrowth,
  };
}

/**
 * Net bag profile: [radius, station] pairs along the bag's curved
 * spine, station 0 at the hoop mouth and 0.86 at the bottom tip.
 * The hoop (0.27m radius) and bag are the same head on the plain
 * net and the long net — only the shaft grows. The bag tapers
 * quickly from the mouth: a fat, near-spherical sack read as a
 * white dome/blob in every view, however it was oriented.
 *
 * The head is built the way a real insect net (tamo) is: the shaft
 * lies in the plane of the hoop, meeting it at the bottom edge.
 * Which way the hoop faces is the wrist's roll around the shaft,
 * and that roll is pose-driven (netRoll in game.ts) — a fixed
 * roll left the hoop lying horizontal with the bag domed on top
 * of it in first person, a tamaire basket on a pole, on the short
 * net as much as the long one (2026-12-17 player reports, with a
 * screenshot). Narrowing the bag alone never fixed that; the
 * orientation was the problem. The bag itself is not rigid either:
 * its spine drapes toward gravity every frame (see computeBagSpine),
 * because a spine fixed folding back along the shaft covered the
 * handle and read as a white spoon from overhead (2026-12-17
 * player report, right after the first-person fix).
 *
 * Exported so the catch sequence can rest the insect against the
 * bag's real shape (down in the tip, feet on the wall) instead of
 * floating mid-bag.
 */
export const BAG_PROFILE: readonly (readonly [number, number])[] = [
  [0.27, 0],
  [0.25, 0.14],
  [0.21, 0.32],
  [0.16, 0.5],
  [0.11, 0.68],
  [0.06, 0.8],
  [0.015, 0.86],
];

/**
 * Bag spine in net-head space (origin at the hoop center, +Y along
 * the shaft toward the hoop's top edge, +Z out of the mouth toward
 * the insect). Loose netting hangs: the spine leaves the mouth
 * backwards (-Z, behind the hoop) and curves toward gravity, so
 * the tip ends up below the rim in every pose — overhead carry,
 * first-person carry, swing and inspect alike — and the shaft
 * stays exposed instead of disappearing under a sock folded back
 * along it. Gravity arrives in head space from the player's
 * updateBagDrape, smoothed so the bag trails a swing a little
 * instead of snapping. There is one net, so the spine is module
 * state shared by the geometry and the catch sequence.
 */
const BAG_LENGTH = 0.86;
const BAG_SPINE_SEGS = 28;
const bagSpinePts: THREE.Vector3[] = Array.from(
  { length: BAG_SPINE_SEGS + 1 },
  () => new THREE.Vector3(),
);
const bagSpineTangents: THREE.Vector3[] = Array.from(
  { length: BAG_SPINE_SEGS + 1 },
  () => new THREE.Vector3(0, 0, -1),
);

function computeBagSpine(gravity: THREE.Vector3): void {
  // When the mouth faces down (gravity toward +Z, first-person
  // carry) the bag hangs through the hoop plane, so the backward
  // bias fades instead of poking the netting up through the rim.
  const backFade = 1 - THREE.MathUtils.clamp(gravity.z, 0, 1) * 0.75;
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  for (let i = 0; i <= BAG_SPINE_SEGS; i++) {
    const u = i / BAG_SPINE_SEGS;
    d.set(0, 0, -(0.9 - 0.6 * u) * backFade)
      .addScaledVector(gravity, 0.55 + 0.85 * u)
      .normalize();
    (bagSpinePts[i] as THREE.Vector3).copy(p);
    (bagSpineTangents[i] as THREE.Vector3).copy(d);
    p.addScaledVector(d, BAG_LENGTH / BAG_SPINE_SEGS);
  }
}
// Overhead-carry gravity in head space, until the first drape update.
computeBagSpine(new THREE.Vector3(-0.92, -0.22, -0.33).normalize());

/** Spine point and direction at a station (mouth 0 -> tip 0.86). */
export function bagSpineAt(station: number): {
  point: THREE.Vector3;
  tangent: THREE.Vector3;
} {
  const f =
    THREE.MathUtils.clamp(station / BAG_LENGTH, 0, 1) * BAG_SPINE_SEGS;
  const i = Math.min(Math.floor(f), BAG_SPINE_SEGS - 1);
  const k = f - i;
  const a = bagSpinePts[i] as THREE.Vector3;
  const b = bagSpinePts[i + 1] as THREE.Vector3;
  const ta = bagSpineTangents[i] as THREE.Vector3;
  const tb = bagSpineTangents[i + 1] as THREE.Vector3;
  return {
    point: a.clone().lerp(b, k),
    tangent: ta.clone().lerp(tb, k).normalize(),
  };
}

const BAG_RADIAL_SEGS = 20;

/**
 * Rewrite the bag surface for the current spine: rings lofted
 * along it, radius from BAG_PROFILE. Ring frames are parallel
 * transported along the spine so the tube does not twist, and the
 * first rings blend from the hoop's own frame so the mouth ring
 * stays coincident with the rim however the bag drapes.
 */
function writeBagGeometry(geo: THREE.BufferGeometry): void {
  const attr = geo.getAttribute("position") as THREE.BufferAttribute;
  const positions = attr.array as Float32Array;
  const tangent0 = bagSpineTangents[0] as THREE.Vector3;
  const side = new THREE.Vector3(1, 0, 0)
    .addScaledVector(tangent0, -tangent0.x)
    .normalize();
  const inPlane = new THREE.Vector3().crossVectors(side, tangent0);
  const prevTangent = tangent0.clone();
  const rot = new THREE.Quaternion();
  const v = new THREE.Vector3();
  let o = 0;
  for (let i = 0; i <= BAG_SPINE_SEGS; i++) {
    const u = i / BAG_SPINE_SEGS;
    const point = bagSpinePts[i] as THREE.Vector3;
    const tangent = bagSpineTangents[i] as THREE.Vector3;
    if (i > 0) {
      rot.setFromUnitVectors(prevTangent, tangent);
      side.applyQuaternion(rot);
      inPlane.applyQuaternion(rot);
      prevTangent.copy(tangent);
    }
    const radius = bagRadiusAt(u * BAG_LENGTH);
    // 0 at the rim (hoop frame), 1 once clear of it (spine frame).
    const blend = THREE.MathUtils.smoothstep(u, 0, 0.2);
    for (let j = 0; j <= BAG_RADIAL_SEGS; j++) {
      const a = (j / BAG_RADIAL_SEGS) * Math.PI * 2;
      const cx = Math.cos(a) * radius;
      const sy = Math.sin(a) * radius;
      v.copy(point)
        .addScaledVector(side, cx)
        .addScaledVector(inPlane, sy);
      if (blend < 1) {
        v.x = THREE.MathUtils.lerp(point.x + cx, v.x, blend);
        v.y = THREE.MathUtils.lerp(point.y + sy, v.y, blend);
        v.z = THREE.MathUtils.lerp(point.z, v.z, blend);
      }
      positions[o++] = v.x;
      positions[o++] = v.y;
      positions[o++] = v.z;
    }
  }
  attr.needsUpdate = true;
  geo.computeVertexNormals();
}

function buildBagGeometry(): THREE.BufferGeometry {
  const indices: number[] = [];
  for (let i = 0; i < BAG_SPINE_SEGS; i++) {
    for (let j = 0; j < BAG_RADIAL_SEGS; j++) {
      const a = i * (BAG_RADIAL_SEGS + 1) + j;
      const b = a + BAG_RADIAL_SEGS + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array((BAG_SPINE_SEGS + 1) * (BAG_RADIAL_SEGS + 1) * 3),
      3,
    ),
  );
  geo.setIndex(indices);
  writeBagGeometry(geo);
  return geo;
}

/** Bag radius at a station along its axis (mouth 0 -> bottom tip 0.86). */
export function bagRadiusAt(station: number): number {
  const pts = BAG_PROFILE;
  const first = pts[0] as readonly [number, number];
  const last = pts[pts.length - 1] as readonly [number, number];
  if (station <= first[1]) return first[0];
  if (station >= last[1]) return last[0];
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i] as readonly [number, number];
    if (station <= b[1]) {
      const a = pts[i - 1] as readonly [number, number];
      const k = (station - a[1]) / (b[1] - a[1]);
      return a[0] + (b[0] - a[0]) * k;
    }
  }
  return last[0];
}

/** Player: straw hat, indigo work clothes, tool in the right hand. */
export interface PlayerModel {
  group: THREE.Group;
  body: THREE.Group;
  /** Everything except the net arm; hidden in first-person view. */
  bodyParts: THREE.Object3D[];
  armR: THREE.Group;
  armL: THREE.Mesh;
  netGroup: THREE.Group;
  /** Hoop+bag head; its rotation.y is the wrist roll around the
   *  shaft, driven per pose from game.ts (netRoll). */
  netHead: THREE.Group;
  /** Net bag mesh in net-head space; the catch sequence places
   *  the insect via bagSpineAt. */
  netBag: THREE.Mesh;
  /**
   * Re-drape the bag toward gravity for the current head pose.
   * Call after the pose rotations are set, every frame; dt >= 1
   * snaps (first frame), otherwise the drape trails slightly.
   */
  updateBagDrape: (dt: number) => void;
  /** Bare right hand, shown instead of the net when catching by hand. */
  handMesh: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  /** Translucent ground sector that traces the net's horizontal sweep. */
  swingArc: THREE.Group;
  swingArcMats: THREE.MeshBasicMaterial[];
  /**
   * Show the carried tool: bare hand, plain net, or the long net
   * (extension shaft fitted, hoop and bag pushed out along it).
   */
  setTool: (tool: "hand" | "net" | "longnet") => void;
}

export function buildPlayer(): PlayerModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const cloth = new THREE.MeshStandardMaterial({ color: "#33506e", roughness: 0.9, flatShading: true });
  const skin = new THREE.MeshStandardMaterial({ color: "#e8b98f", roughness: 0.8, flatShading: true });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.27, 0.62, 10), cloth);
  torso.position.y = 0.82;
  torso.castShadow = true;
  body.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skin);
  head.position.y = 1.32;
  head.castShadow = true;
  body.add(head);
  const hatMat = new THREE.MeshStandardMaterial({ color: "#d9b96a", roughness: 1, flatShading: true });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.045, 16), hatMat);
  brim.position.y = 1.46;
  brim.castShadow = true;
  body.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.17, 14), hatMat);
  crown.position.y = 1.55;
  body.add(crown);
  // Insect cage on the back
  const cage = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.4, 0.16),
    new THREE.MeshStandardMaterial({ color: "#a97c4f", roughness: 1, flatShading: true }),
  );
  cage.position.set(0, 0.92, -0.3);
  cage.castShadow = true;
  body.add(cage);
  const legMat = new THREE.MeshStandardMaterial({ color: "#4a4a42", roughness: 1, flatShading: true });
  const mkLeg = (x: number) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.52, 8), legMat);
    leg.geometry.translate(0, -0.26, 0);
    leg.position.set(x, 0.52, 0);
    leg.castShadow = true;
    body.add(leg);
    return leg;
  };
  const legL = mkLeg(-0.12);
  const legR = mkLeg(0.12);
  // Left arm
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.5, 8), cloth);
  armL.geometry.translate(0, -0.25, 0);
  armL.position.set(-0.3, 1.06, 0);
  armL.rotation.z = -0.25;
  body.add(armL);
  // Right arm + net, pivoted at the shoulder for the swing. The idle
  // pose (NET_IDLE_POSE in game.ts) rests the shaft diagonal across
  // the front, hoop at chest height, ready to sweep.
  const armR = new THREE.Group();
  armR.position.set(0.3, 1.06, 0);
  const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.5, 8), cloth);
  armMesh.geometry.translate(0, -0.25, 0);
  armR.add(armMesh);
  const netGroup = new THREE.Group();
  netGroup.position.set(0, -0.5, 0.05);
  // Net head geometry, in netGroup space, built like a real tamo:
  // the shaft runs up +Y and meets the hoop at its bottom edge, so
  // the shaft lies in the hoop's plane (the XY plane, mouth facing
  // +Z), and the bag drapes from the hoop toward gravity (see
  // computeBagSpine).
  // Carry poses angle the shaft forward and roll the head around
  // it (netRoll in game.ts), so the hoop stands diagonal with the
  // bag drooping below it instead of lying flat like a basket
  // mouth or standing over the hat.
  const rimRadius = 0.27;
  const rimCenter = new THREE.Vector3(0, 1.28, 0);
  // Handle: from the grip up to the bottom edge of the hoop itself,
  // so the shaft visibly connects to the rim in its own plane.
  const grip = new THREE.Vector3(0, -0.06, 0);
  const rimEdge = rimCenter.clone().add(new THREE.Vector3(0, -rimRadius, 0));
  const shaftDir = rimEdge.clone().sub(grip);
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.034, shaftDir.length(), 8),
    new THREE.MeshStandardMaterial({ color: "#7a5a36", roughness: 0.9 }),
  );
  handle.position.copy(grip).addScaledVector(shaftDir, 0.5);
  handle.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    shaftDir.clone().normalize(),
  );
  handle.castShadow = true;
  netGroup.add(handle);
  // Extension shaft for the long net: bridges from the hoop edge
  // outward along the handle direction, and the whole head (hoop +
  // bag) slides out along it. Hidden until the long net is carried.
  const shaftUnit = shaftDir.clone().normalize();
  const EXT_LEN = 0.85;
  const extension = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.03, EXT_LEN + 0.1, 8),
    new THREE.MeshStandardMaterial({ color: "#7a5a36", roughness: 0.9 }),
  );
  extension.position
    .copy(rimEdge)
    .addScaledVector(shaftUnit, EXT_LEN / 2 - 0.05);
  extension.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    shaftUnit,
  );
  extension.castShadow = true;
  extension.visible = false;
  netGroup.add(extension);
  // Hoop and bag live in netHead so the long net can push them out
  // along the shaft without distorting either.
  const netHead = new THREE.Group();
  netHead.position.copy(rimCenter);
  // The head's roll around the shaft axis is pose-driven from
  // game.ts (netRoll: scoop for the overhead carry and inspect,
  // mouth facing the sweep while swinging and in first person);
  // this initial value is the overhead carry roll, for
  // the title screen before the first pose update. The rim's
  // bottom edge sits on the shaft axis, so the handle connection
  // is unchanged by the roll.
  netHead.rotation.y = 2.59;
  netGroup.add(netHead);
  // TorusGeometry already lies in the XY plane: the hoop stands in
  // the shaft's plane with its mouth facing +Z, no tilt needed.
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, 0.018, 8, 32),
    new THREE.MeshStandardMaterial({ color: "#e8e8e8", roughness: 0.35, metalness: 0.4 }),
  );
  rim.castShadow = true;
  netHead.add(rim);
  // Bag: a draped sack lofted along the curved spine, mouth ring
  // coincident with the hoop, tip hanging below and behind it.
  const bagGeometry = buildBagGeometry();
  const bag = new THREE.Mesh(
    bagGeometry,
    new THREE.MeshStandardMaterial({
      color: "#f5f2e4",
      transparent: true,
      opacity: 0.16,
      roughness: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  bag.renderOrder = 1;
  netHead.add(bag);
  // Wireframe overlay so the bag reads as netting, not a solid sack.
  const bagMesh = new THREE.Mesh(
    bagGeometry,
    new THREE.MeshBasicMaterial({
      color: "#ffffff",
      wireframe: true,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  bagMesh.renderOrder = 1;
  netHead.add(bagMesh);
  // Gravity in head space, smoothed across frames so the bag
  // trails a swing or a turn a little, the way loose netting does.
  const bagGravity = new THREE.Vector3(-0.92, -0.22, -0.33).normalize();
  let bagDrapeReady = false;
  const drapeQuat = new THREE.Quaternion();
  const drapeGravity = new THREE.Vector3();
  const updateBagDrape = (dt: number) => {
    netHead.updateWorldMatrix(true, false);
    netHead.getWorldQuaternion(drapeQuat).invert();
    drapeGravity.set(0, -1, 0).applyQuaternion(drapeQuat).normalize();
    if (!bagDrapeReady || dt >= 1) {
      bagGravity.copy(drapeGravity);
    } else {
      bagGravity
        .lerp(drapeGravity, 1 - Math.exp(-10 * dt))
        .normalize();
    }
    bagDrapeReady = true;
    computeBagSpine(bagGravity);
    writeBagGeometry(bagGeometry);
  };
  netGroup.rotation.x = 1.55;
  armR.add(netGroup);
  // Bare right hand at the end of the sleeve, for catching by hand:
  // a rounded palm with a thumb bump, fingers curled by the grab
  // pose rather than modelled. Sits where the net grip would be.
  const handMesh = new THREE.Group();
  handMesh.position.set(0, -0.56, 0.05);
  const palm = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 8),
    skin,
  );
  palm.scale.set(0.85, 1.15, 0.6);
  palm.castShadow = true;
  handMesh.add(palm);
  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skin);
  thumb.position.set(-0.07, -0.03, 0.04);
  handMesh.add(thumb);
  const fingers = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 10, 8),
    skin,
  );
  fingers.scale.set(0.9, 0.75, 0.55);
  fingers.position.set(0, -0.1, 0.015);
  handMesh.add(fingers);
  handMesh.visible = false;
  armR.add(handMesh);
  armR.rotation.set(-0.3, 0.7, -0.5);
  body.add(armR);
  // Sweep arc: a translucent sector on the ground, centered on the facing
  // direction, rotated side to side in step with the rim during a swing.
  const swingArc = new THREE.Group();
  swingArc.position.y = 0.07;
  const swingArcMats: THREE.MeshBasicMaterial[] = [];
  const addArcBand = (inner: number, outer: number) => {
    const mat = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const band = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 32, 1, -Math.PI / 2 - 0.62, 1.24),
      mat,
    );
    band.rotation.x = -Math.PI / 2;
    band.renderOrder = 2;
    swingArc.add(band);
    swingArcMats.push(mat);
  };
  // The trace is the plain net's catch band (hoop centre 1.8m
  // ±0.3m, v0.6.2); setTool scales it for the other tools.
  addArcBand(1.5, 2.1);
  addArcBand(1.72, 1.88);
  group.add(swingArc);
  const setTool = (tool: "hand" | "net" | "longnet") => {
    handMesh.visible = tool === "hand";
    netGroup.visible = tool !== "hand";
    extension.visible = tool === "longnet";
    netHead.position
      .copy(rimCenter)
      .addScaledVector(shaftUnit, tool === "longnet" ? EXT_LEN : 0);
    // The ground sweep trace follows the tool's reach.
    const arcScale =
      tool === "hand" ? 0.64 : tool === "longnet" ? 2.6 / 1.8 : 1;
    swingArc.scale.set(arcScale, 1, arcScale);
  };
  // Drape for the title-screen pose before the first frame update.
  updateBagDrape(1);
  return {
    group,
    body,
    bodyParts: [torso, head, brim, crown, cage, legL, legR, armL],
    armR,
    armL,
    netGroup,
    netHead,
    netBag: bag,
    updateBagDrape,
    handMesh,
    legL,
    legR,
    swingArc,
    swingArcMats,
    setTool,
  };
}

/**
 * Stylized insect with species colors and silhouette. Faces +z.
 * When the individual has a morph (green/brown form, long-winged,
 * melanic), the palette and wing shape follow the real animal:
 * only the parts that actually change color do （ホシササキリの
 * 褐色の前翅、ササキリの黒い背、ニシキリギリスの緑条、ヒメギスの
 * 背面の帯）, ヒメギス長翅型 grows long forewings past the abdomen
 * tip, and スズムシ/ツヅレサセコオロギ長翅型 trail the hindwings
 * out behind the forewings like a tail. セスジツユムシ also gets
 * its sex-linked dorsal stripe （雄は橙褐色、雌は乳白色）, which
 * sinks into the ground color in the brown form.
 */
export function buildInsect(
  species: Species,
  variant?: {
    morph?: MorphId | null;
    sex?: "male" | "female";
    /** オンブバッタ pair: a small male riding on the female's back. */
    paired?: boolean;
  },
): THREE.Group {
  const group = new THREE.Group();
  const L = species.modelLength;
  const morph = morphDef(species, variant?.morph ?? null);
  const palette = morph
    ? {
        body: morph.colors.body,
        wing: morph.colors.wing,
        legs: morph.colors.legs,
        accent: morph.colors.accent ?? morph.colors.legs,
        dorsal: morph.colors.dorsal ?? morph.colors.body,
      }
    : {
        body: species.colors.body,
        wing: species.colors.wing,
        legs: species.colors.accent,
        accent: species.colors.accent,
        dorsal: species.colors.body,
      };
  const mat = (color: string, roughness = 0.75) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      flatShading: true,
      transparent: true,
    });
  const bodyMat = mat(palette.body);
  const wingMat = mat(palette.wing, 0.65);
  wingMat.opacity = 0.92;
  const legMat = mat(palette.legs, 0.8);
  const accentMat = mat(palette.accent, 0.8);
  const dorsalMat = mat(palette.dorsal, 0.7);
  if (species.bodyShape === "cicada") {
    // Cicada silhouette: broad head with eyes far apart, stout
    // thorax, tapered abdomen, and two translucent wings folded
    // roof-like over the back, extending past the abdomen tip.
    // Short bristle antennae and stout legs — no jumping femur.
    const wingGlass = mat(palette.wing, 0.35);
    wingGlass.opacity = species.id === "aburazemi" ? 0.88 : 0.5;
    const abdomen = new THREE.Mesh(
      new THREE.ConeGeometry(L * 0.24, L * 0.72, 10),
      bodyMat,
    );
    abdomen.rotation.x = -Math.PI / 2 - 0.08;
    abdomen.position.set(0, L * 0.3, -L * 0.26);
    abdomen.castShadow = true;
    group.add(abdomen);
    const thorax = new THREE.Mesh(
      new THREE.SphereGeometry(L * 0.26, 12, 9),
      bodyMat,
    );
    thorax.scale.set(1.05, 0.85, 1.15);
    thorax.position.set(0, L * 0.34, L * 0.16);
    thorax.castShadow = true;
    group.add(thorax);
    // Accent saddle on the thorax （ミンミンゼミの緑、ヒグラシの赤み).
    const saddle = new THREE.Mesh(
      new THREE.SphereGeometry(L * 0.2, 10, 7),
      accentMat,
    );
    saddle.scale.set(0.95, 0.55, 1.05);
    saddle.position.set(0, L * 0.46, L * 0.16);
    group.add(saddle);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(L * 0.21, 12, 9),
      bodyMat,
    );
    head.scale.set(1.45, 0.8, 0.85);
    head.position.set(0, L * 0.38, L * 0.44);
    head.castShadow = true;
    group.add(head);
    const eyeMat = new THREE.MeshStandardMaterial({
      color: "#1a140e",
      roughness: 0.3,
      transparent: true,
    });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(L * 0.075, 9, 7), eyeMat);
      eye.position.set(side * L * 0.27, L * 0.44, L * 0.46);
      group.add(eye);
      // Roof-folded wing: long flattened ellipsoid angled down
      // the side, tip well past the abdomen.
      const wing = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7), wingGlass);
      wing.scale.set(L * 0.17, L * 0.035, L * 0.62);
      wing.position.set(side * L * 0.16, L * 0.42, -L * 0.22);
      wing.rotation.z = side * -0.38;
      wing.rotation.y = side * 0.1;
      wing.rotation.x = 0.06;
      group.add(wing);
      // Wing edge vein in the accent color so the translucent
      // wing still reads against the bark.
      const vein = new THREE.Mesh(
        new THREE.CylinderGeometry(L * 0.016, L * 0.01, L * 1.05, 5),
        accentMat,
      );
      vein.position.set(side * L * 0.24, L * 0.47, -L * 0.18);
      vein.rotation.x = Math.PI / 2 - 0.06;
      vein.rotation.z = side * 0.1;
      group.add(vein);
      // Three stout legs gripping the bark.
      for (let leg = 0; leg < 3; leg++) {
        const limb = new THREE.Mesh(
          new THREE.CylinderGeometry(L * 0.028, L * 0.018, L * 0.42, 6),
          legMat,
        );
        limb.position.set(
          side * L * 0.3,
          L * 0.14,
          L * (0.34 - leg * 0.26),
        );
        limb.rotation.z = side * 0.85;
        limb.rotation.x = (leg - 1) * 0.45;
        group.add(limb);
      }
      // Short bristle antenna.
      const antenna = new THREE.Mesh(
        new THREE.CylinderGeometry(L * 0.01, L * 0.006, L * 0.22, 4),
        accentMat,
      );
      antenna.position.set(side * L * 0.08, L * 0.5, L * 0.58);
      antenna.rotation.x = 1.1;
      antenna.rotation.z = side * -0.3;
      group.add(antenna);
    }
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.userData.shadowCaster = obj.castShadow;
        (obj.material as THREE.MeshStandardMaterial).userData.baseOpacity = (
          obj.material as THREE.MeshStandardMaterial
        ).opacity;
      }
    });
    return group;
  }
  // Stoutness by species: ショウリョウバッタ and オンブバッタ are
  // slim, トノサマバッタ / ツチイナゴ / ヒシバッタ are stout.
  const slimById: Partial<Record<SpeciesId, number>> = {
    tonosama: 0.85,
    kuruma: 0.78,
    kobane: 0.72,
    onbu: 0.55,
    ibo: 0.8,
    hishi: 0.92,
    tsuchi: 0.85,
  };
  const slim =
    slimById[species.id] ??
    (species.bodyShape === "grasshopper" ? 0.62 : species.bodyShape === "katydid" ? 0.95 : 0.85);
  // ヒメギス: head and pronotum carry the dorsal band color while
  // the abdomen and sides stay dark in both color forms.
  const headMat = species.id === "himegisu" ? dorsalMat : bodyMat;

  // Abdomen: tapered, pointing back (-z)
  const abdomen = new THREE.Mesh(new THREE.ConeGeometry(L * 0.21 * slim, L * 0.78, 9), bodyMat);
  abdomen.rotation.x = -Math.PI / 2 - 0.12;
  abdomen.position.set(0, L * 0.3, -L * 0.3);
  abdomen.castShadow = true;
  group.add(abdomen);
  // Thorax
  const thorax = new THREE.Mesh(new THREE.SphereGeometry(L * 0.2 * slim, 10, 8), headMat);
  thorax.scale.set(0.9, 0.95, 1.25);
  thorax.position.set(0, L * 0.32, L * 0.14);
  thorax.castShadow = true;
  group.add(thorax);
  // Head (grasshopper: pointed cone)
  if (species.bodyShape === "grasshopper") {
    const head = new THREE.Mesh(new THREE.ConeGeometry(L * 0.13, L * 0.42, 8), bodyMat);
    head.rotation.x = Math.PI / 2.4;
    head.position.set(0, L * 0.42, L * 0.42);
    head.castShadow = true;
    group.add(head);
  } else {
    const head = new THREE.Mesh(new THREE.SphereGeometry(L * 0.16 * slim, 10, 8), headMat);
    head.position.set(0, L * 0.38, L * 0.38);
    head.castShadow = true;
    group.add(head);
  }
  // Eyes
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#1a140e", roughness: 0.35, transparent: true });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(L * 0.055, 8, 6), eyeMat);
    eye.position.set(side * L * 0.11 * slim, L * 0.44, L * 0.46);
    group.add(eye);
  }
  // Wings over the back. ヒメギス normally has short wings that do
  // not reach the abdomen tip; the long-winged form's forewings
  // stretch far past it.
  const longwing = morph?.id === "longwing";
  let wingLen = species.bodyShape === "cricket" ? L * 0.72 : L * 0.95;
  let wingZ = -L * 0.12;
  if (species.id === "himegisu") {
    wingLen = longwing ? L * 1.5 : L * 0.58;
    wingZ = longwing ? -L * 0.42 : L * 0.02;
  }
  // Short wings that do not reach the abdomen tip （コバネイナゴ,
  // ヒシバッタ) and the boat-shaped オンブバッタ.
  if (species.id === "kobane") {
    wingLen = L * 0.55;
    wingZ = L * 0.02;
  } else if (species.id === "hishi") {
    wingLen = L * 0.5;
    wingZ = L * 0.0;
  } else if (species.id === "onbu") {
    wingLen = L * 0.82;
    wingZ = -L * 0.08;
  }
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), wingMat);
    wing.scale.set(L * 0.15 * slim, L * 0.045, wingLen * 0.5);
    wing.position.set(side * L * 0.07 * slim, L * 0.46, wingZ);
    wing.rotation.y = side * 0.06;
    wing.rotation.x = 0.1;
    group.add(wing);
  }
  // Dorsal band / stripe along the back, where the morph shows:
  // ヒメギス背面の帯 and ニシキリギリス前翅の緑条 (kept in both forms).
  if (species.id === "himegisu" || species.id === "kirigirisu") {
    const band = new THREE.Mesh(
      new THREE.SphereGeometry(1, 8, 5),
      dorsalMat,
    );
    band.scale.set(L * 0.055 * slim, L * 0.03, wingLen * 0.46);
    band.position.set(0, L * 0.5, wingZ);
    band.rotation.x = 0.1;
    group.add(band);
  }
  // セスジツユムシ dorsal stripe: orange-brown in males, milky
  // white in females, independent of the green/brown form — in the
  // brown form it nearly matches the ground color and disappears.
  if (species.id === "sesuji") {
    const stripeColor =
      morph?.id === "brown"
        ? variant?.sex === "female"
          ? "#d8c8a8"
          : "#b08a5a"
        : variant?.sex === "female"
          ? "#f0ead0"
          : "#c47a3a";
    const stripe = new THREE.Mesh(
      new THREE.SphereGeometry(1, 8, 5),
      mat(stripeColor, 0.7),
    );
    stripe.scale.set(L * 0.04 * slim, L * 0.028, wingLen * 0.46);
    stripe.position.set(0, L * 0.5, wingZ);
    stripe.rotation.x = 0.1;
    group.add(stripe);
  }
  // クルマバッタモドキ: the pale X across the pronotum.
  if (species.id === "kuruma") {
    for (const tilt of [-0.62, 0.62]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(L * 0.045, L * 0.02, L * 0.34), dorsalMat);
      bar.position.set(0, L * 0.53, L * 0.16);
      bar.rotation.y = tilt;
      bar.rotation.x = 0.08;
      group.add(bar);
    }
  }
  // コバネイナゴ: the dark stripe from behind the eye along the thorax.
  if (species.id === "kobane") {
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5), accentMat);
      stripe.scale.set(L * 0.035, L * 0.05, L * 0.3);
      stripe.position.set(side * L * 0.14, L * 0.44, L * 0.14);
      group.add(stripe);
    }
  }
  // イボバッタ: wart-like bumps along the pronotum.
  if (species.id === "ibo") {
    for (let i = 0; i < 7; i++) {
      const bump = new THREE.Mesh(
        new THREE.SphereGeometry(L * (0.045 + (i % 3) * 0.014), 7, 5),
        accentMat,
      );
      bump.position.set(
        ((i % 3) - 1) * L * 0.07,
        L * 0.52,
        L * (0.3 - i * 0.075),
      );
      group.add(bump);
    }
  }
  // ヒシバッタ: the diamond pronotum stretched back over the abdomen.
  if (species.id === "hishi") {
    const diamond = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), bodyMat);
    diamond.scale.set(L * 0.3, L * 0.1, L * 0.58);
    diamond.position.set(0, L * 0.46, -L * 0.14);
    diamond.rotation.x = 0.1;
    diamond.castShadow = true;
    group.add(diamond);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(L * 0.09, L * 0.34, 7), accentMat);
    tip.rotation.x = -Math.PI / 2 - 0.1;
    tip.position.set(0, L * 0.42, -L * 0.72);
    group.add(tip);
  }
  // ツチイナゴ: pale dorsal stripe and the tear mark under the eye.
  if (species.id === "tsuchi") {
    const stripe = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5), accentMat);
    stripe.scale.set(L * 0.04 * slim, L * 0.028, wingLen * 0.46);
    stripe.position.set(0, L * 0.51, wingZ);
    stripe.rotation.x = 0.1;
    group.add(stripe);
    for (const side of [-1, 1]) {
      const tear = new THREE.Mesh(new THREE.BoxGeometry(L * 0.025, L * 0.13, L * 0.05), mat("#3a2c20", 0.8));
      tear.position.set(side * L * 0.12, L * 0.34, L * 0.44);
      tear.rotation.x = 0.25;
      group.add(tear);
    }
  }
  // Long-winged crickets: the hindwings poke out behind the
  // forewings like a pale tail （スズムシ・ツヅレサセコオロギ）.
  if (longwing && species.bodyShape === "cricket") {
    const tailMat = mat("#d8cbb0", 0.55);
    tailMat.opacity = 0.85;
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(
        new THREE.ConeGeometry(L * 0.045, L * 0.55, 6),
        tailMat,
      );
      tail.scale.y = 1;
      tail.scale.x = 0.55;
      tail.rotation.x = -Math.PI / 2 - 0.06;
      tail.rotation.z = side * 0.1;
      tail.position.set(side * L * 0.05 * slim, L * 0.42, -L * 0.72);
      group.add(tail);
    }
  }
  // Hind legs: thick femur angled up-back, thin tibia down
  for (const side of [-1, 1]) {
    const femur = new THREE.Mesh(
      new THREE.CylinderGeometry(L * 0.055, L * 0.075, L * 0.52, 7),
      legMat,
    );
    femur.position.set(side * L * 0.2 * slim, L * 0.34, -L * 0.08);
    femur.rotation.x = 1.15;
    femur.rotation.z = side * 0.35;
    group.add(femur);
    const tibia = new THREE.Mesh(
      new THREE.CylinderGeometry(L * 0.02, L * 0.015, L * 0.55, 5),
      species.id === "tonosama" ? accentMat : legMat,
    );
    tibia.position.set(side * L * 0.3 * slim, L * 0.2, -L * 0.38);
    tibia.rotation.x = -0.5;
    tibia.rotation.z = side * 0.2;
    group.add(tibia);
    // Front legs
    const front = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.018, L * 0.014, L * 0.4, 5), legMat);
    front.position.set(side * L * 0.16 * slim, L * 0.16, L * 0.3);
    front.rotation.x = 0.7;
    front.rotation.z = side * 0.5;
    group.add(front);
  }
  // Antennae: long for katydid/cricket, short for grasshopper
  const antLen =
    species.id === "onbu"
      ? L * 0.34
      : species.bodyShape === "grasshopper"
        ? L * 0.5
        : L * 1.7;
  for (const side of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(side * L * 0.05, L * 0.5, L * 0.48),
      new THREE.Vector3(side * L * 0.3, L * (0.5 + antLen * 0.35), L * 0.48 + antLen * 0.45),
      new THREE.Vector3(side * L * 0.42, L * 0.42, L * 0.48 + antLen * 0.85),
    );
    const antenna = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, L * 0.012, 4), accentMat);
    group.add(antenna);
  }
  // Cricket cerci (tail feelers)
  if (species.bodyShape === "cricket") {
    for (const side of [-1, 1]) {
      const cercus = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.014, L * 0.008, L * 0.42, 4), accentMat);
      cercus.position.set(side * L * 0.07, L * 0.26, -L * 0.78);
      cercus.rotation.x = Math.PI / 2.2;
      cercus.rotation.z = side * 0.25;
      group.add(cercus);
    }
  }
  // オンブバッタ pair: the small male rides on the female's back,
  // same color form, about half her length.
  if (species.id === "onbu" && variant?.paired) {
    const m = L * 0.52;
    const rider = new THREE.Group();
    const rAbdomen = new THREE.Mesh(new THREE.ConeGeometry(m * 0.16, m * 0.85, 8), bodyMat);
    rAbdomen.rotation.x = -Math.PI / 2 - 0.1;
    rAbdomen.position.set(0, m * 0.3, -m * 0.28);
    rider.add(rAbdomen);
    const rThorax = new THREE.Mesh(new THREE.SphereGeometry(m * 0.16, 9, 7), bodyMat);
    rThorax.scale.set(0.85, 0.95, 1.25);
    rThorax.position.set(0, m * 0.32, m * 0.14);
    rider.add(rThorax);
    const rHead = new THREE.Mesh(new THREE.ConeGeometry(m * 0.11, m * 0.42, 8), bodyMat);
    rHead.rotation.x = Math.PI / 2.4;
    rHead.position.set(0, m * 0.44, m * 0.42);
    rider.add(rHead);
    const rWing = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 6), wingMat);
    rWing.scale.set(m * 0.1, m * 0.04, m * 0.4);
    rWing.position.set(0, m * 0.46, -m * 0.1);
    rider.add(rWing);
    for (const side of [-1, 1]) {
      const rFemur = new THREE.Mesh(
        new THREE.CylinderGeometry(m * 0.04, m * 0.055, m * 0.5, 6),
        legMat,
      );
      rFemur.position.set(side * m * 0.16, m * 0.3, -m * 0.08);
      rFemur.rotation.x = 1.15;
      rFemur.rotation.z = side * 0.4;
      rider.add(rFemur);
      const rFront = new THREE.Mesh(
        new THREE.CylinderGeometry(m * 0.014, m * 0.011, m * 0.42, 5),
        legMat,
      );
      rFront.position.set(side * m * 0.14, m * 0.12, m * 0.3);
      rFront.rotation.x = 0.7;
      rFront.rotation.z = side * 0.55;
      rider.add(rFront);
    }
    rider.position.set(0, L * 0.42, -L * 0.02);
    group.add(rider);
  }
  // Remember which parts cast the shadow; setModelOpacity gates
  // castShadow on the reveal fade and needs the original set.
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.userData.shadowCaster = obj.castShadow;
      (obj.material as THREE.MeshStandardMaterial).userData.baseOpacity = (
        obj.material as THREE.MeshStandardMaterial
      ).opacity;
    }
  });
  return group;
}

/**
 * Set opacity on every material of an insect model (reveal fade).
 * The shadow follows the reveal too: the shadow depth pass ignores
 * material opacity, so a half-revealed insect used to cast a full
 * dark shadow while its body was still a faint ghost — on the
 * hedge leaves （カンタン and the other leaf perchers, whose shadow
 * falls away from the body) that read as a shadow with no insect.
 * Cast only once the body is plainly there.
 */
export function setModelOpacity(model: THREE.Group, opacity: number): void {
  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = obj.material as THREE.MeshStandardMaterial;
      // Respect parts that are translucent by design (cicada wings).
      const base = (mat.userData.baseOpacity as number | undefined) ?? 1;
      mat.opacity = opacity * base;
      obj.visible = opacity > 0.02;
      obj.castShadow = obj.userData.shadowCaster === true && opacity > 0.55;
    }
  });
}
