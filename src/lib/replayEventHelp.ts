import type { ReplayIconEventName } from './replayIconStyles';
import type { PlayerType } from '../types/replay';

export type ReplayEventHelpName =
  | ReplayIconEventName
  | 'CombatZones'
  | 'LootToCombat'
  | 'PlayerSpawns'
  | 'BotSpawns'
  | 'AllEntitySpawns'
  | 'PlayerLastSafePos'
  | 'BotLastSafePos'
  | 'AllEntityLastSafePos'
  | 'PlayerTravel'
  | 'BotTravel'
  | 'AllEntityTravel';

export interface ReplayEventHelpEntry {
  label: string;
  code: string;
  summary: string;
  readAs: string;
  doNotAssume: string;
  useFor: string;
}

export const REPLAY_EVENT_HELP: Record<ReplayEventHelpName, ReplayEventHelpEntry> = {
  Kill: {
    label: 'Human Kill',
    code: 'Kill',
    summary: "A human-combat kill signal in the reporting entity's event stream.",
    readAs: 'The reporting entity was credited with a human-vs-human kill at or near this location.',
    doNotAssume: 'This row does not name the victim, and it does not prove a full killer-victim reconstruction by itself.',
    useFor: "Human combat hotspots and the reporting entity's live kill count.",
  },
  Killed: {
    label: 'Human Death',
    code: 'Killed',
    summary: "A human-combat death signal in the reporting entity's event stream.",
    readAs: 'The reporting entity died in human-vs-human combat at or near this location.',
    doNotAssume:
      'This row does not name the killer. In tested matches, Kill and Killed can appear on the same player file.',
    useFor: "Death hotspots and end-of-journey interpretation for the reporting entity.",
  },
  BotKill: {
    label: 'Bot Kill',
    code: 'BotKill',
    summary: "A bot-kill signal in the reporting entity's event stream.",
    readAs: 'The reporting entity was credited with killing a bot at or near this location.',
    doNotAssume: 'The killed bot may have no separate telemetry path, marker, or target id in the dataset.',
    useFor: "Bot engagement hotspots and the reporting entity's live kill count.",
  },
  BotKilled: {
    label: 'Bot-Caused Death',
    code: 'BotKilled',
    summary: "A bot-combat death signal in the reporting entity's event stream.",
    readAs: 'The reporting entity died in bot-related combat at or near this location.',
    doNotAssume:
      'This row does not identify which bot killed them, and a later same-location Position row can still appear.',
    useFor: "Bot-caused death locations and end-of-journey interpretation for the reporting entity.",
  },
  KilledByStorm: {
    label: 'Storm Death',
    code: 'KilledByStorm',
    summary: "A storm-death signal in the reporting entity's event stream.",
    readAs: 'The reporting entity died to the storm at this location.',
    doNotAssume: 'This is a pressure-death marker, not a combat attribution row.',
    useFor: 'Rotation failures, storm pressure analysis, and unsafe route review.',
  },
  Loot: {
    label: 'Loot Interaction',
    code: 'Loot',
    summary: "A loot interaction signal in the reporting entity's event stream.",
    readAs: 'The reporting entity interacted with loot at or near this location.',
    doNotAssume: 'It does not reveal item quality, exact item list, or inventory value.',
    useFor: 'Loot-density review and route interest points.',
  },
  CombatZones: {
    label: 'Combat Zones',
    code: 'CombatZones',
    summary: 'A combined heatmap filter for non-storm combat locations.',
    readAs: 'All Kill, Killed, BotKill, and BotKilled event positions shown together.',
    doNotAssume: 'This does not include storm deaths, and it does not reconstruct attacker-victim links.',
    useFor: 'Fight-zone pressure, danger hotspots, and contested-route review.',
  },
  LootToCombat: {
    label: 'Loot to Combat',
    code: 'LootToCombat',
    summary: 'A hot/cold ratio heatmap comparing loot density against combat-zone density.',
    readAs: 'Blue areas are loot-dominant, orange areas are combat-dominant, and pale areas are more balanced.',
    doNotAssume: 'This is not player exposure normalized, and it does not include storm deaths as combat.',
    useFor: 'Finding safe loot pockets, contested loot zones, and low-value danger areas.',
  },
  PlayerSpawns: {
    label: 'Player First Seen',
    code: 'First Position',
    summary: "A first-seen heatmap built from each human player's first Position row.",
    readAs: 'Each point is the first observed human player position in a match.',
    doNotAssume: 'This is first observed telemetry, not necessarily the exact game-engine spawn transform.',
    useFor: 'Reviewing human first-seen distribution, early route exposure, and initial map coverage.',
  },
  BotSpawns: {
    label: 'Bot First Seen',
    code: 'First BotPosition',
    summary: "A first-seen heatmap built from each bot's first BotPosition row.",
    readAs: 'Each point is the first observed bot position in a match.',
    doNotAssume: 'This is first observed telemetry, not necessarily the exact game-engine spawn transform.',
    useFor: 'Reviewing bot first-seen distribution, patrol starts, and early bot pressure.',
  },
  AllEntitySpawns: {
    label: 'All Entity First Seen',
    code: 'First Position + BotPosition',
    summary: 'A combined first-seen heatmap for first observed human and bot position rows.',
    readAs: 'Each point is the first observed position for one entity in one match.',
    doNotAssume: 'This does not separate human spawn intent from bot setup unless inspected by player/bot first-seen filters.',
    useFor: 'Finding global first-seen clustering, player/bot overlap, and early-match density patterns.',
  },
  PlayerLastSafePos: {
    label: 'Player Last Safe Pos',
    code: 'Last Position (no death signal)',
    summary: 'A terminal-position heatmap built from each human entity\'s last Position row when no death signal exists.',
    readAs: 'Each point is the last observed human position before telemetry ends without Killed, BotKilled, or KilledByStorm.',
    doNotAssume: 'This is not a confirmed extraction, win, or alive state. It only means telemetry ended without a death signal.',
    useFor: 'Finding unresolved exits, likely disengage lanes, and map areas where human tracking often ends safely.',
  },
  BotLastSafePos: {
    label: 'Bot Last Safe Pos',
    code: 'Last BotPosition (no death signal)',
    summary: 'A terminal-position heatmap built from each bot entity\'s last BotPosition row when no death signal exists.',
    readAs: 'Each point is the last observed bot position before telemetry ends without Killed, BotKilled, or KilledByStorm.',
    doNotAssume: 'This is not proof the bot survived to official match end. It only means no bot death signal was observed.',
    useFor: 'Reviewing where bot telemetry drops off and where bot pressure may become unresolved in late route segments.',
  },
  AllEntityLastSafePos: {
    label: 'All Entity Last Safe Pos',
    code: 'Last Position + BotPosition (no death signal)',
    summary: 'A combined terminal-position heatmap for entities whose telemetry ends without any death signal.',
    readAs: 'Each point is the last observed position for one unresolved entity in one match.',
    doNotAssume: 'This does not prove extraction or survival and should be interpreted as unresolved telemetry endpoints.',
    useFor: 'Finding global unresolved endpoint clusters, potential safe exits, and areas where telemetry commonly ends.',
  },
  PlayerTravel: {
    label: 'Player Travel',
    code: 'Position',
    summary: 'A path-density heatmap built from human player position samples.',
    readAs: 'Hotter areas were crossed or occupied by more human player path samples.',
    doNotAssume: 'This does not mean combat, loot, or intentional camping by itself.',
    useFor: 'Finding common human routes, rotations, chokepoints, and underused map space.',
  },
  BotTravel: {
    label: 'Bot Travel',
    code: 'BotPosition',
    summary: 'A path-density heatmap built from bot position samples.',
    readAs: 'Hotter areas were crossed or occupied by more bot path samples.',
    doNotAssume: 'This does not prove bot aggression, difficulty, or combat outcomes by itself.',
    useFor: 'Reviewing bot patrol coverage, bot traffic lanes, and bot pressure near player routes.',
  },
  AllEntityTravel: {
    label: 'All Entity Travel',
    code: 'Position + BotPosition',
    summary: 'A combined path-density heatmap for human and bot position samples.',
    readAs: 'Hotter areas had more total entity movement or occupancy.',
    doNotAssume: 'This does not separate human intent from bot pathing, and it is not weighted by entity importance.',
    useFor: 'Finding global traffic corridors, quiet zones, and map areas that attract many entities.',
  },
};

export function getReplayEventHelp(eventName: ReplayEventHelpName): ReplayEventHelpEntry {
  return REPLAY_EVENT_HELP[eventName];
}

function getReplayEventActorSubject(actorLabel: string, actorType: PlayerType): string {
  return actorType === 'bot' ? actorLabel : `Player ${actorLabel}`;
}

export function getReplayEventFeedTitle(
  eventName: ReplayIconEventName,
  actorLabel: string,
  actorType: PlayerType,
): string {
  const subject = getReplayEventActorSubject(actorLabel, actorType);
  switch (eventName) {
    case 'Kill':
      return `${subject} killed a player`;
    case 'Killed':
      return `${subject} got killed by player`;
    case 'BotKill':
      return `${subject} killed a bot`;
    case 'BotKilled':
      return `${subject} got killed by bot`;
    case 'KilledByStorm':
      return `${subject} got killed by storm`;
    case 'Loot':
      return `${subject} got loot`;
  }
}

export function getReplayEventFeedDetail(
  eventName: ReplayIconEventName,
  actorLabel: string,
  actorType: PlayerType,
): string {
  const subject = getReplayEventActorSubject(actorLabel, actorType);
  switch (eventName) {
    case 'Kill':
      return `${subject}'s victim is not identified on this row.`;
    case 'Killed':
      return `${subject}'s killer is not identified on this row.`;
    case 'BotKill':
      return `The killed bot may have no separate telemetry path.`;
    case 'BotKilled':
      return `The killer bot is not identified on this row.`;
    case 'KilledByStorm':
      return `This marks ${subject}'s storm-death location.`;
    case 'Loot':
      return `This marks a loot interaction, not exact item value.`;
  }
}
