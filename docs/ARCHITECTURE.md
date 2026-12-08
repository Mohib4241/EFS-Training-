# Architecture (Project frontend, branch `PROJECT`)

This document describes the Project frontend as it is in the repository today: the code in `Custom-Script/`, `Pages(fix)/`, `Custom-style/`, `Data/`, `Assets/`, the build in `build-project.mjs` and the tests in `tests/project/`. The old app in `src/` is the reference only and nothing here imports from it.

Facts below were checked against the code and by running commands on 2026-12-04 (Node v26.7.0, npm 11.6.2). Where a number can change as the code changes, the command that produces it is given. Section 11 lists what is known to be unfinished or not working today.

Companion documents: [DEVELOPMENT_GUIDELINES.md](DEVELOPMENT_GUIDELINES.md) (the rules), [REFERENCE_ANALYSIS.md](REFERENCE_ANALYSIS.md) (the reference app), [FEATURE_MAPPING.md](FEATURE_MAPPING.md) (every reference feature and where it lives now), [API_CONTRACTS.md](API_CONTRACTS.md) (the data shapes and the backend endpoints).

## 1. What it is

A static single-page app. There is no framework: plain ES modules, jQuery for the DOM and AJAX, Three.js for the 3D machines. It serves nine machines (3 Soft Services, 6 Hard Services) and a Maintenance Checklist for each. It needs no backend today: every reply comes from JSON files in `Data/`, read through the same AJAX layer a real backend would use.

Size of the source at the time of writing (`find Custom-Script -name '*.js' | wc -l`): 205 script files, about 29,800 lines; 20 stylesheets in `Custom-style/`; 7 pages (21 files) in `Pages(fix)/`; 30 JSON files in `Data/`; 35 test files in `tests/project/`.

## 2. Layers

```text
index.html                      static shell: sidebar, topbar, <main id="page-root">, loading + notice regions, asset manifest
   |
Custom-Script/app.js            composition root: loads jQuery, builds services, wires Navigation + Router + PageHost
   |
Config/        AppConfig  Routes  MachineRegistry        what depends on the environment, which page/module/style belongs to what
Utils/         Constants  DOMUtils  Validation  jq       fixed names, DOM helpers, pure checks, the jQuery loader
Services/      AjaxService  ApiService  FixtureSource  DataService  AssetService  Contracts      all data and file access
   |
Components/Navigation/    Router  PageHost  Navigation       hash -> route -> page, sidebar, breadcrumb
Pages(fix)/<Page>/        <Page>.html  <Page>.js  <Page>.css   a page = a route; it only hosts components
Components/Shared/        Store  Lifecycle  MachineComponent  ThreeRig  OrbitCamera  PartPicker  panels ...   reusable parts
Components/<Machine>/     <Machine>.js  State  Config  Scene  (+ Parts, Kit, Labels, Stage/View, Panels ...)   one folder per machine
Components/MaintenanceChecklist/   the Maintenance Checklist screen, its practice rules (Tasks/) and its 3D lesson stage (Stage/)
Custom-style/             Shared/*  and one stylesheet per machine
Data/                     JSON fixtures that already have the shape of the future backend DTOs
```

Dependency direction is downward only. A page imports components and `Utils`; a component imports `Shared` and `Utils`; only `Services/` reaches the network. Components never call `fetch`, `$.ajax` or `XMLHttpRequest` (enforced by ESLint and by `scripts/check-project.mjs`).

### Files by layer (counted with `find`)

| Folder | Files | What is in it |
|---|---|---|
| `Config/` | 3 | `AppConfig` (data source, base URLs, timeout), `Routes` (page table), `MachineRegistry` (machine module and style table) |
| `Utils/` | 4 | `Constants` (machines, routes, storage keys), `DOMUtils` (`escapeHtml`, `el`, `render`, `focusRegion`), `Validation` (pure checks), `jq` (jQuery loader) |
| `Services/` | 6 | `AjaxService`, `ApiService`, `FixtureSource`, `DataService`, `AssetService`, `Contracts` |
| `Components/Navigation/` | 3 | `Router`, `PageHost`, `Navigation` |
| `Components/Shared/` | 36 | see sections 4 and 6 |
| `Components/<Machine>/` | 9 folders, 9 to 15 files each | see section 9 |
| `Components/MaintenanceChecklist/` | 46 (with `Tasks/` and `Stage/`) | see section 10 |

## 3. Request flow: from the address bar to a machine

Routes are hash routes (`#/home`, `#/hard-services/equipment/megger`). Following one visit to a machine page:

1. **Shell.** The browser loads `index.html` (no-cache), `Shared.css`, the entry script `app-<hash>.js` (modulepreloaded with 6 small chunks) and reads the `<script type="application/json" id="asset-manifest">` that the build filled in.
2. **Start (`app.js` `start()`).** `await loadJQuery()` (a dynamic `import('jquery')`, its own chunk). Then it builds `Loading` and `Notification`, and the context object `ctx = { data: DataService, assets: AssetService, loading, notify, router, config }`. It fetches the navigation tree (`DataService.getNavigation()`), mounts `Navigation`, creates `PageHost` and `Router`, and calls `router.start()`. A failure shows "The academy could not start" with a "Try again" button; a retry never mounts the shell twice.
3. **Route.** `Router` listens to `hashchange`. `parseHash(hash)` is a pure function that returns `{ name, params, hash }` using a table of seven patterns. An empty hash becomes `#/home`. An unknown path, or a machine id under the wrong department (for example `#/soft-services/equipment/megger`), gives `name: 'not-found'`. The router calls one callback, which does `navigation.setRoute(route)` (current link, breadcrumb, rail state) and `host.show(route)`.
4. **Page (`PageHost.show`).** Each call takes a new token, so the newest navigation wins. It destroys the previous page and releases its styles, looks the route name up in `Config/Routes.js` `PAGES`, shows the loading indicator, then loads in parallel the page markup (`AssetService.loadHtml`) and the page script (`definition.load()`, a dynamic import), and attaches the page stylesheet (`AssetService.useStyles`). If another navigation happened meanwhile it releases the styles and stops. Otherwise it writes the markup into `#page-root`, constructs `new Page(ctx)`, awaits `page.mount($root, route.params)`, sets `document.title` to `<title> · Learning Academy` and moves focus to the page `h1`. Errors show "This page could not open" with "Try again"; a script chunk that failed to download offers a reload instead, because the browser remembers that failure.
5. **Equipment page (`Shared/EquipmentPage.js`, used by the Soft and Hard equipment pages).** `ctx.data.getMachine(id)` (validated against the contract), fill the heading and links, load the previous and next machine of the same department from the machine list, then `MACHINE_MODULES[id].load()` and `useStyles(entry.styles)` in parallel, then `new Machine({ machine, ctx })` and `machine.mount($host)`.
6. **Machine (`Shared/MachineComponent.js` `mount`).** Fixed order: `createStore()`, `buildDom()`, subscribe `render` to the store, `createScene()` (loads Three.js on demand and builds the machine's own scene; most machines also mount their guide and inspection there), `bindEvents()`, first `render(state)`. If the learner left while the scene was loading, mount stops quietly.
7. **Interaction.** A click or key calls `store.dispatch(action)`. The reducer returns the next frozen state or `reject('reason')`. The store tells its subscribers; `render(state)` paints the DOM and hands the state to the stage, which asks the rig for one frame (`invalidate()`). A refused action leaves the state as it was and the machine shows the reason in its status line.
8. **Leaving.** The next route makes `PageHost` call `page.destroy()`, which destroys the machine: `onDestroy()`, then `lifecycle.destroy()` runs every registered cleanup newest first (listeners, timers, frames, observers, audio, the rig, every geometry, material and texture, the renderer and its WebGL context), the host element is emptied, the page stylesheet is released.

The Maintenance Checklist pages follow the same flow through `Shared/MaintenancePage.js`: with no machine id it lists the department's machines; with one it loads `getMachine` and `getMaintenance` together, then the Maintenance Checklist module.

### Routes

| Hash | Route name | Page |
|---|---|---|
| `#/home` (or empty) | `home` | `Pages(fix)/Home` |
| `#/soft-services`, `#/hard-services` | `soft-services`, `hard-services` | machine cards of the department |
| `#/soft-services/equipment/<id>`, `#/hard-services/equipment/<id>` | `soft-equipment`, `hard-equipment` | hosts one machine |
| `#/soft-services/maintenance`, `#/hard-services/maintenance` | `soft-maintenance`, `hard-maintenance` | machine selector |
| `#/soft-services/maintenance/<id>`, `#/hard-services/maintenance/<id>` | same | the Maintenance Checklist of that machine |

`<id>` must be a lowercase id (`[a-z0-9][a-z0-9-]*`) of a machine of that department. Anything else shows "That page does not exist".

## 4. State, Lifecycle and MachineComponent

Three small classes carry the whole model. All three are in `Components/Shared/`.

**Store.** One authoritative state per module.
- `new Store(reducer, createInitial)`. The state is frozen. `dispatch({ type, ... })` is the only way to change it and returns `{ ok, state, reason? }`.
- A reducer is pure and either returns the next state or `reject('why')`. A rejected, malformed or post-`destroy()` action changes nothing.
- `subscribe(listener)` returns an unsubscribe function. Notifications are delivered in order; an action dispatched from inside a listener is queued, and a throwing listener is reported with `console.error` and does not stop the others. `reset()` rebuilds the initial state; `destroy()` drops every listener.

**Lifecycle.** Everything a component starts is registered on it, so leaving can stop all of it.
- `on($target, events, [selector], handler)` binds a jQuery event with a per-lifecycle namespace and throws if the same target, event and selector are bound twice. `listen(target, name, handler)` does the same for plain event targets (window, document, `MediaQueryList`). `timeout`, `interval`, `frame` wrap the browser timers. `add(cleanup)` registers anything else.
- `destroy()` runs the cleanups newest first, reports a failing cleanup without stopping, and is safe to call twice. Work added after `destroy()` runs immediately instead of leaking. `listenerCount()` lets tests prove nothing is left.

**MachineComponent** (base class of every machine and of the Maintenance Checklist screen). It fixes the order of work and the clean-up and nothing else:

```text
mount($host):   createStore() -> buildDom() -> subscribe(render) -> createScene() -> bindEvents() -> render(state)
destroy():      onDestroy() -> lifecycle.destroy() -> $host.empty()
```

A machine supplies `createStore`, `buildDom`, `render` (required) and `createScene`, `bindEvents`, `onDestroy` (optional). The base class also gives `mountGuide(...)` (the Guide toolbar and tour player) and `mountInspection(...)` (the short "Inspect" practice, with the maintenance data fetched through `ctx.data` when the page did not pass it). A guide or inspection that cannot load is skipped with a console warning; the machine still works. If `mount` throws, the lifecycle is destroyed before the error is re-thrown.

Rules a machine follows (from the guidelines, checked by tests): state changes only through `dispatch`; `render` is cheap and idempotent; no DOM is touched outside `this.$host`; every listener, timer, frame, observer and 3D resource is registered on `this.lifecycle`.

## 5. Data layer: Fixtures versus API

```text
component  ->  DataService  ->  source()  ->  FixtureSource  ->  AjaxService  ->  Data/*.json
                  |                      \->  ApiService      ->  AjaxService  ->  /api/...  (Phase 3, not built)
                  +-- checks every reply with Contracts.js, keeps finished replies in memory
```

- **`AjaxService.js`** is the only file that sends requests. It wraps jQuery's `$.ajax` (jQuery is loaded the first time it is needed) and adds one error type `AjaxError { status, code, message, url }`, a loading counter (`onLoadingChange`, which the shell turns into `aria-busy` on the page root), sharing of identical GETs that are still running, a 30 s timeout (`AppConfig.requestTimeoutMs`) and a rule that an empty reply is the error `empty` unless the caller allows it. Error codes: `timeout`, `network` (status 0), `not-found` (404), `unauthorized` (401, 403), `server` (500 and above), `parse` (reply is not valid JSON), `aborted`, `empty`, and `error` for any other failure. `setTransport(fake)` lets tests replace the network.
- **`FixtureSource.js`** and **`ApiService.js`** export the same six functions (`getNavigation`, `getMachines`, `getMachine`, `getMaintenance`, `getGuide`, `getAudioIndex`). The first reads `/Data/...json`, the second calls `/api/...`. A test (`data.test.mjs`) fails if their method lists differ.
- **`DataService.js`** is what components call. It picks the source from `AppConfig.dataSource`, passes every reply through the matching `assert*` function in `Contracts.js` (a bad shape raises `ContractError`, which the page shows as "The data for this page is not in the expected format"), and caches each successful reply by key for the life of the page. A failed request is not cached, so "Try again" asks again. It adds `getMachinesFor(department)`.
- **`AssetService.js`** finds the built (hashed) file for a source path through the asset manifest, loads page markup through `AjaxService`, and attaches or removes stylesheets with a use count (see section 8).
- **`Contracts.js`** checks the minimum the frontend cannot work without (required fields, ids, that every fault names a real part, that each guide language has a frame list). It does not check every field a component reads; [API_CONTRACTS.md](API_CONTRACTS.md) lists the full shapes.

### The switch

`Config/AppConfig.js` is the only place with environment-dependent settings. `dataSource` is `'fixtures'` by default, and `apiBaseUrl` is `'/api'`. Both can be set with `<meta name="data-source">` and `<meta name="api-base-url">` in `index.html`; the build keeps those tags as they are. To use a backend: set `<meta name="data-source" content="api">` and, if needed, the base URL. No component changes. Facts to know:

- `AppConfig` is read once, when the module loads, so the change takes effect after a page reload.
- Any value other than `api` falls back to fixtures without a message.
- The security headers allow only same-origin requests (`default-src 'self'`). The backend must be on the same origin as the site (or behind a reverse proxy at `/api`), or `connect-src` must be added in `render.yaml` and `server.mjs`.
- Page markup, stylesheets, scripts and audio files always come from the static build; only the six data calls switch.
- `server.mjs` serves static files only. `/api/...` answers 404 there, so `data-source=api` needs a real backend.

## 6. The 3D core

All of it is in `Components/Shared/` and is shared by every machine scene. Nothing here imports Three.js at the top: every function that builds 3D objects receives the `THREE` module as its first argument, so the same code runs in Node tests with a fake renderer.

| File | Job |
|---|---|
| `ThreeLoader.js` | The one place that loads Three.js: `import('three')`, cached, a failed load is not remembered. `threeRequested()` lets a test prove the home page did not pull it in. |
| `ThreeRig.js` | `createRig(THREE, { canvas, lifecycle, ... })`: renderer (ACES tone mapping, pixel ratio capped at 1.75, one 1024 shadow map), camera, soft lights, fog, a floor with a contact shadow that follows the lowest part, and the frame loop (below). |
| `ResourceTracker.js` | Remembers every geometry, material and texture a scene creates and disposes each exactly once. The rig calls `disposeAll()` and `renderer.dispose()` when the lifecycle is destroyed. |
| `OrbitCamera.js` | Drag or one finger orbits, wheel or two-finger pinch zooms, arrow keys turn, plus and minus zoom, 0 resets, `flyTo(part)`. Distance and elevation are clamped; non-finite input is ignored. Auto orbit never runs under reduced motion. |
| `PartPicker.js` | Raycast hover (highlight and name card, no selection) and click or tap to select. A drag, a pinch or any multi-touch never selects; touch never hovers. |
| `PartLabels.js` | Part-name labels drawn as plain text over the canvas; hidden from screen readers (the parts list is the accessible way to the names). Used by the Alternator today; the other machines have their own `<Machine>Labels.js`. |
| `Springs.js` | Pure maths: damped springs, the four-layer teardown (heavier layers settle later and slower), and the quality ladder. Testable without a GPU. |
| `Materials.js` | Surface finishes. There is no environment image; steel is only partly metallic to stay readable. |
| `MachineStage.js` | `createMachineStage({ $stage, machine, lifecycle, config, buildScene, createLabels, classPrefix, ... })`: canvas, rig, orbit, picker, labels, `setState`, `highlight`, `zoomIn/Out`, `resetCamera`, `focusPart`. The machine passes its own scene builder, labels and camera numbers. Today only the Alternator uses it (its stage file is 15 lines); the other eight machines have their own near-identical `<Machine>Stage.js` or `<Machine>View.js` over `ThreeRig`, `OrbitCamera` and `PartPicker`. |

**Render on demand.** `rig.invalidate()` asks for one frame; a callback registered with `rig.onFrame(cb)` returns `true` while the scene still moves and a new frame is scheduled only then. The loop is paused when the canvas is off screen (`IntersectionObserver`), the tab is hidden (`visibilitychange`) or the rig was set inactive, and it resumes with one frame. Resizing goes through a `ResizeObserver`. A quality governor (`createQuality`) watches frame times while something moves and steps down first the shadows, then the pixel ratio.

**Scene builders.** Each machine's `<Machine>Scene.js` exports `buildScene(THREE, { machine, config, ... })`, built only from boxes, cylinders, lathes, tubes and raw-pixel textures: no model files, no downloaded textures, no WebGL needed to build it. It returns the scene root, the part groups, the pickable meshes and the functions the stage drives (`update(state, dt, ...)`, `highlight`, opening and hover controls, `dispose`). The exact names differ a little per machine; read the header of each Scene file.

**Teardown.** Opening 0 to 100 with named stops Assembled 0, Head open 35, Inside 70, Exploded 100 (`TeardownControls.js`). Every part belongs to a layer 0 to 3 (`Layers.js`), and each layer has its own spring window.

## 7. Per-page file sets

A page is a route and only hosts components. Each page folder holds `<Page>.html` (markup, no script), `<Page>.js` (a class with `constructor(ctx)`, `async mount($root, params)`, `destroy()`, optional `title`) and `<Page>.css`.

```text
Pages(fix)/Home/                               Home.html  Home.js  Home.css
Pages(fix)/Soft-Services/                      SoftServices.*
Pages(fix)/Soft-Services/Equipment/            Equipment.*       (extends Shared/EquipmentPage)
Pages(fix)/Soft-Services/MaintenanceChecklist/ MaintenanceChecklist.*   (extends Shared/MaintenancePage)
Pages(fix)/Hard-Services/ ... the same four
```

The Soft and Hard equipment pages share one markup file shape (the build gives identical markup the same content hash) and differ only in the department passed to the shared base class.

## 8. Build and lazy loading

`npm run build:project` runs `build-project.mjs` (esbuild) and writes `dist-project/` (git-ignored):

- **JavaScript.** One entry, `Custom-Script/app.js`, with code splitting. Every page and every machine module is its own chunk because it is reached only by `import()` (`Config/Routes.js`, `Config/MachineRegistry.js`). jQuery, Three.js, the vacuum lesson stage and each practice rule (`FilterTask`, `WetFilterTask`, `BagTask`, `TerminalsTask`) are separate chunks too. Output: `static/app-<hash>.js` and `static/chunks/*-<hash>.js`.
- **Stylesheets.** `Shared.css` (which imports Variables, Typography, Layout, Navigation, Machine, Overlays, Guide, Panels, Responsive) is linked from `index.html`. Every other stylesheet is its own file named by its source path (`static/css/custom-style-megger-megger-<hash>.css`, `static/css/pages-fix-home-home-<hash>.css`). Fonts and any `url()` in CSS are processed by esbuild; the seven latin `.woff2` files in `Assets/Fonts/` become `static/fonts/*-<hash>.woff2`.
- **Page markup.** Each `Pages(fix)/**/*.html` is copied to `static/html/<name>-<hash>.html`.
- **Manifest.** `index.html` gets `<link rel="modulepreload">` for the entry's static imports, the hashed entry script and the hashed shared stylesheet, and an inline JSON manifest (source path to built URL) that `AssetService.urlFor` reads. The manifest is data, not script, so the policy `script-src 'self'` is not weakened.
- **Copied as they are** (not hashed, so they revalidate): `Data/**/*.json`, `Assets/Audio`, `Assets/Icons`, and images or models if any (`Assets/Images` and `Assets/Models` are empty today).
- **Precompression.** Every `.js`, `.css`, `.html`, `.json` and `.svg` gets a `.gz` and a `.br` file next to it. `FAST_BUILD=1` lowers the Brotli quality from 11 to 4 for local work.

### What the learner downloads

Measured with gzip level 9 on a build made on 2026-12-04 (see the build status in section 11; the numbers come from a build with the `.svg` loader added in a scratch copy):

| Step | Files | Size (gzip) |
|---|---|---|
| The home page | `index.html`, shared CSS, entry script, 6 preloaded chunks, jQuery chunk, `Home` chunk, home CSS and markup, `navigation.json`, `Machines/index.json` | about 50.6 KB, of which jQuery is 31.2 KB |
| The build's own "First load" line | index, shared CSS, entry, preloaded chunks (jQuery is loaded by `app.js` right after, so it is not in this line) | 15.6 KB |
| Opening any machine | its own chunk (6 to 18 KB; HYPER 2000B keeps its scene in a second 8 KB chunk), its stylesheet, its JSON, the guide JSON | small |
| The first machine or vacuum lesson | the Three.js chunk, shared by all machines afterwards | about 187 KB |
| A Hard machine page | does not download the vacuum bag, filter or terminal rules (`HardPractice.js`/`HardRules.js` only) | a test checks this |

The build prints the first-load line, the number of chunks (49), stylesheets (18) and pages (7) at the end. There is no automated size budget for the Project build in `tests/project/` (the reference app had one for `dist/`).

### Serving and headers

`npm run serve:project` builds, then runs `server.mjs` with `DIST_DIR=dist-project`. `server.mjs` serves only the files the build produced (an allowlist built from `dist-project/`), negotiates Brotli or gzip, adds an ETag, marks `/static/*` and the hashed audio `immutable` for a year and everything else `no-cache`, and sends `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. With no `DIST_DIR` it serves the old `dist/` with the old hand-tracking headers. `render.yaml` on this branch builds `build:project` and publishes `dist-project` with the same headers; its `branch:` is still `main`, so Render keeps following `main` until that line is changed on purpose.

## 9. Per-machine file sets

The nine machines are listed in `Utils/Constants.js` `MACHINES` (`id`, `department`, `component`) and in `Config/MachineRegistry.js` (`load`, `styles`). A machine owns its component, state, config, scene and stylesheet. `tests/project/structure.test.mjs` requires, for each machine, `<C>.js`, `<C>State.js`, `<C>Config.js`, `<C>Scene.js`, `Custom-style/<C>/<C>.css` and the three data files `Data/Machines|Maintenance|Guide/<id>.json`.

| Machine (id) | Folder | Files | Lines | Own files besides the four required |
|---|---|---|---|---|
| Junior 103 (`junior-103`) | `Junior103` | 14 | 2,088 | AirPath, Body, Cleaning (dust), Controls, Effects, Info, Kit, Labels, Power, View |
| Junior 429 (`junior-429`) | `Junior429` | 15 | 2,316 | Body, Controls, Faults, Floor, Flow, Guide, Kit, Labels, Pickup, Stage, Tools |
| HYPER 2000B (`hyper-2000b`) | `Hyper2000B` | 11 | 1,933 | Floor, Kit, Labels, Operate, Parts, Path, View |
| Motor 1 phase (`motor-1ph`) | `Motor1Phase` | 10 | 1,609 | Guide, Kit, Overlay, Panels, Parts, Stage |
| Motor 3 phase (`motor-3ph`) | `Motor3Phase` | 9 | 1,584 | Inspect, Kit, Parts, Readouts, View |
| Alternator (`alternator`) | `Alternator` | 11 | 1,505 | Inspection, Kit, Labels, Model (maths), Panels, Parts, Stage |
| Megger (`megger`) | `Megger` | 12 | 1,994 | Display, Guide, Kit, Leads, Overlay, Panels, Parts, Stage |
| Multimeter (`multimeter`) | `Multimeter` | 12 | 2,112 | Inspection, Kit, Labels, Leads, Model (maths), Panels, Parts, Stage |
| HVAC Cascade (`cascade`) | `HvacCascade` | 12 | 2,003 | Flow, Inspection, Kit, Labels, Model (maths), Panels, Parts, Stage |

(`ls Custom-Script/Components/<Folder> | wc -l` and `cat <Folder>/*.js | wc -l` reproduce the counts.)

Pattern that holds for all nine: the **State** file holds the single state shape and a pure reducer with the machine's interlocks (for example "opening a powered machine switches it off"); the **Config** file holds constants (camera, colours, layer table, keys, wording that the data does not have); the **Scene** file builds the 3D model from **Parts** (or **Body**) and **Kit** helpers; the main file composes the shared page parts (`MachineShell`, `TeardownControls`, `LayerDock`, `PartPanel`, `FaultFinder`, `PartNotes`, `Tooltip`, `KeyboardShortcuts`, `Guide`) around them. The six Hard machines also use `ExperimentPanel`, `ExperimentChart` and `QuizPanel`, with the calculation in the State file (motors, Megger) or a pure `Model` file (alternator, multimeter, cascade).

Page layout, shared in `MachineShell.js`: the page opens collapsed and simple with the machine, the numbered guide tiles (`GuideTiles.js`, one per action, each machine passing its own list) and the Guide in the page heading; one "Parts & controls" button (or the F key) opens the parts, the detail sheet, the teardown slider and the layers. On a phone the panels are a bottom sheet and the machine stays visible above it.

**Work in progress.** The Alternator is the first machine moved onto the shared `MachineStage`, `MachineInspection` and the base-class `mountGuide` / `mountInspection`. The Multimeter and the HVAC Cascade already use `mountInspection`. The other machines still wire their own stage and build their own Guide with `new Guide(...)` (Junior 103, Junior 429, HYPER 2000B, Motor 1 phase, Motor 3 phase, Megger, Multimeter, HVAC Cascade). `grep -rn "createMachineStage\|mountInspection\|new Guide(" Custom-Script` shows who has moved today. This is also why `tests/project/machine-motor-1ph.test.mjs` currently has one failing test: it expects every machine's inspection file to import `Shared/InspectionPanel.js`, and `AlternatorInspection.js` now extends `MachineInspection`. See section 11.

## 10. The Maintenance Checklist module

`Components/MaintenanceChecklist/` is one component for all nine machines. What differs is the data in `Data/Maintenance/<id>.json`, not the code.

- **Screen** (`MaintenanceChecklist.js`, extends `MachineComponent`): a tab per task; for the open task a lesson (frames played on a stage with captions) and a practice. State in `MaintenanceChecklistState.js`: `{ machineId, order, selected, mode, tasks: { [id]: { lesson: { index, watched }, practice } } }`. Practice is locked until the lesson of that task was watched to the end; lesson progress and practice progress never touch each other.
- **Plan** (`PlanBuilder.js`): turns a task of the data into the plan every part uses. It runs the real practice rules over the authored actions to find the state before and after each lesson frame, so the lesson and the practice cannot disagree. A task whose actions are not accepted or do not finish the task is rejected with a `TaskPlanError`.
- **Rules** (`Tasks/*.js`, ids in the data as `task.rule`): `filter`, `wet-filter`, `bag`, `terminals` (vacuums), `scrubber-observation` and `hard-inspection` (observation tasks). Each is a pure reducer. `HardPractice.js` binds only the observation rules so a Hard machine page does not download the vacuum rules.
- **Stage** (`StageLoader.js`, `StageContract.js`): a vacuum task gets the 3D stage (`Stage/VacuumStage.js`, a dynamic import, with two animated hands built from code, `DemoSampler`, `HandRig`, `HandPoses`, and pointer or touch picking). Inspection tasks (the six hard machines and the HYPER 2000B) get `Stage/InspectionStage.js`, which mounts the machine's own 3D model through a per-machine adapter in `Stage/Models/` (declared as `scene` in `Config/MachineRegistry.js`) and lights, frames and marks the part of each lesson frame. The written `TextStage.js` is used when WebGL2 is not available, and when the 3D stage fails to load or throws. The screen never knows which one it has.
- **Practice panels**: `PracticePanel.js` (a button for every action, so each pointer action has a keyboard and touch alternative) and the shared `Shared/InspectionPanel.js` for observation tasks (isolate first, observe in order, report the concern; "no concern" is refused).
- **Progress** is kept in a `Map` in `Shared/MaintenancePage.js` by machine id: leaving the checklist and coming back keeps it, a page reload loses it. Nothing is sent to a server.
- **Lesson player** (`LessonPlayer.js`, `LessonState.js`): play, pause, replay, previous, next, seek, captions, speed 0.5, 1 or 2, full screen. Under reduced motion play is refused and the learner steps with Next and Previous.
- The Maintenance Checklist has no voice narration and no Guide toolbar; lessons are captioned.

The animated "hands" in the maintenance lessons are a skinned mesh made in code (`Stage/HandRig.js`) that only shows a step. They have nothing to do with camera or hand tracking (section 12).

## 11. Known limits and status at the time of writing

Verified on 2026-12-04, Node v26.7.0. Re-run the commands to see today's answer.

| Check | Result |
|---|---|
| `npm run lint` | passes, no warnings (about 2 s) |
| `node scripts/check-project.mjs` (the rule scan, also run by `npm run check:project`) | passes (277 files) |
| `npm run test:project` | 811 results: 810 pass, 1 fails (`machine-motor-1ph.test.mjs`, "InspectionPanel is a shared component", see section 9). Several tests serve `dist-project/` and need a build first |
| `npm run build:project` | **fails right now**: `Custom-style/Shared/Guide.css` (lines 40 and 44) uses `url("../../Assets/Icons/sound-off.svg")` and `sound-on.svg`, and the CSS build in `build-project.mjs` has no loader for `.svg`. esbuild reports "No loader is configured for .svg files". A scratch copy with `'.svg': 'dataurl'` added to that loader list built successfully (49 chunks, 18 stylesheets, 7 pages). The code was not changed for this document. |
| `npm run serve:project` | not run as such (it builds first). `server.mjs` with `DIST_DIR=dist-project PORT=5199` was run against the scratch build: it served the shell with the strict headers, `Data/*.json` as `no-cache`, and answered 404 for `/api/machines` |

Other limits, all visible in the code:

- **Not tested in a real browser by this documentation pass.** Behaviour is covered by tests that run in jsdom with a fake renderer (no WebGL). The 3D look and the frame timing were not measured here.
- **Backend:** none. `ApiService.js` is written and checked against `FixtureSource.js`, but no endpoint exists. See [API_CONTRACTS.md](API_CONTRACTS.md).
- **Progress and settings:** maintenance progress is memory only. Three keys are written to `localStorage`: the sidebar choice, the guide sound choice and the guide language. Sound and language are read back; the sidebar choice is written but never read (the rail is set from the route on every navigation). Storage access is wrapped in try/catch.
- **Duplication on purpose, for now:** the Stage and Kit files of the older machines are near copies (for example `MeggerStage.js` and `Motor1PhaseStage.js` differ in 8 lines of 101). The Alternator shows the target (section 9).
- **Shared knowledge of every machine:** `Shared/Layers.js` holds a table with the layer of each part of all nine machines, and a fallback by group name for a new machine.
- **Wording that is not in the data:** some wording stays in config files, for example the six operator checks of the Junior 103 (`Junior103Config.js`).
- **Fixture fields nothing reads:** `path`, `symbol`, `checklists` (Hard machines; the same checklists are in `Data/Maintenance/`), `sheet`, `product` (Junior machines; the same links are in `sources`) and `checks` (HYPER 2000B) are in the JSON but no component reads them.
- **Auto orbit** has a control on the Junior 103, Junior 429 and HYPER 2000B only. The six Hard pages create the orbit camera with auto orbit off and have no button for it.
- **Not rebuilt from the reference:** camera hand control (by decision, section 12), the next/previous machine palm flick (the equipment page has Previous and Next links instead), the installable-app files (`sw.js`, web manifest), the React copy of the shell.
- **Guide audio:** 31 recorded clips in `Assets/Audio/`. `scripts/make-guide-audio.py` still writes to the old path `src/assets/audio/`, so a new recording has to be copied over.
- **`scripts/generate-fixtures.mjs`** was a one-off that built `Data/` from the reference. The fixtures have been edited since (for example the `category` of the Junior 103 differs from what the script writes). Do not run it again; it would overwrite them.

## 12. Significant decisions and why

**jQuery is a lazy chunk.** The guidelines require jQuery for the DOM and for AJAX, and the first-load cap of the reference is 90 KB gzip. jQuery is about 31 KB gzip, so it must not be in the entry file. `Utils/jq.js` loads it with a dynamic `import('jquery')`; `app.js` awaits it before building anything, `AjaxService` awaits it before its first request, and `$` throws a clear error if used too early. Nothing imports `'jquery'` except `Utils/jq.js` (rule scan). Cost: one more request before the sidebar is filled in, because the shell markup is static but its tree is built by script. Tests give `jq.js` their own jQuery with `useJQuery`.

**Fixtures behind `DataService`, not read directly.** The backend is Phase 3. Behind one service with the same method names, fixtures and API are interchangeable, and `Contracts.js` checks both, so a fixture cannot drift from what the backend must send. Components cannot tell which source they have, and the switch is one line of configuration.

**One Store per module.** Each machine, and the Maintenance Checklist screen, owns exactly one state and one pure reducer. Rules (interlocks, ranges, allowed order) live in one testable place, invalid input is refused with a reason, and no global store couples machines. The cost is that cross-page state (the checklist progress) has to be passed explicitly: `MaintenancePage` hands a snapshot in and takes one back.

**Hash routes.** The site is static (Render static publish, or `server.mjs`). A hash route needs no server rewrite rule, Back and Forward work through `hashchange`, and `parseHash` is a pure function that tests every route without a browser. Cost: `#/` in every address and no per-page server rendering.

**Per-machine split.** In the reference, one 43 KB viewer drew seven machines and one 34 KB page served six. Each machine now has its own State, Config, Scene and stylesheet and is its own lazy chunk, so a change to one machine cannot break another and a test file belongs to one machine. A tiny shared base (`MachineComponent`) holds only the order of work and clean-up. The guidelines forbid one generic component that all machines configure. The price is some repetition (section 11).

**Render on demand.** A machine at rest should cost nothing. The rig draws a frame only after `invalidate()` or while an `onFrame` callback says something moves, and stops when the canvas is off screen or the tab is hidden. This also saves battery on phones and keeps the page responsive with nine machines available.

**CSS per page and per machine.** Only `Shared.css` is linked in `index.html` (about 5.6 KB gzip). `AssetService.useStyles` attaches a stylesheet when its page opens and removes it when the page closes, with a use count, so one machine's rules never apply to another and styles do not pile up. A stylesheet that fails to load leaves nothing attached, and a retry creates a fresh `<link>`.

**No camera hand control.** The owner stopped it. MediaPipe, the 7.8 MB hand model, the camera code and the worker are not part of this frontend. The consequences are enforced: the CSP has no `wasm-unsafe-eval`, `Permissions-Policy` has `camera=()`, the rule scan rejects `mediapipe` and `tasks-vision` in the scripts and the old company and centre names anywhere, and a test checks the shipped tree. Every pointer action has a keyboard and touch alternative instead: the orbit camera takes drag, wheel, pinch and keys, and every practice action has a button. (`package.json` still lists `@mediapipe/tasks-vision` because the old `main` build uses it; the Project build does not import it.)

**Other choices worth knowing.**
- Pages are plain classes (`mount`, `destroy`), not components of a framework, so `PageHost` can tear one down before the next is built.
- The newest navigation always wins (a token in `PageHost`), so clicking quickly never leaves two pages on screen or leaks a stylesheet.
- All text from data goes into the DOM with `.text()` or `escapeHtml`, never raw into `.html()`.
- The Guide's recorded voice is played by a media element in `Narrator.js` (`audio.src = ...`), the one deliberate exception to "no network call outside `AjaxService`". The address must be same-origin, and a failed clip falls back to the browser voice.
