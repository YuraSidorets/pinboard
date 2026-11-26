# Pinboard

Pinboard is a browser app for planning on a virtual cork or magnetic board. You pin paper notes and photos to the board and connect them with yarn. It runs only in your browser: there is no server and no account.

![A demo board on cork with paper notes, a sticky note, two photos and red yarn between the pins](docs/screenshots/cork-fit.jpg)

## Features

- Text cards in three paper styles: plain paper, sticky note and lined index card.
- Photo cards from PNG, JPEG or WebP files, with a caption.
- Yarn connections between pins. The yarn sags with an adjustable slack. If you move, resize or rotate a card, the yarn stays attached.
- Cork and magnetic board surfaces with a tint color. Pins change to magnets on the magnetic board.
- Pan, zoom around the cursor (10% to 400%) and fit all cards.
- Drag to move cards. Drag the handles on a selected card to resize it.
- An inspector for size, rotation, colors, fastener type and yarn style.
- Undo and redo for up to 50 steps.
- Autosave in the browser, and export and import of board files (JSON).
- Keyboard shortcuts and visible focus rings for keyboard use.

| Magnetic board | Close zoom on cork | Card inspector |
|---|---|---|
| ![The demo board on the magnetic surface](docs/screenshots/magnetic-fit.jpg) | ![Pins and yarn at 200% zoom](docs/screenshots/cork-200.jpg) | ![A selected card with the inspector open](docs/screenshots/inspector.jpg) |

## Privacy

Pinboard has no backend. Your board stays on your device:

- The app saves the board in your browser's IndexedDB storage, about 400 ms after each change.
- Photos are embedded in the board data. They are not uploaded anywhere.
- The app makes no network requests after it loads. It has no analytics, no remote fonts and no accounts.

Browser storage is not a permanent backup. If you clear the site data, the browser deletes the board. Use "Export board file" in the board menu to keep a copy. Use "Import board file" to open it again. The app checks imported files and rejects files that are not valid.

## Keyboard shortcuts

| Key | Action |
|---|---|
| V, H, C | Select, hand (pan) and connect tools |
| N or T | Add a text card |
| F or Shift+1 | Fit all cards |
| 0 or Ctrl+0 | Reset zoom to 100% |
| + and - | Zoom in and out |
| Delete or Backspace | Delete the selected card or yarn |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo and redo |
| Escape | Close a menu, cancel a connection or clear the selection |
| Space + drag, or middle-button drag | Pan the board |

On macOS, use Cmd instead of Ctrl.

## Tech stack

- React 19 and TypeScript in strict mode.
- Zustand for the board state and the undo history.
- Vite for the dev server and the build.
- Vitest, Testing Library and fake-indexeddb for unit and component tests.
- Playwright with Chromium for browser tests.
- ESLint for linting.

The board is a DOM and CSS scene. Cards and pins are HTML elements, and all yarn is drawn in one SVG layer. The board textures are generated SVG noise, so the app ships no image files.

## Run it locally

You need Node.js 22 or later and npm.

Install the dependencies:

```sh
npm ci
```

Start the dev server:

```sh
npm run dev
```

Then open the address that Vite prints, for example `http://localhost:5173/`.

## Build and test

| Command | What it does |
|---|---|
| `npm run build` | Type-checks the code and writes a static build to `dist/`. |
| `npm run preview` | Serves the `dist/` build on a local address. |
| `npm run check` | Runs the strict TypeScript check and ESLint. |
| `npm run test` | Runs the Vitest unit and component tests once. |
| `npm run test:e2e` | Runs the Playwright browser tests against the dev server and against a production build. |

Before you run the browser tests for the first time, install Chromium for Playwright:

```sh
npx playwright install chromium
```

The browser tests write screenshots and timings to `evidence/`. Git ignores that folder.

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds the app and publishes it to GitHub Pages. It runs `npm ci`, `npm run check`, `npm run test` and `npm run build`, then deploys `dist/`. It runs on each push to `main`, and you can also start it by hand from the Actions tab.

Set up the deployment one time:

1. Push the repository to GitHub.
2. In the repository, open Settings, then Pages. Set Source to "GitHub Actions".
3. Push to `main`. Each push to `main` deploys the site again.

The build uses a relative base path. Thus the same `dist/` folder works at the domain root and at a repository subpath such as `https://<user>.github.io/pinboard/`. Any other static file host works the same way. No server configuration is necessary.

### Custom domain

This site uses the custom domain `pinboard.sydorets.com`. The file `public/CNAME` holds the domain name, and the build copies it into `dist/`. The setting in the repository is the one that GitHub uses.

1. In Settings, then Pages, set Custom domain to `pinboard.sydorets.com`.
2. In the Cloudflare DNS settings for `sydorets.com`, add a `CNAME` record with the name `pinboard` and the target `yurasidorets.github.io`.
3. Set the proxy status of that record to "DNS only" (grey cloud). Keep it like that at least until GitHub issues the certificate.
4. After GitHub issues the certificate, select "Enforce HTTPS" in Settings, then Pages.

If you fork this repository, delete `public/CNAME` or put your own domain in it.

## Documentation

- [Product specification](docs/01-product-spec.md): scope and behavior.
- [Architecture](docs/02-architecture-contract.md): data model, coordinates, state and module structure.
- [Design direction](docs/03-design-direction.md): visual and interaction standards.
- [Acceptance tests](docs/05-acceptance-tests.md): the unit and browser test checklist.
- [Release report](docs/07-release-report.md): test results, performance notes and known limits.

## License

Pinboard is released under the [MIT License](LICENSE).
