# 10 - Second Audit: Co-op, Violet's Ending, and Everything That Was Funny

> Red was replaced after this audit. Everything here about Red describes the old level; see `11-red-thirty-eight-beds.md`.

Date: 2026-12-23. Follows `09-horror-audit-and-overhaul.md`. Decisions: D-065 to D-071.

Method: the code was read, then the game was played in an automated browser (solo, and with 2, 3 and 5 connected clients), taking screenshots at each set piece. Two questions were asked of everything: *does this frighten, or does it break the spell?* and *is this better with somebody else there?*

## 1. Co-op

| Found | Why it hurt | Now |
| --- | --- | --- |
| Dying meant watching until the round ended | The person who died first had the worst evening | Their lantern stays lit where they fell. Hold E to haul them back on the cable |
| Nothing in the game needed a second person | Five people were playing five solo games | Hauling, the rider and the five-lamp walk all depend on what someone else sees or does |
| Everyone always saw the same scares | Nobody had anything to tell the others | The rider is visible to everyone except its victim. The double is visible only to its victim |
| No way to reach someone without a microphone | Quiet players were cut off | Tug the cable (T, or TUG on touch). Sometimes nobody pulled it |
| The dead had nothing to do | Spectating is dull | They can knock and disturb a lamp. The living cannot tell that from anything else |
| A wipe opened a menu, or left the scene visible behind the card | It let the tension out | Black card, one line, automatic retry together |
| When one player read a document it opened on every screen | Four people were interrupted by the fifth | Only the reader sees it. The rest are told that a unit has stopped to read something |
| A group had to start from Blue every session | Few groups finish in one sitting | The lobby offers CONTINUE at the furthest stage the host reached |

### The rules

- **Hauling:** 5 seconds alone, 2.5 more for each time that person has already been pulled out. Each extra pair of hands adds 65% speed. It is loud, and you cannot do anything else. Monsters ignore the returned player briefly.
- **The rider:** a man stands behind one player. If the others keep looking at him for 3.4 seconds he steps back. If the victim turns first, he has them.
- **The double:** your own last nine seconds, following you, in your suit.

| The microphone check used one fixed loudness | With an open mic, a fan alone gave a silent player away in Violet | `src/net/speechGate.ts` learns the room's background noise. Key presses and coughs are forgiven; about 1.3 seconds of speech is not |
| Under network lag, Violet's ending could start silently for one player | They never heard the rules, then died to them | Whichever message arrives first now starts it with the briefing |

## 2. Violet's ending

The old ending was a giant bellowing on an expressway while you ran and shot at it. It was loud, long, and had no idea in it. It has been deleted.

**The listening walk** replaces it. Control sent four escorts and is counting five.

1. The sky over Vesper Avenue is not the sky. Something is hanging there, and it is blind.
2. While it breathes, its breath covers your footsteps. Walk.
3. The breath stops. It bows down and puts its face in front of one of you. Do not move. **Do not speak: an open microphone counts.**
4. One mistake is a warning. The second time your head is turned to face it, and it takes you.
5. Each silence, one escort's lamp goes out. Nobody screams.
6. All four are gone, and there is still a fifth lamp at the glass. It holds the way open. "After you."
7. In the hub: *Four escorts sent. None returned. Five signed back in.*

There is no gun, no running and no health bar. The host keeps the clock, but each player's own machine judges their feet, so latency cannot kill anyone.

## 3. Things that were funny, tacky or distracting

| Removed | Replaced with |
| --- | --- |
| Mannequins in anime poses with floating "ゴ" characters | Plain mannequins. Two more are there when you look back |
| Garden gnomes, rubber duck, kickable cone, popcorn, talking toaster, cash register | A child's shoes, side by side on the lawn. A cup in the diner, still steaming |
| Coffee that made you run faster | Nothing. You should not be fast here |
| Park spinner you could speed up | It turns by itself |
| Television gags | The house set turns itself off. The shop's sets go dark together |
| Jukebox music | One slow hymn, once |
| Hotel bell joke | You ring it. Something further in rings back |
| Joke toasts and all-caps warnings | A spoken line, or a quiet caption |
| A report screen after each level | One line on black |
| Hub disc that looked like a ball | The carved disc |
| Guards' floating shoulder cameras in the ending | Hidden |
| Reeds like green spikes | Reeds with stems and seed heads |
| Dropped lantern with a solid cone of light | A small lit lens |

## 4. Performance

Violet is now batched in cells. Draw calls on arrival fell from 2735 to 1435, and the frame rate on the development machine went from 43 to 90 fps.

## 5. The walk: every world on foot, no teleports

A bot played the game through real key input: it found its way using the game's own collision, aimed, pressed E, crouched, held still, shot and ran. It found what the teleport tests had missed.

| Found | Fix |
| --- | --- |
| **Yellow: the revolver never hit the Auditor.** The aim check overwrote the camera position, so the line-of-sight test always failed. The fight could not be won with the gun, only by slipping past | The shot is tested from the camera. Checked solo, and from a co-op client |
| Yellow: being caught in the vault repeated forever, with the promised mercy never applied | It stands still for 2.8 s after letting go. The third catch takes you: Inside when alone, a rescue in co-op |
| Yellow: an invisible lip on the inside corner of the collapsing walkway | The walkable area matches the visible floor |
| Blue: "3/4 DOORS" did not say which. It is usually R-2, which refuses you the first time and opens later | The last door is named |
| Violet: skipping the lobby computer left the objective as INTO THE TOWER when you came back down with the binder | THE GLASS |
| Yellow and Red: long or shouting objectives | Shortened to match the rest |

Time the bot took, knowing where to go: Blue 4:00, Green 3:15, Violet 6:55, Yellow 2:50, Red 2:15. A person will take several times longer.

The campaign was walked in two parts: title, hub, Blue, hub, Green, hub, Violet, hub, Yellow; then hub, Yellow, hub, Red and an ending. In the first part the bot kept falling at the walkway corner in Yellow because it mistook the drop for floor. That was the bot, and it passed once corrected.

### The same walk with two connected players

Two bots then walked each world together over a real connection. This found the worst bugs of the audit, because they only appear in long sessions or when two people do things at slightly different times.

| Found | Fix |
| --- | --- |
| **After about four minutes, every teammate froze where they stood, for the rest of the session, in any world.** The crouch value eases towards zero without reaching it. Once it was small enough, the network library refused to send the message, and the error was hidden | `src/net/wire.ts` cleans every number before it is sent. Send errors are now logged |
| **A dead player's camera did not follow the person they were watching.** Hidden bodies stopped updating | Positions update whether or not the body is drawn |
| **Violet: the lift took only whoever pressed the button,** and the ending could start with someone still on floor 74 | One press boards everybody on that floor. The first machine to count everyone in closes the doors for all. The ending waits while anyone is upstairs |
| Red: the final choice said VOTE TOGETHER · 2 PLAYERS | DECIDE TOGETHER |

The first two were confirmed by putting each bug back and watching the test fail.

## 6. What was tested

| Check | Result |
| --- | --- |
| `npm run build` (type check included) | Pass |
| Violet's ending, solo: full walk, one mistake, two mistakes | Pass |
| Violet's ending, 3 clients: phases in step, death, haul, finish | Pass |
| Blue, 2 clients: tug, death, haul, rider, wipe, retry | Pass |
| Blue, 5 clients: join, arrive, see each other, wipe, retry | Pass |
| Yellow with 2 clients: death, haul, wipe, retry. Green: a death and spectating. Red: entry only | Pass |
| The double: appears, blackout, gone | Pass |
| Saved stage, and the lobby's CONTINUE button | Pass |
| Touch layout, and TUG from a touch client | Pass |
| Microphone gate fed silence, two fans, a loud room, typing and recorded speech | Noise never counts; normal speech does. Quiet speech, or speech under a loud fan, can slip through |
| Two- and three-client runs again with 140-220 ms of added one-way delay and random 400 ms stalls | Pass; Violet's ending three times in a row after the fix |
| Two bots on foot through all five worlds, start to exit; Violet and Yellow with 140 ms of added delay | Pass, with teammates in the right place throughout |
| All 259 spoken lines have a recording, with no orphan files | Pass |

Apart from the walk in section 5, these runs used debug teleports to reach each scene. They prove that things work and look right; they are not a playtest. The two-player walks were one world at a time, by bots; a group has not walked the whole game in one session.

## 7. What still needs people

- **Real players.** Nobody but the author of these changes has played them. Whether the listening walk is frightening for five friends on a call, and whether the rider and double appear often enough, can only be answered by watching it happen.
- **Real microphones.** The speech gate was tested with synthetic noise and recorded voices, not with real hardware or with speakers leaking into an open mic.
- **Real connections.** Lag was simulated on one machine. Joining across different home networks and routers was not tested.
- **A full session, start to finish,** at walking pace with a group, to judge pacing across all five crossings.
- **Phones.** The layout was checked at phone size on a desktop, not on a device.
