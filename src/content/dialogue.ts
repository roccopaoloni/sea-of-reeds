export interface SubtitleLine {
  speaker: string;
  text: string;
  durationSec: number;
}

/**
 * Debrief CRT Tape (D-005): ~32-second punchy 6-beat recap of the previous expedition's return.
 * Skippable at any time; audio & subtitles play diegetically in Annex 093.
 */
export const DEBRIEF_TAPE_BEATS: Array<{
  timeSec: number;
  label: string;
  speaker: string;
  text: string;
  crtHeader: string;
  crtSub: string;
  flashRed?: boolean;
}> = [
  {
    timeSec: 0.0,
    label: 'BEAT 1 · MIRROR RIPPLES',
    speaker: 'DEBRIEF TAPE [1972-RED]',
    text: '[TAPE HISS] Mirror surface destabilizes after 1:48 of dead carrier. Service Technician steps back through—calm, completely quiet.',
    crtHeader: 'ANNEX 093 · CAM-02',
    crtSub: 'SUBJECT RETURN · SIGNAL RESTORED',
  },
  {
    timeSec: 5.5,
    label: 'BEAT 2 · CONVULSION',
    speaker: 'DEBRIEF TAPE',
    text: 'Debrief Room B. Subject refuses questions, begins convulsing violently. Two orderlies thrown clear across the table.',
    crtHeader: 'DEBRIEF ROOM B',
    crtSub: 'ENHANCED STRENGTH OBSERVED',
  },
  {
    timeSec: 11.0,
    label: 'BEAT 3 · RECOVERED REVOLVER',
    speaker: 'DEBRIEF TAPE',
    text: 'Subject draws the recovered magnetic-rail revolver from E-093. One staff member goes down immediately.',
    crtHeader: 'ALERT · WEAPON DISCHARGE',
    crtSub: 'RECOVERED ITEM ███-███',
    flashRed: true,
  },
  {
    timeSec: 16.5,
    label: 'BEAT 4 · DOES NOT FALL',
    speaker: 'DEBRIEF TAPE',
    text: 'Security fires two sidearm rounds—heart and upper chest. Subject stays upright. Does not react to pain.',
    crtHeader: 'SECURITY RESPONSE',
    crtSub: 'TWO DIRECT HITS · NO EFFECT',
    flashRed: true,
  },
  {
    timeSec: 22.0,
    label: 'BEAT 5 · GREEN-BROWN FLUID',
    speaker: 'DEBRIEF TAPE',
    text: 'Dark green-brown fluid leaks from both wounds. Smell of wet rot floods the observation glass.',
    crtHeader: 'BIO-CONTAMINATION',
    crtSub: 'UNKNOWN FLUID · SEAL ROOM B',
    flashRed: true,
  },
  {
    timeSec: 27.0,
    label: 'BEAT 6 · STATIC',
    speaker: 'HANDLER (RADIO)',
    text: '[AUTOMATIC FIRE — CUT TO STATIC] "...That’s why they tarped the mirror and walked away. Until 04:00 this morning. Get your kit and cross."',
    crtHeader: 'NO SIGNAL',
    crtSub: 'PROGRAM SUSPENDED · REOPENED 04:00',
  },
];

/**
 * Handler dry radio briefings on the Annex 093 rotary wall phone (D-030, D-033).
 */
export const HANDLER_LINES = {
  hubInitial: [
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'You’re late. Clock stopped at 04:00 when the mirror woke up on its own—nobody touched the tarp.',
      durationSec: 4.5,
    },
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'Check the debrief tape on the desk if you want the short version of why we closed this annex. Grab your lantern and SCP-093 from the pedestal.',
      durationSec: 5.2,
    },
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'The mirror’s locked on the old Blue tether frequency. Cross, follow the steel cable, and bring back whatever is still down there.',
      durationSec: 5.0,
    },
  ] as SubtitleLine[],

  hubReady: [
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'Kit checks out. Disc’s glowing steady—hold it up to documents if the ink looks wrong. Step up to the mirror when you’re ready.',
      durationSec: 4.8,
    },
  ] as SubtitleLine[],

  hubReturned: [
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'You made it back. Cable tension spiked right before you surfaced—tell me that was just the pulley slipping.',
      durationSec: 4.8,
    },
    {
      speaker: 'HANDLER (INTERCOM)',
      text: 'Pin what you found onto the evidence corkboard on the left wall. Once we connect the pieces, I’ll request clearance for the Green crossing.',
      durationSec: 5.2,
    },
  ] as SubtitleLine[],

  blueArrival: [
    {
      speaker: 'HANDLER (TETHER RADIO)',
      text: 'Signal’s grainy... you’re through. Blue plains match D-20384’s old log. Follow the steel tether cable out to the hole.',
      durationSec: 5.0,
    },
  ] as SubtitleLine[],

  blueHole: [
    {
      speaker: 'HANDLER (TETHER RADIO)',
      text: 'There’s the tripod. Clip onto the pulley line to descend into the shaft. Keep your lantern charged—signal drops fast underground.',
      durationSec: 5.2,
    },
  ] as SubtitleLine[],

  blueDoor7After: [
    {
      speaker: 'HANDLER (TETHER RADIO)',
      text: 'What was that screech?! My gauges just redlined—get back up the shaft and return to the mirror now!',
      durationSec: 5.0,
    },
  ] as SubtitleLine[],
};
