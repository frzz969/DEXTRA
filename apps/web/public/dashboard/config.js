/* Runtime config dashboard statis (tanpa build). Dimuat paling awal di
 * head index.html, sebelum berkas JS lain. Jangan isi secret di sini:
 * berkas ini terkirim ke browser. Nilai kosong = API same-origin
 * (relatif), pola deploy resmi: satu reverse proxy, dashboard di
 * /dashboard/, API di /api/v1. Lihat README.md bagian Deploy.
 */
'use strict';

window.DEXTRA_CONFIG = {
  // apiBase: 'https://api.example.co.id',
  apiBase: ''
};
