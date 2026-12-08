# API contracts

What the Project frontend sends and expects. The frontend today reads JSON files from `Data/` (the **fixtures**). The backend, an ASP.NET Core MVC application, is **Phase 3 and does not exist yet**: no controller, service or repository has been written. This document defines what it must provide so that switching the frontend to it changes one setting and no component.

Everything below was checked against `Custom-Script/Services/*.js`, the fixtures in `Data/`, and by running the frontend's own AJAX layer against a real HTTP server (section 6). The code that enforces the shapes is `Custom-Script/Services/Contracts.js`; the paths are the ones in `Custom-Script/Services/ApiService.js`.

## 1. Conventions

- **Transport.** HTTP GET, JSON (`dataType: 'json'`), UTF-8. The frontend sends no body, no query string and no custom header. jQuery adds `Accept: application/json, text/javascript, */*; q=0.01` and `X-Requested-With: XMLHttpRequest` (same-origin only). Cookies go with same-origin requests; there is no `Authorization` header and no anti-forgery token.
- **Reads only.** The frontend never writes to the backend today. `ajaxJson(url, body, method)` exists in `AjaxService.js` for future POST and PUT, and nothing calls it.
- **Base address.** `AppConfig.apiBaseUrl`, `/api` by default (relative, so it works behind any host). The backend must be on the **same origin** as the site, or behind a reverse proxy at `/api`: the Content-Security-Policy is `default-src 'self'`, so any other origin is blocked unless `connect-src` is added in `render.yaml` and `server.mjs`.
- **Timeout.** 30 seconds per request (`AppConfig.requestTimeoutMs`).
- **Ids.** `id` and `machineId` are lowercase with digits and hyphens (`[a-z0-9][a-z0-9-]*`), for example `junior-103`. The path parameter is URL-encoded by the frontend.
- **Caching in the frontend.** `DataService` keeps every successful reply in memory by endpoint and machine id for the life of the page, so each endpoint is asked at most once per page load per machine. A failed request is not remembered. Identical GETs that are still running share one request. Send `Cache-Control: no-cache` (or a short `max-age` with an `ETag`) so a reload sees new content; the static server does the same for `Data/*.json`.
- **Language.** There is no language parameter. The guide reply carries both languages and the frontend chooses.
- **Routes inside the data.** `route`, `maintenanceRoute` and navigation `route` values are frontend hash addresses (`#/soft-services/equipment/junior-103`), not API paths. The backend stores and returns them as text.

## 2. Endpoints

All six are `GET`, return `200` with a JSON body, and need no authentication in this version. The frontend calls them only through `DataService` and only when `dataSource` is `api`.

| # | Path | Response | Called when | Fixture it replaces |
|---|---|---|---|---|
| 1 | `GET /api/navigation` | `NavigationDto` | once at start (`app.js`) | `Data/Navigation/navigation.json` |
| 2 | `GET /api/machines` | `MachineListDto` | Home, both department pages, both maintenance selectors, previous and next links, `getMachinesFor` | `Data/Machines/index.json` |
| 3 | `GET /api/machines/{id}` | `MachineDto` | an equipment page, a maintenance page | `Data/Machines/{id}.json` |
| 4 | `GET /api/machines/{id}/maintenance` | `MaintenanceDto` | a maintenance page; a machine page's "Inspect" mode | `Data/Maintenance/{id}.json` |
| 5 | `GET /api/machines/{id}/guide` | `GuideDto` | a machine page (the Guide toolbar) | `Data/Guide/{id}.json` |
| 6 | `GET /api/guide/audio-index` | `AudioIndexDto` | a machine page, when the Guide mounts | `Data/Guide/audio-index.json` |

### Status codes and how the frontend reacts

| Status | Frontend code (`AjaxError.code`) | What the learner sees |
|---|---|---|
| `200` with a valid body | none | the page |
| `200` with an empty body, or a body that is not valid JSON | `parse` | "This page could not open", with the reason "The answer could not be read." and Try again |
| `200` with valid JSON of the wrong shape | `ContractError` (not an `AjaxError`) | "The data for this page is not in the expected format." and Try again |
| `204` | `empty` (the frontend refuses an empty reply) | "The server sent nothing back." |
| `404` | `not-found` | "That item was not found." Use it for an unknown `{id}` |
| `401`, `403` | `unauthorized` | "You are not allowed to see that." |
| `500` and above | `server` | "The server had a problem." |
| any other `4xx`, for example `400` or `409` | `error` | "The request failed." |
| no answer (offline, blocked) | `network` | "The server could not be reached." |
| no answer in 30 s | `timeout` | "The server took too long to answer." |

The frontend does not read an error body, so the backend may send RFC 7807 `application/problem+json` for its own logs; the frontend ignores it. The reply may carry any `Content-Type`: jQuery parses the body as JSON either way. A failure of the navigation endpoint at start shows "The academy could not start" with Try again. A failure on one page shows an error panel on that page and leaves the sidebar working. A failure of the guide, the audio index or (on a machine page) the maintenance data does not stop the machine: the Guide or the Inspect mode is skipped with a console warning.

A machine whose reply is missing `parts`, whose fault names a part that does not exist, or whose guide lacks a language shows the "not in the expected format" panel. These checks (`Contracts.js`) are the minimum; section 4 lists every field the components read.

## 3. DTOs

Notation: **R** = required, checked by `Contracts.js` (a reply without it is rejected). **U** = not checked, but at least one component reads it (omitting it shows blank text or hides a feature; some Hard fields are read by only some of the six machines). **F** = present in today's fixtures and read by no component; the backend may omit it. `?` = optional.

Examples are real excerpts from `Data/`, with lists cut to their first item so they stay short.

### 3.1 NavigationDto

`GET /api/navigation`. A tree for the sidebar and the breadcrumb.

```json
{
  "departments": [
    {
      "id": "soft-services",
      "label": "Soft Services",
      "route": "#/soft-services",
      "children": [
        {
          "id": "equipment",
          "label": "Equipment",
          "children": [
            {
              "id": "vacuum-cleaner",
              "label": "Vacuum Cleaner",
              "children": [
                {
                  "id": "dry",
                  "label": "Dry",
                  "children": [
                    {
                      "id": "cleantech",
                      "label": "CleanTech",
                      "children": [
                        {
                          "id": "junior-103",
                          "label": "Junior 103",
                          "route": "#/soft-services/equipment/junior-103",
                          "machineId": "junior-103"
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      "id": "hard-services",
      "label": "Hard Services",
      "route": "#/hard-services",
      "children": [
        {
          "id": "maintenance-checklist",
          "label": "Maintenance Checklist",
          "route": "#/hard-services/maintenance"
        }
      ]
    }
  ]
}
```

| Field | Type | | Notes |
|---|---|---|---|
| `departments` | `NavNode[]` | R | non-empty. Today two: `soft-services`, `hard-services` |
| `NavNode.label` | string | R | non-empty, on every node at every depth |
| `NavNode.id` | string | U | not unique across the tree (the fixture has two nodes with id `cleantech`); only used for readability |
| `NavNode.route` | string | U | a hash address. A node with `children` becomes a `<details>` group, a node without becomes a link (`#/home` if `route` is missing) |
| `NavNode.machineId` | string | U | on the node that opens a machine; the breadcrumb of a maintenance page uses it to name the machine |
| `NavNode.tag` | string | U | optional small note shown beside the label in the sidebar (the fixture has one: `Wet & dry` on Junior 429). Omitted tags show nothing |
| `NavNode.children` | `NavNode[]` | U | optional |

Rules tested by `tests/project`: every `route` opens a real page, and each machine appears exactly once. The fixture has 26 nodes.

### 3.2 MachineListDto

`GET /api/machines`. One summary per machine, in learning order.

```json
{
  "machines": [
    {
      "id": "junior-103",
      "department": "soft",
      "name": "Junior 103",
      "short": "Junior 103",
      "brand": "CleanTech",
      "category": "Dry",
      "route": "#/soft-services/equipment/junior-103",
      "maintenanceRoute": "#/soft-services/maintenance/junior-103"
    },
    {
      "id": "motor-1ph",
      "department": "hard",
      "name": "Single-phase induction motor",
      "short": "1 Phase",
      "brand": "WEG",
      "category": "Motors · Induction",
      "route": "#/hard-services/equipment/motor-1ph",
      "maintenanceRoute": "#/hard-services/maintenance/motor-1ph"
    }
  ]
}
```

| Field | Type | | Notes |
|---|---|---|---|
| `machines` | `MachineSummary[]` | R | non-empty |
| `id` | string | R | valid id (see conventions) |
| `department` | `"soft"` or `"hard"` | R | decides which department page lists it |
| `name` | string | R | full name, shown as the card title |
| `short` | string | R | short name for links ("1 Phase") |
| `route` | string | R | hash address of its equipment page |
| `maintenanceRoute` | string | R | hash address of its checklist |
| `brand` | string | U | card subtitle |
| `category` | string | U | card eyebrow, for example `Dry`, `Motors · Induction` |

Every field of a summary is also present, with the same value, in the machine's own `MachineDto` (checked for all nine fixtures). The fixture lists nine machines (3 soft, 6 hard) in this order: `junior-103`, `junior-429`, `hyper-2000b`, `motor-1ph`, `motor-3ph`, `alternator`, `megger`, `multimeter`, `cascade`.

**Important:** the router accepts only the ids in the frontend's own `MACHINES` list (`Utils/Constants.js`). A tenth machine returned by the backend would get a card, but its link would answer "That page does not exist" until the frontend gets a component for it (see the README, "Add a machine").

### 3.3 MachineDto

`GET /api/machines/{id}`. Everything one machine page shows. There is one base shape and three families that add fields.

**Base (all nine machines)**

| Field | Type | | Notes |
|---|---|---|---|
| `id`, `department`, `name`, `short`, `route`, `maintenanceRoute`, `brand`, `category` | as in the summary | R or U as above | `id` must equal the `{id}` of the request |
| `intro` | string | R | one or two sentences under the title |
| `parts` | `Part[]` | R | at least 10 in every fixture (a test requires it); ids unique |
| `faults` | `Fault[]` | R | at least 3 in every fixture (a test requires it) |
| `sources` | `{ title, url }[]` | R | where the facts come from; shown as links |

**Part**

| Field | Type | | Notes |
|---|---|---|---|
| `id` | string | R | unique in the machine. The 3D model has geometry for exactly these ids (see the limit below) |
| `name` | string | R | shown in the parts list and spoken by the Guide |
| `body` | string | R | what the part is, shown in the detail sheet and the part note |
| `group` | string | U | the heading it is listed under (`Motor head`, `Enclosure`) |
| `why` | string | U | why it matters |
| `motion` | string | U | what it does when the machine runs or opens |
| `title`, `evidence` | string | U | Junior machines only: a headline and the provenance line of the model |

**Fault** (a "condition" in the fault finder)

| Field | Type | | Notes |
|---|---|---|---|
| `id` | string | R | |
| `label` | string | R | the dropdown text |
| `parts` | string[] | R | ids of parts to highlight; **every id must exist in `parts`** (checked) |
| `cause` | string | R | |
| `check` | string | R | worded for a machine that is switched off and isolated |
| `symptom` | string | U | optional; the label is used when absent (HYPER 2000B has four) |
| `modes` | `("wet"|"dry")[]` | U | Junior 429 only: the pickup modes in which the condition exists |
| `wet` | `{ parts, cause, check }` | U | Junior 429 only: the wording and parts for the wet setup |

**Family A: Junior 103 and Junior 429** (vacuum cleaners)

```json
{
  "id": "junior-103",
  "name": "Junior 103",
  "brand": "CleanTech",
  "category": "Dry",
  "intro": "A compact dry vacuum. Explore how the floor tool, filter and motor work together.",
  "parts": [
    {
      "id": "overview",
      "name": "Whole machine",
      "group": "Overview",
      "title": "Follow the air. Understand the machine.",
      "body": "The fan draws air through the floor tool and hose. Dust stays in the collection system; filtered air leaves the motor head.",
      "why": "Good pickup needs an open air path, the right floor tool and a serviceable filter.",
      "motion": "Connect the plug, then switch on. Open the model to explore each assembly.",
      "evidence": "Exterior informed by the reference unit. Internal shapes and positions are a teaching reconstruction, not a verified parts drawing."
    }
  ],
  "specs": [
    [
      "Supply",
      "220–240 V AC",
      "Unit nameplate"
    ]
  ],
  "sheet": "https://www.cleantech-gulf.com/wp-content/uploads/2022/09/Junior-103.pdf",
  "product": "https://www.cleantech-gulf.com/product/junior-103-made-in-italy/",
  "scope": "Dry pickup only. Isolate before opening.",
  "department": "soft",
  "route": "#/soft-services/equipment/junior-103",
  "maintenanceRoute": "#/soft-services/maintenance/junior-103",
  "faults": [
    {
      "id": "clear",
      "label": "Clear air path",
      "parts": [
        "tool",
        "wand",
        "hose",
        "inlet",
        "collector",
        "filter",
        "fan"
      ],
      "cause": "Air carries loose dirt to the collector. The fan creates a pressure difference. Air flows in through the tool, travels through the hose and passes the collection/filter system.",
      "check": "Nothing to find: this is the reference condition. Compare the other two with it."
    }
  ],
  "sources": [
    {
      "title": "Junior 103 · product listing",
      "url": "https://www.cleantech-gulf.com/product/junior-103-made-in-italy/"
    }
  ],
  "short": "Junior 103"
}
```

Extra fields: `specs` (`[label, value, source][]`, U; shown as a table with the source of each row), `scope` (string, U; the "what this model does not claim" line), `sheet` and `product` (URL strings, F: the same links are in `sources`). Junior 429 adds `dryParts` (`Part[]`, U): the entries that replace the same-id entries of `parts` when the machine is in dry mode (the fixture has one, `tool`). `parts` includes a pseudo-part `overview` ("Whole machine"), which is why the 103 has 18 entries and its 3D model has 17 parts.

**Family B: HYPER 2000B**

Extra fields: `color` (a CSS colour, U; the machine's accent). `principle` (string), `facts` (`[label, value][]`, the nameplate and supplier rows) and `checks` (the observation checks, which are also in the maintenance data) are in the fixture but the HYPER 2000B page does not read them (F). Its `faults` carry `symptom` on four of seven entries.

**Family C: the six Hard Services machines** (motors, alternator, megger, multimeter, cascade)

```json
{
  "id": "megger",
  "name": "Insulation resistance tester",
  "short": "Megger",
  "brand": "Megger",
  "reference": "MIT420/2 · instrument reference",
  "path": [
    "Instruments",
    "Megger"
  ],
  "color": "#cf4149",
  "symbol": "MΩ",
  "intro": "See why a high insulation resistance corresponds to a small leakage current.",
  "purpose": "Assessing insulation with a controlled DC test source under a competent, equipment-specific procedure.",
  "principle": "The tester applies a selected DC voltage and infers insulation resistance from measured current. Real insulation can have charging and absorption currents as well as steady leakage. This example isolates the steady resistive relationship and a separate illustrative RC discharge.",
  "parts": [
    {
      "id": "case",
      "name": "Protective case",
      "group": "Enclosure",
      "body": "An insulating enclosure protects the instrument and user interface.",
      "why": "Damage can compromise intended protection; a category marking is not permission for every test.",
      "motion": "Stationary outer case separates during reveal."
    }
  ],
  "facts": [
    [
      "Reference",
      "Megger MIT420/2"
    ]
  ],
  "inputs": [
    {
      "key": "testVoltage",
      "label": "Virtual DC test voltage",
      "options": [
        [
          50,
          "50 V"
        ],
        [
          100,
          "100 V"
        ],
        [
          250,
          "250 V"
        ],
        [
          500,
          "500 V"
        ],
        [
          1000,
          "1000 V"
        ]
      ],
      "value": 500,
      "type": "select"
    }
  ],
  "equations": [
    "Ileak [µA] = Vtest [V] / Rins [MΩ]",
    "Vstored(t) = V₀ exp(−t / RC)",
    "Illustration: Rdischarge = 1 MΩ; C = 1 µF; τ = 1 s"
  ],
  "variables": "Vtest and Vstored are DC voltages (V); Rins is insulation resistance (MΩ); Ileak is current (µA). In the separate discharge equation R is in ohms, C in farads and t in seconds, giving RC in seconds. One megohm times one microfarad is one second.",
  "assumptions": "Ideal steady resistor with no absorption, humidity, temperature correction, lead leakage or instrument error. The separate ideal capacitor charges instantly for illustration. Discharge uses simulation time and pauses off-page. Values below 0.1 V are displayed as zero to end this exercise; this is not a real safe-voltage criterion. No universal insulation pass threshold is provided.",
  "checks": [
    {
      "part": "case",
      "title": "Observe the enclosure",
      "body": "Check the schematic case and labels; appearance alone cannot verify protection."
    }
  ],
  "quiz": {
    "question": "At fixed test voltage, insulation resistance halves. What happens to ideal leakage current?",
    "answers": [
      "It halves",
      "It doubles",
      "It must become zero"
    ],
    "correct": 1,
    "explanation": "I = V/R. Lower resistance permits greater steady leakage for the same applied voltage; that alone does not specify the correct acceptance limit."
  },
  "sources": [
    {
      "title": "Megger · MIT400/2 family and documents",
      "url": "https://www.megger.com/en-ca/products/mit400/2-series"
    }
  ],
  "checklists": [
    {
      "id": "megger-1",
      "title": "Case, sockets and leads",
      "summary": "The first things checked before a tester is used: the case, the sockets and the leads.",
      "checks": [
        {
          "part": "case",
          "title": "Observe the enclosure",
          "body": "Check the schematic case and labels; appearance alone cannot verify protection."
        }
      ]
    }
  ],
  "department": "hard",
  "category": "Instruments",
  "route": "#/hard-services/equipment/megger",
  "maintenanceRoute": "#/hard-services/maintenance/megger",
  "faults": [
    {
      "id": "case-0-0",
      "label": "Observe the enclosure",
      "parts": [
        "case"
      ],
      "cause": "Check the schematic case and labels; appearance alone cannot verify protection.",
      "check": "Check the schematic case and labels; appearance alone cannot verify protection. Check with the machine switched off and isolated from power."
    }
  ]
}
```

| Field | Type | | Notes |
|---|---|---|---|
| `reference`, `purpose`, `principle` | string | U | |
| `color` | string | U | CSS colour of the machine's accent |
| `facts` | `[label, value][]` | U | |
| `inputs` | `Input[]` | U | the experiment sliders and selects (below) |
| `equations` | string[] | U | shown beside the experiment |
| `variables`, `assumptions` | string | U | |
| `quiz` | `{ question, answers: string[], correct: number, explanation }` | U | `correct` is the zero-based index of the right answer |
| `path` (string[]), `symbol` (string), `checks`, `checklists` | | F | not read. `checklists` repeats the three inspection tasks of the maintenance data |

**Input** (an experiment control). `key` and `label` are always present, and so are `value` and `type`. `type` is one of:
- `"range"`: also `unit`, `min`, `max`, `step` (numbers), for example `{ "key": "frequency", "label": "Supply frequency", "unit": "Hz", "min": 25, "max": 60, "step": 1, "value": 50, "type": "range" }`.
- `"select"`: also `options`, a list of `[value, label]` pairs, for example `[[2, "2 poles"], [4, "4 poles"]]`; `value` is one of the option values.
- `"checkbox"`: `value` is `true` or `false` (the Megger, Multimeter and Cascade have one each: isolated, flow proved).

The machine's own code validates every learner input against these definitions (range, step, allowed options), so the bounds in the data are the bounds the machine enforces. The Hard `inputs` keys are the ones the machine's calculation reads: `motor-1ph` has `frequency, poles, slip, startCircuit`; `motor-3ph` has `frequency, poles, slip, airgap, sequence, supply`; `alternator` has `speed, flux`; `megger` has `testVoltage, resistance, isolated`; `multimeter` has `sourceVoltage, loadResistance, function, jack, isolated`; `cascade` has `demand, deltaT, strategy, unavailable, flowProved`. A different set of keys needs a code change.

**Limits of the contract (be honest with the backend team).** The data supplies wording, numbers and ids; the 3D geometry, the interlocks and the calculations are code. The scene of each machine builds a mesh group for each known part id, the Junior 103 and 429 states have their part and fault ids written in `*Config.js`, and the Hard machines read their input keys by name. The backend can therefore change text, numbers within the defined ranges, sources and the order of lists, but adding or renaming a part, a fault id of a vacuum, or an input key needs a matching frontend change.

### 3.4 MaintenanceDto

`GET /api/machines/{id}/maintenance`. The tasks of the Maintenance Checklist, which the frontend turns into lesson frames and a practice. Not free text: each task names a practice rule in the frontend, and the plan builder replays the authored actions through that rule and rejects the task (page error) if an action is not allowed or the sequence does not finish.

| Field | Type | | Notes |
|---|---|---|---|
| `machineId` | string | R | |
| `tasks` | `Task[]` | R | non-empty. Fixture: 3 for each vacuum and each Hard machine, 1 for the HYPER 2000B |
| `Task.id` | string | R | valid id, unique in the machine |
| `Task.title` | string | R | |
| `Task.summary` | string | R | |
| `Task.kind` | `"lesson"` or `"inspection"` | R | decides the stage and the practice panel |
| `Task.rule` | string | U | the practice rule: `filter`, `wet-filter`, `bag`, `terminals`, `scrubber-observation`, `hard-inspection`. When missing, an inspection of `hyper-2000b` uses `scrubber-observation`, any other inspection uses `hard-inspection`, a lesson uses its own `id` |
| `Task.limits` | string | U | what the exercise does not establish |
| `Task.sources` | `{ title, url }[]` | U | a test requires at least one with a title and an address |

**Lesson task** (`kind: "lesson"`; the four vacuum rules). Extra fields:

| Field | Type | | Notes |
|---|---|---|---|
| `steps` | `{ id, label }[]` | U, needed | the ids must be exactly the phases of the rule, in order: `filter` and `wet-filter`: `isolate, release, open, remove, inspect, wash, drain, dry, check-dry, fit, close, secure`; `bag`: `isolate, release, open, remove, seal, dispose, fit, close, secure`; `terminals`: `isolate, inspect, decide` |
| `frames` | `Frame[]` | U, needed | the lesson, in order |
| `Frame` | `{ id, title, body, durationMs, action }` | | `action` is `{ type, ... }` where `type` is one of `isolate, unclip, open, remove, inspect, tap, wash, rack, dry, confirm-dry, fit, close, secure, seal, dispose, decide`, with extra keys such as `clip`, `area` or `choice`. A frame lasts at least 1,750 ms |
| `instructions` | `{ [phase]: { title, body } }` | U, needed | one entry per step id and one for `done` |
| `choices` | `{ [phase]: { id, label, hint, action }[] }` | U | the answer cards of a phase (for example "washable filter or paper media") |
| `cadence` | `{ label, days, source }` | U | the weekly interval, with its source |
| `scenario` | object | U | `bag`: `{ fillPercent, triggerPercent }` |

```json
{
  "machineId": "junior-103",
  "tasks": [
    {
      "id": "bag",
      "kind": "lesson",
      "title": "Change the dust bag",
      "summary": "Change the dust bag when it is full: watch the lesson, then practise it.",
      "rule": "bag",
      "cadence": null,
      "scenario": {
        "fillPercent": 80,
        "triggerPercent": 70
      },
      "steps": [
        {
          "id": "isolate",
          "label": "Switch off & unplug"
        },
        {
          "id": "release",
          "label": "Release both clips"
        }
      ],
      "frames": [
        {
          "id": "isolate-the-machine",
          "title": "Isolate the machine",
          "body": "Switch off and unplug before touching the clips or opening the cleaner.",
          "durationMs": 1800,
          "action": {
            "type": "isolate"
          }
        },
        {
          "id": "release-the-left-clip",
          "title": "Release the left clip",
          "body": "The retaining clips hold the head on the tank. Release the first clip.",
          "durationMs": 1200,
          "action": {
            "type": "unclip",
            "clip": "left"
          }
        }
      ],
      "instructions": {
        "isolate": {
          "title": "Switch off and unplug first.",
          "body": "Pull the plug out of the wall socket. Never open real equipment while it is connected."
        },
        "release": {
          "title": "Release both retaining clips.",
          "body": "Press each clip on the side of the tank. Both must be open before the head can be lifted."
        }
      },
      "choices": {},
      "limits": "The 70% trigger was supplied for this training exercise; it is not a verified service limit. The correct manual, fitted collection system and site waste procedure take precedence.",
      "sources": [
        {
          "title": "Junior 103 · product listing",
          "url": "https://www.cleantech-gulf.com/product/junior-103-made-in-italy/"
        }
      ]
    }
  ]
}
```

**Inspection task** (`kind: "inspection"`; `hard-inspection` and `scrubber-observation`). Extra fields:

| Field | Type | | Notes |
|---|---|---|---|
| `isolate` | `{ title, body, buttonLabel, note }` | needed | all four are required text |
| `checks` | `{ part, title, body, finding? }[]` | needed | at least one; `part` is a part id of the machine; the **last** check must have a `finding` (the concern the learner must report) unless `report.body` is given |
| `report` | `{ title, body?, options, doneTitle, doneBody }` | needed | `options` must contain one whose `action.choice` is `"report"`; the other option is the refused "no concern" |

```json
{
  "machineId": "megger",
  "tasks": [
    {
      "id": "megger-1",
      "kind": "inspection",
      "rule": "hard-inspection",
      "title": "Case, sockets and leads",
      "summary": "The first things checked before a tester is used: the case, the sockets and the leads.",
      "isolate": {
        "title": "Isolate before observing",
        "body": "Identify the energy sources, stop and isolate the virtual equipment. On real plant, use the authorised task-specific isolation and verification procedure.",
        "buttonLabel": "Isolate virtual equipment",
        "note": "Virtual isolation recorded. Identify the first highlighted part."
      },
      "checks": [
        {
          "part": "case",
          "title": "Observe the enclosure",
          "body": "Check the schematic case and labels; appearance alone cannot verify protection."
        },
        {
          "part": "terminals",
          "title": "Observe the sockets",
          "body": "Identify clean, undamaged-looking socket areas without touching real conductors."
        }
      ],
      "report": {
        "title": "Recognise and report the concern",
        "body": "The amber mark represents damaged lead insulation. Remove the tester and lead set from use and report the concern.",
        "options": [
          {
            "id": "report",
            "label": "Remove from use & report",
            "hint": "Keep it out of use until a competent person assesses it",
            "action": {
              "type": "report",
              "choice": "report"
            }
          },
          {
            "id": "clear",
            "label": "No concern · return to use",
            "hint": "Put it back into use",
            "action": {
              "type": "report",
              "choice": "clear"
            }
          }
        ],
        "doneTitle": "Concern recognised and reported.",
        "doneBody": "The virtual observation sequence is complete. It does not establish real equipment condition. This is not a maintenance certificate."
      },
      "limits": "A visual, power-isolated observation exercise on a teaching model. It shows what to look at and why. It never allows opening, testing, tightening or repairing real equipment, and it carries no measured limits, torques or intervals: those come from the exact manual and site procedure.",
      "sources": [
        {
          "title": "Megger · MIT400/2 family and documents",
          "url": "https://www.megger.com/en-ca/products/mit400/2-series"
        }
      ]
    }
  ]
}
```

### 3.5 GuideDto

`GET /api/machines/{id}/guide`. The Machine Guide, Page Guide and Guide steps, in two languages.

```json
{
  "machineId": "megger",
  "languages": [
    "english",
    "hinglish"
  ],
  "frames": {
    "guide": {
      "english": [
        {
          "id": "inside",
          "target": "inside",
          "gesture": "tap",
          "en": [
            "Step 1 · View inside",
            "Tap View inside. The machine opens out so every part can be seen, and it keeps turning."
          ],
          "hi": [
            "Step 1 · View inside",
            "View inside dabao. Machine khul jayegi, har part dikhega aur machine ghoomti rahegi."
          ],
          "speech": "View inside दबाओ। Machine खुल जाएगी, हर part दिखेगा और machine घूमती रहेगी।",
          "title": "Step 1 · View inside",
          "caption": "Tap View inside. The machine opens out so every part can be seen, and it keeps turning.",
          "spokenHi": "View inside दबाओ। Machine खुल जाएगी, हर part दिखेगा और machine घूमती रहेगी।",
          "audioHi": "व्यू इनसाइड दबाओ। मशीन खुल जाएगी, हर पार्ट दिखेगा और मशीन घूमती रहेगी।",
          "duration": 6120
        }
      ],
      "hinglish": [
        {
          "id": "inside",
          "target": "inside",
          "gesture": "tap",
          "en": [
            "Step 1 · View inside",
            "Tap View inside. The machine opens out so every part can be seen, and it keeps turning."
          ],
          "hi": [
            "Step 1 · View inside",
            "View inside dabao. Machine khul jayegi, har part dikhega aur machine ghoomti rahegi."
          ],
          "speech": "View inside दबाओ। Machine खुल जाएगी, हर part दिखेगा और machine घूमती रहेगी।",
          "title": "Step 1 · View inside",
          "caption": "View inside dabao. Machine khul jayegi, har part dikhega aur machine ghoomti rahegi.",
          "spokenHi": "View inside दबाओ। Machine खुल जाएगी, हर part दिखेगा और machine घूमती रहेगी।",
          "audioHi": "व्यू इनसाइड दबाओ। मशीन खुल जाएगी, हर पार्ट दिखेगा और मशीन घूमती रहेगी।",
          "duration": 5200
        }
      ]
    }
  }
}
```

(Excerpt: `frames.page` and `frames.machine` have the same shape as `frames.guide`.)

| Field | Type | | Notes |
|---|---|---|---|
| `machineId` | string | R | |
| `languages` | string[] | R | today `["english", "hinglish"]`. The frontend offers English and Hinglish (a constant in `Narrator.js`); every language listed here must have a frame list for each kind |
| `frames` | `{ guide, page, machine }` | R | for each of the three kinds and **each language in `languages`**, a list of frames (checked). Each list has 8 frames in the fixtures |
| `Frame.id` | string | U | the machine page reacts to some ids (`inside`, `run`, `connect`, `isolate` ...) by doing what the step says |
| `Frame.target` | string | U | the element the step rings: `inside`, `canvas`, `startup`, `maintenance`, `sound` ... (the machine maps these names to elements) |
| `Frame.title`, `Frame.caption` | string | U | the English card and its spoken words |
| `Frame.spokenHi`, `Frame.audioHi` | string | U | the Hinglish line spoken by the browser voice, and the Devanagari line recorded in the audio clip |
| `Frame.duration` | number (ms) | U | how long the step is held when sound is off |
| `Frame.gesture`, `Frame.speech`, `Frame.en`, `Frame.hi` | | F | not read |

### 3.6 AudioIndexDto

`GET /api/guide/audio-index`. A single object: the key of each recorded clip and its address. A clip's key is `en-` or `hi-` followed by a hash of the exact words it says (`GuideAudio.js`), so a card whose wording changed simply has no clip and the browser voice reads it.

```json
{
  "en-109071629ae6103673": "/Assets/Audio/en-109071629ae6103673.mp3",
  "en-23fe4a99051caa4858": "/Assets/Audio/en-23fe4a99051caa4858.mp3",
  "en-24c9d97ff69082c09f": "/Assets/Audio/en-24c9d97ff69082c09f.mp3"
}
```

Every value must be a non-empty string (checked). The addresses are fetched by a media element (the one deliberate exception to "all requests go through `AjaxService`"), must be same-origin, and a clip that fails falls back to the browser voice. The fixture has 31 entries and the 31 files are in `Assets/Audio/`.

## 4. What is checked and what is not

`Contracts.js` checks the least the frontend cannot work without: required fields, ids, unique part ids, every fault naming an existing part, a non-empty task list, a frame list for each guide language, and an audio index of strings. The tables above add what components read. A field that is neither **R** nor **U** nor **F** is unknown to the frontend and is ignored. Tests that load every fixture through these checks run in `tests/project/data.test.mjs`.

## 5. Switching the frontend to the API

1. In `index.html` change the data-source meta tag (and the base URL if the backend is not at `/api`):

   ```html
   <meta name="data-source" content="api">
   <meta name="api-base-url" content="/api">
   ```

   `build-project.mjs` keeps these two tags as they are in `dist-project/index.html`. For separate environments, set them when the site is deployed.
2. Host the backend on the same origin (or proxy `/api`), or add `connect-src` for its origin to the policy in `render.project.yaml` and `server.mjs`.
3. Reload. `AppConfig` is read once when the app starts. A value other than `api` quietly selects the fixtures.
4. Keep the fixtures in step: `tests/project/data.test.mjs` fails if `ApiService` and `FixtureSource` stop exposing the same six functions, and every fixture is checked by `Contracts.js`. The fixtures are also the best test data for the backend: the backend's replies should pass the same checks.
5. Static files (page markup, stylesheets, scripts, audio, icons, fonts) still come from the static site. Only the six data calls move.

`server.mjs` does not proxy and has no `/api`: with `data-source=api` it answers 404 to every data call. Use a real backend (or a proxy) for that test.

## 6. How the error table was checked

A throw-away script started a real HTTP server on the loopback address, pointed jQuery (in jsdom) at it and called `ajaxRequest` for each case. Results: valid JSON gave the data (also with a `text/plain` content type); `204` gave code `empty`; a `200` with an empty body gave `parse`; a body of `{oops` gave `parse`; `400` and `409` gave `error`; `404` gave `not-found`; `503` gave `server`. The request carried `Accept: application/json, text/javascript, */*; q=0.01` and `X-Requested-With: XMLHttpRequest`. The status mapping for 401, 403, timeout, abort and network failure is covered by `tests/project/ajax-jquery.test.mjs`. The six paths were checked by calling each `ApiService` function with a recording transport: `/api/navigation`, `/api/machines`, `/api/machines/megger`, `/api/machines/megger/maintenance`, `/api/machines/megger/guide`, `/api/guide/audio-index`.

## 7. Phase 3 plan: ASP.NET Core MVC mapping (NOT implemented)

This is a proposal for the backend. Nothing in this section exists in the repository. Names are suggestions; the contract is sections 2 and 3.

| Endpoint | Controller and action | Service | Repository | DTO |
|---|---|---|---|---|
| `GET /api/navigation` | `NavigationController.Get()` | `INavigationService.GetTreeAsync()` | `INavigationRepository.GetDepartmentsAsync()` | `NavigationDto` with `NavNodeDto` |
| `GET /api/machines` | `MachinesController.List()` | `IMachineService.ListAsync()` | `IMachineRepository.ListSummariesAsync()` | `MachineListDto` with `MachineSummaryDto` |
| `GET /api/machines/{id}` | `MachinesController.Get(string id)` | `IMachineService.GetAsync(id)` | `IMachineRepository.GetAsync(id)` | `MachineDto` with `PartDto`, `FaultDto`, `SourceDto`, `InputDto`, `QuizDto` |
| `GET /api/machines/{id}/maintenance` | `MachinesController.GetMaintenance(string id)` (or a `MaintenanceController`) | `IMaintenanceService.GetForMachineAsync(id)` | `IMaintenanceRepository.GetByMachineAsync(id)` | `MaintenanceDto` with `LessonTaskDto`, `InspectionTaskDto` |
| `GET /api/machines/{id}/guide` | `GuideController.Get(string id)` | `IGuideService.GetForMachineAsync(id)` | `IGuideRepository.GetByMachineAsync(id)` | `GuideDto` with `GuideFrameDto` |
| `GET /api/guide/audio-index` | `GuideController.AudioIndex()` | `IGuideService.GetAudioIndexAsync()` | `IGuideRepository.GetAudioIndexAsync()` | `Dictionary<string, string>` |

Notes for whoever builds it:
- Return `404` for an unknown `{id}`, `200` with `application/json` otherwise, and use camelCase property names (the ASP.NET Core default for JSON). Never return `204` for these endpoints.
- A first repository can read the committed `Data/*.json` files, so the replies are the fixtures; a database comes later. Either way the replies must pass `Contracts.js`.
- The service layer is where the cross-checks belong that JSON alone cannot give (every fault names a real part, task steps match the rule phases, the machine list agrees with each machine). Validate on write, not on read.
- Sending `ETag` and `Cache-Control: no-cache` gives the same behaviour as the static server's `Data/*.json`.
- Authentication, per-user progress and any POST or PUT endpoint are not part of this contract. Maintenance progress is memory-only in the frontend today.
