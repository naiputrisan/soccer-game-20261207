// Dockside Strikers — hand-in program (Node 22, standard library only).
// Copies this repository's game/ and screenshots/ into the output directory
// (/output on the grader, or $MAKEFUN_OUTPUT_DIR locally) and writes
// /output/dossier.json with the vendored make.fun dossier builder, which the
// judge reads. Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps (from the kit's reference gate): the text cap shapes
// the dossier bytes; the rest refuse an entry the scorer would refuse — more
// than 4 screenshots or one over 256 KiB, more than 993 files or 48 MiB under
// game/, or a game/ path over 1000 bytes.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function freshCopy(src: string, dst: string): void {
  rmSync(dst, { recursive: true, force: true });
  cpSync(src, dst, { recursive: true });
}

mkdirSync(outDir, { recursive: true });
freshCopy(join(repoRoot, 'game'), join(outDir, 'game'));
if (existsSync(join(repoRoot, 'screenshots'))) {
  freshCopy(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
}

try {
  const dossier = buildDossier(outDir, CAPS);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  const shots = existsSync(join(outDir, 'screenshots')) ? readdirSync(join(outDir, 'screenshots')).length : 0;
  console.log(`dossier.json written (${dossier.length.toLocaleString('en-US')} bytes, ${shots} screenshots) to ${join(outDir, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const problems = checkTree(outDir, CAPS);
  console.error(`main.ts: buildDossier refused this entry (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`(buildDossier stopped at the first one it met: ${err.message})`);
  process.exitCode = 1;
}

// ---- local pre-flight: every refusal buildDossier could make, listed at once ----

function checkTree(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const fmt = (n: number): string => n.toLocaleString('en-US');

  const gameDir = join(dir, 'game');
  if (!existsSync(gameDir) || !statSync(gameDir).isDirectory()) {
    problems.push('game/ is missing: the playable static files live there, index.html at its root');
  } else {
    const seen: string[] = [];
    let files = 0, bytes = 0;
    const walk = (rel: string): void => {
      for (const entry of readdirSync(join(gameDir, rel), { withFileTypes: true })) {
        const p = rel ? `${rel}/${entry.name}` : entry.name;
        if (Buffer.byteLength(p) > (caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
          problems.push(`game/${p}: path is ${fmt(Buffer.byteLength(p))} bytes (max ${fmt(caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)})`);
        }
        if (entry.isDirectory()) { walk(p); continue; }
        if (!entry.isFile()) { problems.push(`game/${p}: not a plain file (no links or special files under game/)`); continue; }
        files++;
        bytes += statSync(join(gameDir, p)).size;
        seen.push(p);
      }
    };
    walk('');
    if (files > (caps.game_max_files ?? 993)) problems.push(`game/ holds ${fmt(files)} files (max ${fmt(caps.game_max_files ?? 993)})`);
    if (bytes > (caps.game_max_bytes ?? 50331648)) problems.push(`game/ totals ${fmt(bytes)} bytes (max ${fmt(caps.game_max_bytes ?? 50331648)})`);
    const index = seen.find((p) => p === 'index.html');
    if (!index) problems.push('game/index.html is missing: the page a browser opens');
    else if (statSync(join(gameDir, 'index.html')).size > INDEX_HTML_MAX_BYTES) {
      problems.push(`game/index.html is ${fmt(statSync(join(gameDir, 'index.html')).size)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`);
    }
  }

  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShot = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!existsSync(shotsDir) || !statSync(shotsDir).isDirectory()) {
    problems.push('screenshots/ is missing: it holds the game screenshots, the first by name the cover');
  } else {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length === 0) problems.push('screenshots/ is empty: add 3 or 4 renders of the game');
    if (shots.length > maxShots) problems.push(`screenshots/ holds ${shots.length} images (max ${maxShots})`);
    for (const name of shots) {
      const full = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        problems.push(`screenshots/${name}: bad name (letters, digits, . _ -, 1–128 chars)`);
        continue;
      }
      if (statSync(full).size > maxShot) problems.push(`screenshots/${name} is ${fmt(statSync(full).size)} bytes (max ${fmt(maxShot)})`);
      const head = readFileSync(full).subarray(0, 8);
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) problems.push(`screenshots/${name}: neither PNG nor JPEG`);
    }
  }
  return problems;
}
