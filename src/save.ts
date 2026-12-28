// Browser-local save data for the static (GitHub Pages) build.
//
// This replaces the Muse Space server actions one-for-one: the same
// captures, morphs, points, owned/equipped tools and season date are
// kept, with the same point awards and purchase rules, but everything
// lives in a single localStorage entry on the player's own device.
// Nothing is sent anywhere. A different browser or device therefore
// has its own separate save, and clearing site data deletes it.

import {
  ITEM_DEFS,
  ITEM_ORDER,
  NEW_MORPH_MULTIPLIER,
  NEW_SPECIES_MULTIPLIER,
  RARE_MORPH_MULTIPLIER,
  SPECIES_POINTS,
  TOOL_DEFS,
  type ItemId,
  type ToolId,
} from "./tools";

export type { ItemId } from "./tools";
import type { MorphId, SpeciesId } from "./species";
import {
  FRIDAY_START_MIN,
  SEASON_START,
  isWeekday,
  nextAfterSleep,
  nextAfterWeekendEnd,
  type Weekday,
} from "./calendar";

export type { Weekday } from "./calendar";

export const SAVE_KEY = "battame-shigemi:save:v1";

/** Season window the game plays in: Jul 20 to Nov 10. A new save
 *  (and a reset) starts on the first Friday evening of the
 *  season (v0.6.0 weekend calendar). */
export const DEFAULT_DAY = SEASON_START; // Jul 20
export const DEFAULT_CLOCK_MIN = FRIDAY_START_MIN; // 17:30
export const DEFAULT_WEEKDAY: Weekday = 0; // Friday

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

export type OwnedItems = Record<ItemId, boolean>;
export type OwnedTools = Record<"net" | "longnet", boolean>;

export function emptyOwnedItems(): OwnedItems {
  return {
    guideBasic: false,
    gloves: false,
    boots: false,
    bushwear: false,
    cage2: false,
    headlamp: false,
    cageExpand: false,
    guideAdvanced: false,
  };
}

export interface Wallet {
  points: number;
  /** Highest catch tool owned (hand < net < longnet), kept for
   *  older UI/save readers. ownedTools is the detailed state:
   *  debug mode can toggle net and longnet independently. */
  ownedTool: ToolId;
  ownedTools: OwnedTools;
  equippedTool: ToolId;
  /** Always-on purchases (gear, cage, guides). */
  items: OwnedItems;
  /** Net-shop orders paid for but not yet delivered. They arrive
   *  on the next Friday evening (v0.6.0); until then the tool or
   *  item cannot be used. */
  orders: PendingOrder[];
  /** Orders that have arrived at the doorstep as a cardboard box
   *  but have not been opened yet (v0.6.2). They are not owned
   *  or equipped until the player opens the box. */
  delivered: PendingOrder[];
  /** True only on the read that created the wallet for a save that
   *  already had captures: the player starts with the net and a
   *  points grant instead of being sent back to bare hands. */
  justGranted: boolean;
  grantPoints: number;
}

/** One net-shop order in transit (v0.6.0). */
export interface PendingOrder {
  kind: "tool" | "item";
  id: "net" | "longnet" | ItemId;
}

interface StoredWallet {
  points: number;
  ownedTool: ToolId;
  ownedTools: OwnedTools;
  equippedTool: ToolId;
  items: OwnedItems;
  /** Absent in pre-v0.6.0 saves. */
  orders: PendingOrder[];
  /** Arrived but unopened; absent in pre-v0.6.2 saves. */
  delivered: PendingOrder[];
}

/** One insect riding in the cage, with its record points fixed at
 *  capture time. The novelty flags mark a bonus claim (first
 *  record / new morph / rare morph): the claim is only consumed
 *  when an insect carrying it is actually recorded at home, so an eaten,
 *  released or swapped-out bonus carrier leaves the bonus for
 *  the next catch of that species / morph (v0.3.2). */
export type CageIndex = 0 | 1;

export interface CageItem {
  captureId: number;
  /** Which cage it rides in. Absent in pre-v0.5.0 saves (= 0).
   *  Predation only happens within one cage, so splitting
   *  carnivores from prey across the two cages keeps prey safe. */
  cageIndex: CageIndex;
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
  /** Weekend-calendar weekday (0=Fri..6=Thu). Absent in
   *  pre-v0.6.0 saves: those continue as a Friday evening. */
  weekday: Weekday | null;
  /** Debug mode is a runtime-only session (v0.5.1): it is never
   *  written to storage, and this flag only lives in the in-memory
   *  overlay while a debug session runs. Stored saves always read
   *  back as debugMode: false. */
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
    weekday: null,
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
    typeof c.isRareMorph === "boolean" &&
    (c.cageIndex === undefined || c.cageIndex === 0 || c.cageIndex === 1)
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

/** Whether a cage item carries an unconsumed bonus claim. Claims
 *  are per species for the first-record bonus and per morph for
 *  the new/rare-morph bonus (v0.5.3): a first-record carrier in
 *  the cage blocks another first-record price for its species,
 *  but a different morph caught alongside it still earns its own
 *  morph bonus. Only a same-morph bonus carrier blocks that. */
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
    const wallet = ((): StoredWallet | null => {
      const raw = parsed.wallet as
        | (Partial<StoredWallet> & { items?: unknown; ownedTools?: unknown })
        | null
        | undefined;
      if (
        !raw ||
        typeof raw.points !== "number" ||
        !isToolId(raw.ownedTool) ||
        !isToolId(raw.equippedTool)
      ) {
        return null;
      }
      const rawTools = (raw.ownedTools ?? {}) as Partial<OwnedTools>;
      const ownedTools: OwnedTools = {
        // Pre-v0.5.0 saves only had the highest tier: owning the
        // long net implied owning the net.
        net:
          typeof rawTools.net === "boolean"
            ? rawTools.net
            : TOOL_DEFS[raw.ownedTool].tier >= 1,
        longnet:
          typeof rawTools.longnet === "boolean"
            ? rawTools.longnet
            : TOOL_DEFS[raw.ownedTool].tier >= 2,
      };
      const rawItems = (raw.items ?? {}) as Partial<OwnedItems>;
      const items = emptyOwnedItems();
      for (const id of ITEM_ORDER) items[id] = rawItems[id] === true;
      const parseOrders = (value: unknown): PendingOrder[] =>
        Array.isArray(value)
          ? value.filter(
              (o): o is PendingOrder =>
                typeof o === "object" &&
                o !== null &&
                ((o.kind === "tool" &&
                  (o.id === "net" || o.id === "longnet")) ||
                  (o.kind === "item" &&
                    ITEM_ORDER.includes(o.id as ItemId))),
            )
          : [];
      const orders = parseOrders(raw.orders);
      const delivered = parseOrders(
        (raw as Partial<StoredWallet>).delivered,
      );
      const ownedTool: ToolId = ownedTools.longnet
        ? "longnet"
        : ownedTools.net
          ? "net"
          : "hand";
      const equippedTool: ToolId =
        raw.equippedTool === "hand" || ownedTools[raw.equippedTool]
          ? raw.equippedTool
          : "hand";
      return {
        points: raw.points,
        ownedTool,
        ownedTools,
        equippedTool,
        items,
        orders,
        delivered,
      };
    })();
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
    const weekday = isWeekday(parsed.weekday) ? parsed.weekday : null;
    // Debug mode is never restored from storage (v0.5.1): a reload
    // always lands in normal mode with the pre-debug save intact.
    const debugMode = false;
    const maxId = captures.reduce((max, c) => Math.max(max, c.id), 0);
    const nextCaptureId =
      typeof parsed.nextCaptureId === "number" &&
      parsed.nextCaptureId > maxId
        ? Math.trunc(parsed.nextCaptureId)
        : maxId + 1;
    const cage: CageItem[] = Array.isArray(parsed.cage)
      ? parsed.cage
          .filter(isCageItem)
          // Preserve contents even if debug mode later switched a
          // cage/expansion off: at most 10 per cage can ever exist.
          .filter(
            (item, _i, all) =>
              all
                .slice(0, all.indexOf(item) + 1)
                .filter((c) => (c.cageIndex ?? 0) === (item.cageIndex ?? 0))
                .length <= 10,
          )
          .map((item) => {
            // Pre-v0.3.7 cage items carry sellPoints instead.
            const legacy = item as CageItem & { sellPoints?: number };
            const { sellPoints: _legacy, ...rest } = legacy;
            return {
              ...rest,
              cageIndex: item.cageIndex ?? 0,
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
      weekday,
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
  return {
    ...row,
    ownedTools: { ...row.ownedTools },
    items: { ...row.items },
    orders: row.orders.map((o) => ({ ...o })),
    delivered: row.delivered.map((o) => ({ ...o })),
    justGranted,
    grantPoints,
  };
}

function syncOwnedTool(row: StoredWallet): void {
  row.ownedTool = row.ownedTools.longnet
    ? "longnet"
    : row.ownedTools.net
      ? "net"
      : "hand";
  if (row.equippedTool !== "hand" && !row.ownedTools[row.equippedTool]) {
    row.equippedTool = "hand";
  }
}

/** Cages owned (1, or 2 with 虫かご2個目) and capacity per cage
 *  (5, or 10 with 虫かご拡張). */
export function cageShape(items: OwnedItems): {
  cageCount: number;
  capacity: number;
} {
  return {
    cageCount: items.cage2 ? 2 : 1,
    capacity: items.cageExpand ? 10 : CAGE_CAPACITY,
  };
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
    cageCount: number;
    capacity: number;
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
  getCage(): { cage: CageItem[]; capacity: number; cageCount: number };
  /** Put a caught insect into a cage (cageIndex, default 0). When
   *  that cage is full, replaceCaptureId names the cage-mate in
   *  the same cage to release in exchange; without it, throws. */
  addToCage(args: {
    item: CageItem;
    cageIndex?: CageIndex;
    replaceCaptureId?: number;
  }): { cage: CageItem[]; capacity: number; cageCount: number };
  /** Eaten cage-mates since the panel was last opened; reading
   *  clears them, so each loss is shown exactly once. */
  consumeEatenNotices(): { eaten: EatenNotice[] };
  releaseCageItem(args: {
    captureId: number;
  }): { cage: CageItem[]; capacity: number; cageCount: number };
  /** Record the whole cage at home: zukan entries and points. */
  recordCage(): {
    recorded: { speciesId: SpeciesId; count: number; points: number }[];
    total: number;
    wallet: Wallet;
    cage: CageItem[];
    capacity: number;
    cageCount: number;
  };
  /** One predation roll inside each cage. Returns the cage as it
   *  now stands; the caller must not surface the loss — it is
   *  recorded and shown when the cage panel is next opened. */
  tickCagePredation(args?: {
    random?: () => number;
  }): { cage: CageItem[]; capacity: number; cageCount: number };
  /** Zukan records only: captures recorded at home. Unrecorded
   *  catches (released, eaten, still in the cage) are not listed. */
  listCaptures(args: { limit: number }): { captures: Capture[] };
  getWallet(): { wallet: Wallet };
  equipTool(args: { tool: ToolId }): { wallet: Wallet };
  /** Net shop (v0.6.0): pay now, delivered next Friday evening.
   *  The tool/item is unusable until then. Prerequisites may be
   *  owned or already on order (they arrive together). */
  orderTool(args: { tool: "net" | "longnet" }): { wallet: Wallet };
  orderItem(args: { item: ItemId }): { wallet: Wallet };
  /** Move every pending order to the doorstep box (Friday
   *  delivery). Nothing is owned or equipped yet. */
  deliverOrders(): { wallet: Wallet; delivered: string[] };
  /** Open the doorstep box: grant everything in it, without
   *  auto-equipping a delivered net / long net. */
  openDelivery(): { wallet: Wallet; received: string[] };
  /** Sleep in the bed: validates the hour, advances the weekend
   *  calendar, drops orders in the doorstep box on a Friday
   *  wake-up (unopened), and saves
   *  the new progress. Throws 「まだ眠くない。21時以降に寝れます」 before 21:00 /
   *  after 6:00. */
  sleep(args: {
    dayOfYear: number;
    weekday: Weekday;
    clockMin: number;
  }): {
    dayOfYear: number;
    weekday: Weekday;
    clockMin: number;
    fridayDelivery: boolean;
    delivered: string[];
    wallet: Wallet;
  };
  /** Forced weekend end (v0.8.5): Monday 6:00 arrived without
   *  sleeping, so the workdays are skipped to the next Friday
   *  17:30 exactly as a Sunday-night sleep lands — orders
   *  delivered to the doorstep box, progress saved. Throws
   *  while the weekend is still running. */
  endWeekend(args: {
    dayOfYear: number;
    weekday: Weekday;
    clockMin: number;
  }): {
    dayOfYear: number;
    weekday: Weekday;
    clockMin: number;
    fridayDelivery: boolean;
    delivered: string[];
    wallet: Wallet;
  };
  /** Debug mode only: toggle any ownership without paying.
   *  Session-only: discarded when debug mode ends (v0.5.1). */
  debugSetOwnership(args: {
    tool?: "net" | "longnet";
    item?: ItemId;
    owned: boolean;
  }): { wallet: Wallet };
  /** Debug mode only: grant points (default +10000). */
  debugAddPoints(args?: { amount?: number }): { wallet: Wallet };
  getProgress(): {
    dayOfYear: number;
    clockMin: number;
    weekday: Weekday;
    debugMode: boolean;
  };
  setProgress(args: {
    dayOfYear?: number;
    clockMin?: number;
    weekday?: Weekday;
    debugMode?: boolean;
  }): {
    dayOfYear: number;
    clockMin: number;
    weekday: Weekday;
    debugMode: boolean;
  };
  resetSave(): {
    dayOfYear: number;
    clockMin: number;
    weekday: Weekday;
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
  // Debug session (v0.5.1): while debug mode runs, every read and
  // write goes to an in-memory overlay seeded from the real save.
  // The stored save is never touched, so ending debug mode (or
  // reloading the page, which drops the session entirely) returns
  // to exactly the pre-debug state: ownership, points, date, time,
  // captures and cage changes made in debug are all discarded.
  let debugOverlay: string | null = null;
  let debugSnapshot: string | null = null;
  let debugActive = false;

  function load(): StoredSave {
    if (debugActive) {
      const save = parseSave(debugOverlay);
      save.debugMode = true;
      return save;
    }
    return parseSave(storage.getItem(SAVE_KEY));
  }

  function persist(save: StoredSave): void {
    if (debugActive) {
      save.debugMode = true;
      debugOverlay = JSON.stringify(save);
      return;
    }
    save.debugMode = false;
    storage.setItem(SAVE_KEY, JSON.stringify(save));
  }

  function startDebug(): void {
    if (debugActive) return;
    debugSnapshot = storage.getItem(SAVE_KEY);
    debugOverlay = debugSnapshot;
    debugActive = true;
  }

  function endDebug(): void {
    if (!debugActive) return;
    debugActive = false;
    debugOverlay = null;
    // Storage was never written during the session, but restore
    // the snapshot anyway so the pre-debug state is exact even if
    // another tab wrote in the meantime.
    if (debugSnapshot == null) storage.removeItem(SAVE_KEY);
    else storage.setItem(SAVE_KEY, debugSnapshot);
    debugSnapshot = null;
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
      ownedTools: { net: hasRecords, longnet: false },
      equippedTool: hasRecords ? "net" : "hand",
      items: emptyOwnedItems(),
      orders: [],
      delivered: [],
    };
    return { row: save.wallet, justGranted: hasRecords, grantPoints };
  }

  function orderName(order: PendingOrder): string {
    return order.kind === "tool"
      ? TOOL_DEFS[order.id as "net" | "longnet"].name
      : ITEM_DEFS[order.id as ItemId].name;
  }

  function orderOwned(wallet: StoredWallet, order: PendingOrder): boolean {
    return order.kind === "tool"
      ? wallet.ownedTools[order.id as "net" | "longnet"]
      : wallet.items[order.id as ItemId];
  }

  /** Friday delivery: pending orders arrive in the cardboard box
   *  by the door. They stay unowned (and unequipped) until the
   *  player opens the box (v0.6.2). Returns the arrived names. */
  function arriveOrders(wallet: StoredWallet): string[] {
    const arrived: string[] = [];
    for (const order of wallet.orders) {
      const alreadyBoxed = wallet.delivered.some(
        (o) => o.kind === order.kind && o.id === order.id,
      );
      if (!orderOwned(wallet, order) && !alreadyBoxed) {
        wallet.delivered.push({ ...order });
        arrived.push(orderName(order));
      }
    }
    wallet.orders = [];
    return arrived;
  }

  /** Open the box: grant everything in it. A delivered catch tool
   *  is NOT auto-equipped; the player swaps to it in the 道具
   *  screen. Returns the received names. */
  function grantDelivered(wallet: StoredWallet): string[] {
    const received: string[] = [];
    for (const order of wallet.delivered) {
      if (orderOwned(wallet, order)) continue;
      if (order.kind === "tool") {
        wallet.ownedTools[order.id as "net" | "longnet"] = true;
      } else {
        wallet.items[order.id as ItemId] = true;
      }
      received.push(orderName(order));
    }
    wallet.delivered = [];
    syncOwnedTool(wallet);
    return received;
  }

  function progressView(save: StoredSave): {
    dayOfYear: number;
    clockMin: number;
    weekday: Weekday;
    debugMode: boolean;
  } {
    // Pre-v0.6.0 saves have no weekday: they continue on their
    // saved date as a Friday evening (the weekend calendar did
    // not exist when they were written).
    if (save.weekday == null) {
      return {
        dayOfYear: save.dayOfYear ?? DEFAULT_DAY,
        clockMin: DEFAULT_CLOCK_MIN,
        weekday: DEFAULT_WEEKDAY,
        debugMode: save.debugMode,
      };
    }
    return {
      dayOfYear: save.dayOfYear ?? DEFAULT_DAY,
      clockMin: save.clockMin ?? DEFAULT_CLOCK_MIN,
      weekday: save.weekday,
      debugMode: save.debugMode,
    };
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
      // Species and morph claims are judged separately (v0.5.3):
      // a first-record carrier in the cage blocks only the species
      // bonus, so a different morph caught while it rides along
      // still earns its morph bonus. The morph bonus is blocked
      // only by a bonus carrier of the same morph.
      const speciesBonusInCage = save.cage.some(
        (c) => c.speciesId === args.speciesId && c.isNewSpecies,
      );
      const morphBonusInCage =
        args.morph != null &&
        save.cage.some(
          (c) =>
            c.speciesId === args.speciesId &&
            c.morph === args.morph &&
            hasBonusClaim(c),
        );
      const isNewSpecies =
        !speciesBonusInCage && !save.bonusSpecies.includes(args.speciesId);
      const morphUnrecorded =
        args.morph != null &&
        !save.bonusMorphs.includes(morphKey(args.speciesId, args.morph));
      const isNewMorph = !morphBonusInCage && morphUnrecorded;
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
        cageIndex: 0,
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
      const shape = cageShape(save.wallet?.items ?? emptyOwnedItems());
      return {
        capture,
        cage: [...save.cage],
        cageCount: shape.cageCount,
        capacity: shape.capacity,
        cageItem,
        points: { recordPoints, isNewSpecies, isNewMorph, isRareMorph },
      };
    },

    getCage() {
      const save = load();
      const shape = cageShape(save.wallet?.items ?? emptyOwnedItems());
      return { cage: [...save.cage], ...shape };
    },

    addToCage(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const shape = cageShape(wallet.items);
      if (!isCageItem(args.item)) {
        throw new Error("かごに入れられませんでした");
      }
      const cageIndex = args.cageIndex ?? args.item.cageIndex ?? 0;
      if (cageIndex >= shape.cageCount) {
        throw new Error("そのカゴは持っていない");
      }
      if (save.cage.some((c) => c.captureId === args.item.captureId)) {
        return { cage: [...save.cage], ...shape };
      }
      const inCage = save.cage.filter((c) => c.cageIndex === cageIndex);
      if (inCage.length >= shape.capacity) {
        const replaced = inCage.some(
          (c) => c.captureId === args.replaceCaptureId,
        );
        if (!replaced) {
          throw new Error("かごがいっぱい");
        }
        save.cage = save.cage.filter(
          (c) => c.captureId !== args.replaceCaptureId,
        );
      }
      save.cage.push({ ...args.item, cageIndex });
      persist(save);
      return { cage: [...save.cage], ...shape };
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
      const shape = cageShape(save.wallet?.items ?? emptyOwnedItems());
      save.cage = save.cage.filter((c) => c.captureId !== args.captureId);
      persist(save);
      return { cage: [...save.cage], ...shape };
    },

    recordCage() {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const shape = cageShape(wallet.items);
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
      // only its morph — recording one morph never consumes a
      // different morph's pending bonus. Repeat-priced insects
      // consume nothing, so a bonus whose carrier was
      // eaten/released stays pending.
      // Both cages are recorded together.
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
        ...shape,
      };
    },

    tickCagePredation(args) {
      const save = load();
      const shape = cageShape(save.wallet?.items ?? emptyOwnedItems());
      const random = args?.random ?? Math.random;
      let changed = false;
      // One roll per cage per tick (the game ticks every 10 game
      // minutes). Predators only reach prey in their own cage:
      // splitting carnivores from prey across two cages is the
      // countermeasure the second cage exists for.
      for (const cageIndex of [0, 1] as const) {
        const inCage = save.cage.filter((c) => c.cageIndex === cageIndex);
        const predators = inCage.filter((c) =>
          CARNIVORE_IDS.has(c.speciesId),
        );
        if (predators.length === 0) continue;
        const prey = inCage.filter(
          (item) =>
            !CARNIVORE_IDS.has(item.speciesId) &&
            !CICADA_IDS.has(item.speciesId) &&
            predators.some((pred) => item.sizeMm < pred.sizeMm),
        );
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
            changed = true;
          }
        }
      }
      if (changed) persist(save);
      return { cage: [...save.cage], ...shape };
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

    equipTool(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      if (args.tool !== "hand" && !wallet.ownedTools[args.tool]) {
        throw new Error(`${TOOL_DEFS[args.tool].name}は未所持`);
      }
      wallet.equippedTool = args.tool;
      persist(save);
      return { wallet: walletView(wallet) };
    },

    orderTool(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const def = TOOL_DEFS[args.tool];
      if (wallet.ownedTools[args.tool]) {
        throw new Error(`${def.name}は所持している`);
      }
      if (
        wallet.orders.some((o) => o.kind === "tool" && o.id === args.tool)
      ) {
        throw new Error(`${def.name}は来週金曜日にお届け`);
      }
      if (
        wallet.delivered.some(
          (o) => o.kind === "tool" && o.id === args.tool,
        )
      ) {
        throw new Error(`${def.name}は玄関に届いている`);
      }
      const netReady =
        wallet.ownedTools.net ||
        wallet.orders.some((o) => o.kind === "tool" && o.id === "net") ||
        wallet.delivered.some((o) => o.kind === "tool" && o.id === "net");
      if (args.tool === "longnet" && !netReady) {
        throw new Error("先に網");
      }
      if (wallet.points < def.price) {
        throw new Error(
          `ポイント不足（${def.name}は${def.price}、所持${wallet.points}）`,
        );
      }
      wallet.points -= def.price;
      wallet.orders.push({ kind: "tool", id: args.tool });
      persist(save);
      return { wallet: walletView(wallet) };
    },

    orderItem(args) {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const def = ITEM_DEFS[args.item];
      if (wallet.items[args.item]) {
        throw new Error(`${def.name}は所持している`);
      }
      if (
        wallet.orders.some((o) => o.kind === "item" && o.id === args.item)
      ) {
        throw new Error(`${def.name}は来週金曜日にお届け`);
      }
      if (
        wallet.delivered.some(
          (o) => o.kind === "item" && o.id === args.item,
        )
      ) {
        throw new Error(`${def.name}は玄関に届いている`);
      }
      if (def.requires) {
        const ready =
          wallet.items[def.requires] ||
          wallet.orders.some(
            (o) => o.kind === "item" && o.id === def.requires,
          ) ||
          wallet.delivered.some(
            (o) => o.kind === "item" && o.id === def.requires,
          );
        if (!ready) {
          throw new Error(`先に${ITEM_DEFS[def.requires].name}`);
        }
      }
      if (wallet.points < def.price) {
        throw new Error(
          `ポイント不足（${def.name}は${def.price}、所持${wallet.points}）`,
        );
      }
      wallet.points -= def.price;
      wallet.orders.push({ kind: "item", id: args.item });
      persist(save);
      return { wallet: walletView(wallet) };
    },

    deliverOrders() {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const delivered = arriveOrders(wallet);
      persist(save);
      return { wallet: walletView(wallet), delivered };
    },

    openDelivery() {
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const received = grantDelivered(wallet);
      persist(save);
      return { wallet: walletView(wallet), received };
    },

    sleep(args) {
      const next = nextAfterSleep(args);
      if (!next) {
        throw new Error("まだ眠くない。21時以降に寝れます");
      }
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const delivered = next.fridayDelivery ? arriveOrders(wallet) : [];
      save.dayOfYear = next.dayOfYear;
      save.weekday = next.weekday;
      save.clockMin = next.clockMin;
      persist(save);
      return { ...next, delivered, wallet: walletView(wallet) };
    },

    endWeekend(args) {
      const next = nextAfterWeekendEnd(args);
      if (!next) {
        throw new Error("まだ週末");
      }
      const save = load();
      const { row: wallet } = ensureWallet(save);
      const delivered = next.fridayDelivery ? arriveOrders(wallet) : [];
      save.dayOfYear = next.dayOfYear;
      save.weekday = next.weekday;
      save.clockMin = next.clockMin;
      persist(save);
      return { ...next, delivered, wallet: walletView(wallet) };
    },

    debugSetOwnership(args) {
      const save = load();
      if (!save.debugMode) {
        throw new Error("デバッグモードではない");
      }
      const { row: wallet } = ensureWallet(save);
      if (args.tool) {
        wallet.ownedTools[args.tool] = args.owned;
        wallet.orders = wallet.orders.filter(
          (o) => !(o.kind === "tool" && o.id === args.tool),
        );
        wallet.delivered = wallet.delivered.filter(
          (o) => !(o.kind === "tool" && o.id === args.tool),
        );
        syncOwnedTool(wallet);
      }
      if (args.item) {
        wallet.items[args.item] = args.owned;
        wallet.orders = wallet.orders.filter(
          (o) => !(o.kind === "item" && o.id === args.item),
        );
        wallet.delivered = wallet.delivered.filter(
          (o) => !(o.kind === "item" && o.id === args.item),
        );
      }
      persist(save);
      return { wallet: walletView(wallet) };
    },

    debugAddPoints(args) {
      const save = load();
      if (!save.debugMode) {
        throw new Error("デバッグモードではない");
      }
      const { row: wallet } = ensureWallet(save);
      const amount = args?.amount ?? 10000;
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("ポイント数が不正");
      }
      wallet.points += Math.trunc(amount);
      persist(save);
      return { wallet: walletView(wallet) };
    },

    getProgress() {
      return progressView(load());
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
      if (args.weekday != null && !isWeekday(args.weekday)) {
        throw new Error("曜日が範囲外です");
      }
      // Toggling debug mode starts/ends the session overlay. The
      // toggle itself is never saved: a reload is normal mode.
      if (args.debugMode === true) startDebug();
      if (args.debugMode === false) endDebug();
      const save = load();
      if (args.dayOfYear != null) save.dayOfYear = args.dayOfYear;
      if (args.clockMin != null) save.clockMin = Math.floor(args.clockMin);
      if (args.weekday != null) save.weekday = args.weekday;
      persist(save);
      return progressView(save);
    },

    resetSave() {
      if (debugActive) {
        // Reset only the debug overlay; the real save survives and
        // comes back when debug mode ends.
        debugOverlay = null;
      } else {
        storage.removeItem(SAVE_KEY);
      }
      return {
        dayOfYear: DEFAULT_DAY,
        clockMin: DEFAULT_CLOCK_MIN,
        weekday: DEFAULT_WEEKDAY,
        debugMode: debugActive,
        wallet: {
          points: 0,
          ownedTool: "hand",
          ownedTools: { net: false, longnet: false },
          equippedTool: "hand",
          items: emptyOwnedItems(),
          orders: [],
          delivered: [],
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
