export type FocusEffectKind =
  | 'start'
  | 'pause'
  | 'resume'
  | 'lap'
  | 'finish'
  | 'complete'
  | 'reset'
  | 'break'
  | 'owl_tap'
  | 'clock_tap';

export interface FocusEffectEvent {
  id: number;
  kind: FocusEffectKind;
}

export type OwlReactionMode = 'celebrate' | 'hoot' | 'nod' | 'curious' | 'rest';
export type SparkleOrigin = 'clock' | 'owl' | 'both';

export interface EffectVisualSpec {
  durationSec: number;
  owlAction: OwlReactionMode;
  clockBounceY: number;
  clockTiltX: number;
  crownPunch: number;
  pusherPunch: number;
  ringPulse: boolean;
  ringColorHex: number;
  sparkleCount: number;
  sparkleOrigin: SparkleOrigin;
  reactionLabel: string;
}

export const FOCUS_EFFECT_SPECS: Record<FocusEffectKind, EffectVisualSpec> = {
  start: {
    durationSec: 1.35,
    owlAction: 'nod',
    clockBounceY: 0.06,
    clockTiltX: -0.05,
    crownPunch: 0.07,
    pusherPunch: 0,
    ringPulse: true,
    ringColorHex: 0xe07a52,
    sparkleCount: 10,
    sparkleOrigin: 'clock',
    reactionLabel: 'Odak başladı!',
  },
  resume: {
    durationSec: 1.1,
    owlAction: 'nod',
    clockBounceY: 0.05,
    clockTiltX: -0.04,
    crownPunch: 0.06,
    pusherPunch: 0,
    ringPulse: true,
    ringColorHex: 0x52b788,
    sparkleCount: 8,
    sparkleOrigin: 'clock',
    reactionLabel: 'Devam ediyoruz!',
  },
  pause: {
    durationSec: 1.0,
    owlAction: 'curious',
    clockBounceY: 0.03,
    clockTiltX: 0.045,
    crownPunch: -0.04,
    pusherPunch: 0,
    ringPulse: false,
    ringColorHex: 0xd4b072,
    sparkleCount: 0,
    sparkleOrigin: 'clock',
    reactionLabel: 'Kısa bir duraklama',
  },
  lap: {
    durationSec: 1.2,
    owlAction: 'nod',
    clockBounceY: 0.045,
    clockTiltX: -0.03,
    crownPunch: 0,
    pusherPunch: 0.065,
    ringPulse: true,
    ringColorHex: 0xd4b072,
    sparkleCount: 10,
    sparkleOrigin: 'clock',
    reactionLabel: 'Tur kaydedildi!',
  },
  finish: {
    durationSec: 2.2,
    owlAction: 'celebrate',
    clockBounceY: 0.09,
    clockTiltX: -0.06,
    crownPunch: 0.05,
    pusherPunch: 0.05,
    ringPulse: true,
    ringColorHex: 0xe8b85a,
    sparkleCount: 24,
    sparkleOrigin: 'both',
    reactionLabel: 'Harika oturum kaydedildi!',
  },
  complete: {
    durationSec: 2.5,
    owlAction: 'celebrate',
    clockBounceY: 0.1,
    clockTiltX: -0.07,
    crownPunch: 0.06,
    pusherPunch: 0.06,
    ringPulse: true,
    ringColorHex: 0xe8b85a,
    sparkleCount: 26,
    sparkleOrigin: 'both',
    reactionLabel: 'Süre doldu! Tebrikler!',
  },
  reset: {
    durationSec: 0.95,
    owlAction: 'curious',
    clockBounceY: 0.025,
    clockTiltX: 0.06,
    crownPunch: -0.05,
    pusherPunch: 0.04,
    ringPulse: false,
    ringColorHex: 0xa69b8d,
    sparkleCount: 0,
    sparkleOrigin: 'clock',
    reactionLabel: 'Sayaç sıfırlandı',
  },
  break: {
    durationSec: 1.6,
    owlAction: 'rest',
    clockBounceY: 0.04,
    clockTiltX: 0.03,
    crownPunch: 0.03,
    pusherPunch: 0,
    ringPulse: true,
    ringColorHex: 0x52b788,
    sparkleCount: 12,
    sparkleOrigin: 'both',
    reactionLabel: 'Mola vakti, dinlen!',
  },
  owl_tap: {
    durationSec: 1.8,
    owlAction: 'hoot',
    clockBounceY: 0,
    clockTiltX: 0,
    crownPunch: 0,
    pusherPunch: 0,
    ringPulse: false,
    ringColorHex: 0xe8b85a,
    sparkleCount: 16,
    sparkleOrigin: 'owl',
    reactionLabel: 'Huu-huu! Yanındayım!',
  },
  clock_tap: {
    durationSec: 1.1,
    owlAction: 'nod',
    clockBounceY: 0.065,
    clockTiltX: -0.05,
    crownPunch: 0.055,
    pusherPunch: 0.05,
    ringPulse: true,
    ringColorHex: 0xd4b072,
    sparkleCount: 10,
    sparkleOrigin: 'clock',
    reactionLabel: 'Tık! Saat hazır!',
  },
};

export function getFocusEffectSpec(kind: FocusEffectKind): EffectVisualSpec {
  return FOCUS_EFFECT_SPECS[kind];
}

export function shouldTriggerCelebrationMood(kind: FocusEffectKind): boolean {
  return kind === 'finish' || kind === 'complete' || kind === 'owl_tap';
}
