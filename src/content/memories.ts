export interface MemoryStage {
  atSec: number;
  speaker: string;
  line: string;
  journalClue?: string;
}

export interface MemoryEcho {
  id: string;
  title: string;
  locationLabel: string;
  tintHex: number;
  totalDurationSec: number;
  boardTitle: string;
  boardTag: string;
  stages: MemoryStage[];
}

/**
 * Memory Overlays (D-006, D-007):
 * - Hold Q / Right-Click to listen; release anytime and keep what you heard.
 * - Essential clue arrives in the first ~5s; deeper layers at ~11s and ~18s.
 * - Listening blinds the present & ducks present audio while attention/dread climbs.
 */
export const MEMORIES: Record<string, MemoryEcho> = {
  mem_barren_hole: {
    id: 'mem_barren_hole',
    title: 'ECHO · THE TETHER RIM',
    locationLabel: 'Barren Patch · Hole Rim',
    tintHex: 0x3b88d8,
    totalDurationSec: 18,
    boardTitle: 'Memory: Pulley Tension',
    boardTag: 'ECHO · RIM',
    stages: [
      {
        atSec: 0.6,
        speaker: 'CONTROL (TAPE)',
        line: '"Line taut at 90 degrees. D-20384, confirm depth—are you at the concrete breach?"',
      },
      {
        atSec: 4.5,
        speaker: 'D-20384',
        line: '"Yeah, I’m down. Wait—there are figures up there behind the mirror. Thirty-seven of ’em. Why aren’t they blue?"',
        journalClue: 'The 37 Watchers behind the mirror are untouched by E-093’s blue light.',
      },
      {
        atSec: 10.5,
        speaker: 'CONTROL (TAPE)',
        line: '"We don’t see any figures on the feed. Keep moving down the corridor. Check the doors."',
        journalClue: 'Control’s tether feed failed to register the Watchers until post-review.',
      },
      {
        atSec: 15.5,
        speaker: 'D-20384 (STATIC)',
        line: '"Something huge is crawling way out on the flat... no face... pull the cable—PULL THE CABLE—"',
        journalClue: 'A colossal faceless torso moves across the far horizon toward the mirror.',
      },
    ],
  },

  mem_corridor_d20384: {
    id: 'mem_corridor_d20384',
    title: 'ECHO · D-20384 IN THE HALL',
    locationLabel: 'Bunker Corridor · Dropped Lantern',
    tintHex: 0x5aa0e6,
    totalDurationSec: 20,
    boardTitle: 'Memory: Corridor Screech',
    boardTag: 'ECHO · HALL',
    stages: [
      {
        atSec: 0.5,
        speaker: 'D-20384',
        line: '"Six steel doors, three on each side. Room One is coated in melted brown plastic—smells awful."',
      },
      {
        atSec: 4.8,
        speaker: 'D-20384',
        line: '"Room Two has a cot and a newspaper from New Rome. Somebody camped down here after 1954."',
        journalClue: 'Room 2 was occupied after E-093’s collapse in 1954.',
      },
      {
        atSec: 11.2,
        speaker: 'D-20384',
        line: '"Hold on... Door Seven at the end is wedged with a shelf. There’s a crack—did that just move?"',
        journalClue: 'Door 7 was barricaded from the corridor side to keep something inside.',
      },
      {
        atSec: 16.8,
        speaker: 'WHISPER (UNDER STATIC)',
        line: '"...why us... why did it stop... don’t leave the door open... let me sleep..."',
        journalClue: 'The voices behind Door 7 echo the absorbed minds of E-093.',
      },
    ],
  },

  mem_room2_survivor: {
    id: 'mem_room2_survivor',
    title: 'ECHO · ROOM 2 TUBE RADIO',
    locationLabel: 'Bunker Room 2 · Shelter Desk',
    tintHex: 0xd99b44,
    totalDurationSec: 19,
    boardTitle: 'Memory: Last Broadcast',
    boardTag: 'ECHO · ROOM 2',
    stages: [
      {
        atSec: 0.6,
        speaker: 'RADIO (DISTORTED)',
        line: '"—Praise the Most Holy Father. Remain indoors. The Unclean are being cleansed by His Holy Tears—"',
      },
      {
        atSec: 5.0,
        speaker: 'SURVIVOR (WHISPER)',
        line: '"Turn it down. If it hears the bell it drags back to the vent above Room One."',
        journalClue: 'The Unclean are drawn to sound and attention—not sight.',
      },
      {
        atSec: 11.5,
        speaker: 'SURVIVOR',
        line: '"The Tears didn’t cure them. Pure Tears made them. Every person they take stays awake inside."',
        journalClue: 'His Holy Tears created the Unclean; the absorbed remain conscious.',
      },
      {
        atSec: 16.5,
        speaker: 'RADIO (BELL / STATIC)',
        line: '"—EVACUATION TO SKY PLATFORMS COMPLETE. MAY HIS BLESSINGS FORGIVE OUR GREATEST SIN—"',
        journalClue: 'The Holy Union’s leadership evacuated upward before the world died.',
      },
    ],
  },
};

export const MEMORY_LIST: MemoryEcho[] = Object.values(MEMORIES);
