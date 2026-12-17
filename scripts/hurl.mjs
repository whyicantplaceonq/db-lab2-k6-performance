// Запускає hurl-тести: локальний hurl, якщо він є в PATH, інакше офіційний Docker-образ.
// Використання: node scripts/hurl.mjs [порт, за замовч. 4567]
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const port = process.argv[2] || '4567';
const tests = resolve(import.meta.dirname, '..', 'tests');

const local = spawnSync('hurl', ['--version'], { stdio: 'ignore', shell: true });
let r;
if (local.status === 0) {
  r = spawnSync('hurl', ['--test', '--jobs', '1', tests, '--variables-file',
    resolve(tests, 'variables.properties'), '--variable', `host=http://127.0.0.1:${port}`],
  { stdio: 'inherit' });
} else {
  r = spawnSync('docker', ['run', '--rm', '-v', `${tests}:/tests:ro`, 'ghcr.io/orange-opensource/hurl:latest',
    '--test', '--jobs', '1', '/tests', '--variable', `host=http://host.docker.internal:${port}`],
  { stdio: 'inherit', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
}
process.exit(r.status ?? 1);
