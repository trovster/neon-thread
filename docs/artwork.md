# Neon Thread artwork

You need Python with Pillow, and Chrome or Playwright's headless Chromium.

```sh
npm run dev        # in one terminal
npm run artwork    # in another
npm run startup    # launch images
```

If the dev server isn't on port 5173, run `node scripts/artwork.mjs URL`. Add `--brand` for the logo and icons alone, which don't need the server.

- **The logo** (`public/assets/ui/logo.webp`) comes from `brand/logo.svg`. The lettering is outlined, so it needs no font. `#plane` and `#tagline` are groups of their own.
- **Icons** (`public/assets/ui/`) come from `brand/icon.svg`. They are square and full-bleed, because iOS and Android cut their own corners.
- **The social card** (`public/assets/img/og-image.jpg`) is the whole logo over the running game's city from above, always at the same place in the same city. There is no ship or thread in the scene, because the logo has both.
- **The artwork** (`brand/artwork.webp`) is a fixed moment of a fixed flight, for the game's page on games.trovster.com.
- **Launch images** (`public/assets/startup/`) aren't committed: the workflow makes them before each build. The matching `<link>` tags are in `index.html`. For a new device, add its size to `DEVICES` in `scripts/startup-images.py`, run `npm run startup`, and replace the tags with the ones it prints.

The page background, `#splash`, the launch images, the manifest and `theme-color` all use `#0b0720`, and the logo is the same size on the loading screen and in the launch images. If you change one, change them all.
