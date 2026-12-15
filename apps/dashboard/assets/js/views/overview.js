/* View - Overview dashboard: Hybrid Enterprise Command Center.
   Hierarchy: mode status, real KPIs, human attention, recent agent activity,
   execution overview, work packages, quick actions, system health, workforce.
   Every number comes from the store. Where the store records no field, the
   card says "Tidak tersedia" instead of inventing a value. */
(function () {
  'use strict';
  var D = window.DEXTRA, U = D.util, ui = D.ui, esc = U.esc;
  var store = D.store, session = D.session;

  function daysBack(n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      out.push(d);
    }
    return out;
  }
  function sameDay(iso, d) {
    if (!iso) return false;
    var x = new Date(iso);
    return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
  }
  function series(type, days) {
    var audit = Array.isArray(store.audit) ? store.audit : [];
    return days.map(function (d) {
      return audit.filter(function (e) { return e.type === type && sameDay(e.at, d); }).length;
    });
  }

  /* Data v1 terbaca di mode demo (data contoh store) dan di kedua transport
     live (REST maupun MCP). Hanya live dengan transport lain yang tidak
     dikenal yang membuat KPI v1 tampil "Tidak tersedia", bukan nol. */
  function v1Readable() {
    return store.mode !== 'live' || store.transport === 'rest' || store.transport === 'mcp';
  }

  function modeText() {
    if (D.authRejected) return 'Mode live gagal: token ditolak server. Masuk kembali untuk data nyata.';
    if (store.mode === 'demo') return 'Mode demo. Semua angka di layar ini adalah data contoh, bukan keadaan nyata.';
    if (store.transport === 'rest') return 'Mode live via REST API. Angka dibaca dari store. Modul berlabel DEMO tetap memakai data contoh di halamannya.';
    if (store.transport === 'mcp') return 'Mode live via gateway MCP lokal. Angka dibaca dari store. Modul berlabel DEMO tetap memakai data contoh di halamannya.';
    return 'Mode live sebagian: sesi API aktif, gateway MCP belum terhubung. Data v1 tidak terbaca.';
  }

  function kpis() {
    var c = store.counts();
    var readable = v1Readable();
    var days = daysBack(7);
    var apprSeries = readable ? series('approval_granted', days) : null;

    /* Roster hanya nyata di live. Di demo store memuat fixture roster, tetapi
       kartu workforce yang ada sudah menetapkan roster demo tidak ditampilkan
       seolah roster server, jadi KPI mengikuti aturan yang sama. Store juga
       tidak melaporkan status aktif per agen, jadi nilai ini adalah jumlah
       agen terdaftar di roster, bukan klaim status per agen. */
    var roster = (store.mode === 'live' && Array.isArray(store.specialists)) ? store.specialists : [];
    var agentsOk = readable && store.mode === 'live' && roster.length > 0;

    /* Kontrak plan tidak punya status atau field "running". Hitung hanya bila
       store benar-benar membawa penanda itu pada plan mana pun. */
    var plans = Array.isArray(store.plans) ? store.plans : [];
    var hasRunning = plans.some(function (p) { return p.status === 'RUNNING' || p.running === true; });
    var runningCount = plans.filter(function (p) { return p.status === 'RUNNING' || p.running === true; }).length;

    var mandatesActive = (Array.isArray(store.mandates) ? store.mandates : []).filter(function (m) { return m.status === 'active'; }).length;

    return '<div class="grid grid--4">' +
      ui.kpi({
        label: 'Active Agents', value: agentsOk ? roster.length : 'Tidak tersedia', icon: 'groups', tone: 'accent',
        foot: agentsOk
          ? '<span class="material-symbols-outlined">info</span> Agen terdaftar di roster server. Status aktif per agen tidak dilaporkan store.'
          : '<span class="material-symbols-outlined">info</span> Roster dibaca dari server. ' + (store.mode === 'live' ? 'Server belum mengembalikan roster.' : 'Mode demo tidak menampilkan roster contoh.') + ' <a href="#/workforce">Buka Workforce</a>'
      }) +
      ui.kpi({
        label: 'Running Tasks', value: (readable && hasRunning) ? runningCount : 'Tidak tersedia', icon: 'play_circle', tone: 'accent',
        foot: (readable && hasRunning)
          ? '<span class="material-symbols-outlined">schedule</span> Work package berstatus berjalan di store.'
          : '<span class="material-symbols-outlined">info</span> Store tidak mencatat status berjalan untuk work package. <a href="#/board">Lihat posisi tiap item di Task Board</a>'
      }) +
      ui.kpi({
        label: 'Pending Approvals', value: readable ? c.awaiting : 'Tidak tersedia', icon: 'pending_actions', tone: 'warn',
        foot: readable
          ? '<span class="material-symbols-outlined">person</span>Butuh keputusan manusia'
          : '<span class="material-symbols-outlined">link_off</span>Gateway MCP belum terhubung, angka ini tidak terbaca.',
        spark: apprSeries ? ui.spark(apprSeries, 'var(--warning-600)') : ''
      }) +
      ui.kpi({
        label: 'Active Mandates', value: readable ? mandatesActive : 'Tidak tersedia', icon: 'verified_user', tone: 'success',
        foot: readable
          ? '<span class="material-symbols-outlined">shield</span>Terikat plan_hash, satu kali pakai'
          : '<span class="material-symbols-outlined">link_off</span>Gateway MCP belum terhubung, mandat tidak terbaca.'
      }) +
      '</div>';
  }

  function attentionCard() {
    var readable = v1Readable();
    var body;
    if (!readable) {
      body = ui.empty({
        icon: 'link_off', title: 'Persetujuan tidak dapat dibaca',
        body: 'Sesi API aktif, tetapi gateway MCP belum menerima token ops, jadi daftar persetujuan dari server tidak terbaca. Langkah berikut: pasang token ops di halaman masuk, lalu muat ulang.'
      }) + '<div class="card__foot" style="border-top:0"><a class="btn btn--primary btn--block" href="#/login"><span class="material-symbols-outlined">login</span>Ke halaman masuk</a></div>';
      return ui.card({
        title: 'Human Attention Required', desc: 'Keputusan manusia yang menunggu dari store',
        actions: '<span class="badge badge--outline">Tidak terbaca</span>',
        flush: true, body: body
      });
    }

    var awaiting = (typeof store.awaitingDecision === 'function')
      ? store.awaitingDecision()
      : store.plans.filter(function (p) { return p.status === 'READY' || p.status === 'NEEDS_REVIEW'; });
    var blocked = store.plans.filter(function (p) { return p.status === 'BLOCKED' && !p.approved && !p.executed; });
    var items = awaiting.slice(0, 6).map(function (p) { return { p: p, kind: 'approval' }; })
      .concat(blocked.slice(0, Math.max(0, 6 - awaiting.length)).map(function (p) { return { p: p, kind: 'blocked' }; }));

    if (!items.length) {
      body = ui.empty({
        icon: 'done_all', title: 'Tidak ada yang menunggu keputusan',
        body: 'Tidak ada work package berstatus READY atau NEEDS_REVIEW yang belum disetujui, dan tidak ada yang diblokir. Langkah berikut: buat permintaan baru bila ada pekerjaan baru.'
      }) + '<div class="card__foot" style="border-top:0"><a class="btn btn--secondary btn--block" href="#/assistant"><span class="material-symbols-outlined">add</span>Buat permintaan</a></div>';
    } else {
      body = items.map(function (it) {
        var p = it.p;
        var f = (p.findings || []).filter(function (x) { return x.severity === 'blocking'; })[0];
        var sub = it.kind === 'blocked'
          ? esc(f ? f.message : 'Diblokir kebijakan.')
          : esc(p.intent || '-') + ' · ' + esc(U.rel(p.created_at));
        return '<a class="plan-row" href="#/approvals" style="display:block;padding:12px 16px;border-bottom:1px solid var(--border)" aria-label="Tinjau persetujuan ' + esc(p.plan_id) + ' di Approval Inbox">' +
          '<div class="row items-start u-gap-3">' +
            '<div class="fill minw-0">' +
              '<div class="row u-gap-2 u-mb-1"><span class="mono faint fs-105">' + esc(p.plan_id) + '</span>' +
                (it.kind === 'blocked' ? '<span class="badge badge--danger">Diblokir</span>' : D.planStatusBadge(p)) +
              '</div>' +
              '<div class="tiny muted lh-145">' + sub + '</div>' +
            '</div>' +
            '<span class="tiny strong nowrap">Approval Inbox</span>' +
            '<span class="material-symbols-outlined text-faint u-mt-1 fs-17">chevron_right</span>' +
          '</div></a>';
      }).join('');
    }

    return ui.card({
      title: 'Human Attention Required',
      desc: awaiting.length + ' menunggu keputusan manusia' + (blocked.length ? ', ' + blocked.length + ' diblokir kebijakan' : ''),
      actions: '<span class="badge badge--warning">' + awaiting.length + '</span>',
      flush: true,
      body: body,
      foot: items.length ? '<a class="btn btn--primary btn--sm btn--block" href="#/approvals"><span class="material-symbols-outlined">assignment_turned_in</span>Buka Approval Inbox</a>' : ''
    });
  }

  function recentActivityCard() {
    var readable = v1Readable();
    var audit = Array.isArray(store.audit) ? store.audit.slice() : [];
    audit.sort(function (a, b) { return new Date(b.at || 0) - new Date(a.at || 0); });
    var rows = audit.slice(0, 8).map(function (e) {
      return '<div class="row items-start u-gap-2 u-py-2" style="border-bottom:1px solid var(--border)">' +
        '<span class="tl-dot shrink-0" style="width:18px;height:18px"><span class="material-symbols-outlined fs-11">' +
        (e.type === 'action_executed' ? 'check' : e.type === 'policy_blocked' ? 'block' : e.type === 'approval_granted' ? 'verified' : 'history') + '</span></span>' +
        '<div class="fill minw-0"><div class="tiny strong">' + esc(U.eventLabel(e.type)) + '</div>' +
        '<div class="tiny muted truncate">' + esc(U.actorName(e.actor)) + ' · ' + esc(e.plan_id || '-') + (e.reason_code ? ' · ' + esc(e.reason_code) : '') + '</div></div>' +
        '<span class="tiny faint nowrap">' + esc(U.rel(e.at)) + '</span></div>';
    }).join('');

    var body = rows || ui.empty({
      icon: readable ? 'receipt_long' : 'link_off',
      title: readable ? 'Belum ada aktivitas agen' : 'Aktivitas tidak dapat dibaca',
      body: readable
        ? 'Store audit kosong, jadi belum ada event yang tercatat. Langkah berikut: buat permintaan baru, lalu aktivitasnya akan muncul di sini setelah tercatat di audit.'
        : 'Sesi API aktif, tetapi gateway MCP belum menerima token ops, jadi audit dari server tidak terbaca. Langkah berikut: pasang token ops di halaman masuk, lalu muat ulang.'
    });

    return ui.card({
      title: 'Recent Agent Activity', desc: 'Delapan event audit terakhir, append-only',
      actions: '<a class="btn btn--ghost btn--sm" href="#/audit">Semua<span class="material-symbols-outlined">arrow_forward</span></a>',
      body: body
    });
  }

  function activityCard() {
    var days = daysBack(7);
    var labels = days.map(function (d) { return d.getDate() + '/' + (d.getMonth() + 1); });
    var exec = series('action_executed', days);
    var appr = series('approval_granted', days);
    var blocked = series('policy_blocked', days);
    return ui.card({
      title: 'Execution overview',
      desc: 'Tujuh hari terakhir, dihitung dari audit log',
      actions: '<span class="badge badge--outline"><span class="material-symbols-outlined fs-13">receipt_long</span>Sumber: audit trail</span>',
      body: '<div class="chart-legend u-mb-3">' +
          '<span><i style="background:var(--brand-500)"></i>Dieksekusi</span>' +
          '<span><i style="background:var(--success-600)"></i>Disetujui</span>' +
          '<span><i style="background:var(--danger-600)"></i>Diblokir</span>' +
          '<span class="spacer"></span>' +
          '<span class="tiny faint">Klik titik untuk detail nilai</span>' +
        '</div>' +
        ui.areaChart({
          labels: labels, height: 200,
          series: [
            { name: 'Dieksekusi', color: 'var(--brand-500)', values: exec },
            { name: 'Disetujui', color: 'var(--success-600)', values: appr },
            { name: 'Diblokir', color: 'var(--danger-600)', values: blocked }
          ]
        }) +
        '<div class="row u-mt-3 u-gap-4 flex-wrap">' +
          '<div><div class="tiny muted">Total dieksekusi</div><div class="strong fs-16">' + exec.reduce(function (a, b) { return a + b; }, 0) + '</div></div>' +
          '<div><div class="tiny muted">Total disetujui</div><div class="strong fs-16">' + appr.reduce(function (a, b) { return a + b; }, 0) + '</div></div>' +
          '<div><div class="tiny muted">Diblokir kebijakan</div><div class="strong fs-16">' + blocked.reduce(function (a, b) { return a + b; }, 0) + '</div></div>' +
          '<div class="spacer"></div>' +
          '<a class="btn btn--ghost btn--sm" href="#/audit">Buka audit trail<span class="material-symbols-outlined">arrow_forward</span></a>' +
        '</div>' +
        (v1Readable() ? '' : '<p class="tiny muted u-mt-2">Audit tidak terbaca di mode ini, jadi ketiga total di atas nol karena sumbernya kosong, bukan karena tidak ada aktivitas. Pasang token ops di halaman masuk untuk membaca data nyata.</p>')
    });
  }

  function packagesTable() {
    var rows = store.plans.slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); }).slice(0, 6);
    return ui.table({
      columns: [
        { key: 'plan_id', label: 'ID', width: '106px', render: function (p) { return '<span class="mono faint">' + esc(p.plan_id) + '</span>'; } },
        { key: 'intent', label: 'Work package', render: function (p) {
          return '<div class="cell-title truncate cell-truncate">' + esc(p.intent) + '</div>' +
            '<div class="cell-sub">' + esc((store.specialist(p.specialist) || {}).name || '-') + ' - ' + esc(p.requester || '-') + '</div>';
        }},
        { key: 'risk', label: 'Risiko', width: '116px', render: function (p) { return D.riskBadge(p.risk); } },
        { key: 'status', label: 'Status', width: '132px', render: function (p) { return D.planStatusBadge(p); } },
        { key: 'created_at', label: 'Diperbarui', width: '108px', align: 'right', render: function (p) { return '<span class="tiny muted">' + U.rel(p.created_at) + '</span>'; } }
      ],
      rows: rows,
      onRowClick: function (p) {
        D.router.go(p.status === 'READY' || p.status === 'NEEDS_REVIEW' ? '/review/' + p.plan_id : '/work-packages/' + p.plan_id);
      }
    });
  }

  function packagesCard() {
    var readable = v1Readable();
    return ui.card({
      title: 'Work package terbaru',
      desc: readable ? 'Enam pembaruan terakhir dari ' + store.plans.length + ' work package di store' : 'Sumber data tidak terbaca di mode ini',
      actions: '<a class="btn btn--secondary btn--sm" href="#/work-packages">Lihat semua</a>',
      flush: true, body: '<div id="wp-table-host"></div>'
    });
  }

  function quickActionsCard() {
    var actions = [
      { href: '#/board', icon: 'add_task', title: 'Buat tugas', desc: 'Buka Task Board untuk menyusun pekerjaan baru' },
      { href: '#/workforce', icon: 'person_add', title: 'Register Agent', desc: 'Buka daftar agen di Workforce' },
      { href: '#/approvals', icon: 'assignment_turned_in', title: 'Review Approvals', desc: 'Buka Approval Inbox untuk keputusan yang menunggu' },
      { href: '#/workflow', icon: 'account_tree', title: 'Create Workflow', desc: 'Buka Workflow Orchestration' }
    ];
    var body = actions.map(function (a) {
      return '<a href="' + a.href + '" class="row items-start u-gap-3 u-mb-2 u-p-3 cmd-quick-action">' +
        '<span class="cmd-quick-action__icon"><span class="material-symbols-outlined fs-18">' + a.icon + '</span></span>' +
        '<div class="fill minw-0"><div class="small strong">' + esc(a.title) + '</div>' +
        '<div class="tiny muted lh-145">' + esc(a.desc) + '</div></div>' +
        '<span class="material-symbols-outlined text-faint fs-17 u-mt-1">chevron_right</span></a>';
    }).join('');
    return ui.card({
      title: 'Quick actions', desc: 'Jalan pintas ke halaman yang sudah ada',
      body: body
    });
  }

  function healthRow(icon, toneClass, title, sub, valueHtml) {
    return '<div class="row items-start u-gap-3 u-py-2" style="border-bottom:1px solid var(--border)">' +
      '<span class="material-symbols-outlined fs-18 ' + toneClass + ' u-mt-1">' + icon + '</span>' +
      '<div class="fill minw-0"><div class="small strong">' + esc(title) + '</div>' +
      '<div class="tiny muted lh-145">' + sub + '</div></div>' +
      '<span class="shrink-0">' + valueHtml + '</span></div>';
  }

  function healthCard() {
    var simulated = session.simulated();
    var caps = session.serverCapabilities;
    var integ = store.auditIntegrity;
    var integValue, integSub;
    if (!integ) {
      integValue = '<span class="badge badge--outline">Tidak diperiksa</span>';
      integSub = 'Pemeriksaan rantai audit tidak tersedia di layar ini. <a href="#/security">Buka Security Center</a>.';
    } else if (integ.ok) {
      integValue = '<span class="badge badge--success">Utuh</span>';
      integSub = esc(integ.verified) + ' event terverifikasi server.';
    } else {
      integValue = '<span class="badge badge--danger">Perlu diperiksa</span>';
      integSub = 'Server melaporkan masalah pada rantai audit. <a href="#/security">Buka Security Center</a>.';
    }

    var policies = Array.isArray(store.policies) ? store.policies : [];
    var policiesActive = policies.filter(function (p) { return p.active; }).length;
    var policyValue = v1Readable()
      ? '<span class="strong">' + policiesActive + '/' + policies.length + '</span>'
      : '<span class="badge badge--outline">Tidak tersedia</span>';
    var policySub = v1Readable()
      ? 'Kebijakan aktif dari ' + policies.length + ' kebijakan di store.'
      : 'Kebijakan tidak terbaca karena gateway MCP belum terhubung.';

    var principalSub = session.hasPrincipal()
      ? esc(session.principal.display_name || '-') + ' terikat ke token sesi ini.'
      : (store.mode === 'live' ? 'Token sesi tidak terikat ke orang tertentu.' : 'Tidak tersedia di mode demo.');

    var body =
      '<div class="stack--sm" style="display:flex;flex-direction:column">' +
      healthRow('science', 'text-brand', 'Mode data', esc(modeText()), '<span class="badge badge--outline">' + esc(store.transport) + '</span>') +
      healthRow('person', 'text-brand', 'Sesi', esc(session.roleLabel()), '<span class="strong">' + esc(session.displayName()) + '</span>') +
      healthRow('badge', 'text-brand', 'Principal', principalSub, session.hasPrincipal() ? '<span class="badge badge--success">Terikat</span>' : '<span class="badge badge--outline">Tidak terikat</span>') +
      healthRow('key', 'text-success', 'Permissions', simulated
        ? 'Matriks izin simulasi untuk peran demo ini. Bukan kapabilitas server.'
        : esc((caps || []).length) + ' kapabilitas dilaporkan server untuk token ini.', '<span class="strong">' + (simulated ? 'Simulasi' : (caps || []).length) + '</span>') +
      healthRow('policy', 'text-brand', 'Kebijakan aktif', policySub, policyValue) +
      healthRow('verified_user', integ && integ.ok ? 'text-success' : 'text-warning', 'Integritas audit', integSub, integValue) +
      '</div>' +
      '<div class="banner banner--info u-mt-3"><span class="material-symbols-outlined">info</span>' +
      '<div>Status database, MCP di luar transport sesi, dan layanan backend lain tidak diperiksa dari kartu ini. Yang ditampilkan hanya sesi, permissions, dan integritas audit yang sudah ada di store.</div></div>';

    return ui.card({
      title: 'System health', desc: 'Yang diketahui store, dinyatakan apa adanya',
      actions: '<a class="icon-btn" href="#/security" title="Buka Security Center" aria-label="Buka Security Center"><span class="material-symbols-outlined">arrow_outward</span></a>',
      body: body
    });
  }

  function workforceCard() {
    /* The roster comes from the server. No load counters here: the store records
     * no specialist on a plan, so "3 aktif" was a number with no source. */
    var live = store.mode === 'live';
    var roster = live ? (store.specialists || []) : [];

    var rows = roster.map(function (s) {
      return '<a href="#/workforce" class="row u-py-2" style="border-bottom:1px solid var(--border)">' +
        '<span class="spec-avatar" style="width:30px;height:30px;border-radius:8px"><span class="material-symbols-outlined fs-16">smart_toy</span></span>' +
        '<div class="fill minw-0"><div class="small strong truncate">' + esc(s.name) + '</div>' +
        '<div class="tiny muted truncate">' + esc(s.role || s.id) + '</div></div></a>';
    }).join('');

    var body = live
      ? (rows || '<p class="small muted u-py-2">Server tidak mengembalikan roster.</p>')
      : '<div class="row u-gap-2 items-start u-py-1">' +
          '<span class="material-symbols-outlined fs-16 text-warning u-mt-1">cloud_off</span>' +
          '<div><div class="small strong">Roster butuh server</div>' +
          '<div class="tiny muted lh-15 u-mt-1">Dibaca dari <span class="mono">workbuddy/agents/*.md</span> lewat <span class="mono">list_specialists</span>. Tidak ada daftar contoh yang ditampilkan.</div></div></div>';

    return ui.card({
      title: 'Workforce', desc: 'Spesialis AI, dibaca dari berkas definisi agen',
      actions: '<a class="icon-btn" href="#/workforce" title="Buka workforce"><span class="material-symbols-outlined">arrow_outward</span></a>',
      body: '<div class="u-mt-1">' + body + '</div>'
    });
  }

  D.views.overview = function (root) {
    var c = store.counts();
    var greeting = (function () {
      var h = new Date().getHours();
      if (h < 11) return 'Selamat pagi';
      if (h < 15) return 'Selamat siang';
      if (h < 19) return 'Selamat sore';
      return 'Selamat malam';
    })();

    var statusLine = greeting + (session.simulated() ? ', ' + esc(session.user.name.split(' ')[0]) : '') + '. ' + esc(modeText());
    if (v1Readable() && c.awaiting) {
      statusLine += ' <b>' + c.awaiting + ' work package menunggu keputusan Anda</b> dan ' + c.blocked + ' diblokir kebijakan.';
    }

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Command Center - Overview',
        title: 'Overview',
        desc: statusLine,
        actions:
          '<a class="btn btn--secondary" href="#/board"><span class="material-symbols-outlined">view_kanban</span>Task board</a>' +
          '<a class="btn btn--primary" href="#/assistant"><span class="material-symbols-outlined">add</span>Buat permintaan</a>'
      }) +
      ui.demoBanner() +
      kpis() +
      '<div class="grid grid--sidebar u-mt-4">' +
        '<div class="stack">' + attentionCard() + recentActivityCard() + activityCard() + packagesCard() +
        '</div>' +
        '<div class="stack">' + quickActionsCard() + healthCard() + workforceCard() + '</div>' +
      '</div>';

    ui.mount(root, '#wp-table-host', packagesTable());
  };
})();
