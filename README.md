![Neon Thread: Thread the city at light speed.](public/assets/img/og-image.jpg)

# Neon Thread

> **Thread the city at light speed.**

[![Play Neon Thread](play-the-game.svg)](https://neon-thread.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/neon-thread/)

A flight through a neon city at night, built with three.js. You only turn left and right: the ship does the rest, and it gets faster the further you go. Your light trails out behind you, stitched between the towers.

Pass within 3 m of a wall and the thread glows, with a chime that climbs each time. Five of those fill your boost. Fire it and you break the sound barrier for three seconds, and go straight through whatever is in the way. Ten near misses in a row, without hitting anything, make a stitch worth 500 m.

You start with three lives, and get another each time you reach a new district. After a hit the ship fades in and out for a moment, and nothing can touch it. When you run out, you see the city from above, and follow your thread through it from the start to where the ship stopped. Drag to look around, or tap to fly again.

| | Touch | Tilt | Keyboard |
| --- | --- | --- | --- |
| Turn | Hold the left or right side, and slide to ease off | Tip the left or right edge down | ← / → or A / D |
| Boost | Tap with a second finger, or the round button | The same | Space |
| Pause | Button, top right | | P or Escape |
| Mute | Button, top right | | M |

Tilt is off until you turn it on from the pause menu on a phone or tablet. It needs https, and iOS asks for permission first.

- **Free flight:** a new city every time. Each district you reach gives you a new place to start from and a new colour of thread.
- **Today's city:** the same city for everyone, until midnight.

| District | From | What's new |
| --- | --- | --- |
| Lower Docks | 0 km | Wide streets |
| Glass Mile | 2 km | Long canyons between glass towers |
| Night Market | 5 km | Slaloms, and neon signs hanging in the way |
| The Foundry | 9 km | Towers that slide from side to side |
| Skyline | 14 km | All of it at once, at full speed |

A tunnel joins each one to the next, and after Skyline they come round again.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the city, the flight and the rules, with an autopilot that flies 30 km from the start of every district. `npm run build` type-checks and builds `dist/`.

Add these to the URL to jump to a view:

- `?seed=7` picks the city. The same seed is always the same city.
- `?from=5` starts that many kilometres along, straight away.
- `?bot` flies by itself.
- `?stats` shows the frame rate and flight numbers.
- `?touch=1` uses the lighter drawing settings for phones.

Runs with `?seed`, `?from` or `?bot` don't count towards your best. `window.game` is available in development.

## How it works

- `src/sim/`: the city, the flight and the rules. It doesn't use three.js and runs on a fixed 120 Hz step, so tests can replay it exactly.
- `src/game/`: the buildings, the ship, the thread, the synthesised sound, and the camera and game loop (`Game.ts`).
- `src/ui/`: the menus and everything else drawn over the city.

**There is always a way through.** The city is made from the seed in rows 40 m deep, as you reach them. Before any buildings, `City.ts` lays a safe line that the ship can follow at that speed, and nothing is built on it. The lamps along the road show where it goes. Tests check 500 cities, 30 km of each.

**The buildings** are one box drawn thousands of times. Their windows, ledges and lit edges are worked out in the shader from a few numbers for each block.

If a device can't keep up, the game draws fewer pixels, and then drops the glow. With *Reduce motion* turned on, the camera doesn't roll, shake or widen.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds and deploys the game on every push to `main`. Set the repository's Pages source to **GitHub Actions**. It gets the public URL and base path from GitHub, so it works at a repository path and at a custom domain. To build for a particular URL by hand:

```sh
VITE_SITE_URL=https://example.com/neon-thread/ npm run build -- --base=/neon-thread/
```

The build also emits `sw.js`, which stores the whole game so that it plays offline after the first visit (on https or localhost).

## Assets

The city and the ship are built in code, and the sound is synthesised, so there are no models, textures or recordings to download. For the logo, icons, social card and launch images, see [docs/artwork.md](docs/artwork.md).

- Lettering in the game: [Barlow](https://github.com/jpt/barlow) (SIL Open Font License).
