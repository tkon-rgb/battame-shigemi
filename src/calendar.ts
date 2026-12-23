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
