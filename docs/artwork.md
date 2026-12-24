# Crumple Zone artwork

```sh
node brand/make.mjs    # the logo, the loading screen and the icon, as SVG
npm run artwork        # the icons, the social card and the launch images
npm run startup        # only the launch images
npm run newspaper      # the flat portrait front page in brand/newspaper.webp
```

`npm run artwork` starts its own dev server and needs Playwright's headless Chromium or Chrome (set `CHROME_BIN` to point elsewhere). The launch images need Python with Pillow.

- **Logo** (`public/assets/ui/logo.svg`): a crumpled ball at the end of a dotted arc, over a wire bin, beside letters folded from one strip as in Whoosh. `brand/make.mjs` draws it.
- **Loading screen** (`brand/splash.svg`): the logo with the tagline as outlines, because it shows before the font has loaded. The build puts it into `index.html`, where a script lights up the dots behind the ball as the game arrives. `brand/splash.webp` is the same thing as pixels, for the launch images.
- **Icons** (`public/assets/ui/`): the same ball and bin, with fewer wires, on chalkboard green, from `brand/icon.svg`. They are square and full-bleed, because iOS and Android cut their own corners.
- **Social card** (`public/assets/img/og-image.jpg`): a ball dropping towards the bin in the Classroom, from the running game. The script decides when time passes, so it comes out the same every time. The throw and the camera are set in part 3 of `scripts/artwork.mjs`.
- **iOS launch images** (`public/assets/startup/`): the loading screen before any dots light up, on the same green. They aren't committed; the workflow makes them before each build. The matching `<link>` tags are in `index.html`, so add new devices to both.

The logo and tagline are `min(70vw, 420px, 120vh)` wide and dead centre in the launch images and `#splash`, so launching runs straight into loading. That width is in `index.html` and `scripts/startup-images.py`.

## Colours

| | |
| --- | --- |
| Chalkboard green (page, launch and theme colour) | `#2c5f50` |
| Cream (lettering) | `#fff8e8` |
| Orange (main button, choices) | `#ffb95e` |
| Dark blue (panels) | `#182c3c`, 88% |

The rooms' colours are at the top of `src/game/RoomView.ts`, and the papers' are in `src/game/Papers.ts`.

The newspaper command uses the same Chrome setup as artwork. It renders the game’s newspaper canvas directly to a 1050 × 1485 WebP. Copy the result to `source/img/games/crumple-zone/newspaper.webp` in games.trovster.com to update the gallery.
