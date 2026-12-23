# 12 - Yellow: looking

Status: **Implemented** 2026-12-23 (D-076 to D-078). Replaces the old Yellow completely.

Yellow is about looking, and each floor has a different rule about it.

## Flow

| Floor | The rule | What you do |
| --- | --- | --- |
| **+115, the office** | The copies of you only move when nobody is looking | Find three ringing telephones in a maze of cubicles. Each reads out one number of the safe. After each one the power goes and the walls move, except close to you |
| **−54, the archive** | The Auditor only moves when somebody looks at it | Look, to draw it away from the safe. Then keep your eyes off it, go round, and dial. Taking the gun brings the copies down, so both rules apply at once |
| **−110, the deck** | The Eye holds whatever it looks at, you included | Race your own copy along two walkways. If it gets there first, it is you |
| **−110, the glass** | The Eye holds everybody | It lines you up in front of an office full of you. Shoot it and you can move. So can they |

## The office

- While the hymn plays, the copies are staff. They sit, type and walk past.
- Running uses the tape up 2.2 times as fast. Running in the silence keeps the hymn from coming back and makes the copies faster than you.
- The telephones are dead during the silence. It has to be survived, not run through.
- You blink every 4.6 seconds. Teammates do not all blink together.

## Together

- One player can fly the Eye from the OVERWATCH desk. It holds every copy it sees and never blinks, and it stays where it is left. The pilot cannot see their own chair.
- Any player's look counts. On −54 that is a problem: one careless glance moves it for everybody. It can also be used to draw it away.
- The lift leaves 14 seconds after the first person gets in, and takes everyone. The dead are standing in it when the light comes back.
- On the deck every player has their own copy. Holding a friend's is a choice.

Alone, two catches in three only cost you your place. The third takes you Inside.

## What was tested, by bots

| Check | Result |
| --- | --- |
| Solo, start to hub, walking and careful | Pass, no catches, about 3:30 for a bot that knows the way |
| Solo, sprinting through every silence | One of three runs was caught twice. The office took 68 to 97 s, against 91 to 100 s when careful |
| Never looking at the other walkway on the deck | Loses the race every time |
| 2, 3 and 5 clients, start to hub | Pass, every client agreed on the state throughout |
| 3 clients with 160 ms added to every message, one flying the Eye | Pass. States differed only while a message was on its way |
| Falling through the deck; running out of time at the glass (solo, set up with debug actions) | Pass, each restarts its part |
| Joining late in the office; the pilot's browser closed in flight | Pass |
| One death in the office and on the deck; everybody dead on each floor before the glass | Pass |

## What still needs people

- Whether it is frightening, and whether the maze loses people. The bots knew every route.
- Whether the lengths are right: `TAPE`, `quietFor` and `RUN_COST` at the top of `yellowTestWorld.ts`.
