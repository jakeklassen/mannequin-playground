# Transferring a run to another humanoid

Use [Stride → Retarget](http://mannequin.localhost:5173/?stride=Retarget). Quaternius is the primary reference because its anatomy and proportions are close to the playground mannequin. The default jog maps 22 joints. The target's legs are about 91% as long as the source's. The two KayKit runs use a much shorter rig with 18 common joints and roughly a 2× difference in leg length.

## Inspect and reuse a clip

1. Pick a library or choose **Open source GLB** in the left menu. Select a clip. The source GLB should include its animated hierarchy in the rest pose. A mesh is optional. KayKit shows a skeleton.
2. Choose the playground mannequin, Quaternius or **Open target GLB** in the right menu. Each upload stays in the browser. Self-contained GLBs up to 48 MB with clips up to 60 seconds are supported. The existing Import BVH control opens the separate SOMA preview.
3. Compare the same instant from Side, Rear and Angle. Press Space to pause, use the arrow keys to step, or reduce playback to 0.25×. Each runner stays centered because the viewer subtracts the straight line between the start and end hip positions. Display scales are normalized for comparison.
4. **Save clip** produces a Three.js `AnimationClip` JSON file for the selected target hierarchy. The file preserves travel on the hips. Use the same target rig in its rest pose when loading the clip.

```ts
import { AnimationClip, AnimationMixer } from 'three'

const clip = AnimationClip.parse(JSON.parse(await file.text()))
const mixer = new AnimationMixer(target.scene)
mixer.clipAction(clip).play()
// In the frame loop
mixer.update(deltaSeconds)
```

The saved clip includes movement across the scene. A locomotion controller that also moves the character must separate that travel before blending or looping. Retarget is an inspection mode. Live play uses the baked Quaternius library. The procedural comparisons are available in the inspector.

## Live Quaternius comparison

[Play with Quaternius](http://mannequin.localhost:5173/). Open Tuning → Animation tools to inspect clips. Unmodified source loops can be inspected in Retarget.

- [Universal Animation Library 1](https://quaternius.com/packs/universalanimationlibrary.html) provides 13 clips for idle, walking, jogging, leaning left and right, sprint and its entry and exit, the standard jump and landing, kneeling pickup, and sword stance.
- [Universal Animation Library 2 Standard](https://quaternius.itch.io/universal-animation-library-2) provides eight clips. The three NinjaJump takes add knee tuck to faster jumps. Ledge falls use the regular airborne loop. The regular sword combo has three distinct hits and two optional recoveries. The last hit recovers within its own clip.

To rebuild the animation-only asset from the CC0 GLBs, run the following command with the two local source paths.

```sh
node scripts/bake-quaternius.mjs <UAL1-root-motion.glb> <UAL2_Standard.glb>
```

The bake samples 22 joints at 60 Hz. The live player removes forward travel and advances the shared walk, jog and sprint phase by distance on each 120 Hz physics tick. [Stride conditioning](../scripts/condition-sprint.mjs) smooths the leg rotations across the loop boundary and measures sprint shoe clearance on the skinned target before export. The jog has a shorter backswing and less bounce. The sprint opens at the hips during flight while retaining knee flexion and foot orientation. The upper-body rotations and travel per cycle stay unchanged. The original jog and sprint remain in [Retarget](http://mannequin.localhost:5173/?stride=Retarget) for comparison. The jog still has a small contact adjustment in [quaternius.ts](../src/quaternius.ts). The arm reaches for the sword hilt at the pickup marker. The blade follows the animated wrist. Collision checks include the arc between consecutive samples of a fast swing. During a sprint, [the gear pose](../src/gear.ts) guides the sword over the right shoulder and down a diagonal sheath. The open guide lets the blade enter from the side before the last 27 cm of downward travel.

These are adaptations to the game controller. Clips are time-scaled, the pickup plays in reverse on drop and turns blend leaning jogs with controller yaw. Very slow movement, abrupt reversals and ledge edges can still produce sliding because the live rig has no persistent world-space foot locks.

## How the transfer works

`retarget(source.scene, source.animations[0], target.scene)` in [src/retarget.ts](../src/retarget.ts) returns a baked clip, the matched joint count, a scale factor and sampled hip displacement. It works on clones. Start with unposed, Y-up humanoids in comparable reference poses. Orientations and proportions may differ. The solver recognizes QuickRig, common Mixamo names, Quaternius UAL1 and KayKit Rig Medium. For other names pass a fourth argument such as `{ source: { LeftUpLeg: 'UpperLegLeft' }, target: { Hips: 'PelvisJoint' } }`. Custom mappings are currently a code option.

At each sample the solver calculates each joint's rotation relative to its model-space rest orientation, aligns the forward axes, applies that motion to the target rest orientation and solves back to local rotations in parent order. This handles intervening helper bones. Target limb lengths stay fixed. Hip translation scales by the ratio of average thigh-plus-shin length.

With skinned feet on both characters, the solver preserves the entire scaled pelvis trajectory. Each leg uses a two-bone solve to match ankle reach and ground contact. The source knee sets the bend direction, and the foot keeps its transferred world rotation. The contact constraint fades as the foot lifts. Pass `{ groundFeet: false }` to inspect the direct rotation transfer without this leg adjustment. With a skeleton-only source, it aligns the lowest point of the target take with the floor once. These assumptions suit flat-ground locomotion. Horizontal foot locking, hand constraints, prop sockets, facial animation, fingers, twist redistribution, arbitrary A-to-T pose conversion and runtime transitions are outside this pass.

## Sample provenance

- [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html), [CC0](https://raw.githubusercontent.com/tilakpatell/tilakverse-assets/85064399bbdacc0e8cc50807179490314bc4ff1c/quaternius/universal-animation-library/License.txt). [Source archive mirror](https://github.com/tilakpatell/tilakverse-assets/tree/85064399bbdacc0e8cc50807179490314bc4ff1c/quaternius/universal-animation-library). `public/quaternius-strides.glb` keeps the mannequin and Jog_Fwd_Loop, Sprint_Loop and Walk_Loop from the root-motion GLB.
- [KayKit Character Animations by Kay Lousberg](https://kaylousberg.itch.io/kaykit-character-animations), CC0. [Source mirror](https://github.com/sketchpunklabs/kaykit_char/blob/de0d7e8749bfbe2dd175d4184d77bc89d752cd51/res/anim/Med_MovementBasic.glb). `public/kaykit-runs.glb` keeps the Rig Medium hierarchy and Running_A and Running_B.

Run `pnpm test` for a saved-clip round trip, ground contact and flight, an alternate target with a rotated parent, scrub timing and validation cases.
