import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'web', isNativePlatform: () => false },
  registerPlugin: () => ({}),
  WebPlugin: class {},
}));

import { Board, ComboTracker, lineClearScore } from '../game/Board';
import { PieceBag, POLYOMINO_LIBRARY, rotateCW } from '../game/Pieces';
import { advanceStreak, computeGoalProgress, day7Theme } from '../store/Progression';
import { daysBetween } from '../store/PlayerStore';

describe('Board', () => {
  it('detects a completed row and column and clears the union once', () => {
    const b = new Board();
    for (let c = 0; c < 8; c++) b.grid[3][c] = 0;
    for (let r = 0; r < 8; r++) b.grid[r][5] = 1;
    const lines = Board.findCompletedLines(b.grid);
    expect(lines.fullRows).toEqual([3]);
    expect(lines.fullCols).toEqual([5]);
    const cleared = b.clearLines(lines, 0);
    expect(cleared.length).toBe(15); // 8 + 8 - 1 shared cell
    expect(b.filledCount()).toBe(0);
  });

  it('predicts clears without mutating the board', () => {
    const b = new Board();
    for (let c = 0; c < 7; c++) b.grid[0][c] = 2;
    const pred = b.predictClears([[1]], 0, 7, 3);
    expect(pred.fullRows).toEqual([0]);
    expect(b.grid[0][7]).toBeNull();
  });

  it('rejects out-of-bounds and overlapping placements', () => {
    const b = new Board();
    expect(b.canPlaceAt([[1, 1, 1]], 0, 6)).toBe(false);
    b.grid[2][2] = 0;
    expect(b.canPlaceAt([[1, 1], [1, 1]], 1, 1)).toBe(false);
    expect(b.canPlaceAt([[1, 0], [0, 1]], 1, 2)).toBe(true); // diagonal skips the filled cell
  });

  it('finds the densest 3x3 area', () => {
    const b = new Board();
    for (let r = 5; r <= 7; r++) for (let c = 0; c <= 2; c++) b.grid[r][c] = 1;
    const d = b.findDensest3x3();
    expect(d).toMatchObject({ r: 6, c: 1, count: 9 });
  });

  it('clearArea respects board edges', () => {
    const b = new Board();
    b.grid[0][0] = 1;
    b.grid[0][1] = 1;
    expect(b.clearArea(-1, -1, 1, 1).length).toBe(2);
  });
});

describe('Combo tracker', () => {
  it('builds combo on consecutive clears and resets after 3 misses', () => {
    const c = new ComboTracker();
    expect(c.registerClear()).toBe(2);
    expect(c.registerClear()).toBe(3);
    c.registerMiss();
    c.registerMiss();
    expect(c.combo).toBe(3);
    c.registerMiss();
    expect(c.combo).toBe(1);
    expect(c.maxCombo).toBe(3);
  });

  it('multiplies multi-line bonus by combo', () => {
    expect(lineClearScore(1, 2)).toBe(200);
    expect(lineClearScore(3, 4)).toBe(2400);
    expect(lineClearScore(9, 1)).toBe(2200);
  });
});

describe('Pieces', () => {
  it('rotates 90° clockwise', () => {
    expect(rotateCW([[1, 1, 1], [1, 0, 0]])).toEqual([[1, 1], [0, 1], [0, 1]]);
  });

  it('bag deals every shape within two bag cycles', () => {
    const bag = new PieceBag();
    const seen = new Set<string>();
    const total = POLYOMINO_LIBRARY.reduce((n, e) => n + Math.max(1, Math.round(e.weight * 2)), 0);
    for (let i = 0; i < total; i++) seen.add(JSON.stringify(bag.nextShape()));
    expect(seen.size).toBe(POLYOMINO_LIBRARY.length);
  });

  it('nextShapeWhere finds a fitting piece', () => {
    const bag = new PieceBag();
    const s = bag.nextShapeWhere((sh) => sh.length === 1 && sh[0].length === 1);
    expect(s).toEqual([[1]]);
  });
});

describe('Interstitial rules', async () => {
  const { AdServiceImpl } = await import('../services/AdService');
  it('never on the first game, every 2nd game, with 90s cooldown, never for VIP', () => {
    expect(AdServiceImpl.shouldShowInterstitial(false, 1, 1e9)).toBe(false);
    expect(AdServiceImpl.shouldShowInterstitial(false, 2, 1e9)).toBe(true);
    expect(AdServiceImpl.shouldShowInterstitial(false, 3, 1e9)).toBe(false);
    expect(AdServiceImpl.shouldShowInterstitial(false, 4, 89_000)).toBe(false);
    expect(AdServiceImpl.shouldShowInterstitial(true, 4, 1e9)).toBe(false);
  });
});

describe('IAP ownership', async () => {
  const { PurchaseServiceImpl } = await import('../services/PurchaseService');
  it('derives VIP from entitlement or product id', () => {
    const none = { entitlements: { all: {}, active: {} }, allPurchasedProductIdentifiers: [] };
    expect(PurchaseServiceImpl.ownershipFrom(none as never)).toEqual({ removeAds: false, starterPack: false });
    const byProduct = { ...none, allPurchasedProductIdentifiers: ['remove_ads_forever', 'starter_pack_neon'] };
    expect(PurchaseServiceImpl.ownershipFrom(byProduct as never)).toEqual({ removeAds: true, starterPack: true });
    const byEnt = { ...none, entitlements: { all: {}, active: { vip: {} } } };
    expect(PurchaseServiceImpl.ownershipFrom(byEnt as never).removeAds).toBe(true);
  });
});

describe('Daily streak', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('', '2027-01-01')).toBe(Infinity);
  });

  it('advances, loops after day 7, and resets after a missed day', () => {
    expect(advanceStreak('', 0, '2026-12-04')).toMatchObject({ isNewDay: true, streak: 1 });
    expect(advanceStreak('2026-12-03', 2, '2026-12-04')).toMatchObject({ streak: 3, reward: { kind: 'tokens', amount: 2 } });
    expect(advanceStreak('2026-12-03', 6, '2026-12-04').reward).toEqual({ kind: 'theme' });
    expect(advanceStreak('2026-12-03', 7, '2026-12-04').streak).toBe(1);
    expect(advanceStreak('2026-12-01', 5, '2026-12-04').streak).toBe(1);
    expect(advanceStreak('2026-12-04', 5, '2026-12-04').isNewDay).toBe(false);
  });

  it('day 7 grants the first locked theme', () => {
    expect(day7Theme(['cyber'])).toBe('wood');
    expect(day7Theme(['cyber', 'wood', 'candy', 'gold'])).toBeNull();
  });
});

describe('Post-game goal bar', () => {
  it('shows distance to personal best', () => {
    const g = computeGoalProgress(860, 1000);
    expect(g.headline).toBe('Only 140 pts away from your High Score!');
    expect(g.pct).toBeCloseTo(0.86);
  });
  it('celebrates a new best', () => {
    expect(computeGoalProgress(1200, 1000).isNewBest).toBe(true);
  });
});
