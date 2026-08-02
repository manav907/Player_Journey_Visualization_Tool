import type { ReplayIconEventName } from './replayIconStyles';

export interface ReplayEventHelpEntry {
  label: string;
  meaning: string;
  attribution: string;
  interpretation: string;
}

export const REPLAY_EVENT_HELP: Record<ReplayIconEventName, ReplayEventHelpEntry> = {
  Kill: {
    label: 'Kill',
    meaning: 'Human-combat kill signal recorded in this event stream.',
    attribution:
      "Attached to the reporting entity's timeline, position, and timestamp. In this dataset, this row alone does not reliably identify a separate victim record.",
    interpretation:
      'Use it as a human-vs-human combat hotspot near the reporting entity. Do not treat it as a full killer-victim reconstruction by itself.',
  },
  Killed: {
    label: 'Killed',
    meaning: 'Human-combat death signal recorded in this event stream.',
    attribution:
      "Attached to the reporting entity's own timeline, position, and timestamp. In tested matches, Kill and Killed can appear on the same player file.",
    interpretation:
      'Use it as a death hotspot marker. Treat opponent identity and exact pairwise attribution as ambiguous unless other evidence supports it.',
  },
  BotKill: {
    label: 'BotKill',
    meaning: 'Bot-related kill signal where the reporting entity is credited with killing a bot.',
    attribution:
      "Attached to the reporting entity's timeline, position, and timestamp. The killed bot may not have a separate telemetry path or target id in the data.",
    interpretation:
      "Good for bot-engagement hotspots. Do not expect this event alone to let you reconstruct the killed bot's path.",
  },
  BotKilled: {
    label: 'BotKilled',
    meaning: 'Bot-related death signal where the reporting entity dies in bot-related combat.',
    attribution:
      "Attached to the reporting entity's timeline, position, and timestamp rather than a named killer-bot entity record.",
    interpretation:
      "Use it as the reporting entity's death location in bot combat. Treat the killer bot's identity and path as unknown unless other data supports it.",
  },
  KilledByStorm: {
    label: 'KilledByStorm',
    meaning: 'Storm death marker.',
    attribution:
      "Attached to the reporting entity's storm-death position and timestamp.",
    interpretation:
      'Useful for spotting pressure routes, failed rotations, and unsafe extraction timing.',
  },
  Loot: {
    label: 'Loot',
    meaning: 'Loot interaction marker.',
    attribution:
      "Attached to the reporting entity's position and timestamp when the loot event was reported.",
    interpretation:
      'Use it as an item-interaction density signal, not as direct proof of item quality, value, or full inventory state.',
  },
};

export function getReplayEventHelp(eventName: ReplayIconEventName): ReplayEventHelpEntry {
  return REPLAY_EVENT_HELP[eventName];
}
