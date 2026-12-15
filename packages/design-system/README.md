# @dextra/design-system

Token dan stylesheet tunggal DEXTRA. Light dan dark memakai kontrak token yang sama.

| Berkas | Isi |
|---|---|
| `tokens.json` | Token inti yang bisa dibaca mesin (brand, status, neutral, semantic, elevation, font, z, radius, space, layout, text) |
| `src/tokens.css` | Blok `:root` + `[data-theme="dark"]` kanonik saja (token values). Dashboard statis men-link berkas ini (salinan tersinkron di `apps/dashboard/assets/css/tokens.css`) sebelum `dashboard.css`. |
| `src/design-system.css` | Stylesheet kanonik lengkap; blok token di dalamnya harus identik dengan `tokens.css` (diperiksa verify-packages). |

Konsumsi: web memakai salinan tersinkron `apps/web/app/dextra-design-system.css`;
dashboard statis memakai salinan tersinkron `tokens.css` + `dashboard.css`
(superset dashboard, bukan salinan byte-for-byte design-system.css).

## Adopsi token teks

`--text-*` tersedia dengan nilai yang sudah dipakai komponen (tanpa nilai baru):
nama exact-step `--text-105` = 10.5px, `--text-115` = 11.5px, `--text-125` = 12.5px,
`--text-135` = 13.5px (suffix = px dengan `.` dibuang), plus alias
`--text-2xs` (=105), `--text-xs` (=12), `--text-sm` (=125), `--text-base` (=14).
Adopsi bertahap: ganti literal `font-size:` satu komponen per perubahan,
jangan massal dalam satu commit besar.

## Verifikasi

`node scripts/verify-packages.mjs` memeriksa:

1. Setiap token di `tokens.json` benar-benar dideklarasikan dengan nilai yang sama
   di `src/design-system.css` / `src/tokens.css`.
2. Salinan web identik dengan sumber kanonik.
3. Token parity: nama token yang sama di `tokens.css`, design-system.css,
   salinan web, dan `dashboard.css` harus bernilai sama (per blok `:root` dan
   `[data-theme="dark"]`). Token ekstra khusus satu berkas hanya dilaporkan.

Jalankan `node scripts/sync-packages.mjs` setelah menyunting CSS.
