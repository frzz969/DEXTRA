/* DEXTRA Dashboard: bootstrap. */
(function () {
  'use strict';
  var D = window.DEXTRA;

  function start() {
    D.boot().then(function () {
      D.shell.init();
      D.router.start();
      if (D.store.mode === 'demo') {
        setTimeout(function () {
          D.ui.toast('Mode demo: server MCP lokal tidak terdeteksi. Data contoh, bukan operasi nyata.', 'info', 5200);
        }, 700);
      } else {
        D.ui.toast('Terhubung ke server MCP lokal. Data live.', 'success', 4200);
      }
    }).catch(function (err) {
      var root = document.getElementById('view-root');
      root.innerHTML =
        '<div class="banner banner--danger" role="alert"><span class="material-symbols-outlined" aria-hidden="true">error</span><div>' +
        '<b>Gagal memulai dashboard.</b> Penyebab: ' + D.util.esc(err.message) + '. ' +
        'Tidak ada data contoh yang ditampilkan sebagai pengganti. ' +
        '<span class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">' +
        '<button class="btn btn--primary" id="boot-retry" type="button">Muat ulang dashboard</button>' +
        '<a class="btn btn--secondary" href="#/login">Masuk dengan sesi API</a>' +
        '</span></div></div>';
      var retry = root.querySelector('#boot-retry');
      if (retry) retry.addEventListener('click', function () { location.reload(); });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
