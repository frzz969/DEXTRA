#!/usr/bin/env node
/* Verifikasi bahwa salinan di apps/web/app/ benar-benar sama dengan sumbernya
 * di packages/. Gagal (exit 1) jika ada yang menyimpang.
 *
 * Ini bukan formalitas: tanpa pemeriksaan ini, packages/ bisa jadi duplikat
 * yang perlahan basi sementara halaman React memakai versi lain.
 *
 * Jalankan: node scripts/verify-packages.mjs
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COPIES } from './sync-packages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;

for (const { from, to } of COPIES) {
  let a;
  let b;
  try {
    a = await readFile(resolve(root, from));
  } catch {
    console.error(`GAGAL  sumber tidak ada: ${from}`);
    failures += 1;
    continue;
  }
  try {
    b = await readFile(resolve(root, to));
  } catch {
    console.error(`GAGAL  salinan tidak ada: ${to} (jalankan node scripts/sync-packages.mjs)`);
    failures += 1;
    continue;
  }
  if (!a.equals(b)) {
    console.error(`GAGAL  berbeda: ${to} tidak sama dengan ${from}`);
    failures += 1;
    continue;
  }
  console.log(`ok     ${to}`);
}

/* Token di design-system harus benar-benar dipakai oleh CSS-nya. Kalau sebuah
   token dideklarasikan di tokens.json tapi tidak ada di CSS (atau sebaliknya
   untuk token wajib), dokumen token itu bohong. */
const tokensPath = resolve(root, 'packages/design-system/tokens.json');
const cssPath = resolve(root, 'packages/design-system/src/design-system.css');
try {
  const tokens = JSON.parse(await readFile(tokensPath, 'utf8'));
  const css = (await readFile(cssPath, 'utf8')) + (await readFile(resolve(root, 'packages/design-system/src/tokens.css'), 'utf8'));
  const names = [];
  for (const group of Object.values(tokens.groups ?? {})) {
    for (const [name, value] of Object.entries(group)) {
      names.push({ name, value });
    }
  }
  if (names.length === 0) {
    console.error('GAGAL  tokens.json tidak berisi token apa pun');
    failures += 1;
  }
  for (const { name, value } of names) {
    const declared = new RegExp(`--${name}\\s*:\\s*${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*;`);
    if (!declared.test(css)) {
      console.error(`GAGAL  token --${name}: ${value} tidak ditemukan di design-system.css`);
      failures += 1;
    }
  }
  if (failures === 0) console.log(`ok     ${names.length} token design-system cocok dengan CSS`);
} catch (err) {
  console.error(`GAGAL  tidak bisa memeriksa design-system: ${err.message}`);
  failures += 1;
}


/* Token parity: nilai token di tokens.css (kanonik) harus sama dengan yang
   dideklarasikan ulang di design-system.css dan salinan web, serta dengan
   salinan dashboard di apps/dashboard/assets/css/tokens.css (dashboard.css
   tidak lagi mendeklarasikan token; tokens.css di-link sebelum dashboard.css).
   Token ekstra khusus satu berkas hanya dilaporkan (report-only), bukan gagal. */
function extractTokenBlock(rawCss, selector) {
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf(selector);
  if (start < 0) return null;
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        const body = css.slice(open + 1, i);
        const out = {};
        for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
          out[m[1]] = m[2].trim().replace(/\s+/g, ' ');
        }
        return out;
      }
    }
  }
  return null;
}

try {
  const canonicalTokens = await readFile(resolve(root, 'packages/design-system/src/tokens.css'), 'utf8');
  const parityTargets = [
    'packages/design-system/src/design-system.css',
    'apps/web/app/dextra-design-system.css',
    'apps/dashboard/assets/css/tokens.css'
  ];
  for (const target of parityTargets) {
    const css = await readFile(resolve(root, target), 'utf8');
    for (const selector of [':root', '[data-theme="dark"]']) {
      const expected = extractTokenBlock(canonicalTokens, selector) ?? {};
      const actual = extractTokenBlock(css, selector) ?? {};
      for (const [name, value] of Object.entries(expected)) {
        if (!(name in actual)) {
          console.error(`GAGAL  token parity ${target} ${selector}: ${name} hilang (tokens.css: ${value})`);
          failures += 1;
        } else if (actual[name] !== value) {
          console.error(`GAGAL  token parity ${target} ${selector}: ${name} = ${actual[name]} != tokens.css ${value}`);
          failures += 1;
        }
      }
      const extra = Object.keys(actual).filter((name) => !(name in expected));
      if (extra.length > 0) {
        console.log(`info   token ekstra ${target} ${selector} (hanya laporan): ${extra.join(', ')}`);
      }
    }
    console.log(`ok     token parity ${target}`);
  }
} catch (err) {
  console.error(`GAGAL  tidak bisa memeriksa token parity: ${err.message}`);
  failures += 1;
}

if (failures > 0) {
  console.error(`\n${failures} pemeriksaan gagal.`);
  process.exit(1);
}
console.log('\nSemua paket tersinkron.');
