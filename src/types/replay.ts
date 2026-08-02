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
  rawT?: number;
  sequence?: number;
  playerId: string;
  event: ReplayEventName;
  x: number;
  z: number;
  px: number;
  py: number;
  note?: string;
}

export interface ReplayMatchSource {
  fileCount: number;
  folders: string[];
  files?: string[];
}

export interface ReplayPlayback {
  mode: 'normalized-sequence' | 'raw-timestamp';
  rawDurationMs: number;
  durationMs: number;
  eventCount: number;
  msPerEvent?: number;
  note?: string;
}

export interface ReplayMatch {
  id: string;
  date: string;
  mapId: MapId;
  mapLabel: string;
  area?: string;
  playerCount?: number;
  botCount?: number;
  source?: ReplayMatchSource;
  playback?: ReplayPlayback;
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
