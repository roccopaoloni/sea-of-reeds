# 13 - Violet: second pass

Status: **Implemented** 2026-12-24 (D-084 to D-087). Replaces D-069, and the giant and top floor of docs/10.

The city is for playing in. The tower is not. The fun stops at the lobby doors, except for one gnome.

## The city (`violetToys.ts`, `violetOuterCity.ts`)

- A stamp card with 14 things to do: the gnome, a ball and hoop, the toaster, the duck, the swings, the ice cream van, coffee, the till, popcorn, the televisions, the washers, a coin, the piano, and the shop window.
- The mannequins have their poses back, with two new ones. They sometimes change pose when nobody is looking.
- Coffee makes you 20% faster for 80 seconds. After the third cup your hands shake. After that it gets worse.

| Stamps | Reward |
| --- | --- |
| 3 | 6 frames of film |
| 7 | Halvorsen's opens. Stand on the stage inside and strike a pose |
| 10 | Shoes: 8% faster for the rest of Violet |
| 14 | Applause |

The gnome is always further along than you left it. Meet it at three places and it follows you home: it takes the blame for your first mistake in the finale.

## Floor 114 (`violetTopFloor.ts`)

1. The other towers go dark, lamp by lamp, towards you.
2. Something climbs the building.
3. A face fills the window.
4. The glass breaks and a hand comes in. It is blind and goes for noise. A telephone, a coffee machine and a music box can be set off to draw it away.
5. Get to the lift. The fingers come in after you.

## Floor 74 (`violetWard.ts`)

A waiting room, and a board that counts up: NOW SERVING 081. The chairs fill up behind you.

Once you have the binder the lift shuts with the guards inside, and the board calls 093. The lights go on and off. The figures move only in the dark. Take the ticket by the lift and put it on the desk spike, and the board calls 094.

Being caught puts you back by the chairs.

## The walk home (`violetFinale.ts`, `giantIK.ts`)

The rules of D-068 stand. The giant no longer hovers: it crawls over the avenue on its hands, and each hand is planted on the road until it is lifted.

## Together

- Shared: Halvorsen's door, every phase of floor 114, the lures, the ticket and the board.
- Not shared: stamps, coffee, the ball and the gnome. Each player has their own.

## What was tested

| Check | Result |
| --- | --- |
| All 14 stamps and the first three rewards | Pass |
| Tower, solo, 114 to the start of the walk home | Pass, skipping ahead with debug commands |
| Dying on 114 and trying again | Pass |
| Two connected clients: shop, 114, lures, 74, start of the walk home, mistakes counted per player | Pass, on one machine |
| Lift cabs on all three floors, looked at up close | Two flickering edges found and fixed |

Not tested: a person playing it from start to finish, frame rate on a slow machine, two real networks.
