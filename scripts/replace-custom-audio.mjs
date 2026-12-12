#!/usr/bin/env node
/**
 * Custom Real-Rain Sample Replacement Tool for Storm Haven (孤屿·雨夜)
 *
 * Drop your own recorded real-world rain audio files (.wav / .mp3 / .flac / .m4a / .ogg)
 * into a folder (or pass explicit flags) and this script trims, filters, encodes them to
 * clean 48 kHz stereo Opus, and updates src/audio/cc0-samples.js so `pnpm build:single`
 * embeds your real recordings directly into the offline StormHaven.html!
 *
 * Supported sample keys:
 *   --umbrella <path>   Rain hitting a canvas umbrella (大伞 / 随身小伞)
 *   --tarp     <path>   Rain hitting a tarpaulin / canopy awning (防水布 / 天幕)
 *   --tent     <path>   Rain hitting banana leaves / tent shelter (芭蕉叶棚 / 帐篷)
 *   --glass    <path>   Rain hitting a glass skylight / window (二楼玻璃天窗)
 *   --tin      <path>   Rain hitting a corrugated tin roof (二楼波纹铁皮顶)
 *   --burlap   <path>   Rain hitting woven burlap / coarse linen canopy (岩台麻布天幕)
 *   --rock     <path>   Rain dripping onto wet basalt rock / stone (巨石湿岩雨滴)
 *
 * Optional:
 *   --duration <sec>    Target clip duration in seconds (default: 22)
 *   --start    <sec>    Start offset in source recording (default: 0)
 *
 * Example:
 *   node scripts/replace-custom-audio.mjs --tin "D:/recordings/my-tin-rain.wav" --glass "D:/recordings/my-glass-rain.wav"
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TARGET_JS = path.join(ROOT, 'src', 'audio', 'cc0-samples.js');
const KEYS = ['umbrella', 'tarp', 'tent', 'glass', 'tin', 'burlap', 'rock'];

// Parse CLI args
const args = process.argv.slice(2);
const overrides = {};
let duration = 22;
let startSec = 0;

for (let i = 0; i < args.length; i++) {
  const flag = args[i];
  const val = args[i + 1];
  if (flag === '--duration' && val) { duration = Math.max(4, Number(val) || 22); i++; continue; }
  if (flag === '--start' && val) { startSec = Math.max(0, Number(val) || 0); i++; continue; }
  const key = flag.replace(/^--/, '');
  if (KEYS.includes(key) && val) {
    overrides[key] = path.resolve(val);
    i++;
  }
}

if (!Object.keys(overrides).length) {
  console.log('Usage: node scripts/replace-custom-audio.mjs --tin <file> --glass <file> [--umbrella <file>] [--tarp <file>] [--tent <file>] [--start 0] [--duration 22]');
  process.exit(0);
}

// Read existing embedded samples so unspecified keys remain intact
const mod = await import(`file:///${TARGET_JS.replace(/\\/g, '/')}`);
const samples = { ...mod.CC0_CANOPY_SAMPLES };

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storm-audio-'));
try {
  for (const [key, srcPath] of Object.entries(overrides)) {
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Input file not found for --${key}: ${srcPath}`);
    }
    const outOgg = path.join(tmpDir, `${key}.ogg`);
    const fadeOut = Math.max(0.5, duration - 1.0).toFixed(2);
    // High-pass 90 Hz to remove mic handling rumble, normalize gently, 1s smooth fades
    const af = `highpass=f=90,loudnorm=I=-18:TP=-2:LRA=8,afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOut}:d=1.0`;
    execFileSync('ffmpeg', [
      '-y', '-threads', '4',
      '-ss', String(startSec),
      '-t', String(duration),
      '-i', srcPath,
      '-af', af,
      '-ar', '48000', '-ac', '2',
      '-c:a', 'libopus', '-b:a', '64k',
      outOgg,
    ], { stdio: 'inherit' });

    const b64 = fs.readFileSync(outOgg).toString('base64');
    samples[key] = `data:audio/ogg;codecs=opus;base64,${b64}`;
    console.log(`[OK] Updated '${key}' from ${path.basename(srcPath)} (${(b64.length / 1024).toFixed(1)} KB base64)`);
  }

  const header = `// Embedded real-world rain texture samples (48 kHz stereo Opus data URLs).\n// Updated via scripts/replace-custom-audio.mjs.\n\n`;
  const body = `export const CC0_CANOPY_SAMPLES = Object.freeze({\n${KEYS.map((k) => `  ${k}: ${JSON.stringify(samples[k] || '')},`).join('\n')}\n});\n`;
  fs.writeFileSync(TARGET_JS, header + body, 'utf8');
  console.log(`\nSaved ${TARGET_JS}. Run \`pnpm build && pnpm build:single\` to rebuild StormHaven.html.`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
