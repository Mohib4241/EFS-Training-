# React migration (branch `react-mvc`)

The classic app stays the live one until React matches it. React is built beside it:

```bash
npm run build:react && PORT=5186 node server.mjs
```

Then open `http://localhost:5186/next/index.html`. `npm run build` (what Render runs) does not include it.

## Layers (`src/react/`)

| Layer | Holds | May import |
|---|---|---|
| `models/` | Data and rules as pure functions. No React, no DOM. | other models, the shared content and state files in `src/` |
| `services/` | Browser and device access (speech, storage, camera, 3D engines): the screen and install services so far. | models |
| `controllers/` | Hooks that turn user intent into model changes and service calls. | models, services |
| `views/` | Components: props in, markup out. No storage, speech or 3D calls. | controllers, models |

`App.jsx` is the composition root. The three.js viewers and the hand tracker stay plain JavaScript. The rule for
equipment screens is not met yet: see Status.

## Status

Every screen runs inside the React app. They are not all React components yet.

| Part | How it works today |
|---|---|
| Routing, sidebar, header, home, Hard Services catalogue | **Native React** in MVC layers |
| Vacuum, scrubber and Hard Services pages, maintenance practice, Guide and voice, hand control | **Hosted:** the existing modules, which build their own DOM, run inside a React-owned element through `services/screens.service.js` |

The hosted modules are shared with the classic app, so there is one copy of each machine's behaviour. The vacuum code was
moved out of `app.js` into `src/screens/` for that (with `load.js`, `scrubber-screen.js` and `machine-order.js`).

## What is left

1. **Turn the hosted DOM into components**, one at a time, in this order: the shared machine controls (`look/ui.js`, which
   the three machine pages depend on), the Guide toolbar (`guidance.js`), then the Hard Services, scrubber and vacuum pages,
   and last the maintenance panels and hand-control card. The three.js viewers and the hand tracker stay plain JavaScript.
2. **Switch over:** build React at the main address and remove the classic `app.js` and `index.html` (the vacuum markup has
   to move into a component first). This changes the live site, so it needs the owner's go-ahead.

## Before React can replace the classic app

- **Size limit.** The classic first load is about 73 KB gzip and `tests/delivery.test.mjs` caps it at 90 KB. The React first
  load is about 113 KB. Either cut it (the catalogue model loads all equipment content up front) or agree a new limit.
  The test is unchanged.
- **Source-reading tests.** Many tests in `tests/look.test.mjs` and `tests/delivery.test.mjs` read classic source files.
  As each part becomes a component, replace them with tests of the same behaviour; do not just delete them. The delivery
  tests check the classic build only.
- **Not carried over.** Warming up a page's code when the pointer heads for its link.
- **Not yet checked in React.** Camera hand control, the recorded and browser voice by ear, and a real phone.
