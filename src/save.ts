// Browser-local save data for the static (GitHub Pages) build.
//
// This replaces the Muse Space server actions one-for-one: the same
// captures, morphs, points, owned/equipped tools and season date are
// kept, with the same point awards and purchase rules, but everything
// lives in a single localStorage entry on the player's own device.
// Nothing is sent anywhere. A different browser or device therefore
// has its own separate save, and clearing site data deletes it.

import {
  NEW_MORPH_MULTIPLIER,
  NEW_SPECIES_MULTIPLIER,
  RARE_MORPH_MULTIPLIER,
  SPECIES_POINTS,
  TOOL_DEFS,
  nextTool,
  type ToolId,
} from "./tools";
import type { MorphId, SpeciesId } from "./species";

export const SAVE_KEY = "battame-shigemi:save:v1";

/** Season window the game plays in: Jul 20 to Nov 10. A new save
 *  (and a reset) starts on the first morning of the season. */
export const DEFAULT_DAY = 201; // Jul 20
export const DEFAULT_CLOCK_MIN = 360; // 6:00

export interface Capture {
  id: number;
  speciesId: SpeciesId;
  sizeMm: number;
  sex: "male" | "female";
  morph: MorphId | null;
  habitat: string;
  gameTime: string;
  caughtAt: string;
  /** In the zukan only once recorded at home (v0.3.7). Captures
   *  from older saves have no flag and count as recorded: they
   *  entered the zukan at capture time under the old rule. */
  recorded: boolean;
}

export interface Wallet {
  points: number;
  ownedTool: ToolId;
  equippedTool: ToolId;
  /** True only on the read that created the wallet for a save that
   *  already had captures: the player starts with the net and a
   *  points grant instead of being sent back to bare hands. */
  justGranted: boolean;
  grantPoints: number;
}

interface StoredWallet {
  points: number;
  ownedTool: ToolId;
  equippedTool: ToolId;
}

/** One insect riding in the cage, with its record points fixed at
 *  capture time. The novelty flags mark a bonus claim (first
 *  record / new morph / rare morph): the claim is only consumed
 *  when an insect carrying it is actually recorded at home, so an eaten,
 *  released or swapped-out bonus carrier leaves the bonus for
 *  the next catch of that species / morph (v0.3.2). */
export interface CageItem {
  captureId: number;
  speciesId: SpeciesId;
  sizeMm: number;
  sex: "male" | "female";
  morph: MorphId | null;
  recordPoints: number;
  isNewSpecies: boolean;
  isNewMorph: boolean;
  isRareMorph: boolean;
}

export const CAGE_CAPACITY = 5;

/** A cage-mate that was eaten, kept until the player next opens
 *  the cage panel, where it is shown once and then cleared.
 *  Nothing surfaces it before that (no badge, no warning). */
export interface EatenNotice {
  captureId: number;
  speciesId: SpeciesId;
}

/** Carnivorous-leaning katydids in the cage eat smaller
 *  cage-mates over time. Herbivorous tettigoniids (tsuyumushi,
 *  sesuji, heriguro, aomatsu, kusakiri) never do.
 *  No warning is shown beforehand; the loss is reported when
 *  the cage panel is next opened (2026-12-22 design decision,
 *  display added the same night). */
const CARNIVORE_IDS: ReadonlySet<string> = new Set([
  "kirigirisu",
  "himegisu",
  "hatake",
  "hayashi",
  "sasakiri",
  "yabukiri",
  "hoshi",
  "kutsuwamushi",
]);

/** Cicadas are never eaten (too big / not prey in this game). */
const CICADA_IDS: ReadonlySet<string> = new Set([
  "aburazemi",
  "minmin",
  "higurashi",
  "tsukutsuku",
  "niinii",
  "kumazemi",
]);

interface StoredSave {
  version: 1;
  captures: Capture[];
  /** Null until first read, so the existing-records grant can apply. */
  wallet: StoredWallet | null;
  dayOfYear: number | null;
  /** Time of day in minutes; absent in pre-v0.3.3 saves. */
  clockMin: number | null;
  /** Debug mode: pick month/time on the outing screen instead of
   *  continuing from the saved date and time. Default off. */
  debugMode: boolean;
  nextCaptureId: number;
  /** Cage contents; absent in pre-v0.3.0 saves. */
  cage: CageItem[];
  /** Eaten cage-mates not yet shown in the cage panel;
   *  absent in pre-v0.3.1 saves. */
  eaten: EatenNotice[];
  /** Species whose first-record bonus has been consumed by
   *  recording at home. Absent in pre-v0.3.2 saves (where it was
   *  called soldSpecies); parseSave then derives it from the
   *  capture records so old bonuses are not paid twice. */
  bonusSpecies: SpeciesId[];
  /** Morphs whose new/rare-morph bonus has been consumed, as
   *  `${speciesId}:${morph}` keys. Same migration as above. */
  bonusMorphs: string[];
}

/** The slice of the Web Storage API this module needs (testable). */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function freshSave(): StoredSave {
  return {
    version: 1,
    captures: [],
    wallet: null,
    dayOfYear: null,
    clockMin: null,
    debugMode: false,
    nextCaptureId: 1,
    cage: [],
    eaten: [],
    bonusSpecies: [],
    bonusMorphs: [],
  };
}

const TOOL_IDS: ToolId[] = ["hand", "net", "longnet"];
const MORPH_IDS: MorphId[] = ["green", "brown", "longwing", "melanic", "normal"];

function isToolId(value: unknown): value is ToolId {
  return typeof value === "string" && TOOL_IDS.includes(value as ToolId);
}

function isCapture(value: unknown): value is Capture {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "number" &&
    typeof c.speciesId === "string" &&
    typeof c.sizeMm === "number" &&
    (c.sex === "male" || c.sex === "female") &&
    (c.morph === null ||
      (typeof c.morph === "string" &&
        MORPH_IDS.includes(c.morph as MorphId))) &&
    typeof c.habitat === "string" &&
    typeof c.gameTime === "string" &&
    typeof c.caughtAt === "string" &&
    (c.recorded === undefined || typeof c.recorded === "boolean")
  );
}

function isCageItem(value: unknown): value is CageItem {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.captureId === "number" &&
    typeof c.speciesId === "string" &&
    typeof c.sizeMm === "number" &&
    (c.sex === "male" || c.sex === "female") &&
    (c.morph === null ||
      (typeof c.morph === "string" &&
        MORPH_IDS.includes(c.morph as MorphId))) &&
    (typeof c.recordPoints === "number" ||
      typeof c.sellPoints === "number") &&
    typeof c.isNewSpecies === "boolean" &&
    typeof c.isNewMorph === "boolean" &&
    typeof c.isRareMorph === "boolean"
  );
}

function isEatenNotice(value: unknown): value is EatenNotice {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return typeof c.captureId === "number" && typeof c.speciesId === "string";
}

function morphKey(speciesId: SpeciesId, morph: MorphId): string {
  return `${speciesId}:${morph}`;
}

/** Whether a cage item carries an unconsumed bonus claim. At most
 *  one bonus-priced insect per species rides in the cage: while
 *  one is in there, further catches of that species are repeats. */
function hasBonusClaim(item: CageItem): boolean {
  return item.isNewSpecies || item.isNewMorph || item.isRareMorph;
}

/** Parse a stored save, tolerating missing or damaged fields. */
function parseSave(raw: string | null): StoredSave {
  if (!raw) return freshSave();
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSave>;
    const captures: Capture[] = Array.isArray(parsed.captures)
      ? parsed.captures
          .filter(isCapture)
          .map((c) => ({ ...c, recorded: c.recorded ?? true }))
      : [];
    const wallet =
      parsed.wallet &&
      typeof parsed.wallet.points === "number" &&
      isToolId(parsed.wallet.ownedTool) &&
      isToolId(parsed.wallet.equippedTool)
        ? {
            points: parsed.wallet.points,
            ownedTool: parsed.wallet.ownedTool,
            equippedTool: parsed.wallet.equippedTool,
          }
        : null;
    const dayOfYear =
      typeof parsed.dayOfYear === "number" &&
      parsed.dayOfYear >= 190 &&
      parsed.dayOfYear <= 335
        ? Math.trunc(parsed.dayOfYear)
        : null;
    const clockMin =
      typeof parsed.clockMin === "number" &&
      parsed.clockMin >= 0 &&
      parsed.clockMin < 1440
        ? Math.floor(parsed.clockMin)
        : null;
    const debugMode = parsed.debugMode === true;
    const maxId = captures.reduce((max, c) => Math.max(max, c.id), 0);
    const nextCaptureId =
      typeof parsed.nextCaptureId === "number" &&
      parsed.nextCaptureId > maxId
        ? Math.trunc(parsed.nextCaptureId)
        : maxId + 1;
    const cage: CageItem[] = Array.isArray(parsed.cage)
      ? parsed.cage
          .filter(isCageItem)
          .slice(0, CAGE_CAPACITY)
          .map((item) => {
            // Pre-v0.3.7 cage items carry sellPoints instead.
            const legacy = item as CageItem & { sellPoints?: number };
            const { sellPoints: _legacy, ...rest } = legacy;
            return {
              ...rest,
              recordPoints: item.recordPoints ?? legacy.sellPoints ?? 0,
            };
          })
      : [];
    const eaten = Array.isArray(parsed.eaten)
      ? parsed.eaten.filter(isEatenNotice)
      : [];
    // Pre-v0.3.2 saves have no bonus registry. Their captures were
    // already paid (pre-v0.3.0) or judged novel at capture time,
    // so treat every recorded species/morph as consumed — except a
    // bonus claim still riding in the cage, which stays pending
    // and carries over if that insect is eaten or released.
    const pendingSpecies = new Set(
      cage.filter((c) => c.isNewSpecies).map((c) => c.speciesId),
    );
    const pendingMorphs = new Set(
      cage
        .filter((c) => hasBonusClaim(c) && c.morph != null)
        .map((c) => morphKey(c.speciesId, c.morph as MorphId)),
    );
    const legacy = parsed as Partial<StoredSave> & {
      soldSpecies?: unknown;
      soldMorphs?: unknown;
    };
    const bonusSpecies = Array.isArray(parsed.bonusSpecies)
      ? parsed.bonusSpecies.filter(
          (v): v is SpeciesId => typeof v === "string",
        )
      : Array.isArray(legacy.soldSpecies)
        ? legacy.soldSpecies.filter(
            (v): v is SpeciesId => typeof v === "string",
          )
        : [
            ...new Set(
              captures
                .map((c) => c.speciesId)
                .filter((id) => !pendingSpecies.has(id)),
            ),
          ];
    const bonusMorphs = Array.isArray(parsed.bonusMorphs)
      ? parsed.bonusMorphs.filter((v): v is string => typeof v === "string")
      : Array.isArray(legacy.soldMorphs)
        ? legacy.soldMorphs.filter(
            (v): v is string => typeof v === "string",
          )
        : [
            ...new Set(
              captures
                .filter((c) => c.morph != null)
                .map((c) => morphKey(c.speciesId, c.morph as MorphId))
                .filter((key) => !pendingMorphs.has(key)),
            ),
          ];
    return {
      version: 1,
      captures,
      wallet,
      dayOfYear,
      clockMin,
      debugMode,
      nextCaptureId,
      cage,
      eaten,
      bonusSpecies,
      bonusMorphs,
    };
  } catch {
    // A damaged entry cannot be recovered; start fresh rather than
    // leaving the game unplayable. The next write replaces it.
    return freshSave();
  }
}

function walletView(
  row: StoredWallet,
  justGranted = false,
  grantPoints = 0,
): Wallet {
  return { ...row, justGranted, grantPoints };
}

export interface SaveStore {
  recordCapture(args: {
    speciesId: SpeciesId;
    sizeMm: number;
    sex: "male" | "female";
    morph: MorphId | null;
    habitat: string;
    gameTime: string;
  }): {
    capture: Capture;
    /** Current cage, unchanged: the catch only enters it if the
     *  player chooses カゴに入れる on the catch card. */
    cage: CageItem[];
    /** The would-be cage item, price fixed at capture time. */
    cageItem: CageItem;
    points: {
      /** Fixed at capture; paid when recorded at home. */
      recordPoints: number;
      isNewSpecies: boolean;
      isNewMorph: boolean;
      isRareMorph: boolean;
    };
  };
  getCage(): { cage: CageItem[]; capacity: number };
  /** Put a caught insect into the cage. When the cage is full,
   *  replaceCaptureId names the cage-mate to release in exchange;
   *  without it a full cage throws. */
  addToCage(args: {
    item: CageItem;
    replaceCaptureId?: number;
  }): { cage: CageItem[] };
  /** Eaten cage-mates since the panel was last opened; reading
   *  clears them, so each loss is shown exactly once. */
  consumeEatenNotices(): { eaten: EatenNotice[] };
  releaseCageItem(args: { captureId: number }): { cage: CageItem[] };
  /** Record the whole cage at home: zukan entries and points. */
  recordCage(): {
    recorded: { speciesId: SpeciesId; count: number; points: number }[];
    total: number;
    wallet: Wallet;
    cage: CageItem[];
  };
  /** One predation roll inside the cage. Returns the cage as it
   *  now stands; the caller must not surface the loss — it is
   *  recorded and shown when the cage panel is next opened. */
  tickCagePredation(args?: { random?: () => number }): { cage: CageItem[] };
  /** Zukan records only: captures recorded at home. Unrecorded
   *  catches (released, eaten, still in the cage) are not listed. */
  listCaptures(args: { limit: number }): { captures: Capture[] };
  getWallet(): { wallet: Wallet };
  buyTool(args: { tool: "net" | "longnet" }): { wallet: Wallet };
  equipTool(args: { tool: ToolId }): { wallet: Wallet };
  getProgress(): { dayOfYear: number; clockMin: number; debugMode: boolean };
  setProgress(args: {
    dayOfYear?: number;
    clockMin?: number;
    debugMode?: boolean;
  }): { dayOfYear: number; clockMin: number; debugMode: boolean };
  resetSave(): {
    dayOfYear: number;
    clockMin: number;
    debugMode: boolean;
    wallet: Wallet;
  };
}

/**
 * Create the save store over a storage backend. Every operation
 * re-reads the stored JSON, so a second tab's writes are not silently
 * overwritten by a stale in-memory copy.
 */
export function createSaveStore(storage: SaveStorage): SaveStore {
  function load(): StoredSave {
    return parseSave(storage.getItem(SAVE_KEY));
  }

  function persist(save: StoredSave): void {
    storage.setItem(SAVE_KEY, JSON.stringify(save));
  }

  /**
   * The wallet, created on first use. A save with existing captures
   * (e.g. records present before a wallet existed) starts owning the
   * net, plus points scaled to its records toward the long net; a
   * fresh save starts bare-handed with 0 points. After a reset the
   * captures are gone too, so the next read is a fresh start.
   * Mutates `save` in place; the caller persists.
   */
  function ensureWallet(save: StoredSave): {
    row: StoredWallet;
    justGranted: boolean;
    grantPoints: number;
  } {
    if (save.wallet) {
      return { row: save.wallet, justGranted: false, grantPoints: 0 };
    }
    const distinct = new Set(save.captures.map((c) => c.speciesId)).size;
    const hasRecords = save.captures.length > 0;
    const grantPoints = hasRecords
      ? Math.min(250, distinct * 12 + save.captures.length * 2)
      : 0;
    save.wallet = {
      points: grantPoints,
      ownedTool: hasRecords ? "net" : "hand",
      equippedTool: hasRecords ? "net" : "hand",
    };
    return { row: save.wallet, justGranted: hasRecords, grantPoints };
  }

  return {
    recordCapture(args) {
      const save = load();
      ensureWallet(save);
      // The record points are fixed now, but a novelty bonus is
      // only consumed when an insect carrying it is actually
      // recorded at home: novelty is judged against what has been
      // recorded (plus a bonus carrier already in the cage), not
      // against past catches. An eaten/released/swapped-out bonus
      // carrier therefore leaves the bonus for the next catch.
      // The repeat count (incl. the every-tenth bonus) still
      // follows capture numbers.
      const prior = save.captures.filter(
        (c) => c.speciesId === args.speciesId,
      );
      const bonusInCage = save.cage.some(
        (c) => c.speciesId === args.speciesId && hasBonusClaim(c),
      );
      const isNewSpecies =
        !bonusInCage && !save.bonusSpecies.includes(args.speciesId);
      const morphUnrecorded =
        args.morph != null &&
        !save.bonusMorphs.includes(morphKey(args.speciesId, args.morph));
      const isNewMorph = !bonusInCage && morphUnrecorded;
      const isRareMorph =
        isNewMorph &&
        (args.morph === "longwing" || args.morph === "melanic");
      const base = SPECIES_POINTS[args.speciesId] ?? 10;
      const catchNumber = prior.length + 1;
      const recordPoints = isNewSpecies
        ? base * NEW_SPECIES_MULTIPLIER
        : isRareMorph
          ? base * RARE_MORPH_MULTIPLIER
          : isNewMorph
            ? base * NEW_MORPH_MULTIPLIER
            : catchNumber % 10 === 0
              ? base
              : base >= 18
                ? 2
                : 1;
      const capture: Capture = {
        id: save.nextCaptureId,
        speciesId: args.speciesId,
        sizeMm: args.sizeMm,
        sex: args.sex,
        morph: args.morph,
        habitat: args.habitat,
        gameTime: args.gameTime,
        caughtAt: new Date().toISOString(),
        // Not in the zukan yet: that happens when it is recorded
        // at home. Released or eaten, it never gets there.
        recorded: false,
      };
      save.nextCaptureId += 1;
      save.captures.push(capture);
      // The catch is kept for counting (every-tenth bonus) either
      // way; the insect itself only enters the cage if the player
      // picks カゴに入れる (or 入れ替える when full) on the card.
      const cageItem: CageItem = {
        captureId: capture.id,
        speciesId: args.speciesId,
        sizeMm: args.sizeMm,
        sex: args.sex,
        morph: args.morph,
        recordPoints,
        isNewSpecies,
        isNewMorph,
        isRareMorph,
      };
      persist(save);
      return {
        capture,
        cage: [...save.cage],
        cageItem,
        points: { recordPoints, isNewSpecies, isNewMorph, isRareMorph },
      };
    },

    getCage() {
      return { cage: [...load().cage], capacity: CAGE_CAPACITY };
    },

    addToCage(args) {
      const save = load();
      if (!isCageItem(args.item)) {
        throw new Error("かごに入れられませんでした");
      }
      if (save.cage.some((c) => c.captureId === args.item.captureId)) {
        return { cage: [...save.cage] };
      }
      if (save.cage.length >= CAGE_CAPACITY) {
        const replaced = save.cage.some(
          (c) => c.captureId === args.replaceCaptureId,
        );
        if (!replaced) {
          throw new Error(
            "かごがいっぱい",
          );
        }
        save.cage = save.cage.filter(
          (c) => c.captureId !== args.replaceCaptureId,
        );
      }
      save.cage.push({ ...args.item });
      persist(save);
      return { cage: [...save.cage] };
    },

    consumeEatenNotices() {
      const save = load();
      const eaten = save.eaten;
      if (eaten.length > 0) {
        save.eaten = [];
        persist(save);
      }
      return { eaten };
    },

    releaseCageItem(args) {
      const save = load();
      save.cage = save.cage.filter((c) => c.captureId !== args.captureId);
      persist(save);
      return { cage: [...save.cage] };
    },

    recordCage() {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const bySpecies = new Map<
        SpeciesId,
        { speciesId: SpeciesId; count: number; points: number }
      >();
      let total = 0;
      for (const item of save.cage) {
        total += item.recordPoints;
        const row = bySpecies.get(item.speciesId) ?? {
          speciesId: item.speciesId,
          count: 0,
          points: 0,
        };
        row.count += 1;
        row.points += item.recordPoints;
        bySpecies.set(item.speciesId, row);
      }
      // Recording at home is what consumes a bonus claim, and it
      // is also what puts the insect in the zukan. A first-record
      // carrier consumes its species (and its morph, so the same
      // morph does not pay again); a morph-bonus carrier consumes
      // only its morph. Repeat-priced insects consume nothing, so
      // a bonus whose carrier was eaten/released stays pending.
      const cageIds = new Set(save.cage.map((c) => c.captureId));
      for (const capture of save.captures) {
        if (cageIds.has(capture.id)) capture.recorded = true;
      }
      for (const item of save.cage) {
        if (item.isNewSpecies) {
          if (!save.bonusSpecies.includes(item.speciesId)) {
            save.bonusSpecies.push(item.speciesId);
          }
          if (item.morph != null) {
            const key = morphKey(item.speciesId, item.morph);
            if (!save.bonusMorphs.includes(key)) save.bonusMorphs.push(key);
          }
        } else if (
          (item.isNewMorph || item.isRareMorph) &&
          item.morph != null
        ) {
          const key = morphKey(item.speciesId, item.morph);
          if (!save.bonusMorphs.includes(key)) save.bonusMorphs.push(key);
        }
      }
      save.cage = [];
      wallet.points += total;
      persist(save);
      return {
        recorded: [...bySpecies.values()],
        total,
        wallet: walletView(wallet),
        cage: [],
      };
    },

    tickCagePredation(args) {
      const save = load();
      const random = args?.random ?? Math.random;
      const predators = save.cage.filter((c) =>
        CARNIVORE_IDS.has(c.speciesId),
      );
      if (predators.length > 0) {
        const prey = save.cage.filter(
          (item) =>
            !CARNIVORE_IDS.has(item.speciesId) &&
            !CICADA_IDS.has(item.speciesId) &&
            predators.some((pred) => item.sizeMm < pred.sizeMm),
        );
        // One roll per tick (the game ticks every 10 game
        // minutes): a smaller cage-mate is sometimes simply gone.
        // An unrecorded victim never reaches the zukan; the
        // catch still counts toward the every-tenth bonus.
        if (prey.length > 0 && random() < 0.3) {
          const victim =
            prey[Math.floor(random() * prey.length)] ?? prey[0];
          if (victim) {
            save.cage = save.cage.filter(
              (c) => c.captureId !== victim.captureId,
            );
            // Kept for the next time the cage panel opens;
            // nothing announces it before then.
            save.eaten.push({
              captureId: victim.captureId,
              speciesId: victim.speciesId,
            });
            persist(save);
          }
        }
      }
      return { cage: [...save.cage] };
    },

    listCaptures(args) {
      const save = load();
      const limit = Math.max(0, Math.min(500, Math.trunc(args.limit)));
      const captures = save.captures
        .filter((c) => c.recorded)
        .sort((a, b) => b.id - a.id)
        .slice(0, limit);
      return { captures };
    },

    getWallet() {
      const save = load();
      const { row, justGranted, grantPoints } = ensureWallet(save);
      persist(save);
      return { wallet: walletView(row, justGranted, grantPoints) };
    },

    buyTool(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const def = TOOL_DEFS[args.tool];
      const next = nextTool(wallet.ownedTool);
      if (!next || next.id !== def.id) {
        throw new Error(
          next
            ? `先に${next.name}`
            : "道具は全部揃っている",
        );
      }
      if (wallet.points < def.price) {
        throw new Error(
          `ポイント不足（${def.name}は${def.price}、所持${wallet.points}）`,
        );
      }
      wallet.points -= def.price;
      wallet.ownedTool = def.id;
      wallet.equippedTool = def.id;
      persist(save);
      return { wallet: walletView(wallet) };
    },

    equipTool(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      if (TOOL_DEFS[args.tool].tier > TOOL_DEFS[wallet.ownedTool].tier) {
        throw new Error(`${TOOL_DEFS[args.tool].name}は未所持`);
      }
      wallet.equippedTool = args.tool;
      persist(save);
      return { wallet: walletView(wallet) };
    },

    getProgress() {
      const save = load();
      return {
        dayOfYear: save.dayOfYear ?? DEFAULT_DAY,
        // Pre-v0.3.3 saves have a date but no saved time; they used
        // to start at the picked time (17:30 by default), so keep
        // that rather than dropping them into the morning.
        clockMin:
          save.clockMin ?? (save.dayOfYear == null ? DEFAULT_CLOCK_MIN : 1050),
        debugMode: save.debugMode,
      };
    },

    setProgress(args) {
      if (
        args.dayOfYear != null &&
        (!Number.isInteger(args.dayOfYear) ||
          args.dayOfYear < 190 ||
          args.dayOfYear > 335)
      ) {
        throw new Error("季節の日付が範囲外です");
      }
      if (
        args.clockMin != null &&
        (!Number.isFinite(args.clockMin) ||
          args.clockMin < 0 ||
          args.clockMin >= 1440)
      ) {
        throw new Error("時刻が範囲外です");
      }
      const save = load();
      if (args.dayOfYear != null) save.dayOfYear = args.dayOfYear;
      if (args.clockMin != null) save.clockMin = Math.floor(args.clockMin);
      if (args.debugMode != null) save.debugMode = args.debugMode;
      persist(save);
      return {
        dayOfYear: save.dayOfYear ?? DEFAULT_DAY,
        clockMin:
          save.clockMin ?? (save.dayOfYear == null ? DEFAULT_CLOCK_MIN : 1050),
        debugMode: save.debugMode,
      };
    },

    resetSave() {
      storage.removeItem(SAVE_KEY);
      return {
        dayOfYear: DEFAULT_DAY,
        clockMin: DEFAULT_CLOCK_MIN,
        debugMode: false,
        wallet: {
          points: 0,
          ownedTool: "hand",
          equippedTool: "hand",
          justGranted: false,
          grantPoints: 0,
        },
      };
    },
  };
}

/**
 * localStorage when the browser allows it; otherwise (private mode,
 * storage disabled) an in-memory stand-in so the game still plays
 * for the session, it just cannot keep the save after a reload.
 */
export function browserStorage(): SaveStorage {
  try {
    const probe = `${SAVE_KEY}:probe`;
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value);
      },
      removeItem: (key) => {
        memory.delete(key);
      },
    };
  }
}
