import { execSync } from 'node:child_process'
try { console.log('ok', execSync('npx tsx drawn-contact-test.ts 2>&1').toString().slice(-1800)) } catch (e: any) { console.log('FAILED', e.stdout.toString().slice(-1500)) }
