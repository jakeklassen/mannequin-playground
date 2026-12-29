// Run with Kimodo's environment active.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const seed = process.argv[2] || '42'
if (!/^\d+$/.test(seed)) {
  console.error('Use a numeric seed, e.g. pnpm motion 42')
  process.exit(2)
}

const scratch = fileURLToPath(new URL('../../assets/tmp', import.meta.url))
mkdirSync(scratch, { recursive: true })
mkdirSync(new URL('../motion/', import.meta.url), { recursive: true })

const result = spawnSync(
  'kimodo_gen',
  [
    'A person jogs forward with relaxed shoulders. The person accelerates into a fast run. The person jumps forward over a low gap, lands and runs on. The person takes two braking steps and stops.',
    '--model',
    'Kimodo-SOMA-RP-v1.2',
    '--duration',
    '2.0 2.0 2.0 1.5',
    '--seed',
    seed,
    '--num_samples',
    '1',
    '--bvh',
    '--bvh_standard_tpose',
    '--output',
    `motion/traversal-${seed}`,
  ],
  {
    cwd: new URL('../', import.meta.url),
    stdio: 'inherit',
    env: { ...process.env, TMPDIR: scratch, TMP: scratch, TEMP: scratch },
  },
)
if (result.error?.code === 'ENOENT') {
  console.error('Activate the Kimodo environment first. See docs/movement.md.')
} else if (result.error) {
  throw result.error
}
process.exitCode = result.status ?? 1
