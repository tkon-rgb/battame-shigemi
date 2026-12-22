// Browser-local save data for the static (GitHub Pages) build.
//
// This replaces the Muse Space server actions one-for-one: the same
// captures, morphs, points, owned/equipped tools and season date are
// kept, with the same point awards and purchase rules, but everything
// lives in a single localStorage entry on the player's own device.
// Nothing is sent anywhere. A different browser or device therefore
// has its own separate save, and clearing site data deletes it.

import {
  NEW_MORPH_BONUS,
  NEW_SPECIES_BONUS,
  RARE_MORPH_BONUS,
  SPECIES_POINTS,
  TOOL_DEFS,
  nextTool,
  type ToolId,
} from "./tools";
import type { MorphId, SpeciesId } from "./species";

export const SAVE_KEY = "battame-shigemi:save:v1";

/** Season window the game plays in: late July to mid November. */
export const DEFAULT_DAY = 217; // Aug 5

export interface Capture {
  id: number;
  speciesId: SpeciesId;
  sizeMm: number;
  sex: "male" | "female";
  morph: MorphId | null;
  habitat: string;
  gameTime: string;
  caughtAt: string;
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

interface StoredSave {
  version: 1;
  captures: Capture[];
  /** Null until first read, so the existing-records grant can apply. */
  wallet: StoredWallet | null;
  dayOfYear: number | null;
  nextCaptureId: number;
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
    nextCaptureId: 1,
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
    typeof c.caughtAt === "string"
  );
}

/** Parse a stored save, tolerating missing or damaged fields. */
function parseSave(raw: string | null): StoredSave {
  if (!raw) return freshSave();
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSave>;
    const captures = Array.isArray(parsed.captures)
      ? parsed.captures.filter(isCapture)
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
    const maxId = captures.reduce((max, c) => Math.max(max, c.id), 0);
    const nextCaptureId =
      typeof parsed.nextCaptureId === "number" &&
      parsed.nextCaptureId > maxId
        ? Math.trunc(parsed.nextCaptureId)
        : maxId + 1;
    return { version: 1, captures, wallet, dayOfYear, nextCaptureId };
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
    points: {
      base: number;
      bonus: number;
      total: number;
      balance: number;
      affordableTool: ToolId | null;
    };
  };
  listCaptures(args: { limit: number }): { captures: Capture[] };
  getWallet(): { wallet: Wallet };
  buyTool(args: { tool: "net" | "longnet" }): { wallet: Wallet };
  equipTool(args: { tool: ToolId }): { wallet: Wallet };
  getProgress(): { dayOfYear: number };
  setProgress(args: { dayOfYear: number }): { dayOfYear: number };
  resetSave(): { dayOfYear: number; wallet: Wallet };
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
      const { row: wallet } = ensureWallet(save);
      // Novelty is judged against the records before this catch.
      const prior = save.captures.filter(
        (c) => c.speciesId === args.speciesId,
      );
      const isNewSpecies = prior.length === 0;
      const isNewMorph =
        args.morph != null && !prior.some((c) => c.morph === args.morph);
      const isRareMorph =
        args.morph === "longwing" || args.morph === "melanic";
      const base = SPECIES_POINTS[args.speciesId] ?? 10;
      const bonus =
        (isNewSpecies
          ? NEW_SPECIES_BONUS
          : isNewMorph
            ? NEW_MORPH_BONUS
            : 0) + (isRareMorph ? RARE_MORPH_BONUS : 0);
      const capture: Capture = {
        id: save.nextCaptureId,
        speciesId: args.speciesId,
        sizeMm: args.sizeMm,
        sex: args.sex,
        morph: args.morph,
        habitat: args.habitat,
        gameTime: args.gameTime,
        caughtAt: new Date().toISOString(),
      };
      save.nextCaptureId += 1;
      save.captures.push(capture);
      const balance = wallet.points + base + bonus;
      wallet.points = balance;
      persist(save);
      const next = nextTool(wallet.ownedTool);
      return {
        capture,
        points: {
          base,
          bonus,
          total: base + bonus,
          balance,
          affordableTool: next && balance >= next.price ? next.id : null,
        },
      };
    },

    listCaptures(args) {
      const save = load();
      const limit = Math.max(0, Math.min(500, Math.trunc(args.limit)));
      const captures = [...save.captures]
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
            ? `先に${next.name}を買ってください`
            : "道具はすべて揃っています",
        );
      }
      if (wallet.points < def.price) {
        throw new Error(
          `ポイントが足りません（${def.name}は${def.price}ポイント、所持${wallet.points}ポイント）`,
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
        throw new Error(`${TOOL_DEFS[args.tool].name}はまだ持っていません`);
      }
      wallet.equippedTool = args.tool;
      persist(save);
      return { wallet: walletView(wallet) };
    },

    getProgress() {
      return { dayOfYear: load().dayOfYear ?? DEFAULT_DAY };
    },

    setProgress(args) {
      if (
        !Number.isInteger(args.dayOfYear) ||
        args.dayOfYear < 190 ||
        args.dayOfYear > 335
      ) {
        throw new Error("季節の日付が範囲外です");
      }
      const save = load();
      save.dayOfYear = args.dayOfYear;
      persist(save);
      return { dayOfYear: args.dayOfYear };
    },

    resetSave() {
      storage.removeItem(SAVE_KEY);
      return {
        dayOfYear: DEFAULT_DAY,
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
