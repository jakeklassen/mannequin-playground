# Animation report · December 23, 2026

I think targeting Breath of the Wild is the right direction. It gives us a specific standard against which to judge movement.

**I've made another animation pass using Nintendo's actual gameplay footage as reference.**

- Local run comparison (`review/cruise.mp4`, excluded from the repository)
- [Open the updated animation playground](http://mannequin.localhost:5173/?stride)

### What I changed

Studying [Nintendo's running footage](https://www.nintendo.com/jp/zelda/botw/assets/movie/run.mp4#t=3.6,5) frame by frame revealed several differences.

| Characteristic      | Previous                   | Revised                                                  |
| ------------------- | -------------------------- | -------------------------------------------------------- |
| Full running stride | 0.64 s                     | 0.53 s                                                   |
| Arm movement        | Tight, mechanical          | Wider elbows, trailing wrists                            |
| Torso               | Relatively rigid           | Independent shoulder and pelvic rotation                 |
| Jump                | Fixed pose                 | Leading knee, changing arm position, landing compression |
| Stopping            | Symmetrical return to idle | Staggered feet and settling weight                       |

The running cadence comes from measuring two consecutive strides in the reference. The remaining changes are interpretations of the footage.

I've added **Rear**, **Angle**, **Jump** and **Pace** to the animation viewer. Pace is particularly useful because it demonstrates transitions through walking, running, sprinting and stopping.

### Where AI fits

I investigated several local options, and two stand out.

| Tool                                                                 | Application                                                                                                    |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo)                  | Generate motion from text, trajectories and pose constraints. My first choice for your 4090.                   |
| [FlowHMR](https://github.com/flowhmr/flowhmr)                        | Reconstruct 3D animation from a single-camera video of an original performance.                                |
| [HY-Motion](https://github.com/Tencent-Hunyuan/HY-Motion-1.0)        | Alternative text-to-motion model with higher VRAM requirements.                                                |
| [AI4AnimationPy](https://github.com/facebookresearch/ai4animationpy) | Particularly interesting research into learned locomotion controllers. Its noncommercial license limits reuse. |

I've already implemented a Kimodo generation script and a BVH importer for our mannequin. The importer works with synthetic test data. **I haven't run actual AI inference yet.** My shell cannot access your WSL GPU, and Kimodo requires authenticated model access.

I've documented the [local setup and animation research](movement.md).

All 12 tests pass, and the production build succeeds.

### My honest assessment

The revised run has more life. I still wouldn't claim we've achieved Nintendo's animation quality. Hard braking, direction changes and airborne transitions deserve further work.

I also think continuing to hand-author every joint rotation procedurally would eventually become a poor investment.

My recommendation is to pursue a hybrid approach. Generate or capture high-quality source performances, curate them into a reusable animation library, and use procedural animation for responsiveness, blending, foot placement and adaptation to terrain.

That gives us a much more promising path toward the versatile mannequin you're describing.
