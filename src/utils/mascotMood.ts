export type MascotMood = 'idle' | 'focused' | 'resting' | 'celebrating';

export interface MascotMoodInput {
  isRunning: boolean;
  isBreak: boolean;
  celebrationRemainingSec: number;
}

/**
 * Pure state machine deciding the 3D Study Owl mascot's current behavioral mood.
 */
export function resolveMascotMood(input: MascotMoodInput): MascotMood {
  if (input.celebrationRemainingSec > 0) return 'celebrating';
  if (input.isRunning && input.isBreak) return 'resting';
  if (input.isRunning) return 'focused';
  return 'idle';
}

export function getMascotMoodLabel(mood: MascotMood): string {
  switch (mood) {
    case 'celebrating':
      return 'Harika gidiyorsun!';
    case 'focused':
      return 'Odakta seninle';
    case 'resting':
      return 'Mola zamanı';
    case 'idle':
    default:
      return 'Çalışmaya hazır';
  }
}
