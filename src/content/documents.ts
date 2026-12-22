export interface GameDocument {
  title: string;
  date: string;
  front: string[];
  /** What is on the other side, if the player thinks to turn it over. */
  back: string;
  /** 'print' for newspapers and forms, 'hand' for anything a person wrote. */
  style: 'print' | 'hand';
}

export const DOCUMENTS = {
  blue_clipping: {
    style: 'print',
    title: 'UNCLEAN BEING CLEANSED!',
    date: 'CITY OF HIS WORD · 1953',
    front: [
      'The Most Holy Father announces progress. New holy implements have been sent to the plains.',
      'Keep your shelter stocked. Tithe. Report your neighbours.',
      'Do not go outside to see.',
    ],
    back: 'the sky went blue three days after the sirens stopped\n\nit isnt knocking\nit wants to know if im listening',
  },

  green_jakulsiv_diary: {
    style: 'hand',
    title: 'Herverf Jakulsiv',
    date: 'his book',
    front: [
      'You smell it first. Then the birds stop.',
      'Treven looked right at it. It lowered that smooth, blank oval over him, gently, like a parent covering a lamp. His clothes were still standing when it lifted up.',
      'Something is coming through the wall by the ladder. It is warm. Three shots left. Her first, then Lisstieria, then me.',
    ],
    back: 'I can hear Treven.\n\nHe is not in pain. I wish he was.\nHe says there is room.',
  },

  green_silver_feathers_clippings: {
    style: 'print',
    title: 'OUTLYING FARMS DO NOT ANSWER',
    date: 'SILVER FEATHERS · THREE CUTTINGS',
    front: [
      'MONDAY. The High Father sees no need to send anyone.',
      'WEDNESDAY. Four Blessed Voices have not come home. Go to your shelters.',
      'SUNDAY. Glorious Song is silent. Guns do nothing. Pray.',
    ],
    back: 'nobody printed this one\nthe presses were empty\nit was on the mat in the morning',
  },

  violet_chart_mczirka: {
    style: 'print',
    title: 'TANK 04 · McZIRKA, JENNIFER',
    date: 'FLOOR 74 · 1953',
    front: [
      'AGE 20. COMPLAINT: a lapse of the heart.',
      'TREATMENT: three days in the Tears. High Father Uwalakin prayed with her.',
      'RELEASED IN GOOD SPIRITS.',
    ],
    back: 'She is still in there.\n\nI signed the release because he asked me who I thought I was looking at.',
  },

  violet_chart_farafan: {
    style: 'print',
    title: 'TANK 05 · FARAFAN, ALBERIOUS',
    date: 'FLOOR 74 · 1953',
    front: [
      'COMPLAINT: struck a High Father. Says the Tears changed his daughter.',
      'TREATMENT: seven days. Eighty per cent.',
      'DAY 5. No longer asks for his daughter. DAY 6. No longer has a mouth. DAY 7. Calm.',
    ],
    back: 'He was right about the daughter.',
  },

  violet_lords_tears_binder: {
    style: 'print',
    title: "THE LORD'S TEARS",
    date: 'DR. BORISIZKI · FLOOR 74',
    front: [
      '20%   They sleep.',
      '50%   They forgive you.',
      '80%   They forget which one of them they are.',
      '100%  There is only one of them. There was only ever one of them.',
    ],
    back: 'It is not water.\nIt is not tears.\n\nIt is what was left of the first one who was forgiven.',
  },

  violet_civic_notice: {
    style: 'print',
    title: 'SITUATION X-550 · LOCKDOWN',
    date: 'CITY OF HIS WORD · 1953',
    front: [
      'By decree of Clear-10 Staff: the City of His Word is placed on full lockdown. All travel is denied.',
      'Authorized Holy Union citizens report to the nearest Sky Platform for evacuation to Star Eye Eden.',
      'Do not enter unmarked residences. The Eyes remain active to watch over those who stay behind.',
    ],
    back: 'we walked inside three houses on vesper row to hide\nthere were no doors on the inside\njust white walls shaped like rooms',
  },

  yellow_herval_memo: {
    style: 'hand',
    title: 'SHIFT NOTE · HERVAL TOLIWIS',
    date: 'FLOOR +115 · 1953',
    front: [
      'Three weeks since anyone came up from fifty-four. The hymn tape still runs on the ceiling speakers, except when the reel drags.',
      'When the singing stops, do not turn your back on the aisles. One of the desks at the far end is never empty anymore, and it only changes seats when nobody is looking.',
      'I went down to one-ten once to check the catwalk bolts. The tanks below the grating are warm, and the steel is rusted through.',
    ],
    back: 'Someone sits at my desk on the late shift.\n\nHe wears my coat.\nHe copies my handwriting better than I do.',
  },

  yellow_milamitz_note: {
    style: 'hand',
    title: 'NOTEBOOK · STANLEE MILAMITZ',
    date: 'SAFE −54 · 1953',
    front: [
      'Locked the six-shot in fifty-four before the elevator stopped coming back empty. I left the combination on my screen upstairs in case anyone still has a key to the floor.',
      'Do not expect the rounds to put anything down. I fired twice in the vault corridor and it only stepped back, staring at its own chest as if it had forgotten what it was wearing.',
      'If the cab lights go out between floors, keep your hands in your pockets. Do not count the marks on the brass.',
    ],
    back: 'When the lights came back in the lift I asked who was standing behind me.\n\nNo one answered. The weight gauge read fifteen.',
  },

  red_agent_report: {
    style: 'print',
    title: 'FIELD LOG · ENTRY 093-R',
    date: 'ANNEX 093 · PRIOR DESCENT',
    front: [
      'CARRIER 4%. Rotunda above holds roughly ten thousand discs; one slot behind entry point is vacant. Mainframe printers are outputting Annex shift logs dated after my departure.',
      'CONDUIT CHECK: Ten upright glass cylinders beyond the lower hatch. Cylinder 10 holds a harness identical to ours. Glass is hairline-fractured; manual steam-line valves on the east and west bulkheads override the far blast door if pressure drops.',
      'OBSERVATION: East window is not a wall. Do not remain at the glass once the red lamp begins cycling.',
    ],
    back: 'If you still have film at the last mirror, expose a frame before you touch the glass.\n\nThe mirror lies.\nSilver halide does not.',
  },

  red_harvest_edict: {
    style: 'print',
    title: 'DECREE X-549 · OFFICE OF THE HIGH FATHERS',
    date: 'HOLY UNION · ARCHIVE COPY',
    front: [
      'Three hundred and fifty years ago the Door stood open, and what came through gave us light, glass, and the Tears.',
      'By decree of the High Fathers, the Unclean are committed to the vessels until no separate voice remains among them.',
      'The Clean shall be counted and called home. No door shall be unbarred from the outside.',
    ],
    back: 'He never went back through the glass.\n\nLook east when the lamp blinks.\nHe is waiting for someone on our side to open a door.',
  },
} satisfies Record<string, GameDocument>;
