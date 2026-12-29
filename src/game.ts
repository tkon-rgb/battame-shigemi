import * as THREE from "three";
import { AudioEngine, ambientMix, type Voice } from "./audio";
import {
SHAKE_PERCH,
activeWindows,
songFadeFactor,
SPECIES,
rollMorph,
seasonCount,
type MorphId,
type Species,
type SpeciesId,
} from "./species";
import {
BUSH_AREA,
HOUSE,
PLAY,
blobNormDist,
inBushThicket,
inPond,
isInHouse,
isWetHabitat,
WET_AREAS,
bagRadiusAt,
bagSpineAt,
buildInsect,
buildPlayer,
anchorFor,
buildWorld,
groundSurfaceAt,
riverNearest,
nightAnchorFor,
randomAnchor,
terrainHeight,
setModelOpacity,
type Anchor,
type PlayerModel,
type ShakeableTree,
type World,
} from "./world";
import { TOOL_DEFS, type ToolId } from "./tools";
import {
  SEASON_END as CAL_SEASON_END,
  SEASON_START as CAL_SEASON_START,
  WEEKDAY_LABELS,
  canSleep,
  isWeekendOver,
  type Weekday,
} from "./calendar";

export type { Weekday };

export type { ToolId };

export interface CatchResult {
  speciesId: SpeciesId;
  sizeMm: number;
  sex: "male" | "female";
  /** Green/brown form, rare long-winged/melanic form, or null. */
  morph: MorphId | null;
  habitat: string;
  gameTime: string;
}

/** The one contextual action offered above the catch button.
 *  Outdoors: open the delivery box, enter the house, or
 *  shake/flip. Indoors: bed (sleep), PC (net shop), bookshelf
 *  (record), or leave. */
export type ContextAction =
  | "box"
  | "enter"
  | "leave"
  | "bed"
  | "pc"
  | "zukan"
  | "shake"
  | "stone"
  | "log";

/** Always-on gear that changes what the field allows. */
export interface FieldEquipment {
  gloves: boolean;
  boots: boolean;
  /** 藪漕ぎウェア: enter the 藪 on the old east field (v0.8.3). */
  bushwear: boolean;
  headlamp: boolean;
}

export interface GameEvents {
  onClock: (
    label: string,
    phase: string,
    minutes: number,
    weekday: Weekday,
  ) => void;
  /** The net connected; the in-world catch action is playing. */
  onCatchStart: (speciesId: SpeciesId) => void;
  /** The catch action finished; show the record card now. */
  onCatch: (result: CatchResult) => void;
  onMessage: (message: string) => void;
  /** Season date changed; save=true when it should be persisted. */
  onDate: (
    dayOfYear: number,
    label: string,
    save: boolean,
    weekday: Weekday,
  ) => void;
  /** The season wrapped past Nov 10 at midnight (all-nighter):
   *  orders arrive as on a Friday delivery. */
  onSeasonWrap: () => void;
  /** Time reached a Friday without sleeping: the debug 翌週へ
   *  skip, or the clock rolling past Thursday midnight. Pending
   *  net-shop orders arrive in the doorstep box, unopened. */
  onFridayDelivery: () => void;
  /** Monday 6:00 arrived without sleeping (v0.8.5): the
   *  weekend is forcibly over. The App runs the sleep fade,
   *  skips the workdays to Friday 17:30 through the save
   *  layer (deliveries included) and lands the player at
   *  the doorstep. Never fires in a debug session. */
  onWeekendEnd: () => void;
  /**
   * The contextual action to offer above the catch button:
   * entering the house wins over tree/stone outdoors; indoors the
   * nearest of bed / PC / bookshelf / door wins. altAction is the
   * runner-up. indoor says the player is inside the house.
   */
  onContextAction: (
    action: ContextAction | null,
    altAction: ContextAction | null,
    indoor: boolean,
  ) => void;
  /** 10 game minutes passed; roll cage predation (silently). */
  onCageTick: () => void;
  /** Sound-position debug readout (null outside debug mode). */
  onDebugInfo: (info: string | null) => void;
  /** First-person look-around mode entered or left. */
  onLookMode: (looking: boolean) => void;
  /** Audio graph rebuilt after an app switch; zukan clips died with it. */
  onAudioRebuilt: () => void;
}

/**
 * Voice volume at a horizontal distance. Most species share a gentle
 * falloff. Cicadas (voiceFalloff set) are built like the real thing:
 * a very high near gain, so one singing on the trunk beside you is
 * deafening and one a few meters off still dominates the soundscape,
 * plus a slow-decaying tail so the chorus carries across the whole
 * satoyama — faint at the far end, but always there and directional.
 * (First tuning was far too timid in the field: at walking distances
 * a cicada was quieter than the crickets. The Orthoptera stay audible
 * because their voices are close-range and the cicada level drops
 * off with distance, not because the cicadas are turned down.)
 */
function voiceVolume(sp: Species, dist: number): number {
  if (sp.voiceFalloff === undefined) {
    return sp.voiceGain / (1 + Math.pow(dist / 5.5, 2));
  }
  const near = sp.voiceGain / (1 + Math.pow(dist / sp.voiceFalloff, 2));
  const tail = (sp.voiceTail ?? 0) / (1 + Math.pow(dist / 22, 2));
  return near + tail;
}

/**
 * While the catch card is up, the surrounding song keeps playing
 * but ducked to this fraction of its field level: full volume
 * behind the card was too much (2026-12-17 player feedback), and
 * silence felt dead, so it stays as a quiet backdrop. The
 * insect voices and (v0.8.6) the ambient bed scale — the
 * card's own clip playback and the catch chime stay at full
 * level.
 */
const CATCH_CARD_VOICE_SCALE = 0.25;

/** A new save starts on the first Friday evening of the season;
 *  after that, normal mode continues from the saved date, weekday
 *  and time, and only debug mode offers the 朝/昼/夕方/夜 picker. */
const START_MIN = 1050; // 17:30
const DAY_MIN = 1440;
/**
 * Clock speed, unchanged by the 24時間化 (2026-12-16): the old
 * evening ran 17:30-21:00 (210 game minutes) in 480 real seconds,
 * and that pace is what leaves room to stalk a voice slowly. A
 * full day therefore takes about 55 real minutes.
 */
const CLOCK_MIN_PER_SEC = 210 / 480;
/** Season window: Jul 20 to Nov 10. */

export const SEASON_START = CAL_SEASON_START;
export const SEASON_END = CAL_SEASON_END;
export const DEFAULT_DAY = CAL_SEASON_START; // Jul 20, season start
const WALK_SPEED = 3.4;
const SNEAK_SPEED = 1.15;
/** Player body radius added to every collider footprint (the torso
 *  is 0.27 across). Collider radii in world.ts are the visible
 *  footprint, so the body stops where it visually touches. */
const PLAYER_RADIUS = 0.3;
/**
 * Where an outing begins: just outside the south-facing front
 * door, facing south down the spur path (facing is atan2(dx, dz),
 * so south is 0). start() and advanceWeek() place the player here.
 */
const DOORSTEP = HOUSE.doorstep;
/** How close the trunk / stone must be for its button to appear:
 *  arm's reach, so the player walks right up to it. */
const SHAKE_REACH = 1.5;
const STONE_REACH = 1.2;
const LOG_REACH = 1.4;
const DOOR_FACING = 0; // south

/**
 * Net swing: a horizontal sweep (薙ぎ払い), not an overhead chop. The net
 * is cocked out to one side, then body twist + shoulder yaw carry the rim
 * in a wide arc across the front at roughly constant height (rim angle
 * +87° -> -64° around the player, hoop-centre radius ~1.8m on the
 * plain net and ~2.6m on the long net — the catch bands in tools.ts
 * are centred on those radii, v0.6.2), finishing
 * across the body on the other side. The catch resolves as the rim
 * crosses the front (t = 0.5), matching the forward catch cone.
 */
interface SwingPose {
  bodyYaw: number;
  bodyLean: number;
  bodyY: number;
  armX: number;
  armY: number;
  armZ: number;
  netX: number;
  /** Roll of the hoop+bag around the shaft axis (netHead.rotation.y).
   *  This is what decides whether the net reads as a tamo or as a
   *  tamaire basket: the shaft lies in the hoop's plane, so pitching
   *  the shaft forward (netX ~1.5) lays the hoop flat and sends the
   *  bag up into a dome unless the wrist rolls the head. The old
   *  fixed roll (-0.55 in world.ts) did exactly that in first person
   *  (2026-12-17 player screenshot, the third report of the basket).
   *  ROLL_SCOOP keeps the hoop diagonal in the overhead carry and
   *  turns the mouth up for the inspect; the bag drapes below the
   *  hoop by gravity either way (updateBagDrape in world.ts), so
   *  the shaft stays visible from overhead instead of hiding under
   *  the bag. ROLL_SWING is the wrist roll for the sweep itself:
   *  the sweep travels screen-left to screen-right, so the mouth
   *  must face that way (forward at the windup, right as it
   *  crosses the front, back at the follow-through) with the bag
   *  trailing behind the hoop. Rolling the swing with ROLL_SCOOP
   *  instead pointed the mouth up and left, bag leading — the
   *  net's facing was backwards against its own swing
   *  (2026-12-17 player report). ROLL_FP_CARRY holds that same
   *  facing at rest in first person, mouth right-down-forward
   *  and the bag trailing below-left of the hoop, out of the
   *  center of the view. The values sit on the same side of the
   *  circle (2.59 -> 4.28 -> 4.7) so pose blends roll the wrist
   *  the short way instead of spinning the head around. */
  netRoll: number;
  armLX: number;
  brace: number;
  arcAngle: number;
}
const ROLL_SCOOP = 2.59;
const ROLL_SWING = 4.28;
const ROLL_FP_CARRY = 4.7;

/**
 * Plain-net carry (overhead): the shaft rests diagonal, angled
 * forward and well out to the side (armY swings it sideways —
 * forward alone still projects as a vertical line from overhead),
 * so the hoop rides at waist height beside the body's front,
 * diagonal with its mouth toward the camera side. The bag hangs
 * below the hoop by gravity and the shaft stays exposed, so the
 * head reads as a hoop with netting under it — not the white
 * spoon the shaft-folded bag made, the basket blob of the
 * fixed-roll version, or the pointed white hat the near-vertical
 * shaft made before that (2026-12-17 reports).
 */
const NET_IDLE_POSE: SwingPose = {
  bodyYaw: 0,
  bodyLean: 0.03,
  bodyY: 0,
  armX: -0.3,
  armY: 0.7,
  armZ: -0.5,
  netX: 1.55, netRoll: ROLL_SCOOP,
  armLX: 0,
  brace: 0,
  arcAngle: 1.35,
};

const SWING_KEYS: { t: number; ease: "out" | "in" | "inOut"; pose: SwingPose }[] = [
  {
    t: 0,
    ease: "out",
    pose: NET_IDLE_POSE,
  },
  {
    // Windup: net lowered out to the side, body coiled toward it.
    t: 0.26,
    ease: "out",
    pose: { bodyYaw: 0.5, bodyLean: -0.06, bodyY: 0.02, armX: -0.72, armY: 0.8, armZ: 0.5, netX: 2.15, netRoll: ROLL_SWING, armLX: -0.55, brace: 0.35, arcAngle: 1.45 },
  },
  {
    // Rim crosses the front, low over the grass. Catch resolves here.
    t: 0.5,
    ease: "in",
    pose: { bodyYaw: 0.02, bodyLean: 0.14, bodyY: -0.06, armX: -1.22, armY: -0.28, armZ: 0.05, netX: 2.92, netRoll: ROLL_SWING, armLX: 0.25, brace: 1, arcAngle: 0.1 },
  },
  {
    // Follow-through: net swept across the body to the other side.
    t: 0.7,
    ease: "out",
    pose: { bodyYaw: -0.52, bodyLean: 0.08, bodyY: -0.02, armX: -0.85, armY: -0.85, armZ: -0.4, netX: 2.3, netRoll: ROLL_SWING, armLX: 0.75, brace: 0.75, arcAngle: -1.05 },
  },
  {
    t: 1,
    ease: "inOut",
    pose: { ...NET_IDLE_POSE, arcAngle: -1.05 },
  },
];

/**
 * Long-net carry: the same hoop and bag as the plain net on a
 * longer shaft, angled further forward than the plain net so the
 * head still sits out in front at about chest height instead of
 * towering over the player like a basketball goal (2026-12-17
 * player report). The swing itself is SWING_KEYS unchanged; only
 * the idle ends of the timeline use the carry pose, so there is
 * no snap into the windup.
 */
const LONGNET_IDLE_POSE: SwingPose = {
  bodyYaw: 0,
  bodyLean: 0.04,
  bodyY: 0,
  armX: -0.3,
  armY: 0.65,
  armZ: -0.5,
  netX: 1.7, netRoll: ROLL_SCOOP,
  armLX: 0,
  brace: 0,
  arcAngle: 1.35,
};
const LONGNET_SWING_KEYS: typeof SWING_KEYS = SWING_KEYS.map((key, i) =>
  i === 0 || i === SWING_KEYS.length - 1
    ? { ...key, pose: { ...LONGNET_IDLE_POSE, arcAngle: key.pose.arcAngle } }
    : key,
);

/**
 * Bare-hand grab: no sweep — the arm pulls back, then thrusts
 * straight out and down at the insect and closes on it. The catch
 * resolves as the hand arrives (t = 0.45). netX is unused (the net
 * is hidden) but keeps the pose shape shared.
 */
const HAND_KEYS: { t: number; ease: "out" | "in" | "inOut"; pose: SwingPose }[] = [
  {
    t: 0,
    ease: "out",
    pose: { bodyYaw: 0, bodyLean: 0, bodyY: 0, armX: 0.25, armY: 0, armZ: -0.35, netX: 0.25, netRoll: ROLL_SCOOP, armLX: 0, brace: 0, arcAngle: 1.35 },
  },
  {
    // Windup: hand drawn back beside the body, body coiled.
    t: 0.3,
    ease: "out",
    pose: { bodyYaw: 0.32, bodyLean: -0.04, bodyY: 0.03, armX: 0.75, armY: 0.25, armZ: -0.55, netX: 0.25, netRoll: ROLL_SCOOP, armLX: -0.4, brace: 0.3, arcAngle: 1.35 },
  },
  {
    // Hand thrust out and down, fingers closing. Catch resolves here.
    t: 0.45,
    ease: "in",
    pose: { bodyYaw: 0.02, bodyLean: 0.34, bodyY: -0.1, armX: -1.55, armY: -0.05, armZ: 0.05, netX: 0.25, netRoll: ROLL_SCOOP, armLX: 0.3, brace: 1, arcAngle: 0.1 },
  },
  {
    // Recoil with the catch (or empty fingers) pulled back in.
    t: 0.72,
    ease: "out",
    pose: { bodyYaw: -0.1, bodyLean: 0.12, bodyY: -0.02, armX: -0.85, armY: 0, armZ: -0.15, netX: 0.25, netRoll: ROLL_SCOOP, armLX: 0.1, brace: 0.5, arcAngle: -0.4 },
  },
  {
    t: 1,
    ease: "inOut",
    pose: { bodyYaw: 0, bodyLean: 0, bodyY: 0, armX: 0.25, armY: 0, armZ: -0.35, netX: 0.25, netRoll: ROLL_SCOOP, armLX: 0, brace: 0, arcAngle: -0.4 },
  },
];

/** Hand brought up to eye level to peer at the catch. */
const HAND_INSPECT_POSE: SwingPose = {
  bodyYaw: -0.08,
  bodyLean: 0.1,
  bodyY: 0.02,
  armX: -2.05,
  armY: -0.12,
  armZ: 0.1,
  netX: 0.25, netRoll: ROLL_SCOOP,
  armLX: -0.6,
  brace: 0.25,
  arcAngle: -0.4,
};
const FP_HAND_INSPECT_POSE: SwingPose = {
  bodyYaw: -0.05,
  bodyLean: 0.02,
  bodyY: 0,
  armX: -1.75,
  armY: -0.05,
  armZ: 0.05,
  netX: 0.25, netRoll: ROLL_SCOOP,
  armLX: -0.3,
  brace: 0.15,
  arcAngle: -0.4,
};
/** First-person bare hand: held low in front-right, ready to grab. */
const FP_HAND_IDLE_POSE: SwingPose = {
  bodyYaw: 0,
  bodyLean: 0,
  bodyY: 0,
  armX: -0.55,
  armY: 0,
  armZ: 0.35,
  netX: 0.25, netRoll: ROLL_SCOOP,
  armLX: 0,
  brace: 0,
  arcAngle: 1.35,
};

function swingPoseAt(
  p: number,
  keys: typeof SWING_KEYS = SWING_KEYS,
): SwingPose {
  let i = 0;
  while (i < keys.length - 2 && p > (keys[i + 1] as (typeof keys)[number]).t) i++;
  const a = keys[i] as (typeof keys)[number];
  const b = keys[i + 1] as (typeof keys)[number];
  const raw = THREE.MathUtils.clamp((p - a.t) / (b.t - a.t), 0, 1);
  const e =
    b.ease === "in" ? raw * raw : b.ease === "out" ? 1 - (1 - raw) * (1 - raw) : raw * raw * (3 - 2 * raw);
  const mix = (x: number, y: number) => x + (y - x) * e;
  return {
    bodyYaw: mix(a.pose.bodyYaw, b.pose.bodyYaw),
    bodyLean: mix(a.pose.bodyLean, b.pose.bodyLean),
    bodyY: mix(a.pose.bodyY, b.pose.bodyY),
    armX: mix(a.pose.armX, b.pose.armX),
    armY: mix(a.pose.armY, b.pose.armY),
    armZ: mix(a.pose.armZ, b.pose.armZ),
    netX: mix(a.pose.netX, b.pose.netX),
    netRoll: mix(a.pose.netRoll, b.pose.netRoll),
    armLX: mix(a.pose.armLX, b.pose.armLX),
    brace: mix(a.pose.brace, b.pose.brace),
    arcAngle: mix(a.pose.arcAngle, b.pose.arcAngle),
  };
}

/**
 * idle: singing / landed-and-watched. silent: alerted, song stopped.
 * hidden: a grasshopper settled invisibly in the grass until flushed.
 * fleeing: mid-jump. caught: inside the net during the catch action.
 * gone: recorded and released, waiting to respawn.
 */
/** Pose for lifting the net up and peering into the bag after a catch. */
const INSPECT_POSE: SwingPose = {
  bodyYaw: -0.14,
  bodyLean: 0.16,
  bodyY: 0.02,
  armX: -1.8,
  armY: -0.18,
  armZ: 0.12,
  netX: 2.2, netRoll: ROLL_SCOOP,
  armLX: -0.72,
  brace: 0.3,
  arcAngle: -1.05,
};

/**
 * First-person carry poses, one per net, both parked in the
 * lower-left of the frame (local +x is view-left) with the center
 * of the view kept clear. The head roll (ROLL_FP_CARRY) faces the
 * mouth right-down-forward — the way the sweep is about to travel
 * — so the bag trails below-left of the hoop instead of drooping
 * across the middle of the screen. That droop was the long net's
 * problem: its hoop rode high at eye level and the bag hung from
 * it straight through the center (2026-12-17 player report; the
 * bag's midpoint sat at screen center in portrait). The long
 * net's shaft is therefore pitched further forward (netX) than
 * before, bringing the hoop down to about eye height on the
 * left side of the frame; the plain net
 * sits lower-left, its short shaft pitched forward so the hoop
 * does not fill the left half of the portrait frame. Blended in
 * with the camera flight (viewEase); the swing itself fades back
 * to the shared SWING_KEYS, whose roll keeps the mouth facing
 * the sweep.
 */
const FP_NET_IDLE_POSE: SwingPose = {
  bodyYaw: 0,
  bodyLean: 0,
  bodyY: 0,
  armX: -0.4,
  armY: -0.2,
  armZ: 0.45,
  netX: 1.58,
  netRoll: ROLL_FP_CARRY,
  armLX: 0,
  brace: 0,
  arcAngle: 1.35,
};
const FP_LONGNET_IDLE_POSE: SwingPose = {
  bodyYaw: 0,
  bodyLean: 0,
  bodyY: 0,
  armX: -0.4,
  armY: -0.08,
  armZ: 0.45,
  netX: 1.6,
  netRoll: ROLL_FP_CARRY,
  armLX: 0,
  brace: 0,
  arcAngle: 1.35,
};
const FP_INSPECT_POSE: SwingPose = {
  bodyYaw: -0.1,
  bodyLean: 0.05,
  bodyY: 0,
  armX: -0.9,
  armY: -0.1,
  armZ: 0.05,
  netX: 1.9, netRoll: ROLL_SCOOP,
  armLX: -0.4,
  brace: 0.2,
  arcAngle: -1.05,
};

function lerpPose(a: SwingPose, b: SwingPose, k: number): SwingPose {
  const mix = (x: number, y: number) => x + (y - x) * k;
  return {
    bodyYaw: mix(a.bodyYaw, b.bodyYaw),
    bodyLean: mix(a.bodyLean, b.bodyLean),
    bodyY: mix(a.bodyY, b.bodyY),
    armX: mix(a.armX, b.armX),
    armY: mix(a.armY, b.armY),
    armZ: mix(a.armZ, b.armZ),
    netX: mix(a.netX, b.netX),
    netRoll: mix(a.netRoll, b.netRoll),
    armLX: mix(a.armLX, b.armLX),
    brace: mix(a.brace, b.brace),
    arcAngle: a.arcAngle,
  };
}

type InsectState =
  | "idle"
  | "silent"
  | "hidden"
  | "fleeing"
  | "caught"
  | "gone"
  /** Shaken down from the canopy; catchable until it climbs back. */
  | "dropped"
  /** Exposed by sliding its stone aside; catchable until it bolts. */
  | "exposed";

/** The in-world celebration between the net connecting and the card. */
interface CatchSequence {
  insect: Insect;
  result: CatchResult;
  /** Seconds since the net connected. */
  t: number;
  from: THREE.Vector3;
  /** Orientation at the moment of the catch, slerped into the bag rest pose. */
  fromQuat: THREE.Quaternion;
  chimed: boolean;
  rustled: boolean;
}

const CATCH_SEQ_DUR = 2.0;

interface Insect {
  species: Species;
  model: THREE.Group;
  pos: THREE.Vector3;
  heading: number;
  state: InsectState;
  voice: Voice | null;
  sex: "male" | "female";
  morph: MorphId | null;
  sizeMm: number;
  silentFor: number;
  resumeAfter: number;
  fleeFrom: THREE.Vector3;
  fleeTo: THREE.Vector3;
  fleeT: number;
  fleeDur: number;
  fleeCooldown: number;
  respawnIn: number;
  /** Current sitting height; drops when shaken, climbs back after. */
  perchY: number;
  /** Height of the surface the feet rest on at the current perch
   *  (leaf, hedge face, crop top, ground...). First person settles
   *  the model onto this; overhead keeps the nominal perch height. */
  surfaceY: number;
  /** Perch height / surface to climb back to after a shake-down. */
  homeY: number;
  homeSurfaceY: number;
  /** Surface height at the flee destination, applied on landing. */
  fleeSurfaceY: number;
  droppedFor: number;
  /** Singing from under a flip stone: invisible and uncatchable. */
  underStone: boolean;
  exposedFor: number;
  opacity: number;
  turnTimer: number;
  /** Model pitch at its perch: cicadas cling head-up on a trunk. */
  perchPitch: number;
  /** TREE_SPOTS index of the trunk a cicada holds (or is flying
   *  to); null for everything else. Lets placement keep クマゼミ
   *  and アブラゼミ from sharing one tree. */
  treeIndex: number | null;
  /** Heading to take on landing after a flight (trunk anchors). */
  fleeHeading: number;
  /** オンブバッタ pair: a male rides on this female's back. */
  paired: boolean;
  /** Silent grasshopper resting on a plant at night. */
  nightRest: boolean;
  /** コバネイナゴ hiding around its stem, 0..1. */
  hideAmt: number;
  /** Stagger timer for the dusk/dawn habitat move. */
  transitionTimer: number;
  /** Land back into camouflage (dawn return to daytime habitat). */
  landHidden: boolean;
  /** This individual's shift of its singing window edges, in
   *  game minutes (v0.8.5): the chorus fades in/out one
   *  singer at a time instead of switching as a species. */
  songOffsetMin: number;
  /** How long this individual's voice takes to fade in/out
   *  at the window edges, in game minutes (v0.8.5). */
  songFadeMin: number;
}

function clockLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return `${h}:${m.toString().padStart(2, "0")}`;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export function dateLabel(dayOfYear: number): string {
  let rest = dayOfYear;
  for (let m = 0; m < 12; m++) {
    const len = MONTH_DAYS[m] as number;
    if (rest <= len) return `${m + 1}月${rest}日`;
    rest -= len;
  }
  return "11月10日";
}

/** Month (1-12) and day-of-month for a day-of-year. */
export function monthDay(dayOfYear: number): { month: number; day: number } {
  let rest = dayOfYear;
  for (let m = 0; m < 12; m++) {
    const len = MONTH_DAYS[m] as number;
    if (rest <= len) return { month: m + 1, day: rest };
    rest -= len;
  }
  return { month: 11, day: 10 };
}

/**
 * Day-of-year for a month/day, clamped into the season window
 * (Jul 20 - Nov 10): picking July with an early day-of-month lands
 * on Jul 20, picking November with a late one on Nov 10.
 */
export function dayOfYearFor(month: number, day: number): number {
  let total = day;
  for (let m = 0; m < month - 1; m++) total += MONTH_DAYS[m] as number;
  return Math.max(SEASON_START, Math.min(SEASON_END, total));
}

export function seasonWord(dayOfYear: number): string {
  if (dayOfYear < 227) return "夏";
  if (dayOfYear < 258) return "晩夏";
  if (dayOfYear < 293) return "秋";
  return "晩秋";
}

/** Sunset gets earlier as the season advances: Aug 1 18:45 -> Nov 10 16:45. */
function sunsetMin(dayOfYear: number): number {
  return Math.max(1005, Math.min(1140, 1125 - (dayOfYear - 213) * 1.18));
}

/** Sunrise gets later as the season advances: Jul 20 4:45 -> Nov 10 6:21. */
function sunriseMin(dayOfYear: number): number {
  return Math.max(280, Math.min(385, 285 + (dayOfYear - 201) * 0.85));
}

function phaseLabel(minutes: number, dayOfYear: number): string {
  const sunrise = sunriseMin(dayOfYear);
  const sunset = sunsetMin(dayOfYear);
  if (minutes < sunrise - 75) return "深夜";
  if (minutes < sunrise - 45) return "夜明け前";
  if (minutes < sunrise + 25) return "日の出";
  if (minutes < 600) return "朝";
  if (minutes < Math.min(960, sunset - 60)) return "昼";
  if (minutes < sunset - 25) return "夕方";
  if (minutes < sunset + 35) return "日没";
  if (minutes < 1380) return "夜";
  return "深夜";
}

/**
 * Sky palette keyed by solar elevation (sin of the sun's arc,
 * scaled down as autumn lowers the noon sun; negative below the
 * horizon). Dawn and dusk share the warm low stops; the deep-night
 * stop is darker than the old 21:00 sky so the small hours read
 * as the middle of the night.
 */
const SKY_KEYS: { e: number; sky: string; fog: string; sun: string; sunI: number; hemiI: number }[] = [
  { e: -0.45, sky: "#0d1329", fog: "#111831", sun: "#8fb0ff", sunI: 0.2, hemiI: 0.38 },
  { e: -0.18, sky: "#141a33", fog: "#18203e", sun: "#8fb0ff", sunI: 0.22, hemiI: 0.4 },
  { e: -0.06, sky: "#3d4472", fog: "#434a76", sun: "#c98a7a", sunI: 0.35, hemiI: 0.55 },
  { e: 0, sky: "#e89a6d", fog: "#dfa37e", sun: "#ff9a5c", sunI: 1.05, hemiI: 0.7 },
  { e: 0.12, sky: "#a8bfd0", fog: "#c2c4ae", sun: "#ffd9a0", sunI: 1.85, hemiI: 0.98 },
  { e: 0.35, sky: "#87b5d9", fog: "#b5cdd6", sun: "#fff0d0", sunI: 2.45, hemiI: 1.06 },
  { e: 0.8, sky: "#6fa8d8", fog: "#aecfdd", sun: "#fff6e0", sunI: 2.7, hemiI: 1.14 },
];

export class Game {
  readonly audio = new AudioEngine();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private world: World;
  private player: PlayerModel;
  /**
   * The player's headlamp: a warm spotlight that fades in as the
   * evening darkens, plus a soft point glow so the ground right
   * around the feet reads too. Overhead it shines where the
   * character faces; at eye level it follows the gaze (pitch
   * included, so looking up lights the branches). It only lights
   * the scenery — insects still appear by the same close-range
   * reveal rule as before, so the voice stays the way to find them.
   */
  private headlamp: THREE.SpotLight;
  private headlampGlow: THREE.PointLight;
  /** 0 in the evening light, 1 once fully night (set per frame). */
  private nightAmt = 0;
  /** Title-screen pose: on the doorstep, where an outing actually
   *  begins (v0.8.2: this used to be the pre-weekend start spot at
   *  (0, 32.8) by the south river, so the title kept framing the
   *  old map's start long after the house and the eastward
   *  expansion moved the game's centre of gravity). */
  private playerPos = new THREE.Vector3(DOORSTEP.x, 0, DOORSTEP.z);
  private playerVel = new THREE.Vector3();
  private facing = DOOR_FACING; // heading angle, atan2(dx, dz); 0 = south
  private moveInput = { x: 0, y: 0 };
  private sneaking = false;
  /**
   * First-person view (the main way to play; 視点切替 toggles it
   * against the overhead view): walk, sneak, swing the net,
   * shake trees and flip stones at eye level, dragging to turn the
   * head. lookYaw uses the same convention as facing (atan2(dx, dz));
   * lookPitch > 0 looks up into the trees. lookBlend 0..1 drives the
   * camera flight between the overhead view and the eye, crossfades
   * the stereo pan and movement bases from screen-relative to
   * head-relative, and shrinks the insects from their overhead
   * display size toward a near-real size. viewEase is the eased
   * blend from the last camera update.
   */
  private lookMode = false;
  /** House opacity, eased toward its target in updateCamera: the
   *  overhead camera looks from the south, so while the player is
   *  on the house's north side — or inside it — the house fades
   *  translucent instead of hiding the player. */
  private houseOpacity = 1;
  /** Weekend-calendar weekday (0=Fri..6=Thu), advanced at midnight
   *  and by sleeping. Debug mode starts it at Friday. */
  private weekday: Weekday = 0;
  /** Inside the house: no insects, no swinging, furniture only. */
  private indoor = false;
  private lookYaw = DOOR_FACING;
  private lookPitch = -0.06;
  private lookBlend = 0;
  private viewEase = 0;
  private insects: Insect[] = [];
  private dayOfYear = DEFAULT_DAY;
  private shakeAvailable = false;
  private stoneAvailable = false;
  private logAvailable = false;
  /** Exploration gear from the save; nothing owned by default, so
   *  the night starts pitch dark and wet ground stays closed
   *  until the shop items are bought (or debug-toggled). */
  private equipment: FieldEquipment = {
    gloves: false,
    boots: false,
    bushwear: false,
    headlamp: false,
  };
  /** An unopened delivery box is waiting by the door. */
  private deliveryBoxWaiting = false;
  private contextAction: ContextAction | null = null;
  private contextAlt: ContextAction | null = null;
  private indoorReported = false;
  private cageTickAccumMin = 0;
  /** Tree currently shaking after a 木を揺らす tap. */
  private treeShake: { tree: ShakeableTree; t: number } | null = null;
  private leafPoints: THREE.Points;
  private leafVel = new Float32Array(30 * 3);
  private leafLife = 0;
  private leafMaxLife = 1;
  private waterTime = 0;
  private clockMin = START_MIN;
  private lastClockLabel = "";
  private raf = 0;
  private lastTime = 0;
  /** Dynamic resolution (v0.7.6): the satoyama is heavy enough
   *  that dense spots (forest, paddy, bamboo) occasionally drop
   *  frames on a phone at the full pixel ratio. Rather than
   *  softening the picture everywhere, watch the frame time and
   *  step the pixel ratio down only while frames are actually
   *  being dropped, then ease back up after a long stable run.
   *  Steps are ratios, capped by the device pixel ratio (max 2). */
  private pixelRatioStep = 0;
  private frameMsEma = 16.7;
  private frameCount = 0;
  private stableEvals = 0;
  private running = false;
  private paused = false;
  /** While paused for the catch card, the surrounding insects keep
   *  singing, ducked to CATCH_CARD_VOICE_SCALE, instead of being
   *  silenced with the rest of the pause (2026-12-17 player
   *  request; full volume proved too much the same day). The world
   *  itself stays frozen; only the voices keep updating. */
  private keepVoicesWhilePaused = false;
  private swingT = -1;
  private swingCooldown = 0;
  /** Carried tool (hand / net / long net); set from the save. The
   *  title preview starts bare-handed until the wallet loads. */
  private tool: ToolId = "hand";
  private catchSeq: CatchSequence | null = null;
  private catchZoom = 0;
  private burstPoints: THREE.Points;
  private burstVel = new Float32Array(42 * 3);
  private burstLife = 0;
  private burstMaxLife = 1;
  private crouchAmt = 0;
  private stepDistance = 0;
  private walkPhase = 0;
  private announced = new Set<string>();
  private announceCooldowns = new Map<string, number>();
  /** Sound-position debug: one fixed, always-singing insect. */
  private debug = false;
  /** Picker debug session (title long-press): time may be
   *  advanced freely, so the Monday-6:00 weekend end does
   *  not fire. The App owns the session and tells the game. */
  private debugSession = false;
  /** The weekend end has fired and not yet landed (the App
   *  is fading); stops the check re-firing every frame. */
  private weekendEndFired = false;
  private lastDebugEmit = 0;
  private resizeObserver: ResizeObserver;
  private events: GameEvents;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, events: GameEvents) {
    this.canvas = canvas;
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 260);
    this.scene.fog = new THREE.Fog("#e6b48d", 46, 130);
    this.scene.background = new THREE.Color("#f0b285");
    this.world = buildWorld(this.scene);
    // Sparkle burst for the catch action (reused for both pops).
    const burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(42 * 3).fill(-100), 3),
    );
    this.burstPoints = new THREE.Points(
      burstGeo,
      new THREE.PointsMaterial({
        color: "#ffd98a",
        size: 0.16,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.burstPoints.frustumCulled = false;
    this.burstPoints.renderOrder = 3;
    this.scene.add(this.burstPoints);
    // Falling leaves when a tree is shaken.
    const leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(30 * 3).fill(-100), 3),
    );
    this.leafPoints = new THREE.Points(
      leafGeo,
      new THREE.PointsMaterial({
        color: "#a8c46a",
        size: 0.17,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.leafPoints.frustumCulled = false;
    this.leafPoints.renderOrder = 3;
    this.scene.add(this.leafPoints);
    // Sound recovery after an app switch is silent (see
    // AudioEngine): it retries on its own and otherwise rides on
    // the player's first ordinary touch, so there is no banner to
    // surface. Only a rebuilt graph needs work here — re-attach
    // every voice to the fresh context.
    this.audio.onGraphRebuilt = () => {
      for (const insect of this.insects) {
        insect.voice?.stop();
        insect.voice = null;
        this.attachVoice(insect);
      }
      this.events.onAudioRebuilt();
    };
    this.player = buildPlayer();
    this.player.setTool(this.tool);
    this.player.group.position.copy(this.playerPos);
    this.player.group.rotation.y = this.facing;
    this.scene.add(this.player.group);
    this.headlamp = new THREE.SpotLight("#ffd2a0", 0, 28, 0.55, 0.6, 1.5);
    this.scene.add(this.headlamp);
    this.scene.add(this.headlamp.target);
    this.headlampGlow = new THREE.PointLight("#ffcf9e", 0, 10, 1.8);
    this.scene.add(this.headlampGlow);
    this.spawnAllInsects();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    if (canvas.parentElement) this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.updateEnvironment(0);
    this.updateCamera(1);
    this.updateHeadlamp();
    this.render();
  }

  /**
   * Preview a start time behind the title screen: choosing 朝/昼/
   * 夕方/夜 re-lights the satoyama before the player commits.
   */
  setPreviewTime(minutes: number): void {
    if (this.running || this.debug) return;
    this.clockMin = minutes;
    this.updateEnvironment(0);
    this.updateHeadlamp();
    this.emitClock(true);
    // The render loop is not running yet on the title screen, so
    // repaint explicitly or the preview never reaches the canvas.
    this.render();
  }

  /**
   * Begin the outing at the chosen start time （朝6時/昼11時/
   * 夕方17時半/夜20時）. Must be called from a user gesture (audio
   * unlock). With no argument (sound-position debug) the clock
   * stays where it was set.
   */
  async start(startMin?: number, weekday?: Weekday): Promise<void> {
    // Starting always runs unpaused, even if the zukan was
    // opened (and paused the game) from the start screen beforehand.
    this.paused = false;
    this.keepVoicesWhilePaused = false;
    if (startMin != null && !this.debug) {
      this.clockMin = startMin;
      if (weekday != null) this.weekday = weekday;
      this.indoor = false;
      // Step out of the front door: the outing starts at the
      // doorstep, facing south down the spur path.
      this.playerPos.set(DOORSTEP.x, 0, DOORSTEP.z);
      this.playerVel.set(0, 0, 0);
      this.facing = DOOR_FACING;
      this.lookYaw = DOOR_FACING;
      this.player.group.position.copy(this.playerPos);
      this.player.group.rotation.y = this.facing;
      this.updateCamera(1);
      // Silent grasshoppers start where the hour puts them: on
      // plants resting if it is already night, in their daytime
      // habitat otherwise (they were placed at construction time,
      // before the start hour was chosen).
      for (const insect of this.insects) {
        if (insect.species.escape?.nightRest) this.placeInsect(insect);
      }
      this.updateEnvironment(0);
      this.updateHeadlamp();
    }
    this.audio.ensureContext();
    await this.audio.loadBuffers();
    for (const insect of this.insects) this.attachVoice(insect);
    if (!this.running) {
      this.running = true;
      this.lastTime = performance.now();
      const loop = (now: number) => {
        this.raf = requestAnimationFrame(loop);
        const frameMs = now - this.lastTime;
        const dt = Math.max(0, Math.min(0.05, frameMs / 1000));
        this.lastTime = now;
        if (!this.paused) this.trackFrameTime(frameMs);
        try {
          if (!this.paused) this.update(dt);
          else if (this.keepVoicesWhilePaused) this.updateAmbientVoices(dt);
          this.render();
        } catch (err) {
          console.error(err);
        }
      };
      this.raf = requestAnimationFrame(loop);
    }
    this.emitClock(true);
    this.events.onDate(this.dayOfYear, dateLabel(this.dayOfYear), false, this.weekday);
    if (!this.debug && startMin != null) {
      // Say who is out at this hour, or the missing voices of the
      // other half of the day read as missing insects.
      const sunset = sunsetMin(this.dayOfYear);
      const hint =
        startMin < 600
          ? "昼の虫が鳴き始める"
          : startMin < 900
            ? "昼の虫を探そう"
            : startMin < sunset
              ? "夜の虫は日没から"
              : "声を頼りに探そう";
      const message = `${dateLabel(this.dayOfYear)}（${WEEKDAY_LABELS[this.weekday]}）${clockLabel(startMin)}。${hint}`;
      this.announce(`start-${startMin}`, message);
    }
  }

  /**
   * Sound-position debug: a single kirigirisu fixed in the open at the
   * middle of the path, always visible and always singing — it never
   * flees or falls silent — so pan / volume / muffling can be checked
   * by walking around it. The clock is frozen at 18:00.
   */
  async startDebug(): Promise<void> {
    this.debug = true;
    for (const insect of this.insects) {
      insect.voice?.stop();
      this.scene.remove(insect.model);
    }
    this.insects = [];
    const species = SPECIES.find((sp) => sp.id === "kirigirisu") as Species;
    const insect = this.createInsect(species);
    insect.pos.set(0, species.perch, 2);
    insect.perchY = species.perch;
    insect.surfaceY = 0.02;
    insect.homeY = species.perch;
    insect.homeSurfaceY = 0.02;
    insect.state = "idle";
    insect.heading = Math.PI;
    insect.opacity = 1;
    insect.model.position.copy(insect.pos);
    insect.model.rotation.set(0, insect.heading, 0);
    setModelOpacity(insect.model, 1);
    this.insects = [insect];
    this.clockMin = 1080; // 18:00, frozen
    this.playerPos.set(0, 0, 9);
    this.playerVel.set(0, 0, 0);
    this.facing = Math.PI;
    this.player.group.position.copy(this.playerPos);
    this.player.group.rotation.y = this.facing;
    this.updateEnvironment(0);
    this.updateCamera(1);
    this.updateHeadlamp();
    await this.start();
    this.events.onMessage(
      "音位置デバッグ：周りを歩いて左右と前後を確かめよう",
    );
  }

  /** Set the season date (from saved progress) and restock the map. */
  setDate(dayOfYear: number): void {
    if (this.debug) return; // never restock away the debug insect
    const day = Math.max(SEASON_START, Math.min(SEASON_END, Math.round(dayOfYear)));
    if (day === this.dayOfYear && this.insects.length > 0) {
      this.events.onDate(day, dateLabel(day), false, this.weekday);
      return;
    }
    this.dayOfYear = day;
    this.restock();
    this.updateEnvironment(0);
    this.updateHeadlamp();
    this.emitClock(true);
    // Before the outing starts there is no render loop: repaint so
    // the title scene matches the saved date's light (a November
    // 17:30 is already dark, an August one is not).
    if (!this.running) this.render();
    this.events.onDate(day, dateLabel(day), false, this.weekday);
  }

  /** Set the weekend weekday (from saved progress / debug toggle). */
  setWeekday(weekday: Weekday): void {
    this.weekday = weekday;
    this.emitClock(true);
  }

  /** Picker debug session on/off (title long-press). While
   *  it runs, time advances freely and the Monday-6:00
   *  weekend end stays out of the way. */
  setDebugSession(active: boolean): void {
    this.debugSession = active;
  }

  /**
   * Monday 6:00 without sleeping ends the weekend (v0.8.5).
   * Checked every frame and after time skips, so it also
   * catches a save written before the rule (already Monday
   * daytime) and a debug session ending back on such a
   * save. Deferred while the catch sequence plays, so a
   * catch at dawn on Monday still lands its card first;
   * the App pauses the world and fades as soon as this
   * fires, so the clock cannot run on into the workdays.
   */
  private checkWeekendEnd(): void {
    if (!this.running || this.debug || this.debugSession) return;
    if (!isWeekendOver(this.weekday, this.clockMin)) {
      this.weekendEndFired = false;
      return;
    }
    if (this.weekendEndFired || this.catchSeq) return;
    this.weekendEndFired = true;
    this.events.onWeekendEnd();
  }

  get isIndoor(): boolean {
    return this.indoor;
  }

  /** Show/hide the doorstep box to match the save's unopened
   *  deliveries; the 「開ける」 context action follows it. */
  setDeliveryBox(waiting: boolean): void {
    this.deliveryBoxWaiting = waiting;
    this.world.setDeliveryBox(waiting);
  }

  showDeliveryBox(): void {
    this.setDeliveryBox(true);
  }

  /** Current calendar state, for the sleep call. */
  get calendarState(): { dayOfYear: number; weekday: Weekday; clockMin: number } {
    return {
      dayOfYear: this.dayOfYear,
      weekday: this.weekday,
      clockMin: Math.floor(this.clockMin),
    };
  }

  /** Step inside through the south door. */
  enterHouse(): void {
    if (!this.running || this.paused || this.debug || this.indoor) return;
    this.indoor = true;
    this.playerPos.set(HOUSE.entry.x, 0, HOUSE.entry.z);
    this.playerVel.set(0, 0, 0);
    this.facing = Math.PI; // north, into the room
    this.lookYaw = Math.PI;
    this.lookPitch = -0.06;
    this.player.group.position.copy(this.playerPos);
    this.player.group.rotation.y = this.facing;
    this.updateCamera(1);
  }

  /** Step back out to the doorstep. */
  leaveHouse(): void {
    if (!this.running || this.paused || this.debug || !this.indoor) return;
    this.indoor = false;
    this.playerPos.set(DOORSTEP.x, 0, DOORSTEP.z);
    this.playerVel.set(0, 0, 0);
    this.facing = DOOR_FACING;
    this.lookYaw = DOOR_FACING;
    this.lookPitch = -0.06;
    this.player.group.position.copy(this.playerPos);
    this.player.group.rotation.y = this.facing;
    this.updateCamera(1);
  }

  /**
   * The bed button: true when it is sleepable time (21:00-6:00),
   * otherwise the short 「まだ眠くない。21時以降に寝れます」 hint and false. The App
   * then runs the save-layer sleep (calendar + delivery) and
   * hands the result to applySleep.
   */
  trySleep(): boolean {
    if (!this.indoor) return false;
    if (!canSleep(this.clockMin)) {
      this.announceRepeat("not-sleepy", "まだ眠くない。21時以降に寝れます", 4000);
      return false;
    }
    return true;
  }

  /**
   * Land after a save-layer calendar advance. Sleeping wakes
   * beside the bed; the forced weekend end (atDoorstep)
   * lands at the doorstep on Friday evening instead, like
   * advanceWeek and the season wrap — the player went to
   * work all week and steps out of the front door again.
   */
  applySleep(
    result: {
      dayOfYear: number;
      weekday: Weekday;
      clockMin: number;
      fridayDelivery: boolean;
      delivered: string[];
    },
    atDoorstep = false,
  ): void {
    const before = this.dayOfYear;
    this.dayOfYear = result.dayOfYear;
    this.weekday = result.weekday;
    this.clockMin = result.clockMin;
    this.weekendEndFired = false;
    if (atDoorstep) {
      this.indoor = false;
      this.playerPos.set(DOORSTEP.x, 0, DOORSTEP.z);
      this.facing = DOOR_FACING;
      this.lookYaw = DOOR_FACING;
    } else {
      this.indoor = true;
      this.playerPos.set(HOUSE.bedside.x, 0, HOUSE.bedside.z);
      this.facing = Math.PI / 2; // east, away from the bed
      this.lookYaw = Math.PI / 2;
    }
    this.playerVel.set(0, 0, 0);
    this.lookPitch = -0.06;
    this.swingT = -1;
    this.swingCooldown = 0;
    this.catchSeq = null;
    this.player.group.position.copy(this.playerPos);
    this.player.group.rotation.y = this.facing;
    // A new weekend (or a wrapped season) restocks the cast;
    // an ordinary night just reconciles it.
    if (result.fridayDelivery || Math.abs(result.dayOfYear - before) > 1) {
      this.restock();
    } else {
      this.reconcilePopulation();
      for (const insect of this.insects) {
        if (insect.species.escape?.nightRest) this.placeInsect(insect);
      }
    }
    if (result.delivered.length > 0) this.setDeliveryBox(true);
    this.updateEnvironment(0);
    this.updateHeadlamp();
    this.updateCamera(1);
    this.emitClock(true);
    this.events.onDate(
      this.dayOfYear,
      dateLabel(this.dayOfYear),
      true,
      this.weekday,
    );
    const monthChanged =
      monthDay(before).month !== monthDay(result.dayOfYear).month &&
      result.dayOfYear > before;
    if (result.delivered.length > 0) {
      this.events.onMessage(
        "玄関に段ボールが届いた" +
          (monthChanged ? `。${monthDay(result.dayOfYear).month}月になった` : ""),
      );
    } else if (result.fridayDelivery) {
      this.events.onMessage(
        `${dateLabel(result.dayOfYear)}（金）夕方。週末だ` +
          (monthChanged ? `。${monthDay(result.dayOfYear).month}月になった` : ""),
      );
    } else {
      this.events.onMessage(
        `${WEEKDAY_LABELS[result.weekday]}曜の朝。${dateLabel(result.dayOfYear)}`,
      );
      if (monthChanged) this.announceMonthChange(before, result.dayOfYear);
    }
  }

  private restock(): void {
    for (const insect of this.insects) {
      insect.voice?.stop();
      this.scene.remove(insect.model);
    }
    this.insects = [];
    this.spawnAllInsects();
    if (this.running) {
      for (const insect of this.insects) this.attachVoice(insect);
    }
  }

  /**
   * Pause the world (zukan, shop, catch card). By default the
   * insects fall silent with it; with keepVoices (the catch card)
   * the surrounding song carries on quietly, ducked to
   * CATCH_CARD_VOICE_SCALE, while the card is read — the render
   * loop keeps updating just the voices (updateAmbientVoices) and
   * nothing else moves. Unpausing clears the flag, so a later
   * plain pause silences as before, and the voices ease back to
   * full level through their normal envelope.
   */
  setPaused(paused: boolean, opts?: { keepVoices?: boolean }): void {
    this.paused = paused;
    if (!paused) {
      this.keepVoicesWhilePaused = false;
      return;
    }
    this.keepVoicesWhilePaused = opts?.keepVoices ?? false;
    if (!this.keepVoicesWhilePaused) {
      for (const insect of this.insects) {
        insect.voice?.update(0, 0, 16000, 0.2);
      }
      this.audio.silenceAmbient();
    }
  }

  setMove(x: number, y: number): void {
    this.moveInput = { x, y };
  }

  setSneak(sneaking: boolean): void {
    this.sneaking = sneaking;
  }

  /**
   * Enter/leave first-person view. Entering faces the way the
   * character faces; leaving keeps the character facing where the
   * head ended up looking, so the net aims that way too. Walking,
   * sneaking, swinging, shaking and stone-flipping all work in
   * either view; only the camera, the pan/movement basis and the
   * insects' apparent size change.
   */
  setLookMode(looking: boolean): void {
    if (looking === this.lookMode) return;
    if (looking && (!this.running || this.paused || this.debug)) return;
    this.lookMode = looking;
    if (looking) {
      this.lookYaw = this.facing;
      this.lookPitch = -0.06;
      this.announce(
        "look-mode",
        "一人称。ドラッグやマウスで見回そう",
      );
    } else {
      this.facing = this.lookYaw;
    }
    this.events.onLookMode(looking);
  }

  /** Drag to turn the head. dx/dy are pointer pixels. */
  lookDrag(dx: number, dy: number): void {
    if (!this.lookMode) return;
    // Dragging right turns right: from north (yaw PI) toward east
    // (yaw PI/2) the yaw decreases. Dragging up (dy < 0) looks up.
    // Pitch reaches far enough down to center a ground cricket at
    // net range, and up into the canopy.
    this.lookYaw -= dx * 0.0048;
    this.lookPitch = THREE.MathUtils.clamp(
      this.lookPitch - dy * 0.0038,
      -1.05,
      0.88,
    );
  }

  /**
   * Advance one week into the season （翌週へ button), keeping the
   * current time of day: a morning outing stays a morning outing,
   * just with a later cast. The player steps out of the front door
   * again and the map restocks for the new date.
   */
  advanceWeek(): void {
    if (this.debug) return;
    const before = this.dayOfYear;
    let next = before + 7;
    if (next > SEASON_END) next = SEASON_START;
    this.dayOfYear = next;
    // Keep whichever view the player is in (first person is the main
    // one now); just face the head south again at the doorstep.
    if (this.lookMode) {
      this.lookYaw = DOOR_FACING;
      this.lookPitch = -0.06;
    }
    this.indoor = false;
    this.playerPos.set(DOORSTEP.x, 0, DOORSTEP.z);
    this.playerVel.set(0, 0, 0);
    this.facing = DOOR_FACING;
    this.swingT = -1;
    this.swingCooldown = 0;
    this.catchSeq = null;
    this.catchZoom = 0;
    this.burstLife = 0;
    (this.burstPoints.material as THREE.PointsMaterial).opacity = 0;
    if (this.treeShake) {
      this.treeShake.tree.group.rotation.x = 0;
      this.treeShake.tree.group.rotation.z = 0;
      this.treeShake = null;
    }
    for (const stone of this.world.flipStones) {
      stone.offset = 0;
      stone.target = 0;
      stone.timer = 0;
      stone.mesh.position.set(stone.x, 0.16, stone.z);
      stone.mesh.rotation.z = 0;
    }
    for (const log of this.world.flipLogs) {
      log.offset = 0;
      log.target = 0;
      log.timer = 0;
      log.mesh.position.set(log.x, log.baseY, log.z);
      log.mesh.rotation.z = log.baseRotZ;
    }
    this.leafLife = 0;
    (this.leafPoints.material as THREE.PointsMaterial).opacity = 0;
    for (const mat of this.player.swingArcMats) mat.opacity = 0;
    this.restock();
    this.updateEnvironment(0);
    this.updateHeadlamp();
    this.emitClock(true);
    this.events.onDate(next, dateLabel(next), true, this.weekday);
    this.announceMonthChange(before, next);
    // A week has passed, so anything ordered last week is due:
    // deliver it here (debug skip) just as a Friday wake-up does.
    this.events.onFridayDelivery();
  }

  /**
   * Skip the clock forward (the 時計の下の「30分進める」button).
   * There is no end of day any more: skipping past midnight rolls
   * into the next date, season included. The environment and lamp
   * are refreshed here too so the change shows even while the
   * loop is paused.
   */
  advanceTime(minutes = 30): void {
    if (this.debug || !this.running) return;
    this.advanceClock(minutes);
    this.updateEnvironment(0);
    this.updateHeadlamp();
    this.checkWeekendEnd();
  }

  /**
   * Shake the nearest tree. The button appears beside ANY tree —
   * whether a canopy insect is up there or not — so the mechanic is
   * discoverable by walking up to a tree; an empty tree just rustles
   * its leaves. (Gating the button on a canopy insect being present,
   * active and within reach meant it effectively never appeared:
   * most trees are empty, and the canopy species only start singing
   * after 18:00.)
   */
  shakeBranch(): void {
    if (!this.running || this.paused || this.catchSeq || this.debug || this.indoor) return;
    const tree = this.nearestTree()?.tree;
    if (!tree) return;
    if (this.treeShake && this.treeShake.tree !== tree) {
      this.treeShake.tree.group.rotation.x = 0;
      this.treeShake.tree.group.rotation.z = 0;
    }
    this.treeShake = { tree, t: 0 };
    const dist = Math.hypot(tree.x - this.playerPos.x, tree.z - this.playerPos.z);
    this.audio.leafRustle(dist);
    this.spawnLeaves(tree);
    // Cicadas on the trunk do not drop when shaken — they burst
    // off to another tree. They are sitting there outside their
    // singing window too (only the voice stops), so this flush is
    // deliberately not gated on the singing window; isPresent is
    // always true for a cicada. The canopy Orthoptera below stay
    // gated to their active hours, as before.
    const flushed = this.insects.filter(
      (insect) =>
        insect.species.bodyShape === "cicada" &&
        this.isPresent(insect.species) &&
        (insect.state === "idle" || insect.state === "silent") &&
        Math.hypot(insect.pos.x - tree.x, insect.pos.z - tree.z) < 1.2,
    );
    const target = this.canopyTarget(tree);
    if (flushed.length > 0) {
      for (const insect of flushed) {
        this.audio.flushFlutter(insect.pos.distanceTo(this.playerPos));
        this.startFlee(insect);
      }
      this.announceRepeat(
        "shake-cicada",
        "セミが飛んで移った",
        4000,
      );
    } else if (target) {
      target.state = "dropped";
      target.droppedFor = 0;
      this.audio.flushFlutter(target.pos.distanceTo(this.playerPos));
      this.announceRepeat(
        "shake-down",
        "虫が落ちてきた。今のうち",
        4000,
      );
    } else {
      this.announceRepeat(
        "shake-empty",
        "虫はいないようだ",
        4000,
      );
    }
  }

  /** Nearest shakeable tree within reach of the trunk, if any. */
  private nearestTree(): { tree: ShakeableTree; dist: number } | null {
    let best: ShakeableTree | null = null;
    let bestDist = Infinity;
    for (const tree of this.world.trees) {
      const d = Math.hypot(tree.x - this.playerPos.x, tree.z - this.playerPos.z);
      if (d < SHAKE_REACH && d < bestDist) {
        best = tree;
        bestDist = d;
      }
    }
    return best ? { tree: best, dist: bestDist } : null;
  }

  /** Canopy insect sitting in this tree, ready to be shaken down. */
  private canopyTarget(tree: ShakeableTree): Insect | null {
    let best: Insect | null = null;
    let bestDist = Infinity;
    for (const insect of this.insects) {
      if (insect.species.bodyShape === "cicada") continue;
      if (insect.species.perch < SHAKE_PERCH) continue;
      if (insect.state !== "idle" && insect.state !== "silent") continue;
      // Canopy Orthoptera can only be shaken down in their active
      // hours (cicadas never reach here; they flush off the trunk
      // in shakeBranch, singing window or not).
      if (!this.isPresent(insect.species)) continue;
      // The insect sits out on a branch ~1.3m from the trunk.
      const d = Math.hypot(insect.pos.x - tree.x, insect.pos.z - tree.z);
      if (d < 2.4 && d < bestDist) {
        best = insect;
        bestDist = d;
      }
    }
    return best;
  }

  /**
   * Slide the nearest flip stone aside. Like tree-shaking, the button
   * appears beside ANY flip stone so the mechanic is discoverable; an
   * empty stone just scrapes over the soil and later slides back. A
   * tsuzure-sase singing under it is exposed — silent and visible —
   * for a short window before it bolts to another stone.
   */
  flipStone(): void {
    if (!this.running || this.paused || this.catchSeq || this.debug || this.indoor) return;
    if (!this.equipment.gloves) {
      this.announceRepeat("gloves-needed", "石を動かすには手袋がいる", 6000);
      return;
    }
    const stone = this.nearestFlipStone()?.stone;
    if (!stone || stone.target === 1) return;
    stone.target = 1;
    stone.timer = 16;
    const dist = Math.hypot(stone.x - this.playerPos.x, stone.z - this.playerPos.z);
    this.audio.stoneScrape(dist);
    const target = this.insects.find(
      (insect) =>
        insect.underStone &&
        (insect.state === "idle" || insect.state === "silent") &&
        Math.hypot(insect.pos.x - stone.x, insect.pos.z - stone.z) < 1.1,
    );
    if (target) {
      target.underStone = false;
      target.state = "exposed";
      target.exposedFor = 0;
      this.audio.flushFlutter(target.pos.distanceTo(this.playerPos));
      this.announceRepeat(
        "stone-exposed",
        "コオロギが出てきた。今のうち",
        4000,
      );
    } else {
      this.announceRepeat(
        "stone-empty",
        "下には虫はいない",
        4000,
      );
    }
  }

  /** Nearest flip stone within reach, if any. */
  private nearestFlipStone() {
    let best: (typeof this.world.flipStones)[number] | null = null;
    let bestDist = Infinity;
    for (const stone of this.world.flipStones) {
      const d = Math.hypot(stone.x - this.playerPos.x, stone.z - this.playerPos.z);
      if (d < STONE_REACH && d < bestDist) {
        best = stone;
        bestDist = d;
      }
    }
    return best ? { stone: best, dist: bestDist } : null;
  }

  /**
   * Roll the nearest fallen log aside (gloves only). Like stones,
   * the button appears beside any log; a ground insect sheltering
   * by it is exposed for a short window, otherwise it is just a
   * heavy log and damp soil.
   */
  flipLog(): void {
    if (!this.running || this.paused || this.catchSeq || this.debug || this.indoor) return;
    if (!this.equipment.gloves) {
      this.announceRepeat("gloves-needed", "倒木を動かすには手袋がいる", 6000);
      return;
    }
    const log = this.nearestFlipLog()?.log;
    if (!log || log.target === 1) return;
    log.target = 1;
    log.timer = 16;
    const dist = Math.hypot(log.x - this.playerPos.x, log.z - this.playerPos.z);
    this.audio.stoneScrape(dist);
    const target = this.insects.find(
      (insect) =>
        !insect.underStone &&
        insect.species.bodyShape !== "cicada" &&
        (insect.state === "idle" || insect.state === "silent") &&
        this.distanceToLog(insect.pos.x, insect.pos.z, log) < 1.3,
    );
    if (target) {
      target.state = "exposed";
      target.exposedFor = 0;
      target.opacity = 1;
      setModelOpacity(target.model, 1);
      this.audio.flushFlutter(target.pos.distanceTo(this.playerPos));
      this.announceRepeat("log-exposed", "虫が出てきた。今のうち", 4000);
    } else {
      this.announceRepeat("log-empty", "下には虫はいない", 4000);
    }
  }

  private distanceToLog(
    x: number,
    z: number,
    log: (typeof this.world.flipLogs)[number],
  ): number {
    const t = THREE.MathUtils.clamp(
      (x - log.x) * log.ax + (z - log.z) * log.az,
      -log.half,
      log.half,
    );
    return Math.hypot(x - (log.x + log.ax * t), z - (log.z + log.az * t));
  }

  /** Nearest fallen log within reach, if any. */
  private nearestFlipLog() {
    let best: (typeof this.world.flipLogs)[number] | null = null;
    let bestDist = Infinity;
    for (const log of this.world.flipLogs) {
      const d = this.distanceToLog(this.playerPos.x, this.playerPos.z, log);
      if (d < LOG_REACH && d < bestDist) {
        best = log;
        bestDist = d;
      }
    }
    return best ? { log: best, dist: bestDist } : null;
  }

  /** Animate rolled logs settling aside and, later, back. */
  private updateFlipLogs(dt: number): void {
    for (const log of this.world.flipLogs) {
      if (log.target === 1 && log.timer > 0) {
        log.timer -= dt;
        if (log.timer <= 0) log.target = 0;
      }
      if (log.offset !== log.target) {
        const step = dt * 1.6;
        log.offset =
          log.target > log.offset
            ? Math.min(log.target, log.offset + step)
            : Math.max(log.target, log.offset - step);
        // Roll sideways, perpendicular to the log's axis.
        const px = -log.az;
        const pz = log.ax;
        const shift = log.offset * 0.55;
        log.mesh.position.set(
          log.x + px * shift,
          log.baseY + Math.sin(log.offset * Math.PI) * 0.16,
          log.z + pz * shift,
        );
        log.mesh.rotation.z = log.baseRotZ + log.offset * 0.8;
      }
    }
  }

  /** Animate flipped stones sliding aside and, later, back. */
  private updateFlipStones(dt: number): void {
    for (const stone of this.world.flipStones) {
      if (stone.target === 1 && stone.timer > 0) {
        stone.timer -= dt;
        if (stone.timer <= 0) stone.target = 0;
      }
      if (stone.offset !== stone.target) {
        const step = dt * 2.2;
        stone.offset =
          stone.target > stone.offset
            ? Math.min(stone.target, stone.offset + step)
            : Math.max(stone.target, stone.offset - step);
        const slide = stone.offset * 0.85;
        const stoneX = stone.x + Math.sin(stone.slideAngle) * slide;
        const stoneZ = stone.z + Math.cos(stone.slideAngle) * slide;
        stone.mesh.position.set(
          stoneX,
          terrainHeight(stoneX, stoneZ) +
            0.16 +
            Math.sin(stone.offset * Math.PI) * 0.06,
          stoneZ,
        );
        stone.mesh.rotation.z = stone.offset * 0.35;
      }
    }
  }

  private spawnLeaves(tree: ShakeableTree): void {
    const attr = this.leafPoints.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const pos = attr.array as Float32Array;
    for (let i = 0; i < 30; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = (0.3 + Math.random() * 1.15) * tree.scale;
      pos[i * 3] = tree.x + Math.cos(angle) * r;
      pos[i * 3 + 1] =
        terrainHeight(tree.x, tree.z) + (2.3 + Math.random() * 1.5) * tree.scale;
      pos[i * 3 + 2] = tree.z + Math.sin(angle) * r;
      this.leafVel[i * 3] = Math.cos(angle) * (0.25 + Math.random() * 0.55);
      this.leafVel[i * 3 + 1] = -0.25 - Math.random() * 0.5;
      this.leafVel[i * 3 + 2] = Math.sin(angle) * (0.25 + Math.random() * 0.55);
    }
    attr.needsUpdate = true;
    this.leafMaxLife = 1.15;
    this.leafLife = this.leafMaxLife;
    (this.leafPoints.material as THREE.PointsMaterial).opacity = 0.95;
  }

  private updateTreeShake(dt: number): void {
    if (this.treeShake) {
      const shake = this.treeShake;
      shake.t += dt;
      const k = shake.t / 0.95;
      if (k >= 1) {
        shake.tree.group.rotation.x = 0;
        shake.tree.group.rotation.z = 0;
        this.treeShake = null;
      } else {
        const amp = 0.05 * (1 - k);
        shake.tree.group.rotation.z = Math.sin(shake.t * 27) * amp;
        shake.tree.group.rotation.x = Math.cos(shake.t * 22) * amp * 0.7;
      }
    }
    if (this.leafLife > 0) {
      this.leafLife -= dt;
      const attr = this.leafPoints.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const pos = attr.array as Float32Array;
      for (let i = 0; i < 30; i++) {
        if ((pos[i * 3 + 1] as number) < -50) continue;
        this.leafVel[i * 3 + 1] =
          (this.leafVel[i * 3 + 1] as number) - 1.15 * dt;
        pos[i * 3] =
          (pos[i * 3] as number) +
          ((this.leafVel[i * 3] as number) +
            Math.sin(performance.now() / 180 + i) * 0.35) *
            dt;
        pos[i * 3 + 1] =
          (pos[i * 3 + 1] as number) + (this.leafVel[i * 3 + 1] as number) * dt;
        pos[i * 3 + 2] =
          (pos[i * 3 + 2] as number) + (this.leafVel[i * 3 + 2] as number) * dt;
        const leafFloor =
          terrainHeight(pos[i * 3] as number, pos[i * 3 + 2] as number) + 0.04;
        if ((pos[i * 3 + 1] as number) < leafFloor) pos[i * 3 + 1] = leafFloor;
      }
      attr.needsUpdate = true;
      (this.leafPoints.material as THREE.PointsMaterial).opacity = Math.max(
        0,
        (this.leafLife / this.leafMaxLife) * 0.95,
      );
    }
  }

  /** Carry a different tool (from the save / shop). */
  setTool(tool: ToolId): void {
    this.tool = tool;
    this.player.setTool(tool);
    // On the title screen there is no render loop yet, so repaint
    // explicitly or the model keeps showing the previous tool.
    if (!this.running) this.render();
  }

  /** Exploration gear from the save / shop / debug toggles. */
  setEquipment(equipment: FieldEquipment): void {
    this.equipment = { ...equipment };
    this.updateHeadlamp();
    if (!this.running) this.render();
  }

  /**
   * Swing / grab with the carried tool. Timing comes from the tool
   * definition: the hand is quick but short, the long net reaches
   * high but swings slowly. The whoosh fires when the sweep starts
   * (after the windup) and the catch resolves as the rim crosses
   * the front; see updatePlayer.
   */
  swingTool(): void {
    if (this.debug || this.indoor) return; // no swinging indoors
    if (!this.running || this.paused || this.swingCooldown > 0 || this.catchSeq) return;
    this.swingT = 0;
    this.swingCooldown = TOOL_DEFS[this.tool].cooldown;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    for (const insect of this.insects) insect.voice?.stop();
    this.audio.dispose();
    this.renderer.dispose();
  }

  // ------------------------------------------------------------- internals

  /** Pixel-ratio ladder for dynamic resolution; step 0 is the
   *  full ratio the game always used. */
  private pixelRatio(): number {
    const cap = Math.min(window.devicePixelRatio || 1, 2);
    const steps = [cap, 1.75, 1.5, 1.25, 1];
    return Math.min(cap, steps[this.pixelRatioStep] as number);
  }

  private trackFrameTime(frameMs: number): void {
    // Ignore tab-switch / hitch outliers; judge on the trend.
    if (frameMs <= 0 || frameMs > 100) return;
    this.frameMsEma += (frameMs - this.frameMsEma) * 0.05;
    if (++this.frameCount < 45) return;
    this.frameCount = 0;
    const maxStep = 4;
    if (this.frameMsEma > 19.5 && this.pixelRatioStep < maxStep) {
      // Dropping frames regularly (~below 50fps): soften a step.
      // At 1.5 the fill cost is 56% of full ratio, at 1.25 39%.
      this.pixelRatioStep++;
      this.stableEvals = 0;
      this.resize();
    } else if (this.pixelRatioStep > 0 && this.frameMsEma < 17.2) {
      // Holding vsync: only climb back after ~7s of it, so a
      // brief clearing between thickets does not oscillate.
      if (++this.stableEvals >= 10) {
        this.pixelRatioStep--;
        this.stableEvals = 0;
        this.resize();
      }
    } else {
      this.stableEvals = 0;
    }
  }

  private resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // No render loop on the title screen: reframe and repaint so
    // rotating the phone swaps the portrait/landscape title rig
    // instead of stretching the old one.
    if (!this.running) {
      this.updateCamera(1);
      this.render();
    }
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private spawnAllInsects(): void {
    for (const species of SPECIES) {
      const n = seasonCount(species, this.dayOfYear);
      for (let i = 0; i < n; i++) {
        this.insects.push(this.createInsect(species));
      }
    }
  }

  private createInsect(species: Species): Insect {
    const model = buildInsect(species);
    this.scene.add(model);
    const insect: Insect = {
      species,
      model,
      pos: new THREE.Vector3(),
      heading: Math.random() * Math.PI * 2,
      state: "idle",
      voice: null,
      sex: "male",
      morph: null,
      sizeMm: 0,
      silentFor: 0,
      resumeAfter: 0,
      fleeFrom: new THREE.Vector3(),
      fleeTo: new THREE.Vector3(),
      fleeT: 0,
      fleeDur: 0.6,
      fleeCooldown: 0,
      respawnIn: 0,
      perchY: species.perch,
      surfaceY: species.perch,
      homeY: species.perch,
      homeSurfaceY: species.perch,
      fleeSurfaceY: species.perch,
      droppedFor: 0,
      underStone: false,
      exposedFor: 0,
      opacity: 0,
      turnTimer: Math.random() * 6,
      perchPitch: 0,
      fleeHeading: 0,
      treeIndex: null,
      paired: false,
      nightRest: false,
      hideAmt: 0,
      transitionTimer: 0,
      landHidden: false,
      // Rolled once per individual: +-20 game minutes of
      // stagger at each window edge, fading over 14-26 game
      // minutes (about 30-60 real seconds). A triangular
      // roll keeps most singers near the species' nominal
      // edge, with a few early and late ones either side.
      songOffsetMin:
        (Math.random() + Math.random() - 1) * 20,
      songFadeMin: 14 + Math.random() * 12,
    };
    this.placeInsect(insect);
    setModelOpacity(insect.model, 0);
    return insect;
  }

  /**
   * クマゼミ and アブラゼミ rarely share a tree in life, so when
   * one of the pair is placed (spawn, respawn, or a flee landing)
   * it avoids a trunk the other already holds. The grove weights
   * in world.ts already keep them at opposite ends of the
   * satoyama; this trims the remaining same-tree meetings to a
   * rarity without making them impossible — after a few re-rolls
   * the drawn tree is accepted as-is.
   */
  private rivalOnTree(insect: Insect, treeIndex: number | undefined): boolean {
    if (treeIndex === undefined) return false;
    const rival =
      insect.species.id === "kumazemi"
        ? "aburazemi"
        : insect.species.id === "aburazemi"
          ? "kumazemi"
          : null;
    if (!rival) return false;
    return this.insects.some(
      (other) =>
        other !== insect &&
        other.species.id === rival &&
        other.treeIndex === treeIndex &&
        (other.state === "idle" ||
          other.state === "silent" ||
          other.state === "fleeing"),
    );
  }

  private placeInsect(insect: Insect): void {
    const esc = insect.species.escape;
    const atNight = esc?.nightRest === true && !this.isActive(insect.species);
    insect.nightRest = atNight;
    insect.hideAmt = 0;
    insect.landHidden = false;
    insect.transitionTimer = Math.random() * 4;
    let anchor = atNight ? nightAnchorFor(insect.species) : anchorFor(insect.species);
    // Re-roll away from a trunk the rival cicada holds (see
    // rivalOnTree); the grove weights make a clean tree the
    // usual draw, so this rarely loops more than once.
    for (let i = 0; i < 8 && this.rivalOnTree(insect, anchor.treeIndex); i++) {
      anchor = anchorFor(insect.species);
    }
    // No insects inside the house: ground-zone anchors can land
    // in the footprint, so re-roll those.
    for (let i = 0; i < 12 && isInHouse(anchor.x, anchor.z); i++) {
      anchor = atNight ? nightAnchorFor(insect.species) : anchorFor(insect.species);
    }
    insect.treeIndex = anchor.treeIndex ?? null;
    if (insect.species.zone === "stone") {
      // One cricket per stone: re-roll away from occupied stones.
      for (let i = 0; i < 8; i++) {
        const occupied = this.insects.some(
          (other) =>
            other !== insect &&
            other.underStone &&
            Math.hypot(other.pos.x - anchor.x, other.pos.z - anchor.z) < 1.1,
        );
        if (!occupied) break;
        anchor = randomAnchor(insect.species.zone, insect.species.perch);
      }
    }
    // Foliage perchers sit at the anchor's real surface height;
    // low singers keep their nominal height overhead (the giant
    // model reads above the grass) and settle onto anchor.y, the
    // ground/grass contact, in first person via contactOffsetY.
    insect.surfaceY = anchor.y;
    insect.perchY =
      insect.species.perch >= 0.55
        ? anchor.y
        : terrainHeight(anchor.x, anchor.z) + insect.species.perch;
    insect.homeY = insect.perchY;
    insect.homeSurfaceY = anchor.y;
    insect.droppedFor = 0;
    insect.pos.set(anchor.x, insect.perchY, anchor.z);
    insect.heading = anchor.heading ?? Math.random() * Math.PI * 2;
    insect.perchPitch = insect.species.zone === "trunk" ? -1.32 : 0;
    // Silent grasshoppers start settled invisibly in their habitat;
    // walking through flushes them into view. At night they rest
    // visibly (at close range) on plants. Singing species start
    // ready to sing.
    insect.state = esc ? (atNight ? "idle" : "hidden") : "idle";
    insect.underStone = insect.species.zone === "stone";
    insect.exposedFor = 0;
    insect.silentFor = 0;
    insect.fleeCooldown = 0;
    insect.opacity = 0;
    // Singing individuals are male; species found by sight (the silent
    // grasshopper, the rarely-singing heriguro) can be either sex.
    insect.sex =
      !insect.species.audioUrl && Math.random() < 0.5 ? "female" : "male";
    const [lo, hi] =
      insect.sex === "male" ? insect.species.sizeMale : insect.species.sizeFemale;
    insect.sizeMm = Math.round((lo + Math.random() * (hi - lo)) * 10) / 10;
    // Each appearing individual rolls its morph (green/brown form,
    // or a rare long-winged/melanic form a few percent of the time),
    // and the model is rebuilt in that form's colors and wing shape.
    insect.morph = rollMorph(insect.species);
    // オンブバッタ: many females carry a male on their back.
    insect.paired =
      insect.species.id === "onbu" &&
      insect.sex === "female" &&
      Math.random() < 0.45;
    const oldModel = insect.model;
    insect.model = buildInsect(insect.species, {
      morph: insect.morph,
      sex: insect.sex,
      paired: insect.paired,
    });
    this.scene.add(insect.model);
    this.scene.remove(oldModel);
    oldModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
    setModelOpacity(insect.model, 0);
    insect.model.rotation.order = "YXZ";
    insect.model.rotation.set(insect.perchPitch, insect.heading, 0);
    insect.model.position.set(
      insect.pos.x,
      insect.pos.y + this.contactOffsetY(insect),
      insect.pos.z,
    );
  }

  private attachVoice(insect: Insect): void {
    if (!insect.species.audioUrl || insect.voice) return;
    insect.voice = this.audio.createVoice(insect.species.id);
  }

  private emitClock(force = false): void {
    const label = clockLabel(this.clockMin);
    if (force || label !== this.lastClockLabel) {
      this.lastClockLabel = label;
      this.events.onClock(label, phaseLabel(this.clockMin, this.dayOfYear), this.clockMin, this.weekday);
    }
  }

  private announce(key: string, message: string): void {
    if (this.announced.has(key)) return;
    this.announced.add(key);
    this.events.onMessage(message);
  }

  /**
   * Advance the clock by game minutes, rolling past midnight into
   * the next date (and season day) as needed. The clock never
   * stops: an outing that starts in the morning runs through noon,
   * dusk and the small hours until the player puts it down.
   */
  private advanceClock(deltaMin: number): void {
    if (this.running && !this.debug) {
      this.cageTickAccumMin += deltaMin;
      while (this.cageTickAccumMin >= 10) {
        this.cageTickAccumMin -= 10;
        this.events.onCageTick();
      }
    }
    const prev = this.clockMin;
    const total = prev + deltaMin;
    if (total < DAY_MIN) {
      this.clockMin = total;
      this.emitClock();
      this.announceClockMilestones(prev, total);
      return;
    }
    // Crossed midnight: evening milestones before the roll, then
    // the new date, then any milestone already passed after it.
    this.announceClockMilestones(prev, DAY_MIN);
    const days = Math.floor(total / DAY_MIN);
    this.clockMin = total - days * DAY_MIN;
    for (let i = 0; i < days; i++) this.advanceDate();
    this.emitClock(true);
    this.announceClockMilestones(0, this.clockMin);
  }

  /**
   * Season turnover gets one short line when the month rolls
   * over; which species came and went is for the player to
   * notice by ear, not a cast list.
   */
  private announceMonthChange(before: number, next: number): void {
    if (monthDay(before).month !== monthDay(next).month) {
      this.events.onMessage(
        `${monthDay(next).month}月になった。新しい虫が見つかるかも`,
      );
    }
  }

  /**
   * One calendar day passes at midnight: the season advances a day
   * (wrapping to a new summer past Nov 10), the date is saved, and
   * the population is reconciled with the new date's cast — summer
   * species thin out, autumn species arrive, gradually rather than
   * in one restock teleport.
   */
  private advanceDate(): void {
    const before = this.dayOfYear;
    let next = before + 1;
    if (next > SEASON_END) {
      // Past Nov 10 at midnight (stayed up past the season end):
      // a new summer's first Friday evening, orders delivered.
      // Sleeping on the last Saturday night wraps the same way
      // through applySleep; this is the all-nighter path.
      this.dayOfYear = SEASON_START;
      this.weekday = 0;
      this.clockMin = 1050; // 17:30
      this.indoor = false;
      this.playerPos.set(DOORSTEP.x, 0, DOORSTEP.z);
      this.playerVel.set(0, 0, 0);
      this.facing = DOOR_FACING;
      this.lookYaw = DOOR_FACING;
      this.restock();
      this.updateEnvironment(0);
      this.updateHeadlamp();
      this.emitClock(true);
      this.events.onDate(
        this.dayOfYear,
        dateLabel(this.dayOfYear),
        true,
        this.weekday,
      );
      this.events.onSeasonWrap();
      this.events.onMessage("新しい夏。金曜の夕方");
      return;
    }
    this.dayOfYear = next;
    this.weekday = ((this.weekday + 1) % 7) as Weekday;
    this.reconcilePopulation();
    this.events.onDate(next, dateLabel(next), true, this.weekday);
    this.announceMonthChange(before, next);
    // Rolling into Friday awake (debug time skip, or an
    // all-nighter through the workdays): orders come due.
    if (this.weekday === 0) this.events.onFridayDelivery();
  }

  /**
   * Bring the map's population in line with the current date
   * without disturbing the insects already out: add newcomers for
   * species whose numbers grew, remove the farthest surplus of
   * species whose numbers shrank (never one being caught, fleeing,
   * dropped or exposed in front of the player).
   */
  private reconcilePopulation(): void {
    for (const species of SPECIES) {
      const target = seasonCount(species, this.dayOfYear);
      const current = this.insects.filter((i) => i.species === species);
      for (let n = current.length; n < target; n++) {
        const insect = this.createInsect(species);
        this.insects.push(insect);
        if (this.running) this.attachVoice(insect);
      }
      if (current.length > target) {
        const surplus = current
          .filter(
            (i) =>
              i.state !== "caught" &&
              i.state !== "fleeing" &&
              i.state !== "dropped" &&
              i.state !== "exposed",
          )
          .sort(
            (a, b) =>
              b.pos.distanceTo(this.playerPos) -
              a.pos.distanceTo(this.playerPos),
          )
          .slice(0, current.length - target);
        for (const insect of surplus) {
          insect.voice?.stop();
          this.scene.remove(insect.model);
          this.insects = this.insects.filter((i) => i !== insect);
        }
      }
    }
  }

  /**
   * Sunrise / dusk / night notices for the stretch of clock just
   * travelled. When time is skipped forward past several, only
   * the latest is shown.
   */
  private announceClockMilestones(fromMin: number, toMin: number): void {
    const sunrise = sunriseMin(this.dayOfYear);
    const sunset = sunsetMin(this.dayOfYear);
    const milestones: [number, string][] = [
      [sunrise, "日が昇ってきた"],
      [sunset - 25, "日が沈んでいく。夜の声が増えてきた"],
      [sunset + 35, "夜になった。立ち止まって聴こう"],
    ];
    let latest: string | null = null;
    for (const [at, message] of milestones) {
      if (fromMin < at && toMin >= at) latest = message;
    }
    if (latest) this.events.onMessage(latest);
  }

  /** Like announce, but repeatable after a cooldown (hints the player
   *  may miss the first time, e.g. the canopy/shake clue). */
  private announceRepeat(key: string, message: string, cooldownMs: number): void {
    const now = performance.now();
    if (now - (this.announceCooldowns.get(key) ?? -Infinity) < cooldownMs) return;
    this.announceCooldowns.set(key, now);
    this.events.onMessage(message);
  }

  private update(dt: number): void {
    // Hit-stop: the world nearly freezes for a beat when the net connects,
    // then eases back to full speed while the catch action plays out.
    let scale = 1;
    if (this.catchSeq) {
      const t = this.catchSeq.t;
      scale = t < 0.14 ? 0.1 : t < 0.34 ? THREE.MathUtils.lerp(0.1, 1, (t - 0.14) / 0.2) : 1;
    }
    const wdt = dt * scale;
    // Clock (frozen in sound-position debug). It never stops:
    // past midnight the date and season advance a day.
    if (!this.debug) {
      this.advanceClock(wdt * CLOCK_MIN_PER_SEC);
    }
    this.checkWeekendEnd();
    this.updateEnvironment(wdt);
    this.updatePlayer(wdt);
    this.updateInsects(wdt);
    this.updateAmbientSound();
    this.updateCatchSequence(dt);
    this.updateBurst(dt);
    this.updateTreeShake(dt);
    this.updateFlipStones(dt);
    this.updateFlipLogs(dt);
    const nearTree = this.debug || this.indoor ? null : this.nearestTree();
    const nearStoneRaw =
      this.debug || this.indoor ? null : this.nearestFlipStone();
    const nearLogRaw = this.debug || this.indoor ? null : this.nearestFlipLog();
    // Stones and logs need gloves: without them there is no
    // button, just a short hint on approach.
    const nearStone = this.equipment.gloves ? nearStoneRaw : null;
    const nearLog = this.equipment.gloves ? nearLogRaw : null;
    if (!this.equipment.gloves && (nearStoneRaw || nearLogRaw) && this.running) {
      this.announceRepeat(
        "gloves-needed",
        nearStoneRaw ? "石を動かすには手袋がいる" : "倒木を動かすには手袋がいる",
        12000,
      );
    }
    const shakeNow = nearTree !== null;
    if (shakeNow !== this.shakeAvailable) {
      this.shakeAvailable = shakeNow;
      if (shakeNow && this.running) {
        this.announce(
          "shake-ready",
          "木の横だ。「木を揺らす」が使える",
        );
      }
    }
    const stoneNow = nearStone !== null;
    if (stoneNow !== this.stoneAvailable) {
      this.stoneAvailable = stoneNow;
      if (stoneNow && this.running) {
        this.announce(
          "stone-ready",
          "大きな石だ。「石をどける」が使える",
        );
      }
    }
    const logNow = nearLog !== null;
    if (logNow !== this.logAvailable) {
      this.logAvailable = logNow;
      if (logNow && this.running) {
        this.announce("log-ready", "倒木だ。「倒木をめくる」が使える");
      }
    }
    // One contextual button above the catch button. Outdoors:
    // entering the house at the doorstep first, otherwise the
    // nearer of tree/stone/log. Indoors: the nearest of bed / PC /
    // bookshelf / door. The runner-up rides along as alt.
    let action: ContextAction | null = null;
    let alt: ContextAction | null = null;
    if (this.debug) {
      action = null;
    } else if (this.indoor) {
      const spots: { action: ContextAction; x: number; z: number; reach: number }[] = [
        { action: "bed", x: HOUSE.bed.x + 0.6, z: HOUSE.bed.z, reach: 1.7 },
        { action: "pc", x: HOUSE.pc.x, z: HOUSE.pc.z + 0.7, reach: 1.7 },
        { action: "zukan", x: HOUSE.zukan.x - 0.3, z: HOUSE.zukan.z, reach: 1.8 },
        { action: "leave", x: HOUSE.entry.x, z: HOUSE.entry.z + 0.4, reach: 1.6 },
      ];
      const near = spots
        .map((spot) => ({
          action: spot.action,
          dist: Math.hypot(
            this.playerPos.x - spot.x,
            this.playerPos.z - spot.z,
          ),
          reach: spot.reach,
        }))
        .filter((spot) => spot.dist < spot.reach)
        .sort((a, b) => a.dist - b.dist);
      action = near[0]?.action ?? null;
      alt = near[1]?.action ?? null;
    } else {
      const fieldCandidates: { action: ContextAction; dist: number }[] = [];
      if (nearTree) fieldCandidates.push({ action: "shake", dist: nearTree.dist });
      if (nearStone) fieldCandidates.push({ action: "stone", dist: nearStone.dist });
      if (nearLog) fieldCandidates.push({ action: "log", dist: nearLog.dist });
      fieldCandidates.sort((a, b) => a.dist - b.dist);
      const fieldAction: ContextAction | null =
        fieldCandidates[0]?.action ?? null;
      const atDoor =
        Math.hypot(
          this.playerPos.x - DOORSTEP.x,
          this.playerPos.z - DOORSTEP.z,
        ) < 2.3;
      const atBox =
        this.deliveryBoxWaiting &&
        Math.hypot(
          this.playerPos.x - HOUSE.deliveryBox.x,
          this.playerPos.z - HOUSE.deliveryBox.z,
        ) < 1.25;
      // The unopened box wins over entering when the player is
      // standing at it; entering is the runner-up.
      action = atBox ? "box" : atDoor ? "enter" : fieldAction;
      alt = atBox ? (atDoor ? "enter" : fieldAction) : atDoor ? fieldAction : null;
    }
    if (
      action !== this.contextAction ||
      alt !== this.contextAlt ||
      this.indoor !== this.indoorReported
    ) {
      this.contextAction = action;
      this.contextAlt = alt;
      this.indoorReported = this.indoor;
      this.events.onContextAction(action, alt, this.indoor);
    }
    this.updateCamera(dt);
    this.updateHeadlamp();
    if (this.swingCooldown > 0) this.swingCooldown -= dt;
  }

  private updateEnvironment(dt: number): void {
    // Sky and sun follow the season's sunrise and sunset, not a
    // fixed clock: 17:30 is bright in July and after dark in
    // November, and 6:00 is dawn in autumn but full morning in
    // summer. Solar elevation drives the palette.
    const sunrise = sunriseMin(this.dayOfYear);
    const sunset = sunsetMin(this.dayOfYear);
    const dayLength = Math.max(1, sunset - sunrise);
    // Sun arc angle: 0 at sunrise (east), PI/2 at noon, PI at
    // sunset (west); outside the day it runs past the ends and
    // the elevation goes negative into twilight and night.
    const sunAngle = (Math.PI * (this.clockMin - sunrise)) / dayLength;
    // The noon sun sits lower as autumn deepens.
    const noonHeight = 1 - THREE.MathUtils.clamp((this.dayOfYear - 217) / 97, 0, 1) * 0.38;
    const elevation = Math.sin(sunAngle) * noonHeight;
    this.waterTime += dt;
    this.world.waterTex.offset.set(this.waterTime * 0.008, this.waterTime * 0.003);
    this.world.updateGrass(this.waterTime);
    // Vegetation turns as autumn deepens. Susuki grows up out of the
    // west field from late August and is fully out by late September;
    // it scales from the ground rather than fading in, so it never
    // hangs over the grass as a translucent plume.
    const autumn = THREE.MathUtils.clamp((this.dayOfYear - 238) / 68, 0, 1);
    const tint = this.world.tint;
    tint.ground.color.set("#ffffff").lerp(new THREE.Color("#e6c491"), autumn * 0.85);
    tint.grass.color.set("#ffffff").lerp(new THREE.Color("#dcb878"), autumn * 0.9);
    const growRaw = THREE.MathUtils.clamp((this.dayOfYear - 242) / 26, 0, 1);
    this.world.setSusukiGrowth(growRaw * growRaw * (3 - 2 * growRaw));
    // Leaf materials in world.ts order: instanced leaf
    // clusters (white base, colour per instance), the trimmed
    // hedge, broadleaf leaves, kudzu leaves, crop leaves,
    // bamboo leaves and rice leaves. The hedge and the bamboo
    // are evergreen-ish, so they tint least; the rice ripens
    // gold, so it tints most.
    const leafBase = [
      "#ffffff", "#47703a", "#ffffff", "#ffffff",
      "#ffffff", "#ffffff", "#ffffff",
    ];
    const leafAutumn = [
      "#d99a55", "#5d6634", "#d99a55", "#c98a4a",
      "#d9b055", "#b9a95e", "#ffa63e",
    ];
    const leafTintAmt = [0.55, 0.4, 0.55, 0.55, 0.55, 0.28, 0.95];
    tint.leaves.forEach((mat, i) => {
      // Rice (last) ripens ahead of the trees: it starts
      // turning in mid-September and is fully gold by
      // mid-October, while the general autumn ramp runs to
      // November.
      const season =
        i === tint.leaves.length - 1
          ? THREE.MathUtils.clamp((autumn - 0.18) / 0.5, 0, 1)
          : autumn;
      mat.color
        .set(leafBase[i] as string)
        .lerp(
          new THREE.Color(leafAutumn[i] as string),
          season * (leafTintAmt[i] as number),
        );
    });
    let a = SKY_KEYS[0] as (typeof SKY_KEYS)[number];
    let b = SKY_KEYS[SKY_KEYS.length - 1] as (typeof SKY_KEYS)[number];
    for (let i = 0; i < SKY_KEYS.length - 1; i++) {
      const k0 = SKY_KEYS[i] as (typeof SKY_KEYS)[number];
      const k1 = SKY_KEYS[i + 1] as (typeof SKY_KEYS)[number];
      if (elevation >= k0.e && elevation <= k1.e) {
        a = k0;
        b = k1;
        break;
      }
    }
    const f =
      b.e === a.e
        ? 0
        : THREE.MathUtils.clamp((elevation - a.e) / (b.e - a.e), 0, 1);
    const lerpColor = (c0: string, c1: string) =>
      new THREE.Color(c0).lerp(new THREE.Color(c1), f);
    (this.scene.background as THREE.Color).copy(lerpColor(a.sky, b.sky));
    (this.scene.fog as THREE.Fog).color.copy(lerpColor(a.fog, b.fog));
    this.world.sun.color.copy(lerpColor(a.sun, b.sun));
    this.world.sun.intensity = THREE.MathUtils.lerp(a.sunI, b.sunI, f);
    this.world.hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, f);
    this.world.hemi.color
      .copy(lerpColor(a.sky, b.sky))
      .lerp(new THREE.Color("#bcd3ff"), 0.35);
    // Night amount from elevation: full dark below the twilight
    // band, gone once the sun is properly up. It drives the street
    // lamp, windows, stars and headlamp, and blends the light
    // position from the sun to the moon.
    const night = 1 - THREE.MathUtils.smoothstep(elevation, -0.09, 0.1);
    this.nightAmt = night;
    // Sun crosses east -> south -> west; shadows swing with it.
    // Below the horizon its height clamps so twilight light still
    // rakes across the ground instead of shining from underneath.
    const sunPos = new THREE.Vector3(
      this.playerPos.x + Math.cos(sunAngle) * 46,
      Math.max(5, 6 + elevation * 46),
      this.playerPos.z + Math.sin(sunAngle) * 26 - 10,
    );
    // Moonlight takes over at night, arcing east to west across
    // the hours between sunset and the next sunrise.
    const nightLength = DAY_MIN - dayLength;
    const sinceSunset =
      this.clockMin >= sunset
        ? this.clockMin - sunset
        : this.clockMin + DAY_MIN - sunset;
    const moonAngle = (Math.PI * sinceSunset) / Math.max(1, nightLength);
    const moonPos = new THREE.Vector3(
      this.playerPos.x + Math.cos(moonAngle) * 42,
      10 + Math.sin(moonAngle) * 24,
      this.playerPos.z + 8,
    );
    this.world.sun.position.copy(sunPos).lerp(moonPos, night);
    this.world.sun.target.position.copy(this.playerPos);
    // Bounce fill from opposite the sun (or moon), low enough to
    // rake across vertical surfaces — trunk shade sides and the
    // cicadas on them — instead of flattening the ground. It
    // fades to a whisper at night so the dark stays dark and the
    // headlamp still does the work there.
    const daylight = THREE.MathUtils.smoothstep(elevation, -0.03, 0.22);
    this.world.fill.intensity = 0.05 + daylight * 0.4;
    this.world.fill.color.copy(this.world.hemi.color);
    this.world.fill.position.set(
      this.playerPos.x - Math.cos(sunAngle) * 40,
      15,
      this.playerPos.z - Math.sin(sunAngle) * 40,
    );
    this.world.fill.target.position.copy(this.playerPos);
    // Clearer air by day: the far shore and forest read further.
    const fog = this.scene.fog as THREE.Fog;
    fog.near = THREE.MathUtils.lerp(68, 42, night);
    fog.far = THREE.MathUtils.lerp(175, 125, night);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.06, 1.0, night);
    this.world.lampLight.intensity = night * 55;
    (this.world.lampBulb.material as THREE.MeshStandardMaterial).emissiveIntensity = night * 2.4;
    this.world.windowMat.emissiveIntensity = night * 1.6;
    (this.world.stars.material as THREE.PointsMaterial).opacity = night * 0.9;
    this.world.waterMat.color
      .copy(lerpColor(a.sky, b.sky))
      .lerp(new THREE.Color("#86a8b2"), 0.62);
  }

  /**
   * Aim and dim the headlamp. Brightness rides the same night
   * amount as the street lamp and stars, so it is off in the
   * evening, a faint pool around sunset, and full once dark —
   * including evenings that start after dark late in the season.
   * The aim crossfades with the camera flight: overhead it points
   * ahead of the character and slightly down; at eye level it
   * starts at the eyes and follows the gaze.
   */
  private updateHeadlamp(): void {
    const night = this.nightAmt;
    const ease = this.viewEase;
    const eyeY = this.playerPos.y + 1.45 - 0.28 * this.crouchAmt;
    const overheadFrom = new THREE.Vector3(
      this.playerPos.x,
      this.playerPos.y + 1.55,
      this.playerPos.z,
    );
    const aimX = this.playerPos.x + Math.sin(this.facing) * 6.5;
    const aimZ = this.playerPos.z + Math.cos(this.facing) * 6.5;
    const overheadTo = new THREE.Vector3(
      aimX,
      terrainHeight(aimX, aimZ) + 0.15,
      aimZ,
    );
    const eyeFrom = new THREE.Vector3(this.playerPos.x, eyeY, this.playerPos.z);
    const lookDir = new THREE.Vector3(
      Math.sin(this.lookYaw) * Math.cos(this.lookPitch),
      Math.sin(this.lookPitch),
      Math.cos(this.lookYaw) * Math.cos(this.lookPitch),
    );
    const eyeTo = eyeFrom.clone().addScaledVector(lookDir, 12);
    this.headlamp.position.copy(overheadFrom).lerp(eyeFrom, ease);
    this.headlamp.target.position.copy(overheadTo).lerp(eyeTo, ease);
    this.headlamp.angle = THREE.MathUtils.lerp(0.58, 0.46, ease);
    // No headlamp owned, no light: the night stays dark apart
    // from the street lamp and moonlight.
    const lampOn = this.equipment.headlamp ? 1 : 0;
    this.headlamp.intensity = night * 52 * lampOn;
    this.headlampGlow.position.set(
      this.playerPos.x,
      this.playerPos.y + 1.3,
      this.playerPos.z,
    );
    this.headlampGlow.intensity = night * 7 * lampOn;
  }

  private updatePlayer(dt: number): void {
    const input = this.moveInput;
    const swinging = this.swingT >= 0;
    const mag = Math.min(1, Math.hypot(input.x, input.y));
    // A swing is committed: movement is damped and facing is locked so the
    // net sweeps across the front the player was aiming at.
    const speed = (this.sneaking ? SNEAK_SPEED : WALK_SPEED) * (swinging ? 0.25 : 1);
    const target = new THREE.Vector3();
    // During the catch action the player stands still and admires the net.
    if (mag > 0.08 && !this.catchSeq) {
      const nx = input.x / (Math.hypot(input.x, input.y) || 1);
      const ny = input.y / (Math.hypot(input.x, input.y) || 1);
      // Overhead the stick is screen-relative (up = north). In
      // first person it is head-relative: up walks where you look,
      // sideways strafes. viewEase crossfades the two bases during
      // the camera flight so holding the stick through a switch
      // doesn't lurch.
      const headFwdX = Math.sin(this.lookYaw);
      const headFwdZ = Math.cos(this.lookYaw);
      const headRightX = -headFwdZ;
      const headRightZ = headFwdX;
      const moveX = THREE.MathUtils.lerp(
        nx,
        headRightX * nx - headFwdX * ny,
        this.viewEase,
      );
      const moveZ = THREE.MathUtils.lerp(
        ny,
        headRightZ * nx - headFwdZ * ny,
        this.viewEase,
      );
      target.set(moveX * speed * mag, 0, moveZ * speed * mag);
      if (!swinging && !this.lookMode) {
        const desired = Math.atan2(target.x, target.z);
        let diff = desired - this.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facing += diff * Math.min(1, dt * 10);
      }
    }
    // In first person the body (and the net) faces where the head
    // looks, so strafing doesn't turn the swing away from the view.
    if (this.lookMode) this.facing = this.lookYaw;
    this.playerVel.lerp(target, Math.min(1, dt * 8));
    this.playerPos.addScaledVector(this.playerVel, dt);
    // Small step-in lunge while the rim (or hand) crosses the front.
    if (swinging) {
      const def = TOOL_DEFS[this.tool];
      const p = this.swingT / def.swingDur;
      if (p > def.resolveAt - 0.2 && p < def.resolveAt + 0.08) {
        const lunge = this.tool === "hand" ? 0.55 : this.tool === "longnet" ? 0.7 : 0.95;
        this.playerPos.x += Math.sin(this.facing) * lunge * dt;
        this.playerPos.z += Math.cos(this.facing) * lunge * dt;
      }
    }
    // Bounds: the river bank on three sides, the deep tree line at
    // the top of the mountain slope to the north. Colliders are
    // resolved over a few passes: pushing out of one can push into
    // its neighbour, and a single pass left the player wedged in
    // gaps between overlapping colliders that looked passable.
    for (let pass = 0; pass < 3; pass++) {
      if (this.indoor) {
        // Indoors: the room walls and the furniture are the only
        // bounds; the outdoor colliders (including the house box
        // itself) do not apply.
        const room = HOUSE.interior;
        this.playerPos.x = THREE.MathUtils.clamp(
          this.playerPos.x,
          room.x0 + PLAYER_RADIUS,
          room.x1 - PLAYER_RADIUS,
        );
        this.playerPos.z = THREE.MathUtils.clamp(
          this.playerPos.z,
          room.z0 + PLAYER_RADIUS,
          room.z1 - PLAYER_RADIUS,
        );
      } else {
        this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, PLAY.x0, PLAY.x1);
        this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, PLAY.z0, PLAY.z1);
      }
      const colliders = this.indoor
        ? this.world.furnitureColliders
        : this.world.colliders;
      for (const c of colliders) {
        // Closest point of the footprint to the player: the centre
        // for a circle, the nearest point on the segment for a
        // capsule (log, fence), the clamped point for a box (house).
        let cx = c.x;
        let cz = c.z;
        if (c.hx !== undefined && c.hz !== undefined) {
          cx = THREE.MathUtils.clamp(this.playerPos.x, c.x - c.hx, c.x + c.hx);
          cz = THREE.MathUtils.clamp(this.playerPos.z, c.z - c.hz, c.z + c.hz);
          if (cx === this.playerPos.x && cz === this.playerPos.z) {
            // Inside the box: leave by the nearest wall.
            const left = this.playerPos.x - (c.x - c.hx);
            const right = c.x + c.hx - this.playerPos.x;
            const north = this.playerPos.z - (c.z - c.hz);
            const south = c.z + c.hz - this.playerPos.z;
            const m = Math.min(left, right, north, south);
            if (m === left) this.playerPos.x = c.x - c.hx - PLAYER_RADIUS;
            else if (m === right) this.playerPos.x = c.x + c.hx + PLAYER_RADIUS;
            else if (m === north) this.playerPos.z = c.z - c.hz - PLAYER_RADIUS;
            else this.playerPos.z = c.z + c.hz + PLAYER_RADIUS;
            continue;
          }
        } else if (c.x2 !== undefined && c.z2 !== undefined) {
          const ex = c.x2 - c.x;
          const ez = c.z2 - c.z;
          const len2 = ex * ex + ez * ez || 1;
          const t = THREE.MathUtils.clamp(
            ((this.playerPos.x - c.x) * ex + (this.playerPos.z - c.z) * ez) / len2,
            0,
            1,
          );
          cx = c.x + ex * t;
          cz = c.z + ez * t;
        }
        const dx = this.playerPos.x - cx;
        const dz = this.playerPos.z - cz;
        const d = Math.hypot(dx, dz);
        const min = c.r + PLAYER_RADIUS;
        if (d < min) {
          if (d > 0.0001) {
            this.playerPos.x = cx + (dx / d) * min;
            this.playerPos.z = cz + (dz / d) * min;
          } else {
            // Dead centre: step back the way the player faces.
            this.playerPos.x = cx - Math.sin(this.facing) * min;
            this.playerPos.z = cz - Math.cos(this.facing) * min;
          }
        }
      }
      // Wet ground (paddy plots, the 藪 pond, river shallows)
      // needs boots.
      if (!this.indoor && !this.equipment.boots) {
        for (const a of WET_AREAS) {
          const { x, z } = this.playerPos;
          if (x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1) {
            const left = x - a.x0;
            const right = a.x1 - x;
            const north = z - a.z0;
            const south = a.z1 - z;
            const m = Math.min(left, right, north, south);
            if (m === left) this.playerPos.x = a.x0;
            else if (m === right) this.playerPos.x = a.x1;
            else if (m === north) this.playerPos.z = a.z0;
            else this.playerPos.z = a.z1;
            if (inPond(x, z, 0.3) && this.running) {
              this.announceRepeat(
                "pond-boots",
                "池に入るには長靴がいる",
                6000,
              );
            }
          }
        }
      }
      // The 藪 (v0.8.3) needs the 藪漕ぎウェア: without it the
      // tangled vines push the player back to the blob's edge.
      // With it there is no collider inside — the foliage itself
      // blocks the view, and the net still swings.
      if (!this.indoor && !this.equipment.bushwear) {
        const { x, z } = this.playerPos;
        const nd = blobNormDist(BUSH_AREA, x, z);
        if (nd < 1 && nd > 1e-6) {
          const scale = 1 / nd;
          this.playerPos.x = BUSH_AREA.cx + (x - BUSH_AREA.cx) * scale;
          this.playerPos.z = BUSH_AREA.cz + (z - BUSH_AREA.cz) * scale;
          if (this.running) {
            this.announceRepeat(
              "bushwear-needed",
              "藪に入るには藪漕ぎウェアがいる",
              6000,
            );
          }
        }
      }
    }
    if (!this.indoor) {
      this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, PLAY.x0, PLAY.x1);
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, PLAY.z0, PLAY.z1);
    }
    // The player stands on the terrain: climbing the north slope
    // lifts the body, the camera and the headlamp with it.
    this.playerPos.y = terrainHeight(this.playerPos.x, this.playerPos.z);
    const actualSpeed = this.playerVel.length();
    // Footsteps
    if (actualSpeed > 0.3) {
      this.stepDistance += actualSpeed * dt;
      const stride = this.sneaking ? 0.55 : 0.9;
      if (this.stepDistance >= stride) {
        this.stepDistance = 0;
        this.audio.footstep(
          this.sneaking,
          groundSurfaceAt(this.playerPos.x, this.playerPos.z, this.indoor),
        );
      }
      this.walkPhase += dt * actualSpeed * 2.6;
    }
    // Model pose
    const bob = actualSpeed > 0.3 ? Math.abs(Math.sin(this.walkPhase)) * 0.05 : 0;
    this.player.group.position.set(
      this.playerPos.x,
      this.playerPos.y + bob,
      this.playerPos.z,
    );
    this.player.group.rotation.y = this.facing;
    this.crouchAmt += ((this.sneaking ? 1 : 0) - this.crouchAmt) * Math.min(1, dt * 8);
    // Swing / grab pose: nets sweep across the front (SWING_KEYS),
    // the bare hand thrusts straight out (HAND_KEYS). Timing and the
    // resolve moment come from the carried tool.
    const toolDef = TOOL_DEFS[this.tool];
    const poseKeys =
      this.tool === "hand"
        ? HAND_KEYS
        : this.tool === "longnet"
          ? LONGNET_SWING_KEYS
          : SWING_KEYS;
    let pose = swingPoseAt(0, poseKeys);
    let arcOpacity = 0;
    let swingP = -1;
    if (this.swingT >= 0) {
      const prevP = this.swingT / toolDef.swingDur;
      this.swingT += dt;
      const p = this.swingT / toolDef.swingDur;
      swingP = p;
      if (this.tool !== "hand" && prevP < 0.26 && p >= 0.26) {
        this.audio.netWhoosh();
      }
      if (prevP < toolDef.resolveAt && p >= toolDef.resolveAt) {
        this.resolveSwingHit();
      }
      if (p >= 1) {
        this.swingT = -1;
      } else {
        pose = swingPoseAt(p, poseKeys);
        arcOpacity =
          this.tool === "hand"
            ? 0
            : p < 0.24
              ? 0
              : p < toolDef.resolveAt
                ? THREE.MathUtils.lerp(0, 0.26, (p - 0.24) / 0.26)
                : THREE.MathUtils.lerp(
                    0.26,
                    0,
                    Math.min(1, (p - toolDef.resolveAt) / 0.3),
                  );
      }
    }
    // First-person idle: the net rests lower-left, mouth facing
    // the way the sweep will travel and the bag trailing out of
    // the center (FP_NET/FP_LONGNET_IDLE_POSE). The blend fades
    // out over the windup so the swing itself is the same sweep
    // in either view, mouth facing the travel throughout.
    if (!this.catchSeq && this.viewEase > 0) {
      const fade = swingP >= 0 ? Math.max(0, 1 - swingP / 0.26) : 1;
      pose = lerpPose(
        pose,
        this.tool === "hand"
          ? FP_HAND_IDLE_POSE
          : this.tool === "longnet"
            ? FP_LONGNET_IDLE_POSE
            : FP_NET_IDLE_POSE,
        this.viewEase * fade,
      );
    }
    // After the follow-through, lift the tool and peer at the catch,
    // with a small happy bounce while the insect struggles. In first
    // person it comes up in front of the eyes instead of overhead.
    if (this.catchSeq) {
      const t = this.catchSeq.t;
      const k = THREE.MathUtils.smoothstep(t, 0.62, 1.07);
      if (k > 0) {
        const inspect =
          this.tool === "hand"
            ? lerpPose(HAND_INSPECT_POSE, FP_HAND_INSPECT_POSE, this.viewEase)
            : lerpPose(INSPECT_POSE, FP_INSPECT_POSE, this.viewEase);
        pose = lerpPose(pose, inspect, k);
        if (t > 1.12 && t < 1.62) {
          pose.bodyY += Math.abs(Math.sin((t - 1.12) * Math.PI * 4)) * 0.055;
        }
      }
    }
    this.player.body.rotation.y = pose.bodyYaw;
    this.player.body.rotation.x = 0.28 * this.crouchAmt + pose.bodyLean;
    this.player.body.position.y = -0.17 * this.crouchAmt + pose.bodyY;
    this.player.armR.rotation.set(pose.armX, pose.armY, pose.armZ);
    this.player.netGroup.rotation.x = pose.netX;
    this.player.netHead.rotation.y = pose.netRoll;
    // The bag hangs from the hoop toward gravity in whatever pose
    // this is, instead of folding back along the shaft.
    this.player.updateBagDrape(dt);
    const walkSwing = actualSpeed > 0.3 ? Math.sin(this.walkPhase) * 0.55 : 0;
    this.player.armL.rotation.x = pose.armLX - walkSwing * 0.6 * (1 - pose.brace);
    // Legs settle into a braced stride while the net sweeps.
    this.player.legL.rotation.x = THREE.MathUtils.lerp(walkSwing, 0.55, pose.brace);
    this.player.legR.rotation.x = THREE.MathUtils.lerp(-walkSwing, -0.45, pose.brace);
    this.player.swingArc.rotation.y = pose.arcAngle;
    const arcMats = this.player.swingArcMats;
    if (arcMats[0]) arcMats[0].opacity = arcOpacity;
    if (arcMats[1]) arcMats[1].opacity = Math.min(0.5, arcOpacity * 1.8);
  }

  private playerSpeed(): number {
    return this.playerVel.length();
  }

  /**
   * A grab (or a swing) that shakes a plant scatters the silent
   * grasshoppers resting on it for the night. They are tame while
   * undisturbed — several can share one plant, and a careful
   * approach still gets within hand reach — but taking one, or
   * thrashing at the plant and missing, flushes its neighbours:
   * everyone on the same plant (within `sureRadius` of the
   * disturbance) goes, and the chance fades out to about 2.9m.
   * Without this, a shared night plant was an all-you-can-grab
   * buffet for a bare hand (2026-12-17 player report).
   */
  private scatterRestingNeighbors(
    center: THREE.Vector3,
    exclude: Insect | null,
    sureRadius: number,
  ): void {
    let scattered = 0;
    for (const insect of this.insects) {
      if (
        insect === exclude ||
        !insect.species.escape ||
        !insect.nightRest ||
        insect.state === "gone" ||
        insect.state === "fleeing" ||
        insect.state === "caught" ||
        insect.underStone
      )
        continue;
      const d = Math.hypot(insect.pos.x - center.x, insect.pos.z - center.z);
      if (d > 2.9) continue;
      const chance =
        d <= sureRadius
          ? 1
          : 0.1 + 0.8 * (1 - (d - sureRadius) / (2.9 - sureRadius));
      if (Math.random() >= chance) continue;
      // Make the scatter visible even if the individual had not
      // faded in yet, then send it to another plant (startFlee
      // keeps night landings apart from each other).
      insect.opacity = 1;
      setModelOpacity(insect.model, 1);
      this.startFlee(insect);
      scattered++;
    }
    if (scattered > 0) {
      this.audio.flushFlutter(center.distanceTo(this.playerPos));
    }
  }

  private resolveSwingHit(): void {
    const def = TOOL_DEFS[this.tool];
    const forward = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    let best: Insect | null = null;
    let bestDist = Infinity;
    // A visible insect the long net overshot by being too close,
    // for the step-back hint when the swing catches nothing.
    let tooClose = false;
    // A full cage no longer blocks catching: the catch card
    // offers 逃がす or 入れ替える instead.
    for (const insect of this.insects) {
      // A grasshopper still hidden in the grass can't be scooped blind;
      // the swing flushes it instead (below).
      if (
        insect.state === "gone" ||
        insect.state === "fleeing" ||
        insect.state === "hidden" ||
        insect.state === "caught" ||
        insect.underStone
      )
        continue;
      // Presence, not song: a cicada outside its singing window is
      // still sitting on the trunk and can be netted. Orthoptera
      // outside their active hours stay uncatchable, as before.
      if (!this.isPresent(insect.species)) continue;
      // A camouflaged grasshopper you have not actually spotted
      // cannot be scooped blind; the swing flushes it instead.
      if (
        insect.species.escape &&
        insect.state === "idle" &&
        insect.opacity < 0.35
      )
        continue;
      // Reach is the tool's: the hand takes only low perches it can
      // nearly touch, the net sweeps at waist height, and the long
      // net reaches high on the trunk and into the canopy.
      if (this.heightAboveGround(insect) > def.maxHeight) continue;
      const to = insect.pos.clone().sub(this.playerPos);
      to.y = 0;
      const d = to.length();
      const angle = d < 0.4 ? 0 : forward.angleTo(to.normalize());
      if (angle > def.cone) continue;
      // The long net's hoop sweeps well out from the body: inside
      // minReach the shaft passes over the insect and the hoop
      // never reaches it. Hand and plain net take point-blank.
      if (d < def.minReach) {
        tooClose = true;
        continue;
      }
      if (d > def.reach) continue;
      if (d < bestDist) {
        best = insect;
        bestDist = d;
      }
    }
    if (best) {
      const caught = best;
      caught.state = "caught";
      caught.voice?.stop();
      caught.voice = null;
      caught.opacity = 1;
      setModelOpacity(caught.model, 1);
      // The grab shakes the plant: night-resting neighbours on it
      // scatter instead of waiting their turn (see
      // scatterRestingNeighbors).
      this.scatterRestingNeighbors(caught.pos, caught, 1.7);
      // Don't jump straight to the card: play the catch action first
      // (hit-stop, scoop into the bag, lift and peer in), then report.
      this.catchSeq = {
        insect: caught,
        result: {
          speciesId: caught.species.id,
          sizeMm: caught.sizeMm,
          sex: caught.sex,
          morph: caught.morph,
          habitat: caught.species.place,
          gameTime: clockLabel(this.clockMin),
        },
        t: 0,
        // Arc from where the body actually is on screen: in first
        // person a low percher has settled to its contact surface,
        // below the perch height pos still carries.
        from: caught.model.position.clone(),
        fromQuat: caught.model.quaternion.clone(),
        chimed: false,
        rustled: false,
      };
      if (this.tool === "hand") this.audio.handGrab();
      else this.audio.netCatch();
      this.spawnBurst(
        caught.model.position
          .clone()
          .add(
            new THREE.Vector3(
              0,
              THREE.MathUtils.lerp(0.45, 0.1, this.viewEase),
              0,
            ),
          ),
        30,
        1.7,
      );
      this.events.onCatchStart(caught.species.id);
    } else {
      if (tooClose) {
        this.announceRepeat(
          "net-too-close",
          this.tool === "longnet"
            ? "近すぎる。少し下がって振ろう"
            : "近すぎる。少し下がって振ろう",
          20000,
        );
      }
      const highInsect = this.insects.find(
        (insect) =>
          this.heightAboveGround(insect) > def.maxHeight &&
          insect.opacity > 0.4 &&
          Math.hypot(insect.pos.x - this.playerPos.x, insect.pos.z - this.playerPos.z) < def.reach + 0.4,
      );
      if (highInsect) {
        const cicada = highInsect.species.bodyShape === "cicada";
        this.announce(
          "too-high",
          this.tool === "hand"
            ? cicada
              ? "手が届かない。低い個体を探そう"
              : "手が届かない。木を揺らすか、網を買おう"
            : cicada
              ? "網が届かない。長網なら届く"
              : "網が届かない。木を揺らそう",
        );
      }
      // A missed swing shakes the plant just as a grab does: the
      // night-resting grasshoppers on it scatter for certain, not
      // just on the general startle roll below.
      this.scatterRestingNeighbors(this.playerPos, null, 1.85);
      // A missed swing startles whatever is close — including flushing a
      // grasshopper that was hiding in the grass. Thrashing a bare
      // hand through the grass scares more, from farther off.
      // The insect you actually swung at must bolt: anything in
      // front within ~3.5m flees for certain, whatever height it
      // sits at (a cicada high on the trunk flies to another tree).
      // Before this, the height cutoff below exempted exactly the
      // target when it perched a little too high, and the 2.7m
      // startle range let a slightly-off swing cost nothing
      // (2026-12-23 player report).
      for (const insect of this.insects) {
        if (
          insect.state === "gone" ||
          insect.state === "fleeing" ||
          insect.state === "caught" ||
          insect.underStone
        )
          continue;
        const to = insect.pos.clone().sub(this.playerPos);
        to.y = 0;
        const d = to.length();
        const angle = d < 0.4 ? 0 : forward.angleTo(to.normalize());
        if (d <= 3.5 && angle <= 1.0 && this.isPresent(insect.species)) {
          this.startFlee(insect);
          continue;
        }
        if (this.heightAboveGround(insect) > def.maxHeight) continue;
        const startleRange =
          (insect.species.escape
            ? Math.max(1.6, insect.species.escape.flushSlow + 0.9)
            : 2.7) + def.startleBonus;
        if (d < startleRange && Math.random() < def.startleChance) {
          this.startFlee(insect);
        } else if (
          d < 4.5 &&
          insect.state === "idle" &&
          insect.species.bodyShape !== "cicada"
        ) {
          // The whoosh carries: singers who did not bolt fall
          // silent for a while, so thrashing blind costs the
          // very cue you were listening for.
          insect.state = "silent";
          insect.silentFor = 0;
        }
      }
    }
  }

  private spawnBurst(center: THREE.Vector3, count: number, speed: number): void {
    const attr = this.burstPoints.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const pos = attr.array as Float32Array;
    for (let i = 0; i < 42; i++) {
      if (i < count) {
        pos[i * 3] = center.x;
        pos[i * 3 + 1] = center.y;
        pos[i * 3 + 2] = center.z;
        const theta = Math.random() * Math.PI * 2;
        const up = 0.7 + Math.random() * 1.5;
        const out = (0.35 + Math.random() * 0.85) * speed;
        this.burstVel[i * 3] = Math.cos(theta) * out;
        this.burstVel[i * 3 + 1] = up;
        this.burstVel[i * 3 + 2] = Math.sin(theta) * out;
      } else {
        pos[i * 3] = 0;
        pos[i * 3 + 1] = -100;
        pos[i * 3 + 2] = 0;
        this.burstVel[i * 3] = 0;
        this.burstVel[i * 3 + 1] = 0;
        this.burstVel[i * 3 + 2] = 0;
      }
    }
    attr.needsUpdate = true;
    this.burstMaxLife = 0.85;
    this.burstLife = this.burstMaxLife;
    (this.burstPoints.material as THREE.PointsMaterial).opacity = 0.95;
  }

  private updateBurst(dt: number): void {
    if (this.burstLife <= 0) return;
    this.burstLife -= dt;
    const attr = this.burstPoints.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const pos = attr.array as Float32Array;
    for (let i = 0; i < 42; i++) {
      if ((pos[i * 3 + 1] as number) < -50) continue;
      this.burstVel[i * 3 + 1] = (this.burstVel[i * 3 + 1] as number) - 2.6 * dt;
      pos[i * 3] = (pos[i * 3] as number) + (this.burstVel[i * 3] as number) * dt;
      pos[i * 3 + 1] =
        (pos[i * 3 + 1] as number) + (this.burstVel[i * 3 + 1] as number) * dt;
      pos[i * 3 + 2] = (pos[i * 3 + 2] as number) + (this.burstVel[i * 3 + 2] as number) * dt;
    }
    attr.needsUpdate = true;
    const mat = this.burstPoints.material as THREE.PointsMaterial;
    mat.opacity = Math.max(0, (this.burstLife / this.burstMaxLife) * 0.95);
  }

  /**
   * Where a caught insect comes to rest inside the net bag, and in
   * what orientation. The old pose parked it at a fixed mid-bag point,
   * centered on the axis with the empty tip below it — levitating in a
   * magnetic field. Instead it slides down into the bottom: body
   * aligned with the bag axis (abdomen tip reaching the bag's bottom
   * tip, head toward the mouth), shifted toward the low wall so its
   * feet rest on the netting. As the player lifts the net to peer in,
   * the bag axis swings from horizontal to hanging down and the
   * insect tumbles with it, staying settled in the bottom in both
   * the overhead and first-person views. Model origin is at the feet,
   * abdomen extends about 0.68L behind it, head about 0.54L ahead.
   */
  private bagRestPose(insect: Insect): {
    pos: THREE.Vector3;
    quat: THREE.Quaternion;
    axis: THREE.Vector3;
    side: THREE.Vector3;
  } {
    if (this.tool === "hand") {
      // Held in the bare hand: resting on the palm, head toward the
      // fingers, wiggling against the grip (axis/side feed the
      // struggle slide in updateCatchSequence).
      this.player.handMesh.updateWorldMatrix(true, false);
      const pos = this.player.handMesh.getWorldPosition(new THREE.Vector3());
      pos.y += 0.07;
      const headDir = new THREE.Vector3(
        Math.sin(this.facing),
        0.25,
        Math.cos(this.facing),
      ).normalize();
      const sideDir = new THREE.Vector3(
        Math.cos(this.facing),
        0,
        -Math.sin(this.facing),
      );
      const backDir = new THREE.Vector3().crossVectors(headDir, sideDir);
      const quat = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(sideDir, backDir, headDir),
      );
      return { pos, quat, axis: headDir, side: sideDir };
    }
    const bag = this.player.netBag;
    // The pose was set this frame in updatePlayer; refresh the world
    // matrix so the insect tracks the bag exactly, with no frame lag.
    bag.updateWorldMatrix(true, false);
    const bagQuat = bag.getWorldQuaternion(new THREE.Quaternion());
    // Effective on-screen body length (shrunk in first person).
    const L = insect.species.modelLength * insect.model.scale.x;
    const approxStation = THREE.MathUtils.clamp(0.84 - 0.68 * L, 0.18, 0.8);
    // The bag drapes along a curved spine behind the hoop; the
    // insect rests along the spine's direction where it settles,
    // head back toward the mouth.
    const axis = bagSpineAt(approxStation)
      .tangent.applyQuaternion(bagQuat)
      .normalize();
    const headDir = axis.clone().negate();
    // Back direction: world-up as far as the bag tilt allows, so the
    // feet end up on the gravity-low wall. When the bag hangs straight
    // down that degenerates, so fall back to the insect's heading —
    // back facing outward, feet clinging to the wall nearest the player.
    let ref = new THREE.Vector3(0, 1, 0);
    if (Math.abs(headDir.y) > 0.85) {
      ref = new THREE.Vector3(Math.sin(insect.heading), 0, Math.cos(insect.heading));
    }
    const backDir = ref
      .addScaledVector(headDir, -ref.dot(headDir))
      .normalize();
    const sideDir = new THREE.Vector3().crossVectors(backDir, headDir);
    // Shift toward the low wall so the feet rest near the netting.
    // Big species wedge higher up where the bag is wider; tiny
    // first-person ones drop right into the tip.
    const wallOffset = Math.max(
      0,
      bagRadiusAt(approxStation + 0.25 * L) - Math.min(0.25 * L, 0.15),
    );
    // A body parallel to the axis at that offset would spear its
    // abdomen tip through the narrowing wall near the bottom, so
    // tilt it: head toward the low wall, abdomen tip swung back to
    // the axis where the bag's bottom tip is. The tilt is exactly
    // enough to bring the abdomen tip to the axis (capped for the
    // tiniest bodies, which fit inside the tip either way).
    const sinTilt = THREE.MathUtils.clamp(
      (wallOffset - 0.04) / (0.68 * L),
      0,
      0.65,
    );
    const cosTilt = Math.sqrt(1 - sinTilt * sinTilt);
    const bodyHeadDir = headDir
      .clone()
      .multiplyScalar(cosTilt)
      .addScaledVector(backDir, -sinTilt);
    const bodyBackDir = backDir
      .clone()
      .multiplyScalar(cosTilt)
      .addScaledVector(headDir, sinTilt);
    const quat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(sideDir, bodyBackDir, bodyHeadDir),
    );
    // Station of the feet along the axis, adjusted for the tilt so
    // the abdomen tip still lands just short of the bottom tip (0.86).
    const station = THREE.MathUtils.clamp(
      0.84 - 0.68 * L * cosTilt,
      0.18,
      0.8,
    );
    const pos = bag
      .localToWorld(bagSpineAt(station).point)
      .addScaledVector(backDir, -wallOffset);
    return { pos, quat, axis, side: sideDir };
  }

  /**
   * Timeline (t = seconds since the net connected):
   * 0.00 hit-stop + sparkle burst at the insect
   * 0.12-0.55 the insect arcs into the net bag and drops to its
   *           bottom, chime + second burst on landing
   * 0.62-1.07 player lifts the net and peers in (pose in updatePlayer);
   *           the insect stays settled in the bag bottom throughout
   * 1.12-1.62 happy bounce, insect wiggling in the bag, faint rustle
   * 2.00 hand over to the record card
   */
  private updateCatchSequence(dt: number): void {
    const seq = this.catchSeq;
    if (!seq) return;
    seq.t += dt;
    const insect = seq.insect;
    const rest = this.bagRestPose(insect);
    const p = THREE.MathUtils.clamp((seq.t - 0.12) / 0.43, 0, 1);
    if (p < 1) {
      const e = 1 - (1 - p) * (1 - p);
      const pos = seq.from.clone().lerp(rest.pos, e);
      // Arc that lands exactly on the rest point — no hover offset
      // left over to snap away at touchdown.
      pos.y += Math.sin(p * Math.PI) * 0.5;
      insect.model.position.copy(pos);
      insect.model.quaternion.copy(seq.fromQuat).slerp(rest.quat, e);
    } else {
      if (!seq.chimed) {
        seq.chimed = true;
        this.audio.catchChime();
        this.spawnBurst(rest.pos, 22, 1.1);
      }
      if (!seq.rustled && seq.t > 1.05) {
        seq.rustled = true;
        if (this.tool !== "hand") this.audio.bagRustle();
      }
      // Settled in the bag bottom, struggling against the netting:
      // a small damped slide along the axis from the landing, then
      // mostly rotational wiggle that decays — it never leaves the
      // bottom or bounces up into the middle of the bag.
      const sinceLand = seq.t - 0.55;
      const slide =
        Math.sin(sinceLand * 16) * Math.exp(-sinceLand * 5) * 0.035;
      const wig = Math.max(0, 1 - sinceLand / 1.3);
      insect.model.position
        .copy(rest.pos)
        .addScaledVector(rest.axis, slide)
        .addScaledVector(rest.side, Math.sin(seq.t * 34) * 0.012 * wig);
      const twist = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          Math.sin(seq.t * 26) * 0.22 * wig,
          Math.sin(seq.t * 9) * 0.3 * wig,
          Math.cos(seq.t * 31) * 0.22 * wig,
        ),
      );
      insect.model.quaternion.copy(rest.quat).multiply(twist);
    }
    if (seq.t >= CATCH_SEQ_DUR) {
      insect.state = "gone";
      insect.respawnIn = 30;
      insect.opacity = 0;
      setModelOpacity(insect.model, 0);
      insect.model.rotation.set(0, insect.heading, 0);
      this.catchSeq = null;
      this.events.onCatch(seq.result);
    }
  }

  /** Inside the species' singing window right now (voice only). */
  private isActive(species: Species): boolean {
    const windows = activeWindows(
      species,
      sunriseMin(this.dayOfYear),
      sunsetMin(this.dayOfYear),
      this.dayOfYear,
    );
    // Windows may run past midnight (to > 1440), so the small
    // hours match against clock+1440 as well. Cicadas can have
    // two windows in a day （アブラゼミの早朝と昼、ヒグラシの薄明）.
    return windows.some(
      ([from, to]) =>
        (this.clockMin >= from && this.clockMin <= to) ||
        (this.clockMin + DAY_MIN >= from && this.clockMin + DAY_MIN <= to),
    );
  }

  /**
   * This individual's voice level factor at the singing
   * window edges (v0.8.5): its own offset and fade length
   * over the species' unchanged windows, so the chorus
   * gathers and thins one singer at a time. Only the voice
   * uses this; isActive/isPresent above still decide
   * presence, catchability and alert/flee reactions, so
   * approaching still silences or flushes exactly as before.
   */
  private songFade(insect: Insect): number {
    return songFadeFactor(
      activeWindows(
        insect.species,
        sunriseMin(this.dayOfYear),
        sunsetMin(this.dayOfYear),
        this.dayOfYear,
      ),
      this.clockMin,
      insect.songOffsetMin,
      insect.songFadeMin,
    );
  }

  /**
   * Encounterable right now: visible up close, catchable, and
   * reactive to approach. Cicadas sit on the trunk all day — only
   * the voice follows the singing window — so they are always
   * present in season. Orthoptera outside their active hours are
   * effectively absent, exactly as before.
   */
  private isPresent(species: Species): boolean {
    // Cicadas sit on trunks all day; silent grasshoppers are in
    // their habitat by day and resting on plants at night. Both
    // are encounterable outside their "active" window.
    return (
      species.bodyShape === "cicada" ||
      species.escape?.nightRest === true ||
      this.isActive(species)
    );
  }

  private startFlee(
    insect: Insect,
    override?: { anchor: Anchor; silent: boolean; landHidden?: boolean },
  ): void {
    const esc = insect.species.escape;
    const flushed = insect.state === "hidden" && !override?.silent;
    if (flushed && esc) {
      // It was invisible in its habitat a moment ago; the jump
      // reveals it, and the first flush teaches where it lives.
      insect.opacity = 1;
      setModelOpacity(insect.model, 1);
      this.audio.flushFlutter(insect.pos.distanceTo(this.playerPos));
      this.announce(`${insect.species.id}-flush`, esc.flushMessage);
      if (insect.paired) {
        this.announce(
          "onbu-pair",
          "おんぶ姿だ。上がオス、下がメス",
        );
      }
    }
    insect.landHidden = override?.landHidden ?? false;
    const dest = new THREE.Vector3();
    let anchorHeading: number | null = null;
    // A flee is a short hop to a nearby refuge, never a flight
    // across the map: anchors are drawn from the whole habitat
    // zone (tree spots span the satoyama, stones likewise), so
    // picking one blind sent insects streaking tens of meters and
    // vanishing (2026-12-16 player report). Candidates are tried
    // until one lands at a believable distance; the nearest
    // candidate is the fallback, and a plain hop away from the
    // player covers the case where no anchor is near at all.
    const nearbyAnchor = (
      draw: () => Anchor,
      minDist: number,
      maxDist: number,
      accept?: (a: Anchor) => boolean,
    ): Anchor | null => {
      let nearest: Anchor | null = null;
      let nearestDist = Infinity;
      for (let i = 0; i < 32; i++) {
        const anchor = draw();
        if (accept && !accept(anchor)) continue;
        const d = Math.hypot(anchor.x - insect.pos.x, anchor.z - insect.pos.z);
        if (d >= minDist && d <= maxDist) return anchor;
        if (d >= minDist && d < nearestDist) {
          nearest = anchor;
          nearestDist = d;
        }
      }
      return nearestDist <= maxDist * 1.6 ? nearest : null;
    };
    const hopAway = (minDist = 3.6, maxDist = 6.2) => {
      const away = insect.pos.clone().sub(this.playerPos);
      away.y = 0;
      if (away.lengthSq() < 0.01) away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      away.normalize();
      const angle = Math.atan2(away.x, away.z) + (Math.random() - 0.5) * 1.1;
      const dist = minDist + Math.random() * (maxDist - minDist);
      // A plain hop lands on the ground / low grass, whatever the
      // species' usual perch: landing at perch height over a
      // random point is exactly the mid-air hover being fixed.
      // Foliage singers climb back to a real perch on their next
      // flight (anchorFor) or respawn.
      const groundY = insect.species.perch >= 0.55 ? 0.12 : insect.species.perch;
      const destX = THREE.MathUtils.clamp(
        insect.pos.x + Math.sin(angle) * dist,
        PLAY.x0 + 0.4,
        PLAY.x1 - 0.4,
      );
      const destZ = THREE.MathUtils.clamp(
        insect.pos.z + Math.cos(angle) * dist,
        PLAY.z0 + 0.4,
        PLAY.z1 - 0.4,
      );
      const destGround = terrainHeight(destX, destZ);
      dest.set(destX, destGround + groundY, destZ);
      insect.fleeSurfaceY = destGround + 0.04;
      insect.treeIndex = null;
    };
    // Wet-habitat species （コバネイナゴ in the paddy, the
    // waterside singers on the banks) must land back in their
    // wet ground: the plain hopAway fallback used to drop them
    // on dry land where they could be caught without boots,
    // erasing the boots' point (v0.6.1). Their flee destination
    // is always a habitat anchor inside isWetHabitat — levee and
    // bank-edge landings within net reach stay possible.
    const wetZone =
      insect.species.zone === "paddy" ||
      insect.species.zone === "waterside";
    const inWet = (a: Anchor) =>
      isWetHabitat(insect.species.zone, a.x, a.z);
    const wetAnchor = (
      draw: () => Anchor,
      minDist: number,
      maxDist: number,
      accept?: (a: Anchor) => boolean,
    ): Anchor => {
      const near = nearbyAnchor(
        draw,
        minDist,
        maxDist,
        (a) => inWet(a) && (accept?.(a) ?? true),
      );
      if (near) return near;
      // No anchor fit the distance band: keep drawing until one
      // lands in the wet habitat at any believable distance,
      // preferring the nearest such, rather than hopping out.
      let best: Anchor | null = null;
      let bestDist = Infinity;
      for (let i = 0; i < 200; i++) {
        const anchor = draw();
        if (!inWet(anchor) || !(accept?.(anchor) ?? true)) continue;
        const d = Math.hypot(
          anchor.x - insect.pos.x,
          anchor.z - insect.pos.z,
        );
        if (d >= 0.8 && d < bestDist) {
          best = anchor;
          bestDist = d;
        }
      }
      // Habitat anchors are drawn from the wet ground itself, so
      // best is set in practice; the current spot is the last
      // resort and is wet ground for these species.
      return (
        best ?? {
          x: insect.pos.x,
          y: insect.pos.y,
          z: insect.pos.z,
        }
      );
    };
    const landOn = (anchor: Anchor) => {
      dest.set(anchor.x, anchor.y, anchor.z);
      insect.fleeSurfaceY = anchor.y;
      insect.treeIndex = null;
    };
    if (override) {
      // Dusk/dawn habitat move: hop to the given plant/habitat
      // anchor — wet-habitat species stay in their wet ground
      // even here.
      if (wetZone && !inWet(override.anchor)) {
        landOn(wetAnchor(() => anchorFor(insect.species), 0.8, 6));
      } else {
        dest.set(override.anchor.x, override.anchor.y, override.anchor.z);
        insect.fleeSurfaceY = override.anchor.y;
        insect.treeIndex = null;
      }
    } else if (esc && insect.nightRest) {
      // Flushed from its night resting plant: hop to another plant
      // nearby and settle again. The landing keeps clear of the
      // player (no landing back inside hand reach) and of the
      // other resting grasshoppers — including ones already
      // scattering, whose destinations count — so a flushed group
      // spreads over separate plants instead of re-forming the
      // same cluster one plant over.
      const clearOfOthers = (a: Anchor) =>
        Math.hypot(a.x - this.playerPos.x, a.z - this.playerPos.z) >=
          2.1 &&
        !this.insects.some((other) => {
          if (
            other === insect ||
            !other.species.escape ||
            !other.nightRest ||
            other.state === "gone" ||
            other.state === "caught"
          )
            return false;
          const p = other.state === "fleeing" ? other.fleeTo : other.pos;
          return Math.hypot(p.x - a.x, p.z - a.z) < 1.25;
        });
      if (wetZone) {
        // コバネイナゴ flushed off the rice stays in the paddy.
        landOn(
          wetAnchor(
            () => nightAnchorFor(insect.species),
            1.8,
            6,
            clearOfOthers,
          ),
        );
      } else {
        const anchor = nearbyAnchor(
          () => nightAnchorFor(insect.species),
          1.8,
          6,
          clearOfOthers,
        );
        if (anchor) {
          dest.set(anchor.x, anchor.y, anchor.z);
          insect.fleeSurfaceY = anchor.y;
          insect.treeIndex = null;
        } else {
          hopAway(2, 4);
        }
      }
    } else if (esc) {
      // Flush-and-chase: land back in its own habitat at the
      // species' flee distance — トノサマバッタ ten-plus meters
      // down the riverbank, オンブバッタ a short hop to the next
      // leaf. If no habitat anchor fits the distance, a plain hop
      // away at that distance covers it — except wet-habitat
      // species, which never hop out of their wet ground.
      if (wetZone) {
        landOn(
          wetAnchor(
            () => anchorFor(insect.species),
            Math.max(0.8, esc.fleeMin * 0.8),
            esc.fleeMax,
          ),
        );
      } else {
        const anchor = nearbyAnchor(
          () => anchorFor(insect.species),
          Math.max(0.8, esc.fleeMin * 0.8),
          esc.fleeMax,
        );
        if (anchor) {
          dest.set(anchor.x, anchor.y, anchor.z);
          insect.fleeSurfaceY = anchor.y;
          insect.treeIndex = null;
        } else {
          hopAway(esc.fleeMin, esc.fleeMax);
        }
      }
    } else if (insect.species.zone === "stone") {
      // Bolt to a nearby stone and slip back underneath it.
      const anchor = nearbyAnchor(
        () => randomAnchor("stone"),
        3.5,
        11,
        (a) =>
          !this.insects.some(
            (other) =>
              other !== insect &&
              other.underStone &&
              Math.hypot(other.pos.x - a.x, other.pos.z - a.z) < 1.1,
          ),
      );
      if (anchor) {
        dest.set(
          anchor.x,
          terrainHeight(anchor.x, anchor.z) + insect.species.perch,
          anchor.z,
        );
        insect.fleeSurfaceY = anchor.y;
      } else hopAway();
    } else if (insect.species.perch >= 0.55) {
      // Bush/tree/leaf singers fly to another perch of the same
      // kind nearby; colony species (クツワムシ, ハヤシノウマオイ,
      // カネタタキ) stay in their patch because anchorFor draws
      // from it. Tree spots can be ~10m apart, so the cap is
      // looser than a ground hop but still one flight, not a
      // crossing of the whole satoyama. Cicadas fly tree to tree,
      // so their flight is allowed to be the longest.
      const isCicada = insect.species.bodyShape === "cicada";
      // anchorFor draws cicada trees by grove affinity, so a
      // flushed cicada usually lands back in its own kind's grove;
      // the rival check additionally keeps クマゼミ and アブラゼミ
      // from landing on each other's tree. If every nearby draw
      // is the rival's tree, accept any tree rather than dropping
      // to the ground.
      const anchor =
        nearbyAnchor(
          () => anchorFor(insect.species),
          isCicada ? 2.5 : 3,
          isCicada ? 17 : 9,
          isCicada
            ? (a) => !this.rivalOnTree(insect, a.treeIndex)
            : undefined,
        ) ??
        (isCicada
          ? nearbyAnchor(() => anchorFor(insect.species), 2.5, 17)
          : null);
      if (anchor && (!wetZone || inWet(anchor))) {
        // Land on the new perch's real surface, not nominal height.
        dest.set(anchor.x, anchor.y, anchor.z);
        insect.fleeSurfaceY = anchor.y;
        anchorHeading = anchor.heading ?? null;
        insect.treeIndex = anchor.treeIndex ?? null;
      } else if (wetZone) {
        landOn(wetAnchor(() => anchorFor(insect.species), 2.5, 9));
      } else hopAway();
    } else if (wetZone) {
      // Low waterside singers （ヒメギス・クサキリ・ウスイロササキリ・
      // クマコオロギ） used to plain-hop inland; they now land
      // back on the damp bank.
      landOn(wetAnchor(() => anchorFor(insect.species), 2.5, 6.2));
    } else {
      hopAway();
    }
    const clampToPlay = () => {
      dest.x = THREE.MathUtils.clamp(dest.x, PLAY.x0 + 0.4, PLAY.x1 - 0.4);
      dest.z = THREE.MathUtils.clamp(dest.z, PLAY.z0 + 0.4, PLAY.z1 - 0.4);
    };
    clampToPlay();
    // Don't land inside the house; pushing out of it can cross the
    // play boundary again (the house sits near the southeast
    // corner), so clamp once more afterwards.
    const houseD = Math.hypot(dest.x - 19.5, dest.z - 21.5);
    if (houseD < 4.4) {
      dest.x = 19.5 + ((dest.x - 19.5) / (houseD || 1)) * 4.6;
      dest.z = 21.5 + ((dest.z - 21.5) / (houseD || 1)) * 4.6;
      clampToPlay();
    }
    insect.fleeFrom.copy(insect.pos);
    insect.fleeTo.copy(dest);
    insect.fleeT = 0;
    // Flight time scales with distance, so a longer flight reads
    // as flying, not teleporting: roughly 7-10 m/s by kind.
    const fleeDist = Math.hypot(dest.x - insect.pos.x, dest.z - insect.pos.z);
    insect.fleeDur = esc
      ? THREE.MathUtils.clamp(fleeDist / esc.fleeSpeed, 0.45, 2.2)
      : insect.species.perch >= 0.55
        ? THREE.MathUtils.clamp(fleeDist / 9, 0.6, 1.7)
        : THREE.MathUtils.clamp(fleeDist / 10, 0.5, 1.3);
    insect.state = "fleeing";
    insect.heading = Math.atan2(dest.x - insect.pos.x, dest.z - insect.pos.z);
    insect.fleeHeading = anchorHeading ?? insect.heading;
  }

  /**
   * Vertical offset that keeps a shrinking insect planted on its
   * surface in first person. The model origin sits at its feet.
   * Overhead, low singers sit at their nominal perch height so the
   * oversized model reads above the grass; at near-real size that
   * same feet height would float, so as the view blends to first
   * person the model settles onto surfaceY — the real contact
   * height of its anchor (ground, grass, hedge face, leaf, crop
   * top). Foliage perchers already sit at their surface height, so
   * their offset is ~0 in both views. Overhead (viewEase 0)
   * nothing moves.
   */
  /**
   * How high the insect sits above the local ground. The north
   * habitats climb the mountain slope, so net reach and the
   * "voice from above" hints must measure from the terrain under
   * the insect, not from sea level — a ground cricket at the top
   * of the slope is still at the player's feet.
   */
  private heightAboveGround(insect: Insect): number {
    return insect.perchY - terrainHeight(insect.pos.x, insect.pos.z);
  }

  private contactOffsetY(insect: Insect): number {
    return (insect.surfaceY - insect.perchY) * this.viewEase;
  }

  /**
   * One insect's song: pan / volume / muffling from where it sits
   * relative to the player. Shared by the regular update and by
   * the catch-card pause (updateAmbientVoices), which passes
   * CATCH_CARD_VOICE_SCALE so the song heard while reading the
   * card is the song of standing still in the field, turned down.
   * `announce` gates the "voice from above" hint, which should
   * not fire from behind the card.
   */
  private updateVoice(
    insect: Insect,
    dt: number,
    movingFast: boolean,
    announce: boolean,
    volumeScale = 1,
  ): void {
    if (!insect.voice) return;
    const sp = insect.species;
    const to = insect.pos.clone().sub(this.playerPos);
    const dist = Math.hypot(to.x, to.z);
    // The individual's staggered fade at the window edges
    // (v0.8.5) replaces the species-wide on/off switch for
    // the voice; an early singer can be faintly audible a
    // few game minutes before the nominal start, and a late
    // one trails off after the nominal end.
    const fade = this.songFade(insect);
    const singing =
      !this.indoor &&
      fade > 0.001 &&
      insect.state === "idle" &&
      dist < sp.voiceRange;
    if (
      announce &&
      singing &&
      fade > 0.35 &&
      this.heightAboveGround(insect) > SHAKE_PERCH &&
      dist < 10
    ) {
      this.announceRepeat(
        sp.bodyShape === "cicada" ? "voice-trunk" : "voice-above",
        sp.bodyShape === "cicada"
          ? "声は幹の高いところ。そっと寄ろう"
          : this.tool === "longnet"
            ? "声は木の上。長網なら届くかも"
            : "声は木の上。木を揺らして落とそう",
        40000,
      );
    }
    let volume = 0;
    let pan = 0;
    let cutoff = 16000;
    if (singing) {
      volume = voiceVolume(sp, dist) * fade;
      // Overhead, pan is screen-relative, deliberately NOT based
      // on the player character's facing: the camera always looks
      // north (-z), so an insect on the left of the screen sings
      // from the left ear whichever way the character turns. In
      // first-person look-around the basis becomes the head:
      // turning toward a voice centers it. lookBlend crossfades
      // the two bases during the camera flight. Front/back is
      // carried by volume and the lowpass cutoff below.
      const nx = to.x / (dist || 1);
      const nz = to.z / (dist || 1);
      const screenRight = nx;
      const screenFwd = -nz; // north is screen-up
      const headFwdX = Math.sin(this.lookYaw);
      const headFwdZ = Math.cos(this.lookYaw);
      // Right hand of the head: north-facing -> east.
      const headRight = nx * -headFwdZ + nz * headFwdX;
      const headFwd = nx * headFwdX + nz * headFwdZ;
      const b = this.lookBlend;
      const right = THREE.MathUtils.lerp(screenRight, headRight, b);
      const fwd = THREE.MathUtils.lerp(screenFwd, headFwd, b);
      pan = THREE.MathUtils.clamp(right * 0.92, -1, 1);
      if (fwd < 0) volume *= 0.78; // behind the listener
      cutoff = THREE.MathUtils.lerp(16000, 2600, Math.min(1, dist / sp.voiceRange));
      // Footsteps mask faint song: walking fast drowns distant
      // voices. Cicadas are exempt — nobody's footsteps mask a
      // cicada chorus, and the masking was exactly what made
      // distant cicadas vanish while walking around.
      if (movingFast && sp.bodyShape !== "cicada")
        volume *= dist > 7 ? 0.35 : 0.7;
      volume *= volumeScale;
    }
    insect.voice.update(pan, volume, cutoff, dt);
  }

  /**
   * Voices only, for the catch-card pause: the world is frozen
   * (clock, insects, player) but the surrounding song keeps
   * playing at its usual position, ducked to
   * CATCH_CARD_VOICE_SCALE, while the card is up. Standing still,
   * so no footstep masking. The caught insect's own voice was
   * already stopped at the catch. The voice envelope eases the
   * level down when the card opens and back up when it closes.
   */
  private updateAmbientVoices(dt: number): void {
    for (const insect of this.insects) {
      if (insect.state === "gone" || insect.state === "caught") continue;
      this.updateVoice(insect, dt, false, false, CATCH_CARD_VOICE_SCALE);
    }
    // The ambient bed ducks with the voices behind the card.
    this.updateAmbientSound(CATCH_CARD_VOICE_SCALE);
  }

  /**
   * The synthesized ambient bed (v0.8.6): wind, the river
   * (louder and panned toward the water as the player nears
   * the bank), and a directionless distant-insect haze, so a
   * singer falling silent no longer takes the whole soundscape
   * with it. Pan uses the same screen/head basis as the
   * insect voices. Indoors the mix itself drops and muffles;
   * the catch card passes its duck scale through.
   */
  private updateAmbientSound(scale = 1): void {
    const river = riverNearest(this.playerPos.x, this.playerPos.z);
    const dx = river.x - this.playerPos.x;
    const dz = river.z - this.playerPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;
    const headFwdX = Math.sin(this.lookYaw);
    const headFwdZ = Math.cos(this.lookYaw);
    const headRight = nx * -headFwdZ + nz * headFwdX;
    const right = THREE.MathUtils.lerp(nx, headRight, this.lookBlend);
    this.audio.updateAmbient(
      ambientMix({
        clockMin: this.clockMin,
        sunriseMin: sunriseMin(this.dayOfYear),
        sunsetMin: sunsetMin(this.dayOfYear),
        dayOfYear: this.dayOfYear,
        riverDist: river.dist,
        indoor: this.indoor,
        scale,
      }),
      THREE.MathUtils.clamp(right * 0.85, -1, 1),
    );
  }

  private updateInsects(dt: number): void {
    if (this.indoor) {
      // No insects indoors, and the walls keep the outside song
      // out: voices fade to silence, nothing reacts through walls.
      for (const insect of this.insects) {
        insect.voice?.update(0, 0, 16000, dt);
      }
      return;
    }
    const speed = this.playerSpeed();
    const movingFast = speed > 1.6;
    const movingAtAll = speed > 0.35;
    // Camera ground axes for stereo pan (camera looks north, -z)
    for (const insect of this.insects) {
      const sp = insect.species;
      if (this.debug) {
        // Fixed, always visible, always singing; same pan / volume /
        // cutoff formulas as normal play, minus footstep masking.
        const dx = insect.pos.x - this.playerPos.x; // + = screen right
        const dz = this.playerPos.z - insect.pos.z; // + = screen up (奥)
        const dist = Math.hypot(dx, dz);
        const pan = THREE.MathUtils.clamp((dx / (dist || 1)) * 0.92, -1, 1);
        let volume = voiceVolume(sp, dist);
        if (dz < 0) volume *= 0.78; // behind the listener (screen-down)
        const cutoff = THREE.MathUtils.lerp(
          16000,
          2600,
          Math.min(1, dist / sp.voiceRange),
        );
        insect.opacity = 1;
        setModelOpacity(insect.model, 1);
        insect.voice?.update(pan, volume, cutoff, dt);
        const now = performance.now();
        if (now - this.lastDebugEmit > 120) {
          this.lastDebugEmit = now;
          const lr =
            Math.abs(dx) < 0.05 ? "中央" : dx > 0 ? "右" : "左";
          const fb =
            Math.abs(dz) < 0.05 ? "真横" : dz > 0 ? "奥（画面上）" : "手前（画面下）";
          this.events.onDebugInfo(
            `距離 ${dist.toFixed(1)}m／左右 ${dx >= 0 ? "+" : ""}${dx.toFixed(1)}m（${lr}）／前後 ${dz >= 0 ? "+" : ""}${dz.toFixed(1)}m（${fb}）\n` +
              `pan ${pan >= 0 ? "+" : ""}${pan.toFixed(2)}／音量 ${Math.round(volume * 100)}%／こもり ${(cutoff / 1000).toFixed(1)}kHz／音声 ${this.audio.stateLabel}`,
          );
        }
        continue;
      }
      if (insect.state === "gone") {
        insect.respawnIn -= dt;
        if (insect.respawnIn <= 0) {
          this.placeInsect(insect);
          this.attachVoice(insect);
        }
        continue;
      }
      // In the net: updateCatchSequence owns the model right now.
      if (insect.state === "caught") continue;
      const to = insect.pos.clone().sub(this.playerPos);
      const dist = Math.hypot(to.x, to.z);
      const active = this.isActive(sp);
      // Cicadas are present (visible, catchable, reactive) even
      // when not singing; only the voice waits for the window.
      // Silent grasshoppers are present day and night (habitat by
      // day, resting on plants at night).
      const present = this.isPresent(sp);
      if (insect.fleeCooldown > 0) insect.fleeCooldown -= dt;

      if (insect.state === "fleeing") {
        insect.fleeT += dt / insect.fleeDur;
        const t = Math.min(1, insect.fleeT);
        insect.pos.lerpVectors(insect.fleeFrom, insect.fleeTo, t);
        const hop =
          Math.sin(t * Math.PI) *
          (sp.escape
            ? sp.escape.fleeHeight
            : sp.perch >= 0.9
              ? 0.7
              : 0.85);
        // トノサマバッタ zigzags in flight instead of going straight.
        const zigzag = sp.escape?.zigzag ?? 0;
        if (zigzag > 0) {
          const dx = insect.fleeTo.x - insect.fleeFrom.x;
          const dz = insect.fleeTo.z - insect.fleeFrom.z;
          const len = Math.hypot(dx, dz) || 1;
          const sway =
            Math.sin(t * Math.PI * 3) * zigzag * Math.sin(t * Math.PI);
          insect.pos.x += (-dz / len) * sway;
          insect.pos.z += (dx / len) * sway;
        }
        insect.perchY = insect.pos.y;
        // Blend the contact offset from the old surface to the
        // landing surface so touchdown has no vertical snap.
        const fleeOffset =
          (THREE.MathUtils.lerp(insect.surfaceY, insect.fleeSurfaceY, t) -
            insect.pos.y) *
          this.viewEase;
        insect.model.position.set(
          insect.pos.x,
          insect.pos.y + hop + fleeOffset,
          insect.pos.z,
        );
        insect.model.rotation.y = insect.heading;
        insect.model.rotation.x =
          insect.perchPitch +
          (-0.35 - insect.perchPitch) * Math.sin(t * Math.PI);
        if (t >= 1) {
          insect.model.rotation.x = insect.perchPitch;
          insect.heading = insect.fleeHeading;
          insect.model.rotation.y = insect.heading;
          // Land exactly where the flight aimed: a real perch
          // surface, or the ground after a plain hop.
          insect.perchY = insect.fleeTo.y;
          insect.pos.y = insect.fleeTo.y;
          insect.surfaceY = insect.fleeSurfaceY;
          if (insect.fleeSurfaceY === insect.fleeTo.y) {
            insect.homeY = insect.fleeTo.y;
            insect.homeSurfaceY = insect.fleeSurfaceY;
          }
          insect.model.position.y =
            insect.perchY + this.contactOffsetY(insect);
          if (sp.escape) {
            // Landed and in view — as long as the player keeps
            // watching it. Walk away and it settles back into
            // camouflage (see below); the dawn return lands hidden.
            insect.state = insect.landHidden ? "hidden" : "idle";
            insect.landHidden = false;
            insect.hideAmt = 0;
          } else if (sp.zone === "stone") {
            // Back under its new stone; silent for a while, then sings.
            insect.underStone = true;
            insect.state = "silent";
            insect.silentFor = 0;
            insect.resumeAfter = 3 + Math.random() * 3.5;
          } else {
            insect.state = "silent";
            insect.silentFor = 0;
            insect.resumeAfter = 3 + Math.random() * 3.5;
          }
          insect.fleeCooldown = 1.5;
        }
      } else {
        if (insect.state === "dropped") {
          insect.droppedFor += dt;
          if (insect.droppedFor < 18) {
            // Flutter down to the ground under the tree and stay
            // there, silent. (The old 0.85m "low branch" had no
            // branch geometry under it — it hovered beside the
            // trunk.)
            const groundY = terrainHeight(insect.pos.x, insect.pos.z);
            insect.perchY += (groundY + 0.12 - insect.perchY) * Math.min(1, dt * 3.2);
            insect.surfaceY += (groundY + 0.04 - insect.surfaceY) * Math.min(1, dt * 3.2);
          } else {
            // Nobody caught it: climb back to its perch and resume.
            insect.perchY +=
              (insect.homeY - insect.perchY) * Math.min(1, dt * 0.55);
            insect.surfaceY +=
              (insect.homeSurfaceY - insect.surfaceY) * Math.min(1, dt * 0.55);
            if (insect.homeY - insect.perchY < 0.08) {
              insect.perchY = insect.homeY;
              insect.surfaceY = insect.homeSurfaceY;
              insect.state = "silent";
              insect.silentFor = 0;
              insect.resumeAfter = 2 + Math.random() * 3;
            }
          }
          insect.pos.y = insect.perchY;
        }
        if (
          sp.id === "kumazemi" &&
          (insect.state === "idle" || insect.state === "silent")
        ) {
          // High on the trunk in the morning, down near the roots
          // by late morning — that is when the net can reach it.
          const baseY = terrainHeight(insect.pos.x, insect.pos.z);
          const lowY =
            baseY + 0.6 + Math.max(0, insect.homeY - baseY - 1.8) * 0.4;
          const k = THREE.MathUtils.clamp((this.clockMin - 510) / 120, 0, 1);
          const targetY = THREE.MathUtils.lerp(insect.homeY, lowY, k);
          insect.perchY += (targetY - insect.perchY) * Math.min(1, dt * 0.25);
          insect.surfaceY = insect.perchY;
        }
        let bolted = false;
        if (insect.state === "exposed") {
          insect.exposedFor += dt;
          if (insect.exposedFor > 14) {
            // Nobody caught it: bolt for another stone.
            this.startFlee(insect);
            bolted = true;
          }
        }
        // Dusk/dawn habitat move for the silent grasshoppers:
        // after dark they climb onto plants to rest; at dawn they
        // return to their daytime habitat and settle hidden. The
        // stagger keeps the whole cast from hopping at once.
        if (
          sp.escape?.nightRest &&
          (insect.state === "idle" || insect.state === "hidden") &&
          insect.fleeCooldown <= 0
        ) {
          const wantNight = !active;
          if (wantNight !== insect.nightRest) {
            insect.transitionTimer -= dt;
            if (insect.transitionTimer <= 0) {
              insect.nightRest = wantNight;
              insect.transitionTimer = Math.random() * 4;
              this.startFlee(insect, {
                anchor: wantNight
                  ? nightAnchorFor(sp)
                  : anchorFor(sp),
                silent: true,
                landHidden: !wantNight,
              });
              bolted = true;
            }
          } else {
            insect.transitionTimer = Math.random() * 4;
          }
        }
        // コバネイナゴ hides around its stem: as the player closes
        // in it shifts to the far side of the leaf/stem.
        if (sp.id === "kobane" && !insect.nightRest && present) {
          const hiding =
            (insect.state === "hidden" || insect.state === "idle") &&
            dist < 2.8 &&
            dist > 0.9;
          insect.hideAmt +=
            ((hiding ? 1 : 0) - insect.hideAmt) * Math.min(1, dt * 3.5);
          if (hiding && dist < 2.2) {
            this.announce(
              "kobane-hide",
              "茎の裏に回って隠れた",
            );
          }
        } else if (insect.hideAmt > 0) {
          insect.hideAmt = Math.max(0, insect.hideAmt - dt * 3);
        }
        // Flee / flush triggers
        let fleeNow = false;
        if (present && insect.fleeCooldown <= 0 && !bolted) {
          if (sp.escape && insect.nightRest) {
            // Resting on a plant at night: much tamer. The headlamp
            // finds it, and only a close approach flushes it.
            fleeNow =
              (movingFast && dist < Math.min(1.4, sp.escape.flushFast * 0.45)) ||
              (movingAtAll && dist < Math.max(0.55, sp.escape.flushSlow * 0.65)) ||
              dist < 0.45;
          } else if (sp.escape && insect.state === "hidden") {
            // Settled in its habitat: walking past flushes it into
            // view at the species' wariness distance. Sneaking
            // keeps it settled until much closer.
            fleeNow =
              (movingFast && dist < sp.escape.flushFast) ||
              (movingAtAll && dist < sp.escape.flushSlow) ||
              dist < 0.5;
          } else if (sp.escape) {
            // Landed and watched: still wary, a normal stride
            // flushes it again; a careful sneak closes to net range.
            fleeNow =
              (movingFast && dist < sp.escape.flushFast * 1.12) ||
              (movingAtAll && dist < sp.escape.flushSlow * 0.9) ||
              dist < 0.5;
          } else if (insect.underStone) {
            fleeNow = false;
          } else if (sp.bodyShape === "cicada") {
            // A cicada on a trunk keeps singing while you merely
            // draw near; only a quite close approach flushes it
            // off to another tree (alertRadius/fleeRadius are
            // roughly half the Orthoptera values). A fast approach
            // flushes it sooner than a careful sneak.
            // ツクツクボウシ's fleeRadius is the widest, ニイニイ
            // ゼミ's the narrowest.
            fleeNow =
              (dist < sp.fleeRadius && movingFast) ||
              (dist < sp.fleeRadius * 0.55 && movingAtAll) ||
              dist < 0.55;
          } else {
            fleeNow = (dist < sp.fleeRadius && movingFast) || dist < 0.5;
          }
        }
        if (fleeNow && !bolted) {
          this.startFlee(insect);
        } else if (
          sp.escape &&
          !insect.nightRest &&
          insect.state === "idle" &&
          dist > sp.escape.watchDist
        ) {
          // Nobody is watching it any more: back into camouflage.
          // ヒシバッタ is lost almost as soon as you look away.
          insect.state = "hidden";
        } else if (sp.audioUrl) {
          // Singing / silence state machine. Cicadas keep singing
          // however close you get — only a too-close approach
          // flushes them (see flee triggers above). Orthoptera
          // still fall silent when you blunder toward them.
          if (insect.state === "idle") {
            if (
              present &&
              sp.bodyShape !== "cicada" &&
              dist < sp.alertRadius &&
              movingFast
            ) {
              insect.state = "silent";
              insect.silentFor = 0;
              insect.resumeAfter = 2.2 + Math.random() * 2.6;
            }
          } else if (insect.state === "silent") {
            const calm = !movingFast || dist > sp.alertRadius + 1.6;
            if (calm) {
              insect.silentFor += dt;
              if (insect.silentFor >= insect.resumeAfter) {
                insect.state = "idle";
                insect.silentFor = 0;
              }
            } else {
              insect.silentFor = 0;
            }
          }
        } else if (insect.state === "silent") {
          insect.state = "idle";
        }
        // Occasional small turn so revealed insects feel alive.
        // Trunk cicadas stay head-up facing outward.
        if (insect.state !== "hidden" && sp.zone !== "trunk") {
          insect.turnTimer -= dt;
          if (insect.turnTimer <= 0) {
            insect.turnTimer = 3 + Math.random() * 6;
            insect.heading += (Math.random() - 0.5) * 0.9;
          }
        }
        insect.pos.y = insect.perchY;
        // コバネイナゴ's body shifts around its stem away from the
        // player while hiding (the anchor stays put).
        let hideX = 0;
        let hideZ = 0;
        if (insect.hideAmt > 0.01 && dist > 0.01) {
          hideX = ((insect.pos.x - this.playerPos.x) / dist) * 0.38 * insect.hideAmt;
          hideZ = ((insect.pos.z - this.playerPos.z) / dist) * 0.38 * insect.hideAmt;
        }
        insect.model.position.set(
          insect.pos.x + hideX,
          insect.perchY + this.contactOffsetY(insect),
          insect.pos.z + hideZ,
        );
        if (insect.paired && present && dist < 2.6 && insect.opacity > 0.4) {
          this.announce(
            "onbu-pair",
            "おんぶ姿だ。上がオス、下がメス",
          );
        }
        insect.model.rotation.y +=
          (insect.heading - insect.model.rotation.y) * Math.min(1, dt * 3);
        insect.model.rotation.x = insect.perchPitch;
      }

      // Reveal fade. Singing species stay invisible until quite close,
      // then emerge gradually from the grass/bush as you close in — from
      // any distance the voice is the only clue, never a visible marker.
      // A silent cicada follows the same close-range rule: no voice to
      // find it by, but the body on the trunk shows once you are near.
      let revealTarget = 0;
      if (present) {
        if (insect.underStone) {
          revealTarget = 0;
        } else if (
          insect.state === "fleeing" ||
          insect.state === "dropped" ||
          insect.state === "exposed"
        ) {
          revealTarget =
            dist < Math.max(9, (sp.escape?.fleeMax ?? 0) + 3) ? 1 : 0;
        } else if (sp.escape) {
          if (insect.nightRest) {
            // Resting on a plant: the headlamp picks it out from a
            // few meters, fully visible at net range.
            revealTarget = THREE.MathUtils.clamp((5.2 - dist) / 3, 0, 1);
          } else if (insect.state === "idle") {
            // Flushed and landed: visible while watched. A hiding
            // コバネイナゴ fades behind its stem unless very close.
            revealTarget = dist < sp.escape.watchDist ? 1 : 0;
            if (insect.hideAmt > 0 && dist > 1.2) {
              revealTarget *= 1 - 0.78 * insect.hideAmt;
            }
          } else if (insect.state === "hidden") {
            // Only a careful, slow look at close range picks out
            // the camouflaged shape; walking past flushes it.
            // イボバッタ and ヒシバッタ give almost no warning.
            const careful = this.sneaking || speed < 0.35;
            revealTarget = careful
              ? THREE.MathUtils.clamp(
                  (sp.escape.revealDist - dist) /
                    Math.max(0.45, sp.escape.revealDist * 0.55),
                  0,
                  1,
                ) * 0.9
              : 0;
            if (insect.hideAmt > 0 && dist > 1.2) {
              revealTarget *= 1 - 0.78 * insect.hideAmt;
            }
          }
        } else {
          // Inside the 藪 the foliage hides the singer until the
          // player is almost on top of it: the voice is the clue
          // (v0.8.3). Flushed insects above stay visible.
          const revealRadius = inBushThicket(insect.pos.x, insect.pos.z)
            ? Math.min(sp.revealRadius, 1.55)
            : sp.revealRadius;
          revealTarget = THREE.MathUtils.clamp(
            (revealRadius - dist) / Math.max(0.6, revealRadius - 1.45),
            0,
            1,
          );
        }
      }
      const fadeRate = insect.state === "fleeing" ? 12 : 4.5;
      insect.opacity += (revealTarget - insect.opacity) * Math.min(1, dt * fadeRate);
      setModelOpacity(insect.model, insect.opacity);
      this.updateVoice(insect, dt, movingFast, true);
    }
  }

  private updateCamera(dt: number): void {
    const aspect = this.camera.aspect || 1;
    const portrait = aspect < 0.85;
    // Letterbox strip: landscape in a browser, where the browser and
    // host bars leave only a low, very wide band (aspect past ~2.6;
    // the strip in the field is around 4.6). Capping the horizontal
    // angle alone still left the player tiny there, so past that
    // aspect the whole overhead rig also moves closer, easing in
    // with the aspect.
    const letterboxRaw = THREE.MathUtils.clamp((aspect - 2.6) / 2, 0, 1);
    const letterbox = letterboxRaw * letterboxRaw * (3 - 2 * letterboxRaw);
    // Ordinary landscape (a phone on its side, aspect ~1.9-2.2)
    // also pushes in: at the old rig distance the player was
    // small, the grass read as dots and the ground as a flat
    // sheet. The push-in eases in from aspect 1.15 to 1.9 and
    // tops out at 0.76 (player roughly 1.3x taller). Taking the
    // min with the letterbox scale keeps the strip's end point
    // (0.72 at aspect ~4.6) exactly as before, so the two
    // adjustments compose instead of stacking. Portrait keeps
    // scale 1, and indoors keeps the old framing at every
    // aspect (the room already fills the frame there).
    const landscapeRaw = THREE.MathUtils.clamp((aspect - 1.15) / 0.75, 0, 1);
    const landscapeT = landscapeRaw * landscapeRaw * (3 - 2 * landscapeRaw);
    const letterboxScale = THREE.MathUtils.lerp(1, 0.72, letterbox);
    const distanceScale = this.indoor
      ? letterboxScale
      : Math.min(letterboxScale, THREE.MathUtils.lerp(1, 0.76, landscapeT));
    // Push in a little during the catch action so the net fills the frame.
    this.catchZoom +=
      ((this.catchSeq ? 1 : 0) - this.catchZoom) * Math.min(1, dt * 3.2);
    const zoomScale = 1 - this.catchZoom * 0.3;
    // Indoors the overhead rig moves in close so the small room
    // fills the frame instead of sitting tiny in the satoyama.
    const indoorScale = this.indoor ? 0.42 : 1;
    const height =
      (portrait ? 20 : 17.5) * zoomScale * distanceScale * indoorScale;
    const back =
      (portrait ? 16 : 13.5) * zoomScale * distanceScale * indoorScale;
    // Title screen (v0.8.2): a fixed scenic rig instead of the
    // gameplay rig centred on the player. From south-west of the
    // house looking north-east, so the house and the player on
    // the doorstep sit in the near left, the east meadow fills
    // the middle and the second crop field (the v0.8.0 eastward
    // expansion) closes the right — the old title framed the
    // pre-expansion start spot by the south river, with neither
    // the house nor any of the new ground in shot. Portrait
    // pulls further back: at the gameplay distance its narrow
    // horizontal angle would crop the house or the field out.
    const overheadPos = this.running
      ? new THREE.Vector3(
          this.playerPos.x,
          this.playerPos.y + height,
          this.playerPos.z + back,
        )
      : portrait
        ? new THREE.Vector3(19, 37, 45)
        : new THREE.Vector3(18, 27, 36);
    const overheadLook = this.running
      ? new THREE.Vector3(
          this.playerPos.x,
          this.playerPos.y + 0.6 + this.catchZoom * 0.55,
          this.playerPos.z - 1.6 * distanceScale,
        )
      : portrait
        ? new THREE.Vector3(27, 0.6, 15)
        : new THREE.Vector3(29, 0.6, 10);

    // First-person view: fly the camera down to the player's eyes
    // (and back up on exit) over ~0.7s. Once the camera is inside
    // the head the body hides but the net arm stays, so the swing
    // and the catch inspection play out in front of the eyes.
    const blendTarget = this.lookMode ? 1 : 0;
    if (dt >= 1) {
      this.lookBlend = blendTarget;
    } else if (this.lookBlend !== blendTarget) {
      const step = dt / 0.7;
      this.lookBlend =
        blendTarget > this.lookBlend
          ? Math.min(blendTarget, this.lookBlend + step)
          : Math.max(blendTarget, this.lookBlend - step);
    }
    const b = this.lookBlend;
    const ease = b * b * (3 - 2 * b);
    this.viewEase = ease;
    // Fade the house while it stands between the overhead camera
    // (south of the player) and the player: on the house's north
    // side, near enough that the roof crosses the sight line. At
    // eye level the house is scenery again and stays solid.
    const houseBlocks =
      b < 0.5 &&
      (this.indoor ||
        (this.playerPos.z < HOUSE.cz &&
          this.playerPos.z > 9 &&
          this.playerPos.x > HOUSE.cx - HOUSE.hx &&
          this.playerPos.x < HOUSE.cx + HOUSE.hx));
    const houseTarget = houseBlocks ? 0.18 : 1;
    this.houseOpacity =
      dt >= 1
        ? houseTarget
        : this.houseOpacity +
          (houseTarget - this.houseOpacity) * Math.min(1, dt * 5);
    if (Math.abs(this.houseOpacity - houseTarget) < 0.01) {
      this.houseOpacity = houseTarget;
    }
    for (const mat of this.world.houseMats) {
      const translucent = this.houseOpacity < 0.99;
      if (mat.transparent !== translucent) {
        mat.transparent = translucent;
        mat.depthWrite = !translucent;
        mat.needsUpdate = true;
      }
      mat.opacity = this.houseOpacity;
    }
    for (const part of this.player.bodyParts) part.visible = b < 0.6;
    // Insects are drawn oversized overhead so they read from above;
    // at eye level that is monster-sized, so they shrink toward a
    // near-real size (about 3x the individual's body length, still
    // findable in the grass) as the camera descends, and grow back
    // on the way up. The model origin sits at its feet, so scaling
    // is anchored at the feet, not the body center; contactOffsetY
    // additionally settles low perchers onto the ground/grass as
    // they shrink, so the small body does not float at the height
    // the giant overhead body used to occupy.
    for (const insect of this.insects) {
      const fpScale = THREE.MathUtils.clamp(
        ((insect.sizeMm / 1000) * 3) / insect.species.modelLength,
        0.1,
        0.3,
      );
      const s = THREE.MathUtils.lerp(1, fpScale, ease);
      insect.model.scale.set(s, s, s);
    }
    // Wider FOV at eye level so the thicket surrounds the player.
    // On the letterbox strip a fixed vertical FOV stretches the
    // horizontal angle past 120 degrees: the whole satoyama spreads
    // sideways and everything shrinks vertically. Cap the horizontal
    // angle instead, narrowing the vertical FOV (zooming in) as the
    // aspect grows. The cap itself also tightens across the strip
    // range (88 -> 74 degrees overhead, 120 -> 104 at eye level),
    // which together with the closer rig above makes the player
    // roughly 1.8x taller on screen at strip aspects than the
    // angle cap alone did. Portrait and ordinary landscape aspects
    // keep the original angles.
    const cappedFov = (base: number, maxHorizontal: number, floor: number) =>
      Math.max(
        floor,
        Math.min(
          base,
          THREE.MathUtils.radToDeg(
            2 *
              Math.atan(
                Math.tan(THREE.MathUtils.degToRad(maxHorizontal / 2)) / aspect,
              ),
          ),
        ),
      );
    const overheadFov = cappedFov(
      42,
      THREE.MathUtils.lerp(88, 74, letterbox),
      12,
    );
    const eyeFov = portrait
      ? 74
      : cappedFov(66, THREE.MathUtils.lerp(120, 104, letterbox), 24);
    const fov = THREE.MathUtils.lerp(overheadFov, eyeFov, ease);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (b <= 0) {
      if (dt >= 1) {
        this.camera.position.copy(overheadPos);
      } else {
        this.camera.position.lerp(overheadPos, Math.min(1, dt * 4.5));
      }
      this.camera.lookAt(overheadLook);
      return;
    }
    // Sneaking crouches, and the eyes go down with the body.
    const eye = new THREE.Vector3(
      this.playerPos.x,
      this.playerPos.y + 1.45 - 0.28 * this.crouchAmt,
      this.playerPos.z,
    );
    const lookDir = new THREE.Vector3(
      Math.sin(this.lookYaw) * Math.cos(this.lookPitch),
      Math.sin(this.lookPitch),
      Math.cos(this.lookYaw) * Math.cos(this.lookPitch),
    );
    const eyeLook = eye.clone().addScaledVector(lookDir, 10);
    this.camera.position.copy(overheadPos).lerp(eye, ease);
    this.camera.lookAt(overheadLook.clone().lerp(eyeLook, ease));
  }
}
