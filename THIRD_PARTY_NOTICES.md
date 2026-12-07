# Third-party notices

The table covers both builds in this repository: the older app in `src/` (`npm run build`, `dist/`) and the Project frontend on branch `PROJECT` (`npm run build:project`, `dist-project/`). The last column says where each item lives; the section "Project frontend" below says what the Project frontend does and does not use.

| Component | Used for | Licence | Where it lives |
|---|---|---|---|
| `three` 0.186 | All 3D rendering | MIT | npm dependency, bundled |
| `@mediapipe/tasks-vision` 1.2.0 | On-device hand tracking for the 3D dust-bag change | Apache-2.0 (the package's `license` field) | npm dependency; its JavaScript is bundled and its WebAssembly (`vision_wasm_internal.*`) is copied to `dist/static/mediapipe-1.2.0/` |
| `@fontsource/chakra-petch`, `@fontsource/ibm-plex-sans-condensed`, `@fontsource/ibm-plex-mono` | Typography: wordmark and large numbers (Chakra Petch), body and labels (IBM Plex Sans Condensed), codes, units and keycaps (IBM Plex Mono) | SIL Open Font License 1.1 | npm dev dependencies; only the latin-subset `.woff2` files are used, and the build hashes them into `dist/static/fonts/`. No Google Fonts request is made at runtime. |
| `hand_landmarker.task` (HandLandmarker, float16) | The hand-landmark model | Published by Google for MediaPipe under Apache-2.0 (per the MediaPipe documentation and model card, as read when it was added; re-check before redistributing outside this project) | `src/assets/models/hand_landmarker.task`, served as `dist/static/hand_landmarker-<hash>.task` |
| `jquery` 3.7.1 | DOM and AJAX of the Project frontend (`$`, `$.ajax`), loaded on demand through `Custom-Script/Utils/jq.js` | MIT | npm dev dependency; esbuild bundles it into its own chunk, `dist-project/static/chunks/jquery-<hash>.js`. Not used by the older app |
| `eslint` 9.39.5, `@eslint/js` 9.39.5, `globals` 17.15.0 | Linting the Project frontend (`npm run lint`) | MIT | npm dev dependencies only. Not bundled and not shipped |
| `jsdom` 26.1.0 | A DOM for the Project frontend's tests (`tests/project/helpers/dom.mjs`) | MIT | npm dev dependency only. Not bundled and not shipped |
| `esbuild` 0.28.2 | Bundling, code splitting and CSS build for both builds | MIT | npm dev dependency only. Not shipped |

The model was downloaded from
`https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`
and has sha256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.

MediaPipe contains code that can upload anonymous usage logs. The build removes that call (`build.mjs`, plugin `mediapipe-no-telemetry`), the Content-Security-Policy forbids any origin except this site's own, and a test checks both. Camera video is processed in the browser only.

## Project frontend (branch `PROJECT`)

- **Used and shipped:** `three` (MIT), `jquery` (MIT), the three `@fontsource` families (SIL OFL 1.1). The Project frontend takes the seven latin `.woff2` files from `Assets/Fonts/`, which are byte-identical copies of the `@fontsource` files (checked by SHA-1), and the build hashes them into `dist-project/static/fonts/`. No outside font, script, image or model is requested at run time.
- **Used for development only, never shipped:** `eslint` with `@eslint/js` and `globals`, `jsdom`, `esbuild` (all MIT).
- **Not used:** the hand model (`hand_landmarker.task`) and `@mediapipe/tasks-vision`. Camera hand control is out of scope for the Project frontend. Nothing under `Custom-Script/`, `Pages(fix)/` or `Custom-style/` imports MediaPipe (the rule scan `scripts/check-project.mjs` fails if one does), a build of `dist-project/` made for this check contains neither the package nor the model, and the Project's `Permissions-Policy` is `camera=()`. The package is still listed in `package.json` only because the older app on `main` needs it.
- **Animated hands in the maintenance lessons** are a skinned mesh created in code (`Custom-Script/Components/MaintenanceChecklist/Stage/HandRig.js`) and authored poses. They use no model file and no hand tracking.
- **Recorded guide voice** (`Assets/Audio/*.mp3`, 31 clips): produced with `scripts/make-guide-audio.py`, which uses the `kokoro-onnx` package and the Kokoro model files (voices `bf_emma` for English and `hf_alpha` for Hinglish). The licences of that package and of the model files are not recorded in this repository: confirm them before redistributing the clips outside this project.
- **Licence texts.** The Project build runs esbuild with `legalComments: 'none'`, so the licence comments inside bundled library code are removed from the output. This file is where the licences of the bundled libraries are listed.
- **Data.** Supplier links and nameplate transcriptions in `Data/Machines/*.json` keep their source attribution in the `sources` and `specs` fields.
