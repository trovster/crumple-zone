![Crumple Zone: How good is your aim?](public/assets/img/og-image.jpg)

# Crumple Zone

> **How good is your aim?**

[![Play Crumple Zone](play-the-game.svg)](https://crumple-zone.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/crumple-zone/)

A waste-paper-basket game, built with three.js. Choose a sheet of paper, crumple it and throw it into the bin, allowing for whatever is blowing in the room. The only score is how many you get in a row.

There are six rooms, each with its own wind, and nine papers: lined, graph, newspaper and six colours.

| Room | What's blowing |
| --- | --- |
| Classroom | An open window, in gusts from the left |
| Staff room | A desk fan, turning from side to side |
| Computer room | An air con unit, steadily down and across |
| Science lab | A vent in the floor, straight up in gusts |
| Corridor | A draught from the fire door, straight at you |
| Sports hall | Two big fans, one from each side |

The air is still when you start. Every basket makes it windier, until it's at its strongest after eight in a row, and a miss brings back the calm. You can see the wind in the air, the curtains, the ribbons and the posters, and hear it too. It keeps its strength while the ball is in the air. Your best streak is saved for each room.

| | Touch | Mouse | Keyboard |
| --- | --- | --- | --- |
| Flick | Swipe up, towards the bin | The same, with the button held | |
| Drag | Pull back, away from the bin, and let go | The same, with the button held | |
| Aim and throw | | | ← ↑ ↓ → or WASD, then Space |
| Change between drag and flick | Button, top right | Button, top right | F |
| Pause / take a screenshot | Buttons, top right | Buttons, top right | P or Escape / C |
| Change paper or room | In the pause menu | In the pause menu | N |
| Mute | Button, top left | Button, top left | M |

You start with flicking, and the game remembers if you change. A longer line is a longer throw, and its angle sets the direction. While you drag, dots show the first third of the throw as it would be in still air. A flick is too quick for that. To cancel a drag, go back to where you started. To cancel a flick, stop before you lift your finger. Every throw leaves a white trail until the next one, so you can see where the wind took it.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the wind, the ball, the throws, the streak and a thousand random throws. It also checks that every wind in every room can be beaten, and that imitation players score about as often as they should. `npm run build` type-checks and builds `dist/`.

Add these to the URL to jump to a view:

- `?zone=classroom|staff-room|computer-room|science-lab|corridor|sports-hall`, `?paper=lined|graph|news|red|orange|yellow|green|blue|pink` and `?throw=drag|flick` choose for you.
- `?at=throw` skips the opening.
- `?wind=0` to `?wind=1` holds the wind at one strength.
- `?touch` shows the touch hints on a computer.
- `?stats` shows the frame rate, the wind and the streak.

`window.game` is available in development.

## How it works

Wind isn't a special force. `src/sim/Wind.ts` gives the speed of the air at any point and moment, and the ball's ordinary drag does the rest. The same function moves the pale lines in the air, the curtains and the ribbons, so what you see is what pushes the ball. To add a room, add its bin, furniture, windows and winds to `src/sim/Zones.ts`. The room you see is drawn from the same table as the room you hit, and the tests check that there's always a throw that goes in.

- `src/sim/`: the wind, the ball, the rooms and the streak. It doesn't use three.js and runs on a fixed 60 Hz step, so tests can replay it exactly.
- `src/game/`: the paper (`Papers.ts`), the sheet and the ball it becomes (`BallView.ts`), the rooms (`RoomView.ts`), everything that shows the wind (`WindView.ts`), the trail, the controls, the synthesised sound, and the camera and game loop (`Game.ts`).

If a device can't keep up, the game draws fewer pixels.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds and deploys the game on every push to `main`. Set the repository's Pages source to **GitHub Actions**. It gets the public URL and base path from GitHub, so it works at a repository path and at a custom domain. To build for a particular URL by hand:

```sh
VITE_SITE_URL=https://example.com/crumple-zone/ npm run build -- --base=/crumple-zone/
```

The build also emits `sw.js`, which stores the whole game so that it plays offline after the first visit (on https or localhost).

## Assets

The paper and the rooms are built in code, and the sound is synthesised, so there are no models, textures or recordings to download. The logo, icons and social card are described in [docs/artwork.md](docs/artwork.md). The lettering is [Outfit](https://github.com/Outfitio/Outfit-Fonts) (SIL Open Font License). The licences are in `public/assets/licenses/`.
