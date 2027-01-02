# Grab and Launch: The Long Day

Third-person browser game on Babylon.js, Havok, TypeScript and Vite. Escape a sealed city through four districts by throwing everything in it, by being quicker than everyone in it, or by setting it on fire. Every capture resets the day; you keep what you remember.

Where all of this is heading: [VISION.md](VISION.md).

```sh
cd game
npm install
npm run characters   # once: download and convert the characters
npm run dev      # play at the printed URL
npm test         # headless, against real Havok physics
npm run build    # static files in dist/, works from any sub-path
```

## Three kinds of power

Each day starts with a choice. All three are open from the first run, and each fills the same four controls.

| | Gravity: move enemies | Time: move yourself | Elements: change the ground |
| --- | --- | --- | --- |
| 1 | Grab and launch | Rapid strikes: close in and hit, every fifth blow sends them flying | Bolt: fire, water or storm, and some of it stays where it lands |
| 2 | Burst | Slow time around you, or leave a field of it | Cast: an eruption at the reticle |
| 3 | Hover | Dash in the air; they shoot at where you were | Surge: thrown up, everyone below off their feet. Adds water |
| 4 | Singularity | Time stop | Cataclysm across the block. Adds storm |
| The Warden | Tear it loose, throw it over the side | Slow time, strike it apart | Flood it, strike it with storm, three times |

- **Water and storm** run from one to the next as a chain shock. **Fire and water** make steam nobody sees into. **Fire and storm** make fire that walks after people.
- **Suppressor fields** stop every power. Fists still work in them, more weakly.
- **Cards** belong to one tree or to all of them. Only those that fit are offered.

## A run

1. Four districts: downtown, the underground, the rail yard, the bridge. Each is three of four blocks in random order, then a boss.
2. Each block ends at a gate held by two red locks. Thrown bodies, blows and bolts break them; bullets do not.
3. Past the first two gates of a district: choose one of three modifiers and get 35 health back.
4. Each boss before the bridge gives the next of your four powers.
5. Heat rises with time and takedowns and brings more enemies. At 100 the Warden comes and cannot be hurt until the last fight, where it has to be broken and then finished in the way of your powers.
6. At zero health the day starts over with a story scene. Fragments, spent in the lab, buy health, dodges, rerolls and twelve more modifiers.

**Remembered dangers.** Each block has something that goes wrong at a set time. The first time there is about half a second of warning. Once it has happened to you, a violet mark shows it four seconds ahead.

| District | Boss | How it is beaten |
| --- | --- | --- |
| Downtown | Riot Captain | Make him charge into something solid |
| The Underground | Drone Controller | Take down the linked drones; he falls |
| Rail yard | Suppressor Commander | Powers fail inside his field. Throw from outside it, or drop a container on him |
| The bridge | The Warden | Break it, then finish it: see the table above |

## Downtown, and on from there

On the title page, apart from a run across the districts. One day in the look the whole game is heading for (see [VISION.md](VISION.md)), through four places: **downtown → the underground → the rail yard → the bridges**. Each is closed off, and four ways seem to lead out of it. Each way is worked by breaking two locks.

- **Three of four are dead ends**, whatever powers you have. Each pays for finding out, and each leaves a hint at the one that works.
- **Every alarm at a dead end seals the right way** for a while, three minutes downtown and one elsewhere, and brings more agents.
- **The right way takes its time to open.** After downtown, a boss comes to stop you: hold out, beat it, or slip past.
- **Time, fragments and cards go with you** to the next place. Zero health at any point puts you back downtown.
- **What you found out stays.** The next day starts with it on the map: a violet cross for a dead end, a green tick for the way out.
- Places, timetables and signals are the same every day. Agents, reinforcements and cards are not.

<details>
<summary>Which way is which (spoils it)</summary>

| Place | The way out | Dead ends | Who comes |
| --- | --- | --- | --- |
| Downtown | Quarry Street station: the next train has to stop, be on the platform | River bridge, subway, checkpoint | |
| The underground | Blue line: through the flood gate | Stairs to the street, pump room, red line | Drone Controller |
| The rail yard | Freight train: get on the flat wagon | Truck gate, engine shed, storm drain | Suppressor Commander |
| The bridges | Tour boat: get on board | Lower street, river lock, expressway | The Warden |

</details>

## Controls

| Action | Mouse and keyboard | Controller |
| --- | --- | --- |
| Move / aim | WASD / mouse | Left stick / right stick |
| First power: grab and release to launch, strike, or throw bolts | Left click | RT |
| Second: burst, slow time, or cast. Burst and slow time do one thing on a tap, another when held | Right click | LT |
| Jump; in the air, hold to hover, or press again to dash or surge | Space | A |
| Fourth: singularity, time stop, or cataclysm | Q | Y |
| Another element | E, or 1 to 3 | RB |
| Dodge (no damage while it lasts) | Shift | B |
| Choose powers or a card | Mouse or A / D, then click; or its number | Left stick, then A |
| Other cards, once bought | R | X |
| Lock on, let go | Middle click or F | Press right stick |
| Next target while locked on | Flick the mouse | Flick the right stick |
| Pause | Esc | Menu |

Menus work with the mouse, the arrow keys and the controller. While locked on to something that cannot be lifted, grab takes the nearest loose thing ahead.

The first visit opens with the character creator and a short walk downtown; hints appear the first time each thing comes up. Settings hold volumes, mouse and stick speed, aim assist, inverted aim, vibration, field of view, camera shake and graphics quality. High quality has shadows that are sharp where a body touches the ground and soften with distance; medium has evenly soft ones, low has none. High also darkens corners and the ground under things (ambient occlusion) and mirrors the city in wet asphalt. On automatic, quality steps down when frames take too long. Everything is saved in the browser.

Add `?debug` to the address, or press the key left of 1, for the tuning sliders, a switch for each effect and test buttons: measure speed, load test, break locks, random modifier, next power tree, next power tier, next district, full heat, fragments, new run.

**Measure speed** plays six fixed scenes at every quality level, in a world of its own, and tells how long frames take and what each effect adds. Results go into [RENDER_LEDGER.md](RENDER_LEDGER.md).

## Where things are

| Path | Holds |
| --- | --- |
| `src/data/*.json` | Player, enemies, props, scenery, modifiers, heat, power tiers, lab, story, and four districts with their blocks |
| `src/city/` | The day in the city: what a place consists of (`Place.ts`), all of them (`places.ts`), downtown (`ways.ts`, `loop.ts`), `underground.ts`, `railyard.ts`, `river.ts`; getting out of one (`Escape.ts`); street plan, towers, signs, rail, traffic, signals, pedestrians, wet ground |
| `src/run/` | What every day has in common (`Day.ts`), and one attempt across the districts: gates, picks, heat, reinforcements, the ending; the wake scene, lab and saved profile |
| `src/world/` | Turns block data into a level; gates; enemy pathing; trains; timed dangers |
| `src/entities/` | Bodies: player, enemies, shields, ragdolls, the Warden |
| `src/abilities/` | Ability interface and four slots: grab, burst, hover, singularity |
| `src/modifiers/Modifiers.ts` | What each modifier does |
| `src/combat/` | Explosions, warning rings, beams, suppression fields |
| `src/audio/` | Sounds for what the game announces, and the music, played live from `music.json` |
| `src/anim/`, `src/ui/` | Animation, page and menus |
| `src/bench/` | Speed measurement: fixed views, timing, report |
| `src/render/` | Physically based materials, light and sky of each district, shadows, effects, quality levels |
| `src/assets/Cast.ts` | Who wears which body, in which colours, height and build |
| `src/input/bindings.ts` | Named actions; the only file that mentions keys or buttons |
| `src/core/events.ts` | Everything the game announces: grab, throw, impact, death and more |
| `src/Game.ts` | The simulation, with no DOM access |
| `tests/bot.ts` | A scripted player, for finding stuck enemies and checking difficulty |

## Extending

- **Block:** add an entry to `blocks` in a `district*.json`. Positions are `[x, z]` from the block's entrance; a block is 48 m long and 40 m wide. The tests check that enemies and drop points have floor and a route.
- **Character:** colours, build and height go in `looks.json`; `others` lists looks to mix in at random. To use another body, change its `id` in `tools/characters/cast.mjs`, adjust `zoneOf` to its colours, and run `npm run characters` again.
- **Prop:** add it to `props.json`. With a `weight` it can be grabbed; without one it is fixed.
- **Material:** `finishes.json` says how rough and how metallic each finish is, and which finish every model, floor and part of a person has. A new model needs a line there.
- **Place in the city:** write a `Place` with its four ways and a layout, add it to `PLACES` in `src/city/places.ts` and name it as `next` of the one before. `testPlace` in `tests/place.ts` checks that everything can be reached, that dead ends pay and hold, and that the next day is shorter.
- **Light:** `WEATHER` in `src/render/setupRendering.ts` holds sun, sky, fog, surroundings and softness of shadows for each district. What shiny things reflect is worked out from the same values.
- **Something new to see in a fight:** if it is not in the scene from the start, add it to `src/render/Rehearsal.ts`, or the game stutters the first time it shows.
- **Ambient occlusion:** reach, strength and fading distance are at the top of `src/render/occlusion.ts`; how closely it looks is in `quality.ts`. It only holds back light from the surroundings, never the sun.
- **Modifier:** add its text to `modifiers.json` and its behaviour to `Modifiers.ts`.
- **Enemy:** stats go in `enemies.json`. New behaviour is a subclass of `Enemy`, named in `createEnemy.ts`.
- **Ability:** implement `Ability` and put it in `powers` in `Game.ts`. Slots 1 to 4 listen to `grab` and `ability2` to `ability4`. Names and texts are in `powers.json`.
- **What lies on the ground:** kinds, how long they last and what they do to each other are in `src/combat/Ground.ts`, how they look in `src/render/GroundLook.ts`.
- **Time:** the player runs on full time, everything else on `player.world` times its own `pace`. Anything that moves by itself has to use the time step it is given, or it ignores slow time.
- **Hint:** text goes in `hints.json`, and when it shows in `Coach.ts`.
- **Sound:** put an MP3 in `src/audio/files/`, name it in `sounds.json`, and play it from `Soundtrack.ts`. A prop's `sound` says what it is made of.
- **Music:** each district has a tempo, a root note, four chords and a bass line in `music.json`. Layers join in as heat rises.
- **Head or outfit for the hero:** add it in `tools/characters/parts.mjs`, name it in `creator.json`, and bake.
- **Story:** scenes play in order from `wakes` in `story.json`, one per awakening; `again` repeats after the last.

## Art

Characters and animations come from the [OpenGame Game Character Database](https://opengame.io/gcd):

| In the game | Character |
| --- | --- |
| Hero | Istra Ember of Quarry, with heads and outfits from others |
| Agents, one of two at random | Istra Ember of Switchyard, Neri Gale of Switchyard |
| Riot unit | Kestrel Braid |
| Riot Captain | Demir Aslan |
| Marksman | Rhea Bracket |
| Suppressor | Neri Flint of Glasshouse |
| Drone Controller | Sorel Flint of Glasshouse |
| Suppressor Commander | Venn Flint of Quarry |
| Pedestrians | Layla Salameh, Daniel Quay, Earl Yazzie, Boleslaw Kaminski, Dario Marsh, Valeria Mamani |

They are free to use in a game but may not be redistributed, so they are **not in this repository**. `npm run characters` downloads them, cuts them from about 195,000 triangles to between 7,000 and 16,000 (pedestrians to 2,200, and 600 from afar), and writes `src/cast/`, which git ignores. Behind a proxy, set `NODE_USE_ENV_PROXY=1`. Without the models the game still runs, with the KayKit people below, but there is no character creator.

`npm test` uses the KayKit people. `CAST=1 npm test` plays the same tests with the downloaded ones.

The hero is put together from a head and an outfit, cut from several of these characters: eight heads and four outfits, with colours for skin, hair and three zones of clothing. Face and hair come as one piece.

`src/assets/` is baked by `tools/bake_assets.py` from the [KayKit](https://kaylousberg.com/game-assets) City Builder, Adventurers and Prototype packs by Kay Lousberg, released under CC0. Shields, drones, the Warden and some street furniture are generated by the script. To rebuild: `python3 tools/bake_assets.py <folder with the packs>` (needs numpy and Pillow).

## Sound

The effects and ambience in `src/audio/files/` come from the npm package [game-sound-effects](https://www.npmjs.com/package/game-sound-effects), whose sounds are released under CC0. The music is synthesised in the browser; there are no music files.
