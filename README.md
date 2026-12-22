# Tayaar (तयार): the hospital that is ready, not merely the nearest

Prototype for Singularity 2.0, problem statement PS-01 (Golden-Hour Ambulance Routing and Hospital Pre-Alert, Mumbai).

## Run it

Needs Node 22.5 or newer. Nothing to install.

    npm start        # http://localhost:4173
    npm test         # 15 tests
    npm run bench    # reruns the 3,000-case benchmark in about 30 seconds
    node tools/e2e.mjs shots            # full story in headless Chrome, saves screenshots
    STATIC=1 node tools/e2e.mjs shots   # the same story as hosted on Vercel

Open `/demo` for the guided story, `/dispatch` for the control room, `/crew` on a phone, `/hospital`, and `/evidence`.

## Hosted demo

`vercel.json` serves `public/` as a static site. With no server to talk to, the app runs the same event and privacy code inside the visitor's browser (`public/local.js`), so every visitor has a private demo that syncs only between their own tabs. To link separate phones, run `npm start`.

## How matching works

    expected minutes = drive + P(not ready) x (15 min lost at the door + onward trip to the next best hospital)

1. Hospitals without a needed department are ruled out.
2. P(ready) multiplies the chance for each needed resource. Each report fades towards the usual odds for that type of hospital, at its own speed (`tau` in `public/clinical.json`).
3. The pre-alert reply overrides the estimate. A refusal triggers a new ranking from the ambulance's current position. A change is suggested only if it saves 4 minutes or more.
4. No pulse or blocked airway: always the closest emergency department.

## Real, modelled, simulated

| Data | Status |
|---|---|
| Roads (17,474 junctions, 3,822 km), hospital locations | Real, OpenStreetMap contributors, ODbL |
| Traffic by hour | Modelled. Rush-hour mean is 18.0 km/h; TomTom publishes 17.6 for Mumbai |
| Flood zones | Real place names, approximate extent, simulated status |
| Hospital departments, beds, staff, patients | Simulated. The named hospitals are not partners |
| Fade speeds, usual odds, 15 min turnaround | Assumptions. An emergency physician must review them |

## Readiness feed schema

`POST /api/events` with one event or a list. `eid` is a unique id, so a resend is applied once.

    {"eid":"a1","type":"hosp.state","h":"KEM","key":"icu","v":2}      // key: icu vent cath ct neuro trauma ot blood obgyn
    {"eid":"a2","type":"hosp.fresh","h":"KEM"}                         // "still correct"
    {"eid":"a3","type":"hosp.reply","case":"T-1024","h":"KEM","ok":true}

## Add a city

Create `public/city/<id>/` with `city.json` (hospitals, traffic, corridors, flood zones) and `roads.json` (from `tools/build_city.py`), then start with `CITY=<id>`. The engine does not change; a test runs it on a second, toy city.

## Known limits

- No sign-in yet. Crew, control and hospital screens are open to anyone who can reach the server. Do not put real patient data in it.
- SMS text is generated and shown, not sent. GPS movement is simulated, and 1 simulated minute is 6 seconds.
- Resources are treated as independent of each other, and traffic is held constant during a trip.
- Hindi and Marathi text needs a native speaker's review.
- The benchmark is a simulation, not clinical evidence. Tayaar was slower than the nearest hospital in about 17% of cases.

Font: Mukta by Ek Type (SIL Open Font License).
