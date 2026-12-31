# Grab and Launch: milestone 1

Third-person browser game on Babylon.js, Havok, TypeScript and Vite. One grey-box plaza.

```sh
cd game
npm install
npm run dev      # play at the printed URL
npm test         # headless, against real Havok physics
npm run build    # static files in dist/, works from any sub-path
```

## Controls

| Action | Mouse and keyboard | Controller |
| --- | --- | --- |
| Move / aim | WASD / mouse | Left stick / right stick |
| Grab, release to launch | Left click | RT |
| Jump | Space | A |
| Dodge (no damage while it lasts) | Shift | B |
| Pause | Esc | Menu |

Pausing frees the mouse and shows the tuning sliders, the load test and a room reset. Slider values are saved.

## Where things are

| Path | Holds |
| --- | --- |
| `src/data/*.json` | Enemy, prop, player and plaza stats |
| `src/input/bindings.ts` | Named actions; the only file that mentions keys or buttons |
| `src/abilities/Ability.ts` | Ability interface and the four slots; `GrabAbility` fills the first |
| `src/core/events.ts` | `grab`, `throw`, `impact`, `death` |
| `src/core/tuning.ts` | Slider definitions and defaults |
| `src/Game.ts` | The simulation, with no DOM access |
| `src/main.ts` | Page wiring: renderer, pointer lock, pause |

## Extending

- **New prop:** add an entry to `props.json` and place it in `plaza.json`. With a `weight` it is a grabbable body; without one it is fixed scenery.
- **New ability:** implement `Ability`, then `game.abilities.equip(1, ability)`. Slots 2 to 4 listen to `ability2` to `ability4`, which have no keys bound yet.
- **Carry limit, hold distance, camera:** `player.json`.

A swing throws the body out to the side of the swing and curves it back, so it still lands on the reticle.
