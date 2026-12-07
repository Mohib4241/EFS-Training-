# Reference analysis (Phase 1)

Branch: `PROJECT`. Written before any rebuild code.

## 0. What the reference is

- **Reference:** `https://github.com/Mohib4241/EFS-training-` (GitHub ignores the upper/lower case). Its history was reset on 2026-12-01 to one commit, `e948a46`, with all EFS and Centre of Excellence names and logos removed. The reference is therefore the content of `main` at that commit. The app is called "Learning Academy". **The rebuild must not bring back the EFS name or logo.**
- **Existing project:** the same repository. The rebuild is made on branch `PROJECT`, beside the code it replaces. `main` is not touched, and Render keeps serving `main`.
- **Licence:** the repository has no `LICENSE` file; it is the owner's own work. `THIRD_PARTY_NOTICES.md` lists three.js (MIT), MediaPipe and its model (Apache-2.0) and three `@fontsource` fonts (SIL OFL 1.1). The rebuild keeps that file, and adds jQuery (MIT) and ESLint if used. Supplier links and nameplate transcriptions keep their source attribution.
- **Camera control is out of scope.** The owner stopped it. MediaPipe, the hand model (7.8 MB), the camera hand code and the worker are not rebuilt. The animated 3D hands that show a maintenance step ("Watch how") are kept.

## 1. Reference folder structure (flat, by technology)

```text
src/                      app.js, index.html, style.css, styles.css, hard-lab.css, sw.js
  content.js              Junior 103 parts, specs, operator checks, airflow lessons
  soft-content.js         Junior 429 + HYPER 2000B data, vacuumPartList
  hard-content.js         six Hard Services modules (data only)
  hard-checklists.js      3 checklists per Hard module
  hard-models.js          pure experiment maths + inspection reducers
  machine-state.js        plug / power / opening rules (Soft vacuums)
  cleaning-state.js       dust pickup
  maintenance-state.js    practice progress (Soft vacuums)
  scrubber-state.js       scrubber rules
  filter-care.js          filter-wash lesson steps and reducer
  guide-content.js        Machine / Page / Guide frames, Hinglish
  guide-audio.js          clip lookup for recorded voice
  guidance.js             Guide toolbar + narrator (voice)
  viewer.js               Three.js scene for both vacuums   (41 KB)
  hard-viewer.js          Three.js scene for HYPER + 6 Hard (43 KB)
  hard-lab.js             Hard page: panels, experiment, quiz, checklist (34 KB)
  scrubber.js             scrubber page
  maintenance3d.js        Maintenance Checklist screen (39 KB)
  maintenance-lessons.js  lesson frames for bag / terminals
  maintenance-text.js     text-only fallback lesson
  look/                   shared studio renderer + engineering controls
  sim3d/                  3D maintenance engine (hands, stage, demo, tasks/)
  screens/                vacuum / scrubber page modules, loader, machine order
  react/                  a later React copy of the shell (MVC layers)
  assets/                 4 icons, 31 voice MP3s, hand model (not rebuilt)
tests/                    17 files, 148 `test()` blocks, 164 results
docs/                     8 design records
scripts/                  voice clips, React build, MediaPipe quiet
build.mjs  server.mjs  render.yaml  package.json  THIRD_PARTY_NOTICES.md
```

Reference weakness against the requested architecture: one big shared 3D file for seven machines (`hard-viewer.js`), one big shared Hard page (`hard-lab.js`), HTML written as one 15 KB `index.html`, and global styles in a few big files. The rebuild splits these per machine.

## 2. Page inventory (hash routes)

| Route (hash) | Page |
|---|---|
| `#home` | Welcome dashboard: simulation card, four steps, Soft and Hard entries |
| `#junior-103`, `#junior-429` | Vacuum machine pages |
| `#junior-103/maintenance`, `#junior-429/maintenance` | Vacuum maintenance practice |
| `#maintenance` | Soft Services Maintenance Checklist (machine selector) |
| `#maintenance/hyper-2000b` | Scrubber isolated observation lesson |
| scrubber page | HYPER 2000B machine page |
| `#hard-services` | Hard Services equipment catalogue |
| `#equipment/<id>` | Hard lab for `motor-1ph`, `motor-3ph`, `alternator`, `megger`, `multimeter`, `cascade` |
| `#equipment/<id>/maintenance` | Hard maintenance guide for that machine |
| `#hard-maintenance` | All Hard inspection cards |

Navigation tree (sidebar, native `<details>`): Soft Services → Equipment → Vacuum Cleaner → Dry → CleanTech → Junior 103; → Wet → CleanTech → Junior 429; → Scrubber Dryers → Lavor → HYPER 2000B; → Maintenance Checklist. Hard Services → Equipment → Motors → Induction → 1 Phase / 3 Phase; Alternator; Instruments → Megger / Multimeter; HVAC → Cascade; → Maintenance Checklist. Machine order for palm "next/previous": 103, 429, scrubber, motor-1ph, motor-3ph, alternator, megger, multimeter, cascade.

Router: `readRoute()` parses `location.hash`; `popstate` re-renders (Back and Forward work). Collapsing: the sidebar collapses to a rail on machine pages (desktop) and is a drawer with Escape on narrow screens.

## 3. Machines and their data

| Machine | Parts | Specifics |
|---|---|---|
| Junior 103 (dry vacuum) | 18 | 8 spec rows; plug/power/open rules; airflow lessons (clear, hose, filter); dust pickup; weekly filter wash, bag, connector tasks |
| Junior 429 (wet and dry) | 19 | wet/dry `pickupMode`; must be assembled and plugged before power; changing mode isolates; wet-filter task |
| HYPER 2000B (scrubber dryer) | 16 | own state (`scrubber-state.js`), scrub floor, isolated observation lesson |
| Motor 1 phase | 17 | inputs: frequency, poles, slip, start circuit |
| Motor 3 phase | 14 | inputs: frequency, poles, slip, air gap, sequence, supply |
| Alternator | 14 | inputs: speed, flux; quiz on f = pn/120 |
| Megger | 10 | inputs: test voltage, resistance, isolated |
| Multimeter | 10 | inputs: source voltage, load resistance, function, jack, isolated |
| HVAC Cascade | 12 | inputs: demand, ΔT, strategy, unavailable, flow proved |

Hard module data shape (all six identical): `id, kind, name, short, brand, reference, path, color, symbol, intro, purpose, principle, parts[{id,name,group,body,why,motion}], facts, inputs[{key,label,unit,min,max,step,value,type}], equations, variables, assumptions, checks, quiz{question,answers,correct,explanation}, sources, checklists[3]`. Soft module shape: `id, name, brand, category, intro, parts, specs, sheet, product, scope`.

Each Hard machine has three checklists (names in the code): enclosure/cooling/mounting, shaft/bearings/drive end, earth/terminals/starting circuit (or the equivalent for instruments and cascade). A checklist is: lesson → isolate → ordered observations → report the concern. State: `reduceInspection`.

## 4. Feature inventory

| Area | Reference behaviour | Where |
|---|---|---|
| Assembled / exploded model | opening 0–100 %; stops Assembled 0, Head open 35, Inside 70, Exploded 100 | `look/motion.js` STOPS |
| Staged teardown | each part has a layer 0–3 with its own slider window; heavier layers settle slower (springs) | `look/layers.js`, `look/motion.js` |
| Layer dock | folding dock to show or hide layers | `look/ui.js` |
| Part selection / hover | raycast hover shows name card without selecting; click selects; multi-touch never selects | `viewer.js`, `hard-viewer.js` |
| Camera | drag orbit, +/− zoom, reset, fly-to part, optional auto-orbit (renders only while visible) | viewers, `look/rig.js` |
| Floating part notes | small notes with timeout, capped count | `look/info.js` |
| Internal / cutaway | "Show inside", ghost materials, transparent operating cutaway | `look/rig.js` `ghost()` |
| Operating (vacuums) | plug follows a cable into a socket; connected ≠ on; power needs assembled + plugged; opening isolates; motor and fan rotate; airflow dots; tool stroke | `machine-state.js`, `viewer.js` |
| Reduced motion | static states when `prefers-reduced-motion` | CSS + viewers |
| Fault finding | dropdown per machine: vacuums 3 (clear, hose restriction, filter loaded), Hard 9 each; cause and check text built from content; no invented numbers | `look/faults.js` |
| Experiments (Hard) | sliders → pure calculation → chart and readout; stated assumptions | `hard-models.js`, `hard-lab.js` |
| Quiz (Hard) | one question per machine with explanation | `hard-lab.js` |
| Guides | Machine Guide, Page Guide, Guide; English and Hinglish; recorded MP3 for guide cards, browser voice for part names and step text; no dialogue box | `guide-content.js`, `guidance.js`, `guide-audio.js` |
| Maintenance (vacuums) | lesson frames → animated lesson with hands → interactive practice; tasks: `filter`, `wet-filter`, `bag`, `terminals`; scrubber and Hard have their own lessons | `maintenance3d.js`, `sim3d/` |
| Lesson playback | pause, resume, replay, previous, next, captions, scrubber, progress; lesson progress is separate from practice progress | `sim3d/demo.js`, `steps.js` |
| Practice | pointer hold/move/release drag of objects; explicit keyboard alternative; wrong action rejected; sequence gates; reset/retry | `sim3d/interaction.js`, `tasks/*` |
| Navigation | sidebar, nested `<details>`, rail, drawer, breadcrumb, Back/Forward | `app.js`, `index.html` |
| Keyboard | Arrow Up/Down open/close, Home assemble, End explode, Escape, R reset, Left/Right rotate the camera (the next/previous machine move was a camera palm flick, not rebuilt) | viewers, `look/ui.js` |
| Delivery | first load about 73 KB gzip (cap 90 KB, tested); three.js, look, bloom lazy; hashed files cached a year; HTML revalidated | `build.mjs`, `tests/delivery.test.mjs` |
| Security | CSP `'self'` only; Permissions-Policy; self-hosted fonts | `render.yaml`, `server.mjs` |

## 5. Shared and machine-specific code

**Shared today:** `look/*` (renderer, teardown, dock, notes, faults), `sim3d/*` (3D maintenance engine), `guidance.js`, state helpers.
**Machine-specific today:** `viewer.js` (both vacuums share it), `hard-viewer.js` (seven machines share it), per-module data files, `filter-care.js`, `scrubber*`, `sim3d/tasks/{filter,bag,terminals}.js`.

## 6. Three.js and lazy loading

- three.js 0.186 is bundled by esbuild, no CDN, no model files. All geometry is procedural (boxes, cylinders, `CatmullRomCurve3` tubes, canvas textures, `SkinnedMesh` hands).
- `build.mjs` uses esbuild code splitting. The first load holds only navigation, content and the Guide. Each machine page, the look module and the maintenance engine are dynamic imports, started early when a link gets hover, focus or touch.
- Render on demand through one scheduler (`requestAnimationFrame` only while something moves and the canvas is visible); pixel ratio capped at 1.75; one 1024 shadow map; a quality governor steps quality down.
- Cleanup: each screen has a lifecycle that disposes geometry, materials, textures, listeners and the renderer in reverse order (`sim3d/lifecycle.js`).

## 7. Dependencies

| Package | Use | Rebuild |
|---|---|---|
| three 0.186 | 3D | keep |
| esbuild 0.28 | bundle, split | keep |
| `@fontsource/*` (3) | self-hosted fonts | keep |
| react, react-dom | copy of the shell | **drop** (the rebuild is jQuery and plain modules) |
| `@mediapipe/tasks-vision` + hand model | camera hand control | **drop** |
| (none) | AJAX | **add** jQuery, ESLint |

## 8. Testing approach in the reference

Node's built-in `node --test`, 17 files, no browser runner. Tests read pure state modules (machine, cleaning, maintenance, scrubber, filter, hard models, gestures, springs), data shape and content rules (names-only taxonomy, sources, faults), and **read source files and the build output** (bundle graph, first-load budget, CSP, fonts, caching, lazy chunks). Browser checks were done by hand in a headless browser. The rebuild keeps this style, and adds module-load and import-graph checks, route checks, DOM tests with a lightweight DOM, and AJAX service tests with a stubbed transport.

## 9. Feature mapping to the new project

| Reference | New location |
|---|---|
| `app.js` router and shell | `Custom-Script/app.js`, `Components/Navigation/Navigation.js`, `Utils/Constants.js` (routes) |
| `index.html` (one file) | root `index.html` shell + `Pages(fix)/*` page fragments |
| `content.js`, `soft-content.js`, `hard-content.js` | `Data/Machines/<machine>.json` + `Services/DataService.js` (fixtures) |
| `hard-checklists.js`, `maintenance-lessons.js` | `Data/Maintenance/<machine>.json` |
| `viewer.js` (2 vacuums) | `Components/Junior103/Junior103.js`, `Components/Junior429/Junior429.js` on a shared `Shared/Machine3D` base |
| `hard-viewer.js` (7 machines) | `Components/Scrubber`, `Alternator`, `Motor1Phase`, `Motor3Phase`, `Megger`, `Multimeter`, `HvacCascade`, one file each |
| `machine-state.js`, `scrubber-state.js`, `hard-models.js` | `<Machine>State.js` per machine |
| `look/*` shared controls | `Components/Shared/` (teardown, dock, notes, faults) |
| `sim3d/*` + `tasks/*` | `Components/MaintenanceChecklist/*` + per-task modules |
| `guidance.js`, `guide-*` | `Components/Shared/Guide*.js`, `Assets/Audio/` |
| CSS in 4 big files | `Custom-style/<Machine>/<Machine>.css` + `Shared/*` |
| fetch / data access (none) | `Services/AjaxService.js` (`$.ajax`), `ApiService.js`, `DataService.js` |
| tests | `tests/` (same style, plus new coverage) |

## 10. Risks and conflicts to settle before Phase 2

1. **First-load cap.** The reference test caps first load at 90 KB gzip and the current page uses 72.5 KB. jQuery costs about 30 KB gzip. It has to load lazily, on the first request, not in the entry file. The test stays unchanged.
2. **Requested folder names versus the reference.** The requested tree (`Pages(fix)/`, capitalised folders, one folder pair per machine) is followed. Reference files are moved or split, not copied.
3. **Per-machine files.** Each of the 9 machines (and each maintenance task) gets its own JS, state, config and CSS. A small shared base class holds only what is truly common.
4. **Fault finding** in the reference is the same dropdown for all machines, built from content. The rebuild keeps one reusable component with machine-specific fault data.
5. **Practice input.** The reference's hands-on practice uses webcam hands. With camera control removed, practice is pointer drag, touch and keyboard, which the reference already provides.
6. **Build and Render.** `npm run build` and `render.yaml` stay valid for `main`. The new frontend gets its own build entry so `main` keeps deploying until you decide to switch.
7. **Scope.** This is a rebuild of about 745 KB of source. It is done in the stated steps, each ending with passing tests.
