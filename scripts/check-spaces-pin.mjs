import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const source = readFileSync(cwd + 'packages/space/SOURCE', 'utf8')
const pin = source.match(/^ +commit: ([a-f0-9]{40})$/m)?.[1]
if (!pin) throw new Error('Missing Spaces source revision')
const git = (...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const target = git(
  'rev-parse',
  '--verify',
  '--end-of-options',
  (process.argv[2] ?? pin) + '^{commit}',
)
const paths = [
  'lexicons/com/atproto/space',
  'lexicons/com/atproto/simplespace',
  'lexicons/com/atproto/memberspace',
  'packages/space/src',
]
const changes = git(
  'diff',
  '--name-status',
  target,
  '--',
  ...paths,
  ':(exclude)**/*.test.ts',
)
const extra = git(
  'ls-files',
  '--others',
  '--exclude-standard',
  '--',
  ...paths,
  ':(exclude)**/*.test.ts',
)
console.log('Spaces schemas and runtime vs', target)
if (changes || extra) {
  console.error([changes, extra].filter(Boolean).join('\n'))
  process.exitCode = 1
} else console.log('No differences')
