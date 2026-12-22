// Tool / points definitions. Pure data only (no assets): the UI reads
// prices and swing parameters, and the localStorage save layer
// (save.ts) validates purchases and awards points from the same table.
//
// Design rule (2026-12-17): a better tool never makes the catch
// itself easier — it widens where you can search. The hand must
// get closer than most species' flee radius, so sneaking matters;
// the net is the familiar sweep; the long net reaches high on the
// trunk and into the canopy, but its swing is slow enough that a
// wary insect gets its chance to bolt.

export type ToolId = "hand" | "net" | "longnet";

export interface ToolDef {
  id: ToolId;
  /** Tier order: hand 0, net 1, longnet 2. Owned = highest tier bought. */
  tier: number;
  name: string;
  /** Points to buy; 0 for the hand you start with. */
  price: number;
  /** Horizontal catch range in meters. */
  reach: number;
  /** Closest horizontal distance the tool can take, meters. Only
   *  the long net has one: its hoop sweeps well out from the body,
   *  so an insect right at your feet is inside the shaft, not the
   *  net — step back, or switch to the plain net / hand. */
  minReach: number;
  /** Half-angle of the forward catch cone, radians. */
  cone: number;
  /** Highest perch (meters above ground) this tool can take. */
  maxHeight: number;
  /** Seconds for one swing / grab. */
  swingDur: number;
  /** Seconds before the next swing can start. */
  cooldown: number;
  /** Fraction of the swing at which the catch resolves. */
  resolveAt: number;
  /** Extra startle range on a miss, meters (a hand thrashing in the
   *  grass scares more than a net passing over it). */
  startleBonus: number;
  /** Chance a nearby insect bolts after a missed swing. */
  startleChance: number;
  /** Catch button label. */
  actionLabel: string;
  /** Shop description: what it opens up, and its trade-off. */
  description: string;
}

export const TOOL_DEFS: Record<ToolId, ToolDef> = {
  hand: {
    id: "hand",
    tier: 0,
    name: "手",
    price: 0,
    reach: 1.15,
    minReach: 0,
    cone: 0.45,
    maxHeight: 1.15,
    swingDur: 0.45,
    cooldown: 0.6,
    resolveAt: 0.45,
    startleBonus: 0.7,
    startleChance: 1,
    actionLabel: "手で捕る",
    description:
      "最初は素手です。かなり近づかないと届かず、逃げられやすいので、そっと歩いて寄りましょう。低い草地や地面のコオロギ、葉の上のオンブバッタあたりが狙い目です。",
  },
  net: {
    id: "net",
    tier: 1,
    name: "網",
    price: 300,
    reach: 2.05,
    minReach: 0.85,
    cone: 0.8,
    maxHeight: 1.6,
    swingDur: 0.78,
    cooldown: 0.92,
    resolveAt: 0.5,
    startleBonus: 0,
    startleChance: 1,
    actionLabel: "網を振る",
    description:
      "普通の虫取り網です。少し離れたところから薙ぎ払えて、茂みや低い枝、幹の下の方まで届きます。高いところのセミや木の上の声には届きません。",
  },
  longnet: {
    id: "longnet",
    tier: 2,
    name: "長網",
    price: 2250,
    reach: 2.35,
    minReach: 1.35,
    cone: 0.8,
    maxHeight: 2.9,
    swingDur: 1.18,
    cooldown: 1.4,
    resolveAt: 0.55,
    startleBonus: 0.2,
    startleChance: 1,
    actionLabel: "長網を振る",
    description:
      "柄の長い網です。幹の高いところのツクツクボウシや、木の上で鳴く種にも届くようになります。その代わり振りが遅く、警戒心の強い虫には逃げられることがあります。輪が遠くを通るので、近すぎる虫は捕れません。少し下がって振るか、低い虫には普通の網を使いましょう。",
  },
};

export const TOOL_ORDER: ToolId[] = ["hand", "net", "longnet"];

/** The next tool to buy after `owned`, or null when fully equipped. */
export function nextTool(owned: ToolId): ToolDef | null {
  const next = TOOL_ORDER[TOOL_DEFS[owned].tier + 1];
  return next ? TOOL_DEFS[next] : null;
}

/**
 * Base points per species, by how scarce / hard to catch it is:
 * abundant and sluggish species are worth little （オンブバッタ 8),
 * the wild-scarce スズムシ・マツムシ and the far-flushing
 * トノサマバッタ the most. Since v0.3.0 points are paid when the
 * cage is sold at home, not on capture, and the multipliers below
 * make first records the income: repeats pay almost nothing.
 * A novelty bonus is consumed only when sold; if its carrier is
 * eaten, released or swapped out, the next catch earns it again.
 */
export const SPECIES_POINTS: Record<string, number> = {
  kirigirisu: 24,
  kutsuwamushi: 24,
  himegisu: 14,
  hatake: 18,
  hayashi: 24,
  sasakiri: 14,
  yabukiri: 24,
  sesuji: 18,
  kusakiri: 24,
  hoshi: 14,
  tsuyumushi: 18,
  heriguro: 24,
  matsumushi: 40,
  aomatsu: 14,
  suzumushi: 40,
  emma: 12,
  kantan: 18,
  mitsukado: 12,
  tsuzure: 20,
  kuma: 18,
  shoryo: 14,
  kanetataki: 18,
  kusahibari: 18,
  shibasuzu: 18,
  moriokame: 24,
  usuiro: 18,
  kuchinaga: 24,
  aburazemi: 18,
  minmin: 22,
  higurashi: 22,
  tsukutsuku: 32,
  niinii: 14,
  kumazemi: 14,
  tonosama: 36,
  kuruma: 20,
  kobane: 12,
  onbu: 8,
  ibo: 20,
  hishi: 10,
  tsuchi: 24,
};

/** Sale multiplier for the first record of a species. */
export const NEW_SPECIES_MULTIPLIER = 5;
/** Sale multiplier for a new morph of an already-recorded species. */
export const NEW_MORPH_MULTIPLIER = 3;
/** Sale multiplier for a rare morph （長翅型・黒化型） whose bonus
 *  has not been sold yet. */
export const RARE_MORPH_MULTIPLIER = 5;
