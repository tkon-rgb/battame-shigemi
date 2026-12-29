import { SPECIES, type SpeciesId } from "./species";
import type { GroundSurface } from "./world";

/**
 * All insect song is real recorded audio (see species credits), played
 * through per-individual gain / stereo-pan / lowpass nodes so direction
 * and distance can be judged by ear. Footsteps, the net whoosh and
 * (v0.8.6) the ambient bed are synthesized.
 */

/** What the ambient bed needs to know about the moment. */
export interface AmbientInput {
  /** Clock minutes 0..1440. */
  clockMin: number;
  sunriseMin: number;
  sunsetMin: number;
  dayOfYear: number;
  /** Metres to the river's waterline (world.riverNearest). */
  riverDist: number;
  indoor: boolean;
  /** Overall scale: 1 in the field, 0.25 behind the catch card. */
  scale: number;
}

/**
 * Nominal gains for the three ambient layers plus the bus
 * muffling. The noise buffers are RMS-normalised to 0.5, so a
 * gain of 0.02 is about -40dBFS RMS before filtering — well
 * under a singing insect a few metres off (voice gain
 * 0.25-0.5 there) and under the footstep peaks, which is the
 * point: the bed fills the silence a stopped singer leaves
 * (its recording's own wind/room tone used to vanish with it,
 * 2026-12-29 player report) without masking the faint,
 * distant voices the player localises by ear. It is not part
 * of the footstep-masking model either — that stays a volume
 * dip on the voices themselves.
 */
export interface AmbientMix {
  wind: number;
  river: number;
  distant: number;
  /** Centre of the distant-insect shimmer: cicada haze by
   *  day, lower cricket haze by night. */
  distantHz: number;
  /** Ambient bus lowpass: open outdoors, wall-muffled indoors. */
  muffleHz: number;
}

const smooth01 = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Ambient balance by hour and season (v0.8.6). Day is wind
 * and river with a thin cicada haze in high summer; night
 * drops the wind and lets the river carry, with a faint
 * cricket haze that peaks toward autumn; dawn and dusk thin
 * everything out a little (the twilight singers own those
 * minutes). Autumn wind picks up slightly as the insect
 * haze fades. Indoors the whole bed drops to about an
 * eighth and muffles, as if through the house wall.
 */
export function ambientMix(input: AmbientInput): AmbientMix {
  const { clockMin, sunriseMin, sunsetMin, dayOfYear } = input;
  const daylight =
    smooth01((clockMin - (sunriseMin - 20)) / 80) *
    (1 - smooth01((clockMin - (sunsetMin - 40)) / 80));
  const twilight = Math.min(
    1,
    Math.exp(-Math.pow((clockMin - sunriseMin) / 45, 2)) +
      Math.exp(-Math.pow((clockMin - sunsetMin) / 45, 2)),
  );
  const thin = 1 - 0.4 * twilight;
  const autumn = smooth01((dayOfYear - 240) / 70);
  const summerHaze = Math.exp(-Math.pow((dayOfYear - 232) / 38, 2));
  const autumnHaze = Math.exp(-Math.pow((dayOfYear - 258) / 45, 2));

  const wind = (0.016 + 0.013 * daylight) * (0.85 + 0.3 * autumn) * thin;
  // River: full at the bank, a presence at the house (~11m
  // from the south water), barely there in the east forest.
  const river =
    (0.034 / (1 + Math.pow(Math.max(0, input.riverDist) / 9, 1.6))) *
    (0.9 + 0.25 * (1 - daylight)) *
    (1 - 0.25 * twilight);
  const distantDay = 0.0065 * (0.35 + 0.65 * summerHaze);
  const distantNight = 0.0045 * (0.4 + 0.6 * autumnHaze);
  const distant =
    (distantNight + (distantDay - distantNight) * daylight) * thin;

  const level = input.scale * (input.indoor ? 0.12 : 1);
  return {
    wind: wind * level,
    river: river * level,
    distant: distant * level,
    distantHz: 4200 + 1400 * daylight,
    muffleHz: input.indoor ? 850 : 16000,
  };
}
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SpeciesId, AudioBuffer>();
  /** Encoded clips kept so the graph can be rebuilt on a fresh context. */
  private rawData = new Map<SpeciesId, ArrayBuffer>();
  private loadPromise: Promise<void> | null = null;
  private clipSource: AudioBufferSourceNode | null = null;
  private clipGain: GainNode | null = null;
  /** Synthesized ambient bed (v0.8.6), rebuilt with the graph. */
  private ambient: AmbientNodes | null = null;

  /** Fired after the context was rebuilt; voices must be re-attached. */
  onGraphRebuilt: (() => void) | null = null;

  /**
   * Sound may be stopped after an app switch. This is internal only:
   * no banner is shown and no dedicated button is asked for. Recovery
   * first retries on its own when the app returns; if iOS refuses
   * resume() without a user gesture, the player's first ordinary game
   * touch (stick, net, sneak, any button) drives the recovery.
   */
  private pendingRecovery = false;
  /** The player has unlocked audio with a tap at least once. */
  private unlocked = false;
  private wasHidden = false;
  /** The context was interrupted/suspended while the app was away. */
  private awayInterrupted = false;
  /**
   * Our own resume() visibly moved the context back to "running"
   * after the return, so the output is trusted again without waiting
   * for a touch. If the context was already "running" when we got
   * back (iOS can report that while the output is still silent),
   * this stays false and the first touch does a suspend/resume cycle.
   */
  private autoTransitioned = false;
  private recovering: Promise<boolean> | null = null;
  /** A touch landed while recovery was in flight; retry once if it fails. */
  private gestureRetryQueued = false;
  private lastGestureAt = 0;
  private watchdogTimer: number | null = null;
  private returnCheckTimer: number | undefined = undefined;
  private autoRetryTimers: number[] = [];
  private nonRunningSince = 0;
  private lastResumeAttempt = 0;
  private lastCtxTime = -1;
  private lastCtxTimeAt = 0;

  constructor() {
    // App-switch recovery. On iOS the context is left "interrupted"
    // (or reports "running" while its clock is frozen and no sound
    // comes out), and resume() outside a tap is sometimes refused —
    // which is why recovery used to need a dedicated button press.
    // Now returning to the app retries resume() on a schedule, and
    // whatever iOS still refuses is recovered by the first ordinary
    // game touch, with no banner in between.
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("focus", this.onFocus);
    window.addEventListener("pointerdown", this.onGesture, true);
    window.addEventListener("touchstart", this.onGesture, true);
    window.addEventListener("touchend", this.onGesture, true);
    window.addEventListener("keydown", this.onGesture, true);
  }

  dispose(): void {
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("pageshow", this.onPageShow);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("focus", this.onFocus);
    window.removeEventListener("pointerdown", this.onGesture, true);
    window.removeEventListener("touchstart", this.onGesture, true);
    window.removeEventListener("touchend", this.onGesture, true);
    window.removeEventListener("keydown", this.onGesture, true);
    if (this.watchdogTimer !== null) window.clearInterval(this.watchdogTimer);
    window.clearTimeout(this.returnCheckTimer);
    this.clearAutoRetries();
    this.stopClip();
    this.stopAmbient();
  }

  /** Context state for the sound-position debug readout. */
  get stateLabel(): string {
    if (!this.ctx) return "未開始";
    return this.pendingRecovery
      ? `${this.ctx.state as string}・復帰待ち`
      : (this.ctx.state as string);
  }

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden") {
      this.markAway();
    } else {
      this.handleReturn();
    }
  };

  private onPageHide = (): void => this.markAway();

  private onPageShow = (): void => {
    if (this.wasHidden) this.handleReturn();
  };

  private onBlur = (): void => this.markAway();

  private onFocus = (): void => {
    if (this.wasHidden) {
      this.handleReturn();
    } else if (this.ctx && this.unlocked && this.ctx.state !== "running") {
      this.scheduleHealthCheck(900);
    }
  };

  private onGesture = (): void => {
    this.lastGestureAt = performance.now();
    if (!this.ctx || !this.unlocked) return;
    if (!this.pendingRecovery && this.ctx.state === "running") return;
    // The first ordinary game touch after a return is the recovery
    // gesture: stick, net, sneak, zukan — anything. No dedicated
    // button, and the touch still does its normal job because this
    // listener only observes (capture phase, no preventDefault).
    if (this.recovering) {
      // e.g. pointerdown started recovery and touchend of the same
      // tap arrives while it is still in flight: if the first try
      // fails (pointerdown may not count as activation on iOS),
      // retry once on the strength of this later gesture.
      this.gestureRetryQueued = true;
      return;
    }
    void this.resumeFromGesture();
  };

  private markAway(): void {
    this.wasHidden = true;
    if (this.ctx && this.ctx.state !== "running") this.awayInterrupted = true;
    this.autoTransitioned = false;
    this.nonRunningSince = 0;
    this.lastCtxTime = -1;
    this.clearAutoRetries();
  }

  private handleReturn(): void {
    const wasAway = this.wasHidden;
    this.wasHidden = false;
    if (!wasAway || !this.ctx || !this.unlocked) return;
    if (this.ctx.state !== "running") this.awayInterrupted = true;
    if (this.awayInterrupted || this.ctx.state !== "running") {
      // Arm gesture recovery silently, then try hard to recover
      // without any touch at all. Whether the context was merely
      // interrupted while away no longer decides anything on its
      // own — earlier that alone raised the banner even when the
      // sound had already come back by itself.
      this.pendingRecovery = true;
      this.startAutoRecovery();
    }
    this.scheduleHealthCheck(700);
  }

  private clearAutoRetries(): void {
    for (const timer of this.autoRetryTimers) window.clearTimeout(timer);
    this.autoRetryTimers = [];
  }

  /**
   * Retry resume() on a short schedule after returning. iOS often
   * accepts it once the app is fully foregrounded again, just not
   * necessarily in the first visibilitychange tick — a single
   * attempt was the difference between "came back on its own" and
   * "needed the button". A context still stuck "interrupted" after
   * ~1.4s also gets one suspend/resume cycle, which can unstick it;
   * it was silent anyway, so the cycle cannot make things worse.
   * Anything still refused stays armed for the first game touch.
   */
  private startAutoRecovery(): void {
    this.clearAutoRetries();
    const attempt = (cycle: boolean) => {
      if (
        !this.pendingRecovery ||
        !this.ctx ||
        document.visibilityState !== "visible" ||
        this.recovering
      ) {
        return;
      }
      if (this.ctx.state === "running") {
        // Already running: if our own resume() got it there, the
        // output is trusted. If it was running before we could
        // observe a transition, it may be the silent kind — leave
        // recovery armed for the first touch rather than cycling a
        // possibly-audible context into a suspended one. The one
        // exception is a verifiably frozen clock: that is certainly
        // silent, so a cycle cannot make it worse.
        if (this.autoTransitioned) {
          this.clearPendingRecovery();
        } else if (cycle) {
          void (async () => {
            if (await this.verifyAdvancing()) return;
            if (!this.pendingRecovery || this.recovering) return;
            await this.suspendCycle(false);
            if (
              this.pendingRecovery &&
              this.autoTransitioned &&
              this.ctx?.state === "running" &&
              (await this.verifyAdvancing())
            ) {
              this.clearPendingRecovery();
            }
          })();
        }
        return;
      }
      void (async () => {
        if (cycle) await this.suspendCycle(false);
        else await this.attemptResume(false);
        if (
          this.pendingRecovery &&
          this.autoTransitioned &&
          this.ctx?.state === "running" &&
          (await this.verifyAdvancing())
        ) {
          this.clearPendingRecovery();
        }
      })();
    };
    attempt(false);
    for (const [delay, cycle] of [
      [200, false],
      [600, false],
      [1400, true],
      [3000, false],
    ] as const) {
      this.autoRetryTimers.push(
        window.setTimeout(() => attempt(cycle), delay),
      );
    }
  }

  /**
   * After returning (or an interruption while visible), give the
   * context a moment, then arm silent gesture recovery if it is
   * still not running or its clock is not advancing.
   */
  private scheduleHealthCheck(delayMs: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const startTime = ctx.currentTime;
    window.clearTimeout(this.returnCheckTimer);
    this.returnCheckTimer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" || this.ctx !== ctx) return;
      const stalled = ctx.currentTime - startTime < 0.2;
      if (ctx.state !== "running" || stalled) {
        this.pendingRecovery = true;
        this.startAutoRecovery();
      }
    }, delayMs);
  }

  private clearPendingRecovery(): void {
    this.pendingRecovery = false;
    this.awayInterrupted = false;
    this.gestureRetryQueued = false;
    this.clearAutoRetries();
  }

  /**
   * Watchdog for webviews where visibility/focus events never reach
   * the page: while visible and unlocked, a context that stays
   * non-running, or whose clock stops advancing, is stopped sound.
   */
  private startWatchdog(): void {
    if (this.watchdogTimer !== null) return;
    this.watchdogTimer = window.setInterval(() => {
      const ctx = this.ctx;
      if (!ctx || !this.unlocked || document.visibilityState !== "visible") {
        this.nonRunningSince = 0;
        this.lastCtxTime = -1;
        return;
      }
      const now = performance.now();
      if (ctx.state !== "running") {
        if (!this.nonRunningSince) this.nonRunningSince = now;
        if (now - this.nonRunningSince > 900 && !this.pendingRecovery) {
          // No return event reached us, but the sound is stopped:
          // arm silent recovery and start retrying on our own.
          this.pendingRecovery = true;
          this.startAutoRecovery();
        } else if (now - this.lastResumeAttempt > 1600 && !this.recovering) {
          // Backstop after the auto-retry schedule has run out.
          void this.attemptResume(false);
        }
        this.lastCtxTime = -1;
        return;
      }
      this.nonRunningSince = 0;
      if (ctx.currentTime !== this.lastCtxTime) {
        this.lastCtxTime = ctx.currentTime;
        this.lastCtxTimeAt = now;
        if (this.pendingRecovery && this.autoTransitioned) {
          this.clearPendingRecovery();
        }
      } else if (now - this.lastCtxTimeAt > 1700 && !this.pendingRecovery) {
        // "running" but the clock is frozen: silent on iOS.
        this.pendingRecovery = true;
        this.startAutoRecovery();
      }
    }, 650);
  }

  private createGraph(): AudioContext {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.ambient = createAmbientNodes(ctx, this.master);
    ctx.addEventListener("statechange", () => {
      if (this.ctx !== ctx || ctx.state === "running") return;
      if (this.wasHidden || document.visibilityState === "hidden") {
        this.awayInterrupted = true;
      } else if (this.unlocked) {
        // Interrupted while visible (call, Siri, route change).
        this.scheduleHealthCheck(900);
      }
    });
    return ctx;
  }

  /** Must be called from a user gesture. */
  ensureContext(): AudioContext {
    if (!this.ctx) this.createGraph();
    this.unlocked = true;
    this.startWatchdog();
    const ctx = this.ctx as AudioContext;
    if (ctx.state !== "running" && !this.recovering) {
      void this.attemptResume(true).then((ok) => {
        if (ok) this.clearPendingRecovery();
      });
    }
    return ctx;
  }

  /** Play a short silent buffer; part of the iOS unlock ritual. */
  private playUnlockBuffer(): void {
    if (!this.ctx || !this.master) return;
    try {
      const source = this.ctx.createBufferSource();
      source.buffer = this.ctx.createBuffer(
        1,
        Math.max(1, Math.floor(this.ctx.sampleRate * 0.05)),
        this.ctx.sampleRate,
      );
      source.connect(this.master);
      source.start();
    } catch {
      /* a failed unlock buffer must not break recovery */
    }
  }

  private async attemptResume(unlock: boolean): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx) return false;
    this.lastResumeAttempt = performance.now();
    // The unlock buffer and the resume() call itself must happen
    // synchronously inside the gesture handler on iOS; scheduling
    // the buffer only after resume() resolves is too late. Starting
    // it while suspended is fine — it plays once the context runs.
    if (unlock) this.playUnlockBuffer();
    if (ctx.state === "running") return true;
    try {
      await Promise.race([
        ctx.resume(),
        // In a gesture a refused resume() can hang instead of
        // rejecting; don't let it eat the whole activation window
        // (or swallow the touchend of the same tap) before the
        // next recovery step gets its chance.
        new Promise<void>((resolve) =>
          window.setTimeout(resolve, unlock ? 450 : 900),
        ),
      ]);
    } catch {
      /* resume refused; auto-retry / first-touch recovery covers it */
    }
    const ok = this.ctx === ctx && (ctx.state as string) === "running";
    if (ok) {
      // We observed the transition back to running ourselves.
      this.autoTransitioned = true;
      if (unlock) this.playUnlockBuffer();
    }
    return ok;
  }

  /**
   * Suspend then resume. Unsticks an "interrupted" context that
   * plain resume() cannot, and re-routes a "running" context whose
   * output stayed silent after an app switch.
   */
  private async suspendCycle(unlock: boolean): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx) return false;
    try {
      await Promise.race([
        ctx.suspend(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
    } catch {
      /* suspend refused; resume below still gets its chance */
    }
    if (this.ctx !== ctx) return false;
    return this.attemptResume(unlock);
  }

  /** True only if the clock actually advances — proof of live output. */
  private async verifyAdvancing(ms = 230): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return false;
    const start = ctx.currentTime;
    await new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    return (
      this.ctx === ctx &&
      (ctx.state as string) === "running" &&
      ctx.currentTime - start > 0.05
    );
  }

  /**
   * Recovery driven by the player's first ordinary game touch after
   * an app switch (never a dedicated button). Tries, in order: a
   * plain resume + unlock buffer, a suspend/resume cycle for a
   * context that claims "running" but may be silent, and finally
   * rebuilding the whole graph on a fresh context (clips re-decoded
   * from the kept bytes, voices re-attached by the game). If a
   * further gesture landed while this was in flight — the touchend
   * of the same tap, say — a failed pass retries once on it.
   */
  resumeFromGesture(): Promise<boolean> {
    if (this.recovering) return this.recovering;
    this.clearAutoRetries();
    this.recovering = (async (): Promise<boolean> => {
      for (let pass = 0; pass < 2; pass++) {
        this.gestureRetryQueued = false;
        if (await this.recoverOnce()) {
          this.clearPendingRecovery();
          return true;
        }
        const retryOnGesture =
          this.gestureRetryQueued &&
          performance.now() - this.lastGestureAt < 3000;
        if (!retryOnGesture) break;
      }
      // Still stopped: stay armed for the next ordinary touch.
      this.pendingRecovery = true;
      return false;
    })().finally(() => {
      this.recovering = null;
    });
    return this.recovering;
  }

  private async recoverOnce(): Promise<boolean> {
    this.unlocked = true;
    const wasAwayInterrupted = this.awayInterrupted;
    const wasRunning = this.ctx?.state === "running";
    this.ensureContext();
    if (wasRunning && wasAwayInterrupted && !this.autoTransitioned) {
      // "Running" since before we got back, yet interrupted while
      // away: the output may be silent even though the clock runs.
      // A cycle inside this gesture re-routes it; plain resume()
      // would be a no-op and prove nothing.
      if (
        (await this.suspendCycle(true)) &&
        (await this.verifyAdvancing())
      ) {
        return true;
      }
    } else if (
      (await this.attemptResume(true)) &&
      (await this.verifyAdvancing())
    ) {
      return true;
    }
    // Dead context: rebuild the graph from scratch.
    this.stopClip();
    const old = this.ctx;
    this.ctx = null;
    this.master = null;
    this.ambient = null; // sources die with the old context
    this.buffers.clear();
    this.loadPromise = null;
    if (old) {
      try {
        await Promise.race([
          old.close(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 600)),
        ]);
      } catch {
        /* already closed */
      }
    }
    this.createGraph();
    await this.loadBuffers();
    this.onGraphRebuilt?.();
    return (
      (await this.attemptResume(true)) && (await this.verifyAdvancing(280))
    );
  }

  loadBuffers(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    const ctx = this.ensureContext();
    this.loadPromise = Promise.all(
      SPECIES.filter((s) => s.audioUrl).map(async (s) => {
        try {
          let raw = this.rawData.get(s.id);
          if (!raw) {
            const res = await fetch(s.audioUrl as string);
            raw = await res.arrayBuffer();
            this.rawData.set(s.id, raw);
          }
          // decodeAudioData detaches its input; hand it a copy so the
          // kept bytes survive a graph rebuild.
          const buffer = await ctx.decodeAudioData(raw.slice(0));
          this.buffers.set(s.id, buffer);
        } catch {
          // A missing clip leaves that species silent rather than breaking play.
        }
      }),
    ).then(() => undefined);
    return this.loadPromise;
  }

  hasBuffer(id: SpeciesId): boolean {
    return this.buffers.has(id);
  }

  createVoice(id: SpeciesId): Voice | null {
    const buffer = this.buffers.get(id);
    if (!buffer || !this.ctx || !this.master) return null;
    // ツクツクボウシ (v0.8.7 recording, ~19s) sings a
    // phrase with a beginning and an end — the
    // オーシンツクツク repeats, the ウィヨース turn and
    // the closing ジーー — so it does
    // not loop seamlessly like the continuous songs: each
    // individual starts at a random point in the chorus
    // and rests a few seconds between choruses, the way
    // the real animal pauses before starting again. The
    // random rest keeps the four singers from ever falling
    // into unison. Approach/flee silencing is unchanged:
    // the game drives the voice level to 0 as before.
    const loopGap =
      id === "tsukutsuku" ? ([3.5, 10.5] as const) : undefined;
    return new Voice(this.ctx, this.master, buffer, loopGap);
  }

  /** Non-spatial playback for the zukan. Returns a stop function. */
  playClip(id: SpeciesId, onEnded: () => void): (() => void) | null {
    const ctx = this.ensureContext();
    const buffer = this.buffers.get(id);
    if (!buffer || !this.master) {
      void this.loadBuffers().then(() => {
        if (this.buffers.has(id)) this.playClip(id, onEnded);
        else onEnded();
      });
      return () => undefined;
    }
    this.stopClip();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.85, ctx.currentTime + 0.25);
    source.connect(gain);
    gain.connect(this.master);
    source.start();
    this.clipSource = source;
    this.clipGain = gain;
    return () => this.stopClip();
  }

  stopClip(): void {
    if (!this.ctx) return;
    const source = this.clipSource;
    const gain = this.clipGain;
    this.clipSource = null;
    this.clipGain = null;
    if (source && gain) {
      const now = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.2);
      window.setTimeout(() => {
        try {
          source.stop();
        } catch {
          /* already stopped */
        }
      }, 250);
    }
  }

  private stepSide = 1;

  /**
   * One footstep, synthesized per ground surface (v0.8.4): the
   * old single bandpassed noise burst sounded the same in the
   * house, on the path and in the paddy. Each surface is a
   * short filtered-noise body with its own attack/decay, plus
   * where the ear expects it a low thump (wood, dirt, mud) or
   * a scatter of tiny grains (gravel crunch, leaf litter,
   * water droplets). Feet alternate with a slight pan and
   * pitch difference, and every step randomises a little, so
   * a walk never loops one identical sample. Sneaking is
   * ~1/5 the level with a softer attack. Normal peaks stay
   * under the old 0.11 so the insect voices stay on top.
   * v0.8.5 retuned dirt and gravel only (player report: both
   * sounded wrong) — dirt is now a soft, low compression of
   * earth with the bright grit taken off, and gravel is the
   * midrange rub of small stones shifting under weight
   * instead of a bright highpassed crunch. The other seven
   * surfaces keep their v0.8.4 parameters exactly; the new
   * optional spec fields default to the old shared values.
   */
  footstep(sneaking: boolean, surface: GroundSurface = "grass"): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const master = this.master;
    const now = ctx.currentTime;
    this.stepSide = -this.stepSide;
    const vary = 0.92 + Math.random() * 0.16;
    const level = (sneaking ? 0.18 : 1) * (0.9 + Math.random() * 0.2);

    interface StepSpec {
      /** Noise body: filter, duration, attack, peak gain. */
      type: BiquadFilterType;
      freq: number;
      q: number;
      dur: number;
      attack: number;
      gain: number;
      /** One-pole smoothing of the noise body (default 0.32);
       *  smaller is darker and softer-edged. */
      smooth?: number;
      /** Body decay exponent (default 1.7); smaller tails off
       *  more slowly, like earth giving under the foot. */
      decayPow?: number;
      /** Optional low thump (oscillator pitch drop). */
      thump?: {
        from: number; to: number; gain: number; dur: number;
        /** Rise time to peak (default 0.006, 0.02 sneaking). */
        attack?: number;
      };
      /** Optional grain scatter over the body. */
      grains?: {
        count: number; freq: number; gain: number; spread: number;
        /** Grain length range in seconds (default 0.018-0.048). */
        dur?: readonly [number, number];
        /** Grain bandpass Q (default 1.1); lower is less clicky. */
        q?: number;
        /** One-pole smoothing of the grain noise; omitted keeps
         *  the raw white noise the other surfaces use. */
        smooth?: number;
        /** Cluster grains toward the weight transfer instead of
         *  scattering them evenly over the spread. */
        cluster?: boolean;
      };
      /** Filter sweep end (water splash). */
      sweepTo?: number;
    }
    const specs: Record<GroundSurface, StepSpec> = {
      // Wooden floor: short knock with a hollow body resonance.
      wood: {
        type: "bandpass", freq: 620, q: 1.6, dur: 0.11, attack: 0.004,
        gain: 0.055,
        thump: { from: 190, to: 110, gain: 0.05, dur: 0.09 },
      },
      // Packed dirt path (v0.8.5): earth compressing, not a
      // drum. The old 520Hz body over a 120->70Hz sine thump
      // with 2.4kHz grit grains read as a hollow knock with
      // sand sprinkled on it. Now the body sits lower and
      // darker (340Hz, heavier smoothing, slower attack and
      // tail), the thump is mostly weight (90->58Hz, quieter,
      // slower rise), and what grit remains is a muffled
      // scuff under the sole, not a sparkle on top.
      dirt: {
        type: "lowpass", freq: 340, q: 0.5, dur: 0.17, attack: 0.014,
        gain: 0.095, smooth: 0.16, decayPow: 1.4,
        thump: { from: 90, to: 58, gain: 0.02, dur: 0.11, attack: 0.012 },
        grains: {
          count: 2, freq: 850, gain: 0.0035, spread: 0.06,
          dur: [0.03, 0.06], q: 0.7, smooth: 0.25, cluster: true,
        },
      },
      // Grass: no thump, a soft rustle that swells and fades.
      grass: {
        type: "bandpass", freq: 1900, q: 0.55, dur: 0.22, attack: 0.045,
        gain: 0.038,
        grains: { count: 4, freq: 3400, gain: 0.005, spread: 0.14 },
      },
      // Shallow water: splash body sweeping down, droplets after.
      water: {
        type: "bandpass", freq: 1500, q: 0.9, dur: 0.26, attack: 0.012,
        gain: 0.06, sweepTo: 650,
        grains: { count: 6, freq: 2600, gain: 0.012, spread: 0.2 },
      },
      // Mud / levee: low squelch, slow attack, no brightness.
      mud: {
        type: "lowpass", freq: 380, q: 0.8, dur: 0.2, attack: 0.03,
        gain: 0.07,
        thump: { from: 95, to: 55, gain: 0.04, dur: 0.12 },
      },
      // Riverbank gravel / bare shingle (v0.8.5): small
      // stones rolling and rubbing as the weight comes on.
      // The old highpass at 1500Hz plus nine short 3.2kHz
      // clicks was all top end — static, not stone. The body
      // is now a midrange band (1050Hz) of shifting shingle
      // over a faint packed-ground weight, and the grains
      // are longer, lower, smoothed rubs clustered at the
      // weight transfer, so the ear hears pebbles grinding
      // past each other instead of sharp ticks.
      gravel: {
        type: "bandpass", freq: 1050, q: 0.55, dur: 0.19, attack: 0.01,
        gain: 0.05, smooth: 0.22, decayPow: 1.5,
        thump: { from: 88, to: 60, gain: 0.012, dur: 0.08, attack: 0.01 },
        grains: {
          count: 8, freq: 1750, gain: 0.009, spread: 0.14,
          dur: [0.035, 0.075], q: 0.65, smooth: 0.3, cluster: true,
        },
      },
      // Leaf litter: dry rustle-crunch, mid-high and papery.
      litter: {
        type: "bandpass", freq: 2400, q: 0.6, dur: 0.2, attack: 0.02,
        gain: 0.042,
        grains: { count: 7, freq: 3800, gain: 0.01, spread: 0.13 },
      },
      // 藪 tangle: leaves and vines pushed aside, longer rustle.
      bush: {
        type: "bandpass", freq: 2100, q: 0.5, dur: 0.3, attack: 0.06,
        gain: 0.04,
        grains: { count: 6, freq: 3600, gain: 0.008, spread: 0.2 },
      },
      // Tilled crop soil: between dirt and mud, very soft.
      soil: {
        type: "lowpass", freq: 440, q: 0.7, dur: 0.15, attack: 0.012,
        gain: 0.06,
        thump: { from: 105, to: 65, gain: 0.03, dur: 0.09 },
      },
    };
    const spec = specs[surface];

    const pan = ctx.createStereoPanner();
    pan.pan.value = this.stepSide * 0.12;
    pan.connect(master);

    // Noise body with a shaped envelope baked into the buffer:
    // attack ramp, then exponential-ish decay. A one-pole
    // smoothing pass takes the white-noise hiss off the top
    // before filtering, which is most of "natural" here.
    const dur = spec.dur * (sneaking ? 1.25 : 1);
    const buffer = ctx.createBuffer(
      1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate,
    );
    const data = buffer.getChannelData(0);
    const attackN = Math.max(1, spec.attack * (sneaking ? 2.2 : 1) * ctx.sampleRate);
    let smooth = 0;
    const smoothCoef = spec.smooth ?? 0.32;
    const decayPow = spec.decayPow ?? 1.7;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      smooth += (white - smooth) * smoothCoef;
      const attack = Math.min(1, i / attackN);
      const decay = Math.pow(1 - i / data.length, decayPow);
      data[i] = smooth * 1.9 * attack * decay;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = spec.type;
    const freq = spec.freq * vary * (sneaking ? 0.85 : 1) *
      (this.stepSide > 0 ? 1.03 : 0.97);
    filter.frequency.setValueAtTime(freq, now);
    if (spec.sweepTo) {
      filter.frequency.exponentialRampToValueAtTime(
        spec.sweepTo * vary, now + dur * 0.8,
      );
    }
    filter.Q.value = spec.q;
    const gain = ctx.createGain();
    gain.gain.value = spec.gain * level;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    source.start(now);

    if (spec.thump) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(spec.thump.from * vary, now);
      osc.frequency.exponentialRampToValueAtTime(
        spec.thump.to * vary, now + spec.thump.dur,
      );
      const thumpGain = ctx.createGain();
      thumpGain.gain.setValueAtTime(0, now);
      thumpGain.gain.linearRampToValueAtTime(
        spec.thump.gain * level,
        now + (sneaking ? 0.02 : (spec.thump.attack ?? 0.006)),
      );
      thumpGain.gain.exponentialRampToValueAtTime(
        0.0001, now + spec.thump.dur,
      );
      osc.connect(thumpGain);
      thumpGain.connect(pan);
      osc.start(now);
      osc.stop(now + spec.thump.dur + 0.02);
    }

    if (spec.grains) {
      const {
        count, freq: grainFreq, gain: grainGain, spread,
        dur: grainDur, q: grainQ, smooth: grainSmooth, cluster,
      } = spec.grains;
      for (let i = 0; i < count; i++) {
        const spreadT = cluster
          ? Math.pow(Math.random(), 1.5)
          : Math.random();
        const at = now + spreadT * spread * (sneaking ? 1.3 : 1);
        const gDur = grainDur
          ? grainDur[0] + Math.random() * (grainDur[1] - grainDur[0])
          : 0.018 + Math.random() * 0.03;
        const gBuffer = ctx.createBuffer(
          1, Math.max(1, Math.floor(ctx.sampleRate * gDur)), ctx.sampleRate,
        );
        const gData = gBuffer.getChannelData(0);
        let gSmooth = 0;
        for (let j = 0; j < gData.length; j++) {
          const white = Math.random() * 2 - 1;
          // Smoothed grains (dirt scuff, gravel rub) lose the
          // white-noise click; the 1.7x makes up most of the
          // level the smoothing takes away. Unsmoothed grains
          // keep the exact old waveform.
          const sample = grainSmooth === undefined
            ? white
            : (gSmooth += (white - gSmooth) * grainSmooth) * 1.7;
          gData[j] = sample *
            Math.sin((Math.PI * j) / gData.length);
        }
        const gSource = ctx.createBufferSource();
        gSource.buffer = gBuffer;
        const gFilter = ctx.createBiquadFilter();
        gFilter.type = "bandpass";
        gFilter.frequency.value = grainFreq * (0.75 + Math.random() * 0.6);
        gFilter.Q.value = grainQ ?? 1.1;
        const gGain = ctx.createGain();
        gGain.gain.value = grainGain * level * (0.6 + Math.random() * 0.8);
        gSource.connect(gFilter);
        gFilter.connect(gGain);
        gGain.connect(pan);
        gSource.start(at);
      }
    }
  }

  netWhoosh(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.32;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(500, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2200, ctx.currentTime + 0.16);
    filter.frequency.exponentialRampToValueAtTime(700, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  private noiseBuffer(dur: number, shape: (t: number) => number): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const buffer = ctx.createBuffer(1, Math.max(1, ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * shape(i / data.length);
    }
    return buffer;
  }

  /** Wing flutter as a grasshopper flushes out of the grass. */
  flushFlutter(dist: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.3;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(
      dur,
      (t) => Math.sin(Math.PI * t) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 26 * t * dur)),
    );
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(2100, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(950, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = Math.min(0.16, 0.2 / (1 + dist * 0.35));
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  /** The net scooping the insect up: a soft thwip plus a low thump. */
  netCatch(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.2;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(dur, (t) => Math.sin(Math.PI * Math.min(1, t * 1.15)));
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2600, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(72, ctx.currentTime + 0.16);
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.14, ctx.currentTime);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
    osc.connect(oscGain);
    oscGain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + 0.22);
  }

  /** A bare hand closing on the insect: a soft grass pat, no thwip. */
  handGrab(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.14;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(
      dur,
      (t) => Math.sin(Math.PI * Math.min(1, t * 1.3)),
    );
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = 0.13;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  /** Faint rustle of the caught insect struggling in the bag. */
  bagRustle(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.26;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(
      dur,
      (t) => Math.sin(Math.PI * t) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 17 * t * dur)),
    );
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 3200;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0.045;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  /** Leaves rustling when a tree is shaken, insect or no insect. */
  leafRustle(dist: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.6;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(
      dur,
      (t) =>
        Math.sin(Math.PI * Math.min(1, t * 1.12)) *
        (0.55 + 0.45 * Math.sin(2 * Math.PI * 11 * t * dur)),
    );
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.55;
    filter.frequency.setValueAtTime(2100, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(850, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = Math.min(0.2, 0.26 / (1 + dist * 0.3));
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  /** A flat stone scraping over soil as the player slides it aside. */
  stoneScrape(dist: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const dur = 0.45;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(
      dur,
      (t) =>
        Math.sin(Math.PI * Math.min(1, t * 1.1)) *
        (0.6 + 0.4 * Math.sin(2 * Math.PI * 23 * t * dur)),
    );
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = Math.min(0.22, 0.28 / (1 + dist * 0.3));
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  catchChime(): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    [880, 1318].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.12;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
      osc.connect(gain);
      gain.connect(this.master as GainNode);
      osc.start(start);
      osc.stop(start + 0.75);
    });
  }

  setMuted(muted: boolean): void {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.1);
  }

  /**
   * Drive the ambient bed (v0.8.6). Called every frame from
   * the game loop (and from the catch-card voice update, with
   * the ducked mix), so hour, season, river distance and the
   * indoor wall all ease continuously; the long time constant
   * keeps every transition slower than the ear can track.
   * riverPan follows the same screen/head basis as the insect
   * voices, so the river sits where the eye puts it.
   */
  updateAmbient(mix: AmbientMix, riverPan: number): void {
    if (!this.ctx || !this.ambient) return;
    const a = this.ambient;
    const now = this.ctx.currentTime;
    const tau = 0.6;
    for (const [gain, depth] of a.windGains) {
      // Two decorrelated channels; 0.75 each keeps the pair's
      // power near the nominal single gain.
      gain.gain.setTargetAtTime(mix.wind * 0.75, now, tau);
      depth.gain.setTargetAtTime(mix.wind * 0.75 * 0.35, now, tau);
    }
    a.riverGain.gain.setTargetAtTime(mix.river, now, tau);
    a.riverHissGain.gain.setTargetAtTime(mix.river * 0.3, now, tau);
    for (const depth of a.riverDepths) {
      depth.gain.setTargetAtTime(mix.river * 0.16, now, tau);
    }
    a.riverPan.pan.setTargetAtTime(
      Math.max(-1, Math.min(1, riverPan)),
      now,
      tau,
    );
    a.distantGain.gain.setTargetAtTime(mix.distant, now, tau);
    a.distantDepth.gain.setTargetAtTime(mix.distant * 0.4, now, tau);
    a.distantFilter.frequency.setTargetAtTime(mix.distantHz, now, 2);
    a.muffle.frequency.setTargetAtTime(mix.muffleHz, now, 0.4);
  }

  /** Plain pause (zukan, shop, title): the bed falls silent
   *  with the voices. The catch card does not come through
   *  here — it ducks via updateAmbient instead. */
  silenceAmbient(): void {
    if (!this.ctx || !this.ambient) return;
    const a = this.ambient;
    const now = this.ctx.currentTime;
    for (const [gain, depth] of a.windGains) {
      gain.gain.setTargetAtTime(0, now, 0.3);
      depth.gain.setTargetAtTime(0, now, 0.3);
    }
    a.riverGain.gain.setTargetAtTime(0, now, 0.3);
    a.riverHissGain.gain.setTargetAtTime(0, now, 0.3);
    for (const depth of a.riverDepths) {
      depth.gain.setTargetAtTime(0, now, 0.3);
    }
    a.distantGain.gain.setTargetAtTime(0, now, 0.3);
    a.distantDepth.gain.setTargetAtTime(0, now, 0.3);
  }

  private stopAmbient(): void {
    if (!this.ambient) return;
    for (const source of this.ambient.sources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      source.disconnect();
    }
    this.ambient = null;
  }
}

interface AmbientNodes {
  sources: AudioScheduledSourceNode[];
  muffle: BiquadFilterNode;
  /** [channel gain, its slow-swell LFO depth] per ear. */
  windGains: [GainNode, GainNode][];
  riverGain: GainNode;
  riverHissGain: GainNode;
  riverDepths: GainNode[];
  riverPan: StereoPannerNode;
  distantGain: GainNode;
  distantDepth: GainNode;
  distantFilter: BiquadFilterNode;
}

/**
 * Pinkish noise, RMS-normalised to 0.5, looped seamlessly:
 * the last 0.4s crossfades into the head so the loop point
 * never clicks. Pink (not white) because every ambient
 * layer here is a low, soft bed — white noise through these
 * filters still hisses like a recording of static.
 */
function ambientNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Paul Kellet's pink-noise filter approximation.
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = b0 + b1 + b2 + white * 0.1848;
  }
  const fade = Math.floor(ctx.sampleRate * 0.4);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const tail = n - fade + i;
    data[tail] = data[tail]! * (1 - t) + data[i]! * t;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += data[i]! * data[i]!;
  const rms = Math.sqrt(sum / n) || 1;
  const scale = 0.5 / rms;
  for (let i = 0; i < n; i++) data[i] = data[i]! * scale;
  return buffer;
}

function loopingNoise(ctx: AudioContext, seconds: number): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = ambientNoiseBuffer(ctx, seconds);
  source.loop = true;
  return source;
}

function lfo(
  ctx: AudioContext,
  hz: number,
  destination: AudioParam,
): [OscillatorNode, GainNode] {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = hz;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  osc.connect(depth);
  depth.connect(destination);
  osc.start();
  return [osc, depth];
}

/**
 * The ambient bed (v0.8.6), all synthesized: wind is two
 * decorrelated lowpassed noise channels swelling slowly out
 * of phase; the river is bandpassed noise with a hiss edge,
 * panned toward the water; the distant-insect layer is a
 * diffuse high shimmer with a shallow fast tremolo, kept
 * directionless on purpose so it can never be mistaken for
 * a singer to localise. Everything starts silent — the game
 * loop drives the levels through updateAmbient, and the
 * title / plain pauses keep it at zero.
 */
function createAmbientNodes(
  ctx: AudioContext,
  master: GainNode,
): AmbientNodes {
  const sources: AudioScheduledSourceNode[] = [];
  const muffle = ctx.createBiquadFilter();
  muffle.type = "lowpass";
  muffle.frequency.value = 16000;
  muffle.connect(master);

  // Wind: leaves and grass in a slow, uneven swell.
  const windGains: [GainNode, GainNode][] = [];
  for (const [panValue, swellHz, seconds] of [
    [-0.55, 0.07, 9],
    [0.55, 0.11, 11],
  ] as const) {
    const source = loopingNoise(ctx, seconds);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 480;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    pan.pan.value = panValue;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(muffle);
    source.start();
    sources.push(source);
    const [osc, depth] = lfo(ctx, swellHz, gain.gain);
    sources.push(osc);
    // The filter breathes with the swell, a little behind it.
    const [filterOsc, filterDepth] = lfo(ctx, swellHz * 0.83, filter.frequency);
    filterDepth.gain.value = 160;
    sources.push(filterOsc);
    windGains.push([gain, depth]);
  }

  // River: a midrange rush plus a thin hiss on top, both
  // breathing slowly as the current works over the shallows.
  const riverSource = loopingNoise(ctx, 7);
  const riverFilter = ctx.createBiquadFilter();
  riverFilter.type = "bandpass";
  riverFilter.frequency.value = 1050;
  riverFilter.Q.value = 0.45;
  const riverGain = ctx.createGain();
  riverGain.gain.value = 0;
  const riverHiss = ctx.createBiquadFilter();
  riverHiss.type = "highpass";
  riverHiss.frequency.value = 2600;
  const riverHissGain = ctx.createGain();
  riverHissGain.gain.value = 0;
  const riverPan = ctx.createStereoPanner();
  riverSource.connect(riverFilter);
  riverFilter.connect(riverGain);
  riverGain.connect(riverPan);
  riverSource.connect(riverHiss);
  riverHiss.connect(riverHissGain);
  riverHissGain.connect(riverPan);
  riverPan.connect(muffle);
  riverSource.start();
  sources.push(riverSource);
  const riverDepths: GainNode[] = [];
  for (const hz of [0.23, 0.061]) {
    const [osc, depth] = lfo(ctx, hz, riverGain.gain);
    sources.push(osc);
    riverDepths.push(depth);
  }

  // Distant insects: no direction, no pulse to follow —
  // just the sense that the satoyama is full of singers
  // beyond the ones being hunted.
  const distantSource = loopingNoise(ctx, 6);
  const distantFilter = ctx.createBiquadFilter();
  distantFilter.type = "bandpass";
  distantFilter.frequency.value = 5200;
  distantFilter.Q.value = 0.5;
  const distantGain = ctx.createGain();
  distantGain.gain.value = 0;
  distantSource.connect(distantFilter);
  distantFilter.connect(distantGain);
  distantGain.connect(muffle);
  distantSource.start();
  sources.push(distantSource);
  const [tremOsc, distantDepth] = lfo(ctx, 11, distantGain.gain);
  sources.push(tremOsc);

  return {
    sources,
    muffle,
    windGains,
    riverGain,
    riverHissGain,
    riverDepths,
    riverPan,
    distantGain,
    distantDepth,
    distantFilter,
  };
}

export class Voice {
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode;
  private panner: StereoPannerNode;
  private filter: BiquadFilterNode;
  private ctx: AudioContext;
  private buffer: AudioBuffer;
  /** Rest between choruses in seconds [min, max], or
   *  undefined for the seamless loop every other species
   *  uses (ツクツクボウシ's phrased song, v0.8.5). */
  private loopGap: readonly [number, number] | undefined;
  private restartTimer: number | undefined = undefined;
  private stopped = false;
  /** Singing envelope, eased toward the target each update. */
  level = 0;

  constructor(
    ctx: AudioContext,
    destination: GainNode,
    buffer: AudioBuffer,
    loopGap?: readonly [number, number],
  ) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.loopGap = loopGap;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 16000;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner = ctx.createStereoPanner();
    this.filter.connect(this.gain);
    this.gain.connect(this.panner);
    this.panner.connect(destination);
    // Random start offset so individuals of a species don't
    // sing in unison — for the ~19s ツクツクボウシ phrase
    // this also means each singer is at a different point
    // of the song (repeats, ウィヨース, closing).
    this.startSegment(Math.random() * buffer.duration);
  }

  private startSegment(offset: number): void {
    if (this.stopped) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = this.loopGap === undefined;
    source.connect(this.filter);
    this.source = source;
    if (this.loopGap !== undefined) {
      const [gapMin, gapMax] = this.loopGap;
      source.onended = () => {
        if (this.stopped || this.source !== source) return;
        this.source = null;
        // Rest, then sing the chorus again from its intro.
        // The gap is re-rolled every cycle, so two singers
        // that happen to align drift apart again. The gain
        // envelope is untouched: if the player is close
        // enough to have silenced this individual, the
        // restart is just as silent as the chorus was.
        const gap = gapMin + Math.random() * (gapMax - gapMin);
        this.restartTimer = window.setTimeout(
          () => this.startSegment(0),
          gap * 1000,
        );
      };
    }
    source.start(0, offset);
  }

  /**
   * pan: -1 (left) .. 1 (right) relative to the listener's facing.
   * volume: after distance falloff; most species stay under 1, a
   * cicada singing right beside the listener runs well past it
   * (the master compressor keeps the peaks in check).
   * cutoff: lowpass Hz.
   */
  update(pan: number, volume: number, cutoff: number, dt: number): void {
    if (this.stopped) return;
    const target = Math.max(0, Math.min(4.2, volume));
    // Fast attack when a song starts, slower release when it stops,
    // so "it went silent because I got close" reads clearly.
    const rate = target > this.level ? 3.2 : 5.5;
    this.level += (target - this.level) * Math.min(1, rate * dt);
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(this.level * 0.85, now, 0.05);
    this.panner.pan.setTargetAtTime(
      Math.max(-1, Math.min(1, pan)),
      now,
      0.05,
    );
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.1);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    window.clearTimeout(this.restartTimer);
    const source = this.source;
    this.source = null;
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, now, 0.05);
    window.setTimeout(() => {
      if (!source) return;
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      source.disconnect();
    }, 300);
  }
}
