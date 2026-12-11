// Локальный PostgreSQL 17 без Docker: бинарники берутся из npm-пакета @embedded-postgres.
// Только для localhost. Порт 55432 (стандартный 5432 может быть занят другими сервисами).
//   node start.mjs          — инициализировать (один раз) и запустить
//   node start.mjs stop     — остановить
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const bin = join(here, 'node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin');
const data = join(here, 'data');
const port = process.env.PG_PORT ?? '55432';
const ctl = join(bin, 'pg_ctl.exe');
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' });

if (process.argv[2] === 'stop') {
  run(ctl, ['-D', data, 'stop', '-m', 'fast']);
  process.exit(0);
}

if (!existsSync(join(data, 'PG_VERSION'))) {
  // Пароль dev-only: пишется во временный файл и удаляется сразу после initdb.
  const pw = join(here, 'pw.tmp');
  writeFileSync(pw, 'resourceflow_dev');
  run(join(bin, 'initdb.exe'), ['-D', data, '-U', 'resourceflow', `--pwfile=${pw}`, '-E', 'UTF8', '--locale=C', '-A', 'scram-sha-256']);
  rmSync(pw);
}
run(ctl, ['-D', data, '-o', `-p ${port}`, '-l', join(here, 'pg.log'), '-w', '-t', '30', 'start']);
