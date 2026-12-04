/**
 * Board themes. Every block stores a palette index (0..5), so switching theme
 * instantly re-skins the board, dock and particles without touching game state.
 */

export type ThemeId = 'cyber' | 'wood' | 'candy' | 'gold';
export type BlockStyle = 'jewel' | 'wood' | 'candy' | 'gold';

export interface JewelColor {
  base: string;
  light: string;
  dark: string;
}

export interface Theme {
  id: ThemeId;
  name: string;
  tagline: string;
  blockStyle: BlockStyle;
  background: string;
  frameFill: string;
  frameStroke: string;
  slotA: string;
  slotB: string;
  dockFill: string;
  dockStroke: string;
  divider: string;
  textStroke: string;
  previewOutline: string;
  palette: JewelColor[];
}

export const THEMES: Record<ThemeId, Theme> = {
  cyber: {
    id: 'cyber',
    name: 'Cyber Neon',
    tagline: 'The original jewel-tone glow',
    blockStyle: 'jewel',
    background: '#070b14',
    frameFill: '#0f172a',
    frameStroke: '#1e293b',
    slotA: '#111a2e',
    slotB: '#0d1526',
    dockFill: 'transparent',
    dockStroke: '#1e293b',
    divider: 'rgba(51, 65, 85, 0.45)',
    textStroke: 'rgba(7, 11, 20, 0.9)',
    previewOutline: '#fde047',
    palette: [
      { base: '#06b6d4', light: '#67e8f9', dark: '#0e7490' },
      { base: '#10b981', light: '#6ee7b7', dark: '#047857' },
      { base: '#f59e0b', light: '#fcd34d', dark: '#b45309' },
      { base: '#8b5cf6', light: '#c4b5fd', dark: '#5b21b6' },
      { base: '#f43f5e', light: '#fda4af', dark: '#be123c' },
      { base: '#3b82f6', light: '#93c5fd', dark: '#1d4ed8' },
    ],
  },
  wood: {
    id: 'wood',
    name: 'Minimalist Wood',
    tagline: 'Warm, calm, tactile wooden tiles',
    blockStyle: 'wood',
    background: '#2a1d14',
    frameFill: '#4a3222',
    frameStroke: '#6b4a32',
    slotA: '#5b3f2b',
    slotB: '#614430',
    dockFill: 'rgba(74, 50, 34, 0.78)',
    dockStroke: '#6b4a32',
    divider: 'rgba(160, 120, 85, 0.35)',
    textStroke: 'rgba(42, 29, 20, 0.92)',
    previewOutline: '#fff3d6',
    palette: [
      { base: '#d9a56b', light: '#f2cf9c', dark: '#a8743e' }, // maple
      { base: '#b97845', light: '#dca06f', dark: '#87522a' }, // oak
      { base: '#9a5b3a', light: '#c4835e', dark: '#6e3b22' }, // cherry
      { base: '#e3c38f', light: '#f6e2bb', dark: '#b8955f' }, // birch
      { base: '#7c5236', light: '#a87a58', dark: '#553620' }, // walnut
      { base: '#c98f5a', light: '#e8b98a', dark: '#966235' }, // teak
    ],
  },
  candy: {
    id: 'candy',
    name: 'Pastel Candy',
    tagline: 'Glossy, bright and sweet',
    blockStyle: 'candy',
    background: '#1d1430',
    frameFill: '#2c1f47',
    frameStroke: '#4b3870',
    slotA: '#362857',
    slotB: '#3a2b5d',
    dockFill: 'rgba(44, 31, 71, 0.75)',
    dockStroke: '#4b3870',
    divider: 'rgba(160, 130, 210, 0.3)',
    textStroke: 'rgba(29, 20, 48, 0.9)',
    previewOutline: '#ffffff',
    palette: [
      { base: '#ff8fb8', light: '#ffd0e2', dark: '#d9578a' },
      { base: '#7fd8ff', light: '#cdf1ff', dark: '#3fa8d6' },
      { base: '#ffd66b', light: '#fff0bf', dark: '#d9a52e' },
      { base: '#b69cff', light: '#e2d8ff', dark: '#8266e0' },
      { base: '#7ff0b8', light: '#cffbe4', dark: '#3fc487' },
      { base: '#ffa877', light: '#ffd9c2', dark: '#e0743d' },
    ],
  },
  gold: {
    id: 'gold',
    name: 'Obsidian Gold',
    tagline: 'Luxury black glass & gold foil',
    blockStyle: 'gold',
    background: '#050505',
    frameFill: '#0e0d0b',
    frameStroke: '#6d5a2a',
    slotA: '#15130f',
    slotB: '#191612',
    dockFill: 'rgba(14, 13, 11, 0.8)',
    dockStroke: '#6d5a2a',
    divider: 'rgba(180, 150, 80, 0.3)',
    textStroke: 'rgba(0, 0, 0, 0.92)',
    previewOutline: '#f5d67a',
    palette: [
      { base: '#d4af37', light: '#f7e7a1', dark: '#8a6d1c' }, // gold
      { base: '#2b2b2f', light: '#d4af37', dark: '#0d0d0f' }, // obsidian
      { base: '#c0c0c8', light: '#f1f1f6', dark: '#76767f' }, // platinum
      { base: '#b87333', light: '#e9b07a', dark: '#6f4219' }, // copper
      { base: '#3d2b56', light: '#d4af37', dark: '#1b1227' }, // amethyst/gold
      { base: '#1f3b36', light: '#d4af37', dark: '#0b1714' }, // jade/gold
    ],
  },
};

export const THEME_ORDER: ThemeId[] = ['cyber', 'wood', 'candy', 'gold'];

/** Score needed to unlock Obsidian Gold for free (also unlocked by VIP or Starter Pack). */
export const GOLD_UNLOCK_SCORE = 5000;

/** Rewarded ads needed to unlock a premium theme (wood, candy). */
export const THEME_AD_COST = 3;
