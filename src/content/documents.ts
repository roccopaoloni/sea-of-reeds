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
    date: 'NEW ROME · 1954',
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
      'Trev looked right at it. It put its face down over him, gently, like you would with a child. His clothes were still standing when it lifted up.',
      'Something is coming through the wall by the ladder. It is warm. Three shots left. Her first, then my wife, then me.',
    ],
    back: 'I can hear Trev.\n\nHe is not in pain. I wish he was.\nHe says there is room.',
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
} satisfies Record<string, GameDocument>;
