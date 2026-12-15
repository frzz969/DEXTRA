/* DEXTRA P7 — jembatan API.
 *
 * Backend mendaftarkan data_management_router di antara 23 router
 * (backend/dextra/main.py:78-103; export/seed/reset tenant), tetapi tidak
 * ada endpoint status ringkasan yang menjadi kontrak halaman ini. Probe()
 * karena itu tidak memanggil URL apa pun dan selalu menyatakan mode demo
 * beserta alasannya. Halaman ini sengaja tidak memakai /data/export.
 *
 * Pada mode live/partial tanpa permukaan P7, metode melempar error terstruktur
 * P7_BACKEND_UNAVAILABLE. Tidak pernah fallback diam-diam ke data contoh.
 * Tidak ada token, host, atau rahasia di berkas ini.
 */
(function () {
  'use strict';

  var FIXTURES = window.DEXTRA_P7_FIXTURES;
  var CONTRACTS = window.DEXTRA_P7_CONTRACTS;

  function unavailable(method) {
    var err = new Error('Jembatan data-management berjalan sebagai demo (23 router di backend/dextra/main.py:78-103 termasuk data_management_router, tetapi tanpa endpoint status ringkasan untuk halaman ini): ' + method + ' tidak dapat dijalankan dalam mode demo. Tidak ada fallback ke data contoh.');
    err.code = 'P7_BACKEND_UNAVAILABLE';
    err.method = method;
    return err;
  }

  window.DEXTRA_P7_API = {
    create: function (opts) {
      opts = opts || {};
      var mode = opts.mode || 'demo';

      function probe() {
        /* data_management_router terdaftar (main.py:78-103), tetapi tanpa
         * endpoint status ringkasan; probe tetap tidak mengarang. */
        var result = {
          mode: 'demo',
          reason: 'Jembatan data-management berjalan dalam mode DEMO: backend mendaftarkan data_management_router di antara 23 router (backend/dextra/main.py:78-103), tetapi router tersebut tidak menyediakan endpoint status ringkasan untuk halaman ini.'
        };
        return Promise.resolve(result);
      }

      function getSnapshot() {
        if (mode === 'demo') {
          if (!FIXTURES) return Promise.reject(new Error('Fixture DEMO P7 tidak dimuat (data-management/fixtures.js).'));
          return Promise.resolve(JSON.parse(JSON.stringify(FIXTURES)));
        }
        return Promise.reject(unavailable('getSnapshot'));
      }

      function exportSnapshot() {
        return getSnapshot().then(function (snap) {
          return { filename: 'dextra-p7-snapshot-demo.json', json: JSON.stringify(snap, null, 2) };
        });
      }

      function listExpectedEndpoints() {
        return (CONTRACTS && CONTRACTS.EXPECTED_ENDPOINTS) ? CONTRACTS.EXPECTED_ENDPOINTS.slice() : [];
      }

      return {
        probe: probe,
        getSnapshot: getSnapshot,
        exportSnapshot: exportSnapshot,
        listExpectedEndpoints: listExpectedEndpoints,
        mode: mode
      };
    }
  };
})();
