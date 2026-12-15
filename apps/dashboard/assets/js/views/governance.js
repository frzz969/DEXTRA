/* Views — Governance: Approval Inbox, Review, Mandates, Audit Trail, Policies. */
(function () {
  'use strict';
  var D = window.DEXTRA, U = D.util, ui = D.ui, esc = U.esc;
  var store = D.store;

  function planCard(p, opts) {
    opts = opts || {};
    var acts = p.actions || [];
    var first = acts[0] || {};
    var blocking = (p.findings || []).filter(function (f) { return f.severity === 'blocking'; });
    var warn = (p.findings || []).filter(function (f) { return f.severity === 'warning'; });
    var blocked = p.status === 'BLOCKED';
    return '<article class="card card--clip u-p-0' + (blocked ? ' card--blocked' : '') + '">' +
      '<div class="u-px-4 u-py-3">' +
        '<div class="row u-gap-2 u-mb-2">' +
          '<span class="mono tiny faint">' + U.idSpan(p.plan_id) + '</span>' + D.planStatusBadge(p) + D.riskBadge(p.risk) +
          '<span class="spacer"></span><span class="tiny faint">' + U.rel(p.created_at) + '</span>' +
        '</div>' +
        '<div class="small strong fs-135 u-mb-2 lh-14">' + esc(p.intent) + '</div>' +
        '<div class="row row--wrap u-gap-3 fs-115 text-muted">' +
          '<span class="row u-gap-1"><span class="material-symbols-outlined fs-14">person</span>' + esc(p.requester || 'tidak tersedia') + '</span>' +
          '<span class="row u-gap-1"><span class="material-symbols-outlined fs-14">badge</span>' + esc((store.specialist(p.specialist) || {}).name || 'tidak tersedia') + '</span>' +
          '<span class="row u-gap-1"><span class="material-symbols-outlined fs-14">mail</span>' + esc(first.target ? first.target.masked_address : 'tidak tersedia') + '</span>' +
          '<span class="row u-gap-1"><span class="material-symbols-outlined fs-14">layers</span>' + acts.length + ' tindakan</span>' +
        '</div>' +
        (blocking.length ? '<div class="banner banner--danger u-mt-3 u-py-2 u-px-3"><span class="material-symbols-outlined">block</span>' +
          '<div><b>' + esc(blocking[0].code) + '</b>, ' + esc(blocking[0].message) + '</div></div>'
          : warn.length ? '<div class="banner banner--warning u-mt-3 u-py-2 u-px-3"><span class="material-symbols-outlined">warning</span>' +
          '<div><b>' + esc(warn[0].code) + '</b>, ' + esc(warn[0].message) + '</div></div>' : '') +
      '</div>' +
      '<div class="card__foot card__foot--surface">' +
        '<span class="tiny muted">' + (p.mandate_id ? 'Mandat ' + U.idSpan(p.mandate_id) : 'Belum ada mandat') + '</span>' +
        '<div class="spacer"></div>' +
        (opts.cta === false ? '' :
          '<a class="btn btn--primary btn--sm" href="#/review/' + encodeURIComponent(p.plan_id) + '"><span class="material-symbols-outlined">fact_check</span>Tinjau rencana</a>') +
      '</div></article>';
  }

  /* ---------------- Approval Inbox ---------------- */
  D.views.approvals = function (root) {
    /* A plan leaves the inbox once a human has decided, which is a fact the
     * store derives from mandates and executions. It is not `p.mandate_id`:
     * list_plans never returns that field, so filtering on it kept every
     * approved plan in the queue forever. */
    var awaiting = store.awaitingDecision();
    var blocked = store.plans.filter(function (p) { return p.status === 'BLOCKED'; });
    var decided = store.plans.filter(function (p) { return p.approved || p.executed || p.status === 'REJECTED'; });
    var tab = 'awaiting';

    function list() {
      if (tab === 'awaiting') return awaiting;
      if (tab === 'blocked') return blocked;
      return decided;
    }

    /* latest human decisions, read straight from the audit log */
    function recentDecisionsCard() {
      var DECISION = {
        approval_granted: { label: 'Disetujui', tone: 'success', icon: 'verified_user' },
        approval_rejected: { label: 'Ditolak', tone: 'danger', icon: 'cancel' },
        revision_requested: { label: 'Revisi', tone: 'warning', icon: 'edit' }
      };
      var rows = store.audit
        .filter(function (e) { return DECISION[e.type]; })
        .sort(function (a, b) { return new Date(b.at) - new Date(a.at); })
        .slice(0, 4);

      return ui.card({
        title: 'Keputusan terakhir',
        desc: 'Dari audit trail',
        flush: true,
        body: rows.length ? rows.map(function (e) {
          var d = DECISION[e.type];
          return '<a class="row row-link u-gap-2" href="#/review/' + encodeURIComponent(e.plan_id) + '">' +
            '<span class="material-symbols-outlined fs-16 text-' + d.tone + '">' + d.icon + '</span>' +
            '<div class="fill minw-0">' +
              '<div class="row u-gap-2"><span class="mono tiny faint">' + U.idSpan(e.plan_id) + '</span>' +
              '<span class="badge badge--' + d.tone + '">' + d.label + '</span></div>' +
              '<div class="tiny muted truncate u-mt-1">' + esc(U.actorName(e.actor)) + ' · ' + esc(U.rel(e.at)) + '</div>' +
            '</div></a>';
        }).join('') : '<div class="pad-callout tiny muted">Belum ada keputusan yang tercatat.</div>',
        foot: '<a class="btn btn--ghost btn--sm pl-0" href="#/audit">Buka audit<span class="material-symbols-outlined">arrow_forward</span></a>'
      });
    }

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Tata kelola',
        title: 'Persetujuan',
        desc: awaiting.length + ' paket kerja menunggu keputusan manusia. Menyetujui berarti menerbitkan mandat untuk tindakan persis yang ditampilkan, bukan untuk niat secara umum.',
        actions: '<a class="btn btn--secondary" href="#/review"><span class="material-symbols-outlined">fact_check</span>Tinjauan</a>'
      }) +
      ui.demoBanner() +
      '<div class="grid grid--sidebar-sm">' +
        '<div class="card"><div class="card__head flex-wrap u-gap-2">' +
          '<div class="segmented" id="tabs">' +
            '<button data-t="awaiting" class="is-active">Menunggu <span class="faint">' + awaiting.length + '</span></button>' +
            '<button data-t="blocked">Diblokir <span class="faint">' + blocked.length + '</span></button>' +
            '<button data-t="decided">Diputuskan <span class="faint">' + decided.length + '</span></button>' +
          '</div><div class="spacer"></div>' +
          '<span class="tiny muted" id="tab-desc"></span>' +
        '</div><div class="card__body stack u-gap-3" id="list"></div></div>' +
        '<div class="stack rail">' +
          ui.card({ title: 'Ringkasan antrean', body:
            '<div class="stack u-gap-3">' +
              [['Menunggu keputusan', awaiting.length, 'warning'], ['Diblokir kebijakan', blocked.length, 'danger'], ['Sudah diputuskan', decided.length, 'success']].map(function (r) {
                return '<div class="row"><span class="small muted fill">' + r[0] + '</span>' +
                  '<span class="badge badge--' + r[2] + '">' + r[1] + '</span></div>';
              }).join('') +
              '<div class="divider u-my-1"></div>' +
              '<div class="tiny muted lh-15">Antrean hanya berisi work package yang lolos validasi. Item yang diblokir dipisahkan agar tidak tercampur dengan keputusan normal.</div>' +
            '</div>'
          }) +
          recentDecisionsCard() +
          ui.card({ title: 'Sebelum menyetujui', body:
            '<div class="stack u-gap-2">' +
              ['Periksa penerima, alamat selalu ter-mask.', 'Baca isi persis yang akan dikirim.', 'Cek jadwal dan zona waktu.', 'Pastikan lingkup sesuai mandat yang akan terbit.'].map(function (t, i) {
                return '<div class="row items-start u-gap-2"><span class="badge badge--outline justify-center minw-20">' + (i + 1) + '</span><span class="small muted">' + esc(t) + '</span></div>';
              }).join('') +
            '</div>'
          }) +
          ui.card({ title: 'Batas wewenang Anda', body:
            '<div class="row u-gap-2"><span class="avatar avatar--sm">' + esc(U.initials(D.session.displayName())) + '</span>' +
            '<div><div class="small strong">' + esc(D.session.roleLabel()) + '</div><div class="tiny muted">' +
            (D.session.can('issue_mandate') ? 'Dapat menerbitkan mandat' : 'Tidak dapat menerbitkan mandat') + '</div></div></div>'
          }) +
        '</div>' +
      '</div>';

    var host = root.querySelector('#list');
    var desc = root.querySelector('#tab-desc');
    function paint() {
      var items = list();
      desc.textContent = tab === 'awaiting' ? 'Menunggu keputusan manusia'
        : tab === 'blocked' ? 'Tidak dapat disetujui dalam bentuk sekarang'
        : 'Keputusan yang sudah tercatat';
      host.innerHTML = items.length ? items.map(function (p) { return planCard(p); }).join('')
        : ui.empty({
            icon: tab === 'awaiting' ? 'done_all' : 'inbox',
            title: tab === 'awaiting' ? 'Antrean bersih' : 'Tidak ada item',
            body: tab === 'awaiting' ? 'Tidak ada work package yang menunggu keputusan Anda saat ini.' : 'Belum ada item pada kategori ini.',
            action: tab === 'awaiting' ? '<a class="btn btn--secondary" href="#/work-packages">Lihat semua work package</a>' : ''
          });
    }
    root.querySelectorAll('#tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        root.querySelectorAll('#tabs button').forEach(function (x) { x.classList.remove('is-active'); });
        b.classList.add('is-active');
        tab = b.getAttribute('data-t');
        paint();
      });
    });
    paint();
  };

  /* ---------------- Review queue ---------------- */
  D.views.reviewQueue = function (root) {
    var rows = store.plans.filter(function (p) { return p.status !== 'EXECUTED' && p.status !== 'REJECTED'; });
    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Tata kelola',
        title: 'Tinjauan',
        desc: 'Tinjau rencana, lingkup tindakan, dan hasil validasi. Halaman ini menjawab satu pertanyaan: apakah rencana ini persis seperti yang dimaksudkan pemohon?',
        actions: '<a class="btn btn--primary" href="#/approvals"><span class="material-symbols-outlined">assignment_turned_in</span>Persetujuan</a>'
      }) +
      ui.demoBanner() +
      '<div class="card"><div class="card__head"><div><h2>Perlu tinjauan</h2><p>Termasuk paket kerja yang belum dapat diputuskan</p></div><div class="spacer"></div>' +
        '<span class="badge badge--warning">' + rows.length + ' item</span></div>' +
        '<div id="host"></div></div>';

    var host = root.querySelector('#host');
    host.appendChild(ui.table({
      columns: [
        { key: 'plan_id', label: 'Kode paket', width: '106px', render: function (p) { return '<span class="mono faint">' + U.idSpan(p.plan_id) + '</span>'; } },
        { key: 'intent', label: 'Paket kerja', render: function (p) {
          return '<div class="cell-title truncate narrow-xs">' + esc(p.intent) + '</div>' +
            '<div class="cell-sub">' + esc(p.requester || 'tidak tersedia') + '</div>';
        }},
        { key: 'why', label: 'Alasan perlu tinjauan', render: function (p) {
          var f = (p.findings || [])[0];
          if (!f) return '<span class="tiny muted">Menunggu keputusan rutin</span>';
          return '<span class="badge badge--' + (f.severity === 'blocking' ? 'danger' : 'warning') + '" title="' + esc(f.code) + '">' + esc(f.message ? f.message.split('.')[0] : U.reasonLabel(f.code)) + '</span>';
        }},
        { key: 'risk', label: 'Risiko', width: '118px', render: function (p) { return D.riskBadge(p.risk); } },
        { key: 'status', label: 'Status', width: '132px', render: function (p) { return D.planStatusBadge(p); } },
        { key: 'age', label: 'Umur', width: '92px', align: 'right', raw: function (p) { return new Date(p.created_at).getTime(); }, render: function (p) { return '<span class="tiny muted">' + U.rel(p.created_at) + '</span>'; } },
        { key: 'act', label: '', width: '96px', align: 'right', render: function (p) {
          return '<a class="btn btn--secondary btn--sm" href="#/review/' + encodeURIComponent(p.plan_id) + '">Tinjau</a>';
        }}
      ],
      rows: rows, pageSize: 9,
      onRowClick: function (p) { D.router.go('/review/' + p.plan_id); },
      empty: ui.empty({ icon: 'fact_check', title: 'Tidak ada yang perlu ditinjau', body: 'Semua paket kerja sudah diputuskan atau selesai dijalankan.' })
    }));
  };

  /* ---------------- Review workspace ---------------- */
  D.views.review = function (root, params) {
    var p = store.plan(params.id);
    if (!p) {
      root.innerHTML = ui.pageHead({ eyebrow: 'Tata kelola', title: 'Paket kerja tidak ditemukan' }) +
        '<div class="card">' + ui.empty({ icon: 'search_off', title: 'Paket kerja tidak ditemukan', body: 'Tautan mungkin sudah kedaluwarsa atau paket kerja sudah dihapus. Kembali ke antrean persetujuan untuk memilih paket lain.', action: '<a class="btn btn--primary" href="#/approvals">Antrean persetujuan</a>' }) + '</div>';
      return;
    }
    var acts = p.actions || [];
    var blocking = (p.findings || []).filter(function (f) { return f.severity === 'blocking'; });
    var isBlocked = p.status === 'BLOCKED' || blocking.length > 0;
    var canApprove = D.session.can('approve') && D.session.can('issue_mandate');
    var decided = p.status === 'APPROVED' || p.status === 'REJECTED' || p.status === 'EXECUTED';

    root.innerHTML =
      '<div class="breadcrumbs u-mb-3"><a href="#/approvals">Persetujuan</a><span class="sep">/</span>' +
        '<a href="#/work-packages/' + encodeURIComponent(p.plan_id) + '" class="mono">' + U.idSpan(p.plan_id) + '</a><span class="sep">/</span><span class="current">Review</span></div>' +
      '<div class="page-head"><div class="page-head__text">' +
        '<div class="row u-gap-2 u-mb-2">' + D.planStatusBadge(p) + D.riskBadge(p.risk) +
          '<span class="badge badge--outline">' + acts.length + ' tindakan</span>' +
          (isBlocked ? '<span class="badge badge--danger">Tidak dapat disetujui</span>' : '') + '</div>' +
        '<h1 class="title-narrow">' + esc(p.intent) + '</h1>' +
        '<p class="u-mt-1">Diajukan oleh <b>' + esc(p.requester || 'tidak tersedia') + '</b> · ' + esc(U.fmtDate(p.created_at)) +
          ' · spesialis ' + esc((store.specialist(p.specialist) || {}).name || 'tidak tersedia') + '</p>' +
      '</div><div class="page-head__actions">' +
        '<a class="btn btn--secondary" href="#/work-packages/' + encodeURIComponent(p.plan_id) + '"><span class="material-symbols-outlined">open_in_new</span>Detail</a>' +
      '</div></div>' +
      ui.demoBanner() +
      '<div class="grid grid--sidebar-lg">' +

        '<div class="stack">' +
          '<div class="card"><div class="card__head"><div><h2>Yang akan dijalankan</h2><p>Persetujuan mengikat pada isi persis di bawah ini</p></div>' +
            '<div class="spacer"></div><span class="mono mono--wrap tiny faint">' + U.idSpan(p.plan_hash) + '</span></div>' +
            '<div class="card__body">' +
              acts.map(function (a, i) {
                return '<div class="action-box action-box--clip' + (i === acts.length - 1 ? '' : ' u-mb-3') + '">' +
                  '<div class="row u-gap-2 action-box--head">' +
                    '<span class="badge badge--brand">' + (i + 1) + '</span>' +
                    '<span class="small strong">' + esc(a.action_type.replace(/_/g, ' ')) + '</span>' +
                    '<div class="spacer"></div>' + D.riskBadge(a.risk) +
                  '</div>' +
                  '<div class="action-box--body">' +
                    '<div class="grid grid--2 u-mb-3 u-gap-3">' +
                      '<div><div class="tiny muted">Penerima</div><div class="small strong">' + esc(a.target.display_name) + '</div>' +
                        '<div class="tiny mono muted">' + esc(a.target.masked_address) + '</div></div>' +
                      '<div><div class="tiny muted">Kanal</div><div class="small">' + esc(a.target.channel) + '</div></div>' +
                      '<div><div class="tiny muted">Jadwal</div><div class="small">' + esc(U.fmtDate(a.schedule.start_at)) + '</div>' +
                        '<div class="tiny muted">' + esc(a.schedule.timezone) + '</div></div>' +
                      '<div><div class="tiny muted">Subjek</div><div class="small">' + esc(a.content.subject) + '</div></div>' +
                    '</div>' +
                    '<div class="tiny muted u-mb-1">Isi persis</div>' +
                    '<pre class="code-block code-block--tall">' + esc(a.content.body) + '</pre>' +
                    (a.params && Object.keys(a.params).length
                      ? '<div class="tiny muted u-mb-1 u-mt-3">Parameter</div>' +
                        '<pre class="code-block">' + esc(JSON.stringify(a.params, null, 2)) + '</pre>'
                      : '') +
                  '</div></div>';
              }).join('') +
            '</div></div>' +

          '<div class="card"><div class="card__head"><div><h2>Hasil validasi</h2><p>Adversarial Reviewer dan Policy Validator</p></div></div>' +
            '<div class="card__body">' +
              ((p.findings || []).length ? p.findings.map(function (f) {
                var tone = f.severity === 'blocking' ? 'danger' : f.severity === 'warning' ? 'warning' : 'info';
                var icon = f.severity === 'blocking' ? 'block' : f.severity === 'warning' ? 'warning' : 'info';
                return '<div class="banner banner--' + tone + ' u-mb-2"><span class="material-symbols-outlined">' + icon + '</span>' +
                  '<div><b>' + esc(f.code) + '</b> <span class="badge badge--outline u-ml-1">' + esc(f.severity) + '</span><div class="u-mt-1">' + esc(f.message) + '</div></div></div>';
              }).join('') : '<div class="banner banner--success"><span class="material-symbols-outlined">check_circle</span><div>Semua pemeriksaan lulus. Tidak ada temuan.</div></div>') +
              (p.review && p.review.notes ? '<div class="tiny muted u-mt-3 lh-15"><b>Catatan reviewer:</b> ' + esc(p.review.notes) + '</div>' : '') +
            '</div></div>' +

          '<div class="card"><div class="card__head"><div><h2>Jejak audit work package ini</h2></div>' +
            '<div class="spacer"></div><a class="btn btn--ghost btn--sm" href="#/audit">Semua</a></div>' +
            '<div class="card__body"><div class="timeline">' +
              store.auditFor(p.plan_id).slice().sort(function (a, b) { return new Date(a.at) - new Date(b.at); }).map(function (e) {
                var tone = (e.type === 'policy_blocked' || e.type === 'action_blocked') ? 'is-blocked' : 'is-done';
                return '<div class="tl-item ' + tone + '"><div class="tl-dot"><span class="material-symbols-outlined">' +
                  (tone === 'is-blocked' ? 'block' : 'check') + '</span></div><div class="tl-body">' +
                  '<div class="tl-title">' + esc(e.type.replace(/_/g, ' ')) + '</div>' +
                  '<div class="tl-meta">' + esc(U.actorName(e.actor)) + ' · ' + U.fmtDate(e.at) + (e.reason_code ? ' · <b>' + esc(e.reason_code) + '</b>' : '') + '</div></div></div>';
              }).join('') +
            '</div></div></div>' +
        '</div>' +

        '<div class="stack" id="decision-col">' +
          '<div class="card" id="decision">' + decisionPanel(p, { isBlocked: isBlocked, canApprove: canApprove, decided: decided }) + '</div>' +
          ui.card({ title: 'Ringkasan', body:
            '<dl class="def-list">' +
              '<dt>Work package</dt><dd class="mono">' + U.idSpan(p.plan_id) + '</dd>' +
              '<dt>Pemohon</dt><dd>' + esc(p.requester || 'tidak tersedia') + '</dd>' +
              '<dt>Spesialis</dt><dd>' + esc((store.specialist(p.specialist) || {}).name || 'tidak tersedia') + '</dd>' +
              '<dt>Risiko</dt><dd>' + D.riskBadge(p.risk) + '</dd>' +
              '<dt>Sidik isi paket kerja</dt><dd>' + U.idSpan(p.plan_hash) + '</dd>' +
              '<dt>Mandat</dt><dd>' + (p.mandate_id ? '<span class="mono">' + U.idSpan(p.mandate_id) + '</span>' : 'belum terbit') + '</dd>' +
            '</dl>'
          }) +
          ui.card({ title: 'Kebijakan yang dievaluasi', body:
            '<div class="stack u-gap-2">' + store.policies.filter(function (x) { return x.active; }).slice(0, 5).map(function (x) {
              var violated = (p.findings || []).some(function (f) { return f.code && f.code.indexOf(x.id.split('-')[0]) > -1; });
              return '<div class="row u-gap-2"><span class="material-symbols-outlined fs-14 ' + (violated ? 'text-danger' : 'text-success') + '">' + (violated ? 'error' : 'check_circle') + '</span>' +
                '<span class="tiny ' + (violated ? 'strong' : 'muted') + '">' + U.idSpan(x.id) + ' · ' + esc(x.name) + '</span></div>';
            }).join('') + '</div>'
          }) +
        '</div>' +
      '</div>';

    bindDecision(root, p);
  };

  function decisionPanel(p, o) {
    if (o.decided) {
      return '<div class="card__body"><div class="banner banner--' + (p.status === 'REJECTED' ? 'danger' : 'success') + '">' +
        '<span class="material-symbols-outlined">' + (p.status === 'REJECTED' ? 'cancel' : 'verified') + '</span>' +
        '<div><b>' + (p.status === 'REJECTED' ? 'Work package ditolak' : 'Mandat sudah terbit') + '</b>' +
        '<div class="u-mt-1">' + (p.mandate_id ? 'Mandat ' + U.idSpan(p.mandate_id) : 'Keputusan tercatat di audit.') + '</div></div></div>' +
        '<a class="btn btn--secondary btn--block u-mt-3" href="#/work-packages/' + encodeURIComponent(p.plan_id) + '">Lihat detail</a></div>';
    }
    /* Decision context built only from fields present on this plan object.
     * Rows with no source value are omitted, never filled in. */
    var ctxActs = p.actions || [];
    var ctxTargets = [];
    ctxActs.forEach(function (a) {
      if (a.target && a.target.masked_address && ctxTargets.indexOf(a.target.masked_address) < 0) ctxTargets.push(a.target.masked_address);
    });
    var ctxSpec = p.specialist ? (store.specialist(p.specialist) || {}).name : null;
    var ctxRows = '';
    if (p.requester) ctxRows += '<dt>Peminta</dt><dd>' + esc(p.requester) + '</dd>';
    if (ctxSpec) ctxRows += '<dt>Spesialis</dt><dd>' + esc(ctxSpec) + '</dd>';
    if (p.intent) ctxRows += '<dt>Tujuan</dt><dd>' + esc(p.intent) + '</dd>';
    if (ctxTargets.length) ctxRows += '<dt>Target</dt><dd class="mono tiny">' + esc(ctxTargets.join(', ')) + '</dd>';
    if (p.risk) ctxRows += '<dt>Risiko</dt><dd>' + D.riskBadge(p.risk) + '</dd>';
    if ((p.findings || []).length) {
      ctxRows += '<dt>Temuan</dt><dd>' + p.findings.map(function (f) {
        return '<span class="badge badge--' + (f.severity === 'blocking' ? 'danger' : f.severity === 'warning' ? 'warning' : 'outline') + '">' + esc(f.code) + '</span>';
      }).join(' ') + '</dd>';
    }
    if (p.plan_hash) ctxRows += '<dt>Sidik isi paket kerja</dt><dd>' + U.idSpan(p.plan_hash) + '</dd>';
    var blockingFindings = (p.findings || []).filter(function (f) { return f.severity === 'blocking'; });
    var policyLine = '<div class="banner banner--' + (blockingFindings.length ? 'danger' : 'success') + ' u-mb-3"><span class="material-symbols-outlined">' + (blockingFindings.length ? 'block' : 'check_circle') + '</span>' +
      '<div><b>Hasil validasi Policy: ' + (blockingFindings.length ? blockingFindings.length + ' temuan memblokir' : 'lulus') + '.</b> ' +
      (blockingFindings.length ? 'Rencana ini tidak dapat disetujui dalam bentuk sekarang.' : 'Tidak ada temuan yang memblokir rencana ini.') + '</div></div>';
    var ctxBlock = ctxRows
      ? '<div class="u-mb-3"><div class="tiny muted u-mb-1">Konteks keputusan</div><dl class="def-list">' + ctxRows + '</dl></div>'
      : '';
    var ctxConsequence = '<div class="tiny muted lh-15 u-mb-3">Konsekuensi menurut data saat ini: ' +
      ctxActs.length + ' tindakan terikat keputusan ini' +
      (p.mandate_id ? ' · mandat <span class="mono">' + U.idSpan(p.mandate_id) + '</span> sudah terbit' : ' · mandat belum terbit') +
      ' · status <span class="mono">' + esc(store.displayStatus ? store.displayStatus(p) : (p.status || '')) + '</span>.</div>';

    return '<div class="card__head"><div><h2>Keputusan Anda</h2><p>Setiap keputusan tercatat atas nama Anda</p></div></div>' +
      '<div class="card__body">' +
        (o.isBlocked
          ? '<div class="banner banner--danger u-mb-3"><span class="material-symbols-outlined">block</span>' +
            '<div><b>Persetujuan dinonaktifkan.</b> Kebijakan memblokir rencana ini. Perbaiki temuan lebih dulu, atau tolak dengan alasan.</div></div>'
          : '<p class="small muted u-mb-3 lh-15">Dengan menyetujui, Anda menerbitkan mandat untuk tindakan persis di samping. Mandat terikat pada sidik rencana dan tidak dapat dipakai untuk versi lain.</p>') +
        policyLine + ctxBlock + ctxConsequence +
        '<div class="field u-mb-3"><label class="field__label" for="note">Catatan (opsional)</label>' +
          '<textarea class="textarea textarea--sm" id="note" placeholder="Alasan keputusan, konteks tambahan…"></textarea>' +
          '<div class="field__hint">Catatan tersimpan di audit trail bersama keputusan.</div></div>' +
        '<div class="stack u-gap-2">' +
          (o.canApprove
            ? '<button class="btn btn--primary btn--block" id="approve" ' + (o.isBlocked ? 'disabled aria-disabled="true"' : '') + '>' +
              '<span class="material-symbols-outlined">verified_user</span>Setujui &amp; terbitkan mandat</button>'
            : '<button class="btn btn--primary btn--block" disabled><span class="material-symbols-outlined">lock</span>Peran Anda tidak dapat menerbitkan mandat</button>') +
          '<button class="btn btn--secondary btn--block" id="revise"><span class="material-symbols-outlined">edit</span>Minta revisi</button>' +
          '<button class="btn btn--danger btn--block" id="reject"><span class="material-symbols-outlined">cancel</span>Tolak work package</button>' +
        '</div>' +
        '<div class="tiny muted u-mt-3 lh-15">Persetujuan tidak menjalankan eksekusi. Executor memvalidasi mandat secara terpisah sebelum tindakan apa pun.</div>' +
      '</div>';
  }

  function bindDecision(root, p) {
    var note = root.querySelector('#note');
    function getNote() { return note ? note.value.trim() : ''; }

    var approve = root.querySelector('#approve');
    if (approve && !approve.disabled) approve.addEventListener('click', function () {
      ui.confirm({
        title: 'Terbitkan mandat untuk paket kerja ini?',
        subtitle: 'Tindakan ini mengubah wewenang',
        confirmLabel: 'Ya, setujui & terbitkan',
        body: '<div class="banner banner--warning u-mb-3"><span class="material-symbols-outlined">warning</span>' +
          '<div>Mandat memberi wewenang eksekusi untuk <b>tindakan persis</b> yang Anda tinjau. Setelah terbit, mandat tidak dapat diubah, hanya dicabut.</div></div>' +
          '<dl class="def-list"><dt>Work package</dt><dd class="mono">' + U.idSpan(p.plan_id) + '</dd>' +
          '<dt>Tindakan</dt><dd>' + (p.actions || []).length + ' tindakan · ' + esc(p.actions[0].action_type) + '</dd>' +
          '<dt>Penerima</dt><dd>' + esc(p.actions[0].target.display_name) + ' · ' + esc(p.actions[0].target.masked_address) + '</dd>' +
          '<dt>Sidik isi paket kerja</dt><dd>' + U.idSpan(p.plan_hash) + '</dd></dl>'
      }).then(function (r) {
        if (!r || !r.ok) return;
        doApprove(p, getNote());
      });
    });

    var reject = root.querySelector('#reject');
    if (reject) reject.addEventListener('click', function () {
      ui.confirm({
        title: 'Tolak paket kerja ini?', tone: 'danger', confirmLabel: 'Tolak paket kerja',
        subtitle: 'Keputusan permanen untuk versi rencana ini',
        body: 'Penolakan tercatat di audit trail. Pemohon harus mengajukan work package baru; versi ini tidak dapat disetujui lagi.',
        extra: '<div class="field u-mt-3"><label class="field__label">Alasan penolakan <span class="req">*</span></label>' +
          '<textarea class="textarea" id="reject-reason" placeholder="Jelaskan alasan agar pemohon dapat memperbaiki."></textarea>' +
          '<div class="tiny muted u-mt-1">Alasan ini masuk ke audit trail dan dikirim ke pemohon.</div></div>',
        required: ['reject-reason']
      }).then(function (r) {
        if (!r || !r.ok) return;
        doReject(p, r.values['reject-reason']);
      });
    });

    var revise = root.querySelector('#revise');
    if (revise) revise.addEventListener('click', function () {
      ui.confirm({
        title: 'Minta revisi paket kerja ini?', confirmLabel: 'Kirim permintaan revisi',
        body: 'Work package tetap terbuka tetapi tidak dapat dieksekusi. Pemohon dan spesialis menerima catatan revisi Anda.',
        extra: '<div class="field u-mt-3"><label class="field__label">Apa yang perlu diubah? <span class="req">*</span></label>' +
          '<textarea class="textarea" id="revise-note" placeholder="Contoh: pilih penerima yang benar, atau kurangi lingkup penerima."></textarea></div>',
        required: ['revise-note']
      }).then(function (r) {
        if (!r || !r.ok) return;
        doRevise(p, r.values['revise-note']);
      });
    });
  }

  function logEvent(p, type, reason, detail) {
    store.audit.unshift({
      at: new Date().toISOString(), type: type, actor: D.session.user.name,
      plan_id: p.plan_id, mandate_id: p.mandate_id || null, action_id: null,
      reason_code: reason || null, detail: detail || null
    });
  }

  function doApprove(p, note) {
    var mandateId = 'MND-' + (1190 + Math.floor(Math.random() * 60));
    var finish = function () {
      p.status = 'APPROVED';
      p.mandate_id = mandateId;
      store.mandates.unshift({
        mandate_id: mandateId, plan_id: p.plan_id, scope: (p.actions[0].action_type) + ' · 1 penerima',
        issued_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString(),
        issued_by: D.session.user.name, status: 'active', plan_hash: p.plan_hash, uses: 0, max_uses: 1
      });
      logEvent(p, 'approval_granted', null, note || 'Disetujui manusia');
      logEvent(p, 'mandate_issued', null, 'Mandat ' + mandateId + ' terikat plan_hash');
      ui.toast('Mandat ' + mandateId + ' diterbitkan. Eksekusi belum dijalankan.', 'success', 5000);
      D.shell.refresh();
      D.router.render();
    };
    if (store.mode === 'live') {
      D.api.call('request_approval_challenge', { plan_id: p.plan_id, plan_hash: p.plan_hash })
        .then(function (ch) {
          /* Adapter REST mengembalikan approval_token utuh; pakai langsung
           * bila ada. Prompt kode hanya fallback untuk respons tanpa token. */
          var token = ch && ch.approval_token;
          if (!token) {
            var code = window.prompt('Kode persetujuan 6 digit (tercetak di terminal server) untuk ' + p.plan_id + ':', '');
            if (code === null) throw new Error('Persetujuan dibatalkan.');
            var cleaned = String(code).trim();
            if (!/^\d{6}$/.test(cleaned)) throw new Error('Kode harus 6 digit.');
            token = ch.challenge_id + '.' + cleaned;
          }
          return D.api.call('submit_approval', { plan_id: p.plan_id, plan_hash: p.plan_hash, decision: 'approve', approver_id: D.session.identityId(), approval_token: token });
        })
        .then(function (r) {
          p.mandate_id = r.mandate_id || mandateId;
          ui.toast('Mandat diterbitkan oleh server: ' + p.mandate_id, 'success');
          return store.hydrateLive().then(function () { D.shell.refresh(); D.router.render(); });
        })
        .catch(function (e) { ui.toast('Gagal menerbitkan mandat: ' + e.message, 'error'); });
      return;
    }
    finish();
  }

  function doReject(p, reason) {
    if (store.mode === 'live') {
      D.api.call('request_approval_challenge', { plan_id: p.plan_id, plan_hash: p.plan_hash }).then(function (ch) {
        var token = ch && ch.approval_token;
        if (!token) {
          var code = window.prompt('Kode persetujuan 6 digit (tercetak di terminal server):', '');
          if (code === null) throw new Error('Persetujuan dibatalkan.');
          token = ch.challenge_id + '.' + String(code).trim();
        }
        return D.api.call('submit_approval', { plan_id: p.plan_id, plan_hash: p.plan_hash, decision: 'reject', approver_id: D.session.identityId(), approval_token: token });
      })
        .then(function () { ui.toast('Work package ditolak.', 'success'); D.router.go('/approvals'); })
        .catch(function (e) { ui.toast('Gagal: ' + e.message, 'error'); });
      return;
    }
    p.status = 'REJECTED';
    p.rejected_at = new Date().toISOString();
    p.rejected_by = D.session.user.name;
    logEvent(p, 'approval_rejected', 'HUMAN_REJECT', reason);
    ui.toast('Work package ditolak. Tercatat di audit trail (demo).', 'success');
    D.shell.refresh();
    D.router.go('/approvals');
  }

  function doRevise(p, reason) {
    if (store.mode === 'live') {
      D.api.call('request_approval_challenge', { plan_id: p.plan_id, plan_hash: p.plan_hash }).then(function (ch) {
        var token = ch && ch.approval_token;
        if (!token) {
          var code = window.prompt('Kode persetujuan 6 digit (tercetak di terminal server):', '');
          if (code === null) throw new Error('Persetujuan dibatalkan.');
          token = ch.challenge_id + '.' + String(code).trim();
        }
        return D.api.call('submit_approval', { plan_id: p.plan_id, plan_hash: p.plan_hash, decision: 'revise', approver_id: D.session.identityId(), approval_token: token });
      })
        .then(function () { ui.toast('Permintaan revisi dikirim.', 'success'); })
        .catch(function (e) { ui.toast('Gagal: ' + e.message, 'error'); });
      return;
    }
    logEvent(p, 'revision_requested', 'HUMAN_REVISE', reason);
    ui.toast('Permintaan revisi dicatat di audit trail (demo).', 'success');
    D.router.render();
  }

  /* ---------------- Mandates ---------------- */
  D.views.mandates = function (root) {
    var active = store.mandates.filter(function (m) { return m.status === 'active'; });
    var expired = store.mandates.filter(function (m) { return m.status === 'expired'; });
    var revoked = store.mandates.filter(function (m) { return m.status === 'revoked'; });

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Tata kelola',
        title: 'Mandat',
        desc: 'Mandat adalah batas wewenang yang terbit setelah persetujuan manusia. Ia menyebut tindakan, penerima, dan masa berlaku, bukan niat umum.',
        actions: '<button class="btn btn--secondary" id="export"><span class="material-symbols-outlined">download</span>Ekspor</button>'
      }) +
      ui.demoBanner() +
      '<div class="grid grid--3 u-mb-4">' +
        ui.kpi({ label: 'Mandat aktif', value: active.length, icon: 'verified_user', tone: 'success', foot: '<span class="material-symbols-outlined">bolt</span>Siap dipakai sekali' }) +
        ui.kpi({ label: 'Kedaluwarsa', value: expired.length, icon: 'schedule', foot: '<span class="material-symbols-outlined">history</span>Tidak dapat dipakai ulang' }) +
        ui.kpi({ label: 'Dicabut', value: revoked.length, icon: 'undo', tone: 'danger', foot: '<span class="material-symbols-outlined">report</span>Dicabut manusia' }) +
      '</div>' +
      '<div class="grid grid--sidebar-sm">' +
        '<div class="card"><div class="card__head"><div><h2>Daftar mandat</h2><p>Setiap mandat terikat pada isi paket kerja yang disetujui. Isi yang berubah membutuhkan mandat baru.</p></div><div class="spacer"></div>' +
          '<span class="badge badge--outline">' + store.mandates.length + ' total</span></div><div id="host"></div></div>' +
        '<div class="stack rail">' +
          mandatesAttentionCard(active) +
          ui.card({ title: 'Cara mandat bekerja', body:
            '<div class="stack u-gap-2">' +
              ['Mandat menyebut tindakan persis, penerima, dan masa berlaku.',
               'Terikat pada isi paket kerja. Isi yang berubah butuh mandat baru.',
               'Sekali pakai: pemakaian tercatat dan tidak dapat diulang.',
               'Tidak dapat diubah setelah terbit, hanya dicabut.',
               'Pencabutan dan alasannya wajib tercatat di audit.'].map(function (t) {
                return '<div class="row items-start u-gap-2"><span class="material-symbols-outlined fs-15 text-brand u-mt-1">check</span><span class="small muted">' + esc(t) + '</span></div>';
              }).join('') +
            '</div>'
          }) +
        '</div>' +
      '</div>';

    /* active mandates that are close to their use limit or expiry */
    function mandatesAttentionCard(activeList) {
      var soon = activeList.filter(function (m) { return m.uses >= m.max_uses; });
      var rows = activeList.slice(0, 4);
      return ui.card({
        title: 'Mandat aktif',
        desc: 'Perlu dipantau sebelum kedaluwarsa',
        flush: true,
        body: rows.length ? rows.map(function (m) {
          var used = m.uses >= m.max_uses;
          return '<a class="row row-link u-gap-2" href="#/work-packages/' + encodeURIComponent(m.plan_id) + '">' +
            '<div class="fill minw-0">' +
              '<div class="mono tiny">' + U.idSpan(m.mandate_id) + '</div>' +
              '<div class="tiny muted truncate">' + U.idSpan(m.plan_id) + ' · ' + esc(m.scope) + '</div>' +
            '</div>' +
            (used ? '<span class="badge badge--warning">habis</span>'
                  : '<span class="tiny faint">' + m.uses + '/' + m.max_uses + '</span>') +
            '</a>';
        }).join('') : '<div class="pad-callout tiny muted">Tidak ada mandat aktif.</div>',
        foot: soon.length
          ? '<span class="tiny muted">' + soon.length + ' mandat sudah mencapai batas pakai.</span>'
          : '<span class="tiny muted">Semua mandat aktif masih punya sisa pemakaian.</span>'
      });
    }

    var host = root.querySelector('#host');
    host.appendChild(ui.table({
      columns: [
        { key: 'mandate_id', label: 'Mandat', width: '150px', render: function (m) { return U.idSpan(m.mandate_id); } },
        { key: 'plan_id', label: 'Paket kerja', width: '150px', wide: true, render: function (m) { return '<a href="#/work-packages/' + encodeURIComponent(m.plan_id) + '" class="text-brand strong">' + U.idSpan(m.plan_id) + '</a>'; } },
        { key: 'scope', label: 'Lingkup', render: function (m) { return '<span class="small">' + esc(m.scope) + '</span>'; } },
        { key: 'issued_at', label: 'Terbit', width: '148px', raw: function (m) { return m.issued_at; }, render: function (m) {
          return '<div class="tiny nowrap">' + esc(U.fmtDate(m.issued_at)) + '</div>' +
            '<div class="tiny muted nowrap">oleh ' + esc(m.issued_by) + '</div>';
        }},
        { key: 'uses', label: 'Pakai', width: '64px', align: 'right', raw: function (m) { return m.uses; }, render: function (m) {
          if (m.uses == null) return '<span class="tiny faint" title="Server tidak melaporkan pemakaian">tidak tersedia</span>';
          return '<span class="tiny">' + m.uses + '/' + m.max_uses + '</span>';
        } },
        { key: 'status', label: 'Status', width: '110px', render: function (m) { return D.mandateBadge(m.status); } }
      ],
      rows: store.mandates.slice(), pageSize: 8,
      onRowClick: function (m) { openMandate(m); },
      empty: ui.empty({ icon: 'verified_user', title: 'Belum ada mandat', body: 'Mandat terbit hanya setelah persetujuan manusia.' })
    }));

    function openMandate(m) {
      var p = store.plan(m.plan_id);
      var drawer = ui.drawer({
        eyebrow: 'Mandat', title: 'Mandat untuk paket kerja', subtitle: 'Terikat pada paket kerja ' + U.shortId(m.plan_id) + ', ' + (m.scope || ''),
        body:
          '<div class="row u-gap-2 u-mb-3">' + D.mandateBadge(m.status) +
            '<span class="badge badge--outline">' + esc(m.scope) + '</span></div>' +
          '<dl class="def-list">' +
            '<dt>Work package</dt><dd>' + U.idSpan(m.plan_id) + (p ? ' · ' + esc(p.intent) : '') + '</dd>' +
            '<dt>Diterbitkan</dt><dd>' + esc(U.fmtDate(m.issued_at)) + '</dd>' +
            '<dt>Oleh</dt><dd>' + esc(m.issued_by) + '</dd>' +
            '<dt>Berlaku s.d.</dt><dd>' + esc(m.expires_at ? U.fmtDate(m.expires_at) : 'tidak tersedia') + '</dd>' +
            '<dt>Pemakaian</dt><dd>' + (m.uses == null ? 'tidak tersedia <span class="tiny faint">(tidak dilaporkan server)</span>' : m.uses + ' dari ' + m.max_uses) + '</dd>' +
            '<dt>Sidik rencana</dt><dd class="mono tiny break-all">' + U.idSpan(m.plan_hash) + '</dd>' +
          '</dl>' +
          '<div class="divider"></div>' +
          '<div class="row justify-between u-mb-2">' +
            '<h3 class="small strong">Aksi dalam mandat</h3>' +
            '<span class="tiny faint">' + (m.status === 'active' ? 'mandat aktif' : 'mandat ' + m.status) + '</span></div>' +
          '<div id="drawer-exec">' + actionsSection(m, p) + '</div>' +
          (m.status === 'revoked' ? '<div class="banner banner--danger u-mt-3"><span class="material-symbols-outlined">undo</span><div><b>Dicabut</b> · ' + esc(U.fmtDate(m.revoked_at)) + '<div>' + esc(m.revoke_reason || '') + '</div></div></div>' : '') +
          '<div class="banner banner--info u-mt-3"><span class="material-symbols-outlined">info</span>' +
          '<div>Mandat tidak dapat diubah setelah terbit. Perubahan lingkup memerlukan work package dan persetujuan baru.</div></div>'
        ,
        footer: '<button class="btn btn--secondary" data-dismiss>Tutup</button>' +
          (m.status === 'active' && D.session.can('revoke_mandate') ? '<button class="btn btn--danger" id="drawer-revoke">Cabut mandat</button>' : '')
      });
      var rev = document.getElementById('drawer-revoke');
      if (rev) rev.addEventListener('click', function () {
        ui.confirm({
          title: 'Cabut mandat ini?', tone: 'danger', confirmLabel: 'Cabut mandat',
          subtitle: 'Tindakan ini mengubah wewenang',
          body: 'Mandat yang dicabut tidak dapat dipakai lagi. Eksekusi yang belum berjalan akan gagal validasi mandat.',
          extra: '<div class="field u-mt-3"><label class="field__label">Alasan <span class="req">*</span></label><textarea class="textarea" id="mr" placeholder="Alasan pencabutan…"></textarea></div>',
          required: ['mr']
        }).then(function (r) {
          if (!r || !r.ok) return;
          if (store.mode === 'live') {
            D.api.call('revoke_mandate', { mandate_id: m.mandate_id })
              .then(function (res) {
                m.status = (res.mandate && res.mandate.status) || 'revoked';
                m.revoked_at = new Date().toISOString();
                m.revoke_reason = r.values.mr;
                ui.toast('Mandat ' + m.mandate_id + ' dicabut di server.', 'success');
                drawer.close();
                D.router.render();
              })
              .catch(function (e) { ui.toast('Gagal mencabut mandat: ' + e.message, 'error'); });
            return;
          }
          m.status = 'revoked';
          m.revoked_at = new Date().toISOString();
          m.revoke_reason = r.values.mr;
          store.audit.unshift({ at: new Date().toISOString(), type: 'mandate_revoked', actor: D.session.user.name, plan_id: m.plan_id, mandate_id: m.mandate_id, reason_code: 'MANUAL_REVOKE', detail: m.revoke_reason });
          ui.toast('Mandat dicabut (demo). Tercatat di audit trail.', 'success');
          D.router.render();
        });
      });

      var execHost = document.getElementById('drawer-exec');
      if (execHost) execHost.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-exec]');
        if (!btn) return;
        var actionId = btn.getAttribute('data-exec');
        var action = ((p && p.actions) || []).filter(function (a) { return a.action_id === actionId; })[0];
        if (action) confirmExecute(m, action);
      });

      function executedRow(mandate, action) {
        for (var i = 0; i < store.executions.length; i++) {
          var e = store.executions[i];
          if (e.mandate_id === mandate.mandate_id && e.action_id === action.action_id && e.result === 'sent') return e;
        }
        return null;
      }

      function actionsSection(mandate, plan) {
        if (!plan || !plan.actions || !plan.actions.length) {
          return '<p class="small muted">Rencana untuk mandat ini tidak dimuat, jadi daftar aksi tidak tersedia. ' +
            'Buka <a href="#/work-packages/' + encodeURIComponent(mandate.plan_id) + '">work package</a> untuk detailnya.</p>';
        }
        return plan.actions.map(function (a) {
          var done = executedRow(mandate, a);
          var canRun = mandate.status === 'active' && D.session.can('execute');
          var right = done
            ? '<span class="badge badge--success">Dijalankan</span>'
            : (canRun
              ? '<button class="btn btn--secondary btn--sm" data-exec="' + esc(a.action_id) + '">Jalankan</button>'
              : '<span class="badge badge--outline">' + (mandate.status === 'active' ? 'Tanpa izin' : 'Tidak aktif') + '</span>');
          return '<div class="row row--border-b justify-between u-gap-3 u-py-2">' +
            '<div class="minw-0"><div class="small strong mono">' + U.idSpan(a.action_id) + ' · ' + esc(a.action_type) + '</div>' +
              '<div class="tiny muted">ke ' + esc(a.target.display_name) + ' · ' + esc(a.target.masked_address) + '</div></div>' +
            '<div class="shrink-0">' + right + '</div></div>';
        }).join('');
      }

      function confirmExecute(mandate, action) {
        var prior = executedRow(mandate, action);
        if (prior) {
          ui.toast('Aksi ini sudah dijalankan' +
            (prior.execution_id ? ' (' + prior.execution_id + ')' : '') + '.', 'info');
          return;
        }
        var demo = store.mode !== 'live';
        ui.confirm({
          title: 'Jalankan tindakan ini?',
          confirmLabel: 'Jalankan aksi',
          subtitle: 'Memakai mandat ' + U.shortId(mandate.mandate_id),
          body: 'Aksi <b>' + esc(action.action_type) + '</b> ke <b>' + esc(action.target.display_name) + '</b> ' +
            '(' + esc(action.target.masked_address) + ') akan dijalankan oleh executor setelah mandat divalidasi ulang.<br><br>' +
            (demo
              ? '<span class="badge badge--warning">Mode demo</span> Tidak ada panggilan server. Hasilnya hanya dicatat di sesi ini.'
              : '<span class="badge badge--outline">Adapter mock</span> Executor saat ini memakai adapter mock: pesan dicatat dengan ID bukti, tetapi tidak dikirim ke layanan eksternal.'),
          extra: '<div class="tiny muted u-mt-3">Eksekusi yang sama tidak dapat diulang, idempotensi dijaga oleh pasangan mandat + aksi.</div>'
        }).then(function (r) {
          if (!r || !r.ok) return;
          runExecute(mandate, action);
        });
      }

      function runExecute(mandate, action) {
        var key = mandate.mandate_id + ':' + action.action_id;
        if (store.mode === 'live') {
          D.api.call('execute_action', { mandate_id: mandate.mandate_id, action_id: action.action_id, execution_key: key })
            .then(function (res) { recordExecution(mandate, action, res, false); })
            .catch(function (e) { ui.toast('Eksekusi ditolak: ' + e.message, 'error', 6000); });
          return;
        }
        recordExecution(mandate, action, {
          execution_id: 'EX-' + (5700 + store.executions.length),
          result: 'sent',
          reason_code: null,
          executed_at: new Date().toISOString(),
          evidence: { mock_message_id: 'mock_' + Date.now().toString(36) }
        }, true);
      }

      function recordExecution(mandate, action, res, simulated) {
        var result = res.result || 'failed';
        var ev = res.evidence || {};
        var evidenceId = ev.mock_message_id || ev.mock_event_id || ev.mock_task_id || '';
        var at = res.executed_at || new Date().toISOString();

        store.executions.unshift({
          /* Never invent an identifier. If the executor did not return one, the
           * row has no execution_id and says so; a made-up id would be
           * indistinguishable from a real one later. */
          execution_id: res.execution_id || null,
          source: res.execution_id ? 'execution' : 'local',
          plan_id: mandate.plan_id, action_id: action.action_id,
          mandate_id: mandate.mandate_id, at: at, result: result,
          adapter: simulated ? 'demo' : 'mcp',
          detail: evidenceId || res.reason_code || 'tidak tersedia', duration_ms: 0
        });
        store.audit.unshift({
          at: at, type: result === 'sent' ? 'action_executed' : 'action_blocked',
          actor: D.session.user.name, plan_id: mandate.plan_id, mandate_id: mandate.mandate_id,
          action_id: action.action_id, reason_code: res.reason_code || null,
          detail: evidenceId || res.reason_code || null
        });

        if (result === 'sent') {
          ui.toast('Aksi ' + action.action_id + ' dijalankan' +
            (simulated ? ' (demo, tidak ada pengiriman nyata)' : ' · bukti ' + evidenceId), 'success', 5200);
        } else {
          ui.toast('Aksi diblokir: ' + (res.reason_code || 'tanpa alasan dari server'), 'danger', 7000);
        }

        drawer.close();
        D.router.render();
        openMandate(mandate);
      }
    }

    root.querySelector('#export').addEventListener('click', function () {
      var rows = [['Mandat', 'Work package', 'Lingkup', 'Diterbitkan oleh', 'Terbit', 'Berlaku s.d.', 'Status']];
      store.mandates.forEach(function (m) { rows.push([m.mandate_id, m.plan_id, m.scope, m.issued_by, m.issued_at, m.expires_at || '', m.status]); });
      U.download('dextra-mandat.csv', U.csv(rows));
      ui.toast('Ekspor mandat dibuat.', 'success');
    });

    /* deep link: ?mandate=MND-1234#/mandates opens that mandate, then clears the param
       so a later visit to /mandates does not reopen it. */
    var deep = U.qs('mandate', null);
    if (deep) {
      try {
        var url = new URL(location.href);
        url.searchParams.delete('mandate');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch (e) { /* older browser: the param simply stays */ }
      var target = store.mandates.filter(function (x) { return x.mandate_id === deep; })[0];
      if (target) openMandate(target);
      else ui.toast('Mandat ' + deep + ' tidak ditemukan pada data saat ini.', 'warning');
    }
  };

  /* ---------------- Audit Trail ---------------- */
  D.views.audit = function (root) {
    var filter = { q: '', type: 'all' };
    var types = [];
    store.audit.forEach(function (e) { if (types.indexOf(e.type) < 0) types.push(e.type); });

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Tata kelola',
        title: 'Audit',
        desc: 'Catatan permanen dari setiap permintaan, pemeriksaan, keputusan, dan eksekusi. Catatan tidak dapat diubah atau dihapus, itu disengaja.',
        actions: '<button class="btn btn--secondary" id="export"><span class="material-symbols-outlined">download</span>Ekspor JSONL</button>' +
          '<a class="btn btn--secondary" href="#/execution"><span class="material-symbols-outlined">play_circle</span>Eksekusi</a>'
      }) +
      ui.demoBanner() +
      '<div class="card"><div class="card__head flex-wrap u-gap-2">' +
        '<div class="input-wrap search-grow"><span class="material-symbols-outlined">search</span>' +
          '<input class="input input--icon" id="q" placeholder="Cari pekerja, paket kerja, atau alasan…"></div>' +
        ui.select('type', [{ value: 'all', label: 'Semua jenis catatan' }].concat(types.sort().map(function (t) { return { value: t, label: U.eventLabel(t) }; })), 'all', 'class="select-sm"') +
        '<div class="spacer"></div>' +
        '<span class="badge badge--outline"><span class="material-symbols-outlined fs-13">lock</span>Tidak dapat diubah</span>' +
      '</div><div id="host"></div></div>';

    var host = root.querySelector('#host');
    function rows() {
      return store.audit.filter(function (e) {
        if (filter.type !== 'all' && e.type !== filter.type) return false;
        if (filter.q) {
          var hay = [e.type, e.actor, e.plan_id, e.mandate_id, e.reason_code, U.detailText(e.detail)].join(' ').toLowerCase();
          if (hay.indexOf(filter.q.toLowerCase()) < 0) return false;
        }
        return true;
      }).slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    }
    function paint() {
      host.innerHTML = '';
      host.appendChild(ui.table({
        columns: [
          { key: 'at', label: 'Waktu', width: '160px', render: function (e) { return '<span class="tiny muted">' + U.fmtDate(e.at) + '</span>'; } },
          { key: 'type', label: 'Keputusan', width: '190px', render: function (e) {
            var tone = /block|reject|revoke|fail|error|denied/.test(e.type) ? 'danger'
              : /execut|granted|issued|success|sent/.test(e.type) ? 'success'
              : /revision/.test(e.type) ? 'warning' : '';
            return '<span class="badge badge--' + tone + '" title="' + esc(e.type) + '">' + esc(U.eventLabel(e.type)) + '</span>';
          }},
          { key: 'actor', label: 'Aktor', width: '170px', render: function (e) { return '<span class="small">' + esc(U.actorName(e.actor)) + '</span>'; } },
          { key: 'plan_id', label: 'Sumber daya', width: '150px', render: function (e) {
            var s = e.plan_id || e.mandate_id || 'tidak tersedia';
            return U.idSpan(s);
          }},
          { key: 'reason_code', label: 'Alasan', width: '190px', render: function (e) {
            return e.reason_code ? '<span class="badge badge--danger" title="Kode: ' + esc(e.reason_code) + '">' + esc(U.reasonLabel(e.reason_code)) + '</span>' : '<span class="faint tiny">tidak tersedia</span>';
          }},
          { key: 'detail', label: 'Detail', render: function (e) { return '<span class="tiny muted truncate cell-truncate-block">' + esc(U.detailText(e.detail) || 'tidak tersedia') + '</span>'; } }
        ],
        rows: rows(), pageSize: 12,
        onRowClick: function (e) {
          ui.drawer({
            eyebrow: 'Catatan audit', title: U.eventLabel(e.type), subtitle: U.fmtDate(e.at),
            body: '<dl class="def-list">' +
              '<dt>Pelaku</dt><dd>' + esc(U.actorName(e.actor)) + '</dd>' +
              '<dt>Paket kerja</dt><dd>' + U.idSpan(e.plan_id || 'tidak tersedia') + '</dd>' +
              '<dt>Mandat</dt><dd>' + U.idSpan(e.mandate_id || 'tidak tersedia') + '</dd>' +
              '<dt>Tindakan</dt><dd>' + U.idSpan(e.action_id || 'tidak tersedia') + '</dd>' +
              '<dt>Alasan</dt><dd>' + (e.reason_code ? '<span class="badge badge--danger" title="Kode: ' + esc(e.reason_code) + '">' + esc(U.reasonLabel(e.reason_code)) + '</span>' : 'tidak tersedia') + '</dd>' +
              '<dt>Detail</dt><dd>' + esc(U.detailText(e.detail) || 'tidak tersedia') + '</dd>' +
              '<dt>Waktu</dt><dd class="mono tiny">' + esc(e.at) + '</dd>' +
            '</dl><div class="banner banner--info u-mt-3"><span class="material-symbols-outlined">lock</span>' +
            '<div>Event audit tidak dapat diubah atau dihapus. Koreksi dilakukan dengan menambahkan event baru.</div></div>',
            footer: '<button class="btn btn--secondary" data-dismiss>Tutup</button>'
          });
        },
        empty: ui.empty({ icon: 'search_off', title: 'Tidak ada catatan audit yang cocok', body: 'Ubah kata kunci pencarian atau jenis catatan, lalu coba lagi.' })
      }));
    }
    root.querySelector('#q').addEventListener('input', U.debounce(function (e) { filter.q = e.target.value; paint(); }, 180));
    root.querySelector('#type').addEventListener('change', function (e) { filter.type = e.target.value; paint(); });
    root.querySelector('#export').addEventListener('click', function () {
      U.download('dextra-audit.jsonl', store.audit.map(function (e) { return JSON.stringify(e); }).join('\n'), 'application/x-ndjson');
      ui.toast('Catatan audit berhasil diunduh.', 'success');
    });
    paint();
  };

  /* ---------------- Policies ---------------- */
  D.views.policies = function (root) {
    var canEdit = D.session.can('edit_policy');
    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Tata kelola',
        title: 'Kebijakan',
        desc: 'Aturan yang diperiksa sebelum paket kerja sampai ke manusia. Setiap pemblokiran dapat ditelusuri ke satu aturan dan satu alasan.',
        actions: (canEdit ? (store.mode === 'live'
          ? '<button class="btn btn--primary" id="new-policy" disabled aria-disabled="true" title="Backend belum menyediakan POST /policies"><span class="material-symbols-outlined">add</span>Kebijakan baru · Belum tersedia di API</button>'
          : '<button class="btn btn--primary" id="new-policy"><span class="material-symbols-outlined">add</span>Kebijakan baru</button>') : '') +
          '<a class="btn btn--secondary" href="#/audit"><span class="material-symbols-outlined">receipt_long</span>Audit</a>'
      }) +
      (canEdit ? '' : '<div class="banner banner--info u-mb-4"><span class="material-symbols-outlined">lock</span>' +
        '<div>Peran <b>' + esc(D.session.roleLabel()) + '</b> dapat melihat kebijakan tetapi tidak dapat mengubahnya. Perubahan memerlukan peran Governance Lead.</div></div>') +
      ui.demoBanner() +
      '<div class="gov-flow" aria-label="Hubungan Policy, Persetujuan, Mandat, Eksekusi, dan Audit">' +
        ['Rencana', 'Validasi Policy', 'Persetujuan manusia', 'Mandat', 'Eksekusi', 'Audit'].map(function (step, i, arr) {
          return '<span class="gov-flow__step">' + esc(step) + '</span>' + (i < arr.length - 1 ? '<span class="material-symbols-outlined gov-flow__arrow" aria-hidden="true">arrow_forward</span>' : '');
        }).join('') +
      '</div>' +
      '<div class="grid grid--sidebar-sm">' +
        '<div class="card"><div class="card__head"><div><h2>Aturan aktif</h2><p>' +
          store.policies.filter(function (p) { return p.active; }).length + ' aktif dari ' + store.policies.length + ' aturan</p></div>' +
          '<div class="spacer"></div><span class="badge badge--outline">Deterministik</span></div>' +
          '<div class="card__body card__body--flush">' +
            store.policies.map(function (p, i) {
              var tone = p.severity === 'blocking' ? 'danger' : 'warning';
              return '<div class="policy-row cursor-pointer u-px-4 u-py-3" data-policy="' + esc(p.id) + '">' +
                '<div class="row u-gap-3 items-start">' +
                  '<span class="policy-ic policy-ic--' + tone + '">' +
                    '<span class="material-symbols-outlined fs-16">' + (p.severity === 'blocking' ? 'block' : 'warning') + '</span></span>' +
                  '<div class="fill minw-0">' +
                    '<div class="row u-gap-2 u-mb-1"><span class="mono tiny faint">' + U.idSpan(p.id) + '</span>' +
                      '<span class="small strong">' + esc(p.name) + '</span>' +
                      (p.active ? '<span class="badge badge--success">aktif</span>' : '<span class="badge badge--outline">nonaktif</span>') + '</div>' +
                    '<div class="tiny muted lh-145">' + esc(p.desc) + '</div>' +
                    '<div class="row u-gap-3 u-mt-1"><span class="tiny faint">' + esc(p.category) + '</span>' +
                      '<span class="tiny faint">' + esc(p.scope) + '</span>' +
                      '<span class="tiny faint">diperbarui ' + U.rel(p.updated) + '</span></div>' +
                  '</div>' +
                  '<label class="switch" onclick="event.stopPropagation()"><input type="checkbox" ' + (p.active ? 'checked' : '') +
                    (canEdit ? '' : ' disabled') + ' data-toggle="' + esc(p.id) + '"><span class="switch__track"></span></label>' +
                '</div></div>';
            }).join('') +
          '</div></div>' +
        '<div class="stack">' +
          ui.card({ title: 'Distribusi keparahan', body:
            '<div class="stack u-gap-3">' +
              '<div class="bar-row"><span class="bar-row__label">Blocking</span><span class="bar-row__track"><i class="bar-row__fill bar-row__fill--danger" style="width:' +
                Math.round(store.policies.filter(function (p) { return p.severity === 'blocking'; }).length / store.policies.length * 100) + '%"></i></span>' +
                '<span class="bar-row__val">' + store.policies.filter(function (p) { return p.severity === 'blocking'; }).length + '</span></div>' +
              '<div class="bar-row"><span class="bar-row__label">Warning</span><span class="bar-row__track"><i class="bar-row__fill bar-row__fill--warning" style="width:' +
                Math.round(store.policies.filter(function (p) { return p.severity === 'warning'; }).length / store.policies.length * 100) + '%"></i></span>' +
                '<span class="bar-row__val">' + store.policies.filter(function (p) { return p.severity === 'warning'; }).length + '</span></div>' +
            '</div>'
          }) +
          ui.card({ title: 'Blokir terbaru', desc: 'Reason code yang muncul di audit', body:
            (function () {
              var counts = {};
              store.audit.forEach(function (e) { if (e.reason_code && /policy|block/i.test(e.type)) counts[e.reason_code] = (counts[e.reason_code] || 0) + 1; });
              var keys = Object.keys(counts);
              return keys.length ? keys.map(function (k) {
                return '<div class="row u-py-1"><span class="badge badge--danger">' + esc(k) + '</span><span class="spacer"></span><span class="tiny muted">' + counts[k] + '×</span></div>';
              }).join('') : '<p class="tiny muted">Belum ada blokir tercatat.</p>';
            })()
          }) +
          ui.card({ title: 'Catatan', body:
            '<p class="small muted lh-16">Policy Validator adalah mesin aturan deterministik, bukan agen AI. Untuk masukan yang sama ia selalu memberi hasil yang sama, sehingga boleh memblokir tanpa persetujuan manusia.</p>'
          }) +
        '</div>' +
      '</div>';

    root.querySelectorAll('[data-policy]').forEach(function (row) {
      row.addEventListener('click', function () {
        var p = store.policies.filter(function (x) { return x.id === row.getAttribute('data-policy'); })[0];
        var blocks = store.audit.filter(function (e) { return e.reason_code === p.id || U.detailText(e.detail).indexOf(p.id) > -1; });
        ui.drawer({
          eyebrow: 'Kebijakan', title: p.name, subtitle: p.category + ' · ' + U.shortId(p.id),
          body:
            '<div class="row u-gap-2 u-mb-3">' +
              '<span class="badge badge--' + (p.severity === 'blocking' ? 'danger' : 'warning') + '">' + esc(p.severity) + '</span>' +
              (p.active ? '<span class="badge badge--success">aktif</span>' : '<span class="badge badge--outline">nonaktif</span>') +
            '</div>' +
            '<p class="small lh-16 text-2">' + esc(p.desc) + '</p>' +
            '<div class="divider"></div>' +
            '<dl class="def-list">' +
              '<dt>Cakupan</dt><dd>' + esc(p.scope) + '</dd>' +
              '<dt>Keparahan</dt><dd>' + esc(p.severity) + '</dd>' +
              '<dt>Diperbarui</dt><dd>' + esc(U.fmtDate(p.updated)) + '</dd>' +
              '<dt>Oleh</dt><dd>' + esc(p.by) + '</dd>' +
            '</dl>' +
            '<div class="divider"></div>' +
            '<h3 class="u-mb-2">Blokir terkait</h3>' +
            (blocks.length ? blocks.slice(0, 4).map(function (e) {
              return '<div class="row row--border-b u-py-2"><div class="fill minw-0">' +
                '<div class="tiny mono faint">' + U.idSpan(e.plan_id || 'tidak tersedia') + '</div><div class="tiny muted">' + esc(U.detailText(e.detail) || e.reason_code || 'tidak tersedia') + '</div></div>' +
                '<span class="tiny faint">' + U.rel(e.at) + '</span></div>';
            }).join('') : '<p class="tiny muted">Belum ada blokir tercatat untuk aturan ini.</p>')
          ,
          footer: '<button class="btn btn--secondary" data-dismiss>Tutup</button>' +
            (canEdit ? '<button class="btn btn--primary" id="edit-policy">Ubah kebijakan</button>' : '')
        });
        var edit = document.getElementById('edit-policy');
        if (edit) edit.addEventListener('click', function () {
          /* Editor wired to backend PATCH /policies/{slug} (PolicyUpdate:
           * title, scope, is_active, rules_json, change_note). Live rows carry
           * slug+rules_json from core.js mapping; demo rows edit locally and
           * are labeled (demo). rules_json is sent only when changed, because
           * any non-null value creates a new PolicyVersion server-side. */
          var slug = p.slug || p.id;
          var rulesNow = p.rules_json || '';
          ui.modal({
            title: 'Ubah kebijakan · ' + p.name,
            subtitle: store.mode === 'live' ? 'Perubahan disimpan lewat PATCH /api/v1/policies/' + slug : 'Mode demo, perubahan hanya lokal',
            body:
              ui.field({ id: 'pe-title', label: 'Judul', required: true, control: '<input class="input" id="pe-title" value="' + esc(p.title || p.name) + '">' }) +
              ui.field({ id: 'pe-scope', label: 'Cakupan', required: true, control: '<input class="input" id="pe-scope" value="' + esc(p.scope || '') + '">' }) +
              ui.field({ id: 'pe-active', label: 'Status', control: ui.select('pe-active', [{ value: 'true', label: 'Aktif' }, { value: 'false', label: 'Nonaktif' }], p.active ? 'true' : 'false') }) +
              ui.field({ id: 'pe-rules', label: 'Aturan (rules_json)', hint: 'JSON. Kosongkan bila versi aturan tidak diubah; perubahan membuat PolicyVersion baru.', control: '<textarea class="textarea policy-editor__rules" id="pe-rules" rows="6">' + esc(rulesNow) + '</textarea>' }) +
              ui.field({ id: 'pe-note', label: 'Catatan perubahan', control: '<input class="input" id="pe-note" placeholder="Alasan perubahan (tersimpan di versi baru)">' }),
            footer: '<button class="btn btn--secondary" data-dismiss>Batal</button><button class="btn btn--primary" id="pe-save">Simpan</button>',
            onMount: function (node, ov) {
              node.querySelector('#pe-save').addEventListener('click', function () {
                var title = node.querySelector('#pe-title').value.trim();
                var scope = node.querySelector('#pe-scope').value.trim();
                var active = node.querySelector('#pe-active').value === 'true';
                var rules = node.querySelector('#pe-rules').value;
                var note = node.querySelector('#pe-note').value.trim();
                if (!title || !scope) { ui.toast('Judul dan cakupan wajib diisi.', 'warning'); return; }
                var payload = { title: title, scope: scope, is_active: active, change_note: note };
                if (rules !== rulesNow) {
                  if (rules.trim()) { try { JSON.parse(rules); } catch (e) { ui.toast('rules_json bukan JSON valid: ' + e.message, 'warning'); return; } }
                  payload.rules_json = rules;
                }
                if (store.mode !== 'live') {
                  p.name = title; p.title = title; p.scope = scope; p.active = active; p.is_active = active;
                  if (payload.rules_json !== undefined) {
                    p.rules_json = rules;
                    try { var r = JSON.parse(rules || '{}'); p.desc = r.desc || r.description || p.desc || ''; p.category = r.category || p.category || ''; if (r.severity === 'blocking' || r.severity === 'warning') p.severity = r.severity; } catch (e) {}
                  }
                  p.updated = new Date().toISOString(); p.by = D.session.user.name;
                  ov.close(); ui.toast('Kebijakan "' + p.name + '" diperbarui (demo).', 'success'); D.router.render(); return;
                }
                if (!p.slug) { ui.toast('Slug kebijakan tidak tersedia dari API; perubahan tidak dikirim.', 'warning'); return; }
                var btn = node.querySelector('#pe-save'); btn.disabled = true;
                D.api.rest('PATCH', '/api/v1/policies/' + encodeURIComponent(p.slug), payload).then(function (r) {
                  p.title = r.title || title; p.name = p.title; p.scope = r.scope || scope;
                  p.is_active = r.is_active; p.active = r.is_active !== false;
                  if (payload.rules_json !== undefined) p.rules_json = payload.rules_json;
                  ov.close(); D.router.render();
                }).catch(function (err) {
                  btn.disabled = false;
                  ui.toast('Simpan kebijakan gagal: ' + ((err && err.message) || 'network') + (err && err.status ? ' (HTTP ' + err.status + ')' : ''), 'warning', 4600);
                });
              });
            }
          });
        });
      });
    });

    root.querySelectorAll('[data-toggle]').forEach(function (input) {
      input.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = input.getAttribute('data-toggle');
        var p = store.policies.filter(function (x) { return x.id === id; })[0];
        var next = input.checked;
        if (!canEdit) { input.checked = !next; ui.toast('Peran Anda tidak dapat mengubah kebijakan.', 'warning'); return; }
        ui.confirm({
          title: (next ? 'Aktifkan ' : 'Nonaktifkan ') + id + '?',
          subtitle: 'Perubahan berlaku untuk seluruh organisasi',
          tone: next ? 'primary' : 'danger',
          confirmLabel: next ? 'Aktifkan' : 'Nonaktifkan',
          body: 'Perubahan kebijakan memengaruhi validasi semua work package berikutnya. Setiap perubahan dicatat di audit trail.<br><br><b>' + esc(p.name) + '</b><br><span class="muted">' + esc(p.desc) + '</span>'
        }).then(function (r) {
          if (!r || !r.ok) { input.checked = !next; return; }
          if (store.mode === 'live') {
            if (!p.slug) { input.checked = !next; ui.toast('Slug kebijakan tidak tersedia dari API; perubahan tidak dikirim.', 'warning'); return; }
            input.disabled = true;
            D.api.rest('PATCH', '/api/v1/policies/' + encodeURIComponent(p.slug), { is_active: next, change_note: '' }).then(function (r) {
              p.is_active = r.is_active; p.active = r.is_active !== false;
              D.router.render();
            }).catch(function (err) {
              input.disabled = false; input.checked = !next;
              ui.toast('Perubahan kebijakan gagal: ' + ((err && err.message) || 'network') + (err && err.status ? ' (HTTP ' + err.status + ')' : ''), 'warning', 4600);
            });
            return;
          }
          p.active = next;
          p.updated = new Date().toISOString();
          p.by = D.session.user.name;
          store.audit.unshift({ at: new Date().toISOString(), type: 'policy_updated', actor: D.session.user.name, plan_id: null, mandate_id: null, reason_code: null, detail: id + (next ? ' diaktifkan' : ' dinonaktifkan') });
          ui.toast(id + (next ? ' diaktifkan' : ' dinonaktifkan') + ' (demo). Tercatat di audit.', 'success');
          D.router.render();
        });
      });
    });

    var np = root.querySelector('#new-policy');
    if (np && store.mode !== 'live') np.addEventListener('click', function () {
      ui.toast('Pembuatan kebijakan baru memerlukan backend tata kelola. Belum tersedia di prototipe (demo).', 'warning', 4600);
    });
  };
})();
