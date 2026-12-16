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
    title: 'HARD SYSTEMS WATCH · HERVAL TOLIWIS',
    date: 'FLOOR +115 · 1953',
    front: [
      'Twenty-three years watching the Sinful descend into His Holy Tears below Floor −110. Today five of the lower vats cracked from the inside.',
      'The glass Eyes still sweep the lower gantry. When one lingers on a walkway, whatever circles the vats below stops crawling and looks up.',
      'Whenever the hymn tape slips on 115, stay out of the aisles and douse your lamp. The Clerk only counts what moves or shines.',
    ],
    back: 'The High Fathers told us He brought the Tears to cleanse our guilt.\n\nHe did not cleanse it. He kept it in the tanks.',
  },

  yellow_milamitz_note: {
    style: 'hand',
    title: 'FIELD KIT · STANLEE MILAMITZ',
    date: 'SAFE −54 · RECOVERED',
    front: [
      'I locked the six-chamber piece in fifty-four before the lifts stopped coming back empty.',
      'Lead only rings off the brass Militia like a chapel bell, driving them back a stride. Yet when I fired into the dark below the gantry, the giant hesitated—as though for one second it remembered its own name.',
      'Do not count the stains on the elevator wall. One of them is taller than the rest.',
    ],
    back: 'When the lights came back in the lift I asked who was standing behind me.\n\nNo one answered. The weight gauge read fifteen.',
  },

  red_agent_report: {
    style: 'print',
    title: 'FINAL EXTRACTION LOG · AGENT ·-··-·',
    date: 'CENTRAL ARRAY · SUB-LEVEL',
    front: [
      'The circular chamber holds ten thousand mirrors—every one keyed to a colour of regret. Beyond the east glass run the blue-liquid conduits and what remains of Him.',
      'The Holy Union harvested His Tears to wash away human sin. Every vessel they created was fed back into the Array so He could learn our shapes.',
      'WARNING: Tube 10 houses a technician who did not come back alone. Rounds only stall it—it bleeds green-brown Tears, not blood. The bulkhead steam lines purge the conduit locks when containment fails.',
    ],
    back: 'If you carried film through the glass, show Control what stands behind you.\n\nThe mirror lies. Silver halide does not.',
  },

  red_harvest_edict: {
    style: 'print',
    title: 'EDICT OF THE HIGH FATHERS · X-549',
    date: 'HOLY UNION · YEAR 350',
    front: [
      'HE ARRIVED THREE HUNDRED AND FIFTY YEARS PAST. HE GAVE US ENGINE, GLASS, AND LIGHT.',
      'HE DECLARED THE WORLD UNCLEAN AND DEPARTED SO WE MIGHT PURGE THE SINFUL IN HIS HOLY TEARS.',
      'THE CLEAN SHALL ASCEND TO STAR EYE EDEN. THE UNCLEAN SHALL WAIT IN THE ARRAY UNTIL HE RETURNS.',
    ],
    back: 'He never left.\nLook through the east glass when the red lamp blinks.\nHe is still waiting for someone to open a door from the other side.',
  },
} satisfies Record<string, GameDocument>;
