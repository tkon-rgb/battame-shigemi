// Weekend calendar (v0.6.0): the player works weekdays and can
// only collect from Friday evening to Sunday night. Weekday is
// counted from Friday so the playable days are 0, 1, 2 and the
// workdays that sleep skips over are 3..6 (Mon..Thu).

/** 0=金, 1=土, 2=日, 3=月, 4=火, 5=水, 6=木. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const WEEKDAY_LABELS = ["金", "土", "日", "月", "火", "水", "木"] as const;

export const SEASON_START = 201; // Jul 20
export const SEASON_END = 314; // Nov 10
export const FRIDAY_START_MIN = 1050; // 17:30
export const WAKE_MIN = 360; // 6:00
export const SLEEP_FROM_MIN = 1260; // 21:00

export function isWeekday(value: unknown): value is Weekday {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 6
  );
}

/**
 * Sleep is allowed from 21:00 through the small hours. Once the
 * clock passes 6:00 the day cannot be slept away (no daytime
 * naps): an all-nighter stays up until the next 21:00.
 */
export function canSleep(clockMin: number): boolean {
  return clockMin >= SLEEP_FROM_MIN || clockMin < WAKE_MIN;
}

export interface SleepResult {
  dayOfYear: number;
  weekday: Weekday;
  clockMin: number;
  /** True when the wake-up is a Friday evening (workdays were
   *  skipped, or the season wrapped): net-shop orders arrive. */
  fridayDelivery: boolean;
}

/**
 * Where sleeping now wakes the player, or null when it is not
 * sleepable time yet. Friday/Saturday nights wake the next
 * morning at 6:00; Sunday night (or any workday night reached by
 * staying up) skips the workdays and wakes the next Friday at
 * 17:30, which is when orders are delivered. Waking past the
 * season end (Nov 10) wraps to the next summer's first Friday.
 */
export function nextAfterSleep(args: {
  dayOfYear: number;
  weekday: Weekday;
  clockMin: number;
}): SleepResult | null {
  const { dayOfYear, weekday, clockMin } = args;
  if (!canSleep(clockMin)) return null;
  // The calendar date the player wakes on before any workday skip:
  // sleeping in the small hours wakes the same date at 6:00,
  // sleeping in the evening wakes the next date.
  let wakeDay = clockMin < WAKE_MIN ? dayOfYear : dayOfYear + 1;
  let wakeWeekday = ((weekday + (clockMin < WAKE_MIN ? 0 : 1)) % 7) as Weekday;
  let wakeClock = WAKE_MIN;
  let fridayDelivery = false;
  if (wakeWeekday >= 3) {
    // Waking on a workday: skip to Friday evening instead.
    wakeDay += 7 - wakeWeekday;
    wakeWeekday = 0;
    wakeClock = FRIDAY_START_MIN;
    fridayDelivery = true;
  }
  if (wakeDay > SEASON_END) {
    // Past Nov 10: a new summer, first Friday evening. Orders
    // still arrive.
    return {
      dayOfYear: SEASON_START,
      weekday: 0,
      clockMin: FRIDAY_START_MIN,
      fridayDelivery: true,
    };
  }
  return {
    dayOfYear: wakeDay,
    weekday: wakeWeekday,
    clockMin: wakeClock,
    fridayDelivery,
  };
}

/**
 * The weekend is over (v0.8.5): Monday 6:00 has arrived
 * without sleeping. Sunday night may run into the small
 * hours of Monday — that is still the weekend outing — but
 * from Monday morning the player has work, so collecting
 * cannot continue into Monday/Tuesday the way staying up
 * used to allow. Weekdays past Monday only occur in a save
 * written before this rule (or a debug session, which the
 * game exempts); they count as over too.
 */
export function isWeekendOver(weekday: Weekday, clockMin: number): boolean {
  return weekday > 3 || (weekday === 3 && clockMin >= WAKE_MIN);
}

/**
 * Where the forced weekend end lands, or null while the
 * weekend is still running: the next Friday at 17:30, the
 * same landing as sleeping on Sunday night — orders are
 * delivered, and waking past the season end (Nov 10) wraps
 * to the next summer's first Friday, exactly as
 * nextAfterSleep does. (If the season ends at Sunday
 * midnight, the game's midnight wrap fires first and this
 * is never reached; a Monday that is itself Nov 10 wraps
 * here instead.)
 */
export function nextAfterWeekendEnd(args: {
  dayOfYear: number;
  weekday: Weekday;
  clockMin: number;
}): SleepResult | null {
  const { dayOfYear, weekday, clockMin } = args;
  if (!isWeekendOver(weekday, clockMin)) return null;
  const wakeDay = dayOfYear + (7 - weekday); // Mon -> Fri is +4
  if (wakeDay > SEASON_END) {
    return {
      dayOfYear: SEASON_START,
      weekday: 0,
      clockMin: FRIDAY_START_MIN,
      fridayDelivery: true,
    };
  }
  return {
    dayOfYear: wakeDay,
    weekday: 0,
    clockMin: FRIDAY_START_MIN,
    fridayDelivery: true,
  };
}
