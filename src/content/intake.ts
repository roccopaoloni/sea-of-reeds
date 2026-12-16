export type DiscColor = 'blue' | 'green' | 'violet' | 'yellow' | 'red';

/**
 * Canon SCP-093 test color order (5 original tests = max 5 players per lobby):
 * Blue -> Green -> Violet -> Yellow -> Red.
 */
export const CANON_COLOR_ORDER: readonly DiscColor[] = ['blue', 'green', 'violet', 'yellow', 'red'];
export const ALL_DISC_COLORS: readonly DiscColor[] = CANON_COLOR_ORDER;
export const MAX_LOBBY_PLAYERS = CANON_COLOR_ORDER.length;

export interface DiscColorMeta {
  id: DiscColor;
  label: string;
  shortLabel: string;
  stageNumber: number;
  hex: number;
  css: string;
  glowCss: string;
  resonanceNote: string;
}

export const DISC_COLORS: Record<DiscColor, DiscColorMeta> = {
  blue: {
    id: 'blue',
    label: 'BLUE TEST · #01',
    shortLabel: 'BLUE',
    stageNumber: 1,
    hex: 0x3b88d8,
    css: '#4da3f5',
    glowCss: 'rgba(77, 163, 245, 0.35)',
    resonanceNote: 'Quiet, cold remorse — the weight of what you left behind.',
  },
  green: {
    id: 'green',
    label: 'GREEN TEST · #02',
    shortLabel: 'GREEN',
    stageNumber: 2,
    hex: 0x45a864,
    css: '#5ec97e',
    glowCss: 'rgba(94, 201, 126, 0.35)',
    resonanceNote: 'Domestic grief — promises broken to people who trusted you.',
  },
  violet: {
    id: 'violet',
    label: 'VIOLET TEST · #03',
    shortLabel: 'VIOLET',
    stageNumber: 3,
    hex: 0x8a52cc,
    css: '#a974eb',
    glowCss: 'rgba(169, 116, 235, 0.35)',
    resonanceNote: 'Sharp guilt — violence or silence you cannot undo.',
  },
  yellow: {
    id: 'yellow',
    label: 'YELLOW TEST · #04',
    shortLabel: 'YELLOW',
    stageNumber: 4,
    hex: 0xd4a438,
    css: '#ebb94d',
    glowCss: 'rgba(235, 185, 77, 0.35)',
    resonanceNote: 'Detached curiosity — watching something fall without stepping in.',
  },
  red: {
    id: 'red',
    label: 'RED TEST · #05',
    shortLabel: 'RED',
    stageNumber: 5,
    hex: 0xc8261a,
    css: '#e0483a',
    glowCss: 'rgba(224, 72, 58, 0.38)',
    resonanceNote: 'Final threshold — the chamber of discs waiting beneath the glass.',
  },
};

export function getRequiredCanonColor(stageIndex: number): DiscColor {
  const idx = Math.max(0, Math.min(CANON_COLOR_ORDER.length - 1, stageIndex));
  return CANON_COLOR_ORDER[idx];
}

/**
 * Randomly assign a player's personal SCP-093 disc color.
 * Solo starts on the required canon color (Blue first -> Green -> Violet -> Yellow -> Red).
 */
export function pickRandomDiscColor(stageIndex = 0): DiscColor {
  return getRequiredCanonColor(stageIndex);
}

/**
 * Pick a unique random color for a joining player in a 1-5 player lobby.
 * Guarantees that `requiredColor` is always assigned first if nobody holds it yet.
 */
export function pickUniqueLobbyColor(takenColors: Iterable<DiscColor>, requiredColor: DiscColor): DiscColor {
  const taken = new Set<DiscColor>(takenColors);
  if (!taken.has(requiredColor)) {
    return requiredColor;
  }
  const available = CANON_COLOR_ORDER.filter((c) => !taken.has(c));
  if (available.length === 0) return requiredColor;
  return available[Math.floor(Math.random() * available.length)];
}

/**
 * Re-assign unique random colors across all active lobby players (up to 5),
 * guaranteeing that `requiredColor` is assigned to a random player in the squad.
 */
export function assignRandomLobbyColors(playerIds: string[], requiredColor: DiscColor): Record<string, DiscColor> {
  const result: Record<string, DiscColor> = {};
  if (playerIds.length === 0) return result;

  const shuffledIds = [...playerIds];
  for (let i = shuffledIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledIds[i], shuffledIds[j]] = [shuffledIds[j], shuffledIds[i]];
  }

  const others = CANON_COLOR_ORDER.filter((c) => c !== requiredColor);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }

  const pool: DiscColor[] = [requiredColor, ...others];
  shuffledIds.forEach((id, idx) => {
    result[id] = pool[idx % pool.length];
  });
  return result;
}
