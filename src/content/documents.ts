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

  green_jakulsiv_diary: {
    id: 'green_jakulsiv_diary',
    code: 'DOC-E093-G1',
    title: 'BOUND DIARY OF HERVERF JAKULSIV',
    date: 'CIRCA 1954 · RECOVERED CANON',
    location: 'Green Farmhouse · Underground Bunker Floor',
    summary: 'Leather-bound farmer diary retrieved beside the floor skeleton and empty revolver.',
    body: [
      'A traveling Blessed man traded me this book and told me to build a deeper shelter beneath the cellar and hide from other Blessed. We found his clothes and gear a mile down the road, empty, no body.',
      'The smell of rotting meat came before it did. Trev looked straight at it and screamed. Its featureless head pressed down over him and he vanished right out of his clothes on the cellar stairs.',
      'Opheri, Lisstieria, and I sealed ourselves in the concrete bunker below. The food turned rotten. Something thick and amber forced its way through the wall jack by the ladder. Dozens of faceless things circle the farmhouse every night. She will be first, then my wife, my love, then me.',
    ],
    highlighted: [
      'Trev vanished from his clothes on the cellar stairs.',
      'Something amber forced through the bunker wall jack; three shots left in the revolver.',
    ],
    discLayerTitle: 'SKETCHED INSIDE THE BACK COVER',
    discLayerText:
      '"My grandfather carved this symbol on his necklace and said it meant: run, hide, never go back. The day after he told me the Unclean are everything sinful in us, he was gone. [SYMBOL MATCHES DEEP ENGRAVING ON SCP-093]"',
    boardTitle: 'Jakulsiv Family Diary',
    boardTag: 'GREEN BUNKER',
  },

  green_silver_feathers_clippings: {
    id: 'green_silver_feathers_clippings',
    code: 'DOC-E093-G2',
    title: 'CLIPPED NEWSPAPER ARTICLES (SILVER FEATHERS)',
    date: '1954 · RECOVERED CANON',
    location: 'Green Farmhouse · Underground Bunker Desk',
    summary: 'Three carefully cut newspaper articles documenting the fall of the outlying farmlands.',
    body: [
      'CLIPPING I — OUTLYING FARMS AROUND SILVER FEATHERS UNREACHABLE. The Regional High Father has authorized no investigation. Citizens are instructed to report to their Blessed Voice and stock underground shelters.',
      'CLIPPING II — CONCERN FOR SAFETY AND LIVELIHOOD DECLARED. Blessed Voices across outlying districts have vanished. All farmland residents must evacuate into concrete shelters immediately; scattered Unclean sightings remain unverified.',
      'CLIPPING III — GLORIOUS SONG GOES SILENT. Silver Feathers Militia reports incursions at the perimeter and confirms conventional arms do nothing to the Unclean — only the most holy of implements. Denounce sinful neighbors without delay.',
    ],
    highlighted: [
      'City of Silver Feathers (~4 km from the farm) & Glorious Song fell silent.',
      'Conventional arms have no effect on the Unclean.',
    ],
    discLayerTitle: 'MARGIN NOTE IN RED PENCIL',
    discLayerText:
      '"They stopped answering on Faithful OS three days after Glorious Song went dark. The screen still wakes up with no power cord plugged in."',
    boardTitle: 'Silver Feathers Clippings',
    boardTag: 'GREEN BUNKER',
  },

  violet_chart_mczirka: {
    id: 'violet_chart_mczirka',
    code: 'DOC-E093-V1',
    title: 'PATIENT CHART · CITIZEN JENNIFER MCZIRKA',
    date: '1953 · X.E.A. FLOOR 74 · CAPSULE 04',
    location: 'Dr. Borisizki Clinic · Containment Chamber',
    summary: 'Medical chart mounted on Capsule 04 detailing a three-day cleansing in the Lord\'s Tears.',
    body: [
      'VITALS: STABLE · RESPIRATION ASSISTED · MIXTURE: PURIFICATION BATH (MODIFIED).',
      '"Citizen Jennifer McZirka did suffer a lapse of the heart that did lead her to lay with her neighbor twice upon nights of her husband\'s departure from their home."',
      '"Patient did submit herself into the Lord\'s and our hands for cleansing of mind and body. Prayer administered by High Father Uwalakin and patient submitted to a three day period in the Lord\'s tears to cleanse her system then released in good spirits."',
    ],
    highlighted: [
      'Personality flaws and moral lapses treated as clinical ailments.',
      'Submitted to a three-day bath in "the Lord\'s Tears" by High Father Uwalakin.',
    ],
    discLayerTitle: 'CLIPPED CLINICAL ADDENDUM (DOCTOR\'S HAND)',
    discLayerText:
      '"20 cycles. Brain injury & moral misalignment following hov-ride crash at 18. Mixture adjusted for pregnancy before immersion. Keep intake log sealed from High Fathers."',
    boardTitle: 'McZirka Capsule Chart',
    boardTag: 'FLOOR 74',
  },

  violet_chart_farafan: {
    id: 'violet_chart_farafan',
    code: 'DOC-E093-V2',
    title: 'PATIENT CHART · CITIZEN ALBERIOUS FARAFAN',
    date: '1953 · X.E.A. FLOOR 74 · CAPSULE 05',
    location: 'Dr. Borisizki Clinic · Containment Chamber',
    summary: 'Topmost patient chart on Capsule 05 sentencing a farmer to a week-long Tears bath for blasphemy.',
    body: [
      'VITALS: ELEVATED PULSE · RESPIRATION ASSISTED · MIXTURE: 80% HOLY TEARS SOUL CLEANSING.',
      '"Citizen Alberious Farafan struck out at a High Father during a sermon, blaspheming that the Lord\'s tears did turn his daughter to be unright in mind and heart thusly laying blame for her whoreish activities at the feet of the High Father and his blessing."',
      '"With no proof of these blasphemes the Forgiving Judge and the Punishing Judge did agree that Alberious Farafan should bathe in the Lord\'s tears himself for a week to be cleansed of mind and soul thus to prove his daughter\'s ways are fault of not The Fathers Hands and to give him peace of self."',
    ],
    highlighted: [
      'Blamed the Lord\'s Tears for changing his daughter; struck a High Father.',
      'Sentenced by the Forgiving & Punishing Judges to a week in 80% Tears.',
    ],
    discLayerTitle: 'SCRATCHED IN PENCIL ON REVERSE',
    discLayerText:
      '"Farmer from outside Silver Feathers. Lost kin to an Unclean; High Fathers denied compensation. H.F.T. stock running dry—may have to go through the Dark."',
    boardTitle: 'Farafan Capsule Chart',
    boardTag: 'FLOOR 74',
  },

  violet_lords_tears_binder: {
    id: 'violet_lords_tears_binder',
    code: 'DOC-E093-V3',
    title: 'BINDER: "THE LORD\'S TEARS"',
    date: '1953 · RECOVERED CANON LEDGER',
    location: 'X.E.A. Floor 74 · Reception Desk',
    summary: 'Heavy crimson-and-cream clinical ledger recovered from Dr. Borisizki\'s reception desk.',
    body: [
      'LEDGER OF BLESSED PURIFICATIONIST DR. BORISIZKI — FLOOR 74 CLINICAL FORMULATIONS.',
      'ENTRY 14-B: Jennifer McZirka (20 cycles) — Tears bath administered for moral misalignment. Medical officer notes seven private visits prior to immersion; dosage altered accordingly.',
      'ENTRY 19-A: Alberious Farafan — Sentenced to 80% Holy Tears bath after confronting High Father over Unclean losses near Silver Feathers. Three wounded Blessed Militia placed on 75% Nutrient / 25% Blessing mixture (identities withheld).',
    ],
    highlighted: [
      'Dr. Borisizki\'s Purificationist clinic dosed both civilians and Blessed Militia in "the Lord\'s Tears".',
      'Pure Tears concentrations escalate from "cleansing" toward catastrophic restructuring.',
    ],
    discLayerTitle: 'TUCKED INSIDE THE BACK COVER',
    discLayerText:
      '"Do not step off at 13 or 113. The shafts were framed and sealed when the capsules failed. The amber leaks downward into the street."',
    boardTitle: '"The Lord\'s Tears" Binder',
    boardTag: 'RECOVERED',
  },
};

export const DOCUMENT_LIST: GameDocument[] = Object.values(DOCUMENTS);
