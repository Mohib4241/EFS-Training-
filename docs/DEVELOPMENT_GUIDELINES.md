# Development guidelines (Project frontend)

Applies to everything under `Custom-Script/`, `Custom-style/`, `Pages(fix)/`, `Data/`, `Assets/`, `tests/project/`. The old app in `src/` is the **reference only**: read it, port behaviour from it, never import from it.

## 1. Language rules

- ES6 modules everywhere: `import` / `export` / `export default class`. `const` and `let` only (no `var`). `async` / `await`. Classes for components.
- **No inline JavaScript**: no `<script>` bodies, no `onclick=` attributes, no `javascript:` links, no `style` attributes that carry behaviour.
- **No globals**: no `window.x = ...`, no top-level functions that are not exported, no `$` or `jQuery` global. Use `import { $ } from '<path>/Utils/jq.js'`.
- jQuery is loaded once by `app.js` (`loadJQuery()`), so `$()` is safe inside anything that is mounted. Never import `'jquery'` anywhere except `Utils/jq.js`.
- **Network**: only `Services/AjaxService.js` may call `$.ajax`. Components call `DataService` (data) or `AssetService` (pages, styles). `fetch` and `XMLHttpRequest` are forbidden.
  - One deliberate exception: the recorded Guide audio (`Assets/Audio/*.mp3`) is played by a media element (`Audio.src`) inside `Components/Shared/Narrator.js` only. A media element streams and seeks the clip itself, the address must be same-origin (`img-src`/`media` stay `'self'`), and a failed clip falls back to the browser voice. No other file may assign a network address to a media element.
- Strict ESLint (`npm run lint`, config in `eslint.config.js`): `eqeqeq`, `curly`, `prefer-const`, `no-shadow`, no unused variables (prefix an intentionally unused parameter with `_`), no `console.log` (only `warn` and `error`).
- Naming: classes and component files `PascalCase`, functions and variables `camelCase`, constants `UPPER_SNAKE`, CSS classes `kebab-case`. One responsibility per file; split a file that grows past about 400 lines.
- Text in the UI is plain, short English. Never claim manufacturer-validated engineering performance. The 3D models are teaching models.
- Never write the old company or centre names or logos anywhere. Never add camera hand tracking, MediaPipe, scores, levels, timers-against-the-clock or racing features.

## 2. Folder ownership

```text
index.html                       shell (static)
Pages(fix)/<Page>/               <Page>.html  <Page>.js  <Page>.css   (page = a route; it only hosts components)
Custom-style/<Machine>/          one stylesheet per machine, loaded only while that machine is open
Custom-style/Shared/             Variables  Typography  Layout  Responsive  + component CSS imported by Shared.css
Custom-Script/Components/<Machine>/   <Machine>.js  <Machine>State.js  <Machine>Config.js  (+ <Machine>Scene.js and helpers)
Custom-Script/Components/Shared/ reusable components (Store, Lifecycle, MachineComponent, ThreeRig, ...)
Custom-Script/Services/          AjaxService  ApiService  FixtureSource  DataService  AssetService  Contracts
Custom-Script/Config/            AppConfig  Routes  MachineRegistry
Custom-Script/Utils/             Constants  DOMUtils  Validation  jq
Data/                            JSON fixtures that match the DTO contracts (Phase 3 backend will send the same shapes)
tests/project/                   `node --test` files; `helpers/dom.mjs` gives a jsdom + jQuery window
```

A machine owns **its own** `.js`, `State.js`, `Config.js`, `Scene.js` and `.css`. Common behaviour goes in `Components/Shared/`, but a machine's own geometry, rules and wording stay in the machine's files. Do not make one generic component that all machines configure.

## 3. Machine module contract

```js
export default class Junior103 extends MachineComponent {   // Components/Shared/MachineComponent.js
  createStore() { return new Store(reduceJunior103, initialJunior103); }  // one authoritative state
  buildDom()    { /* markup inside this.$host only */ }
  async createScene() { /* dynamic import('three') through ThreeLoader; register disposal on this.lifecycle */ }
  bindEvents()  { /* this.lifecycle.on(...), this.lifecycle.listen(...) */ }
  render(state) { /* cheap, idempotent: paint state into DOM and scene */ }
}
```

- State changes only through `store.dispatch({type, ...})`. A reducer is pure, validates input (finite numbers, known ids, allowed transitions) and returns the next state or `reject('reason')` (`Store.js`). Invalid input never changes state.
- Everything that is started must be registered on `this.lifecycle` (listener, timer, animation frame, observer, audio, Three.js object). `destroy()` must leave no listener, frame loop, or GPU resource behind. Leaving a machine and opening another must not leak.
- Render only when something changed (`invalidate()` on the rig); stop the loop when the canvas is hidden; honour `prefers-reduced-motion` (static states, no auto orbit).
- Keyboard alternative for every pointer action; touch must work (two-finger pinch zoom and orbit); every button is a real `<button>` or `<a>` with an accessible name and visible focus.
- Data comes from the `machine` DTO (`Data/Machines/<id>.json`). Wording and numbers must not be hard-coded in components when the DTO has them.

## 4. Tests

- `npm run test:project` runs `tests/project/*.test.mjs` with Node's built-in runner. Pure logic (state, config, maths) is tested directly. DOM behaviour is tested with `tests/project/helpers/dom.mjs` (jsdom + jQuery). Three.js code is tested without WebGL by passing fake renderers and counting `dispose()` calls.
- A test says what a learner would notice ("opening a powered machine switches it off"), not how the code is built. Never weaken or delete a test to make it pass.
- Run only your own tests while working (`node --test tests/project/<yours>.test.mjs`) and `npx eslint <your paths>`. The full build and full suite are run by the integration step.

## 5. Delivery

- The home page must not download Three.js or any machine. Machine modules, pages, stylesheets and page markup are loaded on demand (`Config/MachineRegistry.js`, `Config/Routes.js`).
- `npm run build:project` writes `dist-project/`. `FAST_BUILD=1` skips slow compression for local work. `npm run serve:project` serves it (default port 5173; set `PORT`).
- CSP stays `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'`. No outside fonts, scripts, images or models.

## 6. Reference behaviour

`docs/REFERENCE_ANALYSIS.md` lists the reference features and where each lives in `src/`. When this document and the reference disagree about behaviour, the reference wins; when they disagree about structure, this document wins.
