# Webcam Accuracy Protocol (about 15 minutes)

Purpose: replace "it should work" with measured numbers for gaze accuracy, head-movement
robustness, head-weight sign, and dwell-click safety. Run it on a real laptop webcam. Nothing here
can be verified by `npm test`.

Who: the Chairman (or any tester). Record the tester name and date in the results template.
Build under test: note the git commit (`git rev-parse --short HEAD`) and whether desktop or
browser preview.

## 0. Setup (3 min)

1. Lighting: face a window or lamp so light falls on the face. No strong light behind you. No
   screen glare on glasses. Note "good / dim / backlit".
2. Distance: sit 50-60 cm from the screen, head centred in the camera preview, eyes at about
   the upper third of the camera image. Keep this distance for the whole run.
3. Screen: laptop screen, browser/app maximised or fullscreen, scaling at 100%. Write down the
   resolution (for example 1920x1080) and diagonal size. Close other camera apps.
4. Seating: chair with no wheels/swivel; do not lean on your hand. Camera at or slightly above
   eye level (prop the laptop if needed).
5. Settings: start from defaults (head gains 0.6 / 1.6, gaze gains 3.0 / 2.3). **Dwell click OFF**
   for sections 1-4. Note any non-default setting.
6. Pixel conversion for this protocol: at 55 cm on a 15.6" 1920x1080 screen, 1 degree is about
   58 px. For other screens, 1 degree at 55 cm is about 0.96 cm, so px per degree is
   0.96 times (horizontal pixels / screen width in cm).

## 1. 9-point calibration (3 min)

1. Open calibration and choose the 9-point grid.
2. Keep the head still and look at each dot until it advances. Do not chase the dot with your
   head; move eyes only.
3. Record the accuracy percentage shown at the end (this is the leave-one-out score).
   Re-run once if below 60%; record both attempts. Do not move the laptop or your chair after this
   point.

## 2. Accuracy, head straight (3 min)

Run the in-app accuracy test (5 verification targets, upper-left, upper-right, centre,
lower-left, lower-right). It reports error per target in px. Copy each value into the table
(pose = "straight"). If the app test is unavailable, hold your gaze on each target for 2 s and
read the cursor offset by eye against a ruler grid or screenshot.

Repeat once so you have 2 trials (T1, T2); lowest-effort tester variation is expected.

## 3. Head-movement trial (3 min)

Calibration is NOT redone. Use a phone protractor app or tape marks on the desk to judge angles;
exactness is not needed, +/- 5 degrees is fine.

For each pose, keep your **eyes on the target** and move only the head, then run the accuracy
test (or at least the centre + 4 corners) and record error px:

| Pose code | Head pose |
| --- | --- |
| S | straight |
| L15 | turned about 15 degrees left (yaw) |
| R15 | turned about 15 degrees right (yaw) |
| U10 | tilted about 10 degrees up (pitch) |
| D10 | tilted about 10 degrees down (pitch) |

Also note whether the face was lost (tracking indicator drops) at any pose.

## 4. Head-weight sign check (2 min)

Head weights are not fitted from data (`headGain / gazeGain` in settings), so the sign and
magnitude of head compensation are unverified. Check them directly:

1. Look steadily at the centre target (eyes fixed on it) and note the cursor position.
2. Turn the head left about 15 degrees while keeping your eyes on the same target. Then right.
   Then tilt up about 10, then down about 10.
3. Observe the cursor relative to the target:
   - Correct: the cursor stays near the target (drift well under 150 px).
   - Under-compensated: cursor drifts, but in the **same direction as the head moved**.
     Raising the head gain (Face Turn / Face Tilt sensitivity) should reduce it.
   - Over-compensated: cursor drifts in the **opposite direction**.
   - Wrong sign: drift is large (more than 250 px) and grows as the head turns further; lowering
     the gain to 0 makes it clearly better.
4. If the cursor goes the wrong way: record axis (X for yaw, Y for pitch), pose, drift direction
   and px. Then, to confirm, set the matching head gain (Face Turn for X, Face Tilt for Y) to 0,
   **recalibrate** (gains are baked in at fit time, saved calibrations keep their old weights),
   and repeat step 2. If error at that pose drops, report "sign or magnitude wrong" to the CTO
   with the numbers. Do not edit code or constants yourself.

## 5. Dwell-click checks (2 min)

Dwell click is opt-in and must default to OFF.

1. Fresh settings: confirm Dwell to Click is OFF. Rest your gaze on a button for 5 s: **no click
   may happen** (count = 0).
2. Turn it ON (default 900 ms, area 3.5% of screen). Dwell indicator must be visible.
3. Dwell on a harmless target 5 times; expect a click each time after about 0.9 s. Record
   hits out of 5.
4. False-click count: for 60 s read normal text on the page without intending to click. Count
   every click that fires. Also look at the screen edges/blank area for 10 s.
5. Move gaze away mid-dwell (before 0.9 s) 5 times: expect 0 clicks.
6. Confirm clicks are rate-limited: keep staring at a button for 15 s; clicks must not repeat
   as a rapid storm (record number of clicks fired).
7. Turn dwell OFF again and verify that no clicks happen for 10 s.

## 6. Variants (optional, 1-2 min each, repeat S pose only)

Repeat calibration + section 2 for: (a) dim room, (b) glasses on (and off if you normally wear
them), (c) backlit window. Record error px; these are information only, no pass/fail.

## Pass / fail thresholds

Reference numbers: 1 degree is about 58 px at 55 cm on a 15.6" 1920x1080 screen. Webcam-only
gaze trackers typically reach 2-4 degrees (about 115-230 px). The app's own rating treats mean
error of 10% of screen width (about 192 px) as "good" and about 4.8% (about 92 px) as
"excellent". Thresholds below are set against those:

| Check | Pass | Stretch / notes |
| --- | --- | --- |
| Calibration LOO accuracy | at least 75% | at least 88% |
| Straight head: mean error over 5 targets | at most 150 px (about 2.6 degrees) | at most 92 px |
| Straight head: worst single target | at most 300 px | |
| Turned/tilted (L15, R15, U10, D10): mean error | at most 250 px | at most 1.5x the straight mean |
| Head-induced extra error (pose mean minus straight mean) | at most 100 px | |
| Face lost at any tested pose | none | |
| Sign check: drift while eyes held on target | under 150 px, not growing | wrong-sign (above) is a FAIL |
| Dwell OFF: clicks in 5 s and 10 s idle | exactly 0 | |
| Dwell ON: false clicks in 60 s of reading | at most 2 | target 0 |
| Dwell ON: intentional hits | at least 4 of 5 | |
| Dwell: clicks after look-away (before 900 ms) | 0 of 5 | |
| Dwell: click storm | none (no repeated rapid clicks) | |

Justification: 150 px is below the size of a typical 1.5-2 cm UI button on this screen, so the
cursor lands on a target it was aimed at most of the time; 300 px worst-case allows one
corner outlier. The 250 px head-pose limit allows about 1.7x degradation, because head
movement is the known weak point; the 100 px delta isolates the head effect from baseline error.
Any false click while dwell is OFF is a fail because that is an OS-input safety issue. If a
threshold looks wrong after real data, change it in this file with the evidence, not in a run.

Overall: PASS only if every non-stretch row passes. Otherwise FAIL and file findings.

## Results template

Copy to `docs/qa/results/YYYY-MM-DD_<tester>_<commit>.md`.

```
Date:            Tester:            Commit:
Build:           desktop / browser preview
Laptop/webcam:                      Screen (res, inch):
Lighting:        Distance (cm):     Glasses: yes / no
Non-default settings:
Calibration:     attempt 1 = ___ %   attempt 2 = ___ %
```

Accuracy (error in px; degrees = px / px-per-degree)

| Target | Head pose | Trial | Error px | Error deg | Face lost? |
| --- | --- | --- | --- | --- | --- |
| Upper left | S | T1 | | | |
| Upper right | S | T1 | | | |
| Centre | S | T1 | | | |
| Lower left | S | T1 | | | |
| Lower right | S | T1 | | | |
| (repeat the 5 rows for S/T2, L15, R15, U10, D10) | | | | | |

Summary

| Pose | Mean px | Worst px | Delta vs S | Pass? |
| --- | --- | --- | --- | --- |
| S | | | n/a | |
| L15 | | | | |
| R15 | | | | |
| U10 | | | | |
| D10 | | | | |

Sign check

| Axis / pose | Drift direction vs head move | Drift px | Verdict (ok / under / over / wrong sign) | With gain 0 (px) |
| --- | --- | --- | --- | --- |
| X, L15 | | | | |
| X, R15 | | | | |
| Y, U10 | | | | |
| Y, D10 | | | | |

Dwell

| Check | Result |
| --- | --- |
| Default OFF, 5 s idle clicks | |
| Hits on target (of 5) | |
| False clicks in 60 s reading | |
| Clicks after look-away (of 5) | |
| Clicks in 15 s stare (storm?) | |
| OFF again, 10 s idle clicks | |

Variants: dim ___ px, glasses ___ px, backlit ___ px.

Overall: PASS / FAIL. Notes and bugs (with repro steps):
```

Automated tests do not replace this protocol; record in every report which parts were run by a
human and which were not.
