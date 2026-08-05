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
  mode: 'normalized-sequence' | 'raw-timestamp' | 'assumed-match-sequence';
  timeBasis?: 'normalized-event-order' | 'raw-timestamp' | 'assumed-match-percent' | 'assumed-match-sequence';
  coverage?: 'complete' | 'partial' | 'partial-unknown';
  rawDurationMs: number;
  rawTsSpanMs?: number;
  durationMs: number;
  presentationDurationMs?: number;
  replayDurationMs?: number;
  assumedFullMatchDurationMs?: number;
  assumedExtractionCountdownMs?: number;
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
