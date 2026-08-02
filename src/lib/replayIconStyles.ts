import type { PlayerType, ReplayEventName } from '../types/replay';

export type ReplayIconShape = 'circle' | 'diamond' | 'square' | 'triangle';
export type ReplayIconGlyph = 'plus' | 'x';

export interface ReplayIconSpec {
  shape: ReplayIconShape;
  color: string;
  glyph?: ReplayIconGlyph;
}

export const REPLAY_ICON_TOKENS = {
  size: 16,
  strokeColor: '#f8fafc',
  glyphColor: '#ffffff',
  strokeWidth: 2,
  squareRadius: 3,
  glyphSize: 4.25,
  glyphLineWidth: 2.25,
  fallbackColor: '#64748b',
} as const;

export const REPLAY_EVENT_ICON_NAMES = ['Kill', 'Killed', 'BotKill', 'BotKilled', 'KilledByStorm', 'Loot'] as const satisfies
  readonly ReplayEventName[];

export type ReplayIconEventName = (typeof REPLAY_EVENT_ICON_NAMES)[number];

export const REPLAY_EVENT_ICONS = {
  Kill: {
    shape: 'circle',
    color: '#dc2626',
    glyph: 'plus',
  },
  Killed: {
    shape: 'circle',
    color: '#7f1d1d',
    glyph: 'x',
  },
  BotKill: {
    shape: 'square',
    color: '#f59e0b',
    glyph: 'plus',
  },
  BotKilled: {
    shape: 'square',
    color: '#b45309',
    glyph: 'x',
  },
  KilledByStorm: {
    shape: 'diamond',
    color: '#7c3aed',
  },
  Loot: {
    shape: 'triangle',
    color: '#0f766e',
  },
} as const satisfies Record<ReplayIconEventName, ReplayIconSpec>;

export const REPLAY_ENTITY_ICONS = {
  human: {
    shape: 'circle',
  },
  bot: {
    shape: 'square',
  },
} as const satisfies Record<PlayerType, Pick<ReplayIconSpec, 'shape'>>;

const fallbackEventIcon: ReplayIconSpec = {
  shape: 'square',
  color: REPLAY_ICON_TOKENS.fallbackColor,
};

const eventIconsByName = REPLAY_EVENT_ICONS as Partial<Record<ReplayEventName, ReplayIconSpec>>;

export function getReplayEventIcon(eventName: ReplayEventName): ReplayIconSpec {
  return eventIconsByName[eventName] ?? fallbackEventIcon;
}

export function getReplayEventColor(eventName: ReplayEventName): string {
  return getReplayEventIcon(eventName).color;
}

export function getReplayEntityIcon(playerType: PlayerType, color: string): ReplayIconSpec {
  return {
    shape: REPLAY_ENTITY_ICONS[playerType].shape,
    color,
  };
}

export function getReplayIconClasses(icon: ReplayIconSpec): string[] {
  return [`replay-icon-shape-${icon.shape}`, ...(icon.glyph ? [`replay-icon-glyph-${icon.glyph}`] : [])];
}
