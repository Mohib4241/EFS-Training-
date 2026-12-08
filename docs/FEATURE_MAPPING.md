# Feature mapping: reference app to Project frontend

For every feature listed in [REFERENCE_ANALYSIS.md](REFERENCE_ANALYSIS.md): where it lived in the reference (`src/`), where it lives now, and its status.

**How to read the status.** *done* means the behaviour is implemented in the code named in the table and has tests in `tests/project/`. It does not mean it was checked by eye in a browser: this documentation pass did not measure the 3D look, frame rate or touch feel (tests run in jsdom with a fake renderer). Anything that is not fully done says so in plain words, with the limit.

Paths are under `Custom-Script/Components/` unless they start with `Data/`, `Pages(fix)/`, `Custom-style/` or `Assets/`. "Shell" means `Shared/MachineShell.js`, which gives every machine page the same layout. Counts of parts and faults come from `Data/Machines/<id>.json`.

See also [ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit and [API_CONTRACTS.md](API_CONTRACTS.md) for the data shapes.

## 0. Pages and addresses

| Reference | Now | Status |
|---|---|---|
| `#home` | `#/home` (`Pages(fix)/Home`) | done. Welcome page, four steps, a card for Soft and one for Hard (machine counts come from the data) |
| `#junior-103`, `#junior-429`, the scrubber page | `#/soft-services/equipment/<id>` for `junior-103`, `junior-429`, `hyper-2000b` | done |
| `#junior-103/maintenance`, `#junior-429/maintenance` | `#/soft-services/maintenance/<id>` | done |
| `#maintenance` (machine selector) | `#/soft-services/maintenance` | done |
| `#maintenance/hyper-2000b` (scrubber observation lesson) | `#/soft-services/maintenance/hyper-2000b` | done (written steps, see section 3) |
| `#hard-services` | `#/hard-services` | done |
| `#equipment/<id>` for the six Hard machines | `#/hard-services/equipment/<id>` | done. A machine id under the wrong department is "not found" |
| `#equipment/<id>/maintenance` | `#/hard-services/maintenance/<id>` | done |
| `#hard-maintenance` (all Hard inspection cards) | `#/hard-services/maintenance` | **different**: it is a machine selector like the Soft one; the three checklists of a machine are tabs on that machine's checklist page, not all cards on one page |
| Back and Forward through `popstate` | `hashchange` in `Navigation/Router.js` | done |
| Sidebar of nested `<details>`, rail, drawer with Escape, breadcrumb | `Navigation/Navigation.js`, `Data/Navigation/navigation.json`, `Custom-style/Navigation/Navigation.css` | done. Rail on desktop machine pages; drawer on screens up to 1050 px with Escape, and the page behind the drawer is `inert`. **Limit:** the collapse choice is written to `localStorage` but never read back; on every route change the rail is set from the route (collapsed on machine pages on desktop, open on Home). The skip link keeps the address unchanged |
| Machine order for next and previous: 103, 429, scrubber, motor-1ph, motor-3ph, alternator, megger, multimeter, cascade | `Utils/Constants.js` `MACHINES`; Previous and Next links in `Shared/EquipmentPage.js` | done, but the links stay inside one department (the Soft list and the Hard list are separate), so there is no jump from the scrubber to the 1-phase motor |
| Not-found | `Navigation/PageHost.js` | done. "That page does not exist" with a link home |

## 1. Soft Services (3 machines)

| Reference feature | Where it lives now | Status |
|---|---|---|
| **Junior 103**: 18 parts, 8 specification rows with sources, supplier links | `Data/Machines/junior-103.json` (`parts`, `specs` as `[label, value, source]`, `sources`); shown by `Junior103/Junior103Info.js` | done |
| 103 3D model (procedural) | `Junior103/Junior103Scene.js`, `Body`, `AirPath`, `Power`, `Kit`; stage wiring in `Junior103View.js` | done |
| 103 plug glides into a socket and the cable follows; connected is not on; power needs assembled and plugged; opening isolates | `Junior103/Junior103State.js` (reducer, interlocks), `Junior103Power.js` (plug and cable) | done |
| 103 motor and fan rotate; airflow dots; floor tool stroke; virtual dust pickup | `Junior103Effects.js`, `Junior103AirPath.js`, `Junior103Cleaning.js`; state fields `airflow`, `stroke`, `dust` | done. Pickup counts markers only, "no cleaning rate is claimed" (stated in the file) |
| 103 floor tool setting hard or soft | `Junior103Config.js` (`FLOOR_MODES`), `Junior103Controls.js` | done |
| 103 airflow conditions: clear, hose restriction, filter loaded | fault finder over `Data/Machines/junior-103.json` `faults` (3: `clear`, `hose`, `filter`) | done. Pickup works only on the clear condition |
| 103 six operator checks, in order | `Junior103Config.js` `OPERATOR_CHECKS`, shown in `Junior103Info.js`; state `checks` | done. **Limit:** this wording is in the config file, not in the data |
| **Junior 429**: 19 parts, 8 spec rows | `Data/Machines/junior-429.json`; `Junior429/Junior429.js` | done |
| 429 wet or dry `pickupMode` | `Junior429State.js` (`PICKUP_MODES`), `Junior429Controls.js`, `Junior429Pickup.js` | done. Wet shows the wide squeegee, the float guard and the tank; dry shows the dry filter and bag. Dry swaps the entries listed in `dryParts` (today one entry, the floor tool) |
| 429 must be assembled and plugged before power; changing mode isolates | `Junior429State.js` | done |
| 429 tool stroke, floor tool, pickup markers, air and liquid paths | `Junior429Flow.js`, `Junior429Tools.js`, `Junior429Floor.js`, `Junior429Pickup.js` | done |
| 429 conditions | `faults` (4: `clear` and `hose` for both modes, `filter` dry only, `full` wet only), filtered by `Junior429Faults.js` | done. One more condition than the reference's three (`full`) |
| 429 own Guide wiring | `Junior429Guide.js` | done |
| **HYPER 2000B**: 16 parts, own state | `Data/Machines/hyper-2000b.json`; `Hyper2000B/Hyper2000BState.js` | done |
| HYPER 2000B operating: virtual battery, "connected is not running", brush, solution and suction as separate jobs, lifted brush shuts the solution valve and cannot scrub, lifted squeegee leaves water | `Hyper2000BState.js` (rules in the file header), `Hyper2000BOperate.js` (folded panel) | done |
| HYPER 2000B scrub floor: dirt rubbed off, floor left wet, squeegee wipes it | `Hyper2000BFloor.js` (two grids), `Hyper2000BPath.js` (lane pass, pure maths) | done. Teaching picture; no coverage, water use or runtime is predicted (stated in the state file) |
| HYPER 2000B isolated observation lesson | `Data/Maintenance/hyper-2000b.json` (task `observation`, rule `scrubber-observation`); see section 3 | done, as written steps |
| HYPER 2000B conditions | `faults` (7: three built from the observation checks and four with a separate `symptom`) | done |
| Both vacuums and the scrubber: auto orbit | button in `Junior103.js` (`autoTurn`), `Junior429Controls.js`, `Hyper2000B.js` (`autoOrbit`) | done. Never runs under reduced motion |
| Soft Services start page | `Pages(fix)/Soft-Services/SoftServices.js` | done. A card per machine: Explore and Maintenance |
| Wording in data, not in code | specs, parts, faults, sources in JSON | mostly done; the 103 operator checks and the status messages are in config files |

## 2. Hard Services (6 machines)

All six share the same data shape (`id, name, brand, reference, intro, purpose, principle, parts, facts, inputs, equations, variables, assumptions, quiz, sources, faults`, plus `checklists`, which nothing reads) and the same page parts: the shell, teardown slider, layer dock, parts list, fault finder, experiment panel with chart, quiz, Guide and the short Inspect mode. Each has 9 faults, 3 checklists (3 checks each) and one quiz question. The calculation is pure code in the file named below.

| Machine (parts) | Inputs (reference had the same) | Calculation and where | Interlocks and 3D specials | Status |
|---|---|---|---|---|
| Motor 1 phase (17) `Motor1Phase/` | frequency, poles, slip, start circuit | synchronous speed, rotor speed, forward-field frequency: `calculateMotor` in `Motor1PhaseState.js`; chart `chartFor` | opening isolates the supply; start needs connected and assembled; start circuit choice | done |
| Motor 3 phase (14) `Motor3Phase/` | frequency, poles, slip, air gap, sequence, supply | synchronous and rotor speed, rotor frequency, rotor copper loss, converted power: `calculateMotor` in `Motor3PhaseState.js`; `Motor3PhaseReadouts.js` | start needs the supply connected with all three phases | done |
| Alternator (14) `Alternator/` | speed, flux | `f = p n / 120` and `E / Eref = (n / 1500)(flux / 1 pu)`, four poles, open circuit, no AVR, no load: `AlternatorModel.js` | runs only assembled and connected to the virtual prime mover | done. First machine on the shared `MachineStage` |
| Megger (10) `Megger/` | test voltage, resistance, isolated | leakage `I = V / R`, and an illustrative RC discharge: `calculateMegger`, `leakageChart`, `dischargeChart` in `MeggerState.js` | safety order built in: isolate, then leads, then test; a finished test leaves a stored voltage that must discharge (simulation time) before anything else changes; `MeggerDisplay.js` draws the reading on a 2D canvas texture, with a plain panel where there is no 2D canvas | done |
| Multimeter (10) `Multimeter/` | source voltage, load resistance, function, jack, isolated | ideal DC source across one resistor and an ideal meter: `MultimeterModel.js` | a wrong jack is refused; resistance needs the circuit isolated; leads move to the circuit (`MultimeterLeads.js`) | done |
| HVAC Cascade (12) `HvacCascade/` | demand, delta T, strategy, unavailable unit, flow proved | `Nrequested = ceil(Q / 40 kW)` limited to available units, delivered and unmet load, flow from `Q / (cp dT)`: `HvacCascadeModel.js` | no stage is ever requested without proved flow; moving water and request links (`HvacCascadeFlow.js`) | done |

| Reference feature (Hard) | Where it lives now | Status |
|---|---|---|
| Hard module data (`hard-content.js`) | `Data/Machines/<id>.json` through `DataService` | done |
| Experiments: sliders, then pure calculation, then chart and readout, with stated assumptions | `Shared/ExperimentPanel.js`, `ExperimentChart.js`, `ExperimentInput.js` (one shared input rule, tested for Megger and the 1-phase motor); each machine's panel file; `equations`, `variables` and `assumptions` come from the data | done |
| Quiz, one question per machine with explanation | `Shared/QuizPanel.js`; `quiz` in the data. The answer and explanation stay in memory until Check | done |
| Fault finding, 9 per machine, cause and check text from the data, no invented numbers | `Shared/FaultFinder.js` over `faults`; the scene highlights the named parts | done. The checks are worded for a machine that is switched off and isolated |
| Three checklists per machine (lesson, isolate, ordered observations, report) | `Data/Maintenance/<id>.json`; rule `hard-inspection` (`Tasks/InspectionRules.js`); short Inspect mode on the machine page: `Shared/MachineInspection.js`, `Shared/InspectionPanel.js` | done. See section 3 |
| Hard Services start page | `Pages(fix)/Hard-Services/HardServices.js` | done |
| Hard machines do not download vacuum rules | `MaintenanceChecklist/HardPractice.js`, `Tasks/HardRules.js` | done (a test checks it) |
| Navigation: Motors, Induction, Instruments, HVAC | `Data/Navigation/navigation.json` | done. 26 nodes in the whole tree |

## 3. Maintenance

| Reference feature | Where it lives now | Status |
|---|---|---|
| Maintenance Checklist screen: lesson frames, then animated lesson with hands, then interactive practice | `MaintenanceChecklist/MaintenanceChecklist.js`, `ChecklistView.js`, `MaintenanceChecklistState.js`, `PlanBuilder.js` | done |
| Vacuum tasks: `filter` and `bag` and `terminals` (Junior 103); `wet-filter` and `bag` and `terminals` (Junior 429) | `Data/Maintenance/junior-103.json`, `junior-429.json`; rules `Tasks/FilterWash.js`, `WetFilter.js`, `BagChange.js`, `Terminals.js` | done. Wash 12 steps and 16 frames (103), bag 9 steps and 11 frames, connector 3 steps and 5 frames. Each task lists sources and limits; the weekly interval is labelled as the site training schedule, not an OEM interval |
| Scrubber and Hard lessons | `Data/Maintenance/hyper-2000b.json` (1 task), `motor-1ph.json` ... `cascade.json` (3 tasks each); rules `scrubber-observation` and `hard-inspection` | done, with a limit: these are **written steps** (`TextStage.js`) with the observation practice, not an animated 3D hand lesson. The 3D hands exist only for the four vacuum tasks |
| Animated hands that show a step ("Watch how") | `Stage/HandRig.js`, `HandPoses.js`, `HandPlacement.js`, `StageHands.js`, `DemoSampler.js`, `Stage/VacuumStage.js`, `TaskScene.js` | done. A skinned mesh made in code, no model file. The lesson picture is a pure function of time, so any step can be reached from any other |
| Lesson playback: pause, resume, replay, previous, next, captions, scrubber, progress | `LessonPlayer.js`, `LessonState.js` | done. Also speed 0.5, 1 and 2, and full screen on the stage (where the browser allows it). Under reduced motion play is refused and the learner steps with Next and Previous |
| Lesson progress separate from practice progress; practice locked until the lesson is watched | `MaintenanceChecklistState.js` | done |
| Practice: pointer hold, move, release; explicit keyboard alternative; wrong action rejected with a reason; sequence gates; reset | `Stage/PracticeInteraction.js`, `StagePicking.js` (pointer); `PracticePanel.js` (a button per action); `Tasks/*.js` (rules); `practice/reset` action | done. On the written stage there is nothing to drag, so the buttons do every action |
| Practice by the learner's own hands in the webcam | not rebuilt | **not done, by decision.** See section 5 |
| Observation practice: isolate first, observe in order, report the concern; "no concern" refused | `Shared/InspectionPanel.js`, `Tasks/InspectionRules.js`, `MaintenanceChecklist/PracticeCore.js` | done |
| Written fallback without WebGL | `StageLoader.js`, `TextStage.js` | done. Also used when the 3D stage fails to load or throws |
| Progress between visits | `Shared/MaintenancePage.js` (a `Map` by machine id) | **limit:** kept only until the page is reloaded; nothing is stored in the browser or sent to a server |
| Spoken narration of the lesson | none | **not done.** Lessons are captioned. The Guide's `speakStep` exists but nothing in the Maintenance Checklist calls it |
| Lesson frames, steps, instructions, choices, limits, sources | `Data/Maintenance/<id>.json` (`MaintenanceDto`) | done, in the data, not in code |
| Machine-page "Inspect" mode (short isolated observation) | `Shared/MachineInspection.js` (Alternator), per-machine `*Inspection.js` / `*Inspect.js` for Motor 3 phase, Multimeter, HVAC Cascade; Motor 1 phase and Megger mount `InspectionPanel` directly | done. Separate from the checklist, so it does not count toward its tasks |

## 4. Shared features (all machines unless said)

| Reference feature | Reference location | Where it lives now | Status |
|---|---|---|---|
| Assembled / exploded model, stops Assembled 0, Head open 35, Inside 70, Exploded 100 | `look/motion.js` | `Shared/TeardownControls.js` (slider with named stops, Arrow keys, PageUp and PageDown jump to the next stop) and `Shared/Springs.js` | done |
| Staged teardown by layers 0 to 3, heavier layers settle slower | `look/layers.js`, `look/motion.js` | `Shared/Layers.js` (layer of every part of all nine machines), `Springs.js` (`LAYER_STIFFNESS`, `LAYER_WINDOWS`) | done |
| Layer dock | `look/ui.js` | `Shared/LayerDock.js` | done. Folded by default; "Show inside" hides the outer shell |
| Part list and detail sheet | `viewer.js`, `hard-viewer.js` | `Shared/PartPanel.js` (grouped by the data's own group names; "Whole machine" selects nothing) | done |
| Part hover and selection | `viewer.js`, `hard-viewer.js` | `Shared/PartPicker.js` | done. Hover highlights and shows a name card without selecting; a click or tap selects; a drag, a pinch or any multi-touch never selects; touch never hovers |
| Camera: orbit, zoom, reset, fly to a part | viewers, `look/rig.js` | `Shared/OrbitCamera.js`, camera buttons in each machine file or `MachineStage.js` | done. Distance and elevation clamped |
| Auto orbit (renders only while visible) | viewers | `OrbitCamera.js` option; controls in the Junior 103, Junior 429 and HYPER 2000B | **partial:** the six Hard machines have no auto-orbit control |
| Floating part notes with a timeout and a cap | `look/info.js` | `Shared/PartNotes.js` | done |
| Internal view and cutaway | `look/rig.js` `ghost()` | per machine (`cutaway` or `inside` in each State file), "View inside" button | done |
| Part name labels | viewers | `Shared/PartLabels.js` (Alternator), `<Machine>Labels.js` (others) | done. Decoration only, hidden from screen readers |
| Tooltips and keyboard help | `look/ui.js` | `Shared/Tooltip.js`, `Shared/Modal.js` | done. The "Keyboard and touch" help dialog exists only on the pages that import `Modal`: Junior 103, Junior 429, Alternator, Multimeter and HVAC Cascade |
| Reduced motion | CSS and viewers | `ThreeRig.js` passes `reduced` to frame callbacks; `OrbitCamera.js`; `LessonPlayer.js`; `@media (prefers-reduced-motion: reduce)` in 14 stylesheets | done |
| Render on demand, hidden canvas, pixel ratio cap 1.75, one 1024 shadow map, quality governor | `look/rig.js` | `Shared/ThreeRig.js`, `Springs.js` `createQuality` | done |
| Disposal of every GPU resource when leaving | `sim3d/lifecycle.js` | `Shared/Lifecycle.js`, `ResourceTracker.js` | done. Tests count `dispose()` calls on a fake renderer |
| Guides: Machine Guide, Page Guide, Guide; English and Hinglish; no dialogue box | `guide-content.js`, `guidance.js` | `Shared/Guide.js`, `GuideTour.js`, `Narrator.js`, `GuideAudio.js`; `Data/Guide/<id>.json` (8 steps per kind per language) | done on the nine machine pages. Not on the Maintenance Checklist |
| Recorded voice for guide cards, browser voice for part names and step text | `guide-audio.js`, `src/assets/audio` | `Assets/Audio/*.mp3` (31 clips, 17 English and 14 Hinglish), `Data/Guide/audio-index.json`, `GuideAudio.js` finds a clip by a hash of the exact words | done. A card whose wording has no clip is read by the browser voice. Sound is on by default and the choice is remembered |
| Keyboard: Arrow Up and Down open and close, Home assemble, End explode, R reset, Escape | viewers, `look/ui.js` | `Shared/KeyboardShortcuts.js` `machineShortcuts` (Arrow keys move by 5 percent; 10 on the Junior 429 and the 3-phase motor), plus F for Parts & controls; Left and Right and plus, minus, 0 in the 3D view (`OrbitCamera.js`) | done. Keys are ignored while typing in a field or when Ctrl, Cmd or Alt is held |
| Palm flick to the next or previous machine (camera) | viewers | Previous and Next links on the equipment page | replaced, by decision (no camera control) |
| Touch: two-finger pinch zoom and orbit | viewers | `OrbitCamera.js`, `PartPicker.js` | done. On a phone the machine panels are a bottom sheet (`MachineShell.js`) |
| Pages open collapsed and simple | owner request | `Shared/MachineShell.js`, `Shared/GuideTiles.js` | done. Only the machine, the numbered guide tiles (floating top-right of the stage; one row on a phone) and the Guide in the page heading are shown; the tiles are the guide (choosing one does the action and marks it; the Start tile opens its steps in place); one button or the F key opens the rest. Each machine lists its own tiles in its `<Machine>Config.js` (`LOOK`) |
| Page heading: eyebrow, title, subtitle, Choose equipment, sound, language, Guide | live site | `Shared/EquipmentPage.js`, `Pages(fix)/*/Equipment/Equipment.html`, `Shared/Guide.js` (compact form) | done |
| Sidebar: department icons, tag on a machine (`NavNode.tag`, Junior 429 "Wet & dry"), open machine highlighted | live site | `Navigation/Navigation.js`, `Data/Navigation/navigation.json` | done |
| Delivery: lazy 3D, hashed files cached for a year, HTML revalidated | `build.mjs`, `tests/delivery.test.mjs` | `build-project.mjs`, `server.mjs`, `render.yaml` | **partial:** the code is in place; the build currently fails on `Guide.css` (see [ARCHITECTURE.md](ARCHITECTURE.md) section 11). There is no size-budget test for the Project build |
| First load about 73 KB gzip, cap 90 KB | `tests/delivery.test.mjs` | the build prints a "First load" line (15.6 KB on a scratch build, jQuery excluded); the home page including jQuery is about 50.6 KB gzip | measured once by hand, not enforced by a test |
| Security: CSP `'self'` only, Permissions-Policy, self-hosted fonts | `render.yaml`, `server.mjs` | `render.project.yaml`, `server.mjs`, stricter on this branch (`script-src 'self'`, `camera=()`); fonts in `Assets/Fonts/` | done. No outside font, script, image or model |
| Data access | none (data in `src/*.js`) | `Services/*`, `Data/*.json` | done, with no backend yet. See [API_CONTRACTS.md](API_CONTRACTS.md) |
| Installable app (`sw.js`) | `src/sw.js` | none | **not rebuilt.** The icon files are in `Assets/Icons/`; there is no web manifest and no service worker |
| React copy of the shell | `src/react/` | none | **dropped**, by decision |

## 5. Not rebuilt, on purpose

- **Camera hand control** (the owner stopped it): MediaPipe (`@mediapipe/tasks-vision`), the 7.8 MB hand model, the camera hand code, the worker, the gesture recogniser, the distance coach. The Project frontend has no camera access: `Permissions-Policy: camera=()`, no `wasm-unsafe-eval` in the CSP, and the rule scan rejects `mediapipe` and `tasks-vision` in the scripts. Every pointer action has a keyboard and a touch alternative.
- **React copy of the shell** and the installable-app files.

The animated teaching hands of the vacuum lessons are kept: they show a step and cannot be controlled by the learner's hands.
