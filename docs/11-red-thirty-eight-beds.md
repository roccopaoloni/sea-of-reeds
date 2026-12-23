# 11 - Red: thirty-eight beds

Status: **Implemented** 2026-12-23 (D-073 to D-075). Replaces the old Red completely.

The game keeps repeating one number. Red is where it comes from: a cheap hotel, a night watchman, a fire, and a street door that locked behind him. You do his last round again.

## Flow

| Part | What happens |
| --- | --- |
| **The discs** | The round room goes dark. Where one disc was missing there is a door: 38 |
| **The round** | Walk the dormitory to the clock while thirty-seven men sleep. Turn the key in it and the breathing stops. On the way back to the desk, whoever you have passed is looking at you, then standing |
| **The fire** | Take the key. The lamps go, the beds are empty, and all thirty-seven are packed against the far door. You have to walk through them to unlock it. Then every head turns |
| **The doors** | One player has the key. The rest are locked in rooms filling with smoke, and something behind the other doors knocks and talks too. Two rounds; the key changes hands. A wrong door costs air, a second costs the attempt |
| **The stairs** | Seven floors, in a building that had three. They follow, counting off. Halfway down the counting stops |
| **The street door** | It locks behind whoever goes out |

Alone, the doors work differently: Control's voice comes from all of them, and only the real one has the tone first. In the second round one of the false ones has learned to add a tone, but at the end.

Walking down the stairs is fast enough. Stopping is not.

## Endings

| What you do | Ending |
| --- | --- |
| Go out and walk into the mirror | `unclean` |
| Hold E and break the key off in the lock, staying inside | `clean`. They fill the lobby around you, facing the door, until the count is finished |
| Run out of time on either side, or open the door again from outside with nobody left in there | `lost` |

In co-op each player gets their own ending. Whoever has the key can let people out, go back for them, or walk away with it. Photographs no longer unlock an ending.

## What was tested, by bots

| Check | Result |
| --- | --- |
| Solo, on foot, start to each ending; two wrong doors; running out of air; being caught on the stairs | Pass |
| 2, 3 and 5 clients with 140-220 ms of added delay: roles, wrong door, rescue, stairs, separate endings, everyone back in the Annex | Pass |
| The keyholder's browser is killed while the others are locked in | Found a freeze; fixed (D-075); pass |
| Joining late during each part | Pass |
| Recorded speech over a real call becomes clips that can be played back | Pass |
| Frame time at 1280x720 on the development machine | About 7 ms everywhere, no spikes |

A bot takes about four minutes. In co-op the first parts were skipped with debug actions, and rescues used the real controls.

## What still needs people

- Whether it is frightening. Bots cannot tell.
- Whether players hear the difference between a friend and a clip of a friend, and whether solo players work out the tone.
- Whether the air and the stairs are fair. The numbers are in `redTestWorld.ts` (`deal`, `runStairs`).
