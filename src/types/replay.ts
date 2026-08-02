export type MapId = 'AmbroseValley' | 'GrandRift' | 'Lockdown';
export type PlayerType = 'human' | 'bot';

export type ReplayEventName =
  | 'Position'
  | 'BotPosition'
  | 'Kill'
  | 'Killed'
  | 'BotKill'
  | 'BotKilled'
  | 'KilledByStorm'
  | 'Loot';

export interface MapConfig {
  imageSize: number;
  originX: number;
  originZ: number;
  scale: number;
}

export interface ReplayPlayer {
  id: string;
  label: string;
  type: PlayerType;
  color: string;
}

export interface ReplayEvent {
  t: number;
  playerId: string;
  event: ReplayEventName;
  x: number;
  z: number;
  px: number;
  py: number;
  note?: string;
}

export interface ReplayMatch {
  id: string;
  date: string;
  mapId: MapId;
  mapLabel: string;
  durationMs: number;
  bounds: MapConfig;
  players: ReplayPlayer[];
  events: ReplayEvent[];
}

export interface ReplayDataset {
  version: number;
  generatedAt?: string;
  matches: ReplayMatch[];
}
