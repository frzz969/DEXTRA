/* View — Execution History. */
(function () {
  'use strict';
  var D = window.DEXTRA, U = D.util, ui = D.ui, esc = U.esc;
  var store = D.store;

  var RESULT = {
    sent: { label: 'Berhasil', tone: 'success', icon: 'check_circle' },
    failed: { label: 'Gagal', tone: 'danger', icon: 'error' },
    blocked: { label: 'Diblokir', tone: 'warning', icon: 'block' }
  };

  D.views.execution = function (root) {
    var filter = { result: 'all', q: '' };

    /* Rows derived from the audit log are not execution records. Count them
     * separately so the KPIs never claim more than the server reported. */
    var derived = store.executions.filter(function (e) { return e.source === 'audit'; });
    var recorded = store.executions.filter(function (e) { return e.source !== 'audit'; });

    /* Status buckets come only from result values the store actually carries
     * (sent/failed/blocked, plus null for audit-derived rows). There is no
     * running/queued/rejected execution state in this data, so no such tab. */
    function bucket(r) { return r ? r : 'unrecorded'; }
    function rows() {
      return store.executions.filter(function (e) {
        if (filter.result !== 'all' && bucket(e.result) !== filter.result) return false;
        if (filter.q && ((e.execution_id || '') + ' ' + (e.plan_id || '') + ' ' + (e.mandate_id || '')).toLowerCase().indexOf(filter.q.toLowerCase()) < 0) return false;
        return true;
      }).slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    }

    var ok = recorded.filter(function (e) { return e.result === 'sent'; }).length;
    var fail = recorded.filter(function (e) { return e.result === 'failed'; }).length;
    var avg = Math.round(recorded.reduce(function (a, e) { return a + (e.duration_ms || 0); }, 0) / (recorded.length || 1));

    function countBucket(key) {
      return store.executions.filter(function (e) { return bucket(e.result) === key; }).length;
    }
    var tabsHtml =
      '<div class="segmented" id="result-tabs">' +
        [['all', 'Semua', store.executions.length],
         ['sent', RESULT.sent.label, countBucket('sent')],
         ['failed', RESULT.failed.label, countBucket('failed')],
         ['blocked', RESULT.blocked.label, countBucket('blocked')],
         ['unrecorded', 'Tidak tercatat', countBucket('unrecorded')]].map(function (t) {
          return '<button data-r="' + t[0] + '"' + (filter.result === t[0] ? ' class="is-active"' : '') + '>' + t[1] + ' <span class="faint">' + t[2] + '</span></button>';
        }).join('') +
      '</div>';

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Work Management · Execution Center',
        title: 'Execution Center',
        desc: 'Setiap baris berasal dari rekaman executor. Tidak ada eksekusi tanpa mandat aktif yang hash-nya cocok.',
        actions: '<button class="btn btn--secondary" id="export"><span class="material-symbols-outlined">download</span>Ekspor</button>' +
          '<a class="btn btn--secondary" href="#/audit"><span class="material-symbols-outlined">receipt_long</span>Audit trail</a>'
      }) +
      ui.demoBanner() +
      (derived.length ? ui.partialBanner(
        'Tool <span class="mono">list_executions</span> tidak menjawab, jadi ' + derived.length +
        ' baris di bawah ini diturunkan dari <b>audit event</b>, bukan dari rekaman executor. ' +
        'Audit mencatat bahwa sesuatu dieksekusi, bukan bahwa pengiriman berhasil, karena itu ID eksekusi dan hasilnya ditampilkan sebagai tidak tercatat.') : '') +
      '<div class="grid grid--4 u-mb-4">' +
        ui.kpi({ label: 'Rekaman eksekusi', value: recorded.length, icon: 'play_circle', tone: 'accent', foot: '<span class="material-symbols-outlined">verified_user</span>Dari executor' }) +
        ui.kpi({ label: 'Berhasil', value: ok, icon: 'check_circle', tone: 'success', foot: '<span class="material-symbols-outlined">thumb_up</span>' + Math.round((ok / (recorded.length || 1)) * 100) + '% tingkat keberhasilan' }) +
        ui.kpi({ label: 'Gagal', value: fail, icon: 'error', tone: 'danger', foot: '<span class="material-symbols-outlined">info</span>Tidak ada pesan terkirim' }) +
        ui.kpi({ label: 'Durasi rata-rata', value: recorded.length ? avg : 'tidak tersedia', unit: recorded.length ? 'ms' : '', icon: 'timer', foot: '<span class="material-symbols-outlined">bolt</span>Adapter mock' }) +
      '</div>' +
      '<div class="card">' +
        '<div class="card__head flex-wrap u-gap-2"><div><h2>Aktivitas eksekusi</h2><p>Diurutkan dari yang terbaru</p></div><div class="spacer"></div>' +
          tabsHtml +
          '<div class="input-wrap search-grow"><span class="material-symbols-outlined">search</span>' +
          '<input class="input input--icon" id="q" placeholder="Cari ID…"></div>' +
        '</div>' +
        '<div id="host"></div>' +
      '</div>';

    var host = root.querySelector('#host');
    function paint() {
      host.innerHTML = '';
      host.appendChild(ui.table({
        columns: [
          { key: 'execution_id', label: 'Eksekusi', width: '116px', render: function (e) {
            if (!e.execution_id) {
              return '<span class="tiny faint">dari audit</span>';
            }
            return '<span class="mono faint">' + esc(e.execution_id) + '</span>';
          }},
          { key: 'plan_id', label: 'Work package', width: '150px', render: function (e) {
            if (!e.plan_id) {
              return '<span class="cell-sub">tidak tercatat</span>' +
                '<div class="tiny faint">mandat ' + esc(e.mandate_id || 'tidak tersedia') + '</div>';
            }
            var p = store.plan(e.plan_id);
            return '<a href="#/work-packages/' + encodeURIComponent(e.plan_id) + '" class="cell-title text-brand">' + esc(e.plan_id) + '</a>' +
              '<div class="cell-sub truncate cell-truncate">' + esc(p ? p.intent : 'tidak tersedia') + '</div>';
          }},
          { key: 'mandate_id', label: 'Mandat', width: '110px', render: function (e) { return '<span class="mono tiny">' + esc(e.mandate_id || 'tidak tersedia') + '</span>'; } },
          { key: 'action_id', label: 'Tindakan', width: '120px', render: function (e) { return e.action_id ? '<span class="mono tiny">' + esc(e.action_id) + '</span>' : '<span class="faint tiny">tidak tercatat</span>'; } },
          { key: 'adapter', label: 'Adapter', width: '130px', render: function (e) { return '<span class="badge badge--outline">' + esc(e.adapter) + '</span>'; } },
          { key: 'result', label: 'Hasil', width: '118px', render: function (e) {
            if (!e.result) {
              /* An audit event says something ran; it does not say it succeeded. */
              return '<span class="badge badge--outline">tidak tercatat</span>';
            }
            var r = RESULT[e.result] || RESULT.failed;
            return '<span class="badge badge--' + r.tone + '"><span class="material-symbols-outlined fs-13">' + r.icon + '</span>' + r.label + '</span>';
          }},
          { key: 'duration_ms', label: 'Durasi', width: '84px', align: 'right', render: function (e) {
            return '<span class="tiny muted">' + (e.duration_ms === null || e.duration_ms === undefined ? 'tidak tersedia' : e.duration_ms + ' ms') + '</span>';
          } },
          { key: 'at', label: 'Waktu', width: '150px', align: 'right', render: function (e) { return '<span class="tiny muted">' + U.fmtDate(e.at) + '</span>'; } }
        ],
        rows: rows(), pageSize: 8,
        onRowClick: function (e) { detail(e); },
        empty: ui.empty({ icon: 'play_circle', title: 'Belum ada eksekusi', body: 'Eksekusi hanya tercatat setelah mandat dipakai oleh executor.' })
      }));
    }

    function detail(e) {
      var p = store.plan(e.plan_id);
      var derivedRow = !e.result;
      var r = RESULT[e.result] || { label: 'Tidak tercatat', tone: 'outline', icon: 'help' };
      ui.drawer({
        eyebrow: e.execution_id ? 'Eksekusi ' + e.execution_id : 'Baris dari audit',
        title: (e.plan_id || e.mandate_id || 'tidak tersedia') + ' · ' + r.label,
        subtitle: U.fmtDate(e.at),
        body:
          (derivedRow
            ? '<div class="banner banner--warning u-mb-3"><span class="material-symbols-outlined">rule</span>' +
              '<div>Baris ini berasal dari <b>audit event</b>, bukan rekaman executor. Audit mencatat bahwa tindakan dieksekusi; ' +
              'ia tidak menyimpan ID eksekusi maupun hasil pengiriman. Karena itu keduanya ditampilkan sebagai tidak tercatat.</div></div>'
            : '<div class="banner banner--' + r.tone + ' u-mb-3"><span class="material-symbols-outlined">' + r.icon + '</span>' +
              '<div>' + (e.result === 'sent' ? 'Tindakan dijalankan oleh adapter dan bukti ditulis ke audit.' : 'Tidak ada perubahan yang terjadi. Kegagalan tercatat dan mandat tidak terpakai.') + '</div></div>') +
          '<dl class="def-list">' +
            '<dt>Sumber</dt><dd>' + (derivedRow ? 'Audit event' : 'Rekaman executor') + '</dd>' +
            '<dt>ID eksekusi</dt><dd class="mono">' + esc(e.execution_id || 'tidak tercatat') + '</dd>' +
            '<dt>Work package</dt><dd>' + esc(e.plan_id || 'tidak tersedia (mandat ' + (e.mandate_id || '?') + ')') + '</dd>' +
            '<dt>Intent</dt><dd>' + esc(p ? p.intent : 'tidak tersedia') + '</dd>' +
            '<dt>Tindakan</dt><dd class="mono">' + esc(e.action_id || 'tidak tersedia') + '</dd>' +
            '<dt>Mandat</dt><dd class="mono">' + esc(e.mandate_id || 'tidak tersedia') + '</dd>' +
            '<dt>Adapter</dt><dd>' + esc(e.adapter) + '</dd>' +
            '<dt>Durasi</dt><dd>' + (e.duration_ms === null || e.duration_ms === undefined ? 'tidak tercatat' : e.duration_ms + ' ms') + '</dd>' +
            '<dt>Bukti</dt><dd class="mono tiny break-all">' + esc(U.detailText(e.detail)) + '</dd>' +
          '</dl>' +
          (e.result === 'failed' ? '<div class="banner banner--warning u-mt-3"><span class="material-symbols-outlined">replay</span><div>Untuk mencoba lagi, ajukan work package baru. Mandat lama tidak dapat dipakai ulang.</div></div>' : '')
        ,
        footer: '<button class="btn btn--secondary" data-dismiss>Tutup</button>' +
          (e.plan_id ? '<a class="btn btn--primary" href="#/work-packages/' + encodeURIComponent(e.plan_id) + '">Buka work package</a>' : '')
      });
    }

    root.querySelector('#q').addEventListener('input', U.debounce(function (e) { filter.q = e.target.value; paint(); }, 180));
    root.querySelectorAll('#result-tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        root.querySelectorAll('#result-tabs button').forEach(function (x) { x.classList.remove('is-active'); });
        b.classList.add('is-active');
        filter.result = b.getAttribute('data-r');
        paint();
      });
    });
    root.querySelector('#export').addEventListener('click', function () {
      var data = [['Eksekusi', 'Work package', 'Mandat', 'Adapter', 'Hasil', 'Durasi (ms)', 'Waktu']];
      store.executions.forEach(function (e) { data.push([e.execution_id, e.plan_id, e.mandate_id || '', e.adapter, e.result, e.duration_ms, e.at]); });
      U.download('dextra-eksekusi.csv', U.csv(data));
      ui.toast('Ekspor eksekusi dibuat.', 'success');
    });

    paint();
  };
})();
