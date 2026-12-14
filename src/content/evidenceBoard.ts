export interface DeductionRecipe {
  id: string;
  pair: [string, string]; // two evidence IDs (document or memory IDs)
  title: string;
  conclusion: string;
  unlockNote: string;
}

/**
 * Hub Evidence Wall deduction recipes (D-028).
 * Pin two discovered evidence cards together in Annex 093 to confirm conclusions.
 */
export const DEDUCTION_RECIPES: DeductionRecipe[] = [
  {
    id: 'ded_world_collapsed',
    pair: ['blue_cairn_plate', 'blue_newspaper_clipping'],
    title: 'THE HOLY UNION FELL AROUND 1954',
    conclusion:
      'The plains beyond the mirror are an "Unfertile Zone" of the United Lands of the Son. The Militia’s propaganda claimed the Unclean were being cleansed, yet the entire civilization stopped around 1954.',
    unlockNote: 'Logged to Annex 093 Dossier · Act 1 Lead: Green Farmland',
  },
  {
    id: 'ded_sludge_and_door7',
    pair: ['blue_d20384_clipboard', 'blue_shelter_book'],
    title: 'SOMETHING FOLLOWED THE SURVIVOR DOWN',
    conclusion:
      'The brown melted-plastic sludge pouring into Room 1 and the barricaded 7th Door belong to the same presence. It did not break the shelf—it waited behind the crack for someone to listen.',
    unlockNote: 'Logged to Annex 093 Dossier · Unclean Behavior Confirmed',
  },
  {
    id: 'ded_attention_rule',
    pair: ['mem_corridor_d20384', 'mem_room2_survivor'],
    title: 'ATTENTION IS THE BAIT',
    conclusion:
      'Pure Tears created the Unclean, and everyone they absorb stays conscious inside. Listening to memories pulls their attention straight toward your room.',
    unlockNote: 'Logged to Annex 093 Dossier · Field Protocol Updated',
  },
  {
    id: 'ded_watchers_untouched',
    pair: ['hub_agent_note', 'mem_barren_hole'],
    title: 'THE MIRROR OPENS BOTH WAYS',
    conclusion:
      'The 37 achromatic Watchers standing behind the Entry Mirror are untouched by the blue world light, and the disc reactivated Annex 093 on its own at 04:00. Something on the other side is watching the glass.',
    unlockNote: 'Logged to Annex 093 Dossier · Next Crossing Authorized (Green)',
  },
];
