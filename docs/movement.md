# Movement study

## How to judge a take

The original side-by-side run comparison uses a local recording (`review/cruise.mp4`, excluded from the repository). Each cut starts at the same contact pose. Watch the heel fold and pass under the hip, then compare the space between the back elbow and ribs. The takes naturally drift out of phase at different cadences. Both move at 4.2 m/s.

In [Stride](http://mannequin.localhost:5173/?stride) use **Rear** at real speed for shoulder rhythm, **Side** at quarter speed for contact and **Angle** for the outline of the arms against the torso. Pause and step with the arrow keys. **Pace** plays walk, run, sprint, run, then stop. **Jump** includes the approach and first strides out of landing. The last frame cuts back to the start.

Repeat in the playground with short taps, steering, reversals and jumps off ledges. Look for an immediate response to input even when the character hasn't finished a step. The main remaining risks are sliding during a pivot, the recovery step on hard braking and contact on steps of different heights. The flat-ground tests measure shoe travel along the direction of motion, mesh seams and ground clearance at steady speed. They don't grade style or establish planted feet in a turn.

## Reference observations

The source is Nintendo's [World page](https://www.nintendo.com/jp/zelda/botw/world.html). The mannequin uses its own poses, rig and movement code.

| Footage                                                                                                  | Observation                                                                                                                 | Choice in the playground                                                                                                                         |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Rear run, 3.60–4.70 s](https://www.nintendo.com/jp/zelda/botw/assets/movie/run.mp4#t=3.6,4.7)           | The same knee comes forward at about 3.60, 4.13 and 4.67 seconds. The rear elbow swings outward and the wrist hangs behind. | A full stride takes 64 simulation ticks at 120 Hz. Shoulders and pelvis turn in opposition, with different timing for the upper arm and forearm. |
| [Oblique run, 28.72–29.40 s](https://www.nintendo.com/jp/zelda/botw/assets/movie/run.mp4#t=28.72,29.4)   | Short contacts, heel up behind the runner as the other foot reaches.                                                        | Compress after contact, roll off the toe, recover the heel early and reach forward before the next plant.                                        |
| [Burst of speed, 87.94–89.4 s](https://www.nintendo.com/jp/zelda/botw/assets/movie/run.mp4#t=87.94,89.4) | Lower posture and faster arm action.                                                                                        | Shorten cycle time as speed rises and lean farther forward. Keep the stride phase through speed changes.                                         |
| [Jump, 80.3–81 s](https://www.nintendo.com/jp/zelda/botw/assets/movie/live.mp4#t=80.3,81)                | A knee and the opposite arm lead before the arms open. The shot goes into a glide.                                          | Pick the passing leg at launch, open the arms, extend for the ground and compress after impact.                                                  |

The 0.53 s stride is an estimate from two cycles in one shot. At the earlier Field run speed of 4.2 m/s, that gives a same-foot distance of 2.24 m. Speeds, sprint timing, jump height, landing and braking are design choices. The footage doesn't establish those values.

## Local motion sources

| Tool                                                                                | First use                                                                                                                                                                     | Limitation                                                                                                      |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo)                                 | Generate several full transitions with one sequence of prompts. Its path and contact constraints are useful for a second pass.                                                | The text encoder requires access. The authors estimate about 17 GB on GPU or under 3 GB with CPU text encoding. |
| [FlowHMR](https://github.com/flowhmr/flowhmr)                                       | Record an original full-body run to stop in profile, then a run to jump. Use a fixed camera with both feet in view. Inspect the reconstruction in Blender before retargeting. | One camera leaves depth and hidden limbs ambiguous. Its FBX output needs a separate retargeting step.           |
| [HY-Motion](https://github.com/Tencent-Hunyuan/HY-Motion-1.0/blob/master/README.md) | Alternative text-to-motion generator.                                                                                                                                         | The Lite model lists a 24 GB minimum, leaving little headroom on a 24 GB device.                                |
| [AI4AnimationPy](https://github.com/facebookresearch/ai4animationpy)                | Study its stylized biped controller and how it responds to input.                                                                                                             | The project lists CC BY-NC 4.0. Keep it separate from a library intended for commercial use.                    |

I would use Kimodo for candidate transitions and capture a specific performance in FlowHMR when the prompt misses the intended weight or style. Keep inference offline. Only promote a take to the game once the first plant, last plant and velocity match the input sequence. Trim and clean the selected segment in Blender, record incoming speed, outgoing speed and support foot, and verify both left and right entries. Live play uses the Quaternius library. The procedural studies remain in the inspector. The BVH path is for comparison only.

## First Kimodo trial in WSL

Run from the project directory in a GPU-enabled WSL terminal. Check that `nvidia-smi` sees the GPU. Follow [Kimodo's installation guide](https://github.com/nv-tlabs/kimodo/blob/main/docs/source/getting_started/installation.md) and request access to [the Llama 3 text encoder](https://huggingface.co/meta-llama/Meta-Llama-3-8B-Instruct) on the same Hugging Face account you will use locally.

```sh
export TMPDIR="$PWD/../assets/tmp"
mkdir -p "$TMPDIR"
uv venv --python 3.10 .venv-kimodo
source .venv-kimodo/bin/activate
uv pip install torch --torch-backend=auto
uv pip install 'git+https://github.com/nv-tlabs/kimodo.git' huggingface_hub
python -c 'import torch; print(torch.cuda.is_available(), torch.version.cuda)'
hf auth login
pnpm motion 42
```

Verify that the Python check prints `True` before downloading model weights. See the [PyTorch installer](https://pytorch.org/get-started/locally/) for driver-specific builds. Credentials stay in the local Hugging Face client. To offload the text encoder, run `TEXT_ENCODER_DEVICE=cpu pnpm motion 43`.

The [generation script](../scripts/generate-motion.mjs) uses the [multi-prompt CLI](https://github.com/nv-tlabs/kimodo/blob/main/docs/source/user_guide/cli.md) with a 7.5 s sequence and the SOMA-RP v1.2 checkpoint. In **Stride → Import BVH**, open `motion/traversal-42.bvh`. Compare the first two steps after the jump against **Jump**, then the stop against **Pace**. Try changing only the seed for the next take.

The preview expects a short [SOMA BVH](https://github.com/nv-tlabs/kimodo/blob/main/kimodo/exports/bvh.py) with `--bvh_standard_tpose` and straight travel toward +Z. It scales by leg length, combines the two neck joints and puts forward travel on the moving ruler. A single floor adjustment preserves vertical motion throughout the clip. Lateral drift and foot slide remain visible. There is no automatic foot cleanup or integration into the playable controller. Files are parsed locally in the browser.

The importer has been checked with synthetic motion on this GLB. The model install, inference, and retargeting of real output still need a GPU-enabled trial.
