# Mannequin Playground

[Play on Hills with sword and shield](https://jakeklassen.github.io/mannequin-playground/?animation=quaternius&preset=quick&course=hills&gear=sword) · [Try the training course](https://jakeklassen.github.io/mannequin-playground/?course=platforms&preset=quick) · [Inspect a stride](https://jakeklassen.github.io/mannequin-playground/?stride)

A React Three Fiber playground for testing how a humanoid character moves. Use a controller or keyboard and mouse. Try running across a slope, reversing direction and releasing a sprint. To report feedback, [open an issue](https://github.com/jakeklassen/mannequin-playground/issues/new) with your browser, input device and the movement you tried.

## Camera

[Try Smooth](https://jakeklassen.github.io/mannequin-playground/) or [start in Direct](https://jakeklassen.github.io/mannequin-playground/?camera=direct). Press **F**, click the camera button, or hold the left trigger and click the right stick to switch during play. Compare a stationary pan, then circle the mannequin during a run.

Smooth filters mouse movement and stick turn rate separately. **Tuning → Mouse speed** starts at 75% and **Stick speed** starts at 100°/s at full tilt. A small amount of vertical stick movement is ignored while panning horizontally. Direct uses the original immediate response at 172°/s. Both cameras lift above ridges to keep the player visible.

For a controlled comparison, [open the performance panel](https://jakeklassen.github.io/mannequin-playground/?perf), release the stick and choose **Test pan · 4 s**. This feeds a perfect full-right input through the current camera. Compare that with holding your stick fully right in the same mode. Moving the stick or dragging cancels the test. The panel shows raw right-stick X/Y, horizontal rotation per frame, and the turn rate over the last half second.

Open **Tuning → Camera** or press **P** to find **Match mouse**. In Smooth mode, drag horizontally across the scene at a comfortable speed for about a second, then release. Click **Match mouse** once the measured speed appears. This sets the full-stick and test pan speed to the fastest sustained half second of your last drag (15–180°/s). This leaves the mouse sensitivity untouched. **Save CSV** downloads the last four seconds of camera time steps, stick readings, orbit changes and a test flag. The trace stays on your machine.

## Performance

[Open the frame timings](https://jakeklassen.github.io/mannequin-playground/?perf) or press **P**. The panel counts Three.js render submissions, camera updates and physics ticks separately over the last four seconds. Render FPS counts browser frames where Three.js rendered the scene. It cannot tell how many frames the display presented. Physics targets 120 Hz. The chase camera follows the interpolated body on every rendered gameplay frame. The graph lines at 8.3 and 16.7 ms are timing guides. P95 is the frame interval that 95% of frames met or beat. Compare it with the worst frame to spot occasional hitches. The graph shows the slowest frame in each time bucket.

CPU measures the average time spent updating and submitting the R3F scene. GPU shows the most recent asynchronous WebGL timer sample when supported. A dash means no reading is available. The two measurements can overlap. Neither includes the full browser and display pipeline.

On a high-density screen, try **1× DPR** or [open the same scene at 1×](https://jakeklassen.github.io/mannequin-playground/?perf&dpr=1). Compare the same run after the readings settle. A marked improvement points toward rendering cost. Include the browser, resolution and a screenshot of this panel with feedback.

## Development

Install the versions in `mise.toml` with `mise install`, then run `pnpm install --frozen-lockfile` and `pnpm dev`. Use `pnpm check`, `pnpm test`, and `pnpm build` to verify changes. Preview the production build with `pnpm preview`.

Pushes to `main` run those checks and publish `dist/` to GitHub Pages. The build uses relative paths so it can run in a project subdirectory. Local recordings, source captures and machine-specific setup notes stay out of the repository.

## Playing on Windows

Start `pnpm dev` in the project directory in PowerShell and leave it running.
Open [the playground](http://mannequin.localhost:5173/) in Chrome or Edge on
Windows. Use the port printed by Vite if it differs. The dedicated hostname
keeps the playground separate from service workers and caches on
`localhost:5173`. Both hostnames reach the same development server.

If the Windows browser cannot connect, try `http://127.0.0.1:5173/` with the printed
port. Check the server from PowerShell with `curl.exe -I http://localhost:5173/`
before changing networking settings. No LAN exposure is needed for local play.

## Fast Refresh

Keep the React mount in `src/main.tsx`, components in `src/App.tsx` and
`src/Stride.tsx`, and playback helpers in `src/playback.ts`. The second lint
pass in `pnpm check` checks component exports for Fast Refresh compatibility.

To check a change in the browser, pause Pace in the Rear view and edit
`src/Stride.tsx`. The camera angle and scrub position should survive the edit.
Editing the bootstrap or Vite configuration can still reload the whole page.

The playground registers no service worker and has no web app manifest.
If another project's PWA resources appear on `localhost:5173`, inspect
**Application → Service Workers** in that tab. **Bypass for network** lets
you test a reload without deleting browser data.

## Play with a controller

Connect a controller to Windows, open [the playground](http://mannequin.localhost:5173/) in a focused Windows browser and press a controller button. The gamepad icon turns green and the active movement preset appears. If you opened [Stride](https://jakeklassen.github.io/mannequin-playground/?stride) first, press Menu/Options or the right face button to enter the playground.

The playground uses the browser's standard Gamepad layout. If the status says **Unmapped gamepad**, try XInput mode if your device offers it. Prompts use Xbox labels by default and adapt to recognized PlayStation and Nintendo devices.

## Compare the two animation systems

The playground opens on Hills with Quaternius, Trail physics and the Balanced preset. [Procedural on Platforms](https://jakeklassen.github.io/mannequin-playground/?animation=procedural&course=platforms) opens the earlier defaults.

Open [Quaternius with Quick controls](https://jakeklassen.github.io/mannequin-playground/?animation=quaternius&preset=quick). Press **V**, click the animation name, or tap the left bumper (LB / L1 / Nintendo L) to switch between **Quaternius** and **Procedural** while playing. The top button shows the active animation. The lower button controls movement settings. Neither the camera nor the controller resets when you change animation.

In Quaternius with Trail physics, build up to a run and flick the left stick back through center, or reverse with **A / D**. Watch for **Plant** on the speed meter. Click the left stick (**L3**), press **T**, or click **Planted turn** to compare with the original turn in place. Use [the original turn](https://jakeklassen.github.io/mannequin-playground/?animation=quaternius&preset=quick&turn=original) to start with the comparison off. Letting go, steering away or jumping interrupts the plant. Both versions use the same controller and collision response.

[Start on Hills with sword and shield](https://jakeklassen.github.io/mannequin-playground/?animation=quaternius&preset=quick&course=hills&gear=sword). Follow the arrows over the 2.2 m crest. The higher hill on the left is steeper, and the right side has gentler inclines. White contour lines mark 0.5 m changes in height. Changing course resets the player to spawn and keeps the selected gear mode.

Toggle the sword and shield while moving or standing. Jogging with either weapon keeps it low at the hip. Sustain a sprint to carry the gear on the back and free both arms. Ease off to draw again, or attack directly from a sprint. The sword uses the practice combo and the shield is a visual prop without a block action. Switch back to use the pickup stick. The lower-left equipment button and upper-left course button also work with the mouse.

Try a light tilt, full stick, a curved run and a trigger sprint. Jump while moving, then walk off a block. At spawn pick up the stick and tap attack one, two or three times near the dummy. The second library provides separate strikes and recovery motions. [Retargeting notes](docs/retargeting.md) cover the blend choices and how to rebuild the clips.

## Compare movement styles

[Trail](https://jakeklassen.github.io/mannequin-playground/?style=trail) is the default. With Balanced selected, tilt the left stick about 40% for a walk at 1.575 m/s, push it fully to run at 5.556 m/s and squeeze the right trigger to reach 8.1 m/s. Reverse the stick sharply, then try a slower turn and a release halfway through a step. Press the left face button or click the style name to cycle through Trail, [Field](https://jakeklassen.github.io/mannequin-playground/?style=field) and [Classic](https://jakeklassen.github.io/mannequin-playground/?style=classic). Tuning lets you select a style directly.

- [Launch](https://jakeklassen.github.io/mannequin-playground/?stride=Launch&preset=quick) shows a standing start, 1.5 seconds of full stick and a stop. Press **V** to compare the new and previous Trail runs without changing the playhead. In the live scene, [open the earlier procedural run](https://jakeklassen.github.io/mannequin-playground/?preset=quick&run=previous) to compare it with Quaternius. Both use the same movement controller. The new run uses original joint motion with measured cadence and pelvis travel as targets.
- [Analog](https://jakeklassen.github.io/mannequin-playground/?stride=Analog) sweeps the left stick from rest to a run, then back. The readout shows the physical stick position and resulting speed. Check the supporting knee at 24% and 40%.
- [Drop](https://jakeklassen.github.io/mannequin-playground/?stride=Drop) walks off the first 0.8 m platform. Compare the trailing leg and landing with [Jump](https://jakeklassen.github.io/mannequin-playground/?stride=Jump).
- [Turn](https://jakeklassen.github.io/mannequin-playground/?stride=Turn) shows two reversals. At 0.25×, watch which ankle carries the weight and which leg leads out of each turn.
- [Pace](https://jakeklassen.github.io/mannequin-playground/?stride=Pace) goes from a walk to a run, sprints, returns to a run and stops. Each style uses its own speeds.
- [Stop](https://jakeklassen.github.io/mannequin-playground/?stride=Stop) replays 0.6 s of rest, 1.5 s of 40% stick to the right and 0.9 s of recovery.
- The [local walk study](http://mannequin.localhost:5173/review/walk.html) compares Field and Trail using a local recording (excluded from the repository). Match the footfalls to compare the knee bend, wrists and rise of the hips.

You can pause a replay and switch styles at the same point in the clip. See the [locomotion study](docs/locomotion-study.md) for measurements and limitations.

## Quick response test

Open [Trail with Quick](https://jakeklassen.github.io/mannequin-playground/?preset=quick) and run across the starting circle. Reverse the stick sharply, then release it. D-pad left selects Balanced and D-pad right returns to Quick. You can also switch in Tuning. The default remains Balanced. The [Quick turn replay](https://jakeklassen.github.io/mannequin-playground/?stride=Turn&preset=quick) shows the same two cuts as [Balanced](https://jakeklassen.github.io/mannequin-playground/?stride=Turn).

Quick accelerates faster and brakes in a shorter distance. With Trail it also adds a short push out of a committed reversal. Walking, releasing the stick and shallow turns don't trigger the boost. A fully held jump reaches 1.35 m on either preset.

In two 60 Hz field tests, all five full-stick reversals took about 150 ms. The comparison measures the interval from the first sample below 90% of running speed to the first sample above 90% in the opposite direction. It projects horizontal displacement onto the incoming heading, so it excludes input latency and says nothing about which poses were played. Quick took 150 ms and Balanced took 333 ms. Individual reference peak speeds varied from 8.16 to 9.28 m/s on slightly uneven terrain. Quick limits the push to sprint speed (8.1 m/s).

Run `node scripts/turn-study.ts` to compare the presets, or pass one or more local 60 Hz Savage Wind clock logs as arguments to include reference measurements. This tool reads only positions and game time. Keep logs and saves outside the project.

## First playtest

1. Run sideways, reverse, and stop inside the launch circle. Compare Balanced, Agile, and Heavy under Tuning.
2. Switch to Platforms with H and reset with R. Run down the center lane and jump near the last arrow. Repeat while sprinting and try to stop on the first block.
3. In Trail, tap jump for a low hop or hold for full height. Walk off a platform without jumping, then try pressing jump just past the edge. The controller accepts a late press for 100 ms.
4. Reset, pick up the stick under the orange marker and approach the orange training post ahead on the right. Face it from the white ring and tap attack three times. The sweep, backhand and overhead strike each register once if the stick reaches the pad. Try a single press, a quick triple tap and a swing outside the ring. The hit count is cumulative until reset.
5. Orbit to a side view to check foot contact, posture, and landing compression. Adjust one slider at a time. Settings last until reload.

| Action                  | Keyboard and mouse         | Standard gamepad                             |
| ----------------------- | -------------------------- | -------------------------------------------- |
| Move                    | WASD                       | Left stick, tilt gently to walk              |
| Walk                    | Hold C                     | 40% Trail or Field, 50% Classic              |
| Sprint                  | Hold Shift                 | Squeeze RT / R2 for more speed               |
| Jump                    | Space                      | Bottom face button (A / × / Nintendo B)      |
| Pick up or drop stick   | E                          | Top face button (Y / △ / Nintendo X)         |
| Switch animation        | V                          | Left bumper (LB / L1 / Nintendo L)           |
| Sword and shield        | Q                          | Right face button (B / ○ / Nintendo A)       |
| Hills or Platforms      | H                          | Hold left trigger and press View / Share / − |
| Attack with weapon      | J or left click            | Right bumper (RB / R1 / Nintendo R)          |
| Orbit                   | Drag                       | Right stick                                  |
| Smooth or Direct camera | F                          | Hold left trigger and click right stick      |
| Recenter behind player  |                            | Click right stick                            |
| Zoom                    | Wheel                      | D-pad up/down                                |
| Change movement style   | Click the style name       | Left face button (X / □ / Nintendo Y)        |
| Change movement preset  | Tuning                     | D-pad left/right                             |
| Toggle frame timings    | P                          | Click the FPS readout                        |
| Reset to start          | R                          | View / Share / −                             |
| Enter or leave Stride   | Click Stride or Playground | Menu / Options / +                           |

## Transfer a humanoid animation

Open [Retarget](https://jakeklassen.github.io/mannequin-playground/?stride=Retarget) to compare the original Quaternius jog on the left with the same clip on the playground mannequin on the right. Switch the take to Sprint Loop or Walk Loop. Pause, step or drag the shared timeline to compare contact and arm swing. Toggle **Compare** for the target alone.

Both model menus accept local, self-contained GLB files. **Save clip** downloads a Three.js animation for the selected target. This view leaves gameplay and the original model files unchanged. See [retargeting](docs/retargeting.md) for rig requirements, playback code, source credits and limits.

## Inspect a stride

Open [Stride](https://jakeklassen.github.io/mannequin-playground/?stride) or click **Stride** in the playground.
Choose Side, Rear or Angle. Walk, Run and Sprint loop steady strides. Pace plays
through speed changes and a stop. Jump shows the launch, landing and recovery.
The side ruler moves at ground speed with long marks every half metre.

Use Space to pause, the timeline to scrub or the arrows to step through poses.
The rate button cycles through 1×, 0.5× and 0.25×. Escape returns to the playground.

With a controller, use the bumpers to change clips, D-pad up/down to change views, and D-pad left/right to step one frame. The bottom face button pauses or resumes playback. The top face button changes speed. The right face button returns to the playground.

The [movement study](docs/movement.md) covers footage, timing, the local motion
tools and how to preview a Kimodo SOMA clip. The full [animation report](docs/animation-report.md) is archived alongside the study.

## Implementation

The simulation runs at 120 Hz. The chase camera and running pose interpolate between ticks to keep motion smooth across display rates. Movement is camera-relative and code-driven.
Blocks use simple height collisions. Jump to ascend each ledge.

The project GLB uses a new 23-joint skeleton with a ground root and model-space
rest axes. The joint names retain the QuickRig prefix. Run `node scripts/bind.mjs`
to regenerate it from `../assets/low-poly-man.glb`. This script is specific to the
original mesh layout. It assigns matching weights at shared boundaries across
the eleven pieces and adds a grip shape to each hand.

`src/locomotion.ts` exports `advance` for the reusable controller. Supply the body, desired horizontal velocity in world metres per second, tuning, time step in seconds and a ground height function. The controller owns the stride phase, weight transfers, jump and landing state. `src/motion.ts` provides course geometry, presets and stick calibration. The live player and Pace, Stop, Turn and Jump use the same simulation.

`src/gait.ts` defines the contact and recovery paths. `src/footwork.ts` handles the first and last steps, keeps track of the planted foot as speed changes and transfers weight in a pivot. `src/rig.ts` solves the legs and poses the upper body. The GLB contains the bind pose. The procedural solver assumes flat ground under both feet.
