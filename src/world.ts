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
export const PLAY = { x0: -21.6, x1: 48.0, z0: -33.5, z1: 34.0 };

/**
 * Nearest point of the river's waterline (v0.8.6, for the
 * ambient river sound): the river wraps the west and south
 * ground edges (GROUND x0 -24.2 / z1 36.6, with the shoreline
 * meander wandering a few decimetres around them), so two
 * straight segments are close enough for a sound that only
 * needs "how far, and which way". The east has no river
 * since v0.8.0, so the east forest hears it faintly from
 * the south, across the whole satoyama.
 */
export function riverNearest(
  x: number,
  z: number,
): { x: number; z: number; dist: number } {
  const segments: readonly (readonly [number, number, number, number])[] = [
    [-24.4, -35.8, -24.4, 36.4], // west river
    [-24.4, 36.4, 50.5, 36.4], // south river
  ];
  let best = { x: -24.4, z, dist: Infinity };
  for (const [ax, az, bx, bz] of segments) {
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(
      1,
      Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)),
    );
    const px = ax + dx * t;
    const pz = az + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) best = { x: px, z: pz, dist };
  }
  return best;
}

/**
 * v0.8.0 map expansion: the satoyama grew eastward (playable
 * width 45.6m -> 69.6m, area ~1.53x) and the east river is gone
 * — the river now wraps only the west and south, while the east
 * continues as meadow, a second crop field, short grass and
 * forest, closing with a tree line past PLAY.x1. Insect counts
 * are unchanged, so density drops; anchors and perch surfaces
 * spread into the new ground. The main path bends in a gentle
 * S instead of running ruler-straight, and a second dirt path
 * branches east from the gate path, curving north between the
 * two crop fields into the forest edge.
 */
export function mainPathX(z: number): number {
  return Math.sin(z * 0.16 + 0.5) * 0.9;
}
export const EAST_PATH: readonly (readonly [number, number])[] = [
  [19.5, 26.6], [26, 26.2], [31.5, 23.5], [34, 19], [32.5, 13],
  [30.8, 6], [31.8, -1], [30.6, -8], [32.2, -14.5], [35, -19.5], [37.5, -24],
];
function distToPolyline(
  pts: readonly (readonly [number, number])[], x: number, z: number,
): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0,
      ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}
export function distToEastPath(x: number, z: number): number {
  return distToPolyline(EAST_PATH, x, z);
}
/** Forest-edge path closing the loop: main path -> east path
 *  along the foot of the slope, so the satoyama can be walked
 *  in a circuit (house -> east -> forest edge -> main path). */
export const FOREST_PATH: readonly (readonly [number, number])[] = [
  [mainPathX(-15), -15], [8, -14.2], [16, -15.2], [24, -14.4],
  [30, -15.5], [32.2, -14.5],
];
export function distToForestPath(x: number, z: number): number {
  return distToPolyline(FOREST_PATH, x, z);
}
/**
 * The main path as a polyline (v0.8.1): the S-curve centreline
 * from the mountain down to the branch junction. There is no
 * path south of the junction toward the river — the centreline
 * bends east into the branch path and merges with it, so the
 * main path simply turns toward the house instead of ending in
 * a stub pointing at the south bank.
 */
export const MAIN_PATH: readonly (readonly [number, number])[] = [
  ...Array.from({ length: 27 }, (_, i) => {
    const z = -33 + i * 2.05;
    return [mainPathX(z), z] as const;
  }),
  [mainPathX(22.4), 22.4],
  [-0.7, 24.2], [0, 25.5], [1.6, 26.3], [3.6, 26.6], [6, 26.6],
];
export function distToMainPath(x: number, z: number): number {
  return distToPolyline(MAIN_PATH, x, z);
}
/** Branch path along the front-garden fence to the gate. */
export const BRANCH_PATH: readonly (readonly [number, number])[] = [
  [mainPathX(26.6), 26.6], [9.5, 26.55], [19.5, 26.6],
];
/** Door spur from the gate to the south-facing door. */
export const DOOR_PATH: readonly (readonly [number, number])[] = [
  [19.5, 27.1], [19.5, 24.2],
];
/** Cross paths between the crop plots. */
export const CROSS_PATHS: readonly (readonly (readonly [number, number])[])[] = [
  [[12.1, -4.5], [23.4, -4.5]],
  [[12.1, 3.4], [23.4, 3.4]],
];
/**
 * Is (x, z) clear of every dirt path, allowing `clearance`
 * metres for the plant's own spread beyond the painted edge?
 * Random vegetation placement uses this so no bush, susuki or
 * log roots in the middle of a path (v0.8.1: the east forest
 * bushes and the forest-edge kudzu had no such check and could
 * land on the east / forest paths added in v0.8.0). Half-widths
 * match the painted widths in groundTexture.
 */
export function clearOfPaths(x: number, z: number, clearance: number): boolean {
  return (
    distToMainPath(x, z) > 1.25 + clearance &&
    distToEastPath(x, z) > 0.85 + clearance &&
    distToForestPath(x, z) > 0.75 + clearance &&
    distToPolyline(BRANCH_PATH, x, z) > 0.7 + clearance &&
    distToPolyline(DOOR_PATH, x, z) > 0.8 + clearance &&
    CROSS_PATHS.every((pts) => distToPolyline(pts, x, z) > 0.55 + clearance)
  );
}

/**
 * The crop field east of the hedge. The east field that stood at
 * x 37.6..46.2, z -5.2..9.6 is gone in v0.8.3: its ground is now
 * the 藪 (bush thicket, below), so only the west field remains
 * and random placement must stay out of its rows.
 */
export const WEST_FIELD = { x0: 11.75, x1: 23.75, z0: -13.25, z1: 11.25 };
export function inCropField(x: number, z: number, margin = 0): boolean {
  const f = WEST_FIELD;
  return (
    x > f.x0 - margin && x < f.x1 + margin &&
    z > f.z0 - margin && z < f.z1 + margin
  );
}

/**
 * An irregular blob of ground (v0.8.3): an ellipse whose edge
 * wobbles with direction, so the 藪 and the relocated bamboo
 * grove read as grown colonies, not ruled rectangles. The same
 * edge drives the vegetation scatter, the insect perches and
 * the player's push-out, so what the eye sees is what blocks.
 */
export interface BlobArea {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  /** Wobble phases for the edge harmonics. */
  p1: number;
  p2: number;
  p3: number;
}

/** Normalised distance to a blob's edge: < 1 inside, 1 on it. */
export function blobNormDist(area: BlobArea, x: number, z: number): number {
  const dx = (x - area.cx) / area.rx;
  const dz = (z - area.cz) / area.rz;
  const nd = Math.hypot(dx, dz);
  if (nd < 1e-6) return 0;
  const a = Math.atan2(dz, dx);
  const edge =
    1 +
    0.1 * Math.sin(3 * a + area.p1) +
    0.07 * Math.sin(5 * a + area.p2) +
    0.04 * Math.sin(8 * a + area.p3);
  return nd / edge;
}

export function inBlob(
  area: BlobArea,
  x: number,
  z: number,
  margin = 0,
): boolean {
  return blobNormDist(area, x, z) < 1 + margin / ((area.rx + area.rz) / 2);
}

/**
 * The 藪 (v0.8.3) on the old east field's ground: kudzu vines
 * and tall grasses (susuki and kin) tangled 1-1.5m high, opaque
 * from outside — deliberately not the leaf-cluster masses the
 * thicket bushes use, so it never reads as just more shrubbery
 * (v0.8.4). Entering needs the 藪漕ぎウェア (the game pushes
 * the player back to this edge without it); inside, the foliage
 * itself blocks the view and the ツユムシ類 voices are the
 * clue. The transition across the east side runs meadow -> 藪
 * -> bamboo grove -> east forest.
 * v0.8.5 grew it a little into the east meadow (player
 * request): cx 40.3 -> 39.9, rx 3.2 -> 3.85, rz 7.0 -> 7.4,
 * about 27% more ground. The growth is westward into the
 * meadow plus a touch north/south; the east fringe barely
 * moves (+0.3m) so it does not swallow more of the bamboo
 * grove, and the west edge (x ~36.1) stays ~4.6m clear of
 * the east path. The pond is unchanged and now sits deeper
 * inside; entry restriction, reveal radius, perch surfaces
 * and every scatter exclusion read this same blob, so they
 * follow without further changes.
 */
export const BUSH_AREA: BlobArea = {
  cx: 39.9, cz: 2.05, rx: 3.85, rz: 7.4, p1: 1.3, p2: 4.1, p3: 2.2,
};
export function inBushThicket(x: number, z: number, margin = 0): boolean {
  return inBlob(BUSH_AREA, x, z, margin);
}

/**
 * The small pond inside the 藪 (v0.8.3): wet ground for the
 * waterside species, wadeable only with 長靴 like the paddy.
 * Enlarged the same version from 3.0x2.2m to 4.1x3.5m — the
 * first cut was a puddle the reeds swallowed; this is a
 * sheet of water you can read as a pond through the foliage,
 * still well inside the 藪 blob with a muddy margin all round.
 */
export const POND = { cx: 39.9, cz: 3.6, rx: 2.05, rz: 1.75 };
export function inPond(x: number, z: number, margin = 0): boolean {
  const dx = (x - POND.cx) / (POND.rx + margin);
  const dz = (z - POND.cz) / (POND.rz + margin);
  return dx * dx + dz * dz < 1;
}

/**
 * The bamboo grove (v0.8.3), moved from the southwest river
 * bend to the south side of the east forest, east of the 藪:
 * an irregular colony, not the old narrow rectangle. Widened
 * the same version after the first cut read as a thin strip
 * tucked behind the 藪 — it now runs from the 藪's east fringe
 * to the closing tree row and from the northeast forest block
 * to the southeast patch, so the 藪 -> bamboo -> forest
 * transition has real depth.
 * v0.8.4 thinned it out and stretched it south: 58 culms in a
 * 3.0x8.0m blob (about 75m2, 0.77 culms/m2) read as a wall of
 * bamboo, so the north edge stays where it was (cz - rz =
 * -6.7) while rz grows to 10.2 and cz shifts south to 3.5,
 * pushing the south tip from z 9.3 to 13.7, into the southeast
 * forest patch's west side. The same ground now holds 34
 * culms over about 96m2 (0.35/m2, under half the old density),
 * each with room to see between. The east forest's trees,
 * bushes, rocks and logs already resample clear of this blob,
 * so the grove's southward reach simply thins the forest edge
 * it overlaps instead of colliding with it.
 * ササキリ・ホシササキリ (and the single マツムシ) perch on its
 * sasa tufts, which follow the culms south.
 */
export const BAMBOO_AREA: BlobArea = {
  cx: 45.2, cz: 3.5, rx: 3.0, rz: 10.2, p1: 3.7, p2: 0.6, p3: 5.0,
};
export function inBambooGrove(x: number, z: number, margin = 0): boolean {
  return inBlob(BAMBOO_AREA, x, z, margin);
}

/**
 * The paddy (v0.8.3): four plots in a two-by-two terrace.
 * The first cut stacked two small plots north of the old
 * southern pair with a grass gap between, so the whole read
 * as two unrelated pairs hugging the river corner; the plots
 * are now near-equal in area, share one cross of levees, and
 * their outer edges step only slightly, the way a real
 * 谷戸 paddy is levelled into one block. Levees between and
 * around them stay walkable; the water inside needs 長靴.
 * Plot edges are drawn wavy (levee polylines in buildWorld);
 * these rects are the wet/habitat definition the game and
 * the anchors share.
 *
 * The plots are real terraces, not four squares painted on
 * flat ground: `level` is each plot's mud height, stepping
 * down from the northeast plot (fed by the irrigation
 * channel along the north edge) through the northwest and
 * southeast plots to the southwest plot, which drains back
 * to the river — the ground falls toward the river corner
 * the way a 谷戸 paddy does. terrainHeight carries the
 * steps, the levee crests and the channel banks, so the
 * player, the insects and every anchor stand on the same
 * stepped ground the eye sees.
 */
export const PADDY_PLOTS: readonly {
  x0: number; x1: number; z0: number; z1: number;
  /** Mud height of this terrace step (water sits 3cm over it). */
  level: number;
}[] = [
  { x0: -20.2, x1: -14.8, z0: 14.9, z1: 21.8, level: 0.22 }, // northwest, on the old grove
  { x0: -14.0, x1: -8.8, z0: 15.4, z1: 22.1, level: 0.44 }, // northeast, the top step
  { x0: -20.0, x1: -14.6, z0: 22.7, z1: 29.8, level: 0 }, // southwest, the bottom step
  { x0: -13.8, x1: -8.5, z0: 22.9, z1: 29.5, level: 0.22 }, // southeast
];

/**
 * The irrigation channel （用水路） (v0.8.4 hydraulics fix):
 * the intake is NOT at the paddy's latitude — the river there
 * sits at -0.38, far below the top plot (+0.44 mud, +0.47
 * water), so the old short channel visibly climbed its own
 * embankment into the field. Instead a low stone weir （堰）
 * crosses the river at z≈6.2, well upstream of the paddy,
 * holding a head pond at +0.60 against the east levee; the
 * intake sluice draws from that pond at (-23.2, 4.3) and the
 * channel runs south-east along the west grass, then east
 * along the paddy's north edge, its water surface falling
 * gently the whole way (+0.60 -> +0.50, see channelWaterY)
 * into the top (northeast) plot. Route river -> weir pond
 * -> channel -> top plot -> down the steps -> drain ->
 * river, every step downhill. The drain leaves the bottom
 * (southwest) plot westward to the river.
 */
export const PADDY_CHANNEL: readonly (readonly [number, number])[] = [
  [-23.2, 4.3], [-21.8, 6.8], [-20.6, 9.8], [-19.2, 12.2],
  [-17.2, 13.1], [-15.2, 13.9], [-13.4, 14.55], [-11.7, 15.3],
];
/** Weir crest / head-pond water height on the west river. */
export const WEIR = { z: 6.2, pondY: 0.6, crestY: 0.66 } as const;
export const PADDY_DRAIN: readonly (readonly [number, number])[] = [
  [-20.05, 27.6], [-21.3, 28.15], [-22.7, 28.8],
];
export function distToPaddyChannel(x: number, z: number): number {
  return distToPolyline(PADDY_CHANNEL, x, z);
}
export function inPaddy(x: number, z: number, margin = 0): boolean {
  return PADDY_PLOTS.some(
    (f) =>
      x > f.x0 - margin && x < f.x1 + margin &&
      z > f.z0 - margin && z < f.z1 + margin,
  );
}

/**
 * The east forest (v0.8.3): walkable like the north mountain
 * forest — trunk colliders only, forest floor, undergrowth,
 * fallen logs and rocks between the trees. It fills the
 * northeast (joining the north slope forest), wraps the
 * southeast, and closes the east edge with a dense tree row on
 * a slope rising eastward (terrainHeight), so the playable
 * edge is trees and hillside, not an invisible line.
 */
export function inEastForest(x: number, z: number): boolean {
  return (
    (x > 36.0 && x < 48.2 && z > -25.5 && z < -6.2) || // northeast block
    (x > 40.5 && x < 48.2 && z > 9.8 && z < 19.5) // southeast patch
  );
}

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
 * Wet ground the player can only enter with 長靴 (boots): the
 * four paddy plots (the levees between/around them stay
 * walkable), the pond inside the 藪, and the river shallows
 * along the west and south banks. The game pushes the player
 * out of these rectangles while boots are not owned; insects
 * anchored there stay catchable from the edge.
 */
export const WET_AREAS: { x0: number; x1: number; z0: number; z1: number }[] = [
  ...PADDY_PLOTS.map((f) => ({
    x0: f.x0 + 0.25, x1: f.x1 - 0.25, z0: f.z0 + 0.25, z1: f.z1 - 0.25,
  })),
  // Pond in the 藪, inset from its rim so the muddy edge is walkable.
  { x0: POND.cx - POND.rx + 0.3, x1: POND.cx + POND.rx - 0.3, z0: POND.cz - POND.rz + 0.3, z1: POND.cz + POND.rz - 0.3 },
  { x0: -22.5, x1: -19.35, z0: -36, z1: 36.6 }, // west shallows
  { x0: -22.5, x1: 51, z0: 33.35, z1: 36.6 }, // south shallows
];

export function isWetArea(x: number, z: number): boolean {
  return WET_AREAS.some(
    (a) => x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1,
  );
}

/**
 * Wet habitat a waterside / paddy species may flee to (v0.6.1,
 * extended v0.8.3): the paddy plots including their levees, the
 * damp west / south bank strips, and the pond margin inside
 * the 藪. Fleeing must stay inside this ground — a コバネイナゴ
 * that hops out onto dry land can be caught bare-handed from
 * the path, which erases the boots' point. Landing on a levee
 * or bank edge within net reach from dry ground is still fine;
 * leaving the wet habitat altogether is what this fences off.
 */
export function isWetHabitat(zone: HabitatZone, x: number, z: number): boolean {
  if (zone === "paddy") {
    return inPaddy(x, z, 0.45);
  }
  if (zone === "waterside") {
    return (
      (x >= -21.6 && x <= -18.4 && z >= -13 && z <= 17) || // west bank
      (x >= -17 && x <= 44 && z >= 32.4 && z <= 34) || // south bank
      inPaddy(x, z, 0.45) || // paddy levees and shallows
      inPond(x, z, 0.55) // pond margin in the 藪
    );
  }
  return false;
}
/**
 * What the player's feet are on (v0.8.4), for footstep sounds:
 * the same zone definitions the anchors and the painted ground
 * use, so the sound matches the place the eye sees. Indoors is
 * the game's call (it knows the interior clamp), passed in.
 */
export type GroundSurface =
  | "wood" | "dirt" | "grass" | "water" | "mud"
  | "gravel" | "litter" | "bush" | "soil";

export function groundSurfaceAt(
  x: number,
  z: number,
  indoor = false,
): GroundSurface {
  if (indoor) return "wood";
  // Standing water first: paddy plots, the 藪 pond, the channel
  // bed, and the river shallows.
  if (inPaddy(x, z, -0.1) || inPond(x, z, -0.05)) return "water";
  if (distToPaddyChannel(x, z) < 0.3) return "water";
  if (isWetArea(x, z)) return "water";
  // Damp margins: levee crests, pond rim, channel banks, the
  // wet bank strips along the river.
  if (inPaddy(x, z, 0.55) || inPond(x, z, 0.55)) return "mud";
  if (distToPaddyChannel(x, z) < 0.75) return "mud";
  if (x < -19.6 && z < 17) return "mud";
  if (z > 32.2) return "mud";
  // The 藪 tangle itself: leaf and vine underfoot.
  if (inBushThicket(x, z)) return "bush";
  // Paths are packed dirt, at their painted half-widths.
  if (
    distToMainPath(x, z) < 1.15 ||
    distToEastPath(x, z) < 0.8 ||
    distToForestPath(x, z) < 0.7 ||
    distToPolyline(BRANCH_PATH, x, z) < 0.65 ||
    distToPolyline(DOOR_PATH, x, z) < 0.75 ||
    CROSS_PATHS.some((pts) => distToPolyline(pts, x, z) < 0.5)
  ) {
    return "dirt";
  }
  // Forest floor: north slope, east forest, bamboo grove.
  if (z < -13.5 || inEastForest(x, z) || inBambooGrove(x, z)) {
    return "litter";
  }
  if (inCropField(x, z)) return "soil";
  // Bare gravel along the south bank and the dry bare patch.
  if (z > 30.6) return "gravel";
  if (x > 13 && x < 47 && z > 30.2) return "gravel";
  return "grass";
}

const GROUND = { x0: -24.2, x1: 50.5, z0: -35.8, z1: 36.6 };

/**
 * The shoreline's meander (v0.7.5): how far the waterline sits
 * outward from the ground rect's straight edge at a given point
 * along a shore, in metres. One shared curve drives the ground
 * mesh edge, the painted sand bank, the bank skirt, the shallow
 * ribbon and the reeds/rocks, so every layer wanders together
 * instead of each tracing the rect — three straight bands in
 * register read as a board nailed along the river (2026-12-24
 * player screenshot). Purely visual: PLAY, WET_AREAS, colliders
 * and insect anchors keep their straight-edged definitions, and
 * the meander stays well outside the playable bank.
 */
const SHORE_PHASE = { west: 0.7, east: 2.9, south: 5.1 } as const;
function shoreMeander(along: number, phase: number): number {
  return (
    Math.sin(along * 0.34 + phase) * 0.42 +
    Math.sin(along * 0.83 + phase * 1.7) * 0.24 +
    Math.sin(along * 2.17 + phase * 0.6) * 0.08
  );
}
/** Small height undulation of the bank lip, so the shore's
 *  cross-section rises and settles along its length instead of
 *  running at one ruled height. Faded out where the bank climbs
 *  the mountain slope (callers scale by height). */
function shoreBump(along: number, phase: number): number {
  return (
    Math.sin(along * 1.31 + phase * 2.3) * 0.035 +
    Math.sin(along * 3.7 + phase) * 0.018
  );
}
/**
 * Height of the bank's cross-section (v0.7.5, second pass): the
 * ground itself eases down toward the water over the last 2.3m
 * instead of running flat to a ruled edge and dropping off a
 * dark skirt — that flat plateau with a black rim read as a
 * board laid along the river in first person. `d` is metres
 * inland from the ground edge; the slope starts outside the
 * playable bank on every side (west/east/south PLAY stops
 * 2.6m from the edge), so walking and insect anchors, which
 * take flat terrainHeight, are untouched. Depth and mid-slope
 * bulge vary along the shore, so the water laps higher in some
 * stretches and a dry sand lip stands in others.
 */
function shoreSlopeY(d: number, along: number, phase: number): number {
  if (d >= 2.3) return 0;
  const t = Math.min(1, Math.max(0, 1 - d / 2.3));
  const smooth = t * t * (3 - 2 * t);
  const depth =
    0.34 +
    Math.sin(along * 0.57 + phase * 1.9) * 0.045 +
    Math.sin(along * 1.71 + phase) * 0.02;
  const bulge =
    Math.sin(Math.PI * t) *
    (Math.sin(along * 0.91 + phase * 1.3) * 0.028 +
      Math.sin(along * 2.63 + phase) * 0.012);
  return -depth * smooth + bulge;
}

const smooth01 = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Signed distance to a plot rect: negative inside. */
function plotSignedDist(
  plot: (typeof PADDY_PLOTS)[number],
  x: number,
  z: number,
): number {
  const dx = Math.max(plot.x0 - x, x - plot.x1);
  const dz = Math.max(plot.z0 - z, z - plot.z1);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
  return outside + Math.min(Math.max(dx, dz), 0);
}

/**
 * Terrace height of the paddy block: each plot's level,
 * blended across the levee gaps between plots (so crossing
 * from the top plot to a lower one walks down one bank,
 * never into a ditch between two ridges) and easing to the
 * meadow over ~0.75m outside the block, plus a low levee
 * crest just outside each plot's water edge. The crest is
 * narrow and only ~12cm over the step field, so the levees
 * read as the banks of the steps, not as paths.
 */
function paddyTerraceHeight(x: number, z: number): number {
  let weight = 0;
  let level = 0;
  let crest = 0;
  for (const plot of PADDY_PLOTS) {
    const d = plotSignedDist(plot, x, z);
    const w = d <= 0 ? 1 : smooth01(1 - d / 0.75);
    weight += w;
    level += w * plot.level;
    // Crest bump centred 8cm outside the water edge, tighter
    // on the water side so the inner flank stays under the
    // surface a short way in.
    const bd = (d - 0.08) / (d < 0.08 ? 0.26 : 0.42);
    crest = Math.max(crest, Math.exp(-bd * bd));
  }
  return level / Math.max(1, weight) + crest * 0.12;
}

/** Closest point on the channel: distance and 0..1 along it. */
function channelInfo(x: number, z: number): { dist: number; t: number } {
  let best = Infinity;
  let bestAlong = 0;
  let total = 0;
  const lengths: number[] = [];
  for (let i = 0; i < PADDY_CHANNEL.length - 1; i++) {
    const [ax, az] = PADDY_CHANNEL[i]!;
    const [bx, bz] = PADDY_CHANNEL[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    lengths.push(len);
    total += len;
  }
  let walked = 0;
  for (let i = 0; i < PADDY_CHANNEL.length - 1; i++) {
    const [ax, az] = PADDY_CHANNEL[i]!;
    const [bx, bz] = PADDY_CHANNEL[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const len = lengths[i]!;
    const u = Math.min(
      1,
      Math.max(0, ((x - ax) * dx + (z - az) * dz) / (len * len)),
    );
    const dist = Math.hypot(x - (ax + dx * u), z - (az + dz * u));
    if (dist < best) {
      best = dist;
      bestAlong = walked + len * u;
    }
    walked += len;
  }
  return { dist: best, t: total > 0 ? bestAlong / total : 0 };
}

/**
 * Channel water surface height at fraction `t` along it:
 * a gentle, strictly falling grade from the weir head pond
 * (+0.60, above the top plot's +0.47 water) down to the
 * mouth (+0.50), so the flow into the top plot is downhill
 * at every point. Exported for the hydraulics test.
 *
 * v0.8.4: the old code multiplied bed, banks AND the water
 * ribbon by a taper that grew 0.3 -> 1 over the first 14%
 * of the channel, so the surface literally rose ~35cm from
 * the intake toward the field — water flowing uphill. The
 * taper is gone; only the outer apron now dives below the
 * meadow so the embankment meets the bank slope without a
 * floating edge.
 */
export function channelWaterY(t: number): number {
  return 0.6 - 0.1 * t;
}

/**
 * Channel cross-section height at `dist` from its centreline:
 * a flat bed under the water, banks a hand's breadth over
 * the surface, and an apron easing down through the meadow
 * (below zero at its rim, so where the channel runs along
 * the river bank the apron follows the slope down instead
 * of hovering; terrainHeight takes the max with the meadow,
 * so feet inland never feel the dive). The bank mesh in
 * buildWorld sweeps this same profile, so feet and mesh
 * agree.
 */
function channelHeight(dist: number, t: number): number {
  const waterY = channelWaterY(t);
  const bed = waterY - 0.08;
  const bank = waterY + 0.13;
  const profile: readonly (readonly [number, number])[] = [
    [0, bed], [0.2, bed], [0.34, bank], [0.55, bank - 0.03],
    [0.82, 0.16], [1.08, -0.32],
  ];
  let y = profile[profile.length - 1]![1];
  for (let i = 0; i < profile.length - 1; i++) {
    const [d0, y0] = profile[i]!;
    const [d1, y1] = profile[i + 1]!;
    if (dist <= d1) {
      y = y0 + (y1 - y0) * smooth01((dist - d0) / (d1 - d0));
      break;
    }
  }
  return y;
}

/**
 * Ground height at (x, z). Flat across the fields, garden and south
 * habitats apart from the paddy terraces and their channel in the
 * southwest; from the forest edge (z=-13.5) it climbs in three smooth
 * stages — the forest slope to the old forest row, the steeper
 * mountain-forest slope the player walks up to the tree line
 * (z=-33.2, about 4.7m up), then the backdrop mountain behind it.
 * A slight sideways undulation keeps the slope from reading as a
 * ramp. Everything that stands on the ground — player, insects,
 * trees, bushes, stones — takes its y from here.
 */
export function terrainHeight(x: number, z: number): number {
  const smooth = smooth01;
  const foot = smooth((-13.5 - z) / 12.1);
  const slope = smooth((-25.6 - z) / 8.4);
  const deep = smooth((-33.2 - z) / 15);
  // East slope (v0.8.3): the ground rises eastward under the
  // east forest's closing tree row, fading out toward the
  // southeast short grass so the south stays flat.
  const eastRise =
    smooth((x - 45.6) / 3.4) * 1.6 * smooth((26 - z) / 10);
  const base =
    foot * 2.3 +
    slope * 2.4 +
    deep * 4.6 +
    eastRise +
    Math.sin(x * 0.11) * 0.18 * foot +
    (Math.sin(x * 0.14 + 1.3) * 0.9 + Math.sin(x * 0.05) * 0.6) * deep;
  // Paddy terraces, channel embankment and drain ditch, all
  // on the flat southwest ground (base is 0 there).
  // z from 3.2: the v0.8.4 channel runs north to the weir
  // intake, and its embankment must carry feet the whole way.
  if (x < -7.0 && x > -24.6 && z > 3.2 && z < 31.4) {
    let h = Math.max(base, paddyTerraceHeight(x, z));
    const ch = channelInfo(x, z);
    if (ch.dist < 1.1) h = Math.max(h, channelHeight(ch.dist, ch.t));
    // The drain is a shallow ditch west of the bottom plot.
    if (x < -19.95) {
      const dd = distToPolyline(PADDY_DRAIN, x, z);
      if (dd < 0.5) h -= 0.1 * smooth01(1 - dd / 0.5);
    }
    return h;
  }
  return base;
}

/**
 * Height of the backdrop mountain mesh behind the tree line: the
 * terrain height, tapered down beyond the ground's west/east
 * edges so the ridge settles into the river valley instead of
 * ending in a floating cliff over the far banks.
 */
function mountainHeight(x: number, z: number): number {
  // West/east of the playable ground the backdrop must fall away
  // into the river valley at every z, not just near the seam:
  // the old taper faded out northward, so the mountain plane
  // bridged the west river at full slope height and ended in a
  // floating plateau edge over the far bank (NW/NE corners).
  // The taper starts just outside the ground rect, so the seam
  // along the ground's north edge still matches terrainHeight.
  // Only the west side tapers into the river valley; east of
  // the ground (v0.8.0) the forest simply continues.
  const beyond = Math.max(GROUND.x0 - x, 0);
  const t = Math.min(1, beyond / 4.2);
  const side = t * t * (3 - 2 * t);
  // Past full taper the plane sinks below the waterline, so no
  // bare flat apron of mountain mesh shows over the river.
  return terrainHeight(x, z) * (1 - side * 1.09);
}

/** Trees an insect can sing from: forest edge, scattered, garden, field. */
export const TREE_SPOTS: { x: number; z: number; scale: number }[] = [
  { x: -18, z: -21.5, scale: 1.1 },
  { x: -8, z: -21.8, scale: 1.0 },
  { x: 2, z: -21.5, scale: 1.15 },
  { x: 12, z: -21.8, scale: 1.0 },
  { x: 20, z: -21.5, scale: 1.1 },
  { x: -20, z: 8, scale: 1.05 },
  { x: 25.5, z: -10, scale: 0.95 }, // east meadow (was in the west field's rows)
  { x: 22.5, z: 12.5, scale: 1.0 },
  { x: 14.5, z: 24.5, scale: 0.9 },
  { x: -13, z: -16.5, scale: 0.95 },
  // East expansion (v0.8.0): forest edge, meadow and short grass.
  { x: 32, z: -20.5, scale: 1.05 },
  { x: 42.5, z: -21, scale: 1.1 },
  { x: 27.5, z: -6, scale: 0.95 },
  { x: 45.5, z: 14.5, scale: 1.0 },
  { x: 37, z: 20.5, scale: 0.9 },
  // East forest interior (v0.8.3): a cicada tree inside the
  // walkable northeast block, south of the slope rows.
  { x: 43.8, z: -11.5, scale: 1.0 },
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
  { x: 10.9, z: -8 }, // west field margin (was in the rows)
  { x: -4, z: -18.5 },
  // East expansion stones, beside the east path and meadow.
  { x: 28.6, z: 9 },
  { x: 34.2, z: -3 }, // east meadow since the east field shrank (v0.8.2)
  { x: 40, z: 17.5 },
  { x: 28.8, z: -17.4 }, // south of the forest path, not on it (v0.8.1)
  // East forest floor stones (v0.8.3).
  { x: 42.6, z: -14.8 },
  { x: 44.8, z: 16.2 },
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

type PerchKind = "hedge" | "garden" | "thicket" | "tree" | "bamboo" | "crop" | "kudzu" | "broadleaf" | "rice" | "bush";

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
 * facing `angle` (radians, atan2(z, x) convention), pulled well
 * into the leaves (v0.8.4: 22% in, and 1.5cm down). The recorded
 * ellipsoid is the envelope of a cluster of smaller leaf masses,
 * so a point tangent to the envelope often sits in a gap between
 * clusters — in first person, at near-real size, that read as an
 * insect floating beside the bush. Sitting deeper in the foliage
 * keeps leaves under and behind the feet from every angle.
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
  const horiz = Math.sqrt(Math.max(0.04, 1 - t * t)) * 0.78;
  return {
    x: s.cx + Math.cos(angle) * s.rx * horiz,
    y: y - 0.015,
    z: s.cz + Math.sin(angle) * s.rz * horiz,
  };
}

/** Point near the top of a low mound / leaf cluster (crops, sasa).
 *  v0.8.4: closer to the centre and sunk 2cm — the ellipsoid top
 *  is the tallest leaf tip, and feet planted exactly there floated
 *  over the shorter leaves around it in first person. */
function topPoint(s: PerchSurface): Anchor {
  const angle = Math.random() * Math.PI * 2;
  const off = 0.12 + Math.random() * 0.3;
  const y =
    s.cy + s.ry * Math.sqrt(Math.max(0.1, 1 - off * off)) * 0.96 - 0.02;
  return {
    x: s.cx + Math.cos(angle) * s.rx * off,
    y,
    z: s.cz + Math.sin(angle) * s.rz * off,
  };
}

/**
 * Hedge-face anchor: on the west or east face of a hedge segment.
 * v0.8.4: the clipped hedge is a rounded box (half-width 1.14,
 * tapering toward the top), not the fat ellipsoid that was
 * recorded for it — surfacePoint on that ellipsoid put カンタン /
 * クサヒバリ ~20cm out from the actual face, floating in air in
 * first person. Anchor directly on the box face instead, feet
 * just inside the leaf surface.
 */
function hedgeAnchor(perch: number): Anchor | null {
  const s = pickSurface("hedge");
  if (!s) return null;
  const side = Math.random() < 0.5 ? -1 : 1;
  const groundY = terrainHeight(s.cx, s.cz);
  // Face half-width at this height (1.14 at the base, ~13%
  // narrower at the 1.78m top), minus a foot's depth in.
  const faceX = 1.14 * (1 - 0.13 * Math.min(1, perch / 1.78)) - 0.04;
  return {
    x: s.cx + side * faceX,
    y: groundY + perch,
    z: s.cz + (Math.random() - 0.5) * 1.5,
  };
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
 * Anchor inside the 藪: near the top of a recorded vine-tangle
 * dome when the world is built, else a point in the blob clear
 * of the pond (tests draw anchors without buildWorld).
 * v0.8.4: the 藪 is now a kudzu-leaf dome 1.05-1.45m tall over
 * each centre (see buildWorld), and the recorded surface is
 * that dome's cap — so the anchor sits on the leaf layer near
 * the centre, not on the side of the old shrub ellipsoid,
 * where feet hung in air beside the tangle. Species perch
 * height only nudges within the cap.
 */
function bushAnchor(perch: number): Anchor {
  const surf = pickSurface("bush");
  if (surf) {
    const angle = Math.random() * Math.PI * 2;
    const off = 0.1 + Math.random() * 0.3;
    const capY = surf.cy + surf.ry * Math.sqrt(Math.max(0.1, 1 - off * off));
    return {
      x: surf.cx + Math.cos(angle) * surf.rx * off,
      // On the dome's leaf layer; lower perchers settle a
      // little into it, never above the cap.
      y: capY - 0.03 - Math.max(0, 1.05 - perch) * 0.18,
      z: surf.cz + Math.sin(angle) * surf.rz * off,
    };
  }
  for (let i = 0; i < 40; i++) {
    const x = BUSH_AREA.cx + (Math.random() * 2 - 1) * BUSH_AREA.rx * 0.82;
    const z = BUSH_AREA.cz + (Math.random() * 2 - 1) * BUSH_AREA.rz * 0.82;
    if (inBushThicket(x, z, -0.4) && !inPond(x, z, 0.5)) {
      return { x, y: terrainHeight(x, z) + perch, z };
    }
  }
  return { x: BUSH_AREA.cx - 1.6, y: perch, z: BUSH_AREA.cz - 2.5 };
}

/**
 * Anchor on a sasa tuft in the bamboo grove. v0.8.4: the low
 * perch （ホシササキリ) used surfacePoint on the tuft ellipsoid,
 * which lands ~0.5m out from the tuft centre at mid height —
 * beside the stems, in air. Both perches now stay within the
 * tuft's own radius: on top of the leaf spray, or low among
 * the stems where the leaves actually are.
 */
function bambooAnchor(perch: number, onTop: boolean): Anchor {
  const surf = pickSurface("bamboo");
  if (surf) {
    if (onTop) return topPoint(surf);
    const angle = Math.random() * Math.PI * 2;
    const off = 0.25 + Math.random() * 0.35;
    return {
      x: surf.cx + Math.cos(angle) * surf.rx * off,
      y: surf.cy - surf.ry * (0.55 + Math.random() * 0.35),
      z: surf.cz + Math.sin(angle) * surf.rz * off,
    };
  }
  for (let i = 0; i < 40; i++) {
    const x = BAMBOO_AREA.cx + (Math.random() * 2 - 1) * BAMBOO_AREA.rx * 0.8;
    const z = BAMBOO_AREA.cz + (Math.random() * 2 - 1) * BAMBOO_AREA.rz * 0.8;
    if (inBambooGrove(x, z, -0.3)) {
      return { x, y: terrainHeight(x, z) + perch, z };
    }
  }
  return { x: BAMBOO_AREA.cx, y: perch, z: BAMBOO_AREA.cz };
}

/** Point on a paddy levee crest (any of the four plots, at
 *  that plot's terrace height). */
function paddyLeveeAnchor(): Anchor {
  const plot = PADDY_PLOTS[Math.floor(Math.random() * PADDY_PLOTS.length)]!;
  const side = Math.random();
  const j = () => (Math.random() - 0.5) * 0.4;
  const x =
    side < 0.35
      ? plot.x0 + Math.random() * (plot.x1 - plot.x0)
      : (Math.random() < 0.5 ? plot.x0 - 0.12 : plot.x1 + 0.12) + j();
  const z =
    side < 0.35
      ? (Math.random() < 0.5 ? plot.z0 - 0.12 : plot.z1 + 0.12) + j()
      : plot.z0 + Math.random() * (plot.z1 - plot.z0);
  return { x, y: terrainHeight(x, z) + 0.015, z };
}

/** Point on the pond's muddy margin inside the 藪. */
function pondMarginAnchor(): Anchor {
  const a = Math.random() * Math.PI * 2;
  const r = 1.04 + Math.random() * 0.22;
  return {
    x: POND.cx + Math.cos(a) * POND.rx * r,
    y: 0.02,
    z: POND.cz + Math.sin(a) * POND.rz * r,
  };
}

/**
 * Trees each cicada holds, by species: ミンミンゼミ and ヒグラシ
 * keep to the shaded forest edge, ニイニイゼミ to the garden and
 * field trees where a low trunk is within reach, ツクツクボウシ
 * to scattered trees, アブラゼミ anywhere. Indices into TREE_SPOTS.
 */
const CICADA_TREES: Partial<Record<SpeciesId, number[]>> = {
  aburazemi: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  minmin: [0, 1, 2, 3, 9, 5, 10, 11],
  higurashi: [0, 1, 2, 3, 4, 9, 10, 11],
  tsukutsuku: [5, 6, 7, 8, 3, 4, 10, 11, 12, 13, 15],
  niinii: [7, 8, 6, 5, 2, 12, 13, 14, 15],
  kumazemi: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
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
    name: "東の林",
    trees: [10, 11, 12, 13, 14, 15],
    affinity: {
      tsukutsuku: 2.8, kumazemi: 2.2, niinii: 1.6,
      minmin: 1.2, higurashi: 1.0, aburazemi: 0.5,
    },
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
    case "grass": {
      // Low in the grass tufts, not at the nominal perch height.
      // West field, plus the east meadow / east grass. Samples
      // that land in the paddy, the 藪 or the bamboo grove are
      // redrawn: those grounds have their own residents.
      for (let i = 0; i < 24; i++) {
        const r = Math.random();
        const a =
          r < 0.5
            ? at(rnd(-20, -6), 0.01, rnd(-13, 18))
            : r < 0.8
              ? at(rnd(24.5, 33), 0.01, rnd(-12, 22))
              : at(rnd(34, 46.5), 0.01, rnd(13, 23.5));
        if (
          !inPaddy(a.x, a.z, 0.3) &&
          distToPaddyChannel(a.x, a.z) > 0.45 &&
          !inBushThicket(a.x, a.z, 0.2) &&
          !inBambooGrove(a.x, a.z, 0.2)
        ) {
          return a;
        }
      }
      return at(-10, 0.02, 0);
    }
    case "waterside": {
      // Damp grass along the west and south banks, the paddy
      // levees (the extended plots included) and the pond
      // margin inside the 藪 (v0.8.3).
      const r = Math.random();
      if (r < 0.42) return at(rnd(-21.2, -18.6), 0.01, rnd(-12, 13.5));
      if (r < 0.62) return at(rnd(-16, 42), 0.01, rnd(32.6, 33.6));
      if (r < 0.88) return paddyLeveeAnchor();
      return pondMarginAnchor();
    }
    case "thicket": {
      const s = pickSurface("thicket");
      if (s)
        return surfacePoint(
          s,
          perch + terrainHeight(s.cx, s.cz),
          Math.random() * Math.PI * 2,
        );
      return at(rnd(-20, 44), perch, rnd(-24, -15));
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
    case "shade": {
      // Forest floor on the mountain slope and in the east
      // forest (v0.8.3), or the garden shade.
      const r = Math.random();
      if (r < 0.5) return at(rnd(-9, 46), 0.01, rnd(-25, -19.5));
      if (r < 0.68) return at(rnd(14, 23), 0.01, rnd(12.5, 15));
      if (r < 0.86) return at(rnd(37.5, 47), 0.01, rnd(-23, -8));
      return at(rnd(41.5, 47), 0.01, rnd(10.5, 18.5));
    }
    case "ground": {
      const r = Math.random();
      if (r < 0.4)
        return at((Math.random() < 0.5 ? -1 : 1) * rnd(2.0, 3.2), 0.01, rnd(-17, 24));
      if (r < 0.65) return at(rnd(12, 23), 0.01, rnd(17, 24));
      // East meadow and the east grass.
      return Math.random() < 0.5
        ? at(rnd(25, 33), 0.01, rnd(-12, 22))
        : at(rnd(34, 46), 0.01, rnd(13, 23));
    }
    case "bamboo":
      // On a low sasa leaf cluster in the grove (east, v0.8.3).
      return bambooAnchor(perch, true);
    case "field": {
      if (perch < 0.3) {
        // Ground singer between the crop rows (west field; the
        // east field became the 藪 in v0.8.3).
        const row = Math.floor(rnd(0, 9));
        return at(13.45 + row * 1.15, 0.01, rnd(-11, 9.5));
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
      return at(rnd(-5, 30), 0.01, rnd(27, 33.2));
    case "shortgrass":
      // Southeast short grass, plus the crop field margin
      // （クルマバッタモドキ）.
      return Math.random() < 0.85
        ? at(rnd(11, 46.5), 0.01, rnd(26.5, 30.8))
        : at(rnd(10.8, 12.2), 0.01, rnd(-11, 10));
    case "paddy": {
      // Rice tops and the levees of all four plots （コバネイナゴ）.
      if (Math.random() < 0.55) {
        const surf = pickSurface("rice");
        if (surf) return topPoint(surf);
      }
      return paddyLeveeAnchor();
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
        ? at(rnd(14, 45), 0.015, rnd(31, 33.6))
        : at((Math.random() < 0.5 ? -1 : 1) * rnd(1.6, 3.0), 0.015, rnd(-16, 30));
    case "dryground":
      // Dry ground surface and dead grass: the strip south of the
      // garden/grassland and the path edges （ヒシバッタ）.
      return Math.random() < 0.45
        ? at(rnd(-4, 11), 0.015, rnd(24, 27.2))
        : Math.random() < 0.55
          ? at(rnd(34, 46), 0.015, rnd(20, 25.5))
          : at((Math.random() < 0.5 ? -1 : 1) * rnd(1.6, 3.2), 0.015, rnd(-14, 30));
    case "kudzu": {
      // On a kudzu mound at the forest edge （ツチイナゴ）.
      const surf = pickSurface("kudzu");
      if (surf)
        return surfacePoint(
          surf,
          perch + terrainHeight(surf.cx, surf.cz),
          Math.random() * Math.PI * 2,
        );
      return at(rnd(-16, 40), perch, rnd(-19.5, -17.8));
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
  kutsuwamushi: { x: 20, z: -18, spreadX: 6, spreadZ: 2 },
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
  moriokame: { x: -6, z: -20.5, spreadX: 9, spreadZ: 1.2 },
  // The cross levee between the northern and southern paddy
  // rows (v0.8.3): damp low grass over the water, south of the
  // クサキリ bank colony, so the three Conocephalus separate
  // by place.
  usuiro: { x: -17.4, z: 22.3, spreadX: 2.2, spreadZ: 0.25 },
  // Dry short grass at the garden's east edge, near the house.
  kuchinaga: { x: 20.5, z: 18.5, spreadX: 2, spreadZ: 1.5 },
  // The single スズムシ holds the damp northwest forest edge,
  // away from the other singers' dense patches.
  suzumushi: { x: -15, z: -20.5, spreadX: 3, spreadZ: 1.2 },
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
  if (species.id === "matsumushi") {
    // The single マツムシ sings from the bamboo grove's sasa
    // (east since v0.8.3), not the hedge crowd.
    return bambooAnchor(species.perch, true);
  }
  if (species.id === "hoshi") {
    // ホシササキリ followed the grove east (v0.8.3): low on the
    // sasa at its sunny edge, below ササキリ's perch.
    return bambooAnchor(species.perch, false);
  }
  if (
    species.id === "sesuji" ||
    species.id === "tsuyumushi" ||
    species.id === "heriguro"
  ) {
    // ツユムシ類 hold the 藪 (v0.8.3): most perch inside it,
    // where only the voice gives them away; a minority keep to
    // the hedge / garden leaves as before. ヘリグロツユムシ is
    // silent, so half of its few stay findable outside.
    const bushShare = species.id === "heriguro" ? 0.5 : 0.8;
    if (Math.random() < bushShare) return bushAnchor(species.perch);
  }
  if (species.id === "kanetataki") {
    // Half the カネタタキ moved into the 藪 (v0.8.3); the rest
    // keep the garden bushes by the house.
    if (Math.random() < 0.5) return bushAnchor(species.perch);
    const anchor = gardenAnchor(species.perch);
    if (anchor) return anchor;
  }
  if (species.id === "kusahibari" && Math.random() < 0.4) {
    // クサヒバリ also sings from inside the 藪.
    return bushAnchor(species.perch);
  }
  const colony = COLONIES[species.id];
  if (colony) {
    // Triangular jitter: denser toward the patch center. These are
    // the ground / grass colonies; y is the ground contact height.
    const jitter = (spread: number) =>
      ((Math.random() + Math.random()) / 2 - 0.5) * 2 * spread;
    // Redraw points that land in the irrigation channel
    // (its v0.8.4 route passes the west-bank colony).
    let cx = colony.x;
    let cz = colony.z;
    for (let i = 0; i < 24; i++) {
      cx = colony.x + jitter(colony.spreadX);
      cz = colony.z + jitter(colony.spreadZ);
      if (distToPaddyChannel(cx, cz) > 0.55) break;
    }
    return {
      x: cx,
      y:
        terrainHeight(cx, cz) +
        (inPaddy(cx, cz, 0.45)
          ? 0.02 // on the levee crest (terrain carries its height)
          : species.zone === "grass" || species.zone === "waterside"
            ? 0.02
            : 0.01),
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
    if (kind === "hedge") {
      // On the clipped face itself, not the recorded ellipsoid.
      const anchor = hedgeAnchor(0.7);
      if (anchor) return anchor;
      continue;
    }
    if (kind === "garden" || kind === "kudzu") {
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
  const sizeX = 1536;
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
  // The southwest bamboo grove moved east in v0.8.3; its old
  // ground is paddy now (painted with the plots below).
  // Forest floor, north band, and thicket ground up the slope
  softRect(GROUND.x0, GROUND.z0, GROUND.x1, -18, [52, 72, 40, 0.8], 2.4);
  softRect(-22, GROUND.z0, -11, -13, [62, 88, 44, 0.65], 1.8);
  softRect(13, GROUND.z0, 49, -13, [62, 88, 44, 0.65], 1.8);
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
  softRect(11.25, 13.35, 23.65, 18.95, [74, 120, 56, 0.9], 0.55);
  softRect(11.25, 24.15, 23.65, 25.85, [78, 124, 58, 0.86], 0.55);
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
  // Fine blade grain over the mown lawn (v0.7.3): thousands of
  // short strokes in close greens so the ground itself reads as
  // cut grass between the 3D blades, instead of flat paint with
  // tufts standing on it. Flower beds repaint over this below.
  strokes(11.3, 13.4, 23.6, 18.9, 9000, 0.05, 0.14, [
    [62, 104, 46, 1], [88, 132, 58, 1], [112, 152, 72, 1], [74, 118, 52, 1],
  ], 0.3);
  strokes(11.3, 24.2, 23.6, 25.8, 2600, 0.05, 0.14, [
    [62, 104, 46, 1], [88, 132, 58, 1], [112, 152, 72, 1],
  ], 0.3);
  strokes(11.3, 19.2, 16.0, 24.1, 2200, 0.05, 0.15, [
    [62, 104, 46, 1], [92, 134, 60, 1], [116, 150, 74, 1],
  ], 0.28);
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

  // East expansion (v0.8.0): meadow between the fields, a second
  // crop field, and east grass. Boundaries are diagonal soft
  // rects / blob chains so the new ground does not read as
  // another set of ruled rectangles.
  softRect(23.5, -14, 38.5, 24, [126, 152, 78, 0.45], 2.6);
  mottle(24, -13, 37.5, 23, 190, 0.8, 2.6, [
    [148, 166, 88, 0.16], [108, 138, 64, 0.16],
  ]);
  softRect(33.8, 9.8, 48.5, 25.5, [118, 146, 74, 0.5], 2.4);
  mottle(34.5, 10.5, 47.5, 25, 140, 0.8, 2.4, [
    [150, 168, 92, 0.15], [104, 134, 62, 0.15],
  ]);
  // Dry patch in the east grass （ヒシバッタ's second ground).
  softRect(33.5, 19.5, 47, 26, [168, 152, 96, 0.4], 1.8);
  strokes(34, 20, 46.5, 25.8, 800, 0.12, 0.32, [
    [190, 172, 110, 1], [156, 152, 92, 1], [128, 142, 80, 1],
  ], 0.32);
  // Meadow north of the 藪, to the east forest edge.
  softRect(35.5, -13.5, 40, -4.8, [126, 152, 78, 0.45], 2.2);
  // East forest floor (v0.8.3): dark leaf litter under the
  // northeast block and the southeast patch, joining the north
  // slope forest floor painted above.
  softRect(35.8, -25.5, 48.6, -6.0, [52, 72, 40, 0.82], 2.0);
  softRect(40.2, 9.4, 48.6, 20.0, [52, 72, 40, 0.82], 2.0);
  mottle(36.5, -24.5, 48, -7, 110, 0.7, 1.9, [
    [66, 88, 46, 0.22], [44, 62, 34, 0.22], [96, 78, 46, 0.16],
  ]);
  mottle(41, 10.2, 48, 19.2, 70, 0.7, 1.9, [
    [66, 88, 46, 0.22], [44, 62, 34, 0.22], [96, 78, 46, 0.16],
  ]);
  strokes(36.2, -25, 48.4, -6.6, 1500, 0.1, 0.3, [
    [96, 78, 46, 1], [70, 92, 50, 1], [80, 66, 42, 1],
  ], 0.32);
  strokes(40.6, 9.8, 48.4, 19.6, 900, 0.1, 0.3, [
    [96, 78, 46, 1], [70, 92, 50, 1], [80, 66, 42, 1],
  ], 0.32);
  // 藪 floor (v0.8.3) where the east crop field was: shaded,
  // damp earth under the vine tangle, darkest around the
  // pond. The foliage itself is 3D; this is what shows between.
  // The rect follows the v0.8.5 blob west/north/south.
  softRect(35.7, -5.9, 44.0, 9.7, [48, 70, 38, 0.85], 1.8);
  mottle(36.2, -5.3, 43.5, 9.1, 150, 0.6, 1.7, [
    [62, 88, 44, 0.24], [40, 60, 32, 0.24], [84, 84, 50, 0.16],
  ]);
  strokes(36.0, -5.5, 43.7, 9.3, 2000, 0.1, 0.3, [
    [96, 78, 46, 1], [70, 92, 50, 1], [80, 66, 42, 1],
  ], 0.3);
  // Pond mud rim inside the 藪.
  blob(POND.cx, POND.cz, 2.8, [66, 72, 48, 0.55]);
  blob(POND.cx, POND.cz, 2.3, [58, 68, 52, 0.6]);
  // Bamboo grove floor, east of the 藪: shaded earth under a
  // thick fall of pale bamboo leaves. Real fallen-leaf
  // instances lie over this. The painted floor follows the
  // grove's v0.8.4 reach south into the southeast forest edge.
  softRect(41.8, -7.2, 48.4, 14.2, [56, 84, 44, 0.78], 1.6);
  mottle(42.2, -6.6, 48.0, 13.6, 130, 0.6, 1.6, [
    [104, 96, 58, 0.22], [66, 84, 48, 0.2],
  ]);
  strokes(42.2, -6.6, 48.0, 13.6, 2700, 0.14, 0.38, [
    [168, 150, 96, 1], [132, 122, 74, 1], [96, 110, 62, 1], [120, 104, 62, 1],
  ], 0.34);
  // Forest floor continues east across the slope.
  softRect(24, GROUND.z0, GROUND.x1, -13, [62, 88, 44, 0.6], 2.2);
  strokes(24, -19, GROUND.x1 - 0.5, -13.5, 900, 0.1, 0.3, [
    [96, 78, 46, 1], [70, 92, 50, 1], [80, 66, 42, 1],
  ], 0.3);

  // River banks: pale sand/gravel easing into a dark wet edge at
  // the waterline, on the west, south and east. The rivers end at
  // the mountain foot; north is slope and forest floor all the way
  // up. The grass-to-sand boundary follows the shared shore
  // meander (scaled down, so the sand strip itself narrows and
  // widens along the river) instead of running parallel to the
  // waterline at a fixed distance — two straight lines with a
  // flat gradient between them read as a board (v0.7.5).
  const wavyBank = (
    edge: number, outward: number, innerDist: number,
    along0: number, along1: number, horizontal: boolean, phase: number,
  ) => {
    const innerCoord = edge - outward * innerDist;
    const grad = horizontal
      ? g.createLinearGradient(0, pz(innerCoord), 0, pz(edge + outward * 0.6))
      : g.createLinearGradient(px(innerCoord), 0, px(edge + outward * 0.6), 0);
    grad.addColorStop(0, "rgba(164,150,108,0)");
    grad.addColorStop(0.42, "rgba(172,158,116,0.78)");
    grad.addColorStop(0.72, "rgba(154,142,106,0.92)");
    grad.addColorStop(0.9, "rgba(124,118,92,0.97)");
    grad.addColorStop(1, "rgba(98,96,74,1)");
    g.fillStyle = grad;
    g.beginPath();
    const steps = Math.max(8, Math.round((along1 - along0) / 0.8));
    for (let i = 0; i <= steps; i++) {
      const along = along0 + (i / steps) * (along1 - along0);
      const coord =
        edge -
        outward *
          (innerDist -
            shoreMeander(along, phase) * 0.62 -
            Math.sin(along * 3.1 + phase) * 0.12);
      const x = horizontal ? px(along) : px(coord);
      const y = horizontal ? pz(coord) : pz(along);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    const outer = edge + outward * 0.6;
    if (horizontal) {
      g.lineTo(px(along1), pz(outer));
      g.lineTo(px(along0), pz(outer));
    } else {
      g.lineTo(px(outer), pz(along1));
      g.lineTo(px(outer), pz(along0));
    }
    g.closePath();
    g.fill();
  };
  wavyBank(GROUND.x0, -1, 4.7, -19, GROUND.z1, false, SHORE_PHASE.west);
  wavyBank(GROUND.z1, 1, 3.4, GROUND.x0, GROUND.x1, true, SHORE_PHASE.south);
  // North of z=-19 the west/east banks climb the mountain slope:
  // the sand strip narrows and feathers out as the forest floor
  // takes over, instead of the painted bank stopping dead at a
  // ruler-straight line across the slope (the NW/NE seam).
  const northBank = (edge: number, inward: number) => {
    const segs: readonly (readonly [number, number, number])[] = [
      // [centre offset inward from the edge, z, width]
      [2.3, -16.8, 4.3], [1.95, -22, 3.6], [1.5, -26, 2.8],
      [1.1, -30, 2.1], [0.8, -33, 1.6], [0.65, GROUND.z0, 1.35],
    ];
    // Alpha starts near the flat bank's strength where the two
    // overlap and thins up the slope, so no step shows at z=-19.
    const alphas = [0.85, 0.68, 0.56, 0.47, 0.4];
    for (let i = 0; i < segs.length - 1; i++) {
      const [o0, z0, w0] = segs[i]!;
      const [o1, z1, w1] = segs[i + 1]!;
      path(
        [[edge + inward * o0, z0], [edge + inward * o1, z1]],
        (w0 + w1) / 2, [164, 150, 108, alphas[i]!], 1.15,
      );
    }
    // Dark wet edge hugging the waterline all the way up.
    path(
      [[edge + inward * 0.32, -18.4], [edge + inward * 0.3, GROUND.z0]],
      0.85, [86, 88, 62, 0.5], 0.65,
    );
  };
  northBank(GROUND.x0, 1);
  // Bank grain: fine sand and small stones, low contrast
  speckle(GROUND.x0, -19, -19.8, GROUND.z1, 7000, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.16, 0.38);
  speckle(GROUND.x0, 33.4, GROUND.x1, GROUND.z1, 7000, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.16, 0.38);
  // Grain on the narrowed north bank strips, kept inside them.
  speckle(GROUND.x0, GROUND.z0, GROUND.x0 + 1.7, -18.5, 800, 0.025, 0.07, [
    [150, 136, 102, 1], [196, 182, 140, 1], [128, 118, 92, 1],
  ], 0.14, 0.32);
  // Wet sheen and grass creeping into the bank: a dark damp
  // band hugging each waterline, with short strokes where the
  // meadow gives way to shingle, so the shore transition reads
  // grass -> sand -> wet edge instead of one painted ramp.
  mottle(GROUND.x0, -19, -22.6, GROUND.z1, 130, 0.4, 1.3, [
    [96, 98, 74, 0.18], [116, 118, 90, 0.15],
  ]);
  mottle(GROUND.x0, 34.9, GROUND.x1, GROUND.z1, 130, 0.4, 1.3, [
    [96, 98, 74, 0.18], [116, 118, 90, 0.15],
  ]);
  strokes(-21.5, -18, -19.9, GROUND.z1 - 0.4, 1100, 0.1, 0.3, [
    [118, 140, 78, 1], [148, 156, 96, 1], [96, 122, 66, 1],
  ], 0.32);
  strokes(GROUND.x0 + 0.6, 33.3, GROUND.x1 - 0.6, 34.9, 1100, 0.1, 0.3, [
    [118, 140, 78, 1], [148, 156, 96, 1], [96, 122, 66, 1],
  ], 0.32);
  // Irregular blotches along each shore (v0.7.5): grass tongues
  // reaching into the sand, sand spilling back into the grass,
  // and damp patches along the wet edge, all following the
  // meander — so no band of the bank runs at one width or one
  // tone for more than a few metres.
  for (const [edge, outward, innerDist, a0, a1, horizontal, phase] of [
    [GROUND.x0, -1, 4.7, -18.5, GROUND.z1 - 0.3, false, SHORE_PHASE.west],
    [GROUND.z1, 1, 3.4, GROUND.x0 + 0.4, GROUND.x1 - 0.4, true, SHORE_PHASE.south],
  ] as const) {
    for (let along = a0; along <= a1; along += 0.55) {
      if (rand() < 0.22) continue;
      const inner =
        edge -
        outward * (innerDist - shoreMeander(along, phase) * 0.62);
      const kind = rand();
      const coord =
        kind < 0.45
          ? inner + outward * (rand() - 0.35) * 1.7 // grass/sand mix at the boundary
          : kind < 0.75
            ? inner + outward * (0.9 + rand() * 1.9) // sand tone drift
            : edge - outward * (0.25 + rand() * 1.0); // damp wet edge
      const colors: readonly RGBA[] =
        kind < 0.45
          ? [[104, 132, 70, 0.15], [128, 148, 82, 0.13], [176, 162, 118, 0.14]]
          : kind < 0.75
            ? [[188, 172, 128, 0.13], [156, 146, 114, 0.13], [166, 152, 112, 0.12]]
            : [[96, 98, 74, 0.17], [112, 114, 88, 0.15], [88, 92, 70, 0.16]];
      const c = colors[Math.floor(rand() * colors.length)]!;
      const r = 0.3 + rand() * 0.45;
      if (horizontal) blob(along + (rand() - 0.5) * 0.5, coord, r, c);
      else blob(coord, along + (rand() - 0.5) * 0.5, r, c);
    }
  }
  // Grass creeping into the north bank strips too, so the
  // feathered sand does not read as a painted ramp up the slope.
  strokes(GROUND.x0 + 0.5, GROUND.z0 + 1, GROUND.x0 + 2.4, -17.5, 650, 0.1, 0.3, [
    [96, 122, 66, 1], [118, 140, 78, 1], [80, 104, 56, 1],
  ], 0.3);

  // Silent-grasshopper habitats in the southern extension, painted
  // after the banks so their ground reads clearly: paddy mud
  // southwest, riverbank low grass center, short grass southeast,
  // bare gravel by the bank, dry ground strip north of them.
  // Paddy: wet mud with standing-water sheen and grassy levees
  // around the four plots, so it reads as 田んぼ from above.
  // Wet mud, but kept in the meadow's value range: the old
  // blue-green [74,96,74] showed around the plots as a dark
  // navy frame wherever the levee ridge did not cover it.
  // The wider, fainter rect is the terrace bank's apron where
  // the stepped ground eases back to the meadow.
  for (const plot of PADDY_PLOTS) {
    softRect(
      plot.x0 - 0.95, plot.z0 - 0.95, plot.x1 + 0.95, plot.z1 + 0.95,
      [102, 116, 68, 0.38], 1.1,
    );
    softRect(
      plot.x0 - 0.4, plot.z0 - 0.4, plot.x1 + 0.4, plot.z1 + 0.4,
      [90, 108, 68, 0.9], 0.9,
    );
    mottle(plot.x0, plot.z0, plot.x1, plot.z1, 55, 0.5, 1.5, [
      [108, 124, 88, 0.3], [76, 96, 62, 0.3], [122, 136, 98, 0.22],
    ]);
    speckle(plot.x0, plot.z0, plot.x1, plot.z1, 750, 0.03, 0.08, [
      [70, 90, 58, 1], [112, 128, 94, 1],
    ], 0.14, 0.32);
  }
  // Levee crests painted under the 3D ridges, wandering a
  // little so no plot edge runs ruler-straight (v0.8.3).
  // Narrow and muted olive, not the old bright yellow-green
  // band that read as a path from above.
  const levee: RGBA = [96, 108, 62, 0.8];
  for (const plot of PADDY_PLOTS) {
    const wob = (t: number, seed: number) =>
      Math.sin(t * 2.3 + seed) * 0.1 + Math.sin(t * 5.1 + seed * 2) * 0.04;
    const edgePts = (
      x0: number, z0: number, x1: number, z1: number, seed: number,
    ): [number, number][] => {
      const pts: [number, number][] = [];
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
        pts.push(horiz ? [x, z + wob(t, seed)] : [x + wob(t, seed), z]);
      }
      return pts;
    };
    path(edgePts(plot.x0 - 0.08, plot.z0 - 0.08, plot.x1 + 0.08, plot.z0 - 0.08, plot.z0), 0.34, levee, 0.3);
    path(edgePts(plot.x0 - 0.08, plot.z1 + 0.08, plot.x1 + 0.08, plot.z1 + 0.08, plot.z1), 0.34, levee, 0.3);
    path(edgePts(plot.x0 - 0.08, plot.z0 - 0.08, plot.x0 - 0.08, plot.z1 + 0.08, plot.x0), 0.34, levee, 0.3);
    path(edgePts(plot.x1 + 0.08, plot.z0 - 0.08, plot.x1 + 0.08, plot.z1 + 0.08, plot.x1), 0.34, levee, 0.3);
  }
  // Irrigation channel and drain painted under their 3D banks:
  // a grassy embankment strip with a damp bed, so the water's
  // route from the river to the top plot shows from above.
  path(PADDY_CHANNEL, 1.8, [100, 112, 66, 0.55], 0.8);
  path(PADDY_CHANNEL, 0.66, [68, 82, 60, 0.85], 0.35);
  path(PADDY_DRAIN, 0.85, [96, 104, 68, 0.6], 0.55);
  path(PADDY_DRAIN, 0.38, [70, 84, 64, 0.8], 0.3);
  // Riverbank low grass with worn sandy patches
  softRect(-5.5, 26.6, 30, 33.8, [140, 162, 84, 0.62], 1.6);
  mottle(-5, 27, 29, 33.4, 200, 0.5, 1.6, [
    [156, 174, 92, 0.2], [120, 146, 72, 0.2], [178, 160, 110, 0.18],
  ]);
  speckle(-5, 27, 29, 33.4, 2400, 0.03, 0.08, [
    [110, 134, 64, 1], [168, 186, 104, 1], [178, 160, 110, 1],
  ], 0.14, 0.32);
  // Southeast short grass: dry yellow-green, patchy
  softRect(10.8, 26.2, 47.5, 31.0, [112, 140, 70, 0.8], 1.5);
  mottle(11.2, 26.6, 47, 30.7, 240, 0.5, 1.5, [
    [164, 176, 96, 0.2], [132, 150, 76, 0.2], [172, 164, 104, 0.16],
  ]);
  speckle(11.2, 26.6, 47, 30.7, 3600, 0.03, 0.08, [
    [96, 124, 58, 1], [150, 168, 92, 1],
  ], 0.14, 0.3);
  // Blade grain in the short grass too, with a dry minority so
  // it stays sun-bleached at the edges without going pale.
  strokes(11.2, 26.5, 47.2, 30.8, 13000, 0.06, 0.17, [
    [78, 116, 52, 1], [104, 140, 64, 1], [132, 158, 80, 1], [158, 156, 96, 1],
  ], 0.3);
  // Bare gravel by the south bank （イボバッタ's ground): grey-tan
  // riverbank shingle, not beige matting. Broad sand/grey drift,
  // thousands of pebble-sized grains, a sparse scatter of larger
  // stones, and dry-grass tint creeping in from the short-grass
  // edge so the boundary is a gradient, not a line. Real pebble
  // instances are scattered over it in buildWorld.
  softRect(13.6, 30.8, 46.5, 34.0, [166, 154, 130, 0.95], 1.3);
  mottle(13.8, 31, 46, 33.9, 200, 0.6, 1.8, [
    [178, 166, 140, 0.22], [150, 142, 120, 0.22], [162, 150, 124, 0.2],
  ]);
  speckle(13.7, 30.9, 46.2, 34.0, 12000, 0.025, 0.065, [
    [138, 130, 112, 1], [188, 176, 150, 1], [158, 146, 122, 1],
    [120, 114, 100, 1], [200, 188, 162, 1],
  ], 0.2, 0.45);
  speckle(13.8, 31, 46, 33.9, 800, 0.07, 0.13, [
    [132, 124, 108, 1], [182, 170, 146, 1], [150, 140, 118, 1],
  ], 0.3, 0.55);
  mottle(13.8, 30.5, 46, 31.8, 100, 0.4, 1.1, [
    [150, 162, 92, 0.2], [168, 164, 104, 0.18],
  ]);
  strokes(13.9, 30.7, 46, 32.4, 520, 0.12, 0.3, [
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

  // Blade grain across the meadows so gaps between weed clumps
  // read as grass, not flat ground (paths repaint over this).
  strokes(-19.2, -13.8, -4.1, 23.4, 7000, 0.08, 0.22, [
    [84, 122, 56, 1], [112, 146, 70, 1], [138, 160, 86, 1],
  ], 0.24);
  strokes(-4.1, -13.4, 11.1, 23.4, 7000, 0.08, 0.22, [
    [76, 116, 52, 1], [104, 140, 66, 1], [130, 154, 82, 1],
  ], 0.24);
  strokes(23.8, -13.5, 48, 25.5, 9000, 0.08, 0.22, [
    [80, 120, 54, 1], [108, 144, 68, 1], [134, 158, 84, 1],
  ], 0.24);
  // Dirt paths, painted last over the habitats: from the branch
  // junction up the mountain slope into the forest, branch east along the
  // front-garden fence, then a spur north through the gate to the
  // south-facing door (v0.6.0). The centreline wanders a touch and
  // the edges feather into the grass; a paler worn strip runs
  // down the middle.
  const mainPathPts = MAIN_PATH.map(([x, z]) => [x, z] as [number, number]);
  // Full width down to where the centreline starts bending east
  // into the branch path; the bend tapers segment by segment
  // down to the branch width, so the turn reads as one path
  // curving toward the house with nothing heading south of the
  // junction (v0.8.1).
  const mainBend = mainPathPts.length - 5;
  const eastPathPts = EAST_PATH.map(([x, z]) => [x, z] as [number, number]);
  const dirt: RGBA = [169, 138, 95, 0.96];
  const worn: RGBA = [188, 160, 116, 0.5];
  path(mainPathPts.slice(0, mainBend + 1), 2.5, dirt, 0.6);
  path(mainPathPts.slice(0, mainBend + 1), 1.15, worn, 0.7);
  const bendWidths = [2.3, 2.0, 1.65, 1.4];
  for (let i = mainBend; i < mainPathPts.length - 1; i++) {
    const w = bendWidths[Math.min(i - mainBend, bendWidths.length - 1)]!;
    path([mainPathPts[i]!, mainPathPts[i + 1]!], w, dirt, 0.55);
    path([mainPathPts[i]!, mainPathPts[i + 1]!], w * 0.46, worn, 0.6);
  }
  path(BRANCH_PATH.map(([x, z]) => [x, z] as [number, number]), 1.4, dirt, 0.5);
  path(DOOR_PATH.map(([x, z]) => [x, z] as [number, number]), 1.6, dirt, 0.45);
  path(eastPathPts, 1.7, dirt, 0.55);
  path(FOREST_PATH.map(([x, z]) => [x, z] as [number, number]), 1.5, dirt, 0.55);
  path([[mainPathX(26.6), 26.6], [19.5, 26.6]], 0.65, worn, 0.55);
  path(DOOR_PATH.map(([x, z]) => [x, z] as [number, number]), 0.75, worn, 0.5);
  path(eastPathPts, 0.8, worn, 0.6);
  path(FOREST_PATH.map(([x, z]) => [x, z] as [number, number]), 0.7, worn, 0.6);
  speckle(-2.2, -33, 2.2, 26.6, 2400, 0.025, 0.07, [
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

/**
 * River water texture (v0.7.1): layered flow bands, wavy current
 * streaks and short sky glints over a deep teal base, drawn
 * wrapped so the tile never seams. The game scrolls the offset
 * for a slow current, and the same canvas doubles as the bump
 * map, so the streaks catch the sun as moving glints instead of
 * reading as stripes painted on a blue board. Deterministic
 * seed: the same river every visit.
 */
function waterTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const rand = seededRandom(20261226);
  g.fillStyle = "#548794";
  g.fillRect(0, 0, size, size);
  // Draw every mark nine times (wrapped) so nothing clips at the
  // tile edge.
  const wrapped = (draw: (ox: number, oy: number) => void) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) draw(ox, oy);
    }
  };
  // Broad flow bands: elongated soft ellipses, deep and pale
  // alternating, so the surface has slow structure at a glance.
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 60 + rand() * 170;
    const ry = 7 + rand() * 22;
    const deep = rand() < 0.55;
    const a = 0.05 + rand() * 0.1;
    wrapped((ox, oy) => {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rx);
      grad.addColorStop(0, deep ? `rgba(24,54,66,${a})` : `rgba(110,160,164,${a})`);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x + ox, y + oy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
    });
  }
  // Current streaks: long, slightly wavy lines along the flow,
  // dark in the troughs and pale where the sky catches.
  g.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 36 + rand() * 150;
    const sway = (rand() - 0.5) * 7;
    const pale = rand() < 0.52;
    g.strokeStyle = pale
      ? `rgba(178,216,224,${0.05 + rand() * 0.15})`
      : `rgba(18,44,56,${0.06 + rand() * 0.15})`;
    g.lineWidth = 0.8 + rand() * 2.6;
    wrapped((ox, oy) => {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(
        x + ox + len / 2, y + oy + sway,
        x + ox + len, y + oy + sway * 0.4,
      );
      g.stroke();
    });
  }
  // Sky glints: short bright dashes, the sparkle layer.
  for (let i = 0; i < 260; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 22;
    g.strokeStyle = `rgba(226,242,246,${0.1 + rand() * 0.24})`;
    g.lineWidth = 0.8 + rand() * 1.4;
    wrapped((ox, oy) => {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.lineTo(x + ox + len, y + oy + (rand() - 0.5) * 2);
      g.stroke();
    });
  }
  // Fine grain so close water never goes flat.
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    g.fillStyle = rand() < 0.5
      ? `rgba(200,228,232,${0.04 + rand() * 0.08})`
      : `rgba(16,40,50,${0.04 + rand() * 0.08})`;
    wrapped((ox, oy) => {
      g.beginPath();
      g.ellipse(x + ox, y + oy, 2 + rand() * 7, 0.7 + rand() * 1.6, 0, 0, Math.PI * 2);
      g.fill();
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Shallow-water ribbon texture (v0.7.1): u runs from the bank
 * (wet sand, nearly opaque) through the pale shallow and a
 * broken foam line to clear water (fully transparent), v runs
 * along the shore and tiles. Painted over ribbons that hug the
 * bank skirt, it softens the ruler-straight ground edge into a
 * meandering waterline.
 */
function shallowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const rand = seededRandom(20261227);
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "rgba(168,156,122,0.2)");
  grad.addColorStop(0.3, "rgba(158,162,130,0.32)");
  grad.addColorStop(0.52, "rgba(132,172,166,0.42)");
  grad.addColorStop(0.72, "rgba(110,162,168,0.28)");
  grad.addColorStop(1, "rgba(110,162,168,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  // Mottling in the wet sand and shallow.
  for (let i = 0; i < 260; i++) {
    const x = rand() * w * 0.75;
    const y = rand() * h;
    g.fillStyle = rand() < 0.5
      ? `rgba(118,112,88,${0.03 + rand() * 0.07})`
      : `rgba(204,212,188,${0.03 + rand() * 0.07})`;
    for (const oy of [-h, 0, h]) {
      g.beginPath();
      g.ellipse(x, y + oy, 3 + rand() * 14, 1.5 + rand() * 5, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Broken foam flecks along the waterline band.
  g.lineCap = "round";
  for (let i = 0; i < 190; i++) {
    const x = w * (0.46 + rand() * 0.2);
    const y = rand() * h;
    const len = 4 + rand() * 16;
    g.strokeStyle = `rgba(238,246,244,${0.14 + rand() * 0.3})`;
    g.lineWidth = 0.8 + rand() * 1.8;
    for (const oy of [-h, 0, h]) {
      g.beginPath();
      g.moveTo(x, y + oy);
      g.lineTo(x + (rand() - 0.5) * 5, y + oy + len);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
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
 * counts sum to about 7,100 tufts across two InstancedMeshes
 * (lawn and tall weed). The tufts are narrower and far denser than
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
    count: 760,
    x0: 11.45, x1: 23.55, z0: 13.45, z1: 18.85,
    height: [0.1, 0.16], width: [0.36, 0.48],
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
    count: 480,
    x0: 11.2, x1: 23.3, z0: 24.2, z1: 25.8,
    height: [0.1, 0.16], width: [0.36, 0.48],
    hue: [0.245, 0.285], saturation: [0.3, 0.44], lightness: [0.8, 0.94],
    tilt: 0.035,
    accept: (x, z) =>
      !inRect(x, z, 16.8, 18.45, 24.3, 25.7) &&
      !inRect(x, z, 20.55, 22.4, 24.3, 25.7) &&
      !nearAny(x, z, [[24.6, 24.7, 0.62], [11.2, 24.9, 0.62], [14.5, 24.5, 0.45]]),
  },
  {
    // West side garden beside the house.
    name: "side garden lawn",
    kind: "lawn",
    count: 220,
    x0: 11.2, x1: 16.1, z0: 19.2, z1: 24.1,
    height: [0.12, 0.22], width: [0.38, 0.5],
    hue: [0.235, 0.285], saturation: [0.3, 0.46], lightness: [0.78, 0.94],
    tilt: 0.045,
  },
  {
    // West grass field: the tall meadow the susuki rise from.
    name: "west grass field",
    kind: "weed",
    count: 1900,
    x0: -19.2, x1: -4.1, z0: -13.8, z1: 12.1,
    height: [0.48, 0.78], width: [0.52, 0.72],
    hue: [0.205, 0.27], saturation: [0.34, 0.56], lightness: [0.72, 0.96],
    tilt: 0.1,
  },
  {
    // Meadow south of the west field, east of the paddy plots.
    name: "southwest meadow",
    kind: "weed",
    count: 270,
    x0: -8.2, x1: -4.1, z0: 12.1, z1: 23.45,
    height: [0.42, 0.68], width: [0.5, 0.68],
    hue: [0.21, 0.275], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.1,
  },
  {
    // Grassy strip south of the paddy terrace, easing into
    // the south bank.
    name: "southwest meadow south",
    kind: "weed",
    count: 120,
    x0: -19.5, x1: -8.0, z0: 30.2, z1: 32.6,
    height: [0.34, 0.58], width: [0.46, 0.64],
    hue: [0.215, 0.28], saturation: [0.33, 0.52], lightness: [0.72, 0.94],
    tilt: 0.09,
  },
  {
    // Sparse undergrowth on the bamboo grove floor (east since
    // v0.8.3), under the sasa clusters. The rect follows the
    // grove south (v0.8.4); the count barely grows, so the
    // thinned grove's floor stays sparse.
    name: "bamboo undergrowth",
    kind: "weed",
    count: 190,
    x0: 41.9, x1: 48.1, z0: -6.7, z1: 13.7,
    height: [0.28, 0.5], width: [0.44, 0.6],
    hue: [0.25, 0.31], saturation: [0.32, 0.48], lightness: [0.68, 0.88],
    tilt: 0.08,
    accept: (x, z) => inBambooGrove(x, z, 0.3),
  },
  {
    // Tall grass tangled through the 藪 (v0.8.3), part of what
    // makes it opaque; the pond stays clear (grassExcluded).
    // v0.8.4: with the shrub masses gone, this is half the
    // 藪's body — taller (0.8-1.35m, up through the kudzu
    // leaves) and denser, the way susuki and kin choke a real
    // vine thicket. v0.8.5: rect and count follow the grown
    // blob (950 -> 1150 keeps the density on 27% more ground).
    name: "bush thicket grass",
    kind: "weed",
    count: 1150,
    x0: 35.9, x1: 44.0, z0: -5.8, z1: 9.7,
    height: [0.8, 1.35], width: [0.55, 0.8],
    hue: [0.235, 0.3], saturation: [0.32, 0.5], lightness: [0.62, 0.86],
    tilt: 0.11,
    accept: (x, z) => inBushThicket(x, z, 0.25),
  },
  {
    // East forest floor undergrowth (v0.8.3): sparse and low,
    // like the mountain forest floor.
    name: "east forest undergrowth",
    kind: "weed",
    count: 620,
    x0: 36.2, x1: 47.7, z0: -25.2, z1: 19.2,
    height: [0.24, 0.5], width: [0.44, 0.62],
    hue: [0.24, 0.31], saturation: [0.3, 0.46], lightness: [0.6, 0.82],
    tilt: 0.08,
    accept: (x, z) => inEastForest(x, z),
  },
  {
    // Central meadow either side of the dirt path, up to the hedge.
    name: "central meadow",
    kind: "weed",
    count: 1250,
    x0: -4.1, x1: 7.55, z0: -13.4, z1: 23.45,
    height: [0.34, 0.62], width: [0.48, 0.66],
    hue: [0.215, 0.28], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.09,
  },
  {
    // Meadow between the hedge / crop field and the garden fence.
    name: "garden approach meadow",
    kind: "weed",
    count: 280,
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
    count: 330,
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
    count: 1500,
    x0: -19.3, x1: 47.5, z0: -19.3, z1: -13.2,
    height: [0.45, 0.8], width: [0.5, 0.7],
    hue: [0.235, 0.305], saturation: [0.32, 0.5], lightness: [0.68, 0.9],
    tilt: 0.1,
    accept: (x, z) =>
      !nearAny(x, z, [
        [-16, -18.6, 1.05], [-6, -18.2, 0.95], [4, -18.6, 1.0],
        [14, -18.2, 0.95], [20.5, -17.9, 0.9], [-10.5, -17.2, 0.55],
        [10.5, -17.2, 0.55],
      ]),
  },
  {
    // Mountain forest floor: sparse, lower undergrowth among the
    // leaf litter, not a meadow up the slope.
    name: "mountain undergrowth",
    kind: "weed",
    count: 620,
    x0: -19.3, x1: 47.5, z0: -32.9, z1: -19.3,
    height: [0.24, 0.5], width: [0.44, 0.62],
    hue: [0.24, 0.31], saturation: [0.3, 0.46], lightness: [0.62, 0.84],
    tilt: 0.08,
  },
  {
    // Southeast short grass: low and dense, stopping where the
    // bare gravel begins.
    name: "southeast short grass",
    kind: "lawn",
    count: 1900,
    x0: 11.15, x1: 47.2, z0: 26.45, z1: 30.6,
    height: [0.18, 0.3], width: [0.38, 0.52],
    hue: [0.2, 0.26], saturation: [0.36, 0.54], lightness: [0.74, 0.95],
    tilt: 0.06,
  },
  {
    // Dry fringe where the short grass gives way to bare gravel:
    // sparse parched tufts rooting into the shingle's north edge,
    // so the boundary is a gradient of plants, not a line.
    name: "bare gravel fringe",
    kind: "lawn",
    count: 240,
    x0: 13.9, x1: 46.2, z0: 30.15, z1: 31.9,
    height: [0.12, 0.26], width: [0.34, 0.46],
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
    count: 240,
    x0: 10.7, x1: 11.65, z0: -11.5, z1: 10.8,
    height: [0.2, 0.34], width: [0.38, 0.5],
    hue: [0.21, 0.27], saturation: [0.34, 0.52], lightness: [0.72, 0.94],
    tilt: 0.07,
  },
  {
    // East meadow between the two crop fields (v0.8.0).
    name: "east meadow",
    kind: "weed",
    count: 2000,
    x0: 23.6, x1: 37.4, z0: -13.5, z1: 25.8,
    height: [0.4, 0.72], width: [0.5, 0.7],
    hue: [0.21, 0.275], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.1,
  },
  {
    // East grass south of the 藪 and bamboo grove, west of the
    // southeast forest patch.
    name: "east grass",
    kind: "weed",
    count: 1300,
    x0: 33.9, x1: 47.6, z0: 9.9, z1: 25.9,
    height: [0.36, 0.64], width: [0.48, 0.68],
    hue: [0.215, 0.28], saturation: [0.34, 0.54], lightness: [0.72, 0.95],
    tilt: 0.09,
    accept: (x, z) => !inEastForest(x, z),
  },
  {
    // Meadow north of the 藪, up to the east forest edge.
    name: "east meadow north margin",
    kind: "weed",
    count: 380,
    x0: 34.0, x1: 40.5, z0: -13.8, z1: -5.5,
    height: [0.4, 0.7], width: [0.5, 0.7],
    hue: [0.225, 0.29], saturation: [0.32, 0.5], lightness: [0.68, 0.9],
    tilt: 0.1,
    accept: (x, z) => !inEastForest(x, z) && !inBushThicket(x, z, 0.2),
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
    distToMainPath(x, z) < 1.72 || // main path, ending at the branch junction
    CROSS_PATHS.some((pts) => distToPolyline(pts, x, z) < 0.85) || // crop cross paths
    distToEastPath(x, z) < 1.35 || // east dirt path (v0.8.0)
    distToForestPath(x, z) < 1.2 || // forest-edge loop path
    inRect(x, z, -0.5, 19.9, 25.55, 27.65) || // branch path to the gate
    inRect(x, z, 18.35, 20.65, 23.8, 27.65) || // door spur
    inCropField(x, z) || // the crop field
    inPaddy(x, z, 0.3) || // all four paddy plots
    distToPaddyChannel(x, z) < 0.8 || // the irrigation channel and its banks
    distToPolyline(PADDY_DRAIN, x, z) < 0.55 || // the paddy drain
    inPond(x, z, 0.18) || // the pond in the 藪
    inRect(x, z, -5.75, 10.75, 26.25, 34.5) || // south riverbank
    inRect(x, z, 13.35, 46.8, 31.95, 34.5) || // bare gravel (fringe tufts root north of this)
    inRect(x, z, -4.75, 11.05, 25.3, 27.05) || // dry ground strip (fringe tufts root north of this)
    inRect(x, z, 15.95, 23.05, 18.65, 24.35) || // house (south-facing: 6.4 wide, 5 deep)
    inRect(x, z, 7.85, 10.15, -12.6, 12.6) || // hedge interior
    x < -19.35 || x > 48.2 || z > 33.35 // west/south river banks, east tree line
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
 * A rock: an icosphere pushed in and out by direction noise so no
 * two variants share a silhouette, with vertex colours doing the
 * surface work — pale weathered faces, darker crevices where the
 * radius dips, and moss creeping over the upward faces. Colours
 * stay near white so an instance colour (or the material colour)
 * tints the whole stone; moss is a green multiplier, so it reads
 * green over any grey. `moss` 0 gives clean river shingle, whose
 * underside instead darkens like a wet waterline.
 */
function rockGeometry(seed: number, detail: number, moss: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    // Layered trig noise on direction: duplicated vertices of the
    // non-indexed polyhedron share a direction, so they displace
    // identically and the surface never cracks.
    const n =
      Math.sin(p.x * 3.1 + seed) * Math.cos(p.y * 2.7 + seed * 1.7) * 0.5 +
      Math.sin(p.z * 4.3 + p.x * 2.0 + seed * 2.3) * 0.32 +
      Math.sin((p.x + p.y + p.z) * 6.1 + seed * 3.1) * 0.18;
    const r = 0.86 + n * 0.17;
    pos.setXYZ(i, p.x * r, p.y * r, p.z * r);
    const grain =
      0.5 +
      0.5 * Math.sin(p.x * 21 + p.y * 17 + p.z * 25 + seed * 5.0);
    let shade = 0.78 + grain * 0.22 + n * 0.16;
    let cr = shade;
    let cg = shade * 0.99;
    let cb = shade * 0.94;
    // Moss on the sky-facing side, in patches the noise picks.
    const mossiness =
      moss * Math.max(0, p.y + 0.1) * Math.max(0, n + 0.3) * 2.6;
    if (mossiness > 0.04) {
      const m = Math.min(0.82, mossiness);
      cr = cr * (1 - m) + 0.34 * m;
      cg = cg * (1 - m) + 0.52 * m;
      cb = cb * (1 - m) + 0.26 * m;
    }
    if (moss === 0 && p.y < -0.15) {
      // Wet underside for shingle and shore rocks.
      const wet = Math.min(0.45, (-p.y - 0.15) * 0.55);
      cr *= 1 - wet;
      cg *= 1 - wet;
      cb *= 1 - wet * 0.85;
    }
    colors[i * 3] = cr;
    colors[i * 3 + 1] = cg;
    colors[i * 3 + 2] = cb;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * A fallen log as one merged geometry (the game rolls the mesh, so
 * it must stay a single Mesh): a tapered trunk with longitudinal
 * bark furrows, weathered grey patches and moss in the crevices,
 * cut ends showing growth rings, and a broken branch stub. Local
 * axis is +y, length 3.2, radius 0.30 at the butt tapering to
 * 0.24 — the old cylinder's exact envelope, so the capsule
 * collider and roll animation are untouched.
 */
function logGeometry(seed: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = seededRandom(seed);
  const pushVert = (
    x: number, y: number, z: number,
    r: number, g: number, b: number,
  ): number => {
    positions.push(x, y, z);
    colors.push(r, g, b);
    return positions.length / 3 - 1;
  };
  const barkColor = (
    theta: number, along: number, groove: number,
  ): [number, number, number] => {
    const patch =
      0.5 +
      0.5 *
        Math.sin(theta * 3.0 + seed + along * 2.2) *
        Math.sin(along * 5.1 - theta * 1.3 + seed * 2.0);
    // Brown bark, grey where weathered, near-black in furrows.
    let r = 0.42 + patch * 0.1;
    let g = 0.3 + patch * 0.09;
    let b = 0.2 + patch * 0.08;
    const grey = Math.max(0, patch - 0.62) * 1.1;
    r += grey * 0.16;
    g += grey * 0.17;
    b += grey * 0.16;
    const dark = 1 - groove * 0.55;
    r *= dark;
    g *= dark;
    b *= dark;
    // Moss settles in damp furrows in patches along the trunk.
    const mossy =
      Math.max(0, Math.sin(along * 3.7 + seed * 4.0) - 0.25) *
      (0.35 + groove * 0.65);
    if (mossy > 0.05) {
      const m = Math.min(0.7, mossy);
      r = r * (1 - m) + 0.22 * m;
      g = g * (1 - m) + 0.38 * m;
      b = b * (1 - m) + 0.16 * m;
    }
    // Authored in sRGB above; vertex colours are linear, and
    // skipping the conversion washed the bark out to grey pipe.
    return [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
  };
  const lin = (c: number): number => Math.pow(c, 2.2);
  // Trunk tube.
  const radial = 18;
  const rings = 14;
  const half = 1.6;
  const radiusAt = (t: number): number => 0.3 - t * 0.06;
  const ringStart: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const y = -half + t * half * 2;
    ringStart.push(positions.length / 3);
    for (let i = 0; i <= radial; i++) {
      const theta = (i / radial) * Math.PI * 2;
      const furrow = Math.pow(
        Math.abs(Math.sin(theta * 7 + seed + Math.sin(t * 9 + seed) * 0.35)),
        1.6,
      );
      const lump =
        Math.sin(theta * 3 + t * 7 + seed * 2.0) * 0.012 +
        Math.sin(t * 23 + theta * 5) * 0.006;
      const r = radiusAt(t) * (1 - furrow * 0.13) + lump;
      const [cr, cg, cb] = barkColor(theta, t, furrow);
      pushVert(Math.cos(theta) * r, y, Math.sin(theta) * r, cr, cg, cb);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < radial; i++) {
      const a = (ringStart[j] as number) + i;
      const b = a + 1;
      const c = (ringStart[j + 1] as number) + i;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  // Cut ends: concentric growth rings, dark bark rim, pale heart.
  for (const end of [-1, 1] as const) {
    const t = end < 0 ? 0 : 1;
    const y = end * half;
    const rOut = radiusAt(t);
    const ringBands = 6;
    const bandStart: number[] = [];
    for (let band = 0; band <= ringBands; band++) {
      const f = band / ringBands;
      // Slightly dished: the heart sits a touch inside the rim.
      const yy = y - end * (1 - f) * 0.018;
      bandStart.push(positions.length / 3);
      for (let i = 0; i <= radial; i++) {
        const theta = (i / radial) * Math.PI * 2;
        const wobble = 1 + Math.sin(theta * 5 + seed + band) * 0.02;
        const r = Math.max(0.001, rOut * f * wobble);
        let cr: number, cg: number, cb: number;
        if (band === ringBands) {
          [cr, cg, cb] = barkColor(theta, t, 0.4);
        } else if (band % 2 === 0) {
          cr = lin(0.78); cg = lin(0.63); cb = lin(0.42);
        } else {
          cr = lin(0.63); cg = lin(0.47); cb = lin(0.3);
        }
        pushVert(Math.cos(theta) * r, yy, Math.sin(theta) * r, cr, cg, cb);
      }
    }
    for (let band = 0; band < ringBands; band++) {
      for (let i = 0; i < radial; i++) {
        const a = (bandStart[band] as number) + i;
        const b = a + 1;
        const c = (bandStart[band + 1] as number) + i;
        const d = c + 1;
        if (end > 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
  }
  // Broken branch stubs: short tapered tubes poking out of the
  // trunk, ringed ends like the cut faces.
  const stubs = 2;
  for (let s = 0; s < stubs; s++) {
    const theta = rand() * Math.PI * 2;
    const t = 0.25 + rand() * 0.55;
    const baseY = -half + t * half * 2;
    const dir = new THREE.Vector3(
      Math.cos(theta), 0.55 + rand() * 0.4, Math.sin(theta),
    ).normalize();
    const side = new THREE.Vector3(-Math.sin(theta), 0, Math.cos(theta));
    const up = new THREE.Vector3().crossVectors(dir, side);
    const base = new THREE.Vector3(
      Math.cos(theta) * radiusAt(t) * 0.82, baseY, Math.sin(theta) * radiusAt(t) * 0.82,
    );
    const len = 0.22 + rand() * 0.2;
    const stubRadial = 8;
    const stubRings: number[] = [];
    for (let j = 0; j <= 2; j++) {
      const f = j / 2;
      const centre = base.clone().addScaledVector(dir, len * f);
      const r = 0.055 * (1 - f * 0.45);
      stubRings.push(positions.length / 3);
      for (let i = 0; i <= stubRadial; i++) {
        const a = (i / stubRadial) * Math.PI * 2;
        const off = side
          .clone()
          .multiplyScalar(Math.cos(a) * r)
          .addScaledVector(up, Math.sin(a) * r);
        const [cr, cg, cb] = barkColor(theta + a * 0.2, t + f * 0.1, 0.3);
        pushVert(
          centre.x + off.x, centre.y + off.y, centre.z + off.z, cr, cg, cb,
        );
      }
    }
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < stubRadial; i++) {
        const a = (stubRings[j] as number) + i;
        const b = a + 1;
        const c = (stubRings[j + 1] as number) + i;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    // Stub end cap.
    const tip = base.clone().addScaledVector(dir, len);
    const centreIdx = pushVert(tip.x, tip.y, tip.z, lin(0.72), lin(0.56), lin(0.37));
    const lastRing = stubRings[2] as number;
    for (let i = 0; i < stubRadial; i++) {
      indices.push(centreIdx, lastRing + i, lastRing + i + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position", new THREE.Float32BufferAttribute(positions, 3),
  );
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A sawn-timber box with the grain baked into vertex colours:
 * long streaks running along `grain`, weathered grey patches,
 * darker plank seams when `planks` splits the wide face, and
 * pale end grain (concentric rings) on the cut ends. Colours
 * are authored in sRGB and converted, like logGeometry —
 * skipping that washed the bark out to grey pipe. One shared
 * vertex-colour material can then serve the fence, gate, door
 * and window trim, with instance colours for per-piece tone.
 */
function timberGeometry(
  w: number,
  h: number,
  d: number,
  seed: number,
  grain: "x" | "y" | "z" = "y",
  planks = 0,
  base: readonly [number, number, number] = [0.56, 0.42, 0.27],
): THREE.BufferGeometry {
  const seg = (len: number) =>
    Math.max(1, Math.min(40, Math.round(len / 0.14)));
  const geo = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  const lin = (c: number) => Math.pow(Math.max(0, c), 2.2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nor.getX(i);
    const ny = nor.getY(i);
    const nz = nor.getZ(i);
    const along = grain === "x" ? x : grain === "y" ? y : z;
    const acrossA = grain === "x" ? y : x;
    const acrossB = grain === "z" ? y : z;
    const endFace =
      (grain === "x" && Math.abs(nx) > 0.9) ||
      (grain === "y" && Math.abs(ny) > 0.9) ||
      (grain === "z" && Math.abs(nz) > 0.9);
    let r: number, g: number, b: number;
    if (endFace) {
      // Cut end: growth rings around the centre of the section.
      const ring =
        0.5 +
        0.5 *
          Math.sin(
            Math.hypot(acrossA * 1.4, acrossB) * 90 + seed * 3.0,
          );
      const tone = 0.82 + ring * 0.3;
      r = base[0] * 1.28 * tone;
      g = base[1] * 1.26 * tone;
      b = base[2] * 1.2 * tone;
    } else {
      const streak =
        0.5 +
        0.5 *
          Math.sin(
            acrossA * 64 +
              acrossB * 47 +
              Math.sin(along * 2.6 + seed) * 2.4 +
              seed * 7.0,
          );
      const fine =
        0.5 + 0.5 * Math.sin(acrossA * 170 - acrossB * 120 + seed * 13.0);
      const patch =
        0.5 +
        0.5 *
          Math.sin(along * 1.9 + seed * 2.0) *
          Math.sin(acrossA * 5.0 - acrossB * 4.0 + seed);
      let tone = 0.8 + streak * 0.3 + fine * 0.1;
      r = base[0] * tone;
      g = base[1] * tone;
      b = base[2] * tone;
      // Sun-weathered grey creeping over the surface in patches.
      const grey = Math.max(0, patch - 0.58) * 0.85;
      r += grey * 0.14;
      g += grey * 0.15;
      b += grey * 0.15;
      // An occasional knot: a dark eye the grain bends around.
      const knot = Math.hypot(
        along - Math.sin(seed * 12.3) * 0.3,
        acrossA * 2.2,
        acrossB * 2.2,
      );
      if (knot < 0.09) {
        const k = 1 - knot / 0.09;
        r *= 1 - k * 0.55;
        g *= 1 - k * 0.58;
        b *= 1 - k * 0.55;
      }
      if (planks > 1) {
        // Seams between the boards of a plank door / gate: dark
        // lines across the wide face, each board a touch
        // different in tone.
        const span = grain === "y" ? w : h;
        const u = (acrossA + span / 2) / span;
        const board = Math.floor(u * planks);
        const frac = u * planks - board;
        const seam = Math.min(frac, 1 - frac) * span / planks;
        const boardTone =
          0.92 + 0.14 * (0.5 + 0.5 * Math.sin(board * 12.9 + seed * 5.0));
        const dark = seam < 0.008 ? 0.45 : 1;
        r *= boardTone * dark;
        g *= boardTone * dark;
        b *= boardTone * dark;
      }
    }
    colors[i * 3] = lin(r);
    colors[i * 3 + 1] = lin(g);
    colors[i * 3 + 2] = lin(b);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Merge transformed, vertex-coloured parts into one geometry
 * (position/normal/colour only), so a whole flower bed's soil,
 * edging boards and the like stay a single draw call. Parts
 * without a colour attribute are filled with `tint`.
 */
function mergeParts(
  parts: readonly {
    geo: THREE.BufferGeometry;
    matrix?: THREE.Matrix4;
    tint?: readonly [number, number, number];
  }[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  for (const part of parts) {
    const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const col = geo.getAttribute("color");
    if (part.matrix) normalMatrix.getNormalMatrix(part.matrix);
    const tint = part.tint ?? [1, 1, 1];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (part.matrix) v.applyMatrix4(part.matrix);
      positions.push(v.x, v.y, v.z);
      n.fromBufferAttribute(nor, i);
      if (part.matrix) n.applyMatrix3(normalMatrix).normalize();
      normals.push(n.x, n.y, n.z);
      if (col) {
        colors.push(
          col.getX(i) * tint[0],
          col.getY(i) * tint[1],
          col.getZ(i) * tint[2],
        );
      } else {
        colors.push(tint[0], tint[1], tint[2]);
      }
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/** Matrix from position / Euler (YXZ) / scale, for mergeParts. */
function partMatrix(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")),
    new THREE.Vector3(sx, sy, sz),
  );
  return m;
}

/**
 * One flower-bed soil mound: a low box whose top domes gently
 * and crumbles at the edges, vertex-coloured as dark mulchy
 * earth with paler dry crumbs on top and damp sides. Sized to
 * the painted bed rects; the stone edging sits on its rim.
 */
function soilMoundGeometry(
  w: number,
  d: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(
    w,
    0.17,
    d,
    Math.max(4, Math.round(w / 0.22)),
    1,
    Math.max(4, Math.round(d / 0.22)),
  );
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  const lin = (c: number) => Math.pow(Math.max(0, c), 2.2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const top = nor.getY(i) > 0.9;
    const fx = Math.abs(x) / (w / 2);
    const fz = Math.abs(z) / (d / 2);
    const dome = Math.max(0, 1 - Math.pow(Math.max(fx, fz), 3));
    const crumble =
      Math.sin(x * 9.1 + seed) * Math.cos(z * 7.3 + seed * 1.7) * 0.012 +
      Math.sin(x * 23 + z * 19 + seed * 3.0) * 0.006;
    if (top) pos.setY(i, y + dome * 0.055 + crumble);
    const grain =
      0.5 +
      0.5 * Math.sin(x * 31 + z * 27 + seed * 5.0) *
        Math.sin(z * 41 - x * 13);
    const dry = top ? 0.85 + dome * 0.5 : 0.62;
    const tone = dry * (0.82 + grain * 0.36);
    colors[i * 3] = lin(0.54 * tone);
    colors[i * 3 + 1] = lin(0.41 * tone);
    colors[i * 3 + 2] = lin(0.27 * tone);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * One grass tuft built from real blades (v0.7.3), replacing the
 * crossed alpha cards. The cards were the odd ones out after
 * the rest of the vegetation was rebuilt as geometry: squashed
 * to lawn height, a card's width stayed full-size while its
 * height collapsed, so from overhead every tuft flattened into
 * bright crossed strokes — a field of starfish on flat paint,
 * worst in the southeast short grass.
 *
 * Now a lawn tuft is ~30 individual tapered blades rooting
 * across an irregular patch, nearly upright with uneven lean
 * and height (mown, but not stamped), and a weed tuft is ~18
 * broader leaves rooting in one crown, rising then arcing out
 * and drooping like the rice and bamboo leaves elsewhere.
 * Vertex colours run dark at the root to a muted tip; instance
 * colours only nudge hue and brightness. Geometry is modelled
 * at true size (lawn 0.16m tall, weed 0.58m) so instance
 * scaling stays near 1 and blades never flatten sideways.
 * One triangle per lawn blade and four per weed leaf keep the
 * whole spread near the old card triangle count, in the same
 * two instanced draw calls.
 */
/**
 * Blade ribbons carry straight-up normals so a tuft lights
 * like the ground it grows from, whichever way each blade
 * faces. Three's double-sided lighting flips the normal on
 * back faces, which turned half the blades' normals to point
 * at the ground: no sun, no sky light, and the dark root
 * colour crushed to black for the lower half of every tuft
 * seen from the wrong side (v0.7.4 player report). Keep the
 * authored normal on both faces instead.
 */
function keepBladeNormalsUp(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <normal_fragment_begin>",
    [
      "float faceDirection = 1.0;",
      "vec3 normal = normalize( vNormal );",
      "vec3 nonPerturbedNormal = normal;",
    ].join("\n"),
  );
}

function grassTuftGeometry(kind: "lawn" | "weed"): THREE.BufferGeometry {
  const rand = seededRandom(kind === "lawn" ? 0x1a44 : 0x9eed);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Roots stay a step darker than the tips for depth, but
  // clearly green: the old near-black roots read as burnt
  // stumps in first person even where the light reached them.
  const root = new THREE.Color(kind === "lawn" ? "#406631" : "#456b33");
  const mid = new THREE.Color(kind === "lawn" ? "#57803c" : "#5f8740");
  const tip = new THREE.Color(kind === "lawn" ? "#7ba352" : "#86ad58");
  const c = new THREE.Color();

  /** One blade: a tapered ribbon along a quadratic arc from
   *  (bx,bz) leaning toward (lx,lz), peaking at `height` and
   *  drooping `drop` at the tip. `segs` 1 = straight triangle. */
  const blade = (
    bx: number, bz: number, lx: number, lz: number,
    height: number, drop: number, width: number, segs: number,
    shade: number,
  ) => {
    // Ribbon width runs across the lean direction, with a
    // random twist so blades catch light at varied angles.
    const leanLen = Math.hypot(lx, lz) || 1;
    const twist = (rand() - 0.5) * 1.6;
    const px = (-lz / leanLen) * Math.cos(twist);
    const pz = (lx / leanLen) * Math.cos(twist);
    const base = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const bend = t * t;
      const x = bx + lx * bend;
      const z = bz + lz * bend;
      const y = height * t - drop * bend;
      const half = (width / 2) * Math.pow(1 - t, 0.55) * (t === 1 ? 0.06 : 1);
      positions.push(x - px * half, y, z - pz * half);
      positions.push(x + px * half, y, z + pz * half);
      // Upward normals: even ground-like lighting, no black blades.
      normals.push(0, 1, 0, 0, 1, 0);
      c.copy(root).lerp(t < 0.55 ? mid : tip, t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45);
      const v = shade * (0.92 + rand() * 0.16);
      colors.push(c.r * v, c.g * v, c.b * v, c.r * v, c.g * v, c.b * v);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };

  if (kind === "lawn") {
    // Blades root across the whole patch (not one crown), lean
    // a few cm in unrelated directions, and vary in height so
    // no tuft outline survives from overhead. A few taller
    // blades and dry ones break the mown uniformity.
    for (let i = 0; i < 30; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand());
      const bx = Math.cos(a) * r * 0.23;
      const bz = Math.sin(a) * r * 0.18;
      const leanA = rand() * Math.PI * 2;
      const lean = 0.015 + rand() * 0.055;
      const tall = rand() < 0.12;
      blade(
        bx, bz,
        Math.cos(leanA) * lean, Math.sin(leanA) * lean,
        tall ? 0.17 + rand() * 0.05 : 0.1 + rand() * 0.06,
        rand() * 0.012,
        0.02 + rand() * 0.012,
        1,
        rand() < 0.1 ? 1.25 : 1,
      );
    }
  } else {
    // Crown clump: broad leaves arc out and droop, a quarter
    // stay near upright in the middle. No seed stems — a bare
    // stalk with a tip reads as a spear stuck in the field.
    for (let i = 0; i < 15; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 0.055;
      const upright = rand() < 0.25;
      const lean = upright ? 0.03 + rand() * 0.07 : 0.13 + rand() * 0.21;
      const height = upright ? 0.46 + rand() * 0.14 : 0.36 + rand() * 0.2;
      blade(
        Math.cos(a) * r, Math.sin(a) * r,
        Math.cos(a) * lean, Math.sin(a) * lean,
        height,
        upright ? rand() * 0.03 : 0.08 + rand() * 0.16,
        0.048 + rand() * 0.022,
        2,
        1,
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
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
    /** Leaf-cluster, trimmed-hedge, broadleaf, kudzu-leaf,
     *  crop-leaf, bamboo-leaf and rice-leaf materials, in that
     *  order (game.ts tints them by index). */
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
    // The same canvas as bump: the flow streaks become low
    // relief, so sun and moon rake glints across the current
    // instead of the surface reading as a flat blue board. The
    // game tints `color` with the sky, which keeps dusk and
    // night water honest.
    bumpMap: waterTex,
    bumpScale: 0.28,
    color: "#b9d4de",
    roughness: 0.17,
    metalness: 0.04,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.38;
  group.add(water);

  // Shallow ribbons along the west, south and east banks
  // (v0.7.1): one merged strip per side, hugging the bank skirt
  // from wet sand inside the ground edge out over the water,
  // where the painted gradient fades into the river. The whole
  // profile meanders a few decimetres along the shore, so the
  // waterline wanders instead of tracing the ground rect, and
  // the foam band in the texture breaks along it. Purely
  // visual: the wading areas and colliders are untouched.
  {
    // Offsets outward from the ground edge. Heights are taken
    // from shoreSlopeY so the ribbon lies on the sloping bank
    // instead of bridging it as a flat sheet whose straight
    // inner edge and long triangles showed as a board end.
    const profile: readonly number[] = [
      -2.35, -1.95, -1.55, -1.15, -0.8, -0.45, -0.15, 0.15, 0.5,
      0.9, 1.5, 2.3, 3.2,
    ];
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const rand = seededRandom(20261228);
    const addShore = (
      edge: number, outward: number, along0: number, along1: number,
      horizontal: boolean, phase: number,
    ) => {
      const steps = Math.max(8, Math.round((along1 - along0) / 0.4));
      const base = positions.length / 3;
      for (let i = 0; i <= steps; i++) {
        const along = along0 + (i / steps) * (along1 - along0);
        const wobble = shoreMeander(along, phase);
        // Where the mountain slope meets the river the bank is
        // high. Lifting the whole profile with the slope dragged
        // the foam line up the hillside as a white squiggle, so
        // as the bank rises the profile instead slides outward
        // and settles to a narrow wet band at the waterline,
        // where the widened skirt meets the river.
        const lift = horizontal
          ? 0
          : terrainHeight(edge, along);
        const steepT = Math.min(1, Math.max(0, (lift - 0.35) / 1.6));
        const steep = steepT * steepT * (3 - 2 * steepT);
        // Smooth shade drift, not per-segment random: random
        // vertex shades faceted the ribbon into pointed brown
        // triangles where it lies over the sand.
        const shade =
          0.97 +
          Math.sin(along * 0.83 + phase) * 0.025 +
          Math.sin(along * 2.9 + phase * 2) * 0.012;
        profile.forEach((off, j) => {
          const t = j / (profile.length - 1);
          const steepOff = 1.0 + (off + 2.35) * 0.62;
          const steepY = -0.376 * (t * t * (3 - 2 * t));
          const offNow = off + (steepOff - off) * steep;
          // Inland rows take the same meander falloff as the
          // ground mesh vertices, so the ribbon lies on the
          // displaced sand instead of crossing it — crossing
          // showed as pointed brown patches where the ribbon
          // dived under the ground chord.
          const meanderFactor =
            off < 0
              ? (() => {
                  const ft = Math.min(1, Math.max(0, 1 + off / 3.1));
                  return ft * ft * (3 - 2 * ft);
                })()
              : Math.max(0.45, 1 - off * 0.17);
          const coord =
            edge +
            outward *
              (offNow + wobble * meanderFactor * (1 - steep * 0.6));
          // On the flat bank the ribbon follows the ground's own
          // slope down to the water, a centimetre proud of it,
          // then settles onto the water surface.
          const flatY =
            off < 0
              ? shoreSlopeY(-off, along, phase) + 0.015
              : shoreSlopeY(0, along, phase) +
                (-0.376 - shoreSlopeY(0, along, phase)) *
                  Math.min(1, off / 0.9);
          const yy =
            (flatY + lift * Math.pow(1 - t, 1.6)) * (1 - steep) +
            steepY * steep +
            // The wet-sand rows ride the bank lip's undulation;
            // the water rows stay level.
            shoreBump(along, phase) * Math.pow(1 - t, 2) * (1 - steep);
          if (horizontal) positions.push(along, yy, coord);
          else positions.push(coord, yy, along);
          uvs.push(t, along / 3.2);
          colors.push(shade, shade, shade);
        });
      }
      const cols = profile.length;
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < cols - 1; j++) {
          const a = base + i * cols + j;
          indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
      }
    };
    addShore(GROUND.x0, -1, GROUND.z0 + 0.2, GROUND.z1, false, SHORE_PHASE.west);
    addShore(GROUND.z1, 1, GROUND.x0, GROUND.x1, true, SHORE_PHASE.south);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const shallows = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        map: shallowTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        roughness: 0.28,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        side: THREE.DoubleSide,
      }),
    );
    shallows.renderOrder = 2;
    group.add(shallows);
  }

  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTexture(),
    roughness: 1,
    vertexColors: true,
  });
  const groundW = GROUND.x1 - GROUND.x0;
  const groundH = GROUND.z1 - GROUND.z0;
  const groundCx = (GROUND.x0 + GROUND.x1) / 2;
  const groundCz = (GROUND.z0 + GROUND.z1) / 2;
  // The painted ground is a displaced plane: flat over the fields,
  // climbing the mountain slope to the north (terrainHeight). Plane
  // local (x, y) maps to world (cx + x, cz - y) once rotated flat,
  // and the local z becomes the height.
  const groundGeo = new THREE.PlaneGeometry(groundW, groundH, 150, 160);
  {
    const pos = groundGeo.getAttribute("position") as THREE.BufferAttribute;
    const fall = (d: number) => {
      const t = Math.min(1, Math.max(0, 1 - d / 3.1));
      return t * t * (3 - 2 * t);
    };
    const groundColors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const wx = groundCx + pos.getX(i);
      const wz = groundCz - pos.getY(i);
      // The mesh edge itself follows the shore meander (v0.7.5),
      // easing back to the rect a few metres inland — still
      // outside the playable bank, so nothing that walks, sits
      // or is caught moves; only the painted bank (whose UVs
      // ride the vertices) and the waterline wander.
      let dx = 0;
      let dz = 0;
      let bump = 0;
      const dWest = wx - GROUND.x0;
      const dSouth = GROUND.z1 - wz;
      if (dWest < 3.1) {
        dx -= shoreMeander(wz, SHORE_PHASE.west) * fall(dWest);
        bump += shoreBump(wz, SHORE_PHASE.west) * fall(dWest * 2.2);
      }
      if (dSouth < 3.1) {
        dz += shoreMeander(wx, SHORE_PHASE.south) * fall(dSouth);
        bump += shoreBump(wx, SHORE_PHASE.south) * fall(dSouth * 2.2);
      }
      const h = terrainHeight(wx, wz);
      // Lip undulation and the shore slope only on the flat
      // banks; up the mountain slope the terrain already has
      // relief and the skirt carries the bank face.
      const flatFade = Math.min(1, Math.max(0, 1 - h / 1.2));
      bump *= flatFade;
      // Cross-section: ease down to the water over the last
      // 2.3m (shoreSlopeY), taking the deepest of the three
      // shores at the corners. The vertex colour darkens and
      // greys toward the waterline with along-shore variation,
      // so the wet band is a gradient in the mesh itself, not
      // a painted stripe ending in a black rim.
      let slopeY = 0;
      let wet = 0;
      let toneVar = 1;
      const shores: readonly (readonly [number, number, number])[] = [
        [dWest, wz, SHORE_PHASE.west],
        [dSouth, wx, SHORE_PHASE.south],
      ];
      for (const [d, along, phase] of shores) {
        if (d >= 5) continue;
        slopeY = Math.min(slopeY, shoreSlopeY(d, along, phase));
        const w = Math.min(1, Math.max(0, 1 - d / 2.3));
        if (w > wet) {
          wet = w;
          toneVar =
            0.985 +
            Math.sin(along * 1.37 + phase * 2.1) * 0.012 +
            Math.sin(along * 3.9 + phase) * 0.006;
        }
      }
      const wetSmooth = wet * wet * (3 - 2 * wet) * flatFade;
      const shade = (1 - wetSmooth * 0.1) * (wet > 0 ? toneVar : 1);
      groundColors[i * 3] = shade;
      groundColors[i * 3 + 1] = shade * (1 - wetSmooth * 0.02);
      groundColors[i * 3 + 2] = shade * (1 - wetSmooth * 0.1);
      pos.setX(i, wx + dx - groundCx);
      pos.setY(i, groundCz - (wz + dz));
      pos.setZ(i, h + bump + slopeY * flatFade);
    }
    groundGeo.setAttribute("color", new THREE.BufferAttribute(groundColors, 3));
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
    const mtnW = 124;
    const mtnH = 15;
    const mtnCx = 13;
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
      let wz = mtnCz - pos.getY(i);
      // The plane's south edge west/east of the ground would cut
      // a straight line across the river valley; pull those edge
      // vertices north by a hashed amount so the valley side
      // meets the water irregularly.
      const beyond = Math.max(GROUND.x0 - wx, 0);
      if (beyond > 0 && wz > GROUND.z0 - 0.01) {
        const jag = Math.abs(Math.sin(wx * 7.13) * 43758.5453) % 1;
        wz -= Math.min(1, beyond / 3) * (0.6 + jag * 3.2);
        pos.setY(i, mtnCz - wz);
      }
      const h = mountainHeight(wx, wz);
      pos.setZ(i, h);
      // Mottled by a hash of the vertex, lighter toward the ridge.
      const hash = Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1;
      c.copy(cDark).lerp(cMid, hash);
      c.lerp(cHigh, Math.min(1, Math.max(0, (h - 6) / 5)) * 0.7);
      // Valley-side foot where the slope meets the river: wet
      // bank earth instead of forest green right to the water.
      if (h < 1.1) {
        c.lerp(new THREE.Color("#6d6248"), Math.min(1, (1.1 - h) / 1.1) * 0.75);
      }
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
  // Vertex colours run from dry sandy grass at the lip down to
  // dark wet earth at the waterline, mottled along the shore,
  // so the skirt reads as a bank face rather than a flat board.
  const skirtMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const skirtTop = new THREE.Color("#8a7c56");
  const skirtMid = new THREE.Color("#6d6248");
  const skirtWet = new THREE.Color("#5b5844");
  // Where the skirt climbs the mountain slope its lip is forest
  // floor, not sand: the upper rows green over with height.
  const skirtForest = new THREE.Color("#55603c");
  const skirtEarth = new THREE.Color("#5d5a40");
  // Five rows down the bank face (v0.7.5): sandy grass at the
  // lip, dry sand, earth, damp earth, dark wet earth below the
  // waterline. The lip follows the shared shore meander and its
  // height undulation exactly, so skirt, ground edge, painted
  // bank and shallow ribbon all wander as one shoreline; the
  // lower rows keep part of the meander and add their own
  // wander, the face bulges unevenly, and its width and tone
  // drift along the shore — no ruled slope, no flat board.
  const skirtRowDrop = [0, 0.22, 0.48, 0.76, 1] as const;
  const skirtRowOff = [0, 0.3, 0.58, 0.84, 1.06] as const;
  const addShoreSkirt = (
    edge: number, outward: number, along0: number, along1: number,
    horizontal: boolean, phase: number, seed: number,
  ) => {
    const steps = Math.max(16, Math.round((along1 - along0) / 0.45));
    const cols = skirtRowDrop.length;
    const verts: number[] = [];
    const colsArr: number[] = [];
    const idx: number[] = [];
    const rand = seededRandom(seed);
    const c = new THREE.Color();
    const lipTone = new THREE.Color("#97865e");
    const dampTone = new THREE.Color("#6a6450");
    for (let i = 0; i <= steps; i++) {
      const along = along0 + (i / steps) * (along1 - along0);
      const baseY = horizontal ? 0 : terrainHeight(edge, along);
      const flatFade = Math.min(1, Math.max(0, 1 - baseY / 1.2));
      // The lip sits a centimetre under the ground edge, which
      // now slopes down to near the waterline on the flat
      // banks, so no dark rim or step shows at the join.
      const lipY =
        baseY +
        (shoreSlopeY(0, along, phase) + shoreBump(along, phase)) * flatFade -
        0.01;
      // Where the ground climbs the mountain the skirt widens
      // with the height, so the slope side falls to the river
      // as a bank face instead of a near-vertical wall; the
      // width also breathes along the flat shore.
      const bottomOff =
        (1.35 + Math.min(Math.max(baseY, 0), 4.5) * 0.32) *
        (1 +
          Math.sin(along * 0.43 + phase) * 0.16 +
          Math.sin(along * 1.47 + phase * 2) * 0.07);
      const high = Math.min(1, Math.max(0, baseY / 3));
      const meander = shoreMeander(along, phase);
      const tones = [
        lipTone.clone().lerp(skirtForest, high),
        skirtTop.clone().lerp(skirtForest, high * 0.75),
        skirtMid.clone().lerp(skirtEarth, high * 0.6),
        dampTone.clone().lerp(skirtEarth, high * 0.35),
        skirtWet.clone(),
      ];
      for (let j = 0; j < cols; j++) {
        const t = skirtRowDrop[j]!;
        // The upper rows tuck a little inland under the
        // sloping ground edge: where the meander curves, the
        // ground mesh's straight chords would otherwise let
        // skirt triangles poke through the sand as pointed
        // brown patches.
        const off =
          meander * (1 - t * 0.5) -
          (1 - t) * 0.22 +
          bottomOff * skirtRowOff[j]! +
          (j === 0
            ? 0
            : Math.sin(along * 1.83 + phase * 1.3 + j * 1.9) * 0.09 * t);
        const y =
          lipY +
          (-0.6 - lipY) * t +
          (j === 0 || j === cols - 1
            ? 0
            : Math.sin(along * 2.7 + phase + j * 2.1) * 0.025);
        const coord = edge + outward * off;
        if (horizontal) verts.push(along, y, coord);
        else verts.push(coord, y, along);
        let shade =
          0.94 +
          Math.sin(along * 2.35 + phase + j * 1.63) * 0.07 +
          rand() * 0.04;
        // Occasional darker damp patches on the lower face.
        if (j >= 2 && Math.sin(along * 0.71 + phase * 3 + j) > 0.72) {
          shade *= 0.88;
        }
        c.copy(tones[j]!).multiplyScalar(shade);
        colsArr.push(c.r, c.g, c.b);
      }
      if (i < steps) {
        const a = i * cols;
        for (let j = 0; j < cols - 1; j++) {
          idx.push(
            a + j, a + cols + j, a + j + 1,
            a + j + 1, a + cols + j, a + cols + j + 1,
          );
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colsArr, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const skirt = new THREE.Mesh(geo, skirtMat);
    skirt.receiveShadow = true;
    group.add(skirt);
  };
  addShoreSkirt(GROUND.x0, -1, GROUND.z0, GROUND.z1, false, SHORE_PHASE.west, 20261229);
  addShoreSkirt(GROUND.z1, 1, GROUND.x0, GROUND.x1, true, SHORE_PHASE.south, 20261231);

  // Distant hills ring so the horizon never shows a void
  const hillMat = new THREE.MeshStandardMaterial({ color: "#46603a", roughness: 1, flatShading: true });
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + 0.2;
    const dist = 66 + (i % 3) * 10;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(22 + (i % 4) * 5, 13 + (i % 3) * 5, 7), hillMat);
    hill.position.set(13 + Math.cos(angle) * dist, -0.4, Math.sin(angle) * dist);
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
    clusterColor.setHSL(hue, 0.48, 0.13 + lightBoost + Math.random() * 0.025);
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
        0.46 + Math.random() * 0.1,
        0.145 + lightBoost + topness * 0.07 + Math.random() * 0.03,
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
  for (let x = -23; x <= 47; x += 3.4) {
    const tx = x + (Math.random() - 0.5) * 0.9;
    const tz = -25.6 - Math.random() * 1.6;
    if (!clearOfPaths(tx, tz, 1.05) || inCropField(tx, tz, 1.05)) continue; // paths climb through
    addTree(tx, tz, 1.2 + Math.random() * 0.5);
  }
  for (const [rowZ, step] of [[-29.3, 3.8], [-32.4, 4.2]] as const) {
    for (let x = -22; x <= 47; x += step) {
      const tx = x + (Math.random() - 0.5) * 1.1;
      const tz = rowZ + (Math.random() - 0.5) * 1.4;
      if (!clearOfPaths(tx, tz, 1.05) || inCropField(tx, tz, 1.05)) continue; // paths climb through
      addTree(tx, tz, 1.25 + Math.random() * 0.5);
    }
  }
  for (const spot of TREE_SPOTS) {
    addTree(spot.x, spot.z, spot.scale, true, true, terrainHeight(spot.x, spot.z));
  }
  addTree(-5.5, -18.5, 0.9);
  addTree(6.5, -17, 0.95);
  // East forest (v0.8.3): walkable trees inside the northeast
  // block and the southeast patch, spaced so neighbouring
  // trunks always leave a gap the player can walk (trunk
  // colliders only, like the north forest). The dense closing
  // row on the east slope is batched with the far-shore trees
  // (three draw calls) but still gets trunk colliders, so the
  // edge stops the player with trees, not an invisible line.
  {
    const placed: { x: number; z: number }[] = TREE_SPOTS.map((t) => ({
      x: t.x, z: t.z,
    }));
    const plantEast = (
      count: number,
      x0: number, x1: number, z0: number, z1: number,
    ) => {
      let done = 0;
      for (let attempt = 0; attempt < count * 80 && done < count; attempt++) {
        const tx = x0 + Math.random() * (x1 - x0);
        const tz = z0 + Math.random() * (z1 - z0);
        if (!clearOfPaths(tx, tz, 1.05)) continue;
        if (inBushThicket(tx, tz, 0.8) || inBambooGrove(tx, tz, 0.5)) continue;
        if (placed.some((q) => Math.hypot(q.x - tx, q.z - tz) < 2.9)) continue;
        placed.push({ x: tx, z: tz });
        addTree(tx, tz, 1.05 + Math.random() * 0.45);
        done++;
      }
    };
    plantEast(11, 37.5, 47.2, -24.5, -7.5); // northeast block
    plantEast(6, 41.5, 47.2, 10.5, 18.8); // southeast patch
    for (let z = -21; z <= 19.5; z += 2.7) {
      const tx = 47.55 + (Math.random() - 0.5) * 0.7;
      const tz = z + (Math.random() - 0.5) * 1.1;
      const scale = 1.25 + Math.random() * 0.45;
      addTree(tx, tz, scale, false, false, terrainHeight(tx, tz) - 0.05);
      colliders.push({ x: tx, z: tz, r: 0.3 * scale });
    }
  }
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
    const backdropCount = 216;
    const trunkGeo = new THREE.CylinderGeometry(0.185, 0.29, 3.0, 7);
    trunkGeo.translate(0, 1.5, 0);
    const backdropTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, backdropCount);
    const backdropClusters: LeafCluster[] = [];
    const backdropBranches: BranchSeg[] = [];
    const d = new THREE.Object3D();
    for (let i = 0; i < backdropCount; i++) {
      const treeLine = i < 40;
      const x = treeLine
        ? -23 + (i / 39) * 72 + (Math.random() - 0.5) * 1.2
        : -43 + Math.random() * 112;
      const z = treeLine
        ? // Just past the walkable bound (PLAY.z0), so the trunks
          // themselves are the wall the player stops at, not an
          // invisible line well in front of them.
          -34.05 - Math.random() * 0.55
        : GROUND.z0 - 0.8 - Math.random() * 13.5;
      const baseY =
        (treeLine ? terrainHeight(x, z) : mountainHeight(x, z)) - 0.15;
      // Backdrop trees whose ground has tapered into the river
      // valley would stand on the water; shrink them away.
      const scale = treeLine
        ? 1.5 + Math.random() * 0.45
        : baseY < 0.55
          ? 0.001
          : 1.3 + Math.random() * 0.9;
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
  }
  // East tree line (v0.8.0): dense backdrop trees just past the
  // playable edge, standing on the terrain (slope to the north),
  // so the east closes with forest instead of a river.
  for (let z = -33; z <= 33; z += 3.4) {
    const tx = 50.5 + Math.random() * 3.5;
    const tz = z + (Math.random() - 0.5) * 1.8;
    addTree(tx, tz, 1.3 + Math.random() * 0.6, false, false, terrainHeight(tx, tz) - 0.12);
    if (z % 6.8 < 3.4) {
      const bx = 54.5 + Math.random() * 4;
      addTree(bx, tz + 1.7, 1.4 + Math.random() * 0.7, false, false, terrainHeight(bx, tz) - 0.12);
    }
  }
  for (let x = -30; x <= 58; x += 4.4) {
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
  // Far bank ground under those trees (v0.7.1): not flat green
  // strips any more, but one merged shore profile per side —
  // wet sand at a meandering waterline, a pale shingle band,
  // then grass rising gently under the far trees, vertex-
  // coloured and mottled along its length. The tree bases
  // (-0.12) sit just under the grass rows, so trunks meet the
  // ground instead of floating over a board.
  {
    const profile: readonly (readonly [number, number, string])[] = [
      // [offset landward from the waterline, y, colour]
      [-1.2, -0.44, "#6e6a54"],
      [-0.2, -0.34, "#9a8e6e"],
      [0.7, -0.18, "#b0a07c"],
      [1.8, -0.05, "#7d8a58"],
      [3.6, 0.1, "#5d7a42"],
      [7.5, 0.3, "#4f6c3a"],
      [16, 0.55, "#466236"],
    ];
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const rand = seededRandom(20261232);
    const c = new THREE.Color();
    const addFarBank = (
      edge: number, landward: number, along0: number, along1: number,
      horizontal: boolean, phase: number,
    ) => {
      const steps = Math.max(8, Math.round((along1 - along0) / 1.6));
      const base = positions.length / 3;
      for (let i = 0; i <= steps; i++) {
        const along = along0 + (i / steps) * (along1 - along0);
        const wobble = shoreMeander(along, phase) * 1.15;
        const shade = 0.9 + rand() * 0.18;
        // West/east strips sink under the water toward their
        // north end, so the river widens into the mountain
        // valley instead of the flat far bank ending in a
        // straight edge across the channel at the NW/NE corner.
        const sinkT = horizontal
          ? 0
          : Math.min(1, Math.max(0, (-21 - along) / 7));
        const sink = sinkT * sinkT * (3 - 2 * sinkT);
        profile.forEach(([off, y, tone], j) => {
          const fade = Math.max(0, 1 - j / 3);
          const coord = edge + landward * (off + wobble * fade);
          const yy =
            y +
            Math.sin(along * 0.23 + phase + j) * 0.07 * (j / profile.length) +
            Math.sin(along * 1.13 + phase * 2 + j * 1.7) * 0.03 * (j / profile.length)
            - sink * (y + 0.55);
          if (horizontal) positions.push(along, yy, coord);
          else positions.push(coord, yy, along);
          c.set(tone).multiplyScalar(
            shade *
              (0.94 + rand() * 0.08 + Math.sin(along * 0.9 + phase + j * 1.4) * 0.05),
          );
          colors.push(c.r, c.g, c.b);
        });
      }
      const cols = profile.length;
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < cols - 1; j++) {
          const a = base + i * cols + j;
          indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
      }
    };
    addFarBank(-30, -1, -40, 48, false, 1.3);
    addFarBank(42, 1, -48, 76, true, 2.6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const farBanks = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        side: THREE.DoubleSide,
      }),
    );
    farBanks.receiveShadow = true;
    group.add(farBanks);
  }

  // East backdrop ground (v0.8.0): land continuing past the east
  // tree line, following the terrain up the slope, so no water
  // shows beyond the playable edge — the east is forest and
  // fields continuing, not a river.
  {
    const geo = new THREE.PlaneGeometry(46, 96, 24, 48);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const cA = new THREE.Color("#52703c");
    const cB = new THREE.Color("#425e32");
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const wx = 72 + pos.getX(i);
      const wz = -4 - pos.getY(i);
      pos.setZ(i, terrainHeight(wx, wz) - 0.09);
      const hash = Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1;
      c.copy(cA).lerp(cB, hash);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const eastLand = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }),
    );
    eastLand.rotation.x = -Math.PI / 2;
    eastLand.position.set(72, 0, -4);
    eastLand.receiveShadow = true;
    group.add(eastLand);
  }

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
    roughness: 1,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  grassMat.onBeforeCompile = (shader) => {
    keepBladeNormalsUp(shader);
    shader.uniforms.uGrassTime = grassTime;
    shader.vertexShader = `uniform float uGrassTime;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        float grassBend = pow(clamp(position.y / 0.5, 0.0, 1.0), 2.0);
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
  grassMat.customProgramCacheKey = () => "grass-wind-up-normals";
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
    // directly, reckoned from each kind's modelled size
    // (lawn patch 0.46m across / 0.16m tall, weed clump
    // 0.72m across / 0.58m tall).
    const rand = seededRandom(20261218);
    const range = (r: readonly [number, number]) => r[0] + rand() * (r[1] - r[0]);
    const placed: Record<"lawn" | "weed", number> = { lawn: 0, weed: 0 };
    for (const zone of GRASS_ZONES) {
      const mesh = grassMeshes[zone.kind];
      const nominalWidth = zone.kind === "lawn" ? 0.46 : 0.72;
      const nominalHeight = zone.kind === "lawn" ? 0.16 : 0.58;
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
        // Gentle tints multiply the blade vertex colours: hue
        // drifts per tuft, brightness stays near 1 so the
        // root-to-tip gradient is not darkened twice.
        color.setHSL(
          range(zone.hue),
          range(zone.saturation) * 0.4,
          0.75 + range(zone.lightness) * 0.28,
        );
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

  // Susuki in the west field: a thin stalk topped by a soft
  // feathery plume (v0.7.3). The old plume was a solid cone,
  // which read as a spear stuck in the grassland; a real
  // susuki head is dozens of fine branchlets fanning from the
  // stalk top and drooping under their own weight, wider than
  // it is solid, with no hard silhouette. They grow up out of
  // the grass as autumn comes on (setSusukiGrowth) instead of
  // fading in — a half-transparent plume with no stalk reads
  // as ghost grass floating over the field.
  const plumeGeo = (() => {
    const rand = seededRandom(0x5051);
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const baseCol = new THREE.Color("#a98f5f");
    const tipCol = new THREE.Color("#d9c294");
    const c = new THREE.Color();
    // Branchlets root along the top 35cm of stalk, lower ones
    // reaching widest and drooping most, upper ones shorter and
    // more upright, so the head is a soft fan, not a cone.
    for (let i = 0; i < 42; i++) {
      const t0 = Math.pow(rand(), 1.3); // 0 low .. 1 high on the head
      const y0 = 0.62 + t0 * 0.34;
      // Branchlets fan mostly one way and droop, like a real
      // head bowing over — radiating evenly read as a sparkler
      // from overhead.
      const a = (rand() - 0.5) * 2.3;
      const reach = (0.22 - t0 * 0.12) * (0.7 + rand() * 0.6);
      const rise = 0.16 - t0 * 0.05 + rand() * 0.06;
      const droop = 0.1 + rand() * 0.14;
      const width = 0.022 + rand() * 0.012;
      const px = -Math.sin(a);
      const pz = Math.cos(a);
      const base = positions.length / 3;
      const segs = 3;
      for (let j = 0; j <= segs; j++) {
        const t = j / segs;
        const x = Math.cos(a) * reach * t * t;
        const z = Math.sin(a) * reach * t * t;
        const y = y0 + rise * t - droop * t * t;
        const half = (width / 2) * Math.sin(Math.PI * (0.15 + 0.85 * t)) * (1 - t * 0.55);
        positions.push(x - px * half, y, z - pz * half);
        positions.push(x + px * half, y, z + pz * half);
        normals.push(0, 1, 0, 0, 1, 0);
        c.copy(baseCol).lerp(tipCol, t);
        const v = 0.9 + rand() * 0.18;
        colors.push(c.r * v, c.g * v, c.b * v, c.r * v, c.g * v, c.b * v);
      }
      for (let j = 0; j < segs; j++) {
        const a2 = base + j * 2;
        indices.push(a2, a2 + 1, a2 + 2, a2 + 1, a2 + 3, a2 + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
  })();
  const plumeMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  // Same up-normalled ribbons as the grass blades.
  plumeMat.onBeforeCompile = (shader) => keepBladeNormalsUp(shader);
  plumeMat.customProgramCacheKey = () => "susuki-plume-up-normals";
  const stalkGeo = new THREE.CylinderGeometry(0.007, 0.015, 0.8, 5);
  stalkGeo.translate(0, 0.4, 0);
  const stalkMat = new THREE.MeshStandardMaterial({
    color: "#8a8548",
    roughness: 1,
    flatShading: true,
  });
  // 220 in the west field / east meadow, plus 40 tangled
  // through the 藪 (v0.8.4), where their plumes are the
  // autumn face of its tall-grass half.
  const susukiCount = 260;
  const susukiPlumes = new THREE.InstancedMesh(plumeGeo, plumeMat, susukiCount);
  const susukiStalks = new THREE.InstancedMesh(stalkGeo, stalkMat, susukiCount);
  const susukiBases: { x: number; z: number; rx: number; ry: number; rz: number; s: number }[] =
    [];
  for (let i = 0; i < susukiCount; i++) {
    // West field, plus the east meadow (v0.8.0), plus the 藪
    // itself (v0.8.4: the last 40 root inside the blob, clear
    // of its pond). Resample until clear of every path — the
    // old westward nudge could drop an east plant straight
    // back onto the east path (v0.8.1).
    const inBush = i >= 220;
    let sx = 0;
    let sz = 0;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (inBush) {
        sx = BUSH_AREA.cx + (Math.random() * 2 - 1) * BUSH_AREA.rx;
        sz = BUSH_AREA.cz + (Math.random() * 2 - 1) * BUSH_AREA.rz;
      } else {
        sx = i < 150 ? -20.5 + Math.random() * 15 : 24.5 + Math.random() * 8.5;
        sz = -12 + Math.random() * 32;
      }
      if (
        clearOfPaths(sx, sz, 0.45) &&
        !inCropField(sx, sz, 0.45) &&
        !inPaddy(sx, sz, 0.5) &&
        distToPaddyChannel(sx, sz) > 1.0 &&
        (inBush
          ? inBushThicket(sx, sz, -0.2) && !inPond(sx, sz, 0.35)
          : !inBushThicket(sx, sz, 0.4))
      ) break;
    }
    susukiBases.push({
      x: sx,
      z: sz,
      rx: (Math.random() - 0.5) * 0.3,
      ry: Math.random() * Math.PI,
      rz: (Math.random() - 0.5) * 0.3,
      // In the 藪 they stand a little shorter, in scale with
      // its 1-1.5m tangle rather than over it.
      s: inBush ? 0.75 + Math.random() * 0.4 : 0.8 + Math.random() * 0.7,
    });
  }
  // Their instance matrices are rewritten as they grow, so the
  // spatial chunking at the end of buildWorld must leave them
  // whole (they are small: 160 stalks and plumes in one field).
  susukiStalks.userData.keepWhole = true;
  susukiPlumes.userData.keepWhole = true;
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
    // not full-width fans squashed into the grass.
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

  // Bamboo grove, east of the 藪 on the south side of the east
  // forest (v0.8.3; sasakiri country, moved from the southwest
  // river bend). The colony outline is BAMBOO_AREA's wobbled
  // blob, and culms stand on the east slope's terrain.
  // Culms grow in loose clumps the way a real grove spreads from
  // rhizomes — a few tight groups with gaps between, not a uniform
  // scatter — and no two are alike: young culms are thin, pale and
  // short with few branches, old ones thick, deep green and tall,
  // each leaning its own way. Node rings space out as they climb.
  // Branches come off the upper nodes in twos, arc out and droop,
  // and carry sprays of long narrow leaves (the same leaf build
  // as the broadleaf plants, stretched thin) instead of the old
  // icosahedron blobs that read as skewered dumplings. The low
  // sasa tufts are likewise built only from thin stems and
  // drooping leaf sprays — no round leaf-cluster core — while
  // the ササキリ perch surfaces recorded below are exactly as
  // before, as are the colliders. Fallen leaves litter the
  // grove floor. Everything is instanced: culms, rings,
  // branches (sasa stems included), leaves and litter are one
  // draw call each.
  const bambooLeafGeo = (() => {
    // One bamboo leaf: origin at the petiole, extending +Z with
    // length 1, narrow and pointed, arching then drooping hard.
    const lenSegs = 6;
    const widSegs = 2;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= lenSegs; i++) {
      const t = i / lenSegs;
      const halfW = 0.085 * Math.pow(Math.sin(Math.PI * (0.06 + 0.94 * t)), 0.8);
      const arch = 0.1 * Math.sin(t * Math.PI * 0.7) - 0.36 * t * t;
      for (let j = 0; j <= widSegs; j++) {
        const u = (j / widSegs) * 2 - 1;
        positions.push(u * halfW, arch - 0.05 * Math.abs(u), t);
        const vein = Math.max(0, 1 - Math.abs(u) / 0.3);
        colors.push(0.78 + 0.22 * vein, 0.86 + 0.14 * vein, 0.72 + 0.16 * vein);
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
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  })();
  const bambooLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  interface BambooLeaf {
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    len: number;
    color: THREE.Color;
  }
  const bambooLeafList: BambooLeaf[] = [];
  const bambooBranches: BranchSeg[] = [];
  const pushBambooLeaf = (
    px: number, py: number, pz: number,
    azimuth: number, pitch: number, len: number, lightness: number,
  ) => {
    clusterColor.setHSL(
      0.272 + Math.random() * 0.035,
      0.36 + Math.random() * 0.14,
      lightness + Math.random() * 0.045,
    );
    bambooLeafList.push({
      x: px, y: py, z: pz,
      yaw: Math.PI / 2 - azimuth + (Math.random() - 0.5) * 0.8,
      pitch: pitch + (Math.random() - 0.5) * 0.4,
      roll: (Math.random() - 0.5) * 0.9,
      len,
      color: clusterColor.clone(),
    });
  };
  // A spray of leaves fanning from one point, drooping outward.
  const bambooSpray = (
    px: number, py: number, pz: number,
    azimuth: number, count: number, len: number, lightness: number,
  ) => {
    for (let i = 0; i < count; i++) {
      pushBambooLeaf(
        px + (Math.random() - 0.5) * 0.1,
        py + (Math.random() - 0.5) * 0.08,
        pz + (Math.random() - 0.5) * 0.1,
        azimuth + (Math.random() - 0.5) * 1.5,
        0.3 + Math.random() * 0.65,
        len * (0.75 + Math.random() * 0.55),
        lightness,
      );
    }
  };
  // 34 culms (v0.8.4, down from 58): with the blob stretched
  // south the density falls from 0.77 to about 0.35 culms/m2,
  // and the placement below also keeps culms at least ~1.15m
  // apart, so the grove reads as spaced bamboo you can see
  // into, not a solid wall. Heights are unchanged.
  const bambooCount = 34;
  const culmGeo = new THREE.CylinderGeometry(0.062, 0.085, 1, 7);
  culmGeo.translate(0, 0.5, 0);
  const culms = new THREE.InstancedMesh(
    culmGeo,
    new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.75, flatShading: true }),
    bambooCount,
  );
  culms.castShadow = true;
  culms.receiveShadow = true;
  const nodeGeo = new THREE.TorusGeometry(1, 0.17, 5, 10);
  nodeGeo.rotateX(Math.PI / 2);
  const nodes = new THREE.InstancedMesh(
    nodeGeo,
    new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, flatShading: true }),
    bambooCount * 16,
  );
  let nodeIdx = 0;
  const upVec = new THREE.Vector3(0, 1, 0);
  const culmDir = new THREE.Vector3();
  // Rhizome clump centres inside the grove's blob outline.
  // Fewer, looser clumps than v0.8.3's twelve (v0.8.4): the
  // thinning should show between clumps as well as in them.
  const clumps: { x: number; z: number }[] = [];
  for (let i = 0; i < 9; i++) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const cx = BAMBOO_AREA.cx + (Math.random() * 2 - 1) * BAMBOO_AREA.rx;
      const cz = BAMBOO_AREA.cz + (Math.random() * 2 - 1) * BAMBOO_AREA.rz;
      if (blobNormDist(BAMBOO_AREA, cx, cz) < 0.72) {
        clumps.push({ x: cx, z: cz });
        break;
      }
    }
  }
  const culmSpots: { x: number; z: number }[] = [];
  for (let i = 0; i < bambooCount; i++) {
    let x = BAMBOO_AREA.cx;
    let z = BAMBOO_AREA.cz;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (Math.random() < 0.78 && clumps.length > 0) {
        const c = clumps[Math.floor(Math.random() * clumps.length)] as { x: number; z: number };
        const spread = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.05;
        x = c.x + spread();
        z = c.z + spread() * 1.45;
      } else {
        x = BAMBOO_AREA.cx + (Math.random() * 2 - 1) * BAMBOO_AREA.rx;
        z = BAMBOO_AREA.cz + (Math.random() * 2 - 1) * BAMBOO_AREA.rz;
      }
      // Inside the blob, clear of every path (the grove's
      // southward reach must not root a culm on one), and at
      // least ~1.15m from the culms already placed — the
      // spacing the thinning is for (v0.8.4). The sasa tuft at
      // each culm's foot follows it, perch surface included.
      if (
        blobNormDist(BAMBOO_AREA, x, z) < 0.97 &&
        clearOfPaths(x, z, 0.3) &&
        culmSpots.every((q) => Math.hypot(q.x - x, q.z - z) >= 1.15)
      ) break;
    }
    culmSpots.push({ x, z });
    const baseY = terrainHeight(x, z);
    // Age drives thickness, height, colour and branchiness.
    const age = Math.random();
    const dead = Math.random() < 0.035;
    const radiusScale = 0.75 + age * 1.05;
    // Real bamboo towers: mature culms run 8-11m, level with
    // or above the surrounding tree canopy (the first cut's
    // 2.7-5.6m read as sasa scrub, not a grove). Young culms
    // stay shorter and thinner at the colony's edge of ages.
    const h = dead ? 4.5 + Math.random() * 1.5 : 4.2 + age * 5.2 + Math.random() * 1.2;
    const leanDir = Math.random() * Math.PI * 2;
    const lean = dead ? 0.08 + Math.random() * 0.06 : Math.pow(Math.random(), 1.6) * 0.07;
    const leanX = Math.cos(leanDir) * lean;
    const leanZ = Math.sin(leanDir) * lean;
    const pointAt = (y: number) =>
      new THREE.Vector3(x + leanX * y, baseY + y, z + leanZ * y);
    culmDir.set(leanX, 1, leanZ).normalize();
    dummy.position.set(x, baseY - 0.04, z);
    dummy.quaternion.setFromUnitVectors(upVec, culmDir);
    dummy.scale.set(radiusScale, h, radiusScale);
    dummy.updateMatrix();
    culms.setMatrixAt(i, dummy.matrix);
    if (dead) {
      clusterColor.setHSL(0.11, 0.3, 0.42 + Math.random() * 0.06);
    } else {
      clusterColor.setHSL(
        0.285 - age * 0.02 + (Math.random() - 0.5) * 0.015,
        0.34 + age * 0.12,
        0.36 - age * 0.1 + Math.random() * 0.03,
      );
    }
    culms.setColorAt(i, clusterColor);
    // Node rings: internodes lengthen as they climb, ring size
    // follows the culm's taper and thickness.
    for (
      let y = 0.45 + Math.random() * 0.35;
      y < h - 0.12 && nodeIdx < bambooCount * 16;
      y += 0.5 + (y / h) * 0.55 + Math.random() * 0.18
    ) {
      const r = (0.085 + (0.062 - 0.085) * (y / h)) * radiusScale;
      dummy.position.copy(pointAt(y));
      dummy.quaternion.setFromUnitVectors(upVec, culmDir);
      dummy.scale.set(r * 1.03, r * (0.5 + Math.random() * 0.25), r * 1.03);
      dummy.updateMatrix();
      nodes.setMatrixAt(nodeIdx, dummy.matrix);
      if (dead) clusterColor.setHSL(0.11, 0.26, 0.48);
      else clusterColor.setHSL(0.24, 0.3, 0.48 + Math.random() * 0.08);
      nodes.setColorAt(nodeIdx, clusterColor);
      nodeIdx++;
    }
    dummy.quaternion.identity();
    if (!dead) {
      // Branches off the upper nodes, usually in pairs (one long,
      // one short, as bamboo does), arcing out then drooping
      // under their leaf sprays.
      const branchCount = Math.round(6 + age * 6 + Math.random() * 2);
      let theta = Math.random() * Math.PI * 2;
      for (let j = 0; j < branchCount; j++) {
        theta += 1.9 + Math.random() * 1.6;
        const y0 = h * (0.48 + 0.48 * ((j + Math.random() * 0.85) / branchCount));
        const pair = Math.random() < 0.65 ? 2 : 1;
        for (let p = 0; p < pair; p++) {
          const th = theta + p * (0.5 + Math.random() * 0.7);
          const phi = 0.35 + Math.random() * 0.45;
          const len = (0.9 + Math.random() * 0.8) * (0.75 + age * 0.55) * (p === 0 ? 1 : 0.62);
          const base = pointAt(y0);
          const joint = new THREE.Vector3(
            base.x + Math.cos(th) * Math.cos(phi) * len * 0.55,
            baseY + y0 + Math.sin(phi) * len * 0.55,
            base.z + Math.sin(th) * Math.cos(phi) * len * 0.55,
          );
          const phi2 = phi - 0.55 - Math.random() * 0.3;
          const tip = new THREE.Vector3(
            joint.x + Math.cos(th) * Math.cos(phi2) * len * 0.45,
            joint.y + Math.sin(phi2) * len * 0.45,
            joint.z + Math.sin(th) * Math.cos(phi2) * len * 0.45,
          );
          const br = 0.016 * radiusScale * (p === 0 ? 1 : 0.75);
          bambooBranches.push({ from: base, to: joint, radius: br });
          bambooBranches.push({ from: joint, to: tip, radius: br * 0.7 });
          const lightness = 0.17 + (y0 / h) * 0.07;
          bambooSpray(joint.x, joint.y, joint.z, th, 4, 0.58, lightness);
          bambooSpray(tip.x, tip.y, tip.z, th, 6, 0.68, lightness + 0.015);
        }
      }
      // Crown spray swallowing the culm tip, leaning with it.
      const top = pointAt(h - 0.08);
      bambooSpray(top.x, top.y, top.z, leanDir, 8, 0.72, 0.24);
      bambooSpray(top.x, top.y - 0.3, top.z, leanDir + 2.2, 5, 0.62, 0.21);
    }
    // Low sasa tuft at singing height; ササキリ sits on these, so
    // the tuft is recorded as a perch surface, unchanged. The
    // tuft itself is a small colony of thin stems rising from
    // the ground and leaning outward, each carrying drooping
    // sprays of the same narrow leaves as the culms above —
    // deliberately no solid core, so it reads as sasa foliage
    // rather than a round green ball.
    const lowX = x + (Math.random() - 0.5) * 0.5;
    const lowY = baseY + 0.78 + Math.random() * 0.3;
    const lowZ = z + (Math.random() - 0.5) * 0.5;
    const sasaStems = 7 + Math.floor(Math.random() * 3);
    for (let sIdx = 0; sIdx < sasaStems; sIdx++) {
      // Stems spread over the same footprint the old cluster
      // occupied, taller near the middle, shorter at the edge.
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random());
      const baseX = lowX + Math.cos(ang) * dist * 0.34;
      const baseZ = lowZ + Math.sin(ang) * dist * 0.24;
      const topY = lowY + 0.16 - dist * 0.22 + (Math.random() - 0.5) * 0.14;
      const leanOut = 0.1 + dist * 0.22 + Math.random() * 0.08;
      const midX = baseX + Math.cos(ang) * leanOut * 0.4;
      const midZ = baseZ + Math.sin(ang) * leanOut * 0.4;
      const tipX = baseX + Math.cos(ang) * leanOut;
      const tipZ = baseZ + Math.sin(ang) * leanOut;
      const stemBase = new THREE.Vector3(
        baseX, terrainHeight(baseX, baseZ) - 0.02, baseZ,
      );
      const stemMid = new THREE.Vector3(midX, topY * 0.55, midZ);
      const stemTip = new THREE.Vector3(tipX, topY, tipZ);
      bambooBranches.push({ from: stemBase, to: stemMid, radius: 0.011 });
      bambooBranches.push({ from: stemMid, to: stemTip, radius: 0.008 });
      // Leaf sprays along the upper stem and at the tip, fanning
      // outward and drooping; inner stems spray in every
      // direction so the crown has no bare side.
      const sprayDir = dist < 0.35 ? Math.random() * Math.PI * 2 : ang;
      bambooSpray(midX, topY * 0.72, midZ, sprayDir, 3, 0.4, 0.18);
      bambooSpray(tipX, topY, tipZ, sprayDir, 5, 0.46, 0.2);
    }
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
  for (const mesh of [culms, nodes]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }
  group.add(buildBranchMesh(
    bambooBranches,
    new THREE.MeshStandardMaterial({ color: "#4c7a3c", roughness: 1, flatShading: true }),
  ));
  {
    const leaves = new THREE.InstancedMesh(
      bambooLeafGeo,
      bambooLeafMat,
      bambooLeafList.length,
    );
    const d = new THREE.Object3D();
    d.rotation.order = "YXZ";
    bambooLeafList.forEach((leaf, i) => {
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
  // Fallen bamboo leaves on the grove floor: pale, curled litter
  // thickest under the clumps, over the painted leaf-litter
  // ground. Flat enough to walk over without reading as an
  // obstacle.
  {
    // Fewer fallen leaves than v0.8.3's 720 (v0.8.4): spread
    // over the larger, thinned grove, the litter thins with it.
    const litterCount = 600;
    const litter = new THREE.InstancedMesh(bambooLeafGeo, bambooLeafMat, litterCount);
    const d = new THREE.Object3D();
    d.rotation.order = "YXZ";
    for (let i = 0; i < litterCount; i++) {
      let lx = BAMBOO_AREA.cx;
      let lz = BAMBOO_AREA.cz;
      for (let attempt = 0; attempt < 30; attempt++) {
        if (Math.random() < 0.7 && clumps.length > 0) {
          const c = clumps[Math.floor(Math.random() * clumps.length)] as { x: number; z: number };
          lx = c.x + (Math.random() + Math.random() - 1) * 1.7;
          lz = c.z + (Math.random() + Math.random() - 1) * 2.1;
        } else {
          lx = BAMBOO_AREA.cx + (Math.random() * 2 - 1) * BAMBOO_AREA.rx;
          lz = BAMBOO_AREA.cz + (Math.random() * 2 - 1) * BAMBOO_AREA.rz;
        }
        if (blobNormDist(BAMBOO_AREA, lx, lz) < 1.02) break;
      }
      d.position.set(
        lx,
        terrainHeight(lx, lz) + 0.015 + Math.random() * 0.02,
        lz,
      );
      d.rotation.set(
        (Math.random() - 0.5) * 0.35,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.5,
      );
      const len = 0.24 + Math.random() * 0.22;
      d.scale.set(len, len * 0.3, len);
      d.updateMatrix();
      litter.setMatrixAt(i, d.matrix);
      if (Math.random() < 0.55) {
        clusterColor.setHSL(0.13 + Math.random() * 0.03, 0.32, 0.25 + Math.random() * 0.08);
      } else {
        clusterColor.setHSL(0.24 + Math.random() * 0.04, 0.28, 0.19 + Math.random() * 0.06);
      }
      litter.setColorAt(i, clusterColor);
    }
    litter.instanceMatrix.needsUpdate = true;
    if (litter.instanceColor) litter.instanceColor.needsUpdate = true;
    litter.receiveShadow = true;
    group.add(litter);
  }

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
  // Random bushes resample until their canopy clears every
  // path (v0.8.1): the v0.8.0 east / forest paths crossed
  // several scatter rects whose bushes had no path check, so
  // a bush could root in the middle of the path.
  const scatterBush = (
    x0: number, x1: number, z0: number, z1: number,
    kind: PerchKind = "thicket", record = true,
    reject?: (x: number, z: number) => boolean,
  ) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const bx = x0 + Math.random() * (x1 - x0);
      const bz = z0 + Math.random() * (z1 - z0);
      const scale = 0.9 + Math.random() * 0.6;
      if (!clearOfPaths(bx, bz, 1.15 * scale)) continue;
      if (inCropField(bx, bz, 1.15 * scale)) continue; // not in the crop rows
      if (reject && reject(bx, bz)) continue;
      addBush(bx, bz, scale, kind, record);
      return;
    }
  };
  for (let i = 0; i < 14; i++) scatterBush(-20, -11, -24, -15);
  for (let i = 0; i < 11; i++) scatterBush(15, 23, -24, -15);
  addBush(-5, 23.5, 1.1);
  addBush(5.5, -17.3, 1.0); // north of the forest path (was on its edge)
  // East expansion (v0.8.0): thicket across the east forest edge,
  // a loose diagonal thicket line along the west field's east
  // side, and scattered meadow bushes — all clear of the east
  // path, the crop field, and (v0.8.3) the 藪 / bamboo grove /
  // pond, whose interiors have their own vegetation and no
  // bush colliders to wedge the player.
  const clearOfEastZones = (x: number, z: number) =>
    inBushThicket(x, z, 0.7) || inBambooGrove(x, z, 0.5) || inPond(x, z, 0.9);
  for (let i = 0; i < 13; i++) scatterBush(26, 46, -24, -15);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    scatterBush(
      24.3 + t * 3.2, 25.3 + t * 3.2,
      -12.4 + t * 22, -11.6 + t * 22,
    );
  }
  for (let i = 0; i < 14; i++) {
    scatterBush(24.5, 47, -12, 24, "thicket", true, clearOfEastZones);
  }
  // Undergrowth inside the walkable east forest (v0.8.3), not
  // recorded as perch surfaces, like the mountain forest's.
  for (let i = 0; i < 16; i++) {
    scatterBush(36.5, 47.4, -24.5, 19, "thicket", false, (x, z) =>
      !inEastForest(x, z) || clearOfEastZones(x, z),
    );
  }
  // Undergrowth in the walkable mountain forest. Not recorded as
  // perch surfaces: the thicket singers keep to their established
  // patches below, so the deep forest stays quieter than the edge.
  for (let i = 0; i < 27; i++) {
    scatterBush(-21, 47, -32.8, -26.2, "thicket", false);
  }
  // Garden bushes along the fence: カネタタキ's colony and the
  // leaf perchers' garden half sit on these.
  addBush(13.5, 15, 1.0, "garden");
  addBush(16.2, 15.1, 0.95, "garden");
  addBush(18.8, 15, 1.0, "garden");
  addBush(21.5, 15.2, 1.05, "garden");

  // Paddy fields along the southwest river (v0.8.3): a
  // two-by-two terrace of shallow water and rice divided by levees
  // （コバネイナゴ country), extended north over the ground the
  // bamboo grove vacated. The player can wade in with boots;
  // the levees are low ridges.
  // The plots step down from the northeast (top, fed by the
  // irrigation channel from the west river) to the southwest
  // (bottom, draining back to the river): water, rice and
  // levee crests all sit at each plot's own level, the levees
  // between plots are the banks of the steps, and small
  // sluice flows drop from each plot to the next lower one.
  // Rice grows in planted rows of hills, each hill a fan of
  // arching blades (one instanced tuft geometry) standing out of
  // the water with a dark mud collar at its base, dense and
  // green enough that in summer the water barely shows between
  // the hills. The levees are narrow, low, muted-olive ridges,
  // not bright bands. Perch surfaces are recorded every few
  // hills in every plot, at that plot's height.
  const riceTuftGeo = (() => {
    // One rice hill: a dozen blades rooting in one crown, rising
    // then arching outward, tips drooping. Vertex colours run
    // dark at the base to bright at the tip.
    const rand = seededRandom(20261224);
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const blades = 15;
    const segs = 4;
    for (let b = 0; b < blades; b++) {
      const azimuth = (b / blades) * Math.PI * 2 + rand() * 0.7;
      const inner = b < 5;
      const len = inner ? 0.62 + rand() * 0.14 : 0.5 + rand() * 0.18;
      const reach = inner ? 0.1 + rand() * 0.08 : 0.2 + rand() * 0.14;
      const width = 0.04 + rand() * 0.016;
      const cosA = Math.cos(azimuth);
      const sinA = Math.sin(azimuth);
      const base = positions.length / 3;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const r = reach * t * t;
        const y = len * (t - 0.32 * t * t * (reach / 0.3));
        const w = width * (1 - t * 0.85);
        // Tangential width direction.
        const tx = -sinA;
        const tz = cosA;
        positions.push(
          cosA * r - tx * w, y, sinA * r - tz * w,
          cosA * r + tx * w, y, sinA * r + tz * w,
        );
        // Real greens in the vertex colours (dark base to a
        // fresh green tip — the old pale yellow-green tip
        // washed the whole plot out against the water);
        // instance colours stay pale, so the autumn material
        // tint multiplies through to gold instead of being
        // cancelled by a saturated green instance colour
        // (v0.7.3: rice never ripened).
        const cr = 0.12 + t * 0.22;
        const cg = 0.3 + t * 0.27;
        const cb = 0.08 + t * 0.1;
        colors.push(cr, cg, cb, cr, cg, cb);
      }
      for (let s = 0; s < segs; s++) {
        const a = base + s * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  })();
  const riceLeafMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  // Standing water: a pale sheet that catches the sky, with soft
  // streaks painted in so it never reads as flat plastic. It sits
  // just over the painted mud, slightly transparent.
  const paddyWaterTex = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const g = canvas.getContext("2d") as CanvasRenderingContext2D;
    const rand = seededRandom(20261225);
    // Muted grey-green, not teal and not pale: saturated
    // blue-green read as a dark blue sheet around the rice,
    // and the pale version showed as a bright grey-blue
    // expanse between sparse hills. Deeper and greener now,
    // so what little water shows through dense summer rice
    // stays in the plot's own value range.
    g.fillStyle = "#5d7a68";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const y = rand() * 256;
      const len = 30 + rand() * 120;
      const x = rand() * 256;
      g.strokeStyle = `rgba(226,240,232,${0.03 + rand() * 0.08})`;
      g.lineWidth = 1 + rand() * 2.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + len, y + (rand() - 0.5) * 6);
      g.stroke();
    }
    for (let i = 0; i < 60; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 12 + rand() * 42;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(90,112,100,${0.05 + rand() * 0.1})`);
      grad.addColorStop(1, "rgba(90,112,100,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  })();
  const paddyWaterMat = new THREE.MeshStandardMaterial({
    map: paddyWaterTex,
    color: "#aebfae",
    // Rough enough that the sun never blows the sheet out to
    // a white glare patch from the overhead camera.
    roughness: 0.34,
    metalness: 0,
    transparent: true,
    opacity: 0.96,
  });
  // Plot outlines (v0.8.3): each plot's edge wanders instead
  // of running ruler-straight. One wavy perimeter per plot drives its water sheet,
  // its levee ridge and the grass on the crest, so all three
  // wander together.
  const plotPerimeter = (
    plot: (typeof PADDY_PLOTS)[number],
    inset: number,
    seed: number,
  ): { x: number; z: number }[] => {
    const pts: { x: number; z: number }[] = [];
    const corners: readonly (readonly [number, number])[] = [
      [plot.x0 + inset, plot.z0 + inset],
      [plot.x1 - inset, plot.z0 + inset],
      [plot.x1 - inset, plot.z1 - inset],
      [plot.x0 + inset, plot.z1 - inset],
    ];
    for (let e = 0; e < 4; e++) {
      const [ax, az] = corners[e]!;
      const [bx, bz] = corners[(e + 1) % 4]!;
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(4, Math.round(len / 0.55));
      // Outward normal of this edge (perimeter runs clockwise
      // seen from above with z south, so outward is left of travel
      // in xz when y is up... verified by the sign checks below).
      const nx = (bz - az) / len;
      const nz = -(bx - ax) / len;
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const wob =
          (Math.sin(t * 9.1 + seed + e * 2.7) * 0.07 +
            Math.sin(t * 21.3 + seed * 1.7 + e) * 0.03) *
          Math.sin(Math.PI * t);
        pts.push({
          x: ax + (bx - ax) * t + nx * wob,
          z: az + (bz - az) * t + nz * wob,
        });
      }
    }
    return pts;
  };
  PADDY_PLOTS.forEach((plot, plotIdx) => {
    const rim = plotPerimeter(plot, 0.02, plotIdx * 3.1 + 1);
    const cx = (plot.x0 + plot.x1) / 2;
    const cz = (plot.z0 + plot.z1) / 2;
    const waterY = plot.level + 0.032;
    const positions: number[] = [cx, waterY, cz];
    const uvs: number[] = [cx * 0.16, cz * 0.16];
    const indices: number[] = [];
    rim.forEach((pt, i) => {
      positions.push(pt.x, waterY, pt.z);
      uvs.push(pt.x * 0.16, pt.z * 0.16);
      const next = (i + 1) % rim.length;
      // Fan winding facing up (+Y).
      indices.push(0, next + 1, i + 1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const water = new THREE.Mesh(geo, paddyWaterMat);
    water.receiveShadow = true;
    group.add(water);
  });
  // Levees: narrow, low ridges with a muted grassy crest and
  // muddy flanks, one profile swept along each plot's wavy
  // perimeter (v0.8.3), merged into one mesh. The sweep takes
  // its height from terrainHeight — the same stepped field
  // the player walks — so between two plots the ridge is the
  // bank of the step: crest by the upper plot's water, face
  // falling to the lower plot. The old 0.9m-wide, 22cm-high,
  // bright yellow-green ridges read as paths from above.
  {
    const profile: readonly (readonly [number, number])[] = [
      // [across -0.3..0.3 m, colour mix mud->grass]
      [-0.3, 0],
      [-0.22, 0.2],
      [-0.13, 0.55],
      [-0.05, 0.9],
      [0.03, 1],
      [0.11, 0.9],
      [0.2, 0.55],
      [0.3, 0.15],
    ];
    const rand = seededRandom(20261226);
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const mud = new THREE.Color("#605a3e");
    const grass = new THREE.Color("#71804a");
    const worn = new THREE.Color("#82855a");
    const c = new THREE.Color();
    PADDY_PLOTS.forEach((plot, plotIdx) => {
      const rim = plotPerimeter(plot, -0.08, plotIdx * 3.1 + 1);
      const base = positions.length / 3;
      rim.forEach((pt, i) => {
        const prev = rim[(i + rim.length - 1) % rim.length]!;
        const next = rim[(i + 1) % rim.length]!;
        let tx = next.x - prev.x;
        let tz = next.z - prev.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        // Across direction, perpendicular to travel.
        const ax = tz;
        const az = -tx;
        for (const [across, mix] of profile) {
          const px = pt.x + ax * across;
          const pz = pt.z + az * across;
          // A centimetre proud of the terrain field so the
          // coarser ground mesh never pokes through, tucking
          // under at both edges (water side and meadow side).
          const tuck = Math.pow(Math.abs(across) / 0.3, 2) * 0.03;
          positions.push(px, terrainHeight(px, pz) + 0.015 - tuck, pz);
          c.copy(mud).lerp(grass, mix);
          if (Math.abs(across) < 0.09) c.lerp(worn, 0.35);
          const shade = 0.92 + rand() * 0.14;
          colors.push(c.r * shade, c.g * shade, c.b * shade);
        }
      });
      const cols = profile.length;
      for (let i = 0; i < rim.length; i++) {
        const next = (i + 1) % rim.length;
        for (let j = 0; j < cols - 1; j++) {
          const a = base + i * cols + j;
          const b = base + next * cols + j;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const levees = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 1,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
    );
    levees.castShadow = true;
    levees.receiveShadow = true;
    group.add(levees);
  }
  // Irrigation channel banks, the water running in it, the
  // sluice flows dropping from plot to plot, and the drain
  // back to the river. The bank mesh sweeps the same
  // cross-section terrainHeight carries, so the embankment
  // the eye sees is the ground the player walks. All the
  // moving water is one merged ribbon mesh; wooden sluice
  // boards mark each 水口 where water crosses a levee.
  // Visual only; levees and banks stay walkable, no colliders.
  {
    // Sample a polyline every ~step metres with its 0..1
    // fraction along the whole line.
    const sampleLine = (
      pts: readonly (readonly [number, number])[],
      step: number,
    ): { x: number; z: number; t: number; dx: number; dz: number }[] => {
      const out: { x: number; z: number; t: number; dx: number; dz: number }[] = [];
      let total = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        total += Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
      }
      let walked = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i]!;
        const [bx, bz] = pts[i + 1]!;
        const len = Math.hypot(bx - ax, bz - az);
        const steps = Math.max(1, Math.round(len / step));
        for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
          const u = s / steps;
          out.push({
            x: ax + (bx - ax) * u,
            z: az + (bz - az) * u,
            t: (walked + len * u) / total,
            dx: (bx - ax) / len,
            dz: (bz - az) / len,
          });
        }
        walked += len;
      }
      return out;
    };

    // Channel banks: earthy inner faces, grassy crest,
    // apron fading to meadow green.
    {
      const offsets = [
        -1.05, -0.8, -0.55, -0.38, -0.26, -0.18,
        0.18, 0.26, 0.38, 0.55, 0.8, 1.05,
      ] as const;
      const bed = new THREE.Color("#4f4c36");
      const earth = new THREE.Color("#665f42");
      const crest = new THREE.Color("#71804a");
      const apron = new THREE.Color("#71804a");
      const c = new THREE.Color();
      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const samples = sampleLine(PADDY_CHANNEL, 0.6);
      samples.forEach((s, i) => {
        // Across direction, perpendicular to travel.
        const ax = s.dz;
        const az = -s.dx;
        const wob = 1 + Math.sin(i * 1.7) * 0.06;
        for (const off of offsets) {
          const px = s.x + ax * off * wob;
          const pz = s.z + az * off * wob;
          const tuck = Math.pow(Math.abs(off) / 1.05, 2) * 0.025;
          positions.push(
            px,
            channelHeight(Math.abs(off), s.t) + 0.015 - tuck,
            pz,
          );
          const a = Math.abs(off);
          if (a < 0.26) c.copy(bed).lerp(earth, a / 0.26);
          else if (a < 0.45) c.copy(earth).lerp(crest, (a - 0.26) / 0.19);
          else c.copy(crest).lerp(apron, Math.min(1, (a - 0.45) / 0.6));
          const shade = 0.94 + Math.sin(i * 2.3 + off * 4) * 0.05;
          colors.push(c.r * shade, c.g * shade, c.b * shade);
        }
        if (i > 0) {
          const cols = offsets.length;
          const base = (i - 1) * cols;
          for (let j = 0; j < cols - 1; j++) {
            const a = base + j;
            const b = base + cols + j;
            indices.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const banks = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 1,
          flatShading: true,
          side: THREE.DoubleSide,
        }),
      );
      banks.castShadow = true;
      banks.receiveShadow = true;
      group.add(banks);
    }

    // Moving water: channel surface, sluice flows between
    // plots, inlet and drain — one ribbon mesh, paler and
    // glossier than the standing plot water.
    const flowPositions: number[] = [];
    const flowUvs: number[] = [];
    const flowIndices: number[] = [];
    const addRibbon = (
      pts: readonly { x: number; y: number; z: number }[],
      width: number,
    ) => {
      const base = flowPositions.length / 3;
      let along = 0;
      pts.forEach((pt, i) => {
        const prev = pts[Math.max(0, i - 1)]!;
        const next = pts[Math.min(pts.length - 1, i + 1)]!;
        let tx = next.x - prev.x;
        let tz = next.z - prev.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        if (i > 0) {
          along += Math.hypot(pt.x - prev.x, pt.z - prev.z);
        }
        const ax = tz;
        const az = -tx;
        flowPositions.push(
          pt.x - (ax * width) / 2, pt.y, pt.z - (az * width) / 2,
          pt.x + (ax * width) / 2, pt.y, pt.z + (az * width) / 2,
        );
        flowUvs.push(0, along * 1.6, 1, along * 1.6);
        if (i > 0) {
          const a = base + (i - 1) * 2;
          flowIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      });
    };
    // Channel water, from the weir head pond (+0.60) falling
    // gently to the top plot's north levee (+0.50): every
    // point lower than the last, no uphill reach anywhere.
    addRibbon(
      [
        { x: -24.4, y: WEIR.pondY - 0.002, z: 3.85 },
        { x: -23.75, y: WEIR.pondY - 0.001, z: 4.08 },
        ...sampleLine(PADDY_CHANNEL, 0.6).map((s) => ({
          x: s.x,
          y: channelWaterY(s.t) + 0.004,
          z: s.z,
        })),
      ],
      0.44,
    );
    // Sluice flows: [points from upper water to lower water].
    // Each arcs over the upper plot's crest, then falls down
    // the bank; boards (below) mask where it crosses the
    // lower plot's crest.
    const flows: readonly (readonly { x: number; y: number; z: number }[])[] = [
      // Inlet: channel into the northeast (top) plot.
      [
        { x: -11.7, y: 0.5, z: 15.0 },
        { x: -11.7, y: 0.578, z: 15.38 },
        { x: -11.7, y: 0.505, z: 15.78 },
        { x: -11.7, y: 0.476, z: 16.2 },
      ],
      // Northeast -> northwest.
      [
        { x: -13.9, y: 0.476, z: 18.6 },
        { x: -14.1, y: 0.578, z: 18.6 },
        { x: -14.36, y: 0.42, z: 18.6 },
        { x: -14.62, y: 0.32, z: 18.6 },
        { x: -14.92, y: 0.258, z: 18.6 },
      ],
      // Northeast -> southeast.
      [
        { x: -11.3, y: 0.476, z: 22.0 },
        { x: -11.3, y: 0.578, z: 22.18 },
        { x: -11.3, y: 0.41, z: 22.52 },
        { x: -11.3, y: 0.32, z: 22.86 },
        { x: -11.3, y: 0.258, z: 23.2 },
      ],
      // Northwest -> southwest (the old sluice board's spot).
      [
        { x: -17.4, y: 0.258, z: 21.68 },
        { x: -17.4, y: 0.372, z: 21.88 },
        { x: -17.4, y: 0.17, z: 22.28 },
        { x: -17.4, y: 0.145, z: 22.62 },
        { x: -17.4, y: 0.04, z: 22.98 },
      ],
      // Southeast -> southwest.
      [
        { x: -13.68, y: 0.258, z: 26.2 },
        { x: -13.9, y: 0.372, z: 26.2 },
        { x: -14.2, y: 0.205, z: 26.2 },
        { x: -14.52, y: 0.145, z: 26.2 },
        { x: -14.88, y: 0.04, z: 26.2 },
      ],
      // Drain: southwest plot out to the river.
      [
        { x: -19.88, y: 0.04, z: 27.6 },
        { x: -20.12, y: 0.142, z: 27.68 },
        { x: -20.7, y: 0.02, z: 27.95 },
        { x: -21.5, y: -0.12, z: 28.25 },
        { x: -22.4, y: -0.3, z: 28.7 },
        { x: -23.15, y: -0.372, z: 29.02 },
      ],
    ];
    for (const flow of flows) addRibbon(flow, 0.24);
    {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(flowPositions, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(flowUvs, 2));
      geo.setIndex(flowIndices);
      geo.computeVertexNormals();
      const flowMat = paddyWaterMat.clone();
      flowMat.color.set("#d4e4d2");
      flowMat.opacity = 0.92;
      flowMat.roughness = 0.2;
      flowMat.side = THREE.DoubleSide;
      const flowMesh = new THREE.Mesh(geo, flowMat);
      flowMesh.receiveShadow = true;
      group.add(flowMesh);
    }
    // Foam where each fall lands in the lower plot.
    {
      const foamGeo = new THREE.CircleGeometry(0.17, 12);
      foamGeo.rotateX(-Math.PI / 2);
      const foamMat = new THREE.MeshStandardMaterial({
        color: "#eef4ea",
        roughness: 0.4,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      for (const flow of flows.slice(0, 5)) {
        const end = flow[flow.length - 1]!;
        const foam = new THREE.Mesh(foamGeo, foamMat);
        foam.position.set(end.x, end.y + 0.006, end.z);
        foam.scale.set(1, 1, 0.75);
        foam.renderOrder = 2;
        group.add(foam);
      }
    }
    // Wooden sluice boards at the intake and each 水口: a
    // board across the flow with a post at either end,
    // angled across the direction the water runs.
    {
      const woodMat = new THREE.MeshStandardMaterial({
        color: "#8a6b4a",
        roughness: 1,
        flatShading: true,
      });
      const addSluice = (
        x: number, z: number, dirX: number, dirZ: number, width = 0.52,
      ) => {
        const y = terrainHeight(x, z);
        const angle = Math.atan2(dirX, dirZ);
        const board = new THREE.Mesh(
          new THREE.BoxGeometry(width, 0.26, 0.05),
          woodMat,
        );
        board.position.set(x, y + 0.04, z);
        board.rotation.y = angle;
        board.castShadow = true;
        group.add(board);
        for (const side of [-1, 1] as const) {
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.07, 0.42, 0.07),
            woodMat,
          );
          // Posts stand at the board's ends: across the flow.
          const ax = dirZ;
          const az = -dirX;
          const dl = Math.hypot(ax, az) || 1;
          post.position.set(
            x + (ax / dl) * side * (width / 2 + 0.04),
            y + 0.14,
            z + (az / dl) * side * (width / 2 + 0.04),
          );
          post.castShadow = true;
          group.add(post);
        }
      };
      addSluice(-23.0, 4.55, 1.4, 2.5, 0.72); // weir-pond intake
      addSluice(-11.7, 15.38, 0, 1); // inlet to the top plot
      addSluice(-14.1, 18.6, -1, 0); // northeast -> northwest
      addSluice(-11.3, 22.18, 0, 1); // northeast -> southeast
      addSluice(-17.4, 21.88, 0, 1); // northwest -> southwest
      addSluice(-13.9, 26.2, -1, 0); // southeast -> southwest
      addSluice(-20.12, 27.68, -1, 0.3); // drain outlet
    }

    // The weir （堰） and its head pond (v0.8.4): a low stone
    // weir across the river upstream of the paddy holds the
    // pond at +0.60 — above the top plot — between an east
    // levee (with the intake gap at z≈4.3) and a far-side
    // bank, so the channel's water visibly starts higher
    // than the field it feeds and falls the whole way. The
    // downstream face steps down to the river (-0.38) with
    // foam at its foot; north, the levee crest climbs into
    // the mountain slope and a rock riffle closes the pond
    // where the stream comes in. Backdrop only: all of it
    // sits west of the playable bank, no colliders.
    {
      const stoneMat = new THREE.MeshStandardMaterial({
        color: "#7d7a6e", roughness: 1, flatShading: true,
      });
      const stoneDark = new THREE.MeshStandardMaterial({
        color: "#625f54", roughness: 1, flatShading: true,
      });
      const addBox = (
        w: number, h: number, d: number,
        x: number, y: number, z: number,
        mat: THREE.Material = stoneMat,
      ) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      };
      // Crest beam and stepped downstream face, bank to bank.
      addBox(8.1, 0.5, 0.55, -27.85, WEIR.crestY - 0.25, WEIR.z);
      addBox(8.1, 0.42, 0.6, -27.85, 0.17, WEIR.z + 0.55, stoneDark);
      addBox(8.1, 0.4, 0.65, -27.85, -0.15, WEIR.z + 1.15);
      addBox(8.1, 0.36, 0.7, -27.85, -0.43, WEIR.z + 1.8, stoneDark);
      // Abutments tying the crest into both banks.
      addBox(0.9, 1.15, 1.5, -23.95, 0.12, WEIR.z + 0.3);
      addBox(0.9, 1.15, 1.5, -31.75, 0.12, WEIR.z + 0.3);
      // Foam strip where the fall lands in the river.
      const foam = new THREE.Mesh(
        new THREE.PlaneGeometry(7.9, 1.1),
        new THREE.MeshStandardMaterial({
          color: "#eef4ea", roughness: 0.4, transparent: true,
          opacity: 0.5, depthWrite: false,
        }),
      );
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(-27.85, -0.355, WEIR.z + 2.35);
      foam.renderOrder = 2;
      group.add(foam);
      // Head-pond surface, weir to the upstream riffle.
      const pond = new THREE.Mesh(
        new THREE.PlaneGeometry(7.55, 32.4),
        (() => {
          const m = paddyWaterMat.clone();
          m.color.set("#b9d2c4");
          m.opacity = 0.94;
          return m;
        })(),
      );
      pond.rotation.x = -Math.PI / 2;
      pond.position.set(-27.82, WEIR.pondY - 0.005, WEIR.z - 16.05);
      pond.receiveShadow = true;
      group.add(pond);
      // East levee + far-side bank: swept cross-sections.
      // The east levee crest follows the terrain up the
      // slope to the north so the pond is contained where
      // the meadow gives way to the mountain; the intake
      // gap (z 3.55..5.05) is where the channel draws out.
      const sweepBank = (
        z0: number, z1: number,
        section: (z: number) => readonly (readonly [number, number])[],
        crestTone: string, slopeTone: string,
      ) => {
        const positions: number[] = [];
        const colors: number[] = [];
        const indices: number[] = [];
        const crestC = new THREE.Color(crestTone);
        const slopeC = new THREE.Color(slopeTone);
        const c = new THREE.Color();
        const steps = Math.max(2, Math.round((z1 - z0) / 0.9));
        let cols = 0;
        for (let i = 0; i <= steps; i++) {
          const z = z0 + ((z1 - z0) * i) / steps;
          const pts = section(z);
          cols = pts.length;
          pts.forEach(([x, y], j) => {
            positions.push(x, y, z);
            const crestness = 1 - Math.abs(j - (cols - 1) / 2) / ((cols - 1) / 2);
            c.copy(slopeC).lerp(crestC, Math.max(0, crestness));
            const shade = 0.95 + Math.sin(z * 2.1 + j * 3.7) * 0.05;
            colors.push(c.r * shade, c.g * shade, c.b * shade);
          });
          if (i > 0) {
            const base = (i - 1) * cols;
            for (let j = 0; j < cols - 1; j++) {
              indices.push(base + j, base + j + 1, base + cols + j);
              indices.push(base + j + 1, base + cols + j + 1, base + cols + j);
            }
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 1, flatShading: true,
            side: THREE.DoubleSide,
          }),
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      };
      const eastSection = (z: number) => {
        const crest = Math.max(0.7, terrainHeight(-23.8, z) + 0.04);
        return [
          [-24.6, -0.5],
          [-24.28, crest - 0.16],
          [-23.95, crest],
          [-23.55, crest - 0.03],
          [-23.1, Math.max(0.04, terrainHeight(-23.1, z) - 0.04)],
          [-22.75, terrainHeight(-22.75, z) - 0.06],
        ] as const;
      };
      sweepBank(-19, 3.55, eastSection, "#71804a", "#665f42");
      sweepBank(5.05, WEIR.z + 0.4, eastSection, "#71804a", "#665f42");
      // Far-side bank holding the pond's west edge.
      sweepBank(-19, WEIR.z + 0.4, () => [
        [-30.85, -0.5],
        [-31.25, 0.52],
        [-31.6, 0.68],
        [-32.0, 0.6],
        [-32.7, 0.02],
        [-33.4, -0.14],
      ] as const, "#5d7a42", "#6e6a54");
      // Rock riffle closing the pond's north end.
      for (let i = 0; i < 16; i++) {
        const rx = -31.2 + (i / 15) * 6.9 + Math.sin(i * 7.3) * 0.18;
        const rz = -25.6 + Math.sin(i * 3.1) * 0.45;
        const rs = 0.34 + ((i * 37) % 10) / 10 * 0.3;
        addBox(rs, rs * 0.85, rs, rx, 0.42 + ((i * 53) % 10) / 10 * 0.22, rz,
          i % 2 ? stoneMat : stoneDark);
      }
    }
  }
  // Rice hills in planted rows in all four plots. Row direction
  // alternates by plot, with only a whisper of jitter — planted,
  // not scattered — and the odd hill missing, as real
  // transplanting leaves.
  interface RiceHill {
    x: number; z: number; s: number; sy: number; level: number;
  }
  const riceHills: RiceHill[] = [];
  PADDY_PLOTS.forEach((plot, plotIdx) => {
    const eastWest = plotIdx % 2 === 1;
    const u0 = eastWest ? plot.z0 : plot.x0;
    const u1 = eastWest ? plot.z1 : plot.x1;
    const v0 = eastWest ? plot.x0 : plot.z0;
    const v1 = eastWest ? plot.x1 : plot.z1;
    // ~0.5m spacing (was ~0.62m): at summer height the hills
    // meet and the water barely shows between them.
    for (let u = u0 + 0.42; u < u1 - 0.28; u += 0.5) {
      for (let v = v0 + 0.42; v < v1 - 0.28; v += 0.49) {
        if (Math.random() < 0.025) continue;
        const jx = (Math.random() - 0.5) * 0.08;
        const jz = (Math.random() - 0.5) * 0.08;
        riceHills.push({
          x: (eastWest ? v : u) + jx,
          z: (eastWest ? u : v) + jz,
          s: 1.22 + Math.random() * 0.42,
          sy: 1.05 + Math.random() * 0.4,
          level: plot.level,
        });
      }
    }
  });
  {
    const rice = new THREE.InstancedMesh(riceTuftGeo, riceLeafMat, riceHills.length);
    const mudGeo = new THREE.CircleGeometry(0.095, 9);
    mudGeo.rotateX(-Math.PI / 2);
    const mudCollars = new THREE.InstancedMesh(
      mudGeo,
      new THREE.MeshStandardMaterial({ color: "#4c5a42", roughness: 0.6 }),
      riceHills.length,
    );
    riceHills.forEach((hill, i) => {
      dummy.position.set(hill.x, hill.level + 0.015, hill.z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.09,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.09,
      );
      dummy.scale.set(hill.s, hill.sy, hill.s);
      dummy.updateMatrix();
      rice.setMatrixAt(i, dummy.matrix);
      clusterColor.setHSL(
        0.235 + Math.random() * 0.03,
        0.24 + Math.random() * 0.1,
        0.72 + Math.random() * 0.12,
      );
      rice.setColorAt(i, clusterColor);
      dummy.position.set(hill.x, hill.level + 0.036, hill.z);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(hill.s, 1, hill.s * (0.8 + Math.random() * 0.35));
      dummy.updateMatrix();
      mudCollars.setMatrixAt(i, dummy.matrix);
      // Every few hills is a perch surface: コバネイナゴ sits on
      // the rice by day and rests on it at night. v0.8.4: the
      // surface follows this hill's own height scale — a fixed
      // cy/ry put the anchor over the tips of shorter hills.
      if (i % 6 === 0) {
        perchSurfaces.push({
          kind: "rice",
          cx: hill.x,
          cy: hill.level + 0.4 * hill.sy,
          cz: hill.z,
          rx: 0.17,
          ry: 0.15 * hill.sy,
          rz: 0.17,
        });
      }
    });
    rice.instanceMatrix.needsUpdate = true;
    if (rice.instanceColor) rice.instanceColor.needsUpdate = true;
    rice.castShadow = true;
    rice.receiveShadow = true;
    group.add(rice);
    mudCollars.instanceMatrix.needsUpdate = true;
    mudCollars.receiveShadow = true;
    group.add(mudCollars);
  }
  // Grass tufts along the levee crests and flanks and the
  // channel banks, reusing the rice tuft at half size in a
  // muted olive tone, so the ridges are grassy rather than
  // bare earth — sparse and dark enough not to brighten the
  // levees back into paths.
  {
    const spots: { x: number; y: number; z: number }[] = [];
    PADDY_PLOTS.forEach((plot, plotIdx) => {
      const rim = plotPerimeter(plot, -0.08, plotIdx * 3.1 + 1);
      for (const pt of rim) {
        if (Math.random() < 0.45) continue;
        const x = pt.x + (Math.random() - 0.5) * 0.36;
        const z = pt.z + (Math.random() - 0.5) * 0.36;
        spots.push({ x, y: terrainHeight(x, z) - 0.03, z });
      }
    });
    // Tufts on both channel banks, clear of the water.
    for (let i = 0; i < PADDY_CHANNEL.length - 1; i++) {
      const [ax, az] = PADDY_CHANNEL[i]!;
      const [bx, bz] = PADDY_CHANNEL[i + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.round(len / 0.55);
      for (let s = 0; s <= steps; s++) {
        if (Math.random() < 0.35) continue;
        const u = steps === 0 ? 0 : s / steps;
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.42 + Math.random() * 0.22);
        const x = ax + (bx - ax) * u + ((bz - az) / len) * side;
        const z = az + (bz - az) * u - ((bx - ax) / len) * side;
        spots.push({ x, y: terrainHeight(x, z) - 0.03, z });
      }
    }
    const leveeGrassMat = riceLeafMat.clone();
    const leveeGrass = new THREE.InstancedMesh(riceTuftGeo, leveeGrassMat, spots.length);
    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.3,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.3,
      );
      const s = 0.38 + Math.random() * 0.26;
      dummy.scale.set(s * 1.25, s, s * 1.25);
      dummy.updateMatrix();
      leveeGrass.setMatrixAt(i, dummy.matrix);
      clusterColor.setHSL(
        0.21 + Math.random() * 0.04,
        0.24 + Math.random() * 0.1,
        0.58 + Math.random() * 0.12,
      );
      leveeGrass.setColorAt(i, clusterColor);
    });
    leveeGrass.instanceMatrix.needsUpdate = true;
    if (leveeGrass.instanceColor) leveeGrass.instanceColor.needsUpdate = true;
    leveeGrass.castShadow = true;
    leveeGrass.receiveShadow = true;
    group.add(leveeGrass);
  }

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
  addKudzu(20.5, -17.9, 0.9); // north of the forest path (was on it, v0.8.1)
  addKudzu(29, -18.4, 1.05);
  addKudzu(38.5, -18.8, 1.1);
  addKudzu(45.5, -16.5, 0.95);
  // The 藪 (v0.8.3) on the old east field, rebuilt in v0.8.4
  // as what it is meant to be: kudzu vines and tall grasses
  // tangled 1-1.5m high over the whole blob. The first cut
  // built it from the same leaf-cluster masses as the thicket
  // bushes, so it read as more shrubbery and could not be told
  // from them; those masses and their woody stems are gone.
  // Instead the whole blob is one vine heap in the kudzu
  // mounds' manner, scaled up to a thicket: big kudzu leaves
  // (the shared leaf geometry) layered over uneven domes and
  // draped down their sides, vine stems snaking dome to dome
  // and hanging off the edges, and the tall-grass zone and
  // susuki (above) choking up through it. Leaves and vines
  // join the kudzu lists, instanced once and spatial-chunked
  // with everything else. No colliders inside: with the
  // 藪漕ぎウェア the player pushes through the foliage itself,
  // and without it the game holds them at the blob's edge.
  // Perch surfaces are recorded through the tangle exactly as
  // before (same centres, heights and radii), so the
  // ツユムシ類・カネタタキ・クサヒバリ that sing from inside
  // keep their places; only what the eye sees changed.
  // v0.8.5: 150 -> 180 domes on the grown blob, so the leaf
  // canopy keeps its density (and its opacity from inside)
  // instead of thinning out over the extra ground.
  {
    const centers: {
      x: number; y: number; z: number; r: number; top: number;
    }[] = [];
    for (let attempt = 0; attempt < 3400 && centers.length < 180; attempt++) {
      const x = BUSH_AREA.cx + (Math.random() * 2 - 1) * BUSH_AREA.rx * 1.05;
      const z = BUSH_AREA.cz + (Math.random() * 2 - 1) * BUSH_AREA.rz * 1.05;
      const nd = blobNormDist(BUSH_AREA, x, z);
      if (nd > 0.99) continue;
      if (inPond(x, z, 0.42)) continue;
      if (centers.some((q) => Math.hypot(q.x - x, q.z - z) < 0.52)) continue;
      const r = 0.52 + Math.random() * 0.34;
      const y = 0.52 + Math.random() * 0.42;
      // Dome top 1.05-1.45m, easing down at the blob's fringe
      // so the tangle feathers into the meadow and the bamboo
      // instead of ending in a wall.
      const top =
        (1.05 + Math.random() * 0.4) * (nd > 0.85 ? 0.82 : 1);
      centers.push({ x, y, z, r, top });
    }
    centers.forEach((cen, i) => {
      if (i % 3 === 0) {
        // The recorded surface is the dome's leaf cap (v0.8.4),
        // matching the kudzu leaves built below — not the old
        // shrub ellipsoid, whose sides are now open air.
        perchSurfaces.push({
          kind: "bush",
          cx: cen.x,
          cy: cen.top - 0.16,
          cz: cen.z,
          rx: cen.r * 0.55,
          ry: 0.16,
          rz: cen.r * 0.55,
        });
      }
    });
    // Big kudzu leaves over every dome and down its sides.
    // Centres sit about 0.52m apart and each carries ten
    // leaves 0.32-0.54m long, so the layers overlap into a
    // continuous vine canopy with no see-through gaps, the
    // way the kudzu mounds' small leaves cover theirs.
    const pushBushLeaf = (
      px: number, py: number, pz: number,
      azimuth: number, pitch: number, len: number, lightness: number,
    ) => {
      if (inPond(px, pz, 0.12)) return;
      clusterColor.setHSL(
        0.238 + Math.random() * 0.032,
        0.42 + Math.random() * 0.14,
        lightness,
      );
      kudzuLeaves.push({
        x: px,
        y: py,
        z: pz,
        yaw: Math.PI / 2 - azimuth + (Math.random() - 0.5) * 0.9,
        pitch: pitch + (Math.random() - 0.5) * 0.4,
        roll: (Math.random() - 0.5) * 1.0,
        len,
        color: clusterColor.clone(),
      });
    };
    for (const cen of centers) {
      // Dome leaves: lying over the top, drooping more the
      // further out they sit, lighter where the sun hits.
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2;
        const f = Math.sqrt(Math.random()) * 0.62;
        pushBushLeaf(
          cen.x + Math.cos(a) * f,
          cen.top - Math.pow(f / 0.62, 2) * 0.3 +
            (Math.random() - 0.5) * 0.1,
          cen.z + Math.sin(a) * f,
          a,
          -0.28 + (f / 0.62) * 0.6,
          0.36 + Math.random() * 0.18,
          0.19 + Math.random() * 0.08,
        );
      }
      // Side leaves: draped down the flanks in shade, so the
      // tangle is opaque from eye level and from inside, not
      // just a canopy over hollow ground.
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2;
        const dist = 0.4 + Math.random() * 0.24;
        pushBushLeaf(
          cen.x + Math.cos(a) * dist,
          0.28 + Math.random() * Math.max(0.2, cen.top - 0.5),
          cen.z + Math.sin(a) * dist,
          a,
          0.35 + Math.random() * 0.5,
          0.32 + Math.random() * 0.16,
          0.125 + Math.random() * 0.07,
        );
      }
      // A young shoot standing up off some domes, smaller and
      // lighter, like a kudzu tip still unfurling.
      if (Math.random() < 0.35) {
        const a = Math.random() * Math.PI * 2;
        pushBushLeaf(
          cen.x + Math.cos(a) * 0.2,
          cen.top + 0.04,
          cen.z + Math.sin(a) * 0.2,
          a,
          -0.75 + Math.random() * 0.35,
          0.22 + Math.random() * 0.09,
          0.25 + Math.random() * 0.05,
        );
      }
      // A vine strand draped off the dome's edge, crawling
      // down toward the ground the way kudzu spills.
      if (Math.random() < 0.45) {
        const a = Math.random() * Math.PI * 2;
        const shoulder = new THREE.Vector3(
          cen.x + Math.cos(a) * 0.45,
          cen.top - 0.18,
          cen.z + Math.sin(a) * 0.45,
        );
        const foot = new THREE.Vector3(
          cen.x + Math.cos(a + (Math.random() - 0.5) * 0.7) * 0.78,
          0.16 + Math.random() * 0.2,
          cen.z + Math.sin(a + (Math.random() - 0.5) * 0.7) * 0.78,
        );
        if (!inPond(foot.x, foot.z, 0.1)) {
          kudzuVines.push({
            from: new THREE.Vector3(cen.x, cen.top - 0.06, cen.z),
            to: shoulder,
            radius: 0.017,
          });
          kudzuVines.push({ from: shoulder, to: foot, radius: 0.013 });
        }
      }
    }
    // Vine stems snaking dome to dome over the canopy, half
    // buried in the leaf layer.
    for (let i = 0; i < 190; i++) {
      const a = centers[Math.floor(Math.random() * centers.length)]!;
      const b = centers[Math.floor(Math.random() * centers.length)]!;
      if (Math.hypot(a.x - b.x, a.z - b.z) > 2.0) continue;
      const mid = new THREE.Vector3(
        (a.x + b.x) / 2 + (Math.random() - 0.5) * 0.4,
        Math.max(a.top, b.top) - 0.04 + Math.random() * 0.1,
        (a.z + b.z) / 2 + (Math.random() - 0.5) * 0.4,
      );
      kudzuVines.push({
        from: new THREE.Vector3(a.x, a.top - 0.08, a.z),
        to: mid,
        radius: 0.018,
      });
      kudzuVines.push({
        from: mid,
        to: new THREE.Vector3(b.x, b.top - 0.08, b.z),
        radius: 0.015,
      });
    }
    // The pond: a still sheet in a muddy hollow, ringed with
    // reeds. Wadeable only with boots (WET_AREAS); the margin
    // is where the waterside species sing.
    const pondWater = new THREE.Mesh(
      new THREE.CircleGeometry(1, 36),
      paddyWaterMat,
    );
    pondWater.rotation.x = -Math.PI / 2;
    pondWater.scale.set(POND.rx, POND.rz, 1);
    pondWater.position.set(POND.cx, 0.035, POND.cz);
    pondWater.receiveShadow = true;
    group.add(pondWater);
    const reedCount = 155;
    const reeds = new THREE.InstancedMesh(
      riceTuftGeo,
      riceLeafMat.clone(),
      reedCount,
    );
    const rd = new THREE.Object3D();
    for (let i = 0; i < reedCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = 1.02 + Math.random() * 0.3;
      rd.position.set(
        POND.cx + Math.cos(a) * POND.rx * rr,
        0.0,
        POND.cz + Math.sin(a) * POND.rz * rr,
      );
      rd.rotation.set(
        (Math.random() - 0.5) * 0.24,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.24,
      );
      const sc = 0.85 + Math.random() * 0.55;
      rd.scale.set(sc, sc * (1.25 + Math.random() * 0.5), sc);
      rd.updateMatrix();
      reeds.setMatrixAt(i, rd.matrix);
      clusterColor.setHSL(
        0.22 + Math.random() * 0.04,
        0.2 + Math.random() * 0.12,
        0.66 + Math.random() * 0.16,
      );
      reeds.setColorAt(i, clusterColor);
    }
    reeds.instanceMatrix.needsUpdate = true;
    if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;
    reeds.castShadow = true;
    reeds.receiveShadow = true;
    group.add(reeds);
  }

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
  // for all 13 plants; each plant records its own perch surface
  // and collider in addBroadleaf. None stands on a dirt path:
  // the forest-edge plant that sat in the middle of the
  // mountain path (0.5, -17.5) was removed in v0.7.7, perch
  // surface and collider with it.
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
    // v0.8.4: cap follows the actual leaf bases/arches
    // (~0.6*scale at the highest), not above them.
    perchSurfaces.push({
      kind: "broadleaf",
      cx: x,
      cy: baseY + 0.44 * scale,
      cz: z,
      rx: 0.5 * scale,
      ry: 0.17 * scale,
      rz: 0.5 * scale,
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
  addBroadleaf(10.5, -17.2, 1.05);
  addBroadleaf(-6.2, 25.6, 1.0);
  // North of the branch path, far enough that the drooping
  // leaves clear its feathered edge (was 25.4, leaves overhanging
  // the dirt).
  addBroadleaf(11.2, 24.9, 1.05);
  addBroadleaf(24.6, 24.7, 1.0); // clear of the east path's start (v0.8.1)
  addBroadleaf(-5.8, 32.8, 1.0);
  addBroadleaf(12.8, 33.2, 1.0);
  // East meadow / east grass plants, clear of the east path.
  addBroadleaf(26.5, 2, 1.05);
  addBroadleaf(28.8, 16.5, 1.0);
  addBroadleaf(35.5, 15.5, 1.1);
  addBroadleaf(43, 20, 1.0);
  addBroadleaf(35, -9.5, 1.05); // north margin (was in the east field)
  addBroadleaf(36, 30.5, 1.0);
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
    // The east field's ridges went with the field in v0.8.3.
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
  for (const field of [
    { x0: 12.9, z0: -12.4, z1: 10.6, cross: [-4.5, 3.4], rows: 10 },
  ] as const) {
  for (let x = field.x0; x < field.x0 + field.rows * 1.15; x += 1.15) {
    const rowHue = (Math.random() - 0.5) * 0.02;
    for (let z = field.z0; z < field.z1; z += 1.05) {
      // No plants rooted in the cross paths (where the ridge
      // plots already gap): a row sat squarely in the southern
      // path, and flat cabbage rows flanking the northern one
      // covered it with leaves from both sides (v0.7.7). Their
      // perch surfaces go with them; the rest are plenty.
      if (field.cross.some((c) => Math.abs(z - c) < 0.6)) continue;
      const cx = x + (Math.random() - 0.5) * 0.2;
      const cz = z + (Math.random() - 0.5) * 0.3;
      const s = 0.8 + Math.random() * 0.55;
      // ハタケノウマオイ sings from on top of a crop plant.
      // v0.8.4: the rosette leaves top out around 0.2m; the
      // old mound surface floated the anchor ~15cm over them.
      perchSurfaces.push({
        kind: "crop",
        cx,
        cy: 0.1,
        cz,
        rx: 0.3 * s,
        ry: 0.13 * s,
        rz: 0.3 * s,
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
      const widthScale = (0.34 + Math.random() * 0.14) / 0.46;
      dummy.position.set(s.x, terrainHeight(s.x, s.z) - 0.015, s.z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.16,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.16,
      );
      dummy.scale.set(
        widthScale,
        (s.h[0] + Math.random() * (s.h[1] - s.h[0])) / 0.16,
        widthScale * (0.72 + Math.random() * 0.55),
      );
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
      color.setHSL(
        0.23 + Math.random() * 0.06,
        0.14 + Math.random() * 0.08,
        0.86 + Math.random() * 0.14,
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
    color: "#f0dfbc",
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
    color: "#46525e",
    emissive: "#ffb84d",
    emissiveIntensity: 0,
    roughness: 0.25,
    metalness: 0.1,
  });
  // Exterior trim (v0.7.1): foundation, corner boards, eaves
  // fascia, framed windows with muntins and sills, a plank
  // door with a handle and a small lit window, gutter and
  // downspout. Modelled on the local north wall (-z), which
  // the group's half turn puts on the south front. Every
  // material here joins houseMats so the whole shell fades
  // together overhead; footprint and colliders are unchanged.
  const trimMat = new THREE.MeshStandardMaterial({
    color: "#f0e7d2",
    roughness: 0.85,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    flatShading: true,
    vertexColors: true,
  });
  const houseTimberMat = new THREE.MeshStandardMaterial({
    roughness: 0.92,
    vertexColors: true,
  });
  const gutterMat = new THREE.MeshStandardMaterial({
    color: "#5a5148",
    roughness: 0.55,
    metalness: 0.45,
  });
  const addHousePart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    house.add(mesh);
    return mesh;
  };
  // Foundation plinth, a touch proud of the walls, with a
  // darker damp band at its foot (vertex colours via timber's
  // grey weathering read as concrete grain at this scale).
  // v0.8.5: this used to be one solid 6.52x0.38x5.12 box
  // filling the whole footprint, its top at y=0.38 — above
  // the plank floor (0.056), the rug (0.084) and the entry
  // mat (0.075). Overhead the shell fades via houseMats, so
  // the real floor showed through the translucent concrete;
  // in first person the shell is opaque and the player stood
  // looking at a bare concrete slab instead of the floor
  // (player report). The plinth is now a perimeter frame:
  // same outer face and height outside, hollow inside, with
  // its inner edge just clear of the floorboards (x +-3.12,
  // z +-2.42), so both views see the same plank floor, rug
  // and entry mat. It stays in houseMats, so the overhead
  // fade is unchanged.
  for (const cz of [-2.49, 2.49]) {
    addHousePart(
      timberGeometry(6.52, 0.38, 0.14, 4.2, "x", 0, [0.62, 0.6, 0.55]),
      concreteMat,
      0, 0.19, cz,
    );
  }
  for (const cx of [-3.19, 3.19]) {
    addHousePart(
      timberGeometry(0.14, 0.38, 4.84, 4.9, "z", 0, [0.62, 0.6, 0.55]),
      concreteMat,
      cx, 0.19, 0,
    );
  }
  // Corner boards and the fascia band under the eaves.
  for (const cx of [-3.18, 3.18]) {
    for (const cz of [-2.48, 2.48]) {
      addHousePart(
        new THREE.BoxGeometry(0.17, 3.1, 0.17),
        trimMat,
        cx, 1.55, cz,
      );
    }
  }
  addHousePart(new THREE.BoxGeometry(6.56, 0.2, 0.1), trimMat, 0, 3.02, -2.52);
  addHousePart(new THREE.BoxGeometry(6.56, 0.2, 0.1), trimMat, 0, 3.02, 2.52);
  addHousePart(new THREE.BoxGeometry(0.1, 0.2, 5.14), trimMat, -3.24, 3.02, 0);
  addHousePart(new THREE.BoxGeometry(0.1, 0.2, 5.14), trimMat, 3.24, 3.02, 0);
  // Siding shadow lines on the front and side walls: thin
  // battens every board course, so the wall is not one flat
  // cream slab in first person.
  const battenMat = new THREE.MeshStandardMaterial({
    color: "#e2cfa8",
    roughness: 0.95,
  });
  for (let y = 0.72; y < 2.95; y += 0.42) {
    addHousePart(new THREE.BoxGeometry(6.42, 0.035, 0.03), battenMat, 0, y, -2.505);
    addHousePart(new THREE.BoxGeometry(0.03, 0.035, 5.02), battenMat, -3.205, y, 0);
    addHousePart(new THREE.BoxGeometry(0.03, 0.035, 5.02), battenMat, 3.205, y, 0);
  }
  // Windows: recessed glass, frame, cross muntins, sill, and
  // a pale curtain edge behind each side of the glass.
  const curtainMat = new THREE.MeshStandardMaterial({
    color: "#e8ddc8",
    roughness: 1,
  });
  for (const dx of [-1.9, 1.9]) {
    addHousePart(
      new THREE.BoxGeometry(1.25, 1.05, 0.06),
      windowMat,
      dx, 1.75, -2.53,
    );
    for (const side of [-1, 1]) {
      addHousePart(
        new THREE.BoxGeometry(0.2, 0.98, 0.02),
        curtainMat,
        dx + side * 0.48, 1.75, -2.565,
      );
      addHousePart(
        new THREE.BoxGeometry(0.09, 1.19, 0.1),
        trimMat,
        dx + side * 0.67, 1.75, -2.55,
      );
    }
    addHousePart(new THREE.BoxGeometry(1.43, 0.09, 0.1), trimMat, dx, 2.32, -2.55);
    addHousePart(new THREE.BoxGeometry(1.5, 0.08, 0.17), trimMat, dx, 1.18, -2.58);
    addHousePart(new THREE.BoxGeometry(0.045, 1.05, 0.03), trimMat, dx, 1.75, -2.575);
    addHousePart(new THREE.BoxGeometry(1.25, 0.045, 0.03), trimMat, dx, 1.75, -2.575);
  }
  // Plank door with frame, a small window that lights with
  // the windows at night, handle plate and knob.
  const doorMat = houseTimberMat;
  addHousePart(
    timberGeometry(0.95, 1.9, 0.08, 7.7, "y", 5, [0.5, 0.36, 0.22]),
    doorMat,
    0, 0.95, -2.54,
  );
  for (const side of [-1, 1]) {
    addHousePart(
      new THREE.BoxGeometry(0.11, 2.02, 0.12),
      trimMat,
      side * 0.53, 1.01, -2.55,
    );
  }
  addHousePart(new THREE.BoxGeometry(1.17, 0.11, 0.12), trimMat, 0, 2.02, -2.55);
  addHousePart(
    new THREE.BoxGeometry(0.52, 0.42, 0.03),
    windowMat,
    0, 1.52, -2.59,
  );
  addHousePart(new THREE.BoxGeometry(0.04, 0.42, 0.02), trimMat, 0, 1.52, -2.61);
  addHousePart(new THREE.BoxGeometry(0.52, 0.04, 0.02), trimMat, 0, 1.52, -2.61);
  addHousePart(
    new THREE.BoxGeometry(0.07, 0.3, 0.025),
    gutterMat,
    0.36, 1.0, -2.6,
  );
  addHousePart(
    new THREE.SphereGeometry(0.045, 10, 8),
    gutterMat,
    0.36, 1.0, -2.65,
  );
  // Porch light beside the door; its bulb shares windowMat,
  // so it warms up with the windows after dark.
  addHousePart(new THREE.BoxGeometry(0.09, 0.2, 0.07), gutterMat, 0.78, 2.15, -2.56);
  addHousePart(
    new THREE.SphereGeometry(0.055, 10, 8),
    windowMat,
    0.78, 2.12, -2.62,
  );
  addHousePart(
    new THREE.ConeGeometry(0.11, 0.09, 8),
    gutterMat,
    0.78, 2.27, -2.62,
  );
  // Gutter along the front eave and a downspout at the corner.
  addHousePart(
    new THREE.CylinderGeometry(0.055, 0.055, 6.7, 8),
    gutterMat,
    0, 3.08, -2.86,
    0, 0, Math.PI / 2,
  );
  addHousePart(
    new THREE.CylinderGeometry(0.04, 0.04, 3.0, 8),
    gutterMat,
    3.08, 1.54, -2.68,
  );
  addHousePart(
    new THREE.CylinderGeometry(0.04, 0.04, 0.34, 8),
    gutterMat,
    3.08, 3.02, -2.78,
    Math.PI / 2.6, 0, 0,
  );
  const houseMats = [
    wallMat, roofMat, windowMat, doorMat, trimMat, concreteMat,
    battenMat, curtainMat, gutterMat,
  ];
  house.position.set(HOUSE.cx, 0, HOUSE.cz);
  house.rotation.y = Math.PI;
  group.add(house);
  colliders.push({ x: HOUSE.cx, z: HOUSE.cz, r: 0, hx: HOUSE.hx, hz: HOUSE.hz });

  // Interior (v0.7.1 rebuild): plank floor, wallpaper over
  // wainscot, ceiling beams and a pendant lamp, and furniture
  // built to the same standard as the exterior — timber-grain
  // bed frame with a checked blanket, a desk with drawers, a
  // monitor showing the shop, keyboard, mouse and PC tower,
  // and the bookshelf (frame now timber to match). Wall
  // panels, ceiling, curtains and the door/window trim join
  // houseMats so the whole shell still fades together
  // overhead; furniture stays solid. Colliders, the
  // sleep/order/record spots and the entry are unchanged.
  const interior = new THREE.Group();
  const lin3 = (r: number, g: number, b: number): [number, number, number] => [
    Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2),
  ];
  const vcMat = new THREE.MeshStandardMaterial({
    roughness: 0.92,
    vertexColors: true,
  });
  const fabricMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    vertexColors: true,
  });
  const addPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    cast = true,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    interior.add(mesh);
    return mesh;
  };
  const solidMat = (color: string, roughness = 0.9) =>
    new THREE.MeshStandardMaterial({ color, roughness });
  // A box whose vertices all carry one colour, for mergeParts.
  const coloredBox = (
    w: number,
    h: number,
    d: number,
    rgb: readonly [number, number, number],
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const count = geo.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    const c = lin3(rgb[0], rgb[1], rgb[2]);
    for (let i = 0; i < count; i++) colors.set(c, i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  };

  // Floor: twenty grain-baked planks merged into one mesh,
  // with staggered butt joints darkened on top.
  {
    const parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const floorRand = seededRandom(20261241);
    for (let i = 0; i < 20; i++) {
      const z = HOUSE.cz - 2.28 + i * 0.24;
      const tone = 0.92 + floorRand() * 0.16;
      parts.push({
        geo: timberGeometry(6.2, 0.055, 0.235, 3.1 + i * 1.7, "x", 0, [
          0.58 * tone, 0.44 * tone, 0.29 * tone,
        ]),
        matrix: partMatrix(HOUSE.cx, 0.028, z),
      });
      const jointX = HOUSE.cx - 2.6 + floorRand() * 5.2;
      parts.push({
        geo: coloredBox(0.018, 0.006, 0.235, [0.3, 0.22, 0.14]),
        matrix: partMatrix(jointX, 0.057, z),
      });
    }
    const floorMesh = new THREE.Mesh(mergeParts(parts), vcMat);
    floorMesh.receiveShadow = true;
    interior.add(floorMesh);
  }
  // Rug: woven bands and a checked field, vertex-coloured.
  {
    const geo = new THREE.BoxGeometry(2.7, 0.028, 1.9, 36, 1, 26);
    const pos = geo.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const edge = Math.max(Math.abs(x) / 1.35, Math.abs(z) / 0.95);
      let rgb: [number, number, number];
      if (edge > 0.93) rgb = [0.45, 0.24, 0.2];
      else if (edge > 0.86) rgb = [0.85, 0.76, 0.6];
      else if (edge > 0.8) rgb = [0.3, 0.36, 0.45];
      else {
        const check =
          (Math.floor((x + 1.35) / 0.27) + Math.floor((z + 0.95) / 0.24)) % 2;
        rgb = check ? [0.55, 0.32, 0.3] : [0.62, 0.42, 0.34];
      }
      colors.set(lin3(rgb[0], rgb[1], rgb[2]), i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    addPart(geo, fabricMat, 19.6, 0.07, 21.9, 0, 0, 0, false);
    // Entry mat inside the door, striped.
    const matParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    for (let i = 0; i < 6; i++) {
      matParts.push({
        geo: coloredBox(1.1, 0.02, 0.09, i % 2 ? [0.5, 0.42, 0.3] : [0.66, 0.56, 0.4]),
        matrix: partMatrix(19.5, 0.065, 23.32 + i * 0.095),
      });
    }
    const entryMat = new THREE.Mesh(mergeParts(matParts), fabricMat);
    entryMat.receiveShadow = true;
    interior.add(entryMat);
  }

  // Walls: cream wallpaper (faint stripes) over sage wainscot
  // with panel grooves, a chair rail and skirting. Panels sit
  // just inside the shell box; first person sees a real room,
  // overhead they fade with the shell via houseMats.
  const wallPanelMat = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    vertexColors: true,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    vertexColors: true,
  });
  houseMats.push(wallPanelMat, ceilingMat);
  const wallPanelGeo = (w: number) => {
    const geo = new THREE.PlaneGeometry(w, 3.1, Math.round(w / 0.16), 30);
    const pos = geo.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i) + 1.55;
      let rgb: [number, number, number];
      if (y < 0.92) {
        const groove =
          Math.min(
            Math.abs(((x + w / 2) % 0.62) - 0.06),
            Math.abs(((x + w / 2) % 0.62) - 0.56),
          ) < 0.02 || y < 0.14 || y > 0.84;
        rgb = groove ? [0.42, 0.5, 0.38] : [0.54, 0.62, 0.48];
      } else {
        const stripe = 0.5 + 0.5 * Math.sin(x * 26);
        const dot =
          Math.sin(x * 13) * Math.sin(y * 13) > 0.92 ? 0.94 : 1;
        const tone = (0.97 + stripe * 0.05) * dot;
        rgb = [0.94 * tone, 0.88 * tone, 0.74 * tone];
      }
      colors.set(lin3(rgb[0], rgb[1], rgb[2]), i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const addWall = (w: number, x: number, z: number, ry: number) => {
    const mesh = addPart(wallPanelGeo(w), wallPanelMat, x, 1.55, z, 0, ry, 0, false);
    mesh.receiveShadow = true;
    return mesh;
  };
  addWall(6.4, HOUSE.cx, HOUSE.cz - 2.46, 0);
  addWall(6.4, HOUSE.cx, HOUSE.cz + 2.46, Math.PI);
  addWall(5, HOUSE.cx - 3.16, HOUSE.cz, Math.PI / 2);
  addWall(5, HOUSE.cx + 3.16, HOUSE.cz, -Math.PI / 2);
  // Chair rails and skirting, merged timber.
  {
    const parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const runs: [number, number, number, number][] = [
      // length, x, z, ry
      [6.36, HOUSE.cx, HOUSE.cz - 2.43, 0],
      [6.36, HOUSE.cx, HOUSE.cz + 2.43, 0],
      [4.96, HOUSE.cx - 3.13, HOUSE.cz, Math.PI / 2],
      [4.96, HOUSE.cx + 3.13, HOUSE.cz, Math.PI / 2],
    ];
    for (const [len, x, z, ry] of runs) {
      parts.push({
        geo: timberGeometry(len, 0.07, 0.045, 8.4, "x", 0, [0.5, 0.38, 0.25]),
        matrix: partMatrix(x, 0.95, z, 0, ry, 0),
      });
      parts.push({
        geo: timberGeometry(len, 0.13, 0.04, 9.1, "x", 0, [0.46, 0.34, 0.22]),
        matrix: partMatrix(x, 0.12, z, 0, ry, 0),
      });
    }
    const rails = new THREE.Mesh(mergeParts(parts), houseTimberMat);
    rails.receiveShadow = true;
    interior.add(rails);
  }
  // Ceiling with plank stripes and three beams; pendant lamp
  // hangs over the rug (the point light already lives there).
  {
    const geo = new THREE.PlaneGeometry(6.4, 5, 32, 25);
    const pos = geo.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const seam = Math.abs(((y + 2.5) % 0.42) - 0.02) < 0.015;
      const tone = seam ? 0.78 : 0.96 + 0.04 * Math.sin(pos.getX(i) * 3 + y * 7);
      colors.set(lin3(0.92 * tone, 0.86 * tone, 0.74 * tone), i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    addPart(geo, ceilingMat, HOUSE.cx, 3.08, HOUSE.cz, Math.PI / 2, 0, 0, false);
    const beamParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    for (const dz of [-1.55, 0, 1.55]) {
      beamParts.push({
        geo: timberGeometry(6.36, 0.17, 0.19, 6.2 + dz, "x", 0, [0.48, 0.36, 0.23]),
        matrix: partMatrix(HOUSE.cx, 2.98, HOUSE.cz + dz),
      });
    }
    const beams = new THREE.Mesh(mergeParts(beamParts), houseTimberMat);
    beams.receiveShadow = true;
    interior.add(beams);
    // The pendant fades with the shell overhead, where it
    // would otherwise sit between camera and room as a dark
    // disc; at eye level it is solid like the walls.
    const pendantMats = [
      solidMat("#3a3a3a", 0.6),
      new THREE.MeshStandardMaterial({
        color: "#3f6152",
        roughness: 0.5,
        metalness: 0.25,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: "#fff2d8",
        emissive: "#ffd9a8",
        emissiveIntensity: 1.6,
        roughness: 0.4,
      }),
    ];
    houseMats.push(...pendantMats);
    addPart(
      new THREE.CylinderGeometry(0.012, 0.012, 0.44, 6),
      pendantMats[0] as THREE.Material,
      HOUSE.cx, 2.86, HOUSE.cz,
    );
    const shade = addPart(
      new THREE.ConeGeometry(0.21, 0.19, 24, 1, true),
      pendantMats[1] as THREE.Material,
      HOUSE.cx, 2.64, HOUSE.cz,
    );
    shade.castShadow = false;
    const bulb = addPart(
      new THREE.SphereGeometry(0.055, 12, 10),
      pendantMats[2] as THREE.Material,
      HOUSE.cx, 2.57, HOUSE.cz,
      0, 0, 0, false,
    );
    bulb.castShadow = false;
  }

  // South wall from inside: plank door with knob and lit
  // window, two framed windows with curtains. All shell
  // materials, so they fade with the walls overhead.
  {
    const doorZ = HOUSE.cz + 2.42;
    addPart(
      timberGeometry(0.98, 1.96, 0.07, 7.7, "y", 5, [0.52, 0.38, 0.24]),
      houseTimberMat, HOUSE.cx, 1.02, doorZ,
    );
    for (const side of [-1, 1]) {
      addPart(new THREE.BoxGeometry(0.11, 2.08, 0.09), trimMat, HOUSE.cx + side * 0.55, 1.04, doorZ - 0.01);
    }
    addPart(new THREE.BoxGeometry(1.21, 0.11, 0.09), trimMat, HOUSE.cx, 2.06, doorZ - 0.01);
    addPart(new THREE.BoxGeometry(0.5, 0.42, 0.03), windowMat, HOUSE.cx, 1.56, doorZ - 0.045);
    addPart(new THREE.BoxGeometry(0.04, 0.42, 0.02), trimMat, HOUSE.cx, 1.56, doorZ - 0.065);
    addPart(new THREE.BoxGeometry(0.5, 0.04, 0.02), trimMat, HOUSE.cx, 1.56, doorZ - 0.065);
    addPart(new THREE.SphereGeometry(0.045, 12, 10), gutterMat, HOUSE.cx - 0.38, 1.02, doorZ - 0.09);
    addPart(new THREE.BoxGeometry(0.07, 0.28, 0.025), gutterMat, HOUSE.cx - 0.38, 1.02, doorZ - 0.05);
    // Curtains: wavy striped cloth either side of each window.
    const curtainPanelMat = new THREE.MeshStandardMaterial({
      roughness: 1,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    houseMats.push(curtainPanelMat);
    const curtainGeo = () => {
      const geo = new THREE.PlaneGeometry(0.34, 1.5, 14, 10);
      const pos = geo.getAttribute("position");
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        pos.setZ(i, Math.sin((x + 0.17) * 34) * 0.035 * (0.7 - y * 0.3));
        const stripe = Math.floor((x + 0.17) / 0.085) % 2;
        const rgb: [number, number, number] = stripe
          ? [0.62, 0.68, 0.55]
          : [0.88, 0.84, 0.7];
        const shade = 0.88 + 0.12 * Math.sin((x + 0.17) * 34 + 1.2);
        colors.set(lin3(rgb[0] * shade, rgb[1] * shade, rgb[2] * shade), i * 3);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    };
    for (const dx of [-1.9, 1.9]) {
      const wx = HOUSE.cx + dx;
      const wz = HOUSE.cz + 2.44;
      addPart(new THREE.BoxGeometry(1.25, 1.05, 0.04), windowMat, wx, 1.75, wz + 0.01);
      for (const side of [-1, 1]) {
        addPart(new THREE.BoxGeometry(0.09, 1.19, 0.08), trimMat, wx + side * 0.67, 1.75, wz - 0.01);
        addPart(curtainGeo(), curtainPanelMat, wx + side * 0.58, 1.68, wz - 0.09, 0, Math.PI, 0, false);
      }
      addPart(new THREE.BoxGeometry(1.43, 0.09, 0.08), trimMat, wx, 2.32, wz - 0.01);
      addPart(new THREE.BoxGeometry(1.5, 0.07, 0.16), trimMat, wx, 1.19, wz - 0.05);
      addPart(new THREE.BoxGeometry(0.045, 1.05, 0.03), trimMat, wx, 1.75, wz - 0.02);
      addPart(new THREE.BoxGeometry(1.25, 0.045, 0.03), trimMat, wx, 1.75, wz - 0.02);
      addPart(
        new THREE.CylinderGeometry(0.018, 0.018, 1.7, 8),
        gutterMat, wx, 2.48, wz - 0.1, 0, 0, Math.PI / 2,
      );
      for (const side of [-1, 1]) {
        addPart(new THREE.SphereGeometry(0.035, 10, 8), gutterMat, wx + side * 0.86, 2.48, wz - 0.1);
      }
      // A small potted herb on each sill.
      addPart(
        new THREE.CylinderGeometry(0.055, 0.042, 0.09, 10),
        solidMat("#a85f3d", 0.95), wx + 0.42, 1.27, wz - 0.06,
      );
      addPart(
        new THREE.IcosahedronGeometry(0.085, 1),
        solidMat("#5d8a4a", 1), wx + 0.42, 1.39, wz - 0.06,
      );
    }
  }

  const furnitureColliders: Collider[] = [];
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: "#5d4430", roughness: 0.9 });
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

  // Bed along the west wall: timber frame with slatted
  // headboard, ticking mattress, checked blanket with a
  // folded top edge, pillow and a mustard throw.
  {
    const bx = HOUSE.bed.x;
    const bz = HOUSE.bed.z;
    const parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const timber = (
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      grain: "x" | "y" | "z", seed: number, planks = 0,
    ) => parts.push({
      geo: timberGeometry(w, h, d, seed, grain, planks, [0.5, 0.37, 0.24]),
      matrix: partMatrix(x, y, z),
    });
    for (const sx of [-0.53, 0.53]) {
      timber(0.1, 1.08, 0.1, bx + sx, 0.54, bz - 1.04, "y", 2.2 + sx);
      timber(0.1, 0.68, 0.1, bx + sx, 0.34, bz + 1.04, "y", 3.1 + sx);
      timber(0.06, 0.24, 2.02, bx + sx, 0.3, bz, "z", 4.0 + sx);
    }
    // Headboard: plank panel, top rail and finials.
    timber(1.06, 0.58, 0.055, bx, 0.76, bz - 1.04, "y", 5.3, 5);
    timber(1.18, 0.09, 0.09, bx, 1.09, bz - 1.04, "x", 5.9);
    timber(1.06, 0.34, 0.055, bx, 0.5, bz + 1.04, "y", 6.4, 5);
    timber(1.18, 0.08, 0.09, bx, 0.69, bz + 1.04, "x", 6.9);
    for (let i = 0; i < 7; i++) {
      timber(1.0, 0.035, 0.14, bx, 0.4, bz - 0.9 + i * 0.3, "x", 7.5 + i);
    }
    const frame = new THREE.Mesh(mergeParts(parts), vcMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    interior.add(frame);
    for (const sx of [-0.53, 0.53]) {
      addPart(new THREE.SphereGeometry(0.065, 12, 10), darkWoodMat, bx + sx, 1.16, bz - 1.04);
      addPart(new THREE.SphereGeometry(0.06, 12, 10), darkWoodMat, bx + sx, 0.74, bz + 1.04);
    }
    // Mattress with pale ticking stripes.
    const mattressGeo = new THREE.BoxGeometry(1.06, 0.24, 2.04, 10, 3, 20);
    {
      const pos = mattressGeo.getAttribute("position");
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        // Soften the edges: pull the top rim in a touch.
        if (y > 0.08) {
          pos.setX(i, x * 0.985);
          pos.setZ(i, pos.getZ(i) * 0.992);
        }
        const stripe = Math.floor((x + 0.53) / 0.09) % 2;
        const rgb: [number, number, number] = stripe
          ? [0.9, 0.88, 0.8]
          : [0.8, 0.84, 0.86];
        colors.set(lin3(rgb[0], rgb[1], rgb[2]), i * 3);
      }
      mattressGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      mattressGeo.computeVertexNormals();
    }
    addPart(mattressGeo, fabricMat, bx, 0.53, bz);
    // Blanket: wavy checked cloth draped over the foot half.
    const blanketGeo = new THREE.BoxGeometry(1.16, 0.17, 1.52, 16, 2, 22);
    {
      const pos = blanketGeo.getAttribute("position");
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (y > 0.05) {
          pos.setY(i, y + Math.sin(x * 9 + z * 5) * 0.012 + Math.sin(z * 14) * 0.008);
        }
        const check =
          (Math.floor((x + 0.58) / 0.145) + Math.floor((z + 0.76) / 0.19)) % 2;
        let rgb: [number, number, number] = check
          ? [0.32, 0.44, 0.58]
          : [0.55, 0.66, 0.76];
        if (z > 0.62) rgb = [0.85, 0.8, 0.68]; // woven end band
        if (y < -0.05) rgb = [rgb[0] * 0.8, rgb[1] * 0.8, rgb[2] * 0.8];
        colors.set(lin3(rgb[0], rgb[1], rgb[2]), i * 3);
      }
      blanketGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      blanketGeo.computeVertexNormals();
    }
    addPart(blanketGeo, fabricMat, bx, 0.63, bz + 0.27);
    // Folded-back top edge of the blanket.
    addPart(
      new THREE.CylinderGeometry(0.075, 0.075, 1.12, 14),
      solidMat("#8fb0c8", 1), bx, 0.7, bz - 0.48, 0, 0, Math.PI / 2,
    );
    // Pillow and a small rust cushion.
    const pillow = addPart(
      new THREE.SphereGeometry(0.5, 20, 14),
      solidMat("#f4efe2", 1), bx, 0.72, bz - 0.74, -0.12, 0, 0,
    );
    pillow.scale.set(0.74, 0.21, 0.48);
    const cushion = addPart(
      new THREE.SphereGeometry(0.5, 16, 12),
      solidMat("#b06a48", 1), bx + 0.08, 0.74, bz - 0.42, -0.35, 0.15, 0,
    );
    cushion.scale.set(0.52, 0.16, 0.4);
    // Mustard throw across the foot.
    const throwGeo = new THREE.BoxGeometry(1.18, 0.07, 0.42, 14, 1, 6);
    {
      const pos = throwGeo.getAttribute("position");
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        if (pos.getY(i) > 0.02) pos.setY(i, pos.getY(i) + Math.sin(x * 11) * 0.01);
        const stripe = Math.abs(x) > 0.48;
        const rgb: [number, number, number] = stripe
          ? [0.62, 0.36, 0.2]
          : [0.82, 0.62, 0.28];
        colors.set(lin3(rgb[0], rgb[1], rgb[2]), i * 3);
      }
      throwGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      throwGeo.computeVertexNormals();
    }
    addPart(throwGeo, fabricMat, bx, 0.74, bz + 0.82);
    // Slippers beside the bed.
    for (const dz of [-0.09, 0.09]) {
      const sole = addPart(
        new THREE.SphereGeometry(0.5, 14, 10),
        solidMat("#8a9a7b", 1), bx + 0.78, 0.085, bz + 0.45 + dz,
      );
      sole.scale.set(0.24, 0.07, 0.13);
      addPart(
        new THREE.TorusGeometry(0.075, 0.028, 8, 14, Math.PI),
        solidMat("#77896a", 1), bx + 0.78, 0.1, bz + 0.45 + dz, 0, Math.PI / 2, 0,
      );
    }
    // Wall shelf over the headboard: a book and a plant.
    const shelfParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
      {
        geo: timberGeometry(1.0, 0.045, 0.2, 11.2, "x", 0, [0.52, 0.39, 0.26]),
        matrix: partMatrix(bx, 1.86, bz - 1.32),
      },
    ];
    for (const sx of [-0.4, 0.4]) {
      shelfParts.push({
        geo: coloredBox(0.04, 0.16, 0.16, [0.35, 0.26, 0.18]),
        matrix: partMatrix(bx + sx, 1.76, bz - 1.34),
      });
    }
    const wallShelf = new THREE.Mesh(mergeParts(shelfParts), vcMat);
    wallShelf.castShadow = true;
    interior.add(wallShelf);
    addBox(interior, 0.05, 0.3, 0.2, bx - 0.32, 2.03, bz - 1.32, solidMat("#a84a3a", 0.9));
    addBox(interior, 0.045, 0.27, 0.19, bx - 0.26, 2.02, bz - 1.32, solidMat("#3a6a8a", 0.9));
    addPart(
      new THREE.CylinderGeometry(0.07, 0.052, 0.11, 10),
      solidMat("#a85f3d", 0.95), bx + 0.3, 1.94, bz - 1.32,
    );
    addPart(
      new THREE.IcosahedronGeometry(0.11, 1),
      solidMat("#5d8a4a", 1), bx + 0.3, 2.1, bz - 1.32,
    );
  }
  furnitureColliders.push({ x: HOUSE.bed.x, z: HOUSE.bed.z, r: 0, hx: 0.58, hz: 1.08 });

  // Desk with a PC against the north wall, east side:
  // plank top, drawer pedestal, monitor showing the shop,
  // keyboard, mouse, tower, lamp, mug and notebook.
  {
    const px = HOUSE.pc.x;
    const pz = HOUSE.pc.z;
    const parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const timber = (
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      grain: "x" | "y" | "z", seed: number, planks = 0,
      base: readonly [number, number, number] = [0.56, 0.42, 0.27],
    ) => parts.push({
      geo: timberGeometry(w, h, d, seed, grain, planks, base),
      matrix: partMatrix(x, y, z),
    });
    for (let i = 0; i < 3; i++) {
      timber(1.7, 0.06, 0.275, px, 0.75, pz - 0.285 + i * 0.285, "x", 12.1 + i);
    }
    timber(0.06, 0.72, 0.78, px - 0.8, 0.36, pz, "y", 13.2);
    timber(0.52, 0.7, 0.78, px + 0.56, 0.37, pz, "y", 13.8, 0, [0.52, 0.39, 0.26]);
    timber(1.56, 0.34, 0.04, px, 0.52, pz - 0.37, "x", 14.3, 0, [0.5, 0.37, 0.24]);
    const deskWood = new THREE.Mesh(mergeParts(parts), vcMat);
    deskWood.castShadow = true;
    deskWood.receiveShadow = true;
    interior.add(deskWood);
    // Drawer fronts with knobs, facing the chair (+z).
    for (let i = 0; i < 3; i++) {
      const y = 0.6 - i * 0.22;
      addPart(
        timberGeometry(0.44, 0.18, 0.03, 15.1 + i, "x", 0, [0.6, 0.46, 0.3]),
        vcMat, px + 0.56, y, pz + 0.405,
      );
      addPart(new THREE.SphereGeometry(0.028, 10, 8), gutterMat, px + 0.56, y, pz + 0.44);
    }
    // Monitor: bezel, shop screen, stand.
    const screenTex = (() => {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 300;
      const g = canvas.getContext("2d") as CanvasRenderingContext2D;
      g.fillStyle = "#eef1f3";
      g.fillRect(0, 0, 512, 300);
      g.fillStyle = "#131921";
      g.fillRect(0, 0, 512, 46);
      g.fillStyle = "#ffffff";
      g.font = "bold 26px sans-serif";
      g.fillText("Tamozon", 18, 32);
      g.fillStyle = "#ff9900";
      g.fillRect(20, 36, 92, 4);
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.roundRect(170, 10, 250, 26, 5);
      g.fill();
      g.fillStyle = "#febd69";
      g.beginPath();
      g.roundRect(420, 10, 34, 26, 5);
      g.fill();
      g.fillStyle = "#232f3e";
      g.fillRect(0, 46, 512, 22);
      g.fillStyle = "#d6dee6";
      for (let i = 0; i < 6; i++) g.fillRect(18 + i * 74, 54, 44, 6);
      const cardColors = ["#7a9a5d", "#5d7a9a", "#b08a5a"];
      for (let i = 0; i < 3; i++) {
        const x = 22 + i * 164;
        g.fillStyle = "#ffffff";
        g.beginPath();
        g.roundRect(x, 84, 148, 196, 8);
        g.fill();
        g.fillStyle = cardColors[i] as string;
        g.beginPath();
        g.roundRect(x + 24, 100, 100, 78, 8);
        g.fill();
        g.strokeStyle = "rgba(255,255,255,0.85)";
        g.lineWidth = 5;
        g.beginPath();
        g.arc(x + 74, 139, 26, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(x + 74, 165);
        g.lineTo(x + 74, 196);
        g.stroke();
        g.fillStyle = "#9aa4ac";
        g.fillRect(x + 18, 202, 92, 8);
        g.fillRect(x + 18, 218, 64, 8);
        g.fillStyle = "#b12704";
        g.font = "bold 20px sans-serif";
        g.fillText(["300", "500", "750"][i] as string, x + 18, 250);
        g.fillStyle = "#ffd814";
        g.beginPath();
        g.roundRect(x + 72, 232, 60, 22, 11);
        g.fill();
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    })();
    const bezelMat = solidMat("#22262b", 0.45);
    addPart(new THREE.BoxGeometry(1.0, 0.62, 0.045), bezelMat, px - 0.04, 1.24, pz - 0.27, -0.05, 0, 0);
    const screen = addPart(
      new THREE.PlaneGeometry(0.92, 0.54),
      new THREE.MeshStandardMaterial({
        map: screenTex,
        emissive: "#ffffff",
        emissiveMap: screenTex,
        emissiveIntensity: 0.75,
        roughness: 0.35,
      }),
      px - 0.04, 1.24, pz - 0.245, -0.05, 0, 0, false,
    );
    screen.castShadow = false;
    addPart(new THREE.BoxGeometry(0.09, 0.34, 0.05), bezelMat, px - 0.04, 0.94, pz - 0.3, 0.1, 0, 0);
    const foot = addPart(
      new THREE.CylinderGeometry(0.16, 0.18, 0.03, 20),
      bezelMat, px - 0.04, 0.795, pz - 0.24,
    );
    foot.scale.z = 0.72;
    // Cable drooping from the monitor to the tower.
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px - 0.2, 1.05, pz - 0.31),
      new THREE.Vector3(px - 0.42, 0.72, pz - 0.36),
      new THREE.Vector3(px - 0.52, 0.45, pz - 0.28),
      new THREE.Vector3(px - 0.55, 0.42, pz - 0.12),
    ]);
    addPart(
      new THREE.TubeGeometry(cableCurve, 20, 0.012, 6),
      solidMat("#2c2c2c", 0.7), 0, 0, 0, 0, 0, 0, false,
    );
    // Keyboard: merged keycaps on a slanted base.
    {
      const keyParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
        {
          geo: coloredBox(0.8, 0.035, 0.29, [0.2, 0.21, 0.23]),
          matrix: partMatrix(0, 0, 0),
        },
      ];
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 14; col++) {
          if (row === 4 && col > 3 && col < 10) continue;
          const tone = (row + col) % 7 === 0 ? 0.62 : 0.86;
          keyParts.push({
            geo: coloredBox(0.046, 0.02, 0.042, [tone, tone, tone * 0.97]),
            matrix: partMatrix(-0.355 + col * 0.0545, 0.026, -0.105 + row * 0.052),
          });
        }
      }
      keyParts.push({
        geo: coloredBox(0.3, 0.02, 0.042, [0.86, 0.86, 0.83]),
        matrix: partMatrix(-0.01, 0.026, 0.103),
      });
      const keyboard = new THREE.Mesh(mergeParts(keyParts), vcMat);
      keyboard.position.set(px - 0.06, 0.8, pz + 0.15);
      keyboard.rotation.x = 0.06;
      keyboard.castShadow = true;
      keyboard.receiveShadow = true;
      interior.add(keyboard);
    }
    // Mouse with a scroll wheel line.
    const mouse = addPart(
      new THREE.SphereGeometry(0.5, 16, 12),
      solidMat("#33383e", 0.4), px + 0.52, 0.8, pz + 0.16,
    );
    mouse.scale.set(0.13, 0.07, 0.2);
    addPart(
      new THREE.BoxGeometry(0.012, 0.012, 0.05),
      solidMat("#8a929a", 0.5), px + 0.52, 0.838, pz + 0.1,
    );
    // PC tower under the desk, power LED lit.
    addPart(new THREE.BoxGeometry(0.25, 0.54, 0.56), solidMat("#2e3238", 0.5), px - 0.56, 0.32, pz - 0.02);
    addPart(new THREE.BoxGeometry(0.21, 0.46, 0.02), solidMat("#3d434b", 0.45), px - 0.56, 0.33, pz + 0.27);
    addPart(
      new THREE.TorusGeometry(0.075, 0.012, 8, 24),
      solidMat("#59626c", 0.5), px - 0.56, 0.42, pz + 0.285,
    );
    const led = addPart(
      new THREE.SphereGeometry(0.014, 8, 8),
      new THREE.MeshStandardMaterial({
        color: "#bfe8ff",
        emissive: "#7ab8d8",
        emissiveIntensity: 2,
      }),
      px - 0.64, 0.16, pz + 0.285, 0, 0, 0, false,
    );
    led.castShadow = false;
    // Desk lamp, mug and an open notebook.
    addPart(new THREE.CylinderGeometry(0.09, 0.11, 0.03, 16), solidMat("#3f6152", 0.5), px - 0.72, 0.795, pz - 0.28);
    addPart(
      new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8),
      solidMat("#3f6152", 0.5), px - 0.68, 1.0, pz - 0.28, 0, 0, -0.35,
    );
    addPart(
      new THREE.ConeGeometry(0.11, 0.15, 18, 1, true),
      new THREE.MeshStandardMaterial({
        color: "#3f6152",
        roughness: 0.5,
        metalness: 0.2,
        side: THREE.DoubleSide,
      }),
      px - 0.58, 1.22, pz - 0.24, 0.5, 0, -0.4,
    );
    const lampBulb = addPart(
      new THREE.SphereGeometry(0.032, 10, 8),
      new THREE.MeshStandardMaterial({
        color: "#fff2d8",
        emissive: "#ffd9a8",
        emissiveIntensity: 1.4,
      }),
      px - 0.56, 1.19, pz - 0.21, 0, 0, 0, false,
    );
    lampBulb.castShadow = false;
    addPart(new THREE.CylinderGeometry(0.045, 0.038, 0.1, 14), solidMat("#a84a3a", 0.6), px + 0.66, 0.83, pz - 0.18);
    addPart(
      new THREE.TorusGeometry(0.032, 0.009, 8, 16, Math.PI),
      solidMat("#a84a3a", 0.6), px + 0.71, 0.83, pz - 0.18, 0, 0, -Math.PI / 2,
    );
    for (const side of [-1, 1]) {
      addPart(
        new THREE.BoxGeometry(0.17, 0.012, 0.24),
        solidMat("#f6f1e2", 0.95), px + 0.62 + side * 0.082, 0.79, pz + 0.22,
        0, -0.25, side * 0.045,
      );
    }
    addPart(
      new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6),
      solidMat("#3a6a8a", 0.5), px + 0.6, 0.81, pz + 0.24, Math.PI / 2.3, 0, 0.5,
    );
    // Chair: slatted back, cushion, stretchers.
    const chairParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const chairTimber = (
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      grain: "x" | "y" | "z", seed: number,
    ) => chairParts.push({
      geo: timberGeometry(w, h, d, seed, grain, 0, [0.54, 0.41, 0.27]),
      matrix: partMatrix(x, y, z),
    });
    const chx = px - 0.04;
    const chz = pz + 0.82;
    chairTimber(0.5, 0.05, 0.47, chx, 0.47, chz, "x", 16.1);
    for (const sx of [-0.21, 0.21]) {
      for (const sz of [-0.19, 0.19]) {
        chairTimber(0.05, 0.46, 0.05, chx + sx, 0.23, chz + sz, "y", 16.5 + sx + sz);
      }
      chairTimber(0.05, 0.62, 0.05, chx + sx, 0.78, chz + 0.22, "y", 17.2 + sx);
      chairTimber(0.035, 0.035, 0.38, chx + sx, 0.16, chz, "z", 17.8 + sx);
    }
    chairTimber(0.47, 0.11, 0.04, chx, 1.04, chz + 0.22, "x", 18.3);
    chairTimber(0.47, 0.09, 0.035, chx, 0.84, chz + 0.22, "x", 18.8);
    chairTimber(0.42, 0.035, 0.035, chx, 0.16, chz - 0.19, "x", 19.2);
    const chair = new THREE.Mesh(mergeParts(chairParts), vcMat);
    chair.castShadow = true;
    chair.receiveShadow = true;
    interior.add(chair);
    const seatCushion = addPart(
      new THREE.SphereGeometry(0.5, 16, 12),
      solidMat("#7a8a6a", 1), chx, 0.51, chz,
    );
    seatCushion.scale.set(0.46, 0.09, 0.42);
  }
  furnitureColliders.push({ x: HOUSE.pc.x, z: HOUSE.pc.z + 0.25, r: 0, hx: 0.85, hz: 0.75 });

  // North-wall decor: a framed insect print and a clock.
  {
    const posterTex = (() => {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 320;
      const g = canvas.getContext("2d") as CanvasRenderingContext2D;
      g.fillStyle = "#f4ecd8";
      g.fillRect(0, 0, 256, 320);
      g.strokeStyle = "#b8a888";
      g.lineWidth = 3;
      g.strokeRect(14, 14, 228, 292);
      // A grasshopper, drawn simply: body, wing, legs, antennae.
      g.strokeStyle = "#4a6a3a";
      g.fillStyle = "#6a8a4a";
      g.lineWidth = 7;
      g.lineCap = "round";
      g.beginPath();
      g.ellipse(128, 150, 78, 26, -0.25, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#8aa86a";
      g.beginPath();
      g.ellipse(118, 138, 66, 16, -0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#5d7a42";
      g.beginPath();
      g.arc(196, 128, 20, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#2c3a22";
      g.beginPath();
      g.arc(204, 122, 5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#4a6a3a";
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(150, 158);
      g.lineTo(108, 104);
      g.lineTo(66, 196);
      g.stroke();
      g.lineWidth = 5;
      for (const [x0, x1] of [[170, 196], [150, 168]] as const) {
        g.beginPath();
        g.moveTo(x0, 168);
        g.lineTo(x1, 214);
        g.stroke();
      }
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(208, 112);
      g.quadraticCurveTo(238, 66, 224, 34);
      g.moveTo(198, 110);
      g.quadraticCurveTo(214, 58, 192, 30);
      g.stroke();
      g.fillStyle = "#6a5a42";
      g.font = "bold 21px sans-serif";
      g.textAlign = "center";
      g.fillText("バッタ目", 128, 262);
      g.fillStyle = "#a89878";
      g.fillRect(58, 278, 140, 5);
      g.fillRect(78, 292, 100, 5);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    })();
    const posterX = 19.55;
    const posterY = 1.92;
    const posterZ = HOUSE.cz - 2.42;
    addPart(
      timberGeometry(0.72, 0.9, 0.04, 20.4, "y", 0, [0.46, 0.34, 0.22]),
      houseTimberMat, posterX, posterY, posterZ,
    );
    const posterMat = new THREE.MeshStandardMaterial({
      map: posterTex,
      roughness: 0.9,
    });
    houseMats.push(posterMat);
    addPart(
      new THREE.PlaneGeometry(0.62, 0.8),
      posterMat,
      posterX, posterY, posterZ + 0.025, 0, 0, 0, false,
    );
    // Clock east of the poster, hands at about five thirty.
    const clockX = 20.55;
    const clockY = 2.25;
    const clockZ = HOUSE.cz - 2.42;
    const clockFaceMat = solidMat("#f6f1e2", 0.85);
    const clockDetailMat = solidMat("#4a4238", 0.8);
    houseMats.push(clockFaceMat, clockDetailMat);
    addPart(
      new THREE.CylinderGeometry(0.21, 0.21, 0.045, 28),
      houseTimberMat, clockX, clockY, clockZ, Math.PI / 2, 0, 0,
    );
    addPart(
      new THREE.CylinderGeometry(0.185, 0.185, 0.05, 28),
      clockFaceMat, clockX, clockY, clockZ + 0.004, Math.PI / 2, 0, 0,
    );
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      addPart(
        new THREE.BoxGeometry(0.012, i % 3 === 0 ? 0.045 : 0.028, 0.01),
        clockDetailMat,
        clockX + Math.sin(a) * 0.155, clockY + Math.cos(a) * 0.155, clockZ + 0.032,
        0, 0, -a, false,
      );
    }
    addPart(
      new THREE.BoxGeometry(0.018, 0.1, 0.01),
      clockDetailMat, clockX + 0.035, clockY - 0.032, clockZ + 0.035,
      0, 0, -2.35, false,
    );
    addPart(
      new THREE.BoxGeometry(0.013, 0.15, 0.01),
      clockDetailMat, clockX, clockY - 0.065, clockZ + 0.037,
      0, 0, Math.PI, false,
    );
  }

  // Bookshelf against the east wall: the recording zukan
  // lives here. Open timber frame with rows of book spines
  // facing the room (-x), one leaning book and a horizontal
  // stack for life. Footprint and collider are unchanged.
  const shelfX = HOUSE.zukan.x + 0.18; // frame centre, 0.42 deep
  {
    const parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const timber = (
      w: number, h: number, d: number,
      x: number, y: number, z: number,
      grain: "x" | "y" | "z", seed: number,
    ) => parts.push({
      geo: timberGeometry(w, h, d, seed, grain, 0, [0.48, 0.36, 0.23]),
      matrix: partMatrix(x, y, z),
    });
    timber(0.05, 1.7, 1.9, shelfX + 0.185, 0.85, HOUSE.zukan.z, "y", 21.1);
    for (const dz of [-0.92, 0.92]) {
      timber(0.42, 1.7, 0.06, shelfX, 0.85, HOUSE.zukan.z + dz, "y", 21.6 + dz);
    }
    timber(0.46, 0.07, 1.98, shelfX, 1.71, HOUSE.zukan.z, "z", 22.2);
    // The house foundation is a solid plinth whose top is at
    // y=0.38, so the bottom shelf board sits just above it
    // (surface y=0.44) instead of at floor level — books on a
    // floor-level shelf were buried in the foundation with
    // only their tops showing (2026-12-24 player screenshot).
    timber(0.4, 0.05, 1.82, shelfX + 0.01, 0.415, HOUSE.zukan.z, "z", 22.7);
    for (const sy of [0.88, 1.28]) {
      timber(0.38, 0.05, 1.78, shelfX + 0.01, sy - 0.025, HOUSE.zukan.z, "z", 23.1 + sy);
    }
    const shelfFrame = new THREE.Mesh(mergeParts(parts), vcMat);
    shelfFrame.castShadow = true;
    shelfFrame.receiveShadow = true;
    interior.add(shelfFrame);
  }
  const bookColors = ["#a84a3a", "#3a6a8a", "#5d8a4a", "#c8a44a", "#7a4a7a", "#4a7a72"];
  const shelfSurfaces = [0.44, 0.88, 1.28];
  shelfSurfaces.forEach((sy, shelf) => {
    let z = HOUSE.zukan.z - 0.86;
    for (let i = 0; z < HOUSE.zukan.z + 0.78; i++) {
      const bw = 0.11 + ((i * 29 + shelf * 7) % 5) * 0.018;
      const bh = 0.29 + ((i * 37 + shelf * 13) % 6) * 0.01;
      const book = addBox(
        interior, 0.26, bh, bw,
        shelfX - 0.02, sy + bh / 2, z + bw / 2,
        new THREE.MeshStandardMaterial({
          color: bookColors[(i + shelf * 2) % bookColors.length],
          roughness: 0.9,
        }),
      );
      // Pale page block on the room-facing edge of some books.
      if (i % 3 === 0) {
        addBox(
          interior, 0.02, bh * 0.86, bw * 0.7,
          shelfX - 0.155, sy + bh / 2, z + bw / 2,
          solidMat("#e8dfc8", 0.95),
        );
      }
      // One book leans into its gap on the middle shelf.
      if (shelf === 1 && i === 4) {
        book.rotation.x = 0.16;
        book.position.y -= 0.02;
      }
      z += bw + (((i * 17 + shelf * 11) % 7 === 3) ? 0.09 : 0.012);
    }
  });
  // Horizontal stack on top of the shelf with a small plant.
  addBox(interior, 0.3, 0.05, 0.42, shelfX, 1.77, HOUSE.zukan.z - 0.55, solidMat("#3a6a8a", 0.9));
  addBox(interior, 0.27, 0.045, 0.38, shelfX, 1.82, HOUSE.zukan.z - 0.54, solidMat("#c8a44a", 0.9));
  addPart(
    new THREE.CylinderGeometry(0.075, 0.058, 0.12, 10),
    solidMat("#a85f3d", 0.95), shelfX, 1.8, HOUSE.zukan.z + 0.55,
  );
  addPart(
    new THREE.IcosahedronGeometry(0.12, 1),
    solidMat("#5d8a4a", 1), shelfX, 1.97, HOUSE.zukan.z + 0.55,
  );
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

// Front-garden fence along the south edge, gate gap where
  // the spur path crosses to the door (v0.7.1): weathered
  // timber posts with caps, two rails, and pickets between
  // them; the two gate leaves stand open flat against the
  // inside of the fence. Posts, pickets and rails are three
  // instanced meshes sharing one vertex-colour timber
  // material. The rail colliders and the gate gap are exactly
  // the old fence's.
  const fenceMat = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    vertexColors: true,
  });
  const fenceRand = seededRandom(20261235);
  const fenceRuns = [[11.3, 18.4], [20.6, 23.7]] as const;
  {
    const postXs: number[] = [];
    for (const [x0, x1] of fenceRuns) {
      const spans = Math.max(1, Math.round((x1 - x0) / 1.6));
      for (let i = 0; i <= spans; i++) {
        postXs.push(x0 + ((x1 - x0) * i) / spans);
      }
    }
    const posts = new THREE.InstancedMesh(
      timberGeometry(0.13, 0.92, 0.13, 3.1, "y"),
      fenceMat,
      postXs.length,
    );
    const caps = new THREE.InstancedMesh(
      timberGeometry(0.19, 0.07, 0.19, 5.4, "y", 0, [0.48, 0.36, 0.24]),
      fenceMat,
      postXs.length,
    );
    postXs.forEach((x, i) => {
      const gatePost = Math.abs(x - 18.4) < 0.01 || Math.abs(x - 20.6) < 0.01;
      const s = gatePost ? 1.3 : 1;
      dummy.position.set(x, 0.46, 25.95);
      dummy.rotation.set(
        (fenceRand() - 0.5) * 0.02,
        (fenceRand() - 0.5) * 0.06,
        (fenceRand() - 0.5) * 0.02,
      );
      dummy.scale.set(s, gatePost ? 1.08 : 1, s);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.08, 0.32, 0.82 + fenceRand() * 0.3);
      posts.setColorAt(i, color);
      dummy.position.y = gatePost ? 1.02 : 0.955;
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
      caps.setColorAt(i, color);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    for (const mesh of [posts, caps]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    // Rails behind the pickets (north face), two per run.
    const railParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    for (const [x0, x1] of fenceRuns) {
      for (const ry of [0.68, 0.34]) {
        railParts.push({
          geo: timberGeometry(x1 - x0, 0.1, 0.045, ry * 10 + x0, "x"),
          matrix: partMatrix((x0 + x1) / 2, ry, 25.9),
        });
      }
      colliders.push({ x: x0, z: 25.95, x2: x1, z2: 25.95, r: 0.08 });
    }
    const rails = new THREE.Mesh(mergeParts(railParts), fenceMat);
    rails.castShadow = true;
    rails.receiveShadow = true;
    group.add(rails);
    // Pickets: pointed tops, uneven heights and tones, the
    // odd one leaning a degree or two.
    const picketGeo = mergeParts([
      { geo: timberGeometry(0.085, 0.78, 0.032, 8.8, "y") },
      {
        geo: timberGeometry(0.085, 0.1, 0.032, 9.3, "y"),
        matrix: partMatrix(0, 0.42, 0, 0, 0, Math.PI / 4, 0.72, 0.72, 1),
      },
    ]);
    const picketXs: number[] = [];
    for (const [x0, x1] of fenceRuns) {
      for (let x = x0 + 0.22; x < x1 - 0.1; x += 0.27) picketXs.push(x);
    }
    const pickets = new THREE.InstancedMesh(picketGeo, fenceMat, picketXs.length);
    picketXs.forEach((x, i) => {
      dummy.position.set(x, 0.43 + (fenceRand() - 0.5) * 0.02, 25.95);
      dummy.rotation.set(0, (fenceRand() - 0.5) * 0.05, (fenceRand() - 0.5) * 0.035);
      dummy.scale.set(1, 0.96 + fenceRand() * 0.09, 1);
      dummy.updateMatrix();
      pickets.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.075 + fenceRand() * 0.015, 0.3, 0.78 + fenceRand() * 0.38);
      pickets.setColorAt(i, color);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    pickets.instanceMatrix.needsUpdate = true;
    if (pickets.instanceColor) pickets.instanceColor.needsUpdate = true;
    pickets.castShadow = true;
    pickets.receiveShadow = true;
    group.add(pickets);
    // Gate leaves, open flat against the inside face: a frame
    // of rails and stiles with pickets and a diagonal brace,
    // hinged on the gate posts. Purely visual — the gap and
    // its colliders are untouched.
    const gateParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    for (const side of [-1, 1] as const) {
      const hingeX = side < 0 ? 18.4 : 20.6;
      const leafW = 1.02;
      const cx = hingeX + side * (leafW / 2 + 0.04);
      const gz = 25.82;
      for (const ry of [0.68, 0.34]) {
        gateParts.push({
          geo: timberGeometry(leafW, 0.09, 0.04, 12 + side + ry, "x", 0, [0.52, 0.39, 0.25]),
          matrix: partMatrix(cx, ry, gz),
        });
      }
      gateParts.push({
        geo: timberGeometry(1.12, 0.08, 0.035, 14 + side, "x", 0, [0.52, 0.39, 0.25]),
        matrix: partMatrix(cx, 0.51, gz - 0.01, 0, 0, side * 0.31),
      });
      for (let i = 0; i < 4; i++) {
        const px = hingeX + side * (0.16 + i * 0.27);
        gateParts.push({
          geo: picketGeo.clone(),
          matrix: partMatrix(px, 0.44, gz + 0.035, 0, 0, (fenceRand() - 0.5) * 0.02),
        });
      }
      // Hinge straps on the gate post.
      for (const ry of [0.68, 0.34]) {
        gateParts.push({
          geo: new THREE.BoxGeometry(0.2, 0.045, 0.02),
          matrix: partMatrix(hingeX + side * 0.08, ry, gz + 0.06),
          tint: [0.16, 0.15, 0.15],
        } as { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 });
      }
    }
    const gates = new THREE.Mesh(mergeParts(gateParts), fenceMat);
    gates.castShadow = true;
    gates.receiveShadow = true;
    group.add(gates);
    // Mailbox on the fence east of the gate: a timber box with
    // a pitched lid, a slot and a red flag, mounted over the
    // rail line so the existing fence collider covers it.
    const mailboxParts: {
      geo: THREE.BufferGeometry;
      matrix: THREE.Matrix4;
      tint?: readonly [number, number, number];
    }[] = [
      {
        geo: timberGeometry(0.44, 0.34, 0.3, 21.5, "x", 0, [0.46, 0.4, 0.3]),
        matrix: partMatrix(21.15, 1.06, 25.9),
      },
      {
        geo: timberGeometry(0.5, 0.05, 0.36, 22.1, "x", 0, [0.38, 0.33, 0.26]),
        matrix: partMatrix(21.15, 1.26, 25.9, 0.1, 0, 0),
      },
      {
        geo: new THREE.BoxGeometry(0.3, 0.035, 0.02),
        matrix: partMatrix(21.15, 1.16, 26.06),
        tint: [0.1, 0.1, 0.1],
      },
      {
        geo: new THREE.BoxGeometry(0.035, 0.2, 0.02),
        matrix: partMatrix(21.4, 1.12, 25.98, 0, 0, -0.5),
        tint: [0.62, 0.16, 0.12],
      },
      {
        geo: timberGeometry(0.09, 0.5, 0.09, 23.0, "y"),
        matrix: partMatrix(21.15, 0.66, 25.9),
      },
    ];
    const mailbox = new THREE.Mesh(mergeParts(mailboxParts), fenceMat);
    mailbox.castShadow = true;
    mailbox.receiveShadow = true;
    group.add(mailbox);
  }

  // Flower beds (v0.7.1): domed soil mounds with stone
  // edging inside the painted bed rects, planted in clumps —
  // a rosette of leaves, stems, and several flower heads per
  // clump, each head a ring of cupped petals around a centre
  // disc, in drifts of one colour per clump. Leaves, petals,
  // centres, buds, stems, edging stones and soil clumps are
  // each one instanced/merged mesh. The beds flank the door
  // spur without touching the path or the delivery box spot.
  {
    const beds = [
      [12.35, 14.05, 17.15, 16.55],
      [21.35, 14.05, 23.65, 16.55],
      [16.8, 24.3, 18.45, 25.7],
      [20.55, 24.3, 22.4, 25.7],
    ] as const;
    const bedRand = seededRandom(20261236);
    const soilParts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    beds.forEach(([x0, z0, x1, z1], i) => {
      soilParts.push({
        geo: soilMoundGeometry(x1 - x0, z1 - z0, 3.7 + i * 2.9),
        matrix: partMatrix((x0 + x1) / 2, 0.055, (z0 + z1) / 2),
      });
    });
    const soil = new THREE.Mesh(
      mergeParts(soilParts),
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        vertexColors: true,
      }),
    );
    soil.receiveShadow = true;
    soil.castShadow = true;
    group.add(soil);
    // Stone edging around each bed rim.
    const edgeSpots: { x: number; z: number }[] = [];
    for (const [x0, z0, x1, z1] of beds) {
      const per = 2 * (x1 - x0 + z1 - z0);
      const count = Math.floor(per / 0.19);
      for (let i = 0; i < count; i++) {
        let t = (i / count) * per + (bedRand() - 0.5) * 0.05;
        let x: number, z: number;
        if (t < x1 - x0) { x = x0 + t; z = z0; }
        else if ((t -= x1 - x0) < z1 - z0) { x = x1; z = z0 + t; }
        else if ((t -= z1 - z0) < x1 - x0) { x = x1 - t; z = z1; }
        else { t -= x1 - x0; x = x0; z = z1 - t; }
        edgeSpots.push({
          x: x + (bedRand() - 0.5) * 0.05,
          z: z + (bedRand() - 0.5) * 0.05,
        });
      }
    }
    const edging = new THREE.InstancedMesh(
      rockGeometry(11.3, 1, 0.35),
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        vertexColors: true,
      }),
      edgeSpots.length,
    );
    const edgeTones = [0xa8a294, 0x98917e, 0xb5ab96, 0x8f8b7c];
    edgeSpots.forEach((spot, i) => {
      const r = 0.085 + bedRand() * 0.05;
      dummy.position.set(spot.x, 0.045 + bedRand() * 0.02, spot.z);
      dummy.rotation.set(bedRand() * 0.6, bedRand() * Math.PI * 2, bedRand() * 0.6);
      dummy.scale.set(r * (1 + bedRand() * 0.5), r * 0.72, r);
      dummy.updateMatrix();
      edging.setMatrixAt(i, dummy.matrix);
      color.setHex(edgeTones[Math.floor(bedRand() * edgeTones.length)] as number);
      color.offsetHSL(0, 0, (bedRand() - 0.5) * 0.06);
      edging.setColorAt(i, color);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    edging.instanceMatrix.needsUpdate = true;
    if (edging.instanceColor) edging.instanceColor.needsUpdate = true;
    edging.castShadow = true;
    edging.receiveShadow = true;
    group.add(edging);
    // Planting: clumps on a jittered grid per bed, keeping
    // clear of the garden bushes that share the north beds.
    const bushSpots = [[13.5, 15], [16.2, 15.1], [21.5, 15.2]] as const;
    const palettes: readonly (readonly [number, number, number])[] = [
      // [petal hue, saturation, lightness] drifts
      [0.045, 0.72, 0.58], // coral
      [0.93, 0.55, 0.72], // pink
      [0.13, 0.85, 0.6], // yellow
      [0.9, 0.6, 0.52], // magenta
      [0.11, 0.35, 0.9], // white
      [0.74, 0.45, 0.66], // lavender
      [0.0, 0.68, 0.55], // red
    ];
    interface FlowerLeaf {
      x: number; y: number; z: number;
      yaw: number; pitch: number; roll: number; len: number;
      color: THREE.Color;
    }
    const bedLeaves: FlowerLeaf[] = [];
    const bedStems: BranchSeg[] = [];
    interface Petal {
      x: number; y: number; z: number;
      yaw: number; pitch: number; roll: number; len: number;
      color: THREE.Color;
    }
    const petals: Petal[] = [];
    const centres: { x: number; y: number; z: number; r: number; color: THREE.Color }[] = [];
    const buds: { x: number; y: number; z: number; tilt: number; yaw: number; color: THREE.Color }[] = [];
    const clumpAt = (cx: number, cz: number, bedIndex: number) => {
      const palette = palettes[
        Math.floor(bedRand() * palettes.length)
      ] as (typeof palettes)[number];
      const tall = bedRand() < 0.3;
      const baseY = 0.13;
      // Leaf rosette.
      const leafCount = 7 + Math.floor(bedRand() * 3);
      let angle = bedRand() * Math.PI * 2;
      for (let i = 0; i < leafCount; i++) {
        angle += (Math.PI * 2 / leafCount) * (0.6 + bedRand() * 0.8);
        clusterColor.setHSL(
          0.26 + bedRand() * 0.04,
          0.42 + bedRand() * 0.14,
          0.2 + bedRand() * 0.09,
        );
        bedLeaves.push({
          x: cx + Math.cos(angle) * 0.05,
          y: baseY + 0.03 + bedRand() * 0.05,
          z: cz + Math.sin(angle) * 0.05,
          yaw: Math.PI / 2 - angle,
          pitch: 0.25 + bedRand() * 0.4,
          roll: (bedRand() - 0.5) * 0.7,
          len: 0.3 + bedRand() * 0.13,
          color: clusterColor.clone(),
        });
      }
      // Flower heads on stems above the rosette.
      const heads = tall ? 4 : 5 + Math.floor(bedRand() * 3);
      for (let i = 0; i < heads; i++) {
        const a = bedRand() * Math.PI * 2;
        const rr = bedRand() * 0.14;
        const hx = cx + Math.cos(a) * rr;
        const hz = cz + Math.sin(a) * rr;
        const hy = baseY + (tall ? 0.42 : 0.3) + bedRand() * 0.16;
        bedStems.push({
          from: new THREE.Vector3(cx, baseY, cz),
          to: new THREE.Vector3(hx, hy - 0.02, hz),
          radius: 0.011,
        });
        if (bedRand() < 0.18) {
          // An unopened bud instead of a head.
          clusterColor.setHSL(palette[0], palette[1] * 0.8, palette[2] * 0.85);
          buds.push({
            x: hx, y: hy + 0.03, z: hz,
            tilt: (bedRand() - 0.5) * 0.7,
            yaw: bedRand() * Math.PI * 2,
            color: clusterColor.clone(),
          });
          continue;
        }
        const petalCount = 6 + Math.floor(bedRand() * 3);
        const petalLen = (tall ? 0.1 : 0.125) + bedRand() * 0.04;
        const cup = 0.25 + bedRand() * 0.5;
        for (let p = 0; p < petalCount; p++) {
          const pa = (p / petalCount) * Math.PI * 2 + bedRand() * 0.25;
          clusterColor.setHSL(
            palette[0] + (bedRand() - 0.5) * 0.015,
            palette[1],
            palette[2] * (0.88 + bedRand() * 0.24),
          );
          petals.push({
            x: hx + Math.cos(pa) * 0.018,
            y: hy,
            z: hz + Math.sin(pa) * 0.018,
            yaw: Math.PI / 2 - pa,
            pitch: cup + (bedRand() - 0.5) * 0.22,
            roll: (bedRand() - 0.5) * 0.35,
            len: petalLen * (0.9 + bedRand() * 0.2),
            color: clusterColor.clone(),
          });
        }
        // Centre disc: yellow for most, deep brown for the
        // yellow and white drifts (sunflower / daisy reading).
        if (palette[0] > 0.1 && palette[0] < 0.16) {
          clusterColor.setHSL(0.07, 0.55, 0.24);
        } else if (palette[2] > 0.85) {
          clusterColor.setHSL(0.12, 0.85, 0.55);
        } else {
          clusterColor.setHSL(0.12, 0.8, 0.52 + bedRand() * 0.08);
        }
        centres.push({
          x: hx, y: hy + 0.012, z: hz,
          r: petalLen * 0.42,
          color: clusterColor.clone(),
        });
      }
      void bedIndex;
    };
    beds.forEach(([x0, z0, x1, z1], bedIndex) => {
      const stepX = 0.48;
      const stepZ = 0.44;
      for (let gx = x0 + 0.34; gx < x1 - 0.2; gx += stepX) {
        for (let gz = z0 + 0.32; gz < z1 - 0.18; gz += stepZ) {
          const cx = gx + (bedRand() - 0.5) * 0.3;
          const cz = gz + (bedRand() - 0.5) * 0.28;
          if (bushSpots.some(([bx, bz]) => Math.hypot(cx - bx, cz - bz) < 0.72)) {
            continue;
          }
          if (bedRand() < 0.06) continue; // the odd bare patch
          clumpAt(cx, cz, bedIndex);
        }
      }
    });
    const leafMesh = new THREE.InstancedMesh(
      cropLeafGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      bedLeaves.length,
    );
    {
      const d = new THREE.Object3D();
      d.rotation.order = "YXZ";
      bedLeaves.forEach((leaf, i) => {
        d.position.set(leaf.x, leaf.y, leaf.z);
        d.rotation.set(leaf.pitch, leaf.yaw, leaf.roll);
        d.scale.setScalar(leaf.len);
        d.updateMatrix();
        leafMesh.setMatrixAt(i, d.matrix);
        leafMesh.setColorAt(i, leaf.color);
      });
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = true;
    group.add(leafMesh);
    group.add(buildBranchMesh(
      bedStems,
      new THREE.MeshStandardMaterial({
        color: "#4c7038",
        roughness: 1,
        flatShading: true,
      }),
    ));
    const petalMesh = new THREE.InstancedMesh(
      makeLeafGeo(5, 4, 0.46),
      new THREE.MeshStandardMaterial({
        roughness: 0.75,
        flatShading: true,
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      petals.length,
    );
    {
      const d = new THREE.Object3D();
      d.rotation.order = "YXZ";
      petals.forEach((petal, i) => {
        d.position.set(petal.x, petal.y, petal.z);
        d.rotation.set(petal.pitch, petal.yaw, petal.roll);
        d.scale.setScalar(petal.len);
        d.updateMatrix();
        petalMesh.setMatrixAt(i, d.matrix);
        petalMesh.setColorAt(i, petal.color);
      });
    }
    petalMesh.instanceMatrix.needsUpdate = true;
    if (petalMesh.instanceColor) petalMesh.instanceColor.needsUpdate = true;
    petalMesh.castShadow = true;
    group.add(petalMesh);
    const centreMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 10, 7),
      new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
      centres.length,
    );
    centres.forEach((centre, i) => {
      dummy.position.set(centre.x, centre.y, centre.z);
      dummy.rotation.set(0, bedRand() * Math.PI, 0);
      dummy.scale.set(centre.r, centre.r * 0.45, centre.r);
      dummy.updateMatrix();
      centreMesh.setMatrixAt(i, dummy.matrix);
      centreMesh.setColorAt(i, centre.color);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    centreMesh.instanceMatrix.needsUpdate = true;
    if (centreMesh.instanceColor) centreMesh.instanceColor.needsUpdate = true;
    group.add(centreMesh);
    if (buds.length > 0) {
      const budMesh = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 8, 7),
        new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }),
        buds.length,
      );
      buds.forEach((bud, i) => {
        dummy.position.set(bud.x, bud.y, bud.z);
        dummy.rotation.set(bud.tilt, bud.yaw, 0);
        dummy.scale.set(0.032, 0.055, 0.032);
        dummy.updateMatrix();
        budMesh.setMatrixAt(i, dummy.matrix);
        budMesh.setColorAt(i, bud.color);
      });
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      budMesh.instanceMatrix.needsUpdate = true;
      if (budMesh.instanceColor) budMesh.instanceColor.needsUpdate = true;
      budMesh.castShadow = true;
      group.add(budMesh);
    }
    // Soil crumbs scattered over the mounds.
    const crumbCount = 260;
    const crumbs = new THREE.InstancedMesh(
      rockGeometry(13.7, 0, 0),
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        vertexColors: true,
      }),
      crumbCount,
    );
    for (let i = 0; i < crumbCount; i++) {
      const bed = beds[Math.floor(bedRand() * beds.length)] as (typeof beds)[number];
      const cx = bed[0] + 0.15 + bedRand() * (bed[2] - bed[0] - 0.3);
      const cz = bed[1] + 0.15 + bedRand() * (bed[3] - bed[1] - 0.3);
      const r = 0.02 + bedRand() * 0.035;
      dummy.position.set(cx, 0.14 + bedRand() * 0.03, cz);
      dummy.rotation.set(bedRand() * 3, bedRand() * 3, bedRand() * 3);
      dummy.scale.set(r, r * 0.6, r);
      dummy.updateMatrix();
      crumbs.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.07, 0.4, 0.16 + bedRand() * 0.14);
      crumbs.setColorAt(i, color);
    }
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    crumbs.instanceMatrix.needsUpdate = true;
    if (crumbs.instanceColor) crumbs.instanceColor.needsUpdate = true;
    crumbs.receiveShadow = true;
    group.add(crumbs);
  }
  // Stepping stones up the door spur and two terracotta pots
  // flanking the door (visual only, flat enough to walk over
  // and tucked against the wall, clear of the delivery box).
  {
    const stepSpots = [
      [19.32, 25.62], [19.68, 25.18], [19.34, 24.74], [19.62, 24.34],
    ] as const;
    const steps = new THREE.InstancedMesh(
      rockGeometry(17.9, 1, 0.25),
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        vertexColors: true,
      }),
      stepSpots.length,
    );
    stepSpots.forEach(([x, z], i) => {
      dummy.position.set(x, 0.015, z);
      dummy.rotation.set(0, i * 1.7, 0);
      dummy.scale.set(0.34, 0.07, 0.27);
      dummy.updateMatrix();
      steps.setMatrixAt(i, dummy.matrix);
      color.setHex([0xa8a294, 0x9d9787, 0xb2a892, 0x96907e][i] as number);
      steps.setColorAt(i, color);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    steps.instanceMatrix.needsUpdate = true;
    if (steps.instanceColor) steps.instanceColor.needsUpdate = true;
    steps.receiveShadow = true;
    steps.castShadow = true;
    group.add(steps);
    const potRand = seededRandom(20261237);
    for (const px of [18.62, 20.38]) {
      const potParts: {
        geo: THREE.BufferGeometry;
        matrix: THREE.Matrix4;
        tint?: readonly [number, number, number];
      }[] = [
        {
          geo: new THREE.CylinderGeometry(0.25, 0.18, 0.4, 12),
          matrix: partMatrix(px, 0.2, 24.22),
          tint: [0.55, 0.3, 0.2],
        },
        {
          geo: new THREE.CylinderGeometry(0.28, 0.26, 0.08, 12),
          matrix: partMatrix(px, 0.42, 24.22),
          tint: [0.6, 0.34, 0.23],
        },
        {
          geo: new THREE.CylinderGeometry(0.24, 0.24, 0.03, 12),
          matrix: partMatrix(px, 0.46, 24.22),
          tint: [0.3, 0.22, 0.15],
        },
      ];
      const pot = new THREE.Mesh(
        mergeParts(potParts),
        new THREE.MeshStandardMaterial({
          roughness: 0.95,
          flatShading: true,
          vertexColors: true,
        }),
      );
      pot.castShadow = true;
      pot.receiveShadow = true;
      group.add(pot);
      // A small leafy plant with a few blooms in each pot.
      const potLeaves = new THREE.InstancedMesh(
        cropLeafGeo,
        new THREE.MeshStandardMaterial({
          roughness: 1,
          flatShading: true,
          side: THREE.DoubleSide,
          vertexColors: true,
        }),
        9,
      );
      const d = new THREE.Object3D();
      d.rotation.order = "YXZ";
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + potRand() * 0.5;
        d.position.set(px + Math.cos(a) * 0.04, 0.48 + potRand() * 0.08, 24.22 + Math.sin(a) * 0.04);
        d.rotation.set(0.15 + potRand() * 0.45, Math.PI / 2 - a, (potRand() - 0.5) * 0.6);
        d.scale.setScalar(0.2 + potRand() * 0.08);
        d.updateMatrix();
        potLeaves.setMatrixAt(i, d.matrix);
        clusterColor.setHSL(0.27, 0.45, 0.2 + potRand() * 0.08);
        potLeaves.setColorAt(i, clusterColor);
      }
      potLeaves.instanceMatrix.needsUpdate = true;
      if (potLeaves.instanceColor) potLeaves.instanceColor.needsUpdate = true;
      potLeaves.castShadow = true;
      group.add(potLeaves);
    }
  }
  // Stones near the path (emma country), along the banks and up
  // the mountain slope: placements collected here and flushed as
  // four instanced rock variants below, so 68 single-colour
  // polyhedra become 4 draws of mossy, creviced stone. Sizes,
  // spots and colliders are the old ones.
  const rockMat = new THREE.MeshStandardMaterial({
    roughness: 0.96,
    flatShading: true,
    vertexColors: true,
  });
  interface RockPlacement {
    x: number; y: number; z: number;
    sx: number; sy: number; sz: number;
    rx: number; ry: number; rz: number;
    tone: number;
  }
  const rockPlacements: RockPlacement[] = [];
  const rockRand = seededRandom(20261234);
  const rockTones = [0x9d9d92, 0xaaa494, 0x8f9084, 0xb3ab99, 0x99917f, 0x878b80];
  const placeRock = (
    x: number, yOff: number, z: number, r: number, flat: number,
  ): void => {
    if (inCropField(x, z, r)) return; // no rocks in the crop rows
    if (inPaddy(x, z, r) || inPond(x, z, r * 0.5)) return; // nor in the water
    if (distToPaddyChannel(x, z) < 0.9 + r) return; // nor in the channel
    if (distToPolyline(PADDY_DRAIN, x, z) < 0.6 + r) return; // nor in the drain
    rockPlacements.push({
      x,
      y: terrainHeight(x, z) + yOff,
      z,
      sx: r * (0.85 + rockRand() * 0.45),
      sy: r * flat * (0.85 + rockRand() * 0.35),
      sz: r * (0.85 + rockRand() * 0.45),
      rx: (rockRand() - 0.5) * 0.5,
      ry: rockRand() * Math.PI * 2,
      rz: (rockRand() - 0.5) * 0.5,
      tone: rockTones[Math.floor(rockRand() * rockTones.length)] as number,
    });
  };
  for (let i = 0; i < 22; i++) {
    const side = rockRand() < 0.5 ? -1 : 1;
    const sz = -18 + rockRand() * 42;
    const sx = mainPathX(sz) + side * (2.1 + rockRand() * 1.6);
    placeRock(sx, 0.12, sz, 0.22 + rockRand() * 0.3, 0.6);
  }
  // Rocks along the east path and in the east meadow, clear of
  // the 藪 / bamboo grove interiors (v0.8.3).
  for (let i = 0; i < 14; i++) {
    const sx = 24.5 + rockRand() * 22;
    const sz = -14 + rockRand() * 38;
    if (!clearOfPaths(sx, sz, 0.75)) continue;
    if (inBushThicket(sx, sz, 0.4) || inBambooGrove(sx, sz, 0.3)) continue;
    placeRock(sx, 0.12, sz, 0.22 + rockRand() * 0.32, 0.6);
  }
  // Rocks on the east forest floor, with colliders like the
  // mountain forest's, and a few around the pond rim.
  for (let i = 0; i < 16; i++) {
    const rx = 36.5 + rockRand() * 11;
    const rz = -24 + rockRand() * 43;
    if (!inEastForest(rx, rz)) continue;
    const rockR = 0.32 + rockRand() * 0.5;
    if (!clearOfPaths(rx, rz, rockR * 1.3)) continue;
    placeRock(rx, 0.15, rz, rockR, 0.65);
    colliders.push({ x: rx, z: rz, r: rockR * 0.8 });
  }
  for (let i = 0; i < 7; i++) {
    const a = rockRand() * Math.PI * 2;
    const rr = 1.12 + rockRand() * 0.25;
    placeRock(
      POND.cx + Math.cos(a) * POND.rx * rr,
      0.06,
      POND.cz + Math.sin(a) * POND.rz * rr,
      0.16 + rockRand() * 0.2,
      0.6,
    );
  }
  for (let i = 0; i < 26; i++) {
    const side = rockRand();
    let sx: number, sz: number;
    if (side < 0.5) { sx = -21.9 + rockRand() * 0.9; sz = -20 + rockRand() * 52; }
    else { sx = -20 + rockRand() * 66; sz = 33.7 + rockRand() * 0.9; }
    placeRock(sx, 0.05, sz, 0.18 + rockRand() * 0.34, 0.55);
  }
  // Riverbank shingle: hundreds of small flattened pebbles over
  // the bare gravel and along the banks, one InstancedMesh. This
  // is what makes the south bare ground read as 河原の裸地 rather
  // than a beige mat; the painted grain alone was too flat. They
  // sit 2-5cm proud, no colliders, and the ground insects that
  // live there （イボバッタ) pick their way between them.
  {
    const pebbleCount = 1250;
    const pebbles = new THREE.InstancedMesh(
      rockGeometry(7.3, 1, 0),
      new THREE.MeshStandardMaterial({
        roughness: 1,
        flatShading: true,
        vertexColors: true,
      }),
      pebbleCount,
    );
    const pebbleRand = seededRandom(20261224);
    const pebbleTones = [0x9a917c, 0xafa284, 0xc2b69c, 0x948b78, 0xd0c4aa, 0xa3967e];
    for (let i = 0; i < pebbleCount; i++) {
      let pxPos: number, pzPos: number;
      // Shore-slope drop under bank pebbles, so they sit on the
      // sloping sand instead of floating over it (v0.7.5).
      let slopeDrop = 0;
      if (i < 700) {
        // Bare gravel south of the house and east, thinning
        // toward the short-grass edge so the transition stays
        // gradual.
        pxPos = 13.9 + pebbleRand() * 32;
        pzPos = 30.9 + Math.pow(pebbleRand(), 0.72) * 3.0;
      } else if (i < 920) {
        pxPos = -22.3 + pebbleRand() * 1.9;
        pzPos = -18 + pebbleRand() * 50;
        slopeDrop = shoreSlopeY(pxPos - GROUND.x0, pzPos, SHORE_PHASE.west);
      } else {
        pxPos = -19 + pebbleRand() * 64;
        pzPos = 33.3 + pebbleRand() * 2.0;
        slopeDrop = shoreSlopeY(GROUND.z1 - pzPos, pxPos, SHORE_PHASE.south);
      }
      const r = 0.032 + pebbleRand() * 0.062;
      dummy.position.set(
        pxPos,
        terrainHeight(pxPos, pzPos) + slopeDrop + r * 0.32,
        pzPos,
      );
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
  for (let i = 0; i < 30; i++) {
    let rx = -21 + rockRand() * 68;
    const rz = -33 + rockRand() * 13;
    const rockR = 0.35 + rockRand() * 0.55;
    if (!clearOfPaths(rx, rz, rockR * 1.3)) continue;
    placeRock(rx, 0.16, rz, rockR, 0.65);
    colliders.push({ x: rx, z: rz, r: rockR * 0.8 });
  }
  // Flush every collected stone as four rock variants.
  {
    const variants = [1.7, 4.2, 8.9, 13.5].map((seed) =>
      rockGeometry(seed, 2, 1),
    );
    const buckets: RockPlacement[][] = variants.map(() => []);
    rockPlacements.forEach((placement, i) => {
      (buckets[i % variants.length] as RockPlacement[]).push(placement);
    });
    buckets.forEach((bucket, v) => {
      const mesh = new THREE.InstancedMesh(
        variants[v] as THREE.BufferGeometry, rockMat, bucket.length,
      );
      bucket.forEach((placement, i) => {
        dummy.position.set(placement.x, placement.y, placement.z);
        dummy.rotation.set(placement.rx, placement.ry, placement.rz);
        dummy.scale.set(placement.sx, placement.sy, placement.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.setHex(placement.tone);
        color.offsetHSL(0, 0, (rockRand() - 0.5) * 0.05);
        mesh.setColorAt(i, color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
  }
  const logMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    flatShading: true,
    vertexColors: true,
  });
  const logGeometries = [logGeometry(11), logGeometry(23), logGeometry(37)];
  for (let i = 0; i < 9; i++) {
    // Resample until the whole log (1.6m half-length) clears
    // the main and east paths (v0.8.1).
    let lx = 0;
    let lz = 0;
    for (let attempt = 0; attempt < 60; attempt++) {
      lx = -19 + Math.random() * 64;
      lz = -32.5 + Math.random() * 11;
      if (clearOfPaths(lx, lz, 1.95) && !inCropField(lx, lz, 1.95)) break;
    }
    const log = new THREE.Mesh(
      logGeometries[i % logGeometries.length] as THREE.BufferGeometry,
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
  // Fallen logs in the east forest too (v0.8.3), flippable
  // with gloves like the mountain forest's.
  for (let i = 0; i < 4; i++) {
    let lx = 0;
    let lz = 0;
    for (let attempt = 0; attempt < 80; attempt++) {
      lx = 37 + Math.random() * 10.2;
      lz = -23 + Math.random() * 41;
      if (
        inEastForest(lx, lz) &&
        clearOfPaths(lx, lz, 1.95) &&
        !inBushThicket(lx, lz, 1.2) &&
        !inBambooGrove(lx, lz, 1.2)
      ) break;
    }
    const log = new THREE.Mesh(
      logGeometries[i % logGeometries.length] as THREE.BufferGeometry,
      logMat,
    );
    log.position.set(lx, terrainHeight(lx, lz) + 0.24, lz);
    const logAngle = Math.random() * Math.PI;
    log.rotation.set(Math.PI / 2, 0, logAngle);
    log.castShadow = true;
    log.receiveShadow = true;
    group.add(log);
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
    color: "#a3a396",
    roughness: 0.97,
    flatShading: true,
    vertexColors: true,
  });
  const flipStoneGeometries = [2.9, 6.1, 10.4, 15.8].map((seed) =>
    rockGeometry(seed, 2, 1),
  );
  // Burrow mouth: dark throat fading out to dug soil at the rim,
  // vertex-coloured so it reads as a hole, not a brown sticker.
  const burrowGeo = new THREE.CircleGeometry(0.24, 18);
  {
    const pos = burrowGeo.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i)) / 0.24;
      const dark = new THREE.Color("#171008");
      const soil = new THREE.Color("#5a4630");
      const c = dark.lerp(soil, Math.pow(r, 1.6));
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    burrowGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  const burrowMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    vertexColors: true,
  });
  FLIP_STONE_SPOTS.forEach((spot, spotIndex) => {
    const stone = new THREE.Mesh(
      flipStoneGeometries[spotIndex % flipStoneGeometries.length] as THREE.BufferGeometry,
      flipStoneMat,
    );
    stone.position.set(spot.x, terrainHeight(spot.x, spot.z) + 0.16, spot.z);
    // Same footprint and height as the old 0.58-radius polyhedron
    // scaled (1.15, 0.42, 0.95); the rock geometry is unit-sized.
    stone.scale.set(0.667, 0.244, 0.551);
    stone.rotation.y = Math.random() * Math.PI;
    stone.castShadow = true;
    stone.receiveShadow = true;
    group.add(stone);
    const burrow = new THREE.Mesh(burrowGeo, burrowMat);
    burrow.rotation.x = -Math.PI / 2;
    burrow.scale.set(1, 0.78, 1);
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
  });
  // Reeds at the waterline (v0.7.1): clumps of arching blades
  // with a few pale plumes standing out of them — the same
  // blade build as the rice hills, taller and yellower — in
  // patches along both shores, with gaps where the shingle
  // shows. Two instanced draws (blades, plumes) sharing one
  // material and a gentle wind sway in the vertex shader, like
  // the grass. Bases sit below the waterline; no colliders, and
  // every clump is outside the playable bank or across the
  // river, so wading and catching are untouched.
  {
    const rand = seededRandom(20261233);
    const reedClumpGeo = (() => {
      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const blades = 12;
      const segs = 4;
      for (let b = 0; b < blades; b++) {
        const azimuth = (b / blades) * Math.PI * 2 + rand() * 0.8;
        const inner = b < 5;
        const len = inner ? 1.15 + rand() * 0.35 : 0.85 + rand() * 0.4;
        const reach = inner ? 0.08 + rand() * 0.1 : 0.24 + rand() * 0.2;
        const width = 0.032 + rand() * 0.016;
        const cosA = Math.cos(azimuth);
        const sinA = Math.sin(azimuth);
        const base = positions.length / 3;
        for (let sg = 0; sg <= segs; sg++) {
          const t = sg / segs;
          const r = reach * t * t;
          const y = len * (t - 0.3 * t * t * (reach / 0.34));
          const w = width * (1 - t * 0.88);
          const tx = -sinA;
          const tz = cosA;
          positions.push(
            cosA * r - tx * w, y, sinA * r - tz * w,
            cosA * r + tx * w, y, sinA * r + tz * w,
          );
          const shade = 0.5 + t * 0.55;
          colors.push(
            shade * 0.86, shade, shade * 0.66,
            shade * 0.86, shade, shade * 0.66,
          );
        }
        for (let sg = 0; sg < segs; sg++) {
          const a = base + sg * 2;
          indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    })();
    // One plume stem: a lathe profile — thin stem, swelling
    // into the pale feathery head — vertex-coloured by height.
    const reedPlumeGeo = (() => {
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.013, 0),
        new THREE.Vector2(0.011, 0.85),
        new THREE.Vector2(0.02, 1.02),
        new THREE.Vector2(0.042, 1.18),
        new THREE.Vector2(0.036, 1.34),
        new THREE.Vector2(0.008, 1.52),
      ];
      const geo = new THREE.LatheGeometry(pts, 6);
      const pos = geo.getAttribute("position") as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const stem = new THREE.Color("#7a7c46");
      const plume = new THREE.Color("#c9b183");
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const t = Math.min(1, Math.max(0, (pos.getY(i) - 0.95) / 0.22));
        c.copy(stem).lerp(plume, t);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return geo;
    })();
    const reedMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 1,
      flatShading: true,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    // Wind sway shared with the grass clock (updateGrass drives
    // grassTime, which this shader also reads).
    reedMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTime = grassTime;
      shader.vertexShader = `uniform float uGrassTime;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          float reedBend = pow(clamp(position.y / 1.4, 0.0, 1.0), 2.0);
          #ifdef USE_INSTANCING
            float reedPhase = instanceMatrix[3].x * 0.61 + instanceMatrix[3].z * 0.93;
          #else
            float reedPhase = 0.0;
          #endif
          float reedGust = sin(uGrassTime * 1.45 + reedPhase)
            + 0.4 * sin(uGrassTime * 2.7 + reedPhase * 1.6);
          transformed.x += reedGust * 0.03 * reedBend;
          transformed.z += cos(uGrassTime * 1.15 + reedPhase) * 0.02 * reedBend;
        }`,
      );
    };
    reedMat.customProgramCacheKey = () => "reed-wind-sway";

    // Shore lines the clumps root along: [fixed coord, along0,
    // along1, horizontal, meander phase, outward sign]. Near
    // shore first, then far shore. The fixed coord is offset by
    // the shared shore meander when placing, so reed beds and
    // shore rocks track the wandering waterline instead of
    // lining up along the rect (v0.7.5).
    const shores: readonly (readonly [number, number, number, boolean, number, number])[] = [
      // Near-shore reeds stop where the bank starts climbing
      // the mountain slope; further north they would root
      // inside the skirt face.
      [GROUND.x0 - 0.15, -16.5, 36.4, false, SHORE_PHASE.west, -1],
      [GROUND.z1 + 0.15, -23.8, 50.2, true, SHORE_PHASE.south, 1],
      [-29.9, -26, 40, false, 1.3, -1],
      [41.9, -34, 64, true, 2.6, 1],
    ];
    interface ReedSpot { x: number; z: number; s: number; rot: number }
    const spots: ReedSpot[] = [];
    shores.forEach(([edge, a0, a1, horizontal, shorePhase, outward], si) => {
      // Patchiness: clumps only where a slow noise band is high,
      // so reed beds alternate with open shingle.
      const phase = si * 2.37;
      for (let along = a0; along <= a1; along += 0.55) {
        const band =
          Math.sin(along * 0.16 + phase) +
          0.6 * Math.sin(along * 0.47 + phase * 1.9);
        if (band < 0.25) continue;
        const density = Math.min(1, (band - 0.25) / 0.9);
        if (rand() > 0.35 + density * 0.6) continue;
        const jitter = (rand() - 0.5) * 0.9;
        const off =
          outward * shoreMeander(along, shorePhase) * (si < 3 ? 1 : 1.15) +
          (rand() - 0.5) * 1.15;
        spots.push({
          x: horizontal ? along + jitter : edge + off,
          z: horizontal ? edge + off : along + jitter,
          s: 0.8 + rand() * 0.65,
          rot: rand() * Math.PI * 2,
        });
      }
    });
    const reedClumps = new THREE.InstancedMesh(reedClumpGeo, reedMat, spots.length);
    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, -0.44, spot.z);
      dummy.rotation.set((rand() - 0.5) * 0.09, spot.rot, (rand() - 0.5) * 0.09);
      dummy.scale.set(spot.s, spot.s * (0.9 + rand() * 0.35), spot.s);
      dummy.updateMatrix();
      reedClumps.setMatrixAt(i, dummy.matrix);
      color.setHSL(
        0.21 + rand() * 0.045,
        0.34 + rand() * 0.18,
        0.44 + rand() * 0.16,
      );
      reedClumps.setColorAt(i, color);
    });
    reedClumps.instanceMatrix.needsUpdate = true;
    if (reedClumps.instanceColor) reedClumps.instanceColor.needsUpdate = true;
    reedClumps.receiveShadow = true;
    group.add(reedClumps);
    // Plumes on a subset of clumps, a few stems each.
    const plumeSpots = spots.filter(() => rand() < 0.55);
    const plumeCount = plumeSpots.length * 3;
    const reedPlumes = new THREE.InstancedMesh(reedPlumeGeo, reedMat, plumeCount);
    let pi = 0;
    for (const spot of plumeSpots) {
      for (let k = 0; k < 3; k++) {
        dummy.position.set(
          spot.x + (rand() - 0.5) * 0.34,
          -0.44,
          spot.z + (rand() - 0.5) * 0.34,
        );
        dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI, (rand() - 0.5) * 0.16);
        const s = spot.s * (0.85 + rand() * 0.4);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        reedPlumes.setMatrixAt(pi, dummy.matrix);
        color.setHSL(0.11 + rand() * 0.03, 0.3 + rand() * 0.16, 0.52 + rand() * 0.16);
        reedPlumes.setColorAt(pi, color);
        pi++;
      }
    }
    reedPlumes.instanceMatrix.needsUpdate = true;
    if (reedPlumes.instanceColor) reedPlumes.instanceColor.needsUpdate = true;
    group.add(reedPlumes);

    // Shore rocks half in the water along both banks: flattened,
    // uneven, wet-dark at the base by their own shadow side.
    // One instanced draw; all outside the playable bank.
    const rockCount = 130;
    const shoreRocks = new THREE.InstancedMesh(
      rockGeometry(19.6, 1, 0),
      new THREE.MeshStandardMaterial({
        roughness: 0.92,
        flatShading: true,
        vertexColors: true,
      }),
      rockCount,
    );
    const rockTones = [0x8a8578, 0x97907e, 0x7c7668, 0xa39a86, 0x6f6a5e];
    for (let i = 0; i < rockCount; i++) {
      const shoreIndex = Math.floor(rand() * shores.length);
      const [edge, a0, a1, horizontal, shorePhase, outward] =
        shores[shoreIndex] as (typeof shores)[number];
      const along = a0 + rand() * (a1 - a0);
      const off =
        outward * shoreMeander(along, shorePhase) * (shoreIndex < 3 ? 1 : 1.15) +
        (rand() - 0.5) * 1.7;
      const r = 0.14 + Math.pow(rand(), 1.6) * 0.42;
      dummy.position.set(
        horizontal ? along : edge + off,
        -0.4 + r * 0.34,
        horizontal ? edge + off : along,
      );
      dummy.rotation.set(rand() * 0.7, rand() * Math.PI * 2, rand() * 0.7);
      dummy.scale.set(
        r * (0.85 + rand() * 0.7),
        r * (0.5 + rand() * 0.3),
        r * (0.85 + rand() * 0.7),
      );
      dummy.updateMatrix();
      shoreRocks.setMatrixAt(i, dummy.matrix);
      color.setHex(rockTones[Math.floor(rand() * rockTones.length)] as number);
      color.offsetHSL(0, 0, (rand() - 0.5) * 0.05);
      shoreRocks.setColorAt(i, color);
    }
    shoreRocks.instanceMatrix.needsUpdate = true;
    if (shoreRocks.instanceColor) shoreRocks.instanceColor.needsUpdate = true;
    shoreRocks.castShadow = true;
    shoreRocks.receiveShadow = true;
    group.add(shoreRocks);
  }

// Street lamp by the path junction (v0.7.1): a cast-iron
  // style lantern — flared base on a concrete plinth, tapered
  // pole with collar rings, a ribbed glass lantern under a
  // wide cap with a finial. The bulb mesh and point light
  // keep their old positions and the game's night fade.
  const lampGroup = new THREE.Group();
  const lampMetalMat = new THREE.MeshStandardMaterial({
    color: "#37423c",
    roughness: 0.48,
    metalness: 0.55,
  });
  const addLampPart = (
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    mat: THREE.Material = lampMetalMat,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    lampGroup.add(mesh);
    return mesh;
  };
  addLampPart(
    timberGeometry(0.52, 0.16, 0.52, 6.1, "x", 0, [0.6, 0.58, 0.53]),
    0, 0.08, 0,
    0, 0.4, 0,
    new THREE.MeshStandardMaterial({
      roughness: 1,
      flatShading: true,
      vertexColors: true,
    }),
  );
  addLampPart(new THREE.CylinderGeometry(0.13, 0.2, 0.34, 12), 0, 0.3, 0);
  addLampPart(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 12), 0, 0.5, 0);
  addLampPart(new THREE.CylinderGeometry(0.045, 0.07, 2.85, 10), 0, 1.95, 0);
  for (const cy of [0.85, 2.6, 3.32]) {
    addLampPart(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 10), 0, cy, 0);
  }
  // Lantern: bottom cup and finial under the glass, four ribs
  // around it, a wide cap with a rolled rim and a spike.
  addLampPart(new THREE.CylinderGeometry(0.17, 0.07, 0.14, 10), 0, 3.42, 0);
  addLampPart(new THREE.SphereGeometry(0.05, 8, 7), 0, 3.3, 0);
  const lampBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 16, 13),
    new THREE.MeshStandardMaterial({
      color: "#fff3d6",
      emissive: "#ffb84d",
      emissiveIntensity: 0,
      roughness: 0.3,
    }),
  );
  lampBulb.position.y = 3.65;
  lampBulb.scale.set(1, 1.14, 1);
  lampGroup.add(lampBulb);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addLampPart(
      new THREE.BoxGeometry(0.035, 0.52, 0.035),
      Math.cos(a) * 0.215, 3.66, Math.sin(a) * 0.215,
      Math.sin(a) * 0.1, 0, -Math.cos(a) * 0.1,
    );
  }
  addLampPart(new THREE.CylinderGeometry(0.3, 0.34, 0.06, 12), 0, 3.92, 0);
  addLampPart(new THREE.ConeGeometry(0.42, 0.3, 12), 0, 4.08, 0);
  addLampPart(new THREE.SphereGeometry(0.055, 8, 7), 0, 4.27, 0);
  addLampPart(new THREE.ConeGeometry(0.03, 0.16, 8), 0, 4.38, 0);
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
  // The shadow camera follows the player (game.ts aims the sun
  // at them), so it only has to cover what the overhead camera
  // can show plus casters just outside the frame: +-30m at
  // 1536px is the same texel density the old +-40m at 2048px
  // had, with 44% fewer shadow texels to fill every frame and
  // the far side of the satoyama culled out of the shadow pass.
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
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

  // ---- Frame-rate pass (v0.7.6) ----
  // The graphics update left the scene at ~1.8M triangles, and
  // the big instanced sets (grass, crop and bamboo leaves, rice,
  // tree crowns, pebbles...) each span the whole satoyama, so
  // their bounding sphere always intersects the camera: every
  // tuft on the map was vertex-processed every frame, and every
  // shadow caster again in the shadow pass (~0.87M triangles),
  // even with the overhead camera showing a 30m slice. Split
  // each large static InstancedMesh into 10m spatial chunks
  // sharing geometry and material, so frustum culling (camera
  // and shadow camera alike) drops the far side of the map.
  // Instances, colours and flags are copied verbatim, so the
  // picture is unchanged; only the draw-call count grows (by
  // roughly two hundred small calls, far cheaper than the
  // million off-screen triangles they replace). Meshes whose
  // matrices are rewritten after build (susuki growth) opt out
  // with userData.keepWhole.
  group.updateMatrixWorld(true);
  {
    const CELL = 10;
    const targets: THREE.InstancedMesh[] = [];
    group.traverse((obj) => {
      if (!(obj instanceof THREE.InstancedMesh)) return;
      if (obj.userData.keepWhole) return;
      const geo = obj.geometry;
      const geoTris =
        (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
      if (obj.count >= 160 && geoTris * obj.count >= 5000) targets.push(obj);
    });
    const m = new THREE.Matrix4();
    const world = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (const mesh of targets) {
      const parent = mesh.parent;
      if (!parent) continue;
      const parentInv = new THREE.Matrix4()
        .copy(parent.matrixWorld)
        .invert();
      const buckets = new Map<string, number[]>();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        world.multiplyMatrices(mesh.matrixWorld, m);
        pos.setFromMatrixPosition(world);
        const key = `${Math.floor(pos.x / CELL)},${Math.floor(pos.z / CELL)}`;
        const bucket = buckets.get(key);
        if (bucket) bucket.push(i);
        else buckets.set(key, [i]);
      }
      if (buckets.size <= 1) continue; // already local; culling works
      const chunks: THREE.InstancedMesh[] = [];
      const color = new THREE.Color();
      for (const indices of buckets.values()) {
        const chunk = new THREE.InstancedMesh(
          mesh.geometry,
          mesh.material,
          indices.length,
        );
        indices.forEach((src, dst) => {
          mesh.getMatrixAt(src, m);
          world.multiplyMatrices(mesh.matrixWorld, m);
          chunk.setMatrixAt(dst, m.multiplyMatrices(parentInv, world));
          if (mesh.instanceColor) {
            mesh.getColorAt(src, color);
            chunk.setColorAt(dst, color);
          }
        });
        chunk.instanceMatrix.needsUpdate = true;
        if (chunk.instanceColor) chunk.instanceColor.needsUpdate = true;
        chunk.castShadow = mesh.castShadow;
        chunk.receiveShadow = mesh.receiveShadow;
        chunk.renderOrder = mesh.renderOrder;
        chunk.visible = mesh.visible;
        chunk.name = mesh.name;
        chunk.computeBoundingSphere();
        parent.add(chunk);
        chunks.push(chunk);
      }
      parent.remove(mesh);
      // Keep the returned grass list pointing at live meshes.
      const gi = grass.indexOf(mesh);
      if (gi >= 0) grass.splice(gi, 1, ...chunks);
    }
  }
  // Everything left in the world group is static scenery except
  // the flip stones/logs (their own position animates) — tree
  // shake moves a parent group, which still propagates to
  // frozen children. Freezing matrixAutoUpdate skips recomposing
  // ~700 local matrices a frame for no visual change.
  {
    const animated = new Set<THREE.Object3D>([
      ...flipStones.map((s) => s.mesh),
      ...flipLogs.map((l) => l.mesh),
    ]);
    group.updateMatrixWorld(true);
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !animated.has(obj)) {
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      }
    });
  }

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
      leaves: [
        dioramaLeafMat, hedgeTrimMat, broadleafLeafMat, kudzuLeafMat,
        cropLeafMat, bambooLeafMat, riceLeafMat,
      ],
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
  // Called for every insect every frame; most are far away with
  // a steady opacity (0, hidden), so skip the traverse unless
  // the value actually moved.
  const applied = model.userData.appliedOpacity as number | undefined;
  if (applied !== undefined && Math.abs(applied - opacity) < 0.001) return;
  model.userData.appliedOpacity = opacity;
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
