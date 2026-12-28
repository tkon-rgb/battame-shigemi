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
  /** Farthest horizontal distance the tool can take, meters.
   *  For the nets this is the hoop-centre distance plus the rim
   *  radius, so the band matches where the hoop actually passes
   *  (see the measured centres on the net definitions). */
  reach: number;
  /** Closest horizontal distance the tool can take, meters: the
   *  hoop-centre distance minus the rim radius. Inside it the
   *  hoop sweeps past the insect — step back, or switch to a
   *  shorter tool. */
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
      "かなり近づかないと届かない。そっと寄ろう。狙い目は低い草地のコオロギや葉の上のオンブバッタ。",
  },
  net: {
    id: "net",
    tier: 1,
    name: "網",
    price: 300,
    // Hoop centre crosses the front at ~1.8m (measured from the
    // swing pose); the band is centre ±0.3m (rim radius 0.27m).
    // The old 0.85-2.05m band sat inside the hoop's path, so an
    // insect the hoop visibly touched was missed while a nearer
    // one the hoop overshot was caught (2026-12-23 report).
    reach: 2.1,
    minReach: 1.5,
    cone: 0.55,
    maxHeight: 1.6,
    swingDur: 0.78,
    cooldown: 0.92,
    resolveAt: 0.5,
    startleBonus: 0,
    startleChance: 1,
    actionLabel: "網を振る",
    description:
      "少し離れて薙ぎ払える。茂みや低い枝、幹の下の方まで。高いところには届かない。",
  },
  longnet: {
    id: "longnet",
    tier: 2,
    name: "長網",
    price: 2250,
    // Hoop centre crosses the front at ~2.6m on the extended
    // shaft; band is centre ±0.3m. The old 1.35-2.35m band lay
    // entirely inside the hoop's path (2026-12-23 report).
    reach: 2.9,
    minReach: 2.3,
    cone: 0.55,
    maxHeight: 2.9,
    swingDur: 1.18,
    cooldown: 1.4,
    resolveAt: 0.55,
    startleBonus: 0.2,
    startleChance: 1,
    actionLabel: "長網を振る",
    description:
      "幹の高いところや木の上にも届く。振りは遅く、近すぎる虫は捕れない。",
  },
};

export const TOOL_ORDER: ToolId[] = ["hand", "net", "longnet"];

/** Always-on purchases: exploration gear, extra cage space and the
 *  field guides. Unlike hand/net/longnet they are never equipped
 *  or swapped; owning one simply opens what it opens. */
export type ItemId =
  | "guideBasic"
  | "gloves"
  | "boots"
  | "bushwear"
  | "cage2"
  | "headlamp"
  | "cageExpand"
  | "guideAdvanced";

export interface ItemDef {
  id: ItemId;
  name: string;
  price: number;
  description: string;
  /** Item that must be owned first, if any. */
  requires?: ItemId;
}

export const ITEM_DEFS: Record<ItemId, ItemDef> = {
  guideBasic: {
    id: "guideBasic",
    name: "フィールドガイド入門",
    price: 400,
    description: "未記録種の季節と時間帯が図鑑で見える。",
  },
  gloves: {
    id: "gloves",
    name: "手袋",
    price: 500,
    description: "石と倒木をめくれる。",
  },
  boots: {
    id: "boots",
    name: "長靴",
    price: 500,
    description: "水田と川辺、藪の中の池に入れる。",
  },
  bushwear: {
    id: "bushwear",
    name: "藪漕ぎウェア",
    price: 500,
    description: "東の藪の中に入れる。視界は遮られるので、声が頼り。",
  },
  cage2: {
    id: "cage2",
    name: "虫かご2個目",
    price: 500,
    description: "カゴが2個になる。分けて入れられる。",
  },
  headlamp: {
    id: "headlamp",
    name: "ヘッドライト",
    price: 750,
    description: "夜、足元と前方を照らす。",
  },
  cageExpand: {
    id: "cageExpand",
    name: "虫かご拡張",
    price: 900,
    description: "各カゴが10匹まで入る。",
  },
  guideAdvanced: {
    id: "guideAdvanced",
    name: "フィールドガイド上級",
    price: 1050,
    description: "未記録種の生息地と鳴き声が図鑑で分かる。",
    requires: "guideBasic",
  },
};

export const ITEM_ORDER: ItemId[] = [
  "guideBasic",
  "gloves",
  "boots",
  "bushwear",
  "cage2",
  "headlamp",
  "cageExpand",
  "guideAdvanced",
];

/** The next tool to buy after `owned`, or null when fully equipped. */
export function nextTool(owned: ToolId): ToolDef | null {
  const next = TOOL_ORDER[TOOL_DEFS[owned].tier + 1];
  return next ? TOOL_DEFS[next] : null;
}

/**
 * Base points per species, by how scarce / hard to catch it is:
 * abundant and sluggish species are worth little （オンブバッタ 8),
 * the wild-scarce スズムシ・マツムシ and the far-flushing
 * トノサマバッタ the most. Points are paid when the cage is
 * recorded at home, not on capture, and the multipliers below
 * make first records the income: repeats pay almost nothing.
 * A novelty bonus is consumed only when recorded; if its carrier is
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

/** Record multiplier for the first record of a species. */
export const NEW_SPECIES_MULTIPLIER = 5;
/** Record multiplier for a new morph of an already-recorded species. */
export const NEW_MORPH_MULTIPLIER = 3;
/** Sale multiplier for a rare morph （長翅型・黒化型） whose bonus
 *  has not been recorded yet. */
export const RARE_MORPH_MULTIPLIER = 5;
