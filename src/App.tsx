import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OneScreen } from "./OneScreen";
import { api } from "./api";
import {
  DEFAULT_DAY,
  Game,
  dateLabel,
  dayOfYearFor,
  monthDay,
  seasonWord,
  type CatchResult,
  type ContextAction,
  type Weekday,
} from "./game";
import { WEEKDAY_LABELS } from "./calendar";
import {
  ORDER_GROUPS,
  SPECIES,
  SPECIES_BY_ID,
  activeWindowLabel,
  morphDef,
  orderOf,
  seasonPresence,
  type Species,
  type SpeciesId,
} from "./species";
import type { CageIndex, CageItem, EatenNotice } from "./save";
import {
  ITEM_DEFS,
  ITEM_ORDER,
  TOOL_DEFS,
  TOOL_ORDER,
  type ItemId,
  type ToolId,
} from "./tools";

/** Shown on the title screen; bump on every published change. */
const APP_VERSION = "0.8.7";


/**
 * Outing start times （朝・昼・夕方・夜の4択）, chosen on the outing
 * screen after pressing 出かける on the title. Choosing one
 * re-lights the satoyama behind the panel as a preview; time then
 * runs on through the next part of the day without stopping.
 */
const START_OPTIONS = [
  { label: "朝", time: "6:00", minutes: 360, sub: "昼の虫" },
  { label: "昼", time: "11:00", minutes: 660, sub: "昼の虫" },
  { label: "夕方", time: "17:30", minutes: 1050, sub: "夜の虫が出る" },
  { label: "夜", time: "20:00", minutes: 1200, sub: "ライトで探す" },
] as const;

/**
 * Months the season window (Jul 20 - Nov 10) touches. Picking a
 * month keeps the current day-of-month where the season allows
 * (Aug 5 -> Sep 5; Jul clamps to Jul 20, Nov to Nov 10), restocks
 * the satoyama for that date, and previews its light behind the
 * outing panel. The saved date is the initial selection.
 */
const MONTH_OPTIONS = [7, 8, 9, 10, 11] as const;

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [started, setStarted] = useState(false);
  const [startChoice, setStartChoice] = useState(2); // 夕方17:30
  const [debugMode, setDebugMode] = useState(false);
  // Debug mode (title long-press, never saved): 出かける opens the
  // month/time picker as before, and nothing done in debug mode is
  // written to the save — ending it (or reloading) returns to the
  // pre-debug state. Normal mode is the weekend calendar: it
  // continues from the saved date, weekday and time; a new save
  // starts Jul 20 (Friday) 17:30 at the doorstep.
  const [pickerDebug, setPickerDebug] = useState(false);
  // Short notice after the title long-press toggles debug mode.
  const [debugNotice, setDebugNotice] = useState<string | null>(null);
  const debugNoticeTimer = useRef<number | undefined>(undefined);
  const titlePressTimer = useRef<number | undefined>(undefined);
  const [savedClockMin, setSavedClockMin] = useState(1050);
  const [weekday, setWeekday] = useState<Weekday>(0);
  const weekdayRef = useRef<Weekday>(0);
  const [indoor, setIndoor] = useState(false);
  // Net-shop screen (PC indoors), separate from the field 道具
  // screen which only shows what is owned.
  const [orderOpen, setOrderOpen] = useState(false);
  const startedRef = useRef(false);
  const dayOfYearRef = useRef(DEFAULT_DAY);
  const lastSavedClockRef = useRef<number | null>(null);
  const [debugInfo, setDebugInfo] = useState<string | null>(null);
  const [dayOfYear, setDayOfYear] = useState(DEFAULT_DAY);
  // The single contextual action above the catch button (record at
  // the doorstep, else the nearer of tree/stone), plus its runner-up
  // for when recording cannot be shown (empty cage).
  const [contextAction, setContextAction] = useState<ContextAction | null>(
    null,
  );
  const [contextAlt, setContextAlt] = useState<ContextAction | null>(null);
  const [clock, setClock] = useState("17:30");
  const [phase, setPhase] = useState("夕方");
  const [message, setMessage] = useState<string | null>(null);
  const [catchResult, setCatchResult] = useState<CatchResult | null>(null);
  // Novelty snapshot taken at the catch moment, against the zukan
  // (recorded captures only): an unrecorded catch of the same
  // species does not make this one any less new to the zukan.
  const [catchNovelty, setCatchNovelty] = useState({
    isNew: false,
    isNewMorph: false,
  });
  const [catchBanner, setCatchBanner] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [cageOpen, setCageOpen] = useState(false);
  // Cage-mates eaten since the panel was last opened, shown once
  // inside the panel. Nothing hints at them before it opens.
  const [eatenNotices, setEatenNotices] = useState<EatenNotice[]>([]);
  const [catchActionError, setCatchActionError] = useState<string | null>(
    null,
  );
  // At the bookshelf indoors: the only place recording works.
  const [recordAvailable, setRecordAvailable] = useState(false);
  const [recordedResult, setRecordedResult] = useState<{
    recorded: { speciesId: SpeciesId; count: number; points: number }[];
    total: number;
  } | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);
  const [zukanOpen, setZukanOpen] = useState(false);
  const [zukanOrder, setZukanOrder] = useState(ORDER_GROUPS[0]?.order ?? "バッタ目");
  const [howToOpen, setHowToOpen] = useState(false);
  // Outing screen （出かける -> 月と時間帯を選ぶ -> 里山へ）. The
  // selection previews live behind the panel; going back restores
  // the saved date and the previous start time, confirming saves
  // the chosen date as the season date.
  const [outingOpen, setOutingOpen] = useState(false);
  const [outingDay, setOutingDay] = useState(DEFAULT_DAY);
  const outingBaseRef = useRef({ day: DEFAULT_DAY, startChoice: 2 });
  const outingTouchedRef = useRef(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [expandedSpecies, setExpandedSpecies] = useState<ReadonlySet<SpeciesId>>(
    new Set(),
  );
  // Zukan families （科） are collapsible sections inside each order
  // （目） tab. バッタ目 starts fully closed so its nine families fit
  // in one overview; カメムシ目 has only セミ科, so that one starts
  // open rather than making the player tap through a lone header.
  const [expandedFamilies, setExpandedFamilies] = useState<
    ReadonlySet<string>
  >(new Set(["セミ科"]));
  const [sneaking, setSneaking] = useState(false);
  const [lookMode, setLookMode] = useState(false);
  // FPS-style mouse look in first person. "locked" is real pointer
  // lock; "fallback" is the same controls without it (mouse movement
  // turns the head, left click swings) for frames that refuse the
  // lock. "off" means the mouse is free for the on-screen buttons.
  const [mouseLook, setMouseLook] = useState<"off" | "locked" | "fallback">(
    "off",
  );
  // TouchControls registers its pointer-lock request here so the
  // view-toggle click itself (a user gesture) can engage the lock
  // the moment first person starts.
  const requestLockRef = useRef<(() => void) | null>(null);
  // Refs so the keyboard handler can read availability without
  // re-registering (which would drop held movement keys).
  const contextRef = useRef(contextAction);
  contextRef.current = contextAction;
  const contextAltRef = useRef(contextAlt);
  contextAltRef.current = contextAlt;
  const mouseLookRef = useRef(mouseLook);
  mouseLookRef.current = mouseLook;
  const [playingClip, setPlayingClip] = useState<SpeciesId | null>(null);
  const stopClipRef = useRef<(() => void) | null>(null);
  const messageTimer = useRef<number | undefined>(undefined);
  // Every toast goes through here so it always clears itself.
  // Direct setMessage calls (delivery received, sleep error,
  // box delivered) used to bypass the timer and stick forever.
  const showMessage = (msg: string) => {
    setMessage(msg);
    window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(null), 6400);
  };
  // Sleep fade: black overlay fading in before the calendar
  // advances, back out on waking. sleepFading blocks input for
  // the whole sequence (the overlay also swallows pointers).
  const [sleepFade, setSleepFade] = useState(false);
  const [sleepFading, setSleepFading] = useState(false);
  const sleepFadingRef = useRef(false);
  // Monday-6:00 forced weekend end: the game event lands
  // here; the handler itself is assigned below, once the
  // sleep fade it reuses exists.
  const weekendEndRef = useRef<(() => void) | null>(null);
  const queryClient = useQueryClient();

  const capturesQuery = useQuery({
    queryKey: ["captures"],
    queryFn: () => api.listCaptures({ limit: 500 }),
  });
  const captures = capturesQuery.data?.captures ?? [];
  const capturesRef = useRef(captures);
  capturesRef.current = captures;

  const progressQuery = useQuery({
    queryKey: ["progress"],
    queryFn: () => api.getProgress({}),
  });
  const progressMutation = useMutation({
    mutationFn: (args: {
      dayOfYear?: number;
      clockMin?: number;
      weekday?: Weekday;
      debugMode?: boolean;
    }) => api.setProgress(args),
  });
  const progressMutateRef = useRef(progressMutation.mutate);
  progressMutateRef.current = progressMutation.mutate;

  // Points and tools. The wallet row is created on first read: an
  // existing save starts with the net plus a points grant, a fresh
  // save bare-handed. The equipped tool drives the game model and
  // the catch button label.
  const walletQuery = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api.getWallet({}),
  });
  const wallet = walletQuery.data?.wallet;
  const equippedTool: ToolId = wallet?.equippedTool ?? "hand";
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  useEffect(() => {
    if (!wallet) return;
    gameRef.current?.setTool(wallet.equippedTool);
    gameRef.current?.setEquipment({
      gloves: wallet.items.gloves,
      boots: wallet.items.boots,
      bushwear: wallet.items.bushwear,
      headlamp: wallet.items.headlamp,
    });
    gameRef.current?.setDeliveryBox(wallet.delivered.length > 0);
  }, [wallet]);
  const cageQuery = useQuery({
    queryKey: ["cage"],
    queryFn: () => api.getCage({}),
  });
  const cage: CageItem[] = cageQuery.data?.cage ?? [];
  const cageCapacity = cageQuery.data?.capacity ?? 5;
  const cageCount = cageQuery.data?.cageCount ?? 1;
  const cageTotalCapacity = cageCapacity * cageCount;
  const releaseMutation = useMutation({
    mutationFn: (captureId: number) => api.releaseCageItem({ captureId }),
    onSuccess: (result) => {
      queryClient.setQueryData(["cage"], {
        cage: result.cage,
        capacity: result.capacity,
        cageCount: result.cageCount,
      });
    },
  });
  const addToCageMutation = useMutation({
    mutationFn: (args: {
      item: CageItem;
      cageIndex?: CageIndex;
      replaceCaptureId?: number;
    }) => api.addToCage(args),
    onSuccess: (result) => {
      queryClient.setQueryData(["cage"], {
        cage: result.cage,
        capacity: result.capacity,
        cageCount: result.cageCount,
      });
    },
  });
  const homeRecordMutation = useMutation({
    mutationFn: () => api.recordCage({}),
    onSuccess: (result) => {
      queryClient.setQueryData(["cage"], {
        cage: result.cage,
        capacity: result.capacity,
        cageCount: result.cageCount,
      });
      queryClient.setQueryData(["wallet"], { wallet: result.wallet });
      setRecordedResult({ recorded: result.recorded, total: result.total });
      // Recording at home is what adds zukan entries.
      void queryClient.invalidateQueries({ queryKey: ["captures"] });
      gameRef.current?.audio.ensureContext();
      gameRef.current?.audio.catchChime();
    },
  });
  const orderToolMutation = useMutation({
    mutationFn: (tool: "net" | "longnet") => api.orderTool({ tool }),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], result);
      setShopError(null);
      gameRef.current?.audio.ensureContext();
      gameRef.current?.audio.catchChime();
    },
    onError: (error) => {
      setShopError(
        error instanceof Error
          ? error.message
          : "買えなかった",
      );
    },
  });
  const equipMutation = useMutation({
    mutationFn: (tool: ToolId) => api.equipTool({ tool }),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], result);
      setShopError(null);
    },
    onError: (error) => {
      setShopError(
        error instanceof Error
          ? error.message
          : "持ち替えられなかった",
      );
    },
  });

  const orderItemMutation = useMutation({
    mutationFn: (item: ItemId) => api.orderItem({ item }),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], result);
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      setShopError(null);
      gameRef.current?.audio.ensureContext();
      gameRef.current?.audio.catchChime();
    },
    onError: (error) => {
      setShopError(error instanceof Error ? error.message : "買えなかった");
    },
  });
  // Debug mode only: free ownership toggles and point grants.
  // Session-only: discarded when debug mode ends.
  const debugOwnershipMutation = useMutation({
    mutationFn: (args: {
      tool?: "net" | "longnet";
      item?: ItemId;
      owned: boolean;
    }) => api.debugSetOwnership(args),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], result);
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      setShopError(null);
    },
    onError: (error) => {
      setShopError(error instanceof Error ? error.message : "切り替えられなかった");
    },
  });
  const debugPointsMutation = useMutation({
    mutationFn: () => api.debugAddPoints({ amount: 10000 }),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], result);
      setShopError(null);
    },
    onError: (error) => {
      setShopError(error instanceof Error ? error.message : "付与できなかった");
    },
  });

  // Open the doorstep box: everything in it is received at once,
  // but a delivered net / long net is not auto-equipped.
  const openDeliveryMutation = useMutation({
    mutationFn: () => api.openDelivery({}),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], { wallet: result.wallet });
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      gameRef.current?.setDeliveryBox(false);
      if (result.received.length > 0) {
        showMessage(`${result.received.join("、")}を受け取った`);
        gameRef.current?.audio.ensureContext();
        gameRef.current?.audio.catchChime();
      }
    },
  });

  // Sleep in the bed: the save layer advances the weekend
  // calendar and delivers orders on a Friday wake-up.
  const sleepMutation = useMutation({
    mutationFn: (args: {
      dayOfYear: number;
      weekday: Weekday;
      clockMin: number;
    }) => api.sleep(args),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], { wallet: result.wallet });
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      setWeekday(result.weekday);
      weekdayRef.current = result.weekday;
      setDayOfYear(result.dayOfYear);
      dayOfYearRef.current = result.dayOfYear;
      setSavedClockMin(result.clockMin);
      lastSavedClockRef.current = result.clockMin;
      gameRef.current?.applySleep(result);
    },
    onError: (error) => {
      showMessage(error instanceof Error ? error.message : "まだ眠くない。21時以降に寝れます");
    },
  });

  // Forced weekend end (Monday 6:00 without sleeping): the
  // save layer skips the workdays to Friday 17:30 with
  // deliveries, same landing as a Sunday-night sleep; the
  // player steps out at the doorstep instead of waking by
  // the bed.
  const weekendEndMutation = useMutation({
    mutationFn: (args: {
      dayOfYear: number;
      weekday: Weekday;
      clockMin: number;
    }) => api.endWeekend(args),
    onSuccess: (result) => {
      queryClient.setQueryData(["wallet"], { wallet: result.wallet });
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      setWeekday(result.weekday);
      weekdayRef.current = result.weekday;
      setDayOfYear(result.dayOfYear);
      dayOfYearRef.current = result.dayOfYear;
      setSavedClockMin(result.clockMin);
      lastSavedClockRef.current = result.clockMin;
      gameRef.current?.applySleep(result, true);
    },
    onError: (error) => {
      showMessage(error instanceof Error ? error.message : "まだ週末");
    },
  });

  // Restore the saved season date and time once loaded.
  const savedDay = progressQuery.data?.dayOfYear;
  const savedProgressClock = progressQuery.data?.clockMin;
  const savedWeekday = progressQuery.data?.weekday;
  const savedPickerDebug = progressQuery.data?.debugMode; // always false on load
  useEffect(() => {
    if (savedProgressClock != null) {
      setSavedClockMin(savedProgressClock);
      if (!startedRef.current) {
        gameRef.current?.setPreviewTime(savedProgressClock);
      }
    }
    if (savedWeekday != null) {
      setWeekday(savedWeekday);
      weekdayRef.current = savedWeekday;
      gameRef.current?.setWeekday(savedWeekday);
    }
    if (savedPickerDebug != null) setPickerDebug(savedPickerDebug);
  }, [savedProgressClock, savedWeekday, savedPickerDebug]);
  const outingOpenRef = useRef(false);
  outingOpenRef.current = outingOpen;
  useEffect(() => {
    if (savedDay == null) return;
    gameRef.current?.setDate(savedDay);
    // If the outing screen was opened before the save loaded and
    // the player has not picked a month yet, the saved date is
    // still the initial selection.
    if (outingOpenRef.current && !outingTouchedRef.current) {
      outingBaseRef.current.day = savedDay;
      setOutingDay(savedDay);
    }
  }, [savedDay]);

  const resetMutation = useMutation({
    mutationFn: () => api.resetSave({}),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["captures"] });
      void queryClient.invalidateQueries({ queryKey: ["progress"] });
      queryClient.setQueryData(["wallet"], { wallet: result.wallet });
      void queryClient.invalidateQueries({ queryKey: ["cage"] });
      gameRef.current?.setTool(result.wallet.equippedTool);
      setExpandedSpecies(new Set());
      setDayOfYear(result.dayOfYear);
      dayOfYearRef.current = result.dayOfYear;
      setSavedClockMin(result.clockMin);
      setWeekday(result.weekday);
      weekdayRef.current = result.weekday;
      gameRef.current?.setWeekday(result.weekday);
      setPickerDebug(result.debugMode);
      lastSavedClockRef.current = result.clockMin;
      gameRef.current?.setDate(result.dayOfYear);
      gameRef.current?.setPreviewTime(result.clockMin);
      setResetError(null);
      setResetDone(true);
    },
    onError: () => {
      setResetError("リセットできなかった");
    },
  });

  const recordMutation = useMutation({
    mutationFn: (result: CatchResult) =>
      api.recordCapture({
        speciesId: result.speciesId,
        sizeMm: result.sizeMm,
        sex: result.sex,
        morph: result.morph,
        habitat: result.habitat,
        gameTime: result.gameTime,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["captures"] });
      // The visible cage count is deliberately not refreshed here:
      // a cage-mate eaten in the meantime is only reported when
      // the cage panel opens. The card reads the current cage
      // from this result for its full/swap decision.
    },
  });
  const recordMutateRef = useRef(recordMutation.mutate);
  recordMutateRef.current = recordMutation.mutate;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Friday delivery outside sleep: the debug 翌週へ skip, the
    // clock rolling into Friday, and the season wrap all land
    // here. In a debug session this writes only to the session
    // overlay, so the delivery is discarded with the session.
    const deliverPendingOrders = () => {
      void api.deliverOrders({}).then((result) => {
        queryClient.setQueryData(["wallet"], { wallet: result.wallet });
        void queryClient.invalidateQueries({ queryKey: ["cage"] });
        if (result.delivered.length > 0) {
          gameRef.current?.showDeliveryBox();
          showMessage("玄関に段ボールが届いた");
        }
      });
    };
    const game = new Game(canvas, {
      onClock: (label, ph, minutes, wd) => {
        setClock(label);
        setPhase(ph);
        setWeekday(wd);
        weekdayRef.current = wd;
        // Normal mode continues from the saved time, so keep it
        // saved as the clock runs (every 5 game minutes is plenty;
        // the date itself is saved at midnight via onDate).
        if (startedRef.current) {
          const last = lastSavedClockRef.current;
          if (last == null || Math.abs(minutes - last) >= 5) {
            lastSavedClockRef.current = minutes;
            progressMutateRef.current({
              dayOfYear: dayOfYearRef.current,
              clockMin: minutes,
              weekday: weekdayRef.current,
            });
          }
        }
      },
      onCatchStart: () => {
        // The in-world catch action plays first; the card comes after.
        setCatchBanner(true);
      },
      onCatch: (result) => {
        setCatchBanner(false);
        const before = capturesRef.current;
        setCatchNovelty({
          isNew: !before.some((c) => c.speciesId === result.speciesId),
          isNewMorph:
            result.morph != null &&
            !before.some(
              (c) =>
                c.speciesId === result.speciesId && c.morph === result.morph,
            ),
        });
        setCatchActionError(null);
        setCatchResult(result);
        // The world pauses for the card, but the surrounding
        // insects keep singing quietly while it is read.
        game.setPaused(true, { keepVoices: true });
        // Save the catch right away so its record points are fixed;
        // the zukan entry itself waits until it is recorded at
        // home. A failure shows on the card, whose button retries.
        recordMutateRef.current(result);
      },
      onMessage: (msg) => {
        showMessage(msg);
      },
      onDate: (day, _label, save, wd) => {
        setDayOfYear(day);
        dayOfYearRef.current = day;
        setWeekday(wd);
        weekdayRef.current = wd;
        if (save)
          progressMutateRef.current({ dayOfYear: day, weekday: wd });
      },
      onSeasonWrap: deliverPendingOrders,
      onFridayDelivery: deliverPendingOrders,
      onContextAction: (action, alt, isIndoor) => {
        setContextAction(action);
        setContextAlt(alt);
        setIndoor(isIndoor);
        setRecordAvailable(action === "zukan" || alt === "zukan");
      },
      onWeekendEnd: () => {
        weekendEndRef.current?.();
      },
      onCageTick: () => {
        // Cage predation gives no advance warning and no badge:
        // the loss is recorded in the save and reported when the
        // cage panel is next opened. The visible count is not
        // refreshed here either.
        void api.tickCagePredation({});
      },
      onDebugInfo: (info) => setDebugInfo(info),
      onLookMode: (looking) => setLookMode(looking),
      onAudioRebuilt: () => {
        // The audio graph was rebuilt after an app switch; any
        // zukan clip that was playing died with the old context.
        stopClipRef.current?.();
        stopClipRef.current = null;
        setPlayingClip(null);
      },
    });
    gameRef.current = game;
    // If the wallet loaded before the game existed (or the game is
    // recreated), the equipped tool must still reach the model —
    // otherwise the title shows a bare hand while the save says
    // otherwise, and the catch reach would be the hand's.
    if (walletRef.current) {
      game.setTool(walletRef.current.equippedTool);
      game.setEquipment({
        gloves: walletRef.current.items.gloves,
        boots: walletRef.current.items.boots,
        bushwear: walletRef.current.items.bushwear,
        headlamp: walletRef.current.items.headlamp,
      });
      game.setDeliveryBox(walletRef.current.delivered.length > 0);
    }
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  // Keyboard controls (desktop extra; touch is primary)
  useEffect(() => {
    if (!started) return;
    const keys = new Set<string>();
    const applyKeys = () => {
      let x = 0;
      let y = 0;
      if (keys.has("a") || (!lookMode && keys.has("arrowleft"))) x -= 1;
      if (keys.has("d") || (!lookMode && keys.has("arrowright"))) x += 1;
      if (keys.has("w") || (!lookMode && keys.has("arrowup"))) y -= 1;
      if (keys.has("s") || (!lookMode && keys.has("arrowdown"))) y += 1;
      gameRef.current?.setMove(x, y);
    };
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "l" || key === "f") {
        gameRef.current?.setLookMode(!lookMode);
        return;
      }
      if (key === "escape" && lookMode) {
        // While mouse look is on, Esc only frees the mouse; a second
        // Esc leaves first person. (With real pointer lock the
        // browser usually eats Esc itself and the lock-change event
        // turns mouse look off; this covers the fallback and any
        // browser that does deliver the key.)
        if (mouseLookRef.current === "locked") document.exitPointerLock();
        else if (mouseLookRef.current === "fallback") setMouseLook("off");
        else gameRef.current?.setLookMode(false);
        return;
      }
      if (lookMode && key.startsWith("arrow")) {
        // Arrows turn the head; WASD still walks (head-relative).
        const turn: Record<string, [number, number]> = {
          arrowleft: [-30, 0],
          arrowright: [30, 0],
          arrowup: [0, -20],
          arrowdown: [0, 20],
        };
        const delta = turn[key];
        if (delta) {
          e.preventDefault();
          gameRef.current?.lookDrag(delta[0], delta[1]);
        }
        return;
      }
      if (key === " ") {
        e.preventDefault();
        gameRef.current?.swingTool();
        return;
      }
      if (key === "e") {
        // The contextual action, for when the mouse is captured
        // (pointer lock) and the on-screen button can't be clicked.
        runContextRef.current(contextRef.current);
        return;
      }
      if (key === "shift") {
        setSneaking(true);
        gameRef.current?.setSneak(true);
        return;
      }
      keys.add(key);
      applyKeys();
    };
    const up = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "shift") {
        setSneaking(false);
        gameRef.current?.setSneak(false);
        return;
      }
      keys.delete(key);
      applyKeys();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      gameRef.current?.setMove(0, 0);
    };
  }, [started, lookMode]);

  const selectStart = (index: number) => {
    setStartChoice(index);
    const option = START_OPTIONS[index];
    if (option) gameRef.current?.setPreviewTime(option.minutes);
  };

  const startGame = async (minutes: number, wd: Weekday = weekdayRef.current) => {
    setStarted(true);
    startedRef.current = true;
    lastSavedClockRef.current = minutes;
    gameRef.current?.setTool(equippedTool);
    if (walletRef.current) {
      gameRef.current?.setEquipment({
        gloves: walletRef.current.items.gloves,
        boots: walletRef.current.items.boots,
        bushwear: walletRef.current.items.bushwear,
        headlamp: walletRef.current.items.headlamp,
      });
    }
    await gameRef.current?.start(minutes, wd);
    // The outing starts overhead; 視点切替 drops to eye level
    // (first person) whenever the player wants it.
  };

  /** 出かける: open the month / time-of-day picker, saved date first. */
  const openOuting = () => {
    outingBaseRef.current = { day: dayOfYear, startChoice };
    outingTouchedRef.current = false;
    setOutingDay(dayOfYear);
    // Preview the currently chosen start time behind the panel.
    const option = START_OPTIONS[startChoice] ?? START_OPTIONS[2];
    gameRef.current?.setPreviewTime(option.minutes);
    setOutingOpen(true);
  };

  /** Pick a month: keep the day-of-month, preview that date's light. */
  const selectMonth = (month: number) => {
    outingTouchedRef.current = true;
    const day = dayOfYearFor(month, monthDay(outingDay).day);
    setOutingDay(day);
    gameRef.current?.setDate(day);
  };

  /** Back to the title: undo the previewed date and start time. */
  const closeOuting = () => {
    const base = outingBaseRef.current;
    setOutingOpen(false);
    setStartChoice(base.startChoice);
    gameRef.current?.setDate(base.day);
    const option = START_OPTIONS[base.startChoice] ?? START_OPTIONS[2];
    gameRef.current?.setPreviewTime(option.minutes);
  };

  /** Confirm (debug mode): the chosen month/time apply to the
   *  debug session only; the real save keeps its date and time. */
  const confirmOuting = () => {
    setOutingOpen(false);
    const option = START_OPTIONS[startChoice] ?? START_OPTIONS[2];
    progressMutation.mutate({
      dayOfYear: outingDay,
      clockMin: option.minutes,
      weekday: 0,
    });
    void startGame(option.minutes, 0);
  };

  /** 出かける: debug mode picks month/time; normal mode just
   *  continues from the saved date and time. */
  const goOuting = () => {
    if (pickerDebug) openOuting();
    else void startGame(savedClockMin, weekdayRef.current);
  };

  const togglePickerDebug = () => {
    const next = !pickerDebug;
    setPickerDebug(next);
    // Ending debug mode discards everything done in it, so refresh
    // every save-backed view from the restored pre-debug save.
    progressMutation.mutate(
      { debugMode: next },
      {
        onSuccess: (result) => {
          void queryClient.invalidateQueries({ queryKey: ["wallet"] });
          void queryClient.invalidateQueries({ queryKey: ["captures"] });
          void queryClient.invalidateQueries({ queryKey: ["cage"] });
          void queryClient.invalidateQueries({ queryKey: ["progress"] });
          setDayOfYear(result.dayOfYear);
          dayOfYearRef.current = result.dayOfYear;
          setSavedClockMin(result.clockMin);
          setWeekday(result.weekday);
          weekdayRef.current = result.weekday;
          gameRef.current?.setWeekday(result.weekday);
          lastSavedClockRef.current = result.clockMin;
          gameRef.current?.setDate(result.dayOfYear);
          gameRef.current?.setPreviewTime(result.clockMin);
          setShopError(null);
        },
      },
    );
    setDebugNotice(next ? "デバッグ：オン" : "デバッグ：オフ");
    window.clearTimeout(debugNoticeTimer.current);
    debugNoticeTimer.current = window.setTimeout(
      () => setDebugNotice(null),
      2200,
    );
  };
  // Debug mode entry: long-press the title text (no visible
  // toggle). A short press does nothing.
  const titlePressStart = () => {
    window.clearTimeout(titlePressTimer.current);
    titlePressTimer.current = window.setTimeout(togglePickerDebug, 700);
  };
  const titlePressEnd = () => {
    window.clearTimeout(titlePressTimer.current);
  };

  // Tell the game when a picker debug session is running,
  // so the Monday-6:00 weekend end does not fire while time
  // is being advanced freely. pickerDebug only flips after
  // the save layer has restored the real save on the way
  // out, so the game never sees the debug clock unguarded.
  useEffect(() => {
    gameRef.current?.setDebugSession(pickerDebug);
  }, [pickerDebug]);

  const startOption = START_OPTIONS[startChoice] ?? START_OPTIONS[2];

  /** 朝・昼・夕方・夜の4択 (the outing screen). */
  const startOptionsGrid = (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="出かける時刻">
      {START_OPTIONS.map((option, index) => {
        const selected = index === startChoice;
        return (
          <button
            key={option.label}
            type="button"
            aria-label={`${option.label}${option.time}に出かける時刻を選ぶ`}
            aria-pressed={selected}
            onClick={() => selectStart(index)}
            className={`rounded-2xl border px-3 py-2.5 text-left backdrop-blur-sm landscape:py-2 ${
              selected
                ? "border-[#ffb84d] bg-[#ffb84d]/22"
                : "border-[#3d4a78] bg-[#1e2747]/88 active:bg-[#232a4a]"
            }`}
          >
            <span className="flex items-baseline gap-1.5">
              <span
                className={`text-base font-bold ${selected ? "text-[#ffb84d]" : ""}`}
               
              >
                {option.label}
              </span>
              <span className="text-sm tabular-nums text-[#d8d2c0]">
                {option.time}
              </span>
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-[#b9b4a4] landscape:hidden">
              {option.sub}
            </span>
          </button>
        );
      })}
    </div>
  );

  /** 7月〜11月の5択 (the outing screen). */
  const outingMonth = monthDay(outingDay).month;
  const monthOptionsGrid = (
    <div className="grid grid-cols-5 gap-2" role="group" aria-label="出かける月">
      {MONTH_OPTIONS.map((month) => {
        const selected = month === outingMonth;
        const day = dayOfYearFor(month, monthDay(outingDay).day);
        return (
          <button
            key={month}
            type="button"
            aria-label={`${month}月を選ぶ（${dateLabel(day)}）`}
            aria-pressed={selected}
            onClick={() => selectMonth(month)}
            className={`rounded-2xl border px-1 py-2.5 text-center backdrop-blur-sm landscape:py-2 ${
              selected
                ? "border-[#ffb84d] bg-[#ffb84d]/22"
                : "border-[#3d4a78] bg-[#1e2747]/88 active:bg-[#232a4a]"
            }`}
          >
            <span
              className={`block text-base font-bold ${selected ? "text-[#ffb84d]" : ""}`}
             
            >
              {month}月
            </span>
            <span className="mt-0.5 block text-[11px] tabular-nums text-[#b9b4a4]">
              {seasonWord(day)}
            </span>
          </button>
        );
      })}
    </div>
  );

  const startDebug = async () => {
    setStarted(true);
    setDebugMode(true);
    await gameRef.current?.startDebug();
  };

  const toggleSneak = () => {
    const next = !sneaking;
    setSneaking(next);
    gameRef.current?.setSneak(next);
  };

  const openShop = () => {
    setShopError(null);
    setOrderOpen(false);
    setShopOpen(true);
    gameRef.current?.setPaused(true);
  };
  const openOrder = () => {
    setShopError(null);
    setOrderOpen(true);
    setShopOpen(true);
    gameRef.current?.setPaused(true);
  };
  const closeShop = () => {
    setShopOpen(false);
    setOrderOpen(false);
    if (!catchResult) gameRef.current?.setPaused(false);
  };

  /**
   * Sleep with a fade: darken over ~1s, advance the calendar
   * (sleepMutation -> applySleep, incl. the Sunday->Friday week
   * skip and deliveries) while black, then brighten over ~1s.
   * Input is blocked throughout: the overlay swallows pointers
   * and the world is paused, so keys/joystick do nothing.
   */
  const runSleepFade = async (
    game: Game,
    advance: () => Promise<void>,
  ) => {
    if (sleepFadingRef.current) return;
    sleepFadingRef.current = true;
    setSleepFading(true);
    game.setMove(0, 0);
    game.setPaused(true);
    // Next frame so the overlay mounts at opacity 0 and the
    // transition actually runs.
    await new Promise((r) => requestAnimationFrame(r));
    setSleepFade(true);
    await new Promise((r) => window.setTimeout(r, 1050));
    try {
      await advance();
    } catch {
      // onError already showed the message; just fade back in.
    }
    setSleepFade(false);
    await new Promise((r) => window.setTimeout(r, 1050));
    setSleepFading(false);
    sleepFadingRef.current = false;
    if (!catchResult) game.setPaused(false);
  };

  const startSleep = (game: Game) =>
    runSleepFade(game, async () => {
      await sleepMutation.mutateAsync(game.calendarState);
    });

  // Monday 6:00 without sleeping: same fade, workdays
  // skipped to Friday evening, one short line as the light
  // comes back (the toast's usual 6.4s).
  weekendEndRef.current = () => {
    const game = gameRef.current;
    if (!game) return;
    void runSleepFade(game, async () => {
      await weekendEndMutation.mutateAsync(game.calendarState);
      showMessage("月曜だ。仕事に行こう");
    });
  };

  /** Run the contextual action (button or E key). */
  const runContext = (action: ContextAction | null) => {
    const game = gameRef.current;
    if (!game || !action || sleepFadingRef.current) return;
    if (action === "shake") game.shakeBranch();
    else if (action === "stone") game.flipStone();
    else if (action === "log") game.flipLog();
    else if (action === "box") openDeliveryMutation.mutate();
    else if (action === "enter") game.enterHouse();
    else if (action === "leave") game.leaveHouse();
    else if (action === "pc") openOrder();
    else if (action === "zukan") openCage();
    else if (action === "bed") {
      if (game.trySleep()) void startSleep(game);
    }
  };
  const runContextRef = useRef(runContext);
  runContextRef.current = runContext;

  const openCage = () => {
    // Refresh on open, and collect any eaten cage-mates to report
    // inside the panel — the first and only place they surface.
    void api.consumeEatenNotices({}).then((result) => {
      setEatenNotices(result.eaten);
    });
    void queryClient.invalidateQueries({ queryKey: ["cage"] });
    setRecordedResult(null);
    setCageOpen(true);
    gameRef.current?.setPaused(true);
  };
  const closeCage = () => {
    setCageOpen(false);
    setRecordedResult(null);
    setEatenNotices([]);
    if (!catchResult) gameRef.current?.setPaused(false);
  };

  const openZukan = () => {
    setZukanOpen(true);
    gameRef.current?.setPaused(true);
  };
  const closeZukan = () => {
    stopClipRef.current?.();
    stopClipRef.current = null;
    setPlayingClip(null);
    setZukanOpen(false);
    // Unpause whatever was behind the zukan — including the start screen.
    // Leaving the pause set before the game starts froze the first evening:
    // start() began the render loop but update() stayed skipped.
    if (!catchResult) gameRef.current?.setPaused(false);
  };

  const playClip = (id: SpeciesId) => {
    const game = gameRef.current;
    if (!game) return;
    if (playingClip === id) {
      stopClipRef.current?.();
      stopClipRef.current = null;
      setPlayingClip(null);
      return;
    }
    stopClipRef.current?.();
    game.audio.ensureContext();
    void game.audio.loadBuffers();
    stopClipRef.current = game.audio.playClip(id, () => setPlayingClip(null));
    setPlayingClip(id);
  };

  // The catch card's two choices: keep the insect in the cage
  // (swapping out a chosen cage-mate when full), or release it.
  // Only a kept insect recorded at home reaches the zukan and
  // pays points; a released one leaves neither.
  const closeCatch = async (
    choice:
      | { cageIndex: CageIndex }
      | "release"
      | { replaceCaptureId: number; cageIndex: CageIndex },
  ) => {
    if (!catchResult) return;
    stopClipRef.current?.();
    stopClipRef.current = null;
    setPlayingClip(null);
    if (recordMutation.isError) {
      // The automatic save failed; the card's button retries it and
      // only closes once the record is in.
      try {
        await recordMutation.mutateAsync(catchResult);
      } catch {
        return; // error stays on the card for another retry
      }
      return; // record is in; the keep/release choice comes next
    }
    if (choice !== "release") {
      const item = recordMutation.data?.cageItem;
      if (!item) return;
      try {
        await addToCageMutation.mutateAsync({
          item,
          cageIndex: choice.cageIndex,
          replaceCaptureId:
            "replaceCaptureId" in choice ? choice.replaceCaptureId : undefined,
        });
      } catch (error) {
        setCatchActionError(
          error instanceof Error
            ? error.message
            : "かごに入れられなかった",
        );
        return;
      }
    }
    setCatchResult(null);
    setCatchActionError(null);
    recordMutation.reset();
    gameRef.current?.setPaused(false);
  };

  const caughtSpecies = new Set(captures.map((c) => c.speciesId));
  // Zukan counts per order （目） tab: species recorded / total and
  // morphs recorded / total, derived from ORDER_GROUPS so a future
  // order tab needs no counting code of its own.
  const orderStats = ORDER_GROUPS.map((group) => {
    const species = SPECIES.filter((sp) => group.families.includes(sp.family));
    const morphTotalInOrder = species.reduce(
      (n, sp) => n + (sp.morphs?.length ?? 0),
      0,
    );
    const morphCaughtInOrder = new Set(
      captures
        .filter(
          (c) =>
            c.morph != null &&
            species.some((sp) => sp.id === c.speciesId),
        )
        .map((c) => `${c.speciesId}:${c.morph}`),
    ).size;
    return {
      ...group,
      species,
      caught: species.filter((sp) => caughtSpecies.has(sp.id)).length,
      morphTotal: morphTotalInOrder,
      morphCaught: morphCaughtInOrder,
    };
  });
  const activeOrder =
    orderStats.find((g) => g.order === zukanOrder) ?? orderStats[0];
  const shownContext: ContextAction | null = contextAction;
  const controlsVisible =
    started && !catchResult && !zukanOpen && !shopOpen && !cageOpen && !catchBanner;

  // Full width, not the default portrait column: in landscape the
  // satoyama, HUD and controls use the whole wide screen.
  return (
    <OneScreen maxWidth="100%" className="bg-[#141a33] text-[#f2ead8]">
      <OneScreen.Fill
        className={`relative overflow-hidden ${
          mouseLook === "fallback" ? "mouse-look-fallback" : ""
        }`}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none select-none"
          aria-label="里山の3Dマップ"
        />

        {/* HUD (in game only; the title screen has its own menu).
            Fixed places, nothing stacks: date/time and points in
            one pill at top center, 図鑑 at top right. */}
        {started && (
        <div className="hud-bar pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3 pt-safe">
          <div className="hidden w-28 shrink-0 sm:block" aria-hidden="true" />
          <div className="flex max-w-[calc(100vw-9.5rem)] flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-2xl bg-[#141a33]/70 px-3 py-1.5 backdrop-blur-sm sm:max-w-none">
            <span className="whitespace-nowrap text-xs text-[#b9b4a4]">
              {dateLabel(dayOfYear)}（{WEEKDAY_LABELS[weekday]}）
              <span className="hidden min-[430px]:inline">
                ・{seasonWord(dayOfYear)}
              </span>
            </span>
            <span className="hud-clock whitespace-nowrap text-lg font-semibold tabular-nums">
              {clock}
            </span>
            <span className="whitespace-nowrap text-sm text-[#ffb84d]">{phase}</span>
            {wallet && !debugMode && (
              <span className="whitespace-nowrap text-xs font-semibold text-[#ffb84d]">
                {wallet.points}ポイント
              </span>
            )}
            {pickerDebug && !debugMode && !catchResult && !zukanOpen && !shopOpen && (
              <button
                type="button"
                aria-label="ゲーム内時間を30分進める"
                onClick={() => gameRef.current?.advanceTime(30)}
                className="time-skip-btn pointer-events-auto whitespace-nowrap rounded-full bg-[#232a4a]/80 px-2.5 py-1 text-[11px] font-medium text-[#d8d2c0] active:bg-[#2c3460]"
              >
                30分進める
              </button>
            )}
            {pickerDebug && !debugMode && (
              <button
                type="button"
                aria-label="翌週へ進める"
                onClick={() => {
                  gameRef.current?.advanceWeek();
                  setCatchBanner(false);
                }}
                className="time-skip-btn pointer-events-auto whitespace-nowrap rounded-full bg-[#232a4a]/80 px-2.5 py-1 text-[11px] font-medium text-[#d8d2c0] active:bg-[#2c3460]"
              >
                翌週へ
              </button>
            )}
          </div>
          <div className="pointer-events-auto flex shrink-0 items-start gap-2">
            {!debugMode && (
              <button
                type="button"
                aria-label="図鑑を開く"
                onClick={openZukan}
                className="hud-btn whitespace-nowrap rounded-xl bg-[#141a33]/70 px-3.5 py-2 text-sm font-medium backdrop-blur-sm active:bg-[#232a4a]"
              >
                図鑑
              </button>
            )}
            {debugMode && (
              <button
                type="button"
                aria-label="音位置デバッグを終了する"
                onClick={() => window.location.reload()}
                className="whitespace-nowrap rounded-xl bg-[#87a860] px-3.5 py-2 text-sm font-bold text-[#14240c] active:bg-[#769552]"
              >
                終了
              </button>
            )}
          </div>
        </div>
        )}

        {/* Sound-position debug readout */}
        {debugMode && debugInfo && (
          <div className="pointer-events-none absolute left-3 top-16 z-20 rounded-xl bg-[#141a33]/82 px-3.5 py-2 backdrop-blur-sm">
            <p className="text-[11px] font-bold tracking-widest text-[#87a860]">
              音位置デバッグ（画面基準）
            </p>
            <p className="whitespace-pre-line text-[13px] leading-relaxed tabular-nums">
              {debugInfo}
            </p>
          </div>
        )}

        {/* Catch banner, while the in-world catch action plays */}
        {catchBanner && (
          <div className="pointer-events-none absolute inset-x-0 top-[18%] z-20 flex justify-center px-4">
            <p
              className="catch-banner-pop catch-banner-text text-5xl font-bold text-[#ffb84d] drop-shadow-[0_3px_10px_rgba(20,26,51,0.85)]"
             
            >
              捕れた！
            </p>
          </div>
        )}

        {/* Message toast: up to two wrapped lines at top center,
            under the HUD pill. Never ellipsized (v0.6.5). */}
        {message && started && !catchResult && !catchBanner && (
          <div className="message-toast pointer-events-none absolute inset-x-0 top-28 z-20 flex justify-center px-4 landscape:top-20">
            <p className="max-w-[min(92vw,34rem)] break-words rounded-2xl bg-[#141a33]/78 px-4 py-1.5 text-center text-sm leading-snug backdrop-blur-sm landscape:max-w-[min(70vw,34rem)]">
              {message}
            </p>
          </div>
        )}

        {/* Sleep fade overlay: above everything, blocks input
            while fading (pointer events on, unlike the toasts). */}
        {sleepFading && (
          <div
            aria-hidden
            className="absolute inset-0 z-50 bg-black transition-opacity duration-1000 ease-in-out"
            style={{ opacity: sleepFade ? 1 : 0 }}
          />
        )}

        {/* Title screen: big title over the dusk satoyama and just
            three buttons — 遊び方・図鑑・出かける — plus a small
            save-reset link under them (confirmation dialog guards
            it). Month and time of day are picked on the outing
            screen behind 出かける; debug lives in 遊び方. */}
        {!started && (
          <div className="absolute inset-0 z-20 flex flex-col landscape:flex-row landscape:items-center">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[46%] bg-gradient-to-b from-[#141a33]/78 via-[#141a33]/34 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-[#141a33]/90 via-[#141a33]/45 to-transparent" />
            <div className="title-in relative px-6 pt-safe-or-10 text-center landscape:flex-1 landscape:pl-safe-or-10 landscape:pt-0 landscape:text-left">
              <p className="text-xs font-medium tracking-[0.35em] text-[#ffb84d] drop-shadow-[0_1px_6px_rgba(20,26,51,0.9)]">
                {dateLabel(dayOfYear)}・{seasonWord(dayOfYear)}の里山
              </p>
              {/* Long-press the title to toggle debug mode. */}
              <h1
                className="title-heading mt-3 touch-none select-none text-[clamp(2.5rem,11.5vw,4.25rem)] font-bold leading-[1.12] drop-shadow-[0_4px_18px_rgba(20,26,51,0.85)] landscape:text-[clamp(2rem,11vh,3.5rem)]"
               
                onPointerDown={titlePressStart}
                onPointerUp={titlePressEnd}
                onPointerLeave={titlePressEnd}
                onPointerCancel={titlePressEnd}
                onContextMenu={(e) => e.preventDefault()}
              >
                とびだせ
                <br />
                <span className="whitespace-nowrap">
                  <span className="text-[#ffb84d]">バッタ目</span>の茂み
                </span>
              </h1>
              <div
                aria-hidden="true"
                className="mx-auto mt-4 flex items-center justify-center gap-2 landscape:mx-0 landscape:justify-start"
              >
                <span className="h-px w-10 bg-[#f2ead8]/50" />
                <span className="h-1.5 w-1.5 rounded-full bg-[#ffb84d]" />
                <span className="h-px w-10 bg-[#f2ead8]/50" />
              </div>
            </div>
            <div className="flex-1 landscape:hidden" />
            <div className="title-menu-in title-menu relative mx-auto w-full max-w-md px-6 pb-safe-or-8 landscape:mx-0 landscape:w-80 landscape:shrink-0 landscape:pb-0 landscape:pr-safe-or-8">
              <button
                type="button"
                aria-label={
                  pickerDebug
                    ? "出かける（月と時間帯を選ぶ）"
                    : "出かける（続きから）"
                }
                onClick={goOuting}
                className="w-full rounded-2xl bg-[#ffb84d] py-4 text-lg font-bold text-[#2a1e08] shadow-[0_10px_28px_rgba(20,26,51,0.55)] active:bg-[#f5a83a] landscape:py-3"
              >
                出かける
              </button>
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  aria-label="遊び方を見る"
                  onClick={() => setHowToOpen(true)}
                  className="flex-1 rounded-2xl border border-[#3d4a78] bg-[#1e2747]/88 py-3 text-base font-medium backdrop-blur-sm active:bg-[#232a4a]"
                >
                  遊び方
                </button>
                <button
                  type="button"
                  aria-label="図鑑を見る"
                  onClick={openZukan}
                  className="flex-1 rounded-2xl border border-[#3d4a78] bg-[#1e2747]/88 py-3 text-base font-medium backdrop-blur-sm active:bg-[#232a4a]"
                >
                  図鑑
                  <span className="ml-1.5 text-xs text-[#b9b4a4]">
                    {caughtSpecies.size}/{SPECIES.length}種
                  </span>
                </button>
              </div>
              {wallet && (
                <p className="mt-3 text-center text-xs text-[#d8d2c0] drop-shadow-[0_1px_6px_rgba(20,26,51,0.9)]">
                  {wallet.justGranted
                    ? `網と${wallet.grantPoints}ポイント付きで開始`
                    : `所持${wallet.points}ポイント・装備：${TOOL_DEFS[equippedTool].name}`}
                </p>
              )}
              <div className="mt-3 text-center">
                <button
                  type="button"
                  aria-label="セーブデータをリセットする"
                  onClick={() => {
                    setResetDone(false);
                    setResetError(null);
                    resetMutation.reset();
                    setResetOpen(true);
                  }}
                  className="rounded-full border border-[#3d4a78]/80 bg-[#141a33]/55 px-4 py-1.5 text-xs font-medium text-[#c9a39a] backdrop-blur-sm active:bg-[#232a4a] active:text-[#e08a7a]"
                >
                  セーブデータをリセット
                </button>
                {debugNotice && (
                  <p
                    role="status"
                    className="mt-2 text-xs font-bold text-[#ffb84d] drop-shadow-[0_1px_6px_rgba(20,26,51,0.9)]"
                  >
                    {debugNotice}
                  </p>
                )}
                <p className="mt-2 text-[11px] text-[#8f96b8] drop-shadow-[0_1px_6px_rgba(20,26,51,0.9)]">
                  v{APP_VERSION}
                  {pickerDebug ? "・デバッグ" : ""}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Outing screen: pick the month and the time of day, then
            head into the satoyama. The scene behind the panel
            previews the chosen date's season and light. */}
        {outingOpen && !started && (
          <div className="absolute inset-0 z-30 flex items-end justify-center landscape:items-center landscape:justify-end">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="出かける月と時間帯を選ぶ"
              className="catch-card-in max-h-full w-full max-w-md panel-scroll overflow-y-auto rounded-t-3xl bg-[#141a33]/92 px-5 pb-safe-or-6 pt-5 shadow-2xl backdrop-blur-md landscape:mr-safe-or-6 landscape:w-96 landscape:rounded-3xl landscape:pb-6"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">
                  いつ出かける？
                </h2>
                <button
                  type="button"
                  aria-label="タイトルに戻る"
                  onClick={closeOuting}
                  className="rounded-xl bg-[#232a4a] px-4 py-2 text-sm font-medium active:bg-[#2c3460]"
                >
                  戻る
                </button>
              </div>
              <p className="mt-4 text-sm font-medium text-[#d8d2c0]">
                月を選ぶ
                <span className="ml-2 text-xs font-normal text-[#b9b4a4]">
                  季節で虫が変わる
                </span>
              </p>
              <div className="mt-2">{monthOptionsGrid}</div>
              <p className="mt-2 text-center text-sm text-[#d8d2c0]">
                <span className="font-bold text-[#ffb84d]">
                  {dateLabel(outingDay)}
                </span>
                ・{seasonWord(outingDay)}
              </p>
              <p className="mt-4 text-sm font-medium text-[#d8d2c0]">
                時間帯を選ぶ
                <span className="ml-2 text-xs font-normal text-[#b9b4a4]">
                  時間は進み続ける
                </span>
              </p>
              <div className="mt-2">{startOptionsGrid}</div>
              <button
                type="button"
                aria-label={`${dateLabel(outingDay)}・${startOption.label}の里山へ出かける`}
                onClick={confirmOuting}
                className="mt-4 w-full rounded-2xl bg-[#ffb84d] py-4 text-lg font-bold text-[#2a1e08] shadow-[0_10px_28px_rgba(20,26,51,0.55)] active:bg-[#f5a83a] landscape:py-3"
              >
                {dateLabel(outingDay)}・{startOption.label}に出かける
              </button>
            </div>
          </div>
        )}

        {/* Save reset confirmation: deleting the zukan records and the
            season date is irreversible, so it always goes through here. */}
        {resetOpen && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0d1226]/72 p-5 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="セーブデータのリセット確認"
              className="catch-card-in w-full max-w-sm rounded-2xl bg-[#1e2747] p-5 shadow-2xl"
            >
              {resetDone ? (
                <>
                  <h2
                    className="text-lg font-bold"
                   
                  >
                    リセットしました
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#d8d2c0]">
                    記録を消して、{dateLabel(DEFAULT_DAY)}から素手で開始。
                  </p>
                  <button
                    type="button"
                    aria-label="リセット完了のダイアログを閉じる"
                    onClick={() => setResetOpen(false)}
                    className="mt-5 w-full rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a]"
                  >
                    閉じる
                  </button>
                </>
              ) : (
                <>
                  <h2
                    className="text-lg font-bold"
                   
                  >
                    リセットする？
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#d8d2c0]">
                    図鑑（{captures.length}回／{caughtSpecies.size}種）、日付（現在
                    {dateLabel(dayOfYear)}）、ポイントと道具が消え、
                    {dateLabel(DEFAULT_DAY)}から素手で最初になる。
                  </p>
                  <p className="mt-2 text-sm font-medium leading-relaxed text-[#ff9a7a]">
                    取り消せない。
                  </p>
                  {resetError && (
                    <p className="mt-2 text-sm text-[#ff9a7a]">{resetError}</p>
                  )}
                  <div className="mt-5 flex gap-3">
                    <button
                      type="button"
                      aria-label="リセットをやめる"
                      disabled={resetMutation.isPending}
                      onClick={() => setResetOpen(false)}
                      className="flex-1 rounded-xl border border-[#3d4a78] py-3 text-base font-medium active:bg-[#232a4a] disabled:opacity-60"
                    >
                      やめる
                    </button>
                    <button
                      type="button"
                      aria-label="セーブデータをリセットする（確認）"
                      disabled={resetMutation.isPending}
                      onClick={() => {
                        setResetError(null);
                        resetMutation.mutate();
                      }}
                      className="flex-1 rounded-xl bg-[#c94f38] py-3 text-base font-bold text-[#fff3ec] active:bg-[#b3432f] disabled:opacity-60"
                    >
                      {resetMutation.isPending ? "リセット中…" : "リセットする"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* How to play: the explanation moved off the title screen. */}
        {howToOpen && (
          <div className="absolute inset-0 z-30 panel-scroll overflow-y-auto bg-[#141a33]/96 px-4 pb-safe backdrop-blur">
            <div className="mx-auto w-full max-w-2xl landscape:max-w-3xl">
              <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between bg-[#141a33] px-4 pb-2 pt-safe-or-4">
                <h2 className="text-xl font-bold">
                  遊び方
                </h2>
                <button
                  type="button"
                  aria-label="遊び方を閉じる"
                  onClick={() => setHowToOpen(false)}
                  className="rounded-xl bg-[#232a4a] px-4 py-2 text-sm font-medium active:bg-[#2c3460]"
                >
                  閉じる
                </button>
              </div>
              <p className="mt-2 text-[15px] leading-relaxed text-[#d8d2c0]">
                鳴き声を頼りに虫を探して捕る。最初は素手。
                平日は仕事で、金曜夕方から日曜夜だけ採集できる。捕まえた虫はかごへ。家の中の図鑑で記録すると図鑑に載ってポイントになる。
              </p>
              <h3
                className="mt-6 text-base font-bold text-[#ffb84d]"
               
              >
                探し方
              </h3>
              <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed text-[#d8d2c0]">
                <li>・声の左右と大きさで方向と距離を絞る。近づきすぎると鳴き止む</li>
                <li>・鳴く時間帯・場所・高さは種ごとに違う。図鑑の「時間帯」を見る</li>
                <li>・セミは幹で鳴き続ける。近づきすぎると飛ぶ。届く高さの個体を狙う</li>
                <li>・鳴かないバッタは歩いて飛び出させ、着地先へそっと近づく。夜は植物の上で休む</li>
                <li>・木の上の声は「木を揺らす」。石・倒木は手袋でめくれる</li>
                <li>・水田と川辺は長靴、東の藪は藪漕ぎウェア。夜はヘッドライトがあると探しやすい</li>
                <li>・ヘッドホン推奨。立ち止まるとよく聞こえる。横向きでも左右が分かりやすい</li>
              </ul>
              <h3
                className="mt-6 text-base font-bold text-[#ffb84d]"
               
              >
                道具とポイント
              </h3>
              <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed text-[#d8d2c0]">
                <li>・捕まえたら「カゴに入れる」か「逃がす」。満杯なら中の虫と入れ替え</li>
                <li>・カゴの中は時々見る。家の中の図鑑の前で記録するとポイントになる</li>
                <li>・初記録の種と新しい型はポイントが高い。ボーナスは記録して初めて消費される</li>
                <li>・道具は家の中のパソコンでTamozon注文。来週金曜日にお届けで、玄関前の段ボールを開けて受け取る</li>
                <li>・フィールドの「道具」は持っているものだけ。持ち替え用</li>
                <li>・長網は高く届くが振りが遅く、近すぎる虫は捕れない</li>
              </ul>
              <h3
                className="mt-6 text-base font-bold text-[#ffb84d]"
               
              >
                操作
              </h3>
              <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed text-[#d8d2c0]">
                <li>・移動は画面左側のスティック。🎥で俯瞰／一人称を切替</li>
                <li>・一人称は右側ドラッグで見回す</li>
                <li>・PCはWASD移動、スペースで捕る、Shiftでそっと歩く、Eで木／石、L・Fで視点切替</li>
                <li>・家の中のベッドで21時以降だけ寝れる。朝6時に起きて、日曜夜に寝ると次の金曜夕方へ（季節も進む）</li>
                <li>・時間は進み続け、日付・曜日・時刻は保存され、続きから始まる（7月20日金曜〜11月10日、次は新しい夏）</li>
              </ul>
              <h3
                className="mt-6 text-base font-bold text-[#ffb84d]"
               
              >
                図鑑
              </h3>
              <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed text-[#d8d2c0]">
                <li>・家で記録すると図鑑に載る（全{SPECIES.length}種）</li>
                <li>・未記録種は「？」。ガイドで季節・時間帯・生息地・鳴き声が開く</li>
                <li>・緑色型・褐色型、まれな長翅型・黒化型がいる。写真はスワイプで切替</li>
              </ul>
              <div className="mb-6 mt-8">
                <button
                  type="button"
                  aria-label={
                    pickerDebug
                      ? "出かける（月と時間帯を選ぶ）"
                      : "出かける（続きから）"
                  }
                  onClick={() => {
                    setHowToOpen(false);
                    goOuting();
                  }}
                  className="w-full rounded-2xl bg-[#ffb84d] py-3.5 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a]"
                >
                  出かける
                </button>
                {/* Debug stays here out of the way; save reset is
                    also on the title screen, and both entries open
                    the same confirmation dialog. */}
                <div className="mt-6 flex items-center justify-center gap-6 border-t border-[#3d4a78]/60 pt-4">
                  <button
                    type="button"
                    aria-label="音位置デバッグを始める"
                    onClick={() => {
                      setHowToOpen(false);
                      void startDebug();
                    }}
                    className="py-1.5 text-sm font-medium text-[#b9d69a] active:text-[#87a860]"
                  >
                    音位置デバッグ
                  </button>
                  <button
                    type="button"
                    aria-label="セーブデータをリセットする"
                    onClick={() => {
                      setHowToOpen(false);
                      setResetDone(false);
                      setResetError(null);
                      resetMutation.reset();
                      setResetOpen(true);
                    }}
                    className="py-1.5 text-sm font-medium text-[#c9a39a] active:text-[#e08a7a]"
                  >
                    セーブデータをリセット
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Touch controls: floating stick on the left, and in first
            person a look-drag on the rest of the screen. Both can be
            held at once (walk while looking around). */}
        {started && !catchResult && !zukanOpen && !shopOpen && !cageOpen && !catchBanner && (
          <TouchControls
            lookMode={lookMode}
            mouseLook={mouseLook}
            onMove={(x, y) => gameRef.current?.setMove(x, y)}
            onDrag={(dx, dy) => gameRef.current?.lookDrag(dx, dy)}
            onSwing={() => gameRef.current?.swingTool()}
            onMouseLookChange={setMouseLook}
            registerRequestLock={(fn) => {
              requestLockRef.current = fn;
            }}
          />
        )}
        {/* First person shows only the center dot (where the head
            and the net are aimed). No always-on help text during
            play — controls are explained on the 遊び方 screen. */}
        {started && lookMode && !catchResult && !zukanOpen && !shopOpen && !cageOpen && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f2ead8]/80 shadow-[0_0_0_1px_rgba(20,26,51,0.55)]"
          />
        )}

        {/* Controls, each in a fixed place so nothing stacks:
            道具・かご small at the bottom-left corner, the big
            catch button alone at bottom right with そっと歩く in
            the slot above it, the one contextual button (record /
            tree / stone) up-left of it, and the view toggle above
            そっと歩く. */}
        {controlsVisible && (
          <div className="pointer-events-none absolute inset-0 z-20">
            {!debugMode && (
              <div className="left-controls absolute bottom-4 left-4 flex gap-2 pb-safe landscape:bottom-3">
                <button
                  type="button"
                  aria-label="道具画面を開く"
                  onClick={openShop}
                  className="control-btn pointer-events-auto whitespace-nowrap rounded-full bg-[#1e2747]/88 px-4 py-2.5 text-sm font-bold text-[#f2ead8] shadow-lg backdrop-blur-sm active:bg-[#232a4a] landscape:py-2"
                >
                  道具
                </button>
                <button
                  type="button"
                  aria-label={`虫かごを見る（${cage.length}/${cageTotalCapacity}匹）`}
                  onClick={openCage}
                  className="control-btn pointer-events-auto whitespace-nowrap rounded-full bg-[#1e2747]/88 px-4 py-2.5 text-sm font-bold text-[#f2ead8] shadow-lg backdrop-blur-sm active:bg-[#232a4a] landscape:py-2"
                >
                  虫かご {cage.length}/{cageTotalCapacity}
                </button>
              </div>
            )}
            <div className="right-controls absolute bottom-4 right-4 pb-safe landscape:bottom-3">
              <div className="relative">
            {!debugMode && (
              <button
                type="button"
                aria-label={
                  lookMode
                    ? "視点を俯瞰に切り替える（現在：一人称）"
                    : "視点を一人称に切り替える（現在：俯瞰）"
                }
                aria-pressed={lookMode}
                onClick={() => {
                  const entering = !lookMode;
                  gameRef.current?.setLookMode(entering);
                  // This click is the user gesture pointer lock
                  // needs: engage it right away so the cursor is
                  // hidden from the first moment of first person.
                  if (entering) requestLockRef.current?.();
                }}
                className={`view-toggle-btn pointer-events-auto absolute bottom-[calc(100%+4.75rem)] right-0 flex h-11 w-11 flex-col landscape:bottom-[calc(100%+4rem)] items-center justify-center rounded-full leading-none shadow-lg ${
                  lookMode
                    ? "bg-[#ffb84d] text-[#2a1e08]"
                    : "bg-[#141a33]/70 text-[#f2ead8] backdrop-blur-sm"
                }`}
              >
                <span aria-hidden="true" className="text-base">
                  🎥
                </span>
                <span aria-hidden="true" className="mt-0.5 text-[8px] font-bold">
                  {lookMode ? "一人称" : "俯瞰"}
                </span>
              </button>
            )}
                {shownContext === "shake" && (
                  <button
                    type="button"
                    aria-label="木を揺らす"
                    onClick={() => gameRef.current?.shakeBranch()}
                    className="catch-banner-pop control-btn pointer-events-auto absolute bottom-14 right-[5.75rem] whitespace-nowrap rounded-full bg-[#87a860] px-4 py-3 text-sm font-bold text-[#14240c] shadow-lg active:bg-[#769552] landscape:bottom-11 landscape:right-[4.75rem] landscape:py-2"
                  >
                    木を揺らす
                  </button>
                )}
                {shownContext === "stone" && !debugMode && (
                  <button
                    type="button"
                    aria-label="石をどける"
                    onClick={() => gameRef.current?.flipStone()}
                    className="catch-banner-pop control-btn pointer-events-auto absolute bottom-14 right-[5.75rem] whitespace-nowrap rounded-full bg-[#8d8d84] px-4 py-3 text-sm font-bold text-[#1c1c18] shadow-lg active:bg-[#7a7a72] landscape:bottom-11 landscape:right-[4.75rem] landscape:py-2"
                  >
                    石をどける
                  </button>
                )}
                {shownContext === "log" && !debugMode && (
                  <button
                    type="button"
                    aria-label="倒木をめくる"
                    onClick={() => gameRef.current?.flipLog()}
                    className="catch-banner-pop control-btn pointer-events-auto absolute bottom-14 right-[5.75rem] whitespace-nowrap rounded-full bg-[#a9825a] px-4 py-3 text-sm font-bold text-[#241708] shadow-lg active:bg-[#96714c] landscape:bottom-11 landscape:right-[4.75rem] landscape:py-2"
                  >
                    倒木をめくる
                  </button>
                )}
                {shownContext != null &&
                  shownContext !== "shake" &&
                  shownContext !== "stone" &&
                  shownContext !== "log" &&
                  !debugMode && (
                    <button
                      type="button"
                      aria-label={
                        shownContext === "box"
                          ? "段ボールを開ける"
                          : shownContext === "enter"
                            ? "家に入る"
                          : shownContext === "leave"
                            ? "外に出る"
                            : shownContext === "bed"
                              ? "ベッドで寝る"
                              : shownContext === "pc"
                                ? "パソコンで注文する"
                                : "図鑑で記録する"
                      }
                      disabled={sleepMutation.isPending}
                      onClick={() => runContext(shownContext)}
                      className="catch-banner-pop control-btn pointer-events-auto absolute bottom-14 right-[5.75rem] whitespace-nowrap rounded-full bg-[#ffb84d] px-4 py-3 text-sm font-bold text-[#2a1e08] shadow-lg active:bg-[#f5a83a] disabled:opacity-60 landscape:bottom-11 landscape:right-[4.75rem] landscape:py-2"
                    >
                      {shownContext === "box"
                        ? "開ける"
                        : shownContext === "enter"
                          ? "家に入る"
                        : shownContext === "leave"
                          ? "外に出る"
                          : shownContext === "bed"
                            ? "寝る"
                            : shownContext === "pc"
                              ? "注文する"
                              : `記録する${cage.length > 0 ? `（${cage.length}匹）` : ""}`}
                    </button>
                  )}
                {!indoor && (
                <button
                  type="button"
                  aria-label="そっと歩く"
                  aria-pressed={sneaking}
                  onClick={toggleSneak}
                  className={`control-btn pointer-events-auto absolute bottom-full right-0 mb-3 whitespace-nowrap rounded-full px-3.5 py-2.5 text-sm font-bold shadow-lg landscape:py-2 ${
                    sneaking
                      ? "bg-[#87a860] text-[#14240c]"
                      : "bg-[#1e2747]/88 text-[#f2ead8] backdrop-blur-sm"
                  }`}
                >
                  そっと{sneaking ? "歩行中" : "歩く"}
                </button>
                )}
                {!debugMode && !indoor ? (
                  <button
                    type="button"
                    aria-label={TOOL_DEFS[equippedTool].actionLabel}
                    onClick={() => gameRef.current?.swingTool()}
                    className="net-btn pointer-events-auto h-20 w-20 rounded-full bg-[#ffb84d] text-base font-bold text-[#2a1e08] shadow-xl active:bg-[#f5a83a] landscape:h-16 landscape:w-16 landscape:text-sm"
                  >
                    {equippedTool === "hand" ? (
                      <>
                        手で
                        <br />
                        捕る
                      </>
                    ) : equippedTool === "longnet" ? (
                      <>
                        長網を
                        <br />
                        振る
                      </>
                    ) : (
                      <>
                        網を
                        <br />
                        振る
                      </>
                    )}
                  </button>
                ) : (
                  <div className="h-20 w-20 landscape:h-16 landscape:w-16" aria-hidden="true" />
                )}
              </div>
            </div>
          </div>
        )}

        {/* 道具 (field) shows only what is owned, for swapping.
            Tamozon (PC indoors) is the net shop: pay now, delivered
            next Friday. In debug mode everything shows with free
            ownership toggles, and ordering still works so the
            Friday delivery can be checked in-session. */}
        {shopOpen && (
          <div className="absolute inset-0 z-30 flex items-end justify-center bg-[#0d1226]/60 landscape:items-center">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={orderOpen ? "Tamozon注文画面" : "道具画面"}
              className={`catch-card-in max-h-full w-full max-w-md panel-scroll overflow-y-auto rounded-t-3xl bg-[#141a33]/95 px-5 pb-safe-or-6 pt-5 shadow-2xl backdrop-blur-md landscape:rounded-3xl landscape:pb-6 ${orderOpen ? "tamazon-shop" : ""}`}
            >
              <div className="shop-header flex items-center justify-between gap-3">
                <h2
                  className={orderOpen ? "text-xl font-extrabold tracking-tight" : "text-lg font-bold"}
                 
                >
                  {orderOpen ? (
                    <>
                      Tamozon
                      <span className="shop-title-accent" aria-hidden="true" />
                    </>
                  ) : (
                    "道具"
                  )}
                </h2>
                <button
                  type="button"
                  aria-label={orderOpen ? "Tamozonを閉じる" : "道具画面を閉じる"}
                  onClick={closeShop}
                  className="shop-close rounded-xl bg-[#232a4a] px-4 py-2 text-sm font-medium active:bg-[#2c3460]"
                >
                  閉じる
                </button>
              </div>
              <p className="shop-points mt-2 text-sm text-[#d8d2c0]">
                所持ポイント{" "}
                <span className="shop-points-value text-base font-bold tabular-nums text-[#ffb84d]">
                  {wallet?.points ?? "…"}
                </span>
                <span className="shop-points-note ml-2 text-xs text-[#b9b4a4]">
                  {orderOpen
                    ? "来週金曜日にお届け"
                    : "家で記録すると貯まる。初記録は高い"}
                </span>
              </p>
              {pickerDebug && (
                <div className="shop-debug mt-3 rounded-2xl border border-[#ffb84d]/60 bg-[#ffb84d]/10 p-3">
                  <p className="shop-debug-title text-sm font-bold text-[#ffb84d]">デバッグ</p>
                  <button
                    type="button"
                    aria-label="デバッグでポイントを10000増やす"
                    disabled={debugPointsMutation.isPending}
                    onClick={() => debugPointsMutation.mutate()}
                    className="mt-2 w-full rounded-xl bg-[#ffb84d] py-2.5 text-sm font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:opacity-60"
                  >
                    ポイント+10000
                  </button>
                  <p className="mt-1.5 text-xs text-[#d8d2c0]">
                    各道具のON/OFFは購入なしで切り替えられる。注文もできて、翌週へ進めると届く。デバッグを切ると元に戻る。
                  </p>
                </div>
              )}
              {wallet?.justGranted && (
                <p className="shop-granted mt-2 rounded-xl bg-[#87a860]/20 px-3 py-2 text-sm leading-relaxed text-[#cfe3b4]">
                  網と{wallet.grantPoints}ポイント付きで開始。
                </p>
              )}
              <h3 className="shop-section mt-5 text-sm font-bold text-[#ffb84d]">
                捕る道具
              </h3>
              <div className="mt-2 space-y-3">
                {TOOL_ORDER.map((toolId) => {
                  const def = TOOL_DEFS[toolId];
                  const owned =
                    toolId === "hand" ||
                    (wallet?.ownedTools[toolId] ?? false);
                  const equipped = equippedTool === toolId;
                  const pending =
                    wallet?.orders.some(
                      (o) => o.kind === "tool" && o.id === toolId,
                    ) ?? false;
                  const boxed =
                    wallet?.delivered.some(
                      (o) => o.kind === "tool" && o.id === toolId,
                    ) ?? false;
                  const needsNet =
                    toolId === "longnet" &&
                    !(wallet?.ownedTools.net ?? false) &&
                    !(
                      wallet?.orders.some(
                        (o) => o.kind === "tool" && o.id === "net",
                      ) ?? false
                    ) &&
                    !(
                      wallet?.delivered.some(
                        (o) => o.kind === "tool" && o.id === "net",
                      ) ?? false
                    );
                  const affordable =
                    wallet != null && wallet.points >= def.price;
                  // Field screen: owned only (debug shows all).
                  if (!pickerDebug && !orderOpen && !owned) return null;
                  return (
                    <div
                      key={toolId}
                      className={`shop-card rounded-2xl border p-4 ${
                        equipped
                          ? "shop-card-equipped border-[#ffb84d] bg-[#ffb84d]/12"
                          : "border-[#3d4a78] bg-[#1e2747]/88"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h4 className="text-base font-bold">
                          {def.name}
                          {equipped && (
                            <span className="shop-badge shop-badge-equipped ml-2 rounded-full bg-[#ffb84d] px-2 py-0.5 text-[11px] font-bold text-[#2a1e08]">
                              装備中
                            </span>
                          )}
                          {owned && !equipped && (
                            <span className="shop-badge shop-badge-owned ml-2 rounded-full bg-[#87a860]/30 px-2 py-0.5 text-[11px] font-bold text-[#cfe3b4]">
                              所持
                            </span>
                          )}
                          {pending && (
                            <span className="shop-badge shop-badge-pending ml-2 rounded-full bg-[#ffb84d]/25 px-2 py-0.5 text-[11px] font-bold text-[#ffb84d]">
                              来週金曜日にお届け
                            </span>
                          )}
                          {boxed && (
                            <span className="shop-badge shop-badge-boxed ml-2 rounded-full bg-[#a9825a]/35 px-2 py-0.5 text-[11px] font-bold text-[#e8c9a0]">
                              玄関に届いている
                            </span>
                          )}
                        </h4>
                        {!owned && !pending && !boxed && (
                          <span className="shop-price whitespace-nowrap text-sm font-bold tabular-nums text-[#ffb84d]">
                            {def.price}ポイント
                          </span>
                        )}
                      </div>
                      <p className="shop-desc mt-1.5 text-sm leading-relaxed text-[#d8d2c0]">
                        {def.description}
                      </p>
                      {pickerDebug && toolId !== "hand" && (
                        <button
                          type="button"
                          aria-label={`デバッグで${def.name}の所持を切り替える（現在${owned ? "オン" : "オフ"}）`}
                          aria-pressed={owned}
                          disabled={debugOwnershipMutation.isPending}
                          onClick={() =>
                            debugOwnershipMutation.mutate({
                              tool: toolId,
                              owned: !owned,
                            })
                          }
                          className="shop-secondary-btn mt-3 w-full rounded-xl border border-[#ffb84d]/70 py-2.5 text-sm font-bold text-[#ffb84d] active:bg-[#ffb84d]/15 disabled:opacity-60"
                        >
                          デバッグ：{owned ? "オン" : "オフ"}
                        </button>
                      )}
                      {owned && !equipped && (
                        <button
                          type="button"
                          aria-label={`${def.name}に持ち替える`}
                          disabled={equipMutation.isPending}
                          onClick={() => equipMutation.mutate(toolId)}
                          className="shop-secondary-btn mt-3 w-full rounded-xl bg-[#232a4a] py-2.5 text-sm font-bold text-[#ffb84d] active:bg-[#2c3460] disabled:opacity-60"
                        >
                          {def.name}に持ち替える
                        </button>
                      )}
                      {!owned && !pending && !boxed && orderOpen && (
                        <button
                          type="button"
                          aria-label={`${def.name}を${def.price}ポイントで注文する`}
                          disabled={needsNet || !affordable || orderToolMutation.isPending}
                          onClick={() => orderToolMutation.mutate(toolId as "net" | "longnet")}
                          className="shop-order-btn mt-3 w-full rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:bg-[#3d4a78] disabled:text-[#b9b4a4]"
                        >
                          {orderToolMutation.isPending
                            ? "注文中…"
                            : needsNet
                              ? "先に網"
                              : affordable
                                ? `${def.name}を注文する（${def.price}ポイント）`
                                : `あと${def.price - (wallet?.points ?? 0)}ポイント`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <h3 className="shop-section mt-6 text-sm font-bold text-[#ffb84d]">
                開拓・カゴ・ガイド
              </h3>
              <div className="mt-2 space-y-3">
                {ITEM_ORDER.map((itemId) => {
                  const def = ITEM_DEFS[itemId];
                  const owned = wallet?.items[itemId] ?? false;
                  const pending =
                    wallet?.orders.some(
                      (o) => o.kind === "item" && o.id === itemId,
                    ) ?? false;
                  const boxed =
                    wallet?.delivered.some(
                      (o) => o.kind === "item" && o.id === itemId,
                    ) ?? false;
                  const needsFirst =
                    def.requires != null &&
                    !(wallet?.items[def.requires] ?? false) &&
                    !(
                      wallet?.orders.some(
                        (o) => o.kind === "item" && o.id === def.requires,
                      ) ?? false
                    ) &&
                    !(
                      wallet?.delivered.some(
                        (o) => o.kind === "item" && o.id === def.requires,
                      ) ?? false
                    );
                  const affordable =
                    wallet != null && wallet.points >= def.price;
                  if (!pickerDebug && !orderOpen && !owned) return null;
                  return (
                    <div
                      key={itemId}
                      className={`shop-card rounded-2xl border p-4 ${
                        owned
                          ? "shop-card-owned border-[#87a860]/70 bg-[#87a860]/10"
                          : "border-[#3d4a78] bg-[#1e2747]/88"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h4 className="text-base font-bold">
                          {def.name}
                          {owned && (
                            <span className="shop-badge shop-badge-owned ml-2 rounded-full bg-[#87a860]/30 px-2 py-0.5 text-[11px] font-bold text-[#cfe3b4]">
                              所持
                            </span>
                          )}
                          {pending && (
                            <span className="shop-badge shop-badge-pending ml-2 rounded-full bg-[#ffb84d]/25 px-2 py-0.5 text-[11px] font-bold text-[#ffb84d]">
                              来週金曜日にお届け
                            </span>
                          )}
                          {boxed && (
                            <span className="shop-badge shop-badge-boxed ml-2 rounded-full bg-[#a9825a]/35 px-2 py-0.5 text-[11px] font-bold text-[#e8c9a0]">
                              玄関に届いている
                            </span>
                          )}
                        </h4>
                        {!owned && !pending && !boxed && (
                          <span className="shop-price whitespace-nowrap text-sm font-bold tabular-nums text-[#ffb84d]">
                            {def.price}ポイント
                          </span>
                        )}
                      </div>
                      <p className="shop-desc mt-1.5 text-sm leading-relaxed text-[#d8d2c0]">
                        {def.description}
                      </p>
                      {pickerDebug && (
                        <button
                          type="button"
                          aria-label={`デバッグで${def.name}の所持を切り替える（現在${owned ? "オン" : "オフ"}）`}
                          aria-pressed={owned}
                          disabled={debugOwnershipMutation.isPending}
                          onClick={() =>
                            debugOwnershipMutation.mutate({
                              item: itemId,
                              owned: !owned,
                            })
                          }
                          className="shop-secondary-btn mt-3 w-full rounded-xl border border-[#ffb84d]/70 py-2.5 text-sm font-bold text-[#ffb84d] active:bg-[#ffb84d]/15 disabled:opacity-60"
                        >
                          デバッグ：{owned ? "オン" : "オフ"}
                        </button>
                      )}
                      {!owned && !pending && !boxed && orderOpen && (
                          <button
                            type="button"
                            aria-label={`${def.name}を${def.price}ポイントで注文する`}
                            disabled={
                              needsFirst ||
                              !affordable ||
                              orderItemMutation.isPending
                            }
                            onClick={() => orderItemMutation.mutate(itemId)}
                            className="shop-order-btn mt-3 w-full rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:bg-[#3d4a78] disabled:text-[#b9b4a4]"
                          >
                            {orderItemMutation.isPending
                              ? "注文中…"
                              : needsFirst
                                ? `先に${ITEM_DEFS[def.requires as ItemId].name}`
                                : affordable
                                  ? `${def.name}を注文する（${def.price}ポイント）`
                                  : `あと${def.price - (wallet?.points ?? 0)}ポイント`}
                          </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {shopError && (
                <p className="shop-error mt-3 text-sm text-[#ff9a7a]">{shopError}</p>
              )}
              <p className="shop-note mt-3 text-xs leading-relaxed text-[#b9b4a4]">
                道具で難しさは下がらない。行ける場所・分かることが増えるだけ。
              </p>
            </div>
          </div>
        )}

        {/* Cage: contents, release, and recording at the bookshelf.
            A cage-mate eaten by a carnivore is reported here on
            open — nothing hints at it anywhere before that. */}
        {cageOpen && (
          <div className="absolute inset-0 z-30 flex items-end justify-center bg-[#0d1226]/60 landscape:items-center">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="虫かご"
              className="catch-card-in max-h-full w-full max-w-md panel-scroll overflow-y-auto rounded-t-3xl bg-[#141a33]/95 px-5 pb-safe-or-6 pt-5 shadow-2xl backdrop-blur-md landscape:rounded-3xl landscape:pb-6"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">
                  虫かご
                  <span className="ml-2 text-sm font-medium text-[#b9b4a4]">
                    {cage.length}/{cageTotalCapacity}匹
                  </span>
                </h2>
                <button
                  type="button"
                  aria-label="虫かごを閉じる"
                  onClick={closeCage}
                  className="rounded-xl bg-[#232a4a] px-4 py-2 text-sm font-medium active:bg-[#2c3460]"
                >
                  閉じる
                </button>
              </div>
              {eatenNotices.length > 0 && (
                <div className="mt-4 rounded-2xl border border-[#c94f38]/60 bg-[#c94f38]/14 px-4 py-3">
                  {[...new Set(eatenNotices.map((n) => n.speciesId))].map(
                    (speciesId) => {
                      const count = eatenNotices.filter(
                        (n) => n.speciesId === speciesId,
                      ).length;
                      return (
                        <p
                          key={speciesId}
                          className="text-sm font-bold text-[#ffb59a]"
                        >
                          {SPECIES_BY_ID[speciesId].name}
                          {count > 1 ? `${count}匹` : ""}が食べられていた
                        </p>
                      );
                    },
                  )}
                  <p className="mt-1 text-xs text-[#d8d2c0]">
                    {eatenNotices.every((n) => caughtSpecies.has(n.speciesId))
                      ? "図鑑の記録は残っている。"
                      : eatenNotices.some((n) =>
                            caughtSpecies.has(n.speciesId),
                          )
                        ? "記録済みの種は図鑑に残っている。"
                        : "図鑑には載らなかった。"}
                  </p>
                </div>
              )}
              {recordedResult ? (
                <div className="mt-4">
                  <p className="text-sm font-bold text-[#cfe3b4]">
                    記録しました
                  </p>
                  <ul className="mt-2 space-y-1.5 text-sm text-[#d8d2c0]">
                    {recordedResult.recorded.map((row) => (
                      <li
                        key={row.speciesId}
                        className="flex items-baseline justify-between gap-3"
                      >
                        <span>
                          {SPECIES_BY_ID[row.speciesId].name}
                          <span className="ml-1.5 text-xs text-[#b9b4a4]">
                            ×{row.count}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-[#ffb84d]">
                          {row.points}ポイント
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 flex items-baseline justify-between border-t border-[#3d4a78] pt-3 text-base font-bold">
                    合計
                    <span className="tabular-nums text-[#ffb84d]">
                      +{recordedResult.total}ポイント
                    </span>
                  </p>
                  <p className="mt-1 text-right text-xs text-[#b9b4a4]">
                    所持{wallet?.points ?? "…"}ポイント
                  </p>
                </div>
              ) : (
                <>
                  {(cageCount > 1 || cage.some((c) => c.cageIndex === 1)
                    ? ([0, 1] as const)
                    : ([0] as const)
                  ).map((cageIndex) => {
                    const items = cage.filter(
                      (c) => c.cageIndex === cageIndex,
                    );
                    return (
                      <div key={cageIndex} className="mt-4">
                        {(cageCount > 1 ||
                          cage.some((c) => c.cageIndex === 1)) && (
                          <h3
                            className="text-sm font-bold text-[#ffb84d]"
                           
                          >
                            カゴ{cageIndex + 1}
                            <span className="ml-2 text-xs font-medium text-[#b9b4a4]">
                              {items.length}/{cageCapacity}匹
                            </span>
                          </h3>
                        )}
                        {items.length === 0 ? (
                          <p className="mt-2 text-sm text-[#d8d2c0]">
                            かごは空っぽ。
                          </p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {items.map((item) => {
                              const sp = SPECIES_BY_ID[item.speciesId];
                              const morph = morphDef(sp, item.morph);
                              return (
                                <li
                                  key={item.captureId}
                                  className="flex items-center gap-3 rounded-2xl border border-[#3d4a78] bg-[#1e2747]/88 p-3"
                                >
                                  <img
                                    src={morph?.photoUrl ?? sp.photoUrl}
                                    alt=""
                                    aria-hidden
                                    className="h-11 w-11 shrink-0 rounded-lg object-cover"
                                    draggable={false}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className="truncate text-sm font-bold"
                                     
                                    >
                                      {sp.name}
                                      {morph && (
                                        <span className="ml-1.5 text-xs font-medium text-[#cfe3b4]">
                                          {morph.label}
                                        </span>
                                      )}
                                      {item.isNewSpecies && (
                                        <span className="ml-1.5 rounded-full bg-[#ffb84d] px-1.5 py-0.5 text-[10px] font-bold text-[#2a1e08]">
                                          初記録
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-xs text-[#b9b4a4]">
                                      {item.sex === "male" ? "雄" : "雌"}・
                                      {item.sizeMm.toFixed(1)}mm・記録
                                      <span className="font-bold tabular-nums text-[#ffb84d]">
                                        {item.recordPoints}ポイント
                                      </span>
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`${sp.name}を逃がす`}
                                    disabled={releaseMutation.isPending}
                                    onClick={() =>
                                      releaseMutation.mutate(item.captureId)
                                    }
                                    className="shrink-0 rounded-xl bg-[#232a4a] px-3 py-2 text-xs font-bold text-[#d8d2c0] active:bg-[#2c3460] disabled:opacity-60"
                                  >
                                    逃がす
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                  {cage.length > 0 && (
                    <p className="mt-3 text-right text-sm text-[#d8d2c0]">
                      合計記録ポイント{" "}
                      <span className="font-bold tabular-nums text-[#ffb84d]">
                        {cage.reduce((n, c) => n + c.recordPoints, 0)}ポイント
                      </span>
                    </p>
                  )}
                  {cage.length > 0 && recordAvailable ? (
                    <button
                      type="button"
                      aria-label="かごの中身を全部記録する"
                      disabled={homeRecordMutation.isPending}
                      onClick={() => homeRecordMutation.mutate()}
                      className="mt-3 w-full rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:opacity-60"
                    >
                      {homeRecordMutation.isPending
                        ? "記録しています…"
                        : "全部記録する"}
                    </button>
                  ) : cage.length > 0 ? (
                    <p className="mt-3 rounded-xl bg-[#232a4a]/70 px-3 py-2 text-center text-sm text-[#d8d2c0]">
                      家の図鑑で記録できる
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )}

        {/* Catch card */}
        {catchResult && (
          <CatchCard
            result={catchResult}
            isNew={catchNovelty.isNew}
            isNewMorph={catchNovelty.isNewMorph}
            points={recordMutation.data?.points ?? null}
            cage={recordMutation.data?.cage ?? cage}
            cageCapacity={recordMutation.data?.capacity ?? cageCapacity}
            cageCount={recordMutation.data?.cageCount ?? cageCount}
            saving={recordMutation.isPending || addToCageMutation.isPending}
            recordFailed={recordMutation.isError}
            error={
              recordMutation.isError
                ? "記録できなかった"
                : catchActionError
            }
            playingClip={playingClip === catchResult.speciesId}
            onPlayClip={() => playClip(catchResult.speciesId)}
            onChoose={(choice) => void closeCatch(choice)}
          />
        )}

        {/* Zukan */}
        {zukanOpen && (
          <div className="absolute inset-0 z-30 panel-scroll overflow-y-auto bg-[#141a33]/96 px-4 pb-safe backdrop-blur">
            <div className="zukan-wrap mx-auto w-full max-w-2xl landscape:max-w-3xl">
              <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between bg-[#141a33] px-4 pb-2 pt-safe-or-4">
                <h2 className="text-xl font-bold">
                  図鑑
                </h2>
                <button
                  type="button"
                  aria-label="図鑑を閉じる"
                  onClick={closeZukan}
                  className="rounded-xl bg-[#232a4a] px-4 py-2 text-sm font-medium active:bg-[#2c3460]"
                >
                  閉じる
                </button>
              </div>
              <div
                role="tablist"
                aria-label="図鑑の目"
                className="mt-2 flex gap-2"
              >
                {orderStats.map((group) => (
                  <button
                    key={group.order}
                    type="button"
                    role="tab"
                    aria-selected={activeOrder?.order === group.order}
                    aria-label={`${group.order}の図鑑（${group.caught}/${group.species.length}種記録済み${group.morphTotal > 0 ? `、型 ${group.morphCaught}/${group.morphTotal}` : ""}）`}
                    onClick={() => setZukanOrder(group.order)}
                    className={`flex-1 rounded-2xl px-3 py-2.5 text-left ${
                      activeOrder?.order === group.order
                        ? "bg-[#ffb84d] text-[#2a1e08]"
                        : "bg-[#232a4a] text-[#f2ead8] active:bg-[#2c3460]"
                    }`}
                  >
                    <span
                      className="block text-base font-bold"
                     
                    >
                      {group.order}
                    </span>
                    <span
                      className={`block text-xs ${
                        activeOrder?.order === group.order
                          ? "text-[#5a4510]"
                          : "text-[#b9b4a4]"
                      }`}
                    >
                      {group.caught}/{group.species.length}種記録済み
                      {group.morphTotal > 0
                        ? `・型 ${group.morphCaught}/${group.morphTotal}`
                        : ""}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-sm text-[#b9b4a4]">
                {activeOrder?.order}・全{activeOrder?.species.length}種（
                {dateLabel(dayOfYear)}・{seasonWord(dayOfYear)}）。
                {activeOrder?.caught} 種記録済み
                {activeOrder && activeOrder.morphTotal > 0
                  ? `・型の記録 ${activeOrder.morphCaught}/${activeOrder.morphTotal}`
                  : ""}
                （全体では全{SPECIES.length}種中 {caughtSpecies.size}{" "}
                種・記録 {captures.length} 回）
              </p>
              {(activeOrder?.families ?? []).map((family) => {
                const familySpecies = SPECIES.filter(
                  (sp) => sp.family === family,
                );
                const familyCaught = familySpecies.filter((sp) =>
                  caughtSpecies.has(sp.id),
                ).length;
                const familyExpanded = expandedFamilies.has(family);
                return (
                <section key={family} className="mt-3">
                  <button
                    type="button"
                    aria-expanded={familyExpanded}
                    aria-label={`${family}を${familyExpanded ? "閉じる" : "開く"}（${familyCaught}/${familySpecies.length}種記録済み）`}
                    onClick={() =>
                      setExpandedFamilies((prev) => {
                        const next = new Set(prev);
                        if (next.has(family)) {
                          next.delete(family);
                        } else {
                          next.add(family);
                        }
                        return next;
                      })
                    }
                    className={`w-full rounded-2xl px-4 py-3 text-left ${
                      familyExpanded
                        ? "bg-[#2c3460]"
                        : "bg-[#232a4a] active:bg-[#2c3460]"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span
                        className="text-base font-bold text-[#ffb84d]"
                       
                      >
                        {family}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm text-[#b9b4a4]">
                        <span className="tabular-nums">
                          {familyCaught}/{familySpecies.length}種記録済み
                        </span>
                        <span
                          aria-hidden="true"
                          className={`inline-block text-[10px] leading-none text-[#ffb84d] transition-transform duration-300 ${
                            familyExpanded ? "rotate-180" : ""
                          }`}
                        >
                          ▼
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="mt-2 block h-1 overflow-hidden rounded-full bg-[#141a33]"
                    >
                      <span
                        className="block h-full rounded-full bg-[#87a860] transition-[width] duration-300"
                        style={{
                          width: `${familySpecies.length > 0 ? (familyCaught / familySpecies.length) * 100 : 0}%`,
                        }}
                      />
                    </span>
                  </button>
                  {familyExpanded && (
                  <div className="zukan-detail-in mt-2 space-y-3">
                {familySpecies.map((species) => {
                  const mine = captures.filter((c) => c.speciesId === species.id);
                  const found = mine.length > 0;
                  // Field guides unlock unrecorded species in
                  // stages: basic = season + time, advanced =
                  // habitat hint + song. Name and photo stay
                  // hidden until actually recorded.
                  const guideLevel = found
                    ? 2
                    : wallet?.items.guideAdvanced
                      ? 2
                      : wallet?.items.guideBasic
                        ? 1
                        : 0;
                  const maxSize = found ? Math.max(...mine.map((c) => c.sizeMm)) : null;
                  const latest = mine[0];
                  return (
                    <article
                      key={species.id}
                      className="rounded-2xl bg-[#1e2747] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3
                            className="text-lg font-bold"
                           
                          >
                            {found ? species.name : "？？？"}
                          </h3>
                          <p className="text-xs text-[#b9b4a4]">
                            {found
                              ? `${species.scientific}／${orderOf(species)}・${species.family}`
                              : guideLevel >= 2
                                ? `${species.family}／${species.place}にいるらしい`
                                : guideLevel === 1
                                  ? `${species.family}／未記録`
                                  : "未記録"}
                          </p>
                          {(found || guideLevel >= 1) && (
                          <p className="mt-1">
                            {seasonPresence(species, dayOfYear) > 0 ? (
                              <span className="rounded-full bg-[#87a860]/25 px-2 py-0.5 text-[11px] font-medium text-[#b9d69a]">
                                今の時期にいる
                              </span>
                            ) : (
                              <span className="rounded-full bg-[#3d4a78]/50 px-2 py-0.5 text-[11px] font-medium text-[#9aa3c4]">
                                今の時期はいない
                              </span>
                            )}
                          </p>
                          )}
                        </div>
                        {species.audioUrl && (found || guideLevel >= 2) && (
                          <button
                            type="button"
                            aria-label={found ? `${species.name}の声を聴く` : "未発見の種の声を聴く"}
                            aria-pressed={playingClip === species.id}
                            onClick={() => playClip(species.id)}
                            className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-bold ${
                              playingClip === species.id
                                ? "bg-[#87a860] text-[#14240c]"
                                : "bg-[#ffb84d] text-[#2a1e08]"
                            }`}
                          >
                            {playingClip === species.id ? "■ 止める" : "▶ 声を聴く"}
                          </button>
                        )}
                      </div>
                      {found && (
                        <SpeciesPhotoCarousel
                          species={species}
                          found={found}
                          caughtMorphs={
                            new Set(
                              mine
                                .map((c) => c.morph)
                                .filter(
                                  (m): m is NonNullable<typeof m> => m != null,
                                ),
                            )
                          }
                        />
                      )}
                      {found && species.morphs && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {species.morphs.map((morph) => {
                            const n = mine.filter(
                              (c) => c.morph === morph.id,
                            ).length;
                            return (
                              <span
                                key={morph.id}
                                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                  n > 0
                                    ? morph.rare
                                      ? "bg-[#ffb84d] font-bold text-[#2a1e08]"
                                      : "bg-[#87a860]/30 text-[#cfe3b4]"
                                    : "bg-[#232a4a] text-[#9aa3c4]"
                                }`}
                              >
                                {morph.label}
                                {morph.rare ? "（レア）" : ""}：
                                {n > 0 ? `捕獲済み ${n}回` : "まだ"}
                              </span>
                            );
                          })}
                          {mine.some((c) => c.morph == null) && (
                            <span className="rounded-full bg-[#232a4a] px-2.5 py-1 text-xs font-medium text-[#9aa3c4]">
                              型不明の記録{" "}
                              {mine.filter((c) => c.morph == null).length}
                              回
                            </span>
                          )}
                        </div>
                      )}
                      {found ? (
                        <>
                          <p className="mt-2 text-sm leading-relaxed text-[#d8d2c0]">
                            {species.song ?? "鳴かない。目で探すしかない。"}
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#d8d2c0]">
                            {species.ecology}
                          </p>
                          <button
                            type="button"
                            aria-label={
                              expandedSpecies.has(species.id)
                                ? `${species.name}の詳しい解説を閉じる`
                                : `${species.name}の詳しい解説を開く`
                            }
                            aria-expanded={expandedSpecies.has(species.id)}
                            onClick={() =>
                              setExpandedSpecies((prev) => {
                                const next = new Set(prev);
                                if (next.has(species.id)) {
                                  next.delete(species.id);
                                } else {
                                  next.add(species.id);
                                }
                                return next;
                              })
                            }
                            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#232a4a] py-2 text-sm font-medium text-[#ffb84d] active:bg-[#2c3460]"
                          >
                            {expandedSpecies.has(species.id)
                              ? "詳しい解説を閉じる"
                              : "詳しく見る"}
                            <span
                              aria-hidden="true"
                              className={`inline-block text-[10px] leading-none transition-transform duration-300 ${
                                expandedSpecies.has(species.id)
                                  ? "rotate-180"
                                  : ""
                              }`}
                            >
                              ▼
                            </span>
                          </button>
                          {expandedSpecies.has(species.id) && (
                            <div className="zukan-detail-in">
                              {species.detail
                                .split("\n")
                                .filter(Boolean)
                                .map((para, i) => (
                                  <p
                                    key={para.slice(0, 12)}
                                    className="mt-2 text-sm leading-relaxed text-[#d8d2c0]"
                                  >
                                    <span className="font-bold text-[#ffb84d]">
                                      {["見分け方", "鳴き声", "時期・場所", "食性", "越冬"][i] ??
                                        ""}
                                      ：
                                    </span>
                                    {para}
                                  </p>
                                ))}
                              {species.morphNote && (
                                <p className="mt-2 text-sm leading-relaxed text-[#d8d2c0]">
                                  <span className="font-bold text-[#ffb84d]">
                                    型：
                                  </span>
                                  {species.morphNote}
                                </p>
                              )}
                            </div>
                          )}
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">居場所</dt>
                              <dd>{species.place}</dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">時期</dt>
                              <dd>{species.season}</dd>
                            </div>
                            <div className="col-span-2 flex justify-between">
                              <dt className="text-[#b9b4a4]">時間帯</dt>
                              <dd>{activeWindowLabel(species)}</dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">捕獲</dt>
                              <dd>{mine.length} 回</dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">最大体長</dt>
                              <dd>{maxSize?.toFixed(1)} mm</dd>
                            </div>
                          </dl>
                          {latest && (
                            <p className="mt-2 text-xs text-[#b9b4a4]">
                              最近の記録：{latest.habitat}・{latest.gameTime}・
                              {latest.sizeMm.toFixed(1)}mm・
                              {latest.sex === "male" ? "雄" : "雌"}
                              {morphDef(species, latest.morph)
                                ? `・${morphDef(species, latest.morph)?.label}`
                                : ""}
                            </p>
                          )}
                        </>
                      ) : guideLevel === 0 ? (
                        <p
                          className="mt-2 text-2xl font-bold text-[#9aa3c4]"
                         
                        >
                          ？
                        </p>
                      ) : (
                        <>
                          {guideLevel >= 2 && (
                            <p className="mt-2 text-sm leading-relaxed text-[#d8d2c0]">
                              {species.searchHint
                                ? species.searchHint
                                : species.id === "tsuzure"
                                  ? "声は地面の石のそばや穴の入口から聞こえる。声の出どころまで絞ったら、石の横で「石をどける」を押そう。出てきたら逃げる前に捕ろう。"
                                  : species.id === "kuma"
                                    ? "湿った草地の巣穴から「チルッ」と間隔の長い小さな声。立ち止まって聴き、声の間隔で方向を絞ろう。"
                                    : species.id === "kantan"
                                      ? "草むらや生垣の葉の陰から「ルルルル」と連続して鳴く。人の気配に敏感で、近づくと鳴き止むのでそっと寄ろう。"
                                      : species.id === "shoryo"
                                        ? "鳴き声はない。草地を歩くと飛び出してくる。着地した場所を覚えて、そっと近づこう。"
                                        : species.id === "heriguro"
                                          ? "めったに鳴かない。茂みや生垣の葉の上を、目で探そう。翅の付け根の黒い縁取りが目印。"
                                          : species.zone === "trunk"
                                            ? "声は木の幹から聞こえる。かなり近づくまでは鳴き続け、近づきすぎると飛んで別の木へ移る。鳴いていない時間でも幹に止まっているので、姿を見つけてそっと寄り、手や網が届く高さの個体を狙おう。長網なら高いところも狙える。"
                                            : species.perch >= 1.6
                                              ? "声は聴ける。頭上から聞こえたら木の横へ行き、「木を揺らす」で落とそう。"
                                              : "声は聴ける。姿はかなり近づくまで見えないので、声で絞ってからそっと寄ろう。"}
                            </p>
                          )}
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">時期</dt>
                              <dd>{species.season}</dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-[#b9b4a4]">時間帯</dt>
                              <dd>{activeWindowLabel(species)}</dd>
                            </div>
                            {guideLevel >= 2 && (
                              <div className="col-span-2 flex justify-between">
                                <dt className="text-[#b9b4a4]">居場所</dt>
                                <dd>{species.place}</dd>
                              </div>
                            )}
                          </dl>
                        </>
                      )}
                      {species.credit && (found || guideLevel >= 2) && (
                        <p className="mt-2 text-[11px] leading-relaxed text-[#8f8a7c]">
                          {species.credit}
                        </p>
                      )}
                    </article>
                  );
                })}
                  </div>
                  )}
                </section>
                );
              })}
            </div>
          </div>
        )}
      </OneScreen.Fill>
    </OneScreen>
  );
}

/**
 * Zukan photo carousel: one slide per morph (green/brown forms,
 * normal + rare form), swipeable with dots underneath. A morph not
 * caught yet stays blurred behind a ？ so it reads as a goal; its
 * photographer/license credit still shows for the current slide.
 * Species without morphs get a single slide, blurred until found.
 */
function SpeciesPhotoCarousel({
  species,
  found,
  caughtMorphs,
}: {
  species: Species;
  found: boolean;
  caughtMorphs: ReadonlySet<string>;
}) {
  const slides = species.morphs
    ? species.morphs.map((morph) => ({
        key: morph.id,
        label: morph.label,
        rare: morph.rare ?? false,
        photoUrl: morph.photoUrl,
        photoCredit: morph.photoCredit,
        caught: caughtMorphs.has(morph.id),
      }))
    : [
        {
          key: "photo",
          label: null as string | null,
          rare: false,
          photoUrl: species.photoUrl,
          photoCredit: species.photoCredit,
          caught: found,
        },
      ];
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const current = Math.min(index, slides.length - 1);
  const slide = slides[current] ?? slides[0];
  const go = (next: number) =>
    setIndex(Math.max(0, Math.min(slides.length - 1, next)));
  const nameForLabel = found ? species.name : "未発見の種";
  return (
    <div className="mt-3">
      <div
        className="relative touch-pan-y overflow-hidden rounded-xl"
        role="group"
        aria-label={
          slides.length > 1
            ? `${nameForLabel}の型の写真（左右スワイプで切り替え、${current + 1}/${slides.length}枚目）`
            : `${nameForLabel}の写真`
        }
        onPointerDown={(e) => {
          touchX.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (touchX.current == null) return;
          const dx = e.clientX - touchX.current;
          touchX.current = null;
          if (dx <= -40) go(current + 1);
          else if (dx >= 40) go(current - 1);
        }}
        onPointerCancel={() => {
          touchX.current = null;
        }}
      >
        <div
          className="flex transition-transform duration-300 ease-out"
          style={{ transform: `translateX(-${current * 100}%)` }}
        >
          {slides.map((s) => (
            <div key={s.key} className="relative w-full shrink-0">
              {/* Whole-photo frame: the insect must never be cropped
                  by the wide frame (a portrait cicada lost its head
                  and wingtips to object-cover). The photo itself is
                  object-contain; a blurred copy of it fills the
                  leftover space so the frame still reads as a photo. */}
              <div className="zukan-photo relative h-48 w-full overflow-hidden bg-[#141a33] landscape:h-40">
                <img
                  src={s.photoUrl}
                  alt=""
                  aria-hidden
                  className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-lg"
                  draggable={false}
                />
                <img
                  src={s.photoUrl}
                  alt={s.caught ? `${species.name}${s.label ? `（${s.label}）` : ""}の写真` : ""}
                  aria-hidden={!s.caught}
                  className={`relative h-full w-full object-contain ${
                    s.caught ? "" : "scale-110 blur-md brightness-[0.45]"
                  }`}
                  draggable={false}
                />
              </div>
              {!s.caught && (
                <p
                  className="absolute inset-0 flex items-center justify-center text-3xl font-bold text-[#f2ead8]/85"
                 
                >
                  ？
                </p>
              )}
              {s.label && (
                <p
                  className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-bold backdrop-blur-sm ${
                    s.rare
                      ? "bg-[#ffb84d]/90 text-[#2a1e08]"
                      : "bg-[#141a33]/72 text-[#f2ead8]"
                  }`}
                >
                  {found ? s.label : "？型"}
                  {s.rare && found ? "・レア" : ""}
                  {found && !s.caught ? "（まだ）" : ""}
                </p>
              )}
            </div>
          ))}
        </div>
        {slides.length > 1 && (
          <>
            <button
              type="button"
              aria-label={`${nameForLabel}の写真を前の型へ`}
              disabled={current === 0}
              onClick={() => go(current - 1)}
              className="absolute left-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#141a33]/65 text-base font-bold text-[#f2ead8] backdrop-blur-sm disabled:opacity-30"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label={`${nameForLabel}の写真を次の型へ`}
              disabled={current === slides.length - 1}
              onClick={() => go(current + 1)}
              className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#141a33]/65 text-base font-bold text-[#f2ead8] backdrop-blur-sm disabled:opacity-30"
            >
              ›
            </button>
          </>
        )}
      </div>
      {slides.length > 1 && (
        <div className="mt-1.5 flex items-center justify-center gap-1.5">
          {slides.map((s, i) => (
            <button
              key={s.key}
              type="button"
              aria-label={`${nameForLabel}の${found && s.label ? s.label : `${i + 1}枚目`}の写真を表示`}
              aria-current={i === current}
              onClick={() => go(i)}
              className="flex h-6 w-6 items-center justify-center"
            >
              <span
                className={`block rounded-full transition-all ${
                  i === current
                    ? "h-2 w-5 bg-[#ffb84d]"
                    : s.caught
                      ? "h-2 w-2 bg-[#b9b4a4]"
                      : "h-2 w-2 bg-[#3d4a78]"
                }`}
              />
            </button>
          ))}
        </div>
      )}
      {slide && (
        <p className="mt-0.5 text-right text-[11px] leading-relaxed text-[#8f8a7c]">
          {slide.photoCredit}
        </p>
      )}
    </div>
  );
}

function CatchCard({
  result,
  isNew,
  isNewMorph,
  points,
  cage,
  cageCapacity,
  cageCount,
  saving,
  recordFailed,
  error,
  playingClip,
  onPlayClip,
  onChoose,
}: {
  result: CatchResult;
  isNew: boolean;
  isNewMorph: boolean;
  points: {
    recordPoints: number;
    isNewSpecies: boolean;
    isNewMorph: boolean;
    isRareMorph: boolean;
  } | null;
  /** Cage as it stands now, for the full/swap decision. */
  cage: CageItem[];
  cageCapacity: number;
  cageCount: number;
  saving: boolean;
  recordFailed: boolean;
  error: string | null;
  playingClip: boolean;
  onPlayClip: () => void;
  onChoose: (
    choice:
      | { cageIndex: CageIndex }
      | "release"
      | { replaceCaptureId: number; cageIndex: CageIndex },
  ) => void;
}) {
  const species = SPECIES_BY_ID[result.speciesId];
  const morph = morphDef(species, result.morph);
  const cageSizes: [number, number] = [
    cage.filter((c) => c.cageIndex === 0).length,
    cage.filter((c) => c.cageIndex === 1).length,
  ];
  const cageFull = ([0, 1] as const)
    .filter((i) => i < cageCount)
    .every((i) => cageSizes[i] >= cageCapacity);
  // Full cage: 入れ替える opens the list of cage-mates to release
  // in exchange, inside the card.
  const [swapOpen, setSwapOpen] = useState(false);
  return (
    <div className="catch-overlay absolute inset-0 z-30 flex items-end justify-center bg-[#141a33]/55 p-4 pb-6">
      <div className="catch-card-in catch-card max-h-full w-full max-w-md panel-scroll overflow-y-auto rounded-2xl bg-[#1e2747]/97 p-5 shadow-2xl landscape:max-w-lg landscape:p-4">
        <p className="catch-kicker text-xs tracking-widest text-[#ffb84d]">
          {isNew
            ? "図鑑に新しい種！"
            : morph?.rare
              ? `レアな${morph.label}！`
              : isNewMorph && morph
                ? `新しい型：${morph.label}！`
                : "捕れた！"}
        </p>
        <h2 className="catch-name mt-1 text-2xl font-bold">
          {species.name}
        </h2>
        <p className="catch-sci text-xs text-[#b9b4a4]">
          {species.scientific}／{orderOf(species)}・{species.family}
        </p>
        {morph && (
          <p className="catch-morph mt-2">
            <span
              className={`rounded-full px-3 py-1 text-sm font-bold ${
                morph.rare
                  ? "bg-[#ffb84d] text-[#2a1e08]"
                  : "bg-[#87a860]/30 text-[#cfe3b4]"
              }`}
            >
              {morph.label}
              {morph.rare ? "（レア）" : ""}
              {isNewMorph && !isNew ? "・図鑑に新しい型" : ""}
            </span>
          </p>
        )}
        {/* Same whole-photo frame as the zukan: contain, never crop
            the insect; blurred copy fills the sides. */}
        <div className="catch-photo-in catch-photo relative mt-3 h-44 w-full overflow-hidden rounded-xl bg-[#141a33] landscape:h-28">
          <img
            src={morph?.photoUrl ?? species.photoUrl}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-lg"
            draggable={false}
          />
          <img
            src={morph?.photoUrl ?? species.photoUrl}
            alt={`${species.name}${morph ? `（${morph.label}）` : ""}の写真`}
            className="relative h-full w-full object-contain"
            draggable={false}
          />
        </div>
        <p className="catch-photo-credit mt-1 text-right text-[11px] text-[#8f8a7c]">
          {morph?.photoCredit ?? species.photoCredit}
        </p>
        <dl className="catch-stats mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-[#b9b4a4]">体長</dt>
            <dd className="font-semibold tabular-nums">{result.sizeMm.toFixed(1)} mm</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#b9b4a4]">雌雄</dt>
            <dd className="font-semibold">{result.sex === "male" ? "雄" : "雌"}</dd>
          </div>
          {morph && (
            <div className="flex justify-between">
              <dt className="text-[#b9b4a4]">型</dt>
              <dd className="font-semibold">
                {morph.label}
                {morph.rare ? "（レア）" : ""}
              </dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-[#b9b4a4]">場所</dt>
            <dd className="font-semibold">{result.habitat}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#b9b4a4]">時刻</dt>
            <dd className="font-semibold tabular-nums">{result.gameTime}</dd>
          </div>
        </dl>
        {points && (
          <p className="catch-points mt-3 rounded-xl bg-[#ffb84d]/14 px-3 py-2 text-sm text-[#f2ead8]">
            <span className="font-bold text-[#ffb84d]">
              記録{points.recordPoints}ポイント
            </span>
            {points.isNewSpecies ? (
              <span className="ml-1.5 text-xs text-[#d8d2c0]">
                （初記録ボーナス）
              </span>
            ) : points.isRareMorph || points.isNewMorph ? (
              <span className="ml-1.5 text-xs text-[#d8d2c0]">
                （新しい型ボーナス）
              </span>
            ) : null}
            <span className="catch-points-note mt-0.5 block text-xs text-[#b9b4a4]">
              {cageFull
                ? `かごがいっぱい（${cage.length}/${cageCapacity * cageCount}匹）`
                : "家の図鑑で記録するとポイントになる"}
            </span>
          </p>
        )}
        <p className="catch-song mt-3 text-sm leading-relaxed text-[#d8d2c0]">
          {species.song ?? species.ecology}
        </p>
        {species.audioUrl && (
          <button
            type="button"
            aria-label={`${species.name}の声を聴く`}
            aria-pressed={playingClip}
            onClick={onPlayClip}
            className={`catch-audio mt-3 w-full rounded-xl py-2.5 text-sm font-bold ${
              playingClip
                ? "bg-[#87a860] text-[#14240c]"
                : "bg-[#232a4a] text-[#ffb84d]"
            }`}
          >
            {playingClip ? "■ 声を止める" : "▶ 鳴き声を聴く"}
          </button>
        )}
        {species.credit && (
          <p className="catch-credit mt-1.5 text-[11px] leading-relaxed text-[#8f8a7c]">
            {species.credit}
          </p>
        )}
        {error && <p className="catch-error mt-2 text-sm text-[#ff9a7a]">{error}</p>}
        {recordFailed ? (
          <button
            type="button"
            aria-label="図鑑に記録し直す"
            disabled={saving}
            onClick={() => onChoose("release")}
            className="catch-actions mt-4 w-full rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:opacity-60"
          >
            {saving ? "記録中…" : "もう一度記録する"}
          </button>
        ) : swapOpen ? (
          <div className="catch-actions catch-swap mt-4">
            <p className="text-sm font-bold text-[#f2ead8]">
              どれと入れ替える？
            </p>
            <ul className="mt-2 space-y-2">
              {cage.map((item) => {
                const sp = SPECIES_BY_ID[item.speciesId];
                const itemMorph = morphDef(sp, item.morph);
                return (
                  <li
                    key={item.captureId}
                    className="flex items-center gap-3 rounded-2xl border border-[#3d4a78] bg-[#141a33]/70 p-3"
                  >
                    <img
                      src={itemMorph?.photoUrl ?? sp.photoUrl}
                      alt=""
                      aria-hidden
                      className="h-11 w-11 shrink-0 rounded-lg object-cover"
                      draggable={false}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm font-bold"
                       
                      >
                        {cageCount > 1 ? `カゴ${item.cageIndex + 1}・` : ""}
                        {sp.name}
                        {itemMorph && (
                          <span className="ml-1.5 text-xs font-medium text-[#cfe3b4]">
                            {itemMorph.label}
                          </span>
                        )}
                        {item.isNewSpecies && (
                          <span className="ml-1.5 rounded-full bg-[#ffb84d] px-1.5 py-0.5 text-[10px] font-bold text-[#2a1e08]">
                            初記録
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#b9b4a4]">
                        {item.sex === "male" ? "雄" : "雌"}・
                        {item.sizeMm.toFixed(1)}mm・記録
                        <span className="font-bold tabular-nums text-[#ffb84d]">
                          {item.recordPoints}ポイント
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`${sp.name}を逃がして入れ替える`}
                      disabled={saving}
                      onClick={() =>
                        onChoose({
                          replaceCaptureId: item.captureId,
                          cageIndex: item.cageIndex,
                        })
                      }
                      className="shrink-0 rounded-xl bg-[#ffb84d] px-3 py-2 text-xs font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:opacity-60"
                    >
                      入れ替える
                    </button>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              aria-label="入れ替えをやめる"
              disabled={saving}
              onClick={() => setSwapOpen(false)}
              className="mt-3 w-full rounded-xl bg-[#232a4a] py-3 text-base font-bold text-[#d8d2c0] active:bg-[#2c3460] disabled:opacity-60"
            >
              戻る
            </button>
          </div>
        ) : (
          <div
            className={`catch-actions mt-4 grid gap-3 ${cageCount > 1 && !cageFull ? "grid-cols-3" : "grid-cols-2"}`}
          >
            {cageFull ? (
              <button
                type="button"
                aria-label="入れ替える虫を選ぶ"
                disabled={saving || !points}
                onClick={() => setSwapOpen(true)}
                className="rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:opacity-60"
              >
                {saving && !points ? "記録中…" : "入れ替える"}
              </button>
            ) : (
              ([0, 1] as const)
                .filter((i) => i < cageCount)
                .map((cageIndex) => (
                  <button
                    key={cageIndex}
                    type="button"
                    aria-label={
                      cageCount > 1
                        ? `カゴ${cageIndex + 1}に入れる`
                        : "カゴに入れる"
                    }
                    disabled={
                      saving ||
                      !points ||
                      cageSizes[cageIndex] >= cageCapacity
                    }
                    onClick={() => onChoose({ cageIndex })}
                    className="rounded-xl bg-[#ffb84d] py-3 text-base font-bold text-[#2a1e08] active:bg-[#f5a83a] disabled:bg-[#3d4a78] disabled:text-[#b9b4a4] disabled:opacity-60"
                  >
                    {saving && !points
                      ? "記録中…"
                      : cageCount > 1
                        ? `カゴ${cageIndex + 1}に入れる`
                        : "カゴに入れる"}
                    <span className="block text-xs font-medium">
                      {cageSizes[cageIndex]}/{cageCapacity}匹
                    </span>
                  </button>
                ))
            )}
            <button
              type="button"
              aria-label="逃がす"
              disabled={saving || !points}
              onClick={() => onChoose("release")}
              className="rounded-xl bg-[#232a4a] py-3 text-base font-bold text-[#d8d2c0] active:bg-[#2c3460] disabled:opacity-60"
            >
              逃がす
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Touch controls, one layer for both views. A touch on the left side
 * becomes the floating movement stick (invisible until touched,
 * appears under the thumb); in first person any other touch drags
 * the head around. The two pointers are tracked independently, so
 * the player can walk with the left thumb while looking around with
 * the right. The HUD strip at the top and the buttons (z-20) stay
 * free of both.
 *
 * A mouse in first person is FPS-style and does not depend on
 * pointer lock succeeding: entering first person on a fine-pointer
 * device arms mouse look right away, plain mouse movement turns the
 * head (no drag), and a left click on the scene swings the net.
 * Clicks also ask for real pointer lock; where the frame grants it
 * the cursor hides and movement keeps turning past the screen edge,
 * and where it refuses (sandboxed iframe, re-lock cooldown) the
 * same movement/click controls keep working with a visible cursor.
 * Esc frees the mouse either way; the next scene click re-arms
 * mouse look without swinging. In the overhead view the mouse keeps
 * the stick drag, as before.
 */
type MouseLookState = "off" | "locked" | "fallback";

function TouchControls({
  lookMode,
  mouseLook,
  onMove,
  onDrag,
  onSwing,
  onMouseLookChange,
  registerRequestLock,
}: {
  lookMode: boolean;
  mouseLook: MouseLookState;
  onMove: (x: number, y: number) => void;
  onDrag: (dx: number, dy: number) => void;
  onSwing: () => void;
  onMouseLookChange: (state: MouseLookState) => void;
  registerRequestLock: (fn: (() => void) | null) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState<{
    pointerId: number;
    ox: number;
    oy: number;
    dx: number;
    dy: number;
  } | null>(null);
  const lookRef = useRef<{ pointerId: number; x: number; y: number } | null>(
    null,
  );
  // Last cursor position for the no-lock fallback, so movement is
  // measured as deltas. Null until the first move after arming, so
  // arming itself never snaps the view.
  const lastMouseRef = useRef<{ x: number; y: number } | null>(null);
  // When the last lock request was refused. Retries wait out a
  // short cooldown (Chrome also enforces one after Esc), then the
  // next scene click tries again, so a transient refusal does not
  // strand the player in the fallback forever.
  const lockFailedAtRef = useRef(0);
  // Set when the player deliberately frees the mouse (Esc / right
  // click / lock released): mouse movement must not re-arm look
  // until a scene click or re-entering first person.
  const disarmedRef = useRef(false);
  const prevMouseLookRef = useRef(mouseLook);
  const RADIUS = 54;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onDragRef = useRef(onDrag);
  onDragRef.current = onDrag;
  const mouseLookRef = useRef(mouseLook);
  mouseLookRef.current = mouseLook;
  const mouseLookChangeRef = useRef(onMouseLookChange);
  mouseLookChangeRef.current = onMouseLookChange;
  const registerRequestLockRef = useRef(registerRequestLock);
  registerRequestLockRef.current = registerRequestLock;

  // If the layer unmounts mid-drag (catch card, zukan), stop the player.
  useEffect(() => () => onMoveRef.current(0, 0), []);

  const requestLock = () => {
    const el = layerRef.current;
    if (!el) return;
    if (document.pointerLockElement === el) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      return;
    }
    if (Date.now() - lockFailedAtRef.current < 1500) return;
    const refused = () => {
      // Refused (frame policy, cooldown): fallback look stays on.
      lockFailedAtRef.current = Date.now();
    };
    try {
      const pending = el.requestPointerLock() as Promise<void> | undefined;
      pending?.catch(refused);
    } catch {
      refused();
    }
  };

  // Let App engage the lock from the view-toggle click.
  useEffect(() => {
    registerRequestLockRef.current(requestLock);
    return () => registerRequestLockRef.current(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real pointer lock engaging/disengaging. Disengaging (Esc, which
  // the browser handles itself) turns mouse look fully off; the
  // fallback only runs while armed, never as a surprise after Esc.
  useEffect(() => {
    const el = layerRef.current;
    const onChange = () => {
      if (document.pointerLockElement === el) {
        lockFailedAtRef.current = 0;
        lastMouseRef.current = null;
        mouseLookChangeRef.current("locked");
      } else if (mouseLookRef.current === "locked") {
        lastMouseRef.current = null;
        mouseLookChangeRef.current("off");
      }
    };
    const onError = () => {
      lockFailedAtRef.current = Date.now();
    };
    document.addEventListener("pointerlockchange", onChange);
    document.addEventListener("pointerlockerror", onError);
    return () => {
      document.removeEventListener("pointerlockchange", onChange);
      document.removeEventListener("pointerlockerror", onError);
      if (document.pointerLockElement === el) document.exitPointerLock();
      mouseLookChangeRef.current("off");
    };
  }, []);

  // Entering first person arms mouse look immediately on devices
  // with a real mouse, so moving the mouse looks around and the
  // first click already swings — no capture click needed first.
  // Leaving first person frees the mouse. Keyed on lookMode only:
  // Esc turning mouse look off must not re-arm it.
  useEffect(() => {
    if (!lookMode) {
      if (document.pointerLockElement === layerRef.current) {
        document.exitPointerLock();
      }
      lastMouseRef.current = null;
      if (mouseLookRef.current !== "off") mouseLookChangeRef.current("off");
      return;
    }
    lockFailedAtRef.current = 0;
    disarmedRef.current = false;
    lastMouseRef.current = null;
    if (
      mouseLookRef.current === "off" &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      mouseLookChangeRef.current("fallback");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookMode]);

  // Esc in fallback (handled in App) or any other switch-off while
  // a real lock is somehow held: release it.
  useEffect(() => {
    if (
      mouseLook === "off" &&
      document.pointerLockElement === layerRef.current
    ) {
      document.exitPointerLock();
    }
    if (mouseLook === "off") {
      lastMouseRef.current = null;
      if (prevMouseLookRef.current !== "off") disarmedRef.current = true;
    }
    prevMouseLookRef.current = mouseLook;
  }, [mouseLook]);

  // Some embedded webviews report a coarse pointer even with a real
  // mouse attached, so the fine-pointer auto-arm above can miss.
  // The first actual mouse movement in first person arms look too
  // (unless the player just freed the mouse with Esc).
  useEffect(() => {
    if (!lookMode || mouseLook !== "off") return;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || disarmedRef.current) return;
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
      mouseLookChangeRef.current("fallback");
    };
    window.addEventListener("pointermove", onPointerMove);
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, [lookMode, mouseLook]);

  // Mouse movement turns the head while mouse look is armed. Heard
  // on the window, not just this layer, so crossing the HUD or the
  // buttons keeps turning (and locked movement, which retargets to
  // the lock element, is heard the same way). Locked movement uses
  // movement deltas; the fallback measures cursor deltas, clamped
  // so re-entering the window never snaps the view.
  useEffect(() => {
    if (!lookMode || mouseLook === "off") return;
    const clampDelta = (v: number) => Math.max(-160, Math.min(160, v));
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (mouseLook === "locked") {
        if (e.movementX || e.movementY) {
          onDragRef.current(clampDelta(e.movementX), clampDelta(e.movementY));
        }
        return;
      }
      const last = lastMouseRef.current;
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      if (dx || dy) onDragRef.current(clampDelta(dx), clampDelta(dy));
    };
    const forget = () => {
      lastMouseRef.current = null;
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("blur", forget);
    document.addEventListener("mouseleave", forget);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", forget);
      document.removeEventListener("mouseleave", forget);
    };
  }, [lookMode, mouseLook]);

  // Fallback only: the cursor cannot leave the window, so parking
  // it against an edge keeps turning that way instead of stranding
  // the view. Small threshold, moderate speed.
  useEffect(() => {
    if (!lookMode || mouseLook !== "fallback") return;
    const timer = window.setInterval(() => {
      const last = lastMouseRef.current;
      const rect = layerRef.current?.getBoundingClientRect();
      if (!last || !rect) return;
      const EDGE = 6;
      const STEP = 14;
      let dx = 0;
      let dy = 0;
      if (last.x <= rect.left + EDGE) dx = -STEP;
      else if (last.x >= rect.right - EDGE) dx = STEP;
      if (last.y <= rect.top + EDGE) dy = -STEP;
      else if (last.y >= rect.bottom - EDGE) dy = STEP;
      if (dx || dy) onDragRef.current(dx, dy);
    }, 50);
    return () => window.clearInterval(timer);
  }, [lookMode, mouseLook]);

  const offsetFor = (clientX: number, clientY: number, ox: number, oy: number) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect) return { dx: 0, dy: 0 };
    let dx = clientX - rect.left - ox;
    let dy = clientY - rect.top - oy;
    const mag = Math.hypot(dx, dy);
    if (mag > RADIUS) {
      dx = (dx / mag) * RADIUS;
      dy = (dy / mag) * RADIUS;
    }
    return { dx, dy };
  };

  const emit = (dx: number, dy: number) => {
    if (Math.hypot(dx, dy) < 7) {
      onMove(0, 0);
    } else {
      onMove(dx / RADIUS, dy / RADIUS);
    }
  };

  return (
    <div
      ref={layerRef}
      role="application"
      aria-label={
        lookMode
          ? "移動と見回し（左側スティック／WASDで移動、マウスを動かして視点を回す、左クリックで捕る）"
          : "移動スティック（画面の左側を触ってドラッグ）"
      }
      className={`absolute inset-0 z-10 touch-none select-none ${
        lookMode && mouseLook === "fallback" ? "cursor-none" : ""
      }`}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && lookMode) {
          // Right click frees the mouse, like Esc.
          if (e.button === 2) {
            if (mouseLook === "locked") document.exitPointerLock();
            else if (mouseLook === "fallback") onMouseLookChange("off");
            return;
          }
          if (e.button !== 0) return;
          if (mouseLook === "off") {
            // Re-arm after Esc: this click only starts mouse look
            // (and asks for pointer lock); it never swings.
            lockFailedAtRef.current = 0;
            disarmedRef.current = false;
            lastMouseRef.current = { x: e.clientX, y: e.clientY };
            onMouseLookChange("fallback");
            requestLock();
            return;
          }
          // Mouse look armed (locked or fallback): left click on
          // the scene swings the net, FPS-style. In fallback the
          // click also tries to upgrade to real pointer lock.
          onSwing();
          if (mouseLook === "fallback") requestLock();
          return;
        }
        const rect = layerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const ox = e.clientX - rect.left;
        const oy = e.clientY - rect.top;
        if (oy < 64) return; // the top strip belongs to the HUD
        // Left side is the stick zone (narrower in first person so
        // the right thumb has room to look around); a second touch
        // while the stick is held becomes the look drag.
        const stickZone = rect.width * (lookMode ? 0.5 : 0.62);
        if (!stick && ox <= stickZone) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setStick({ pointerId: e.pointerId, ox, oy, dx: 0, dy: 0 });
          onMove(0, 0);
        } else if (lookMode && !lookRef.current) {
          e.currentTarget.setPointerCapture(e.pointerId);
          lookRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        }
      }}
      onPointerMove={(e) => {
        // First-person mouse look is handled on the window above;
        // this layer tracks the touch stick / touch look-drag, and
        // the overhead mouse stick drag.
        if (e.pointerType === "mouse" && lookMode) return;
        if (stick && stick.pointerId === e.pointerId) {
          const { dx, dy } = offsetFor(e.clientX, e.clientY, stick.ox, stick.oy);
          setStick({ ...stick, dx, dy });
          emit(dx, dy);
          return;
        }
        const look = lookRef.current;
        if (look && look.pointerId === e.pointerId) {
          onDrag(e.clientX - look.x, e.clientY - look.y);
          look.x = e.clientX;
          look.y = e.clientY;
        }
      }}
      onPointerUp={(e) => {
        if (stick?.pointerId === e.pointerId) {
          setStick(null);
          onMove(0, 0);
        }
        if (lookRef.current?.pointerId === e.pointerId) lookRef.current = null;
      }}
      onPointerCancel={(e) => {
        if (stick?.pointerId === e.pointerId) {
          setStick(null);
          onMove(0, 0);
        }
        if (lookRef.current?.pointerId === e.pointerId) lookRef.current = null;
      }}
      onContextMenu={(e) => {
        if (lookMode) e.preventDefault();
      }}
    >
      {stick && (
        <>
          <div
            className="pointer-events-none absolute h-32 w-32 rounded-full border border-[#f2ead8]/35 bg-[#141a33]/40 backdrop-blur-[2px]"
            style={{
              left: stick.ox,
              top: stick.oy,
              transform: "translate(-50%, -50%)",
            }}
          />
          <div
            className="pointer-events-none absolute h-14 w-14 rounded-full bg-[#f2ead8]/85 shadow-lg"
            style={{
              left: stick.ox + stick.dx,
              top: stick.oy + stick.dy,
              transform: "translate(-50%, -50%)",
            }}
          />
        </>
      )}
    </div>
  );
}
