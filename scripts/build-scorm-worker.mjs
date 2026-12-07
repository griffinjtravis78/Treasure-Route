// Builds cloudflare/scorm-host/worker.js: the course host Worker with scorm-again's CrossFrameAPI embedded.
// Run: node scripts/build-scorm-worker.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const template = readFileSync(join(root, 'cloudflare/scorm-host/worker.template.js'), 'utf8')
const lib = readFileSync(join(root, 'node_modules/scorm-again/dist/cross-frame-api.min.js'), 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '')
const version = JSON.parse(readFileSync(join(root, 'node_modules/scorm-again/package.json'), 'utf8')).version
const out = template.replace('__CROSS_FRAME_API__', JSON.stringify(`/* scorm-again ${version} CrossFrameAPI (MIT) */\n${lib}`))
mkdirSync(join(root, 'cloudflare/scorm-host'), { recursive: true })
writeFileSync(join(root, 'cloudflare/scorm-host/worker.js'), out)
console.log(`Wrote cloudflare/scorm-host/worker.js (${Math.round(out.length / 1024)} KB, scorm-again ${version})`)
