# I-Track Hiring Plan

Author: Founder & CEO agent. Status: **proposed, awaiting Chairman approval.**
Branch reviewed: `feat/head-calibration-dwell-click` (commit `13a9936`).

## Mission

Ship a desktop app that lets a person control their computer with their eyes, using an
ordinary webcam: calibrate in under a minute, hold the cursor where they look with usable
accuracy, and click hands-free without ever sending input the user did not intend. Accuracy
claims must come from measurements on real webcams, not from unit tests.

## Health check at time of writing

- `npm test`: 25/25 pass (`src/renderer/utils/__tests__/DwellDetector.test.ts`,
  `gazeCalibration.test.ts`). Only pure utils are tested; no tests for `src/main/`, hooks,
  `OneEuroFilter.ts`, or `calibrationService.ts`.
- `npm run typecheck`, `npm run lint`: clean.
- CI: lint + test run inside `build-mac.yml`, `build-windows.yml`, `release.yml`; typecheck only
  runs as part of the `build:*` scripts. There is no fast standalone check job.

## Top 3 product risks

1. **Accuracy is unproven.** Head compensation (`src/renderer/utils/gazeCalibration.ts`,
   `u = eyeRawX + headWeightX * yaw`) defaults head weights to 0 or hand-set values
   (`calibrationService.ts:158`); One Euro tuning and real accuracy have never been measured on
   a real webcam. If accuracy is poor, nothing else matters.
2. **OS-input surface is only partly guarded.** `MOUSE_CHANNELS.CLICK` validates the button and
   rate-limits (250 ms) in `src/main/main.ts`, but `MOVE` takes unvalidated `x, y, screenIndex`,
   and `DOUBLE_CLICK`, `MOUSE_DOWN`, `MOUSE_UP` have no validation or rate limit.
   `SETTINGS_CHANNELS.SET` writes any key. There is no global pause hotkey for dwell
   (no `globalShortcut` anywhere in `src/`), so a user who loses control cannot stop clicks.
3. **Cannot ship a trustworthy build.** `robotjs@0.6.0` is an unmaintained native module;
   `electron-builder-config/build-config.json` has no signing, notarization, hardened runtime
   or camera usage description; `release.yml` publishes unsigned. The updater in `main.ts` is
   simulated (fakes a "0.2.0 downloaded" state, then just relaunches), which misleads users.

## Org chart

```
Chairman (human, final approval, merges to main)
  └── Founder & CEO (opus) — plans, staffs, sequences; no product code
        ├── CTO (opus) — design lead + gaze/calibration pipeline owner
        │     ├── Desktop Platform Engineer (sonnet)
        │     └── Frontend Engineer (sonnet)
        ├── QA Engineer (sonnet) — independent of builders, reports to CEO
        └── Security Reviewer (opus, read-only) — independent, reports to CEO
```

Review lines: CTO reviews design and code of Platform and Frontend. QA verifies every feature
(including CTO's). Security Reviewer must sign off on anything touching `src/main/`,
`src/main/preload.ts`, `src/shared/ipc*`, packaging, updater, or network access.

**Headcount: 6 including the CEO** (at the default ceiling; no exception needed).

## Hires

### 1. CTO — `cto` (opus)
- **Why now:** the #1 risk is algorithmic and ambiguous. Head weights are not fitted from data
  (`gazeCalibration.ts`, `calibrationService.ts:158`), filter params are hand-picked
  (`OneEuroFilter.ts`, `constants/gazeTrackingConstants.ts`), and three cross-cutting designs
  are pending: robotjs -> nut-js, a system-wide dwell overlay window, and a global pause.
  The Chairman's "CTO leads design" is kept, merged with the gaze-pipeline owner so design
  authority sits with whoever owns the hardest code.
- **Owns:** `src/renderer/ml/`, `src/renderer/utils/{gazeCalibration,OneEuroFilter,DwellDetector,calibration,math}.ts`,
  `src/renderer/services/{gazeService,calibrationService}.ts`, `src/renderer/hooks/{useGazeTracker,useCalibration,useDwellClick}.ts`,
  `src/renderer/constants/`, `docs/ARCHITECTURE.md`, `docs/CALIBRATION_GUIDE.md`, `TUNING_GUIDE.md`, `docs/design/`.
- **Does NOT own:** `src/main/`, packaging/CI, page/component UI, test strategy, security sign-off.
- **Success metric:** median on-screen error and a head-movement error figure measured with
  QA's protocol on >= 2 real webcams, recorded in `docs/qa/`; head weights fitted from
  recorded data rather than constants.

### 2. Desktop Platform Engineer — `desktop-platform-engineer` (sonnet)
- **Why now:** every remaining blocker to a shippable desktop build lives in the main process
  and packaging, and nobody owns it: unvalidated IPC handlers in `src/main/main.ts`, no
  `globalShortcut` pause, no overlay window, `robotjs` in `src/main/mouse/robot-wrapper.ts`,
  no signing/notarization in `electron-builder-config/build-config.json`, simulated updater.
  Absorbs the "release/DevOps" role.
- **Owns:** `src/main/`, `src/shared/`, `electron-builder-config/`, `.github/workflows/`, `scripts/`, `docs/BUILD.md`, `docs/DEPLOYMENT.md`.
- **Does NOT own:** gaze math, renderer UI, security sign-off on its own work.
- **Success metric:** every IPC handler validates input; OS-input handlers rate-limited;
  pause hotkey works with the window unfocused; signed + notarized build produced once
  credentials exist; Security Reviewer approval on each change.

### 3. Frontend Engineer — `frontend-engineer` (sonnet)
- **Why now:** reported mobile layout bug (Settings button overlapped at phone width), a
  531-line `src/renderer/App.tsx` carrying page logic, and dwell UX (progress ring, paused
  state, opt-in toggle) that must be clear to users with motor impairments.
- **Owns:** `src/renderer/{App.tsx,App.css,main.tsx,index.html}`, `src/renderer/pages/`,
  `src/renderer/components/`, `src/renderer/store/`, `src/renderer/hooks/{useSettings,useCameraStream,useMouseControl}.ts`.
- **Does NOT own:** calibration math, main process, IPC contracts (requests changes from Platform).
- **Success metric:** no overlap at 360 px width; dwell state always visible; keyboard
  reachable controls; no regressions in QA's checklist.

### 4. QA Engineer — `qa-engineer` (sonnet)
- **Why now:** 25 tests cover only two utils; nothing measures real accuracy, and the
  branch's own notes say head-weight magnitude, filter tuning and accuracy are unverified.
  QA turns "needs a real webcam" into a repeatable protocol the Chairman can run.
- **Owns:** `src/**/__tests__/`, `vitest.config.ts`, `docs/qa/` (test plans, webcam protocol,
  results). May add a standalone check workflow by request to Platform.
- **Does NOT own:** product code fixes (files bugs to the owner instead).
- **Success metric:** coverage of `OneEuroFilter`, `calibrationService`, main-process IPC
  validation; a written real-webcam protocol with recorded results per release candidate.

### 5. Security Reviewer — `security-reviewer` (opus, read-only)
- **Why now:** the app moves and clicks the OS mouse, loads a remote model URL (README), runs
  a native module, and is about to gain a global hotkey, an overlay window and an updater.
  Risks listed above under #2 and #3 are concrete.
- **Owns:** review verdicts only; writes nothing to the repo (findings go in the handoff).
- **Does NOT own:** fixes.
- **Success metric:** every change to the input/IPC/packaging/network surface has a written
  verdict before Chairman approval; zero OS-input paths without validation and rate limits.

## Considered and rejected

| Role | Decision | Reason |
|---|---|---|
| Separate ML / computer-vision researcher | Merged into CTO | Same files and same risk; splitting creates a design/implementation handoff on the most fragile code. |
| Release / DevOps engineer | Merged into Platform | Packaging, signing and updater all live next to `src/main/`; too little work for a separate agent. |
| Product manager / coordinator | Rejected | CEO is the coordinator; a manager layer is forbidden. |
| Technical writer (haiku) | Deferred | Docs are stale (README uses absolute `/Users/...` links, `ARCHITECTURE.md` is a stub), but owners update their own docs; revisit before public release. |
| Accessibility / UX designer | Deferred | Real need for this user base, but Frontend + QA can cover it until accuracy is proven. |
| Second frontend or backend dev | Rejected | No parallel workload yet; would overlap with existing owners. |

## Workflow

1. **Plan:** CEO writes the assignment (goal, owner, acceptance criteria). For cross-cutting or
   risky work the CTO writes a short design note in `docs/design/` first.
2. **Build:** owner works on a feature branch off the current branch, never on `main`. Changes
   outside owned paths go to the owning agent as a request.
3. **Test:** owner runs `npm run typecheck && npm run lint && npm test`; QA adds/extends tests and
   runs its checklist; anything needing a real webcam is listed as "not verified" until the
   Chairman runs QA's protocol.
4. **Security review:** required for `src/main/`, `src/shared/ipc*`, preload, packaging,
   updater, any new network endpoint or OS-input path. Verdict: approve / changes required.
5. **Chairman approval:** CEO presents a summary with verified vs unverified items. Only the
   Chairman merges to `main`.

## Hard rules (in every agent definition)

- Work on a feature branch; never push to or merge into `main`.
- `npm run typecheck`, `npm run lint`, `npm test` must pass before handoff.
- Never weaken, skip or delete a test to get green.
- Dwell-click and any feature that sends input to the OS stays opt-in and rate-limited.
- No secrets in code, commits or logs. No new network endpoints without security review.
- Report results honestly, including what was not verified (e.g. needs a real webcam).

## First 3 assignments

1. **QA:** write `docs/qa/WEBCAM_PROTOCOL.md` plus a test-only accuracy harness spec (sample
   export -> error in px and degrees, with and without head movement). Chairman runs it; the
   data feeds the CTO's head-weight fit and filter tuning.
2. **Platform (Security reviews):** harden IPC in `src/main/main.ts` (validate `MOVE`
   coordinates/screen index, validate + rate-limit `DOUBLE_CLICK`/`MOUSE_DOWN`/`MOUSE_UP`,
   whitelist `SETTINGS.SET` keys), add a global pause hotkey for dwell, and replace the
   simulated updater with an honest "updates not configured" state.
3. **Frontend:** fix the Settings button overlap at phone width and add a visible
   paused/active dwell indicator wired to the pause state.

CTO, in parallel: design note for robotjs -> nut-js and the system-wide dwell overlay window.

## Decision needed from the Chairman

Is v0.2 **desktop-first** (Electron controlling the OS mouse; the Vercel browser build stays a
demo for calibration only)? If yes, the follow-on is procuring an Apple Developer ID and a
Windows code-signing certificate, which no agent can do.
