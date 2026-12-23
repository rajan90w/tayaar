# Tayaar (तयार): the hospital that is ready, not merely the nearest

![Tayaar: the hospital that is ready, not the nearest](public/share.png)

Tayaar tells an ambulance crew which hospital can treat this patient now, shows the way, and tells that hospital who is coming. It keeps working when the phone has no signal.

Prototype for Singularity 2.0, problem statement PS-01 (Golden-Hour Ambulance Routing and Hospital Pre-Alert, Mumbai).

**Live demo: https://tayaar.vercel.app/demo** Press "Play all". It takes about a minute.

| 3,000 simulated emergencies on Mumbai's real roads | Nearest hospital | Tayaar |
|---|---|---|
| Typical time to a ready team (median) | 41 min | 25 min |
| First hospital was the right one | 19% | 85% |

Average saving: 10.6 ± 0.6 minutes. Tayaar was slower in 17% of cases, and the evidence page shows those too.

## Run it

Needs Node 22.13 or newer. Nothing to install: no packages, no build step, no keys.

    npm start          # http://localhost:4173
    npm run secure     # the same, but every screen needs its private link
    npm test           # 57 tests
    npm run e2e        # uses every screen in headless Chrome, about 30 seconds
    npm run bench      # reruns the benchmark, about 40 seconds. CHECK=1 only compares it with the published numbers

| Address | Who it is for |
|---|---|
| `/demo` | The guided story: one emergency, three screens side by side |
| `/dispatch` | Control room. One patient, or a major incident with many |
| `/crew` | The phone in the ambulance |
| `/hospital` | The receiving hospital's desk |
| `/phone` | The duty phone of a hospital without the app: plain text messages |
| `/family` | What relatives see. The crew shares the link |
| `/evidence` | The results, and a button that runs 400 new cases on your device |

**Phones on the same Wi-Fi.** In the control room, tap "Link a phone" and scan the code. In the guided demo, the phone button lets somebody in the room be the nurse.

## How matching works

    expected minutes = drive + P(not ready) x (15 min lost at the door + onward trip to the next best hospital)

1. Hospitals without a needed department are ruled out.
2. P(ready) multiplies the chance for each needed resource. Each report fades towards the usual odds for that type of hospital, at its own speed (`tau` in `public/clinical.json`). A hospital's own answers slowly replace those usual odds.
3. Patients already on their way are counted, so one free bed is not offered to two ambulances.
4. The pre-alert reply overrides the estimate. A refusal triggers a new ranking from the ambulance's current position, and every other crew learns from it. Otherwise a change is suggested only if it saves 4 minutes or more.
5. No pulse or blocked airway: always the closest emergency department first. If that one cannot finish the job, Tayaar names where to go once the patient is stable.

There is no language model in it. The evidence page prints the sum for one patient, so you can check it with a calculator.

## When things go wrong

| What happens | What Tayaar does |
|---|---|
| The phone loses signal | Matching, route and map run on the phone. Taps are kept and sent once when signal returns. The alert is ready as a text message |
| The hospital says no | The crew gets the next best hospital, worked out from where they are now |
| Nobody answers | The crew keeps driving. After 3 minutes the control room is told to call |
| The hospital has no app | It gets the alert as a text message and answers 1 (ready) or 2 (full) |
| Two ambulances want the last ICU bed | The first yes holds it. The second crew is sent elsewhere |
| The patient gets worse on the way | One tap. The hospital's screen rings again, and the route changes if a closer door is now right |
| Many people are hurt at once | Major incident mode spreads them over several hospitals, most urgent first |
| The server restarts | Trips carry on from the saved state |

## Privacy and sign-in

- We never ask for a name or a phone number. Fields we do not know are dropped before anything is saved.
- Each role gets only its own part of the data. The server does the filtering, not the screen.
- The family link shows the hospital, the time and whether it is ready. Never the illness.
- At handover, clinical details are erased from memory and from the log on disk.
- `npm run secure` turns sign-in on. Open the link it prints, then use "Link a phone" to add crews and hospitals.

## Settings

All optional, set as environment variables.

| Name | Default | What it does |
|---|---|---|
| `PORT` | 4173 | |
| `DB` | `tayaar.db` | Where trips are saved |
| `SPEED` | 10 | How fast the demo clock runs. `SPEED=1` is a field trial: true speed, the phone's own GPS, no made-up patient values |
| `CITY` | `mumbai` | A folder in `public/city/` |
| `SECRET` | random | Turns sign-in on with links that stay the same after a restart |
| `SMS_BOOK` | off | A private file with phone numbers, such as `{"LILA": "+91..."}`. Keep it out of git |
| `SMS_URL`, `SMS_AUTH` | off | A gateway that accepts `{"to","text"}`. For Twilio, set `TWILIO_SID`, `TWILIO_TOKEN` and `TWILIO_FROM` instead |
| `SMS_KEY` | off | Lets the gateway pass replies back to `POST /api/sms?key=...` |

Browsers allow GPS, opening the app without signal, and keeping the screen awake only on https or `localhost`. Over plain Wi-Fi a phone still works through a dead zone, as long as the page stays open.

## Hosted demo

`vercel.json` serves `public/` as a static site. With no server to talk to, the app runs the same event and privacy code inside the visitor's browser (`public/local.js`), so every visitor has a private demo that syncs only between their own tabs. To link separate phones, run `npm start`.

    STATIC=1 npm run e2e                  # tests the hosted version on this laptop
    URL=https://... npm run e2e           # tests a deployed one

## Real, modelled, simulated

| Data | Status |
|---|---|
| Roads (17,474 junctions, 3,822 km), hospital locations, sea, lakes and place names | Real, OpenStreetMap contributors, ODbL |
| Traffic by hour | Modelled. Rush-hour mean is 18.0 km/h; TomTom publishes 17.6 for Mumbai |
| Flood zones | Real place names, approximate extent, simulated status |
| Hospital departments, beds, staff, patients | Simulated. The named hospitals are not partners |
| Fade speeds, usual odds, 15 min turnaround | Assumptions. An emergency physician must review them |

## Readiness feed schema

`POST /api/events` with one event or a list. `eid` is a unique id, so a resend is applied once.

    {"eid":"a1","type":"hosp.state","h":"KEM","key":"icu","v":2}
    {"eid":"a2","type":"hosp.fresh","h":"KEM"}                                          // "still correct"
    {"eid":"a3","type":"hosp.reply","case":"T-1024","h":"KEM","ok":true}
    {"eid":"a4","type":"hosp.reply","case":"T-1024","h":"KEM","ok":false,"key":"icu"}   // what they are out of

`key` is one of `er icu vent cath ct neuro trauma ot blood obgyn`. `v` is a count for `icu` and `vent`, and 1 or 0 for the rest. With sign-in on, first send `{"who":"hospital:KEM","key":"..."}` to `POST /api/login` and keep the cookie.

## Add a city

A city is one folder, `public/city/<id>/`, and no code:

- `city.json`: hospitals, traffic, main corridors, flood zones and starting places
- `roads.json`: made by `tools/build_city.py` from OpenStreetMap
- `map.json`: made by `tools/build_map.py` (sea, lakes and place names). Optional

Start with `CITY=<id>`. `npm test` checks that the folder is complete. The guided story and the benchmark are Mumbai's own.

## Where to look in the code

| File | What it does |
|---|---|
| `public/engine.js` | Roads, travel times, readiness and the score. No network, no city names |
| `public/state.js` | Which events are allowed, what each one does, and what each role may see. The server and the hosted demo run this same file |
| `public/link.js` | The live connection, and the outbox that keeps taps made without signal |
| `public/screens/` | One file per screen |
| `public/sim.js`, `tools/bench.js` | The experiment behind the numbers |
| `server/` | Web server, sign-in, text messages and live updates, with only what comes with Node |

## Known limits

- The benchmark is a simulation, not clinical evidence.
- No hospital is connected, and no crew has used it on the road yet. Do not put real patient data in it.
- `npm start` is open to anyone who can reach it. `npm run secure` adds private links, but nobody has reviewed its security.
- Real text messages need your own gateway. That path is tested against a stand-in, not a phone network.
- On the demo clock the ambulance moves by itself, and 1 simulated minute is 6 seconds.
- Resources are treated as independent of each other, and traffic is held constant during a trip.
- Hindi and Marathi text needs a native speaker's review.

Font: Mukta by Ek Type (SIL Open Font License).
