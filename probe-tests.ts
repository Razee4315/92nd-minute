import { execSync } from 'node:child_process'
for (const f of ['drawn-contact-test.ts', 'motion-test.ts', 'keeper-test.ts', 'net-test.ts']) {
  try { console.log(f, 'ok', execSync(`npx tsx ${f} 2>&1`).toString().slice(-900)) } catch (e: any) { console.log(f, 'FAILED', e.stdout.toString().slice(-1500)) }
}
