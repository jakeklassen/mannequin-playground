# Locomotion study

The normal movement sequence blends separate walking and running loops. They have the same frame count and different playback rates. The two loops follow branches of a stick-value blender. There is no separate walk-to-run clip on those branches. The same graph has dedicated starts.

## Measurements

The comparison uses the local Wii U update's player animation library and the playground's Balanced preset in Field mode. The two sources stay separate. The reference column describes a standalone loop at its configured rate. The game can change the result through blending, movement code, terrain and other animation layers.

| Gait          | Source frames | Rate | Reference cycle | Field cycle | Reference travel | Field travel | Reference speed | Field speed |
| ------------- | ------------: | ---: | --------------: | ----------: | ---------------: | -----------: | --------------: | ----------: |
| Walk          |            24 | 0.90 |         0.889 s |     0.888 s |          1.400 m |      1.465 m |        1.58 m/s |    1.65 m/s |
| Run           |            24 | 1.50 |         0.533 s |     0.533 s |          2.963 m |      2.240 m |        5.56 m/s |    4.20 m/s |
| Dash / sprint |            24 | 1.75 |         0.457 s |     0.433 s |          3.703 m |      3.032 m |        8.10 m/s |    7.00 m/s |

The speed estimates assume 30 source frames per second and one metre per world unit. The distance comes from the change in forward root position across a full loop. For example, the run covers 2.963 m in 24 / (30 × 1.5) seconds. The dash branch specifies a start frame of 3, so its entry can differ from a full cycle. These estimates agree closely with the [independent runtime measurements](https://github.com/Revivedx/SavageWindRecomp/blob/main/docs/SAVAGE-WIND.md#L956-L963) for normal travel and sprint. The walk timing agrees with three strides in 2.66 seconds of the [local recording](http://mannequin.localhost:5173/review/walk.html). None of this establishes a physical stick percentage.

| Loop          | Vertical range, reference / Field | Lower leg rotation span, reference / Field | Forearm rotation span, reference / Field |
| ------------- | --------------------------------: | -----------------------------------------: | ---------------------------------------: |
| Walk          |                      1.7 / 5.6 cm |                                  62° / 36° |                                19° / 10° |
| Run           |                     11.0 / 9.5 cm |                                103° / 112° |                                41° / 37° |
| Dash / sprint |                      7.3 / 9.5 cm |                                129° / 120° |                                70° / 34° |

These are approximate comparisons between different rigs. The reference uses the vertical skeleton-root channel and the animated local Z rotation on the left lower leg and forearm. The inspector measures the cubic segments at intervals of at most 0.1 source frame. Field uses the hip height and the largest angular separation of each left joint's local rotation over 240 samples of the actual mannequin. Skeleton offsets, proportions, joint axes and the absence of runtime layers limit the comparison. A span is the variation over the cycle, not a target pose or an anatomical angle.

## Trail in the playground

[Trail](http://mannequin.localhost:5173/?stride=Run&style=trail) is an original procedural movement style for the mannequin. It uses the measured timing, distances and ranges above as targets. The browser runs entirely from the project rig and code. The timing of each pose, the foot paths, the body lean and the input response are design choices. The table uses Balanced and 240 samples per cycle.

| Trail gait |   Cycle |  Travel |     Speed | Hip range | Lower leg span | Forearm span |
| ---------- | ------: | ------: | --------: | --------: | -------------: | -----------: |
| Walk       | 0.889 s | 1.400 m | 1.575 m/s |    4.4 cm |            57° |          19° |
| Run        | 0.533 s | 2.963 m | 5.556 m/s |   11.0 cm |           101° |          40° |
| Sprint     | 0.457 s | 3.703 m | 8.100 m/s |    7.3 cm |           118° |          71° |

The run covers about 32% more ground in the same time as Field. With a shorter plant, the ankle can move back under the hips at ground speed without stretching the leg beyond its reach. A faster sprint tightens the cycle and increases the arm swing. The walk still takes about 0.89 s, with a quieter pelvis and more knee and elbow motion.

### What to judge by feel

1. In the [walk study](http://mannequin.localhost:5173/review/walk.html), compare the wrist, hips and passing foot at matching contacts. Play at normal speed to judge where the weight goes.
2. In [Pace](http://mannequin.localhost:5173/?stride=Pace), check whether the transition into a run feels too abrupt. Then try the same change live with the stick. Switch to Field in the inspector for the earlier study.
3. In [Turn](http://mannequin.localhost:5173/?stride=Turn), slow playback to 0.25×. Each reversal brakes on one foot, pivots about that ankle and exits on the other. In the live game, try releasing the stick midway or jumping out of the turn. The turn length, steering and weight transfer are authored for this controller.
4. Approach the first block at both speeds. Balanced keeps the 1.35 m jump for the existing course. The running takeoff now travels farther horizontally. The solver still assumes level ground under both feet.

Matching a few ranges and stride times leaves room for very different silhouettes and timing within each step. A side-on recording of steady running followed by a hard reversal would be especially useful to judge those differences.

## What the sequence data establishes

- Move elements 11–29 include two sets of eight directional starts, for walking and running. Some 18-frame starts have an end-frame override of 12. Asset length alone does not give transition time.
- The ordinary Move branch at element 31 blends walk and run. The authored input ranges overlap from 0.50 to 0.99. Element 30 contains a further dash branch at values above 1. The values are internal animation inputs. Mapping them straight to a browser gamepad axis would be unjustified.
- The brake sequence selects by speed, then branches to left and right variants. Walk, run and dash brake clips contain 9, 8 and 18 frames respectively. The turn sequence references frames 0–3 of the run brakes. Wait also references separate 18-frame walk and run endings. Which path a given release takes still needs observation.
- Jump and Land have left and right variants. Land also references separate entries for continuing into a run and turning. A graph shows possible paths. It cannot establish which path ran on a particular input.

## Reproduce locally

From the playground root, pass the path of an existing readable Wii U update pack. Use quotes if the path contains spaces or brackets.

```powershell
node scripts/animation-study.ts 'path\to\content\Pack\TitleBG.pack'
node scripts/animation-study.ts 'path\to\content\Pack\TitleBG.pack' Move
```

The optional second argument selects a player sequence. Useful examples include `Link_Brake`, `Turn`, `Jump`, `Land`, `Wait` and `MoveUpper`. Each line shows one element, its selected metadata and any outgoing references. Unknown types retain their numeric IDs. The summary traces one reachable path per normal loop. Frame overrides and branch conditions are visible in the sequence view.

The tool reads in memory and prints measurements. Keep game files outside the repository. No game resource is written or required by the browser. The tests use synthetic data only.

Format references include [SARC](https://nintendo-formats.com/libs/sead/sarc.html), [Yaz0](https://nintendo-formats.com/libs/sead/yaz0.html), [AAMP](https://zeldamods.org/wiki/AAMP), [sequence elements](https://github.com/zeldaret/botw/blob/master/src/KingSystem/Resource/Actor/resResourceASResource.cpp), [skeletal headers](https://github.com/KillzXGaming/BfresLibrary/blob/master/BfresLibrary/Shared/SkeletalAnim/SkeletalAnim.cs) and [animation curves](https://github.com/KillzXGaming/BfresLibrary/blob/master/BfresLibrary/Shared/Common/AnimCurve.cs).
