# 04c - Violet Test World Sketch (`E-093 · Violet Test` — Act 2)

Status: **Phase 1 Blender Assets & Phase 2 Playable Level Violet Implemented** (2026-12-14, locked in **D-052**). Runnable via Title Screen (`ENTER VIOLET TEST`) or Annex 093 Hub canon progression (`Blue → Green → Violet`).

This document captures the visual architecture, spatial coordinates, GLB asset breakdown, named interactive nodes, and horror beats for **Level Violet ("Downtown & X.E.A. Research Partners Inc.")**, authored in Blender 5.3 (`models/scripts/build_violet_test.py` -> `models/blend/violet_test.blend`) in strict alignment with `04a-art-direction-spec.md`.

---

## Core Mood & Visual Identity

**One-line feel:** *A silent, violet-cast 1950s modernist Manhattan canyon where streamlined cars without steering wheels rot full of dark brown matter—ascending inside X.E.A. Research Partners Inc. from a hasty abandoned corporate lobby to a dusty 114th-floor lookout and an uncannily sterile 74th-floor Purificationist clinic hiding six containment capsules, before a desperate street sprint beneath a bellowing expressway Unclean.*

Design principles:
- **1950s social/architectural spine with anachronistic advanced tech:** Mid-century modernist travertine/curtain-wall skyscrapers, walnut reception desks, and 1953 clinic signage contrasted against steering-less GPS coupes, ultra-thin touch keyboards, towerless `Faithful OS` flatscreens, and a dead 60"+ LCD TV.
- **1974 Cold War surplus escort (no modern SWAT):** The 4-person armed escort team matches `04a-art-direction-spec.md`—steel M1 surplus helmets over khaki-olive rubber brass-eyepiece gas masks, waxed-canvas jackets, leather ammo webbing, wireless video transmitter backpacks with whip antennas, shoulder cameras, and wood-and-steel automatic battle rifles.
- **Tether-to-wireless degradation:** Once the escort team arrives and removes the tether harness, placing the tripod **Wireless Video Receiver** at the mirror exit introduces canon wireless interference into the PS1/VHS feed.

---

## Key Design Views (EEVEE Reference Renders)

### 1. Downtown Street Canyon, 4 Streamlined Cars & X.E.A. Facade
![Downtown Street & Cars](reference/violet-test/01_downtown_street_cars.png)
- Bare violet-tinged New York–style avenue lined by towering mid-century skyscrapers (`42m–114m`) and dead streetlamps.
- **3 Contaminated Streamlined Cars (`V_CarDirty_1..3`):** Grimy retro-futuristic aerodynamic coupes packed solid with viscous dark-brown organic matter (with `V_CarDirty_1_WipeGlass` wipeable window and foul seepage underneath).
- **1 Immaculate Unlocked Car (`V_CarClean`):** Spotless silver-blue streamlined coupe with hinged driver door (`V_CarClean_DoorL`).
- **Wireless Video Receiver (`V_WirelessReceiver`):** Olive-steel tripod beacon with dish, whip antenna, and red carrier LED marking the mirror exit.
- **X.E.A. Research Partners Inc. (`Y = 22`):** Ajar etched glass double doors (`V_LobbyDoorL`, `V_LobbyDoorR`) bearing `"X.E.A. RESEARCH PARTNERS INC."` beneath an unpowered magnetic lock (`V_MagLock`).

### 2. Inside the Immaculate 4th Car — Blank GPS Dashboard & Peering Entity
![Car Interior Dashboard](reference/violet-test/02_car_interior_dashboard.png)
- Enterable spotless cabin void of steering wheel, pedals, or ignition—only a smooth contoured dashboard (`V_CarClean_Dashboard`) housing **4 recessed blank dark-glass GPS screens (`V_CarClean_GPS_0..3`)**.
- **Unnoticed Watcher Beat:** While panning inside the car waiting for Control and the escort team, a dark achromatic Watcher silhouette peers silently through the passenger glass.

### 3. X.E.A. Corporate Lobby — Faithful OS Terminal & Twin Elevators
![X.E.A. Lobby](reference/violet-test/03_xea_lobby_faithful_os.png)
- Curved 7-segment walnut-and-steel **C-shaped receptionist desk**, rolling chair pushed far back (`V_LobbyChair_*`) as if abandoned in panic.
- **Lobby `Faithful OS` PC (`V_LobbyPCScreen` + `V_LobbyKeyboard`):** Powered-on login prompt with zero tower/power button and a 1.2cm ultra-slim touch-sensitive keyboard slab (1 failed login attempt triggers lockout & shutdown).
- **Twin Elevators (`Y = 40.8`):** Left elevator (`X = -3.0`) broken open into a dark empty plunging shaft with guide rails & snapped dangling cable; right elevator (`X = +3.0`) functional with sliding doors (`V_LobbyElevR_DoorL/R`), walk-in cab, and touch keypad missing floors **13** and **113**.

### 4. 114th Floor Dusty Observation Lounge & Brown-Splashed Skyline
![Floor 114 Lounge](reference/violet-test/04_floor114_lounge_skyline.png)
- Mounted high at `Z = 82.0m` looking out over the real surrounding skyscrapers!
- Multiple **dust-coated mid-century couches**, walnut coffee tables, and a dominant unpowered **60"+ wide-screen LCD TV (`V_F114_LCDTV`)** directly facing the elevator core.
- **Opposite Open Casement Windows:** South windows overlook gray/violet skyscrapers splashed with hardened gelatinous brown growths and shattered upper floors oozing brown matter; North windows overlook the city edge and the encircling raised expressway where a colossal half-body Unclean crawls out of sight.
- Returning to the elevator reveals **`V_F114_Btn74Glow`** already illuminated for **Floor 74**.

### 5. 74th Floor — Dr. Borisizki, Blessed Purificationist's Clinic
![Floor 74 Clinic Waiting Area](reference/violet-test/05_floor74_clinic_waiting.png)
- **Waiting & Reception Area:** 1953 sign-in sheet (`V_F74_SignInSheet`), powered **Praying-Hands `Faithful OS` PC (`V_F74_PCScreen`)** with year folders & 3-button mouse (`V_F74_MouseMidBtn`), Dr. Borisizki notepad (`V_F74_Notepad`), and the crimson-and-cream **`THE LORD'S TEARS` binder (`V_F74_LordsTearsBinder`)**.
- **Doctor's Entry Door (`V_F74_DoctorDoor`):** Sketched with a crucifix and `"DR. BORISIZKI / BLESSED PURIFICATIONIST"`, opening into an uncannily pristine **white dust-free hallway**, two typical examination rooms with **empty open medicine cabinets (`V_F74_MedCabW/E`)**, and a reinforced key-coded security door (`V_F74_KeyCodeDoor`) rigged with the escort team's **C4 charge (`V_F74_C4Charge`)**.

### 6. 74th Floor — Vast Purification Containment Capsule Chamber
![Floor 74 Containment Capsules](reference/violet-test/06_floor74_containment_capsules.png)
- High-ceilinged (`5.4m`) institutional purification chamber with overhead rusted amber-fluid manifolds and floor drainage grates.
- **Six 3.2m Containment Capsules (`V_Capsule_1..6`)** with front medical chart lecterns (`V_Chart_1..6`, including **Jennifer McZirka** and **Alberious Farafan**):
  - **Capsules 1 & 2 (Broken):** Shattered glass collars pouring glossy brownish-amber pools across the tiled floor.
  - **Capsule 3 (Empty):** Intact drained glass cylinder with dangling breathing hose.
  - **Capsules 4, 5 & 6 (Occupied):** Translucent amber "Lord's Tears" fluid suspending pale low-poly nude human figures fitted with dark breathing masks and overhead air hoses.

### 7. 1974 Foundation Armed Escort Agent (`violet_escort.glb`)
![Armed Escort Agent](reference/violet-test/07_escort_agent_squad.png)
- Articulated low-poly squad model (`37 meshes`, `207 KB`) built strictly to `04a-art-direction-spec.md`: Cold War steel M1 helmet, khaki rubber hood-mask with brass eyepieces & side filter canister, dark waxed-canvas parka, leather ammo webbing, wireless video transmitter backpack + whip antenna, red-LED shoulder camera, and 1960s wood-and-steel automatic battle rifle.

### 8. Expressway Climax — Colossal Crawling Torso Unclean (`violet_unclean_torso.glb`)

> **Superseded by D-068.** The bellowing expressway chase was removed. The walk home is now the listening walk; see `10-second-audit-coop-and-violet.md`. The render is kept as reference.

![Expressway Unclean Climax](reference/violet-test/08_expressway_unclean_climax.png)
- Looking back down the avenue toward the raised South expressway (`Y = -36, Z = 13.5m`): the colossal faceless half-body torso Unclean tilts its blank oval head skyward to bellow, drips glossy brown gel (`V_Unclean_GelDrip_0..5`), and stretches its connected 3-segment elastic arm (`V_Unclean_Arm{Left,Right}_{Upper,Fore,Hand}`) straight down toward the asphalt street!

---

## Exported GLB Assets & Named Interactive Nodes (Ready for Phase 2)

All 6 GLBs are exported to both `models/assets/` and `public/models/` (master scene saved at `models/blend/violet_test.blend`):

| GLB File | Contents | Key Named Animated / Interactive Nodes |
| --- | --- | --- |
| `violet_street.glb` | Downtown avenue, 4 cars, wireless receiver, X.E.A. exterior, skyscrapers + brown growths, South & North expressways | `V_CarDirty_1_WipeGlass`, `V_CarClean_DoorL`, `V_CarClean_Dashboard`, `V_CarClean_GPS_0..3`, `V_WirelessReceiver`, `V_LobbyDoorL`, `V_LobbyDoorR`, `V_MagLock` |
| `violet_lobby.glb` | X.E.A. corporate lobby, C-desk, chair, Faithful OS PC, broken left shaft & functional right elevator cab | `V_LobbyPCScreen`, `V_LobbyKeyboard`, `V_LobbyElevR_DoorL`, `V_LobbyElevR_DoorR`, `V_LobbyElevR_CallPad`, `V_ElevCab_Keypad` |
| `violet_floor114.glb` | 114th floor dusty lounge, 60"+ dead LCD TV, South & North open windows, elevator core (authored at local `Z = 0`, mount at `Y = 82.0` in Three.js) | `V_F114_LCDTV`, `V_F114_ElevDoorL`, `V_F114_ElevDoorR`, `V_F114_Btn74Glow` |
| `violet_floor74.glb` | Dr. Borisizki waiting area, white dust-free hallway, 2 exam rooms, key-coded C4 door, 6-capsule purification chamber (authored at local `Z = 0`) | `V_F74_PCScreen`, `V_F74_SignInSheet`, `V_F74_Notepad`, `V_F74_LordsTearsBinder`, `V_F74_DoctorDoor`, `V_F74_KeyCodeDoor`, `V_F74_C4Charge`, `V_Chart_1..6` |
| `violet_escort.glb` | 1974 Foundation armed escort agent (instantiate ×4 in solo, replaced by remote players in co-op) | `V_Escort_Torso`, `V_Escort_Head`, `V_Escort_ArmL`, `V_Escort_ArmR`, `V_Escort_LegL`, `V_Escort_LegR`, `V_Escort_RifleRec` |
| `violet_unclean_torso.glb` | Colossal faceless expressway crawling torso Unclean | `V_Unclean_Torso`, `V_Unclean_Head`, `V_Unclean_ArmLeft_{Upper,Fore,Hand}`, `V_Unclean_ArmRight_{Upper,Fore,Hand}`, `V_Unclean_GelDrip_0..5` |
