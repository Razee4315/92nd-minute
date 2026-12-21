// Refresh the terrace drawn into index.html, which has to paint before any
// script runs. Run with: npx tsx tools/art/boot-wall.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { loadingWall } from '../../src/terrace'

const page = readFileSync('index.html', 'utf8')
writeFileSync(
  'index.html',
  page.replace(/<!--wall-->[\s\S]*?<!--\/wall-->/, () => `<!--wall-->${loadingWall()}<!--/wall-->`),
)
