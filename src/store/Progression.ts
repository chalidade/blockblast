/**
 * Pure retention/meta-progression rules (no I/O) — daily streak and the
 * post-game "distance to goal" bar. Kept pure so they are unit-tested.
 */
import { SCORE_MILESTONES } from '../config';
import type { ThemeId } from '../game/Themes';
import { daysBetween } from './PlayerStore';

export type StreakReward = { kind: 'tokens'; amount: number } | { kind: 'theme' } | { kind: 'none' };

/** Day 1, 3, 5 → tokens; Day 7 → a free theme. */
export const STREAK_REWARDS: Record<number, StreakReward> = {
  1: { kind: 'tokens', amount: 1 },
  2: { kind: 'none' },
  3: { kind: 'tokens', amount: 2 },
  4: { kind: 'none' },
  5: { kind: 'tokens', amount: 3 },
  6: { kind: 'none' },
  7: { kind: 'theme' },
};

export interface StreakUpdate {
  isNewDay: boolean;
  streak: number;
  reward: StreakReward;
}

/** Called on every launch/resume. Consecutive days advance 1→7 then loop; a missed day resets to 1. */
export function advanceStreak(lastLoginDate: string, currentStreak: number, today: string): StreakUpdate {
  if (lastLoginDate === today) {
    return { isNewDay: false, streak: Math.max(1, currentStreak), reward: STREAK_REWARDS[Math.max(1, currentStreak)] };
  }
  const diff = daysBetween(lastLoginDate, today);
  const streak = diff === 1 ? (currentStreak % 7) + 1 : 1;
  return { isNewDay: true, streak, reward: STREAK_REWARDS[streak] };
}

/** Which theme the Day-7 reward unlocks (null → give tokens instead). */
export function day7Theme(unlocked: ThemeId[]): ThemeId | null {
  const order: ThemeId[] = ['wood', 'candy', 'gold'];
  return order.find((t) => !unlocked.includes(t)) ?? null;
}

export interface GoalProgress {
  headline: string;
  sub: string;
  pct: number; // 0..1
  isNewBest: boolean;
}

export function nextMilestone(score: number): number {
  return SCORE_MILESTONES.find((m) => m > score) ?? Math.ceil((score + 1) / 50000) * 50000;
}

/** Builds the "Only 140 pts away from your High Score!" bar shown on game over. */
export function computeGoalProgress(score: number, bestBeforeRun: number): GoalProgress {
  if (bestBeforeRun > 0 && score > bestBeforeRun) {
    const m = nextMilestone(score);
    return {
      headline: 'New personal best!',
      sub: `Next milestone: ${m.toLocaleString()} (${(m - score).toLocaleString()} pts to go)`,
      pct: Math.min(1, score / m),
      isNewBest: true,
    };
  }
  if (bestBeforeRun > 0 && score < bestBeforeRun) {
    const gap = bestBeforeRun - score;
    return {
      headline: `Only ${gap.toLocaleString()} pts away from your High Score!`,
      sub: `Best: ${bestBeforeRun.toLocaleString()}`,
      pct: Math.min(1, score / bestBeforeRun),
      isNewBest: false,
    };
  }
  const m = nextMilestone(score);
  return {
    headline: score === bestBeforeRun && score > 0 ? 'You tied your High Score!' : `${(m - score).toLocaleString()} pts to the ${m.toLocaleString()} milestone!`,
    sub: 'Every line clear builds your combo multiplier',
    pct: Math.min(1, score / m),
    isNewBest: bestBeforeRun === 0 && score > 0,
  };
}
