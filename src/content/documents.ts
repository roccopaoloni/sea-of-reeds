export interface GameDocument {
  id: string;
  code: string;
  title: string;
  date: string;
  location: string;
  summary: string;
  body: string[];
  highlighted: string[];
  /** Hidden layer revealed when holding SCP-093 disc light over the document (D-010) */
  discLayerTitle: string;
  discLayerText: string;
  /** Short card label for the Hub Evidence Wall (D-028) */
  boardTitle: string;
  boardTag: string;
}

export const DOCUMENTS: Record<string, GameDocument> = {
  hub_agent_note: {
    id: 'hub_agent_note',
    code: 'DOC-093-00',
    title: 'ANNEX 093 REOPENING BRIEF',
    date: '1974-11-04 · 04:00',
    location: 'Site-19 Annex 093 · Desk',
    summary: 'Mirror reactivated spontaneously at 04:00 after years sealed under tarp.',
    body: [
      'ANNEX 093 — EMERGENCY LOG. At 04:00 hours the containment mirror behind the quarantine tarp began emitting a 54-minute low cerulean glow without contact.',
      'Previous Test Program (Tests Blue through Red) remains CLOSED by O5 directive following the Service Technician debrief incident.',
      'Field Agent: take the Class-3 harness, battery lantern, and SCP-093 from the pedestal. Cross on the residual Blue tether line. Observe. Do NOT attempt to force sealed bunker doors.',
    ],
    highlighted: [
      'Mirror reactivated spontaneously at 04:00.',
      'Cross on the residual Blue tether line. Do NOT force sealed doors.',
    ],
    discLayerTitle: 'MARGIN NOTE · AGENT █-██-█ (1972)',
    discLayerText:
      '"It is still calling through the rock. Do not trust the color it shows you first. The cable pulls both ways. — Let me sleep now."',
    boardTitle: '04:00 Reactivation Log',
    boardTag: 'ANNEX 093',
  },

  blue_cairn_plate: {
    id: 'blue_cairn_plate',
    code: 'DOC-E093-B1',
    title: 'HOLY UNION BOUNDARY MARKER',
    date: 'CIRCA 1953',
    location: 'Blue Plains · Eastern Fence Cairn',
    summary: 'Cast-concrete boundary monolith marking an Unfertile Zone border.',
    body: [
      'BY DECREE OF THE MOST HOLY FATHER — UNITED LANDS OF THE SON.',
      'BEYOND THIS LINE LIES AN UNFERTILE ZONE. TRAVEL WITHOUT BLESSED MILITIA ESCORT OR PURE TEARS DISPENSATION IS FORBIDDEN.',
      'IF YOU HEAR WHISPERS IN THE REEDS, DO NOT ANSWER. DO NOT LOOK BACK AT THE HORIZON.',
    ],
    highlighted: [
      'BEYOND THIS LINE LIES AN UNFERTILE ZONE.',
      'DO NOT ANSWER. DO NOT LOOK BACK AT THE HORIZON.',
    ],
    discLayerTitle: 'CARVED OVER THE SEAL (SCRATCHED WITH IRON)',
    discLayerText:
      '"THIRTY-SEVEN STOOD BEHIND THE GLASS. THE BLUE DID NOT TOUCH THEM. THEY WERE ALREADY HERE BEFORE THE WAR."',
    boardTitle: 'Unfertile Zone Marker',
    boardTag: 'PLAINS',
  },

  blue_d20384_clipboard: {
    id: 'blue_d20384_clipboard',
    code: 'DOC-E093-B2',
    title: 'D-20384 FIELD LOG (DROPPED)',
    date: 'BLUE TEST · ARCHIVED',
    location: 'Bunker Corridor · Mid-Hall Floor',
    summary: 'Torn Foundation test sheet found beside an overturned lantern.',
    body: [
      'SUBJECT D-20384 — T2 PULLEY LINE: 100m EXTENDED. Descended dirt shaft into buried concrete hall. Six numbered side doors, seventh blocked by fallen metal shelving.',
      'Room 1: floor and cot covered in melted brown plastic-like residue. Smell of burnt grease and rot.',
      'Room 2: makeshift living space. Cot, cereal boxes, empty bottles, corkboard clipping. Stopped writing when the metal screech started—',
    ],
    highlighted: [
      'Room 1 coated in melted brown residue.',
      'Stopped writing when a 3.5-second metal screech echoed from Door 7.',
    ],
    discLayerTitle: 'POST-REVIEW ANNOTATION (CONTROL)',
    discLayerText:
      '"Frame 14,209: Something stood behind the crack in Door 7 watching D-20384 the entire time. When the screech ended, the door pulled shut by itself. Cable retracted automatically."',
    boardTitle: 'D-20384 Dropped Log',
    boardTag: 'CORRIDOR',
  },

  blue_newspaper_clipping: {
    id: 'blue_newspaper_clipping',
    code: 'DOC-E093-B3',
    title: 'NEW ROME CHRONICLE CLIPPING',
    date: '1954 · RECOVERED CANON',
    location: 'Bunker Room 2 · Corkboard',
    summary: '"Most Holy Father Announces Progress, Unclean Being Cleansed!"',
    body: [
      '"MOST HOLY FATHER ANNOUNCES PROGRESS, UNCLEAN BEING CLEANSED!" — NEW ROME. The Blessed Militia reports new holy implements deployed across the plains against the roaming Unclean.',
      'A grand project is underway to permanently seal the Unfertile Lands. Citizens are reminded to maintain their tithes, stock underground shelters, and report any neighbor who blasphemes the Militia.',
      'The article has been circled twice in red grease pencil. Someone lived in this room for weeks after the broadcast stopped.',
    ],
    highlighted: [
      'United Lands of the Son · Capital: New Rome · Blessed Militia.',
      'Project to permanently close off the Unfertile Lands (circa 1954).',
    ],
    discLayerTitle: 'HANDWRITTEN ON THE BACK OF THE CLIPPING',
    discLayerText:
      '"They lied about the cleansing. The Militia ran north to the towers. The sky turned blue three days after the sirens quit. Whatever is behind Door 7 followed me down the shaft."',
    boardTitle: 'New Rome Newspaper Clipping',
    boardTag: 'ROOM 2',
  },

  blue_shelter_book: {
    id: 'blue_shelter_book',
    code: 'DOC-E093-B4',
    title: 'SURVIVOR LEDGER (BOUND)',
    date: 'WINTER 1954',
    location: 'Bunker Room 2 · Crate Desk',
    summary: 'Water-stained notebook beside dried bottles and tabletop tube radio.',
    body: [
      'DAY 19: Radio only plays the hymn loop now. Faithful OS bell every hour, then dead carrier.',
      'DAY 24: Brown wax started leaking through the ceiling vent in Room 1. It smells warm, like a radiator in a wet basement. I pushed the steel shelves across Door 7.',
      'DAY 27: It does not bang on the door. It only waits for you to listen.',
    ],
    highlighted: [
      'Brown residue leaked through Room 1 ceiling vent.',
      'Pushed the steel shelves across Door 7 — "It only waits for you to listen."',
    ],
    discLayerTitle: 'PRESSED BETWEEN THE LAST PAGES',
    discLayerText:
      '"The green fields west of here have a farmhouse with a deeper cellar. If anyone finds the hole after me — follow the green tint, not the blue."',
    boardTitle: 'Survivor Shelter Ledger',
    boardTag: 'ROOM 2',
  },
};

export const DOCUMENT_LIST: GameDocument[] = Object.values(DOCUMENTS);
