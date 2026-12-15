/* DEXTRA Dashboard: global shell, navigation, topbar, breadcrumbs, tabs, search. */
(function () {
  'use strict';
  var D = window.DEXTRA;
  var U = D.util, ui = D.ui, esc = U.esc;
  var store = D.store, session = D.session;

  /* Hybrid Enterprise Command Center: the same 26 nav items, regrouped into
     Command / AI Workforce / Governance & Control / Platform. Blueprint names
     without a real route (a distinct Operations, Agent Registry, Orchestration,
     Execution Center, or Enterprise & Tenants page) are not given dead links;
     the closest existing item carries the work. */
  var NAV = [
    { group: 'Utama', items: [
      { path: '/overview', title: 'Ringkasan', icon: 'space_dashboard', view: 'overview', cap: 'view_all', desc: 'Ringkasan operasi, persetujuan, dan mandat' },
      { path: '/board', title: 'Papan Paket Kerja', icon: 'view_kanban', view: 'board', cap: 'view_all', desc: 'Paket kerja per tahap persetujuan' },
      { path: '/work-packages', title: 'Paket Kerja', icon: 'layers', view: 'workPackages', cap: 'view_all', desc: 'Seluruh paket kerja' },
      { path: '/my-work', title: 'Tugas Saya', icon: 'assignment_ind', view: 'myWork', cap: 'view_own', desc: 'Pekerjaan yang menunggu saya' },
      { path: '/requests', title: 'Permintaan Saya', icon: 'send', view: 'requests', cap: 'view_own', desc: 'Permintaan yang saya kirim' },
      { path: '/analytics', title: 'Analitik', icon: 'query_stats', view: 'analytics', cap: 'view_all', desc: 'Ringkasan eksekusi yang benar-benar terukur' }
    ]},
    { group: 'Worker AI', items: [
      { path: '/workforce', title: 'Worker', icon: 'groups', view: 'workforce', cap: 'view_all', desc: 'Daftar worker AI di server' },
      { path: '/assistant', title: 'Asisten AI', icon: 'forum', view: 'assistant', cap: 'create_request', desc: 'Menyusun rencana dari permintaan bebas' },
      { path: '/workflow', title: 'Alur Kerja', icon: 'account_tree', view: 'workflow', cap: 'view_all', desc: 'Katalog alur kerja dan tahap persetujuannya (DEMO)' },
      { path: '/skills', title: 'Katalog Keahlian', icon: 'extension', view: 'skills', cap: 'view_all', desc: 'Katalog keahlian worker, tinjauan, dan aturannya (DEMO)' },
      { path: '/office-agent', title: 'Office Agent', icon: 'description', view: 'officeAgent', cap: 'create_request', desc: 'Meeting to Action - notulen menjadi rencana yang disetujui manusia' }
    ]},
    { group: 'Tata Kelola', items: [
      { path: '/approvals', title: 'Persetujuan', icon: 'assignment_turned_in', view: 'approvals', cap: 'approve', desc: 'Paket kerja yang menunggu keputusan manusia', count: 'awaiting' },
      { path: '/review', title: 'Tinjauan', icon: 'fact_check', view: 'reviewQueue', cap: 'view_all', desc: 'Tinjau isi paket kerja, lingkup, dan hasil pemeriksaan' },
      { path: '/mandates', title: 'Mandat', icon: 'verified_user', view: 'mandates', cap: 'view_all', desc: 'Izin kerja yang sudah terbit' },
      { path: '/policies', title: 'Kebijakan', icon: 'policy', view: 'policies', cap: 'view_all', desc: 'Aturan kerja dan batasannya' },
      { path: '/execution', title: 'Riwayat Eksekusi', icon: 'play_circle', view: 'execution', cap: 'view_all', desc: 'Rekaman pekerjaan yang sudah dijalankan' },
      { path: '/audit', title: 'Audit', icon: 'receipt_long', view: 'audit', cap: 'view_audit', desc: 'Catatan yang tidak dapat diubah' },
      { path: '/explorer', title: 'Penjelajah Data', icon: 'travel_explore', view: 'explorer', cap: 'view_all', desc: 'Cari catatan yang tersimpan, satu jenis data per pencarian' },
      { path: '/security', title: 'Keamanan', icon: 'shield', view: 'security', cap: 'view_audit', desc: 'Penolakan, karantina, dan integritas rekaman' }
    ]},
    { group: 'Platform', items: [
      { path: '/data-management', title: 'Data Organisasi', icon: 'database', view: 'dataManagement', cap: 'manage_integrations', desc: 'Keanggotaan dan status data organisasi' },
      { path: '/integrations', title: 'Integrations', icon: 'extension', view: 'integrations', cap: 'manage_integrations', desc: 'Koneksi sistem eksternal' },
      { path: '/permissions', title: 'Izin Saya', icon: 'key', view: 'permissions', cap: 'view_own', desc: 'Izin yang benar-benar dimiliki sesi ini' },
      { path: '/access', title: 'Kelola Akses', icon: 'admin_panel_settings', view: 'access', cap: 'manage_users', desc: 'Peran, anggota, dan matriks izin' },
      { path: '/tokens', title: 'Token Akses', icon: 'key', view: 'tokens', cap: 'manage_users', desc: 'Kunci akses API, izinnya, masa berlaku, dan penggantiannya' },
      { path: '/service-identities', title: 'Akun Layanan', icon: 'badge', view: 'serviceIdentities', cap: 'manage_integrations', desc: 'Akun untuk worker dan sistem lain, serta penggantiannya (DEMO)' },
      { path: '/settings', title: 'Pengaturan', icon: 'settings', view: 'settings', cap: 'view_all', desc: 'Konfigurasi organisasi' }
    ]}
  ];

  var EXTRA_ROUTES = [
    { path: '/work-packages/:id', title: 'Paket Kerja', view: 'workPackageDetail', cap: 'view_all', parent: '/work-packages' },
    { path: '/review/:id', title: 'Tinjauan', view: 'review', cap: 'view_all', parent: '/review' },
    { path: '/account', title: 'Akun & Keamanan', view: 'account', cap: 'view_own' },
    { path: '/login', title: 'Masuk', view: 'login', bare: true },
    { path: '/forbidden', title: 'Akses ditolak', view: 'forbidden', bare: true },
    { path: '/unavailable', title: 'Belum tersedia', view: 'unavailable', bare: true },
    { path: '/not-found', title: 'Tidak ditemukan', view: 'notFound', bare: true }
  ];

  var flatNav = [];
  NAV.forEach(function (g) { g.items.forEach(function (i) { i.group = g.group; flatNav.push(i); }); });

  D.router.register(flatNav.concat(EXTRA_ROUTES));

  function routeFor(path) {
    for (var i = 0; i < flatNav.length; i++) if (flatNav[i].path === path) return flatNav[i];
    return null;
  }
  function crumbsFor(path) {
    var hit = D.router.resolve('#' + path);
    if (!hit.route) return [{ label: 'DEXTRA', path: '/overview' }];
    var out = [{ label: 'DEXTRA', path: '/overview' }];
    var parentPath = hit.route.parent;
    if (parentPath) {
      var p = routeFor(parentPath);
      if (p) out.push({ label: p.title, path: p.path });
      out.push({ label: hit.params.id ? U.shortId(hit.params.id) : hit.route.title });
    } else {
      var self = routeFor(hit.route.path);
      out.push({ label: self ? self.title : hit.route.title });
    }
    return out;
  }

  /* ---------------- tabs (vue-element-admin style) ---------------- */
  var TABS_KEY = 'dextra_tabs';
  function readTabs() { try { return JSON.parse(sessionStorage.getItem(TABS_KEY) || '[]'); } catch (e) { return []; } }
  function writeTabs(t) { try { sessionStorage.setItem(TABS_KEY, JSON.stringify(t.slice(-8))); } catch (e) {} }
  function titleFor(path) {
    var hit = D.router.resolve('#' + path);
    if (!hit.route) return 'Halaman';
    if (hit.params.id) {
      var p = routeFor(hit.route.parent || '');
      return (p ? p.title : hit.route.title) + ' ' + U.shortId(hit.params.id);
    }
    return hit.route.title;
  }
  function pushTab(path) {
    if (path === '/login' || path === '/forbidden' || path === '/not-found') return;
    var tabs = readTabs();
    if (!tabs.some(function (t) { return t.path === path; })) {
      tabs.push({ path: path, title: titleFor(path) });
      writeTabs(tabs);
    }
    paintTabs();
  }
  function paintTabs() {
    var host = document.getElementById('tabsbar');
    if (!host) return;
    var tabs = readTabs();
    var current = '/' + (location.hash.replace(/^#/, '').split('?')[0] || '/overview').replace(/^\//, '');
    host.innerHTML = tabs.map(function (t) {
      var active = t.path === current;
      return '<span class="tab' + (active ? ' is-active' : '') + '">' +
        '<a class="tab__link" href="#' + t.path + '" data-tab="' + esc(t.path) + '"' + (active ? ' aria-current="page"' : '') + '>' + esc(t.title) + '</a>' +
        '<button type="button" class="tab__x" data-close-tab="' + esc(t.path) + '" aria-label="Tutup tab ' + esc(t.title) + '"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></span>';
    }).join('') + (tabs.length ? '<div class="spacer"></div><button type="button" class="tab tab--text" data-close-all>Tutup semua tab</button>' : '');
    host.querySelectorAll('[data-close-tab]').forEach(function (x) {
      x.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var p = x.getAttribute('data-close-tab');
        var next = readTabs().filter(function (t) { return t.path !== p; });
        writeTabs(next);
        if (p === current) {
          D.router.go(next.length ? next[next.length - 1].path : '/overview');
        } else paintTabs();
      });
    });
    var all = host.querySelector('[data-close-all]');
    if (all) all.addEventListener('click', function () {
      writeTabs([]); paintTabs(); D.router.go('/overview');
    });
  }

  /* ---------------- sidebar ---------------- */
  function navItem(item) {
    var allowed = session.can(item.cap);
    var count = '';
    if (item.count === 'awaiting') {
      var n = store.counts().awaiting;
      if (n) count = '<span class="nav-item__count">' + n + '</span>';
    }
    if (!allowed) {
      return '<button type="button" class="nav-item is-disabled" data-denied="' + esc(item.title) + '" aria-label="' + esc(item.title) + ': tidak ada akses untuk peran Anda" title="Peran Anda tidak memiliki akses ke halaman ini">' +
        '<span class="material-symbols-outlined" aria-hidden="true">' + item.icon + '</span><span class="nav-item__label">' + esc(item.title) + '</span>' +
        '<span class="material-symbols-outlined fs-15" aria-hidden="true">lock</span></button>';
    }
    return '<a class="nav-item" href="#' + item.path + '" data-nav="' + item.path + '" aria-label="' + esc(item.title) + '" title="' + esc(item.title) + '">' +
      '<span class="material-symbols-outlined" aria-hidden="true">' + item.icon + '</span><span class="nav-item__label">' + esc(item.title) + '</span>' + count + '</a>';
  }

  /* Nav group collapse state persists in localStorage, so the choice survives
     navigation and reloads. Shell is persistent across pages, so one paint is
     enough; the group holding the active route is always rendered open. */
  var NAV_GROUPS_KEY = 'dextra_nav_groups';
  function navGroupSlug(name) {
    return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function readNavGroups() {
    try {
      var raw = JSON.parse(localStorage.getItem(NAV_GROUPS_KEY) || '{}');
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) { return {}; }
  }
  function writeNavGroups(map) {
    try { localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function activeNavPath() {
    var path = '/' + (location.hash.replace(/^#/, '').split('?')[0] || '/overview').replace(/^\//, '');
    var hit = D.router.resolve('#' + path);
    return (hit.route && hit.route.parent) ? hit.route.parent : path;
  }
  function navGroupHtml(g, saved, activePath) {
    var slug = navGroupSlug(g.group);
    var hasActive = g.items.some(function (i) { return i.path === activePath; });
    /* Collapsed rail shows icons only, so groups stay open there. */
    var open = document.body.classList.contains('is-collapsed') || hasActive || saved[slug] !== false;
    var regionId = 'navgroup-' + slug;
    return '<div class="nav-group">' +
      '<button type="button" class="nav-group__toggle" data-nav-group="' + esc(slug) + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + regionId + '">' +
        '<span class="nav-group__toggle-text">' + esc(g.group) + '</span>' +
        '<span class="material-symbols-outlined nav-group__chevron" aria-hidden="true">' + (open ? 'expand_less' : 'expand_more') + '</span>' +
      '</button>' +
      '<div class="nav-group__items" id="' + regionId + '"' + (open ? '' : ' hidden') + '>' +
        g.items.map(navItem).join('') +
      '</div></div>';
  }

  function paintSidebar() {
    var host = document.getElementById('sidebar');
    if (!host) return;
    var savedGroups = readNavGroups();
    var activePath = activeNavPath();
    host.innerHTML =
      '<div class="sidebar__brand">' +
        '<div class="brand-mark">D</div>' +
        '<div class="brand-text"><b>DEXTRA</b><span>Governed AI Workforce</span></div>' +
      '</div>' +
      '<button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-expanded="' + (document.body.classList.contains('is-collapsed') ? 'false' : 'true') + '" aria-controls="sidebar" aria-label="Ciutkan atau lebarkan sidebar" title="Ciutkan atau lebarkan sidebar"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span></button>' +
      '<div class="sidebar__scroll">' +
        NAV.map(function (g) { return navGroupHtml(g, savedGroups, activePath); }).join('') +
        '<div class="nav-group nav-group--tight">' +
          '<div class="local-badge" title="Semua layanan listen di 127.0.0.1. Sesi manusia memakai cookie httpOnly; token ops MCP disimpan di sessionStorage saja.">' +
            '<span class="material-symbols-outlined fs-14 text-success">shield_lock</span>' +
            '<span class="local-badge__text">Local-only · 127.0.0.1</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sidebar__foot">' + userChip() + '</div>';

    host.querySelectorAll('[data-nav-group]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slug = btn.getAttribute('data-nav-group');
        var map = readNavGroups();
        var nowOpen = btn.getAttribute('aria-expanded') !== 'true';
        map[slug] = nowOpen;
        writeNavGroups(map);
        btn.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
        var chev = btn.querySelector('.nav-group__chevron');
        if (chev) chev.textContent = nowOpen ? 'expand_less' : 'expand_more';
        var region = document.getElementById(btn.getAttribute('aria-controls'));
        if (region) region.hidden = !nowOpen;
      });
    });
    host.querySelectorAll('[data-denied]').forEach(function (b) {
      b.addEventListener('click', function () {
        ui.toast('Peran ' + session.roleLabel() + ' tidak memiliki akses ke ' + b.getAttribute('data-denied') + '.', 'warning');
      });
    });
    var toggle = document.getElementById('sidebar-toggle');
    if (toggle) toggle.addEventListener('click', function () {
      document.body.classList.toggle('is-collapsed');
      var collapsed = document.body.classList.contains('is-collapsed');
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggle.setAttribute('aria-label', collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar');
      try { localStorage.setItem('dextra_sidebar', collapsed ? 'collapsed' : 'open'); } catch (e) {}
    });
    var chip = host.querySelector('[data-user-menu]');
    if (chip) chip.addEventListener('click', userMenu);
  }

  function userChip() {
    return '<button class="user-chip" data-user-menu>' +
      '<span class="avatar">' + esc(U.initials(session.displayName())) + '</span>' +
      '<span class="user-chip__meta"><b>' + esc(session.displayName()) + '</b><span>' + esc(session.subtitle()) + '</span></span>' +
      '<span class="material-symbols-outlined fs-16 icon-faint u-ml-auto">unfold_more</span>' +
      '</button>';
  }

  function userMenu() {
    var anchor = document.querySelector('[data-user-menu]');
    if (!anchor) return;
    var roles = ['operations_manager', 'governance_lead', 'legal_reviewer', 'finance_approver', 'requester', 'auditor', 'org_admin'];
    ui.menu(anchor, [
      { label: 'Akun' },
      { text: 'Akun & Keamanan', icon: 'manage_accounts', onClick: function () { D.router.go('/account'); } },
      { text: 'Profil & preferensi', icon: 'person', onClick: function () { D.router.go('/settings'); } },
      { text: 'Ganti tema', icon: 'contrast', onClick: function () { D.theme.toggle(); paintAll(); } },
      { sep: true },
      { label: 'Prototipe - lihat sebagai' },
      { text: 'Operations Manager' + (session.user.role === 'operations_manager' ? ' ✓' : ''), icon: 'engineering', onClick: function () { switchRole('operations_manager'); } },
      { text: 'Governance Lead' + (session.user.role === 'governance_lead' ? ' ✓' : ''), icon: 'policy', onClick: function () { switchRole('governance_lead'); } },
      { text: 'Requester' + (session.user.role === 'requester' ? ' ✓' : ''), icon: 'send', onClick: function () { switchRole('requester'); } },
      { text: 'Auditor (read-only)' + (session.user.role === 'auditor' ? ' ✓' : ''), icon: 'receipt_long', onClick: function () { switchRole('auditor'); } },
      { text: 'Organization Admin' + (session.user.role === 'org_admin' ? ' ✓' : ''), icon: 'admin_panel_settings', onClick: function () { switchRole('org_admin'); } },
      { sep: true },
      /* Logout nyata: panggil server (menghapus cookie sesi httpOnly di
       * backend), hapus bearer MCP ops token, lalu ke /login. */
      { text: 'Keluar', icon: 'logout', danger: true, onClick: function () {
        var api = D.api;
        function done() {
          try { api.clearToken(); } catch (e) {}
          D.router.go('/login');
        }
        if (api && api.auth && typeof api.auth.logout === 'function') {
          Promise.resolve().then(function () { return api.auth.logout(); }).then(function () {
            ui.toast('Anda telah keluar. Sesi server sudah dicabut.', 'success');
          }).catch(function (err) {
            ui.toast('Logout server gagal: ' + ((err && err.message) || 'network'), 'warning');
          }).then(done);
        } else { done(); }
      } }
    ], { head: '<div class="menu__head"><div class="small strong">' + esc(session.displayName()) + '</div><div class="tiny muted">' + esc(session.contactLine()) + ' · ' + esc(session.roleLabel()) + '</div></div>' });
    void roles;
  }

  function switchRole(role) {
    session.user.role = role;
    try { localStorage.setItem('dextra_role', role); } catch (e) {}
    paintAll();
    D.router.render();
    ui.toast('Peran prototipe diubah ke ' + session.roleLabel() + '. Navigasi menyesuaikan izin.', 'info');
  }

  /* ---------------- topbar ---------------- */
  function paintTopbar() {
    var host = document.getElementById('topbar');
    if (!host) return;
    var mode = store.mode;
    /* Label mengikuti transport yang benar-benar menjawab, bukan yang diharapkan:
     * REST dan MCP keduanya live; label menyebut transport yang menjawab. */
    var envLabel = mode !== 'live'
      ? 'Demo data'
      : (store.transport === 'rest' ? 'Live · REST API' : (store.transport === 'mcp' ? 'Live · local MCP' : 'Sesi API · data v1 belum terhubung'));
    var envState = mode !== 'live' ? 'demo' : ((store.transport === 'rest' || store.transport === 'mcp') ? 'live' : 'offline');
    host.innerHTML =
      '<div class="topbar__left">' +
        '<button type="button" class="icon-btn menu-btn" id="mobile-menu" aria-label="Buka navigasi" aria-expanded="false" aria-controls="sidebar"><span class="material-symbols-outlined" aria-hidden="true">menu</span></button>' +
        '<nav class="breadcrumbs" id="crumbs"></nav>' +
        '<span class="env-pill" id="env-pill" data-state="' + envState + '"><i class="dot"></i>' + esc(envLabel) + '</span>' +
      '</div>' +
      '<div class="topbar__right">' +
        '<button class="copilot-trigger" id="copilot-trigger" title="Copilot (Ctrl+J)" aria-label="Buka Copilot">' +
          '<span class="material-symbols-outlined">forum</span><span class="label">Copilot</span><kbd>⌘J</kbd></button>' +
        '<button class="search-trigger" id="search-trigger" aria-label="Pencarian global"><span class="material-symbols-outlined">search</span><span class="label">Cari work package, mandat, kebijakan…</span><kbd>⌘K</kbd></button>' +
        '<button class="icon-btn" id="theme-toggle" aria-label="Ganti tema" title="Ganti tema"><span class="material-symbols-outlined">' + (D.theme.get() === 'dark' ? 'light_mode' : 'dark_mode') + '</span></button>' +
        '<button class="icon-btn" id="notif-btn" aria-label="Notifikasi" title="Notifikasi"><span class="material-symbols-outlined">notifications</span>' +
          (store.unreadCount() ? '<span class="icon-btn__dot"></span>' : '') + '</button>' +
        '<div class="vdivider vdivider--sm"></div>' +
        '<button class="user-chip user-chip--flush" id="topbar-user"><span class="avatar">' + esc(U.initials(session.displayName())) + '</span>' +
          '<span class="user-chip__meta hide-sm"><b>' + esc(session.displayName()) + '</b><span>' + esc(session.subtitle()) + '</span></span>' +
          '<span class="material-symbols-outlined fs-16 icon-faint">expand_more</span></button>' +
      '</div>';

    document.getElementById('theme-toggle').addEventListener('click', function () {
      D.theme.toggle(); paintTopbar(); paintAll();
    });
    document.getElementById('notif-btn').addEventListener('click', notifMenu);
    document.getElementById('topbar-user').addEventListener('click', userMenu);
    document.getElementById('search-trigger').addEventListener('click', openSearch);
    var cp = document.getElementById('copilot-trigger');
    if (cp) cp.addEventListener('click', function () { if (D.copilotPanel) D.copilotPanel.toggle(); });
    var mb = document.getElementById('mobile-menu');
    if (mb) mb.addEventListener('click', function () { openMobileNav(); });
    paintCrumbs();
  }

  function paintCrumbs() {
    var host = document.getElementById('crumbs');
    if (!host) return;
    var path = '/' + (location.hash.replace(/^#/, '').split('?')[0] || '/overview').replace(/^\//, '');
    var crumbs = crumbsFor(path);
    host.innerHTML = crumbs.map(function (c, i) {
      var last = i === crumbs.length - 1;
      var label = '<span class="' + (last ? 'current' : '') + '">' + esc(c.label) + '</span>';
      var node = (!last && c.path) ? '<a href="#' + c.path + '">' + label + '</a>' : label;
      return node + (last ? '' : '<span class="sep">/</span>');
    }).join('');
  }

  function notifMenu() {
    var anchor = document.getElementById('notif-btn');
    var items = store.notifications.map(function (n) {
      return { text: n.title, icon: n.read ? 'notifications' : 'circle', hint: U.rel(n.at), onClick: function () { n.read = true; D.router.go(n.href.replace('#', '')); paintTopbar(); } };
    });
    items.push({ sep: true });
    items.push({ text: 'Tandai semua dibaca', icon: 'done_all', onClick: function () { store.notifications.forEach(function (n) { n.read = true; }); paintTopbar(); ui.toast('Semua notifikasi ditandai dibaca.', 'success'); } });
    ui.menu(anchor, items, {
      head: '<div class="menu__head row"><div class="fill"><div class="small strong">Notifikasi</div><div class="tiny muted">' + store.unreadCount() + ' belum dibaca</div></div></div>'
    });
  }

  function openMobileNav() {
    document.body.classList.add('is-mobile-open');
    var btn = document.getElementById('mobile-menu');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    paintScrim();
    var first = document.querySelector('#sidebar .nav-item:not(.is-disabled)');
    if (first) first.focus();
  }

  function closeMobileNav(returnFocus) {
    document.body.classList.remove('is-mobile-open');
    var btn = document.getElementById('mobile-menu');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    paintScrim();
    if (returnFocus && btn) btn.focus();
  }

  function paintScrim() {
    var old = document.querySelector('.mobile-scrim');
    if (old) old.remove();
    if (document.body.classList.contains('is-mobile-open')) {
      var s = U.h('button', { class: 'mobile-scrim', type: 'button', 'aria-label': 'Tutup navigasi' });
      s.addEventListener('click', function () { closeMobileNav(true); });
      document.body.appendChild(s);
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('is-mobile-open')) {
      e.preventDefault();
      closeMobileNav(true);
    }
  });

  /* Banner mode permanen. Teks, bukan warna saja. Modul enterprise (akun,
     akses, token, skills, workflow, service identity, data management)
     menentukan mode sendiri lewat probe; label DEMO pada modul tetap berlaku
     walau banner global ini tertulis live. */
  function paintModeBanner() {
    var host = document.getElementById('mode-banner');
    if (!host) return;
    var authRejected = !!D.authRejected;
    if (authRejected) {
      host.dataset.state = 'error';
      host.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">error</span>' +
        '<p><strong>Token ditolak server. Dashboard berjalan dalam mode demo berlabel di bawah ini.</strong> Data di bawah adalah data contoh, bukan operasi nyata. ' +
        '<a href="#/login">Masuk kembali dengan sesi API</a> atau <button type="button" data-mode-retry>Muat ulang halaman</button>.</p>';
    } else if (store.mode === 'live' && store.transport === 'rest') {
      host.dataset.state = 'live';
      host.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">check_circle</span>' +
        '<p><strong>Mode live.</strong> Angka dan tabel dari REST API. Modul yang berlabel DEMO di halamannya memakai data contoh, bukan data live.</p>';
    } else if (store.mode === 'live' && store.transport === 'mcp') {
      host.dataset.state = 'live';
      host.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">check_circle</span>' +
        '<p><strong>Mode live.</strong> Angka dan tabel dari gateway MCP lokal. Modul yang berlabel DEMO di halamannya memakai data contoh, bukan data live.</p>';
    } else if (store.mode === 'live') {
      host.dataset.state = 'warning';
      host.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">link_off</span>' +
        '<p><strong>Mode live sebagian: sesi API aktif, gateway MCP belum terhubung.</strong> Work package, mandat, eksekusi, dan audit kosong karena sumbernya tidak terbaca, bukan karena tidak ada pekerjaan. ' +
        '<a href="#/login">Pasang token ops di halaman masuk</a> atau <button type="button" data-mode-retry>Muat ulang halaman</button>.</p>';
    } else {
      host.dataset.state = 'demo';
      host.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">science</span>' +
        '<p><strong>Mode demo: semua angka dan tabel di layar ini adalah data contoh.</strong> Bukan keadaan nyata, bukan untuk keputusan operasional. ' +
        '<a href="#/login">Masuk untuk mode live</a> atau <button type="button" data-mode-retry>Muat ulang halaman</button>.</p>';
    }
    var retry = host.querySelector('[data-mode-retry]');
    if (retry) retry.addEventListener('click', function () { location.reload(); });
  }

  /* Di mode demo, beri label teks pada setiap tabel yang tampil. */
  function labelDemoTables() {
    if (store.mode !== 'demo') return;
    var root = document.getElementById('view-root');
    if (!root) return;
    root.querySelectorAll('.table-wrap, table.table').forEach(function (t) {
      if (t.previousElementSibling && t.previousElementSibling.classList.contains('table-demo-label')) return;
      var p = document.createElement('p');
      p.className = 'tiny strong muted table-demo-label';
      p.textContent = 'Data demo: tabel ini contoh, bukan data nyata.';
      t.parentNode.insertBefore(p, t);
    });
  }

  /* ---------------- command palette ---------------- */
  function openSearch() {
    var results = [];
    function build(q) {
      var ql = (q || '').toLowerCase().trim();
      var items = [];
      flatNav.forEach(function (n) {
        if (!session.can(n.cap)) return;
        if (!ql || n.title.toLowerCase().indexOf(ql) > -1 || (n.desc || '').toLowerCase().indexOf(ql) > -1) {
          items.push({ kind: 'Halaman', title: n.title, icon: n.icon, path: n.path });
        }
      });
      if (ql) {
        store.plans.forEach(function (p) {
          if ((p.plan_id + ' ' + p.intent).toLowerCase().indexOf(ql) > -1) {
            items.push({ kind: 'Paket kerja', title: p.intent || U.shortId(p.plan_id), icon: 'layers', path: '/work-packages/' + p.plan_id });
          }
        });
        store.mandates.forEach(function (m) {
          if ((m.mandate_id + ' ' + (m.plan_id || '')).toLowerCase().indexOf(ql) > -1) {
            items.push({ kind: 'Mandat', title: (m.scope || 'Mandat') + ' · ' + U.shortId(m.plan_id), icon: 'verified_user', path: '/mandates' });
          }
        });
        store.policies.forEach(function (p) {
          if ((p.id + ' ' + p.name).toLowerCase().indexOf(ql) > -1) {
            items.push({ kind: 'Kebijakan', title: p.id + ' · ' + p.name, icon: 'policy', path: '/policies' });
          }
        });
      }
      return items.slice(0, 12);
    }
    var ov = ui.modal({
      title: '', body: '',
      onMount: function (node, handle) {
        node.classList.remove('modal'); node.classList.add('cmdk', 'cmdk--wide');
        node.innerHTML = '<input class="cmdk__input" placeholder="Cari halaman, work package, mandat, kebijakan…" id="cmdk-input" role="combobox" aria-label="Cari halaman, work package, mandat, kebijakan" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant="cmdk-opt-0" aria-autocomplete="list" autocomplete="off" spellcheck="false">' +
          '<div class="cmdk__list" id="cmdk-list" role="listbox" aria-label="Hasil pencarian"></div>' +
          '<div class="card__foot cmdk__foot">' +
          '<span class="tiny faint">↑↓ pilih · ↵ buka · esc tutup</span><div class="spacer"></div><span class="tiny faint">Pencarian lokal</span></div>';
        var input = node.querySelector('#cmdk-input');
        var list = node.querySelector('#cmdk-list');
        var active = 0;
        function paint() {
          var items = build(input.value);
          if (!items.length) { input.removeAttribute('aria-activedescendant'); list.innerHTML = '<div class="empty empty--pad-lg" role="presentation"><p class="small muted">Tidak ada hasil untuk "' + esc(input.value) + '".</p></div>'; return; }
          if (active >= items.length) active = items.length - 1;
          if (active < 0) active = 0;
          input.setAttribute('aria-activedescendant', 'cmdk-opt-' + active);
          var lastKind = null;
          list.innerHTML = items.map(function (it, i) {
            var head = it.kind !== lastKind ? '<div class="cmdk__group" role="presentation">' + esc(it.kind) + '</div>' : '';
            lastKind = it.kind;
            return head + '<div class="cmdk__item' + (i === active ? ' is-active' : '') + '" data-i="' + i + '" id="cmdk-opt-' + i + '" role="option" aria-selected="' + (i === active ? 'true' : 'false') + '"><span class="material-symbols-outlined" aria-hidden="true">' + it.icon + '</span>' + esc(it.title) + '<span class="path" aria-hidden="true">' + esc(it.path) + '</span></div>';
          }).join('');
          list.querySelectorAll('[data-i]').forEach(function (el) {
            el.addEventListener('click', function () { go(items[parseInt(el.getAttribute('data-i'), 10)]); });
          });
          results = items;
        }
        function go(it) { handle.close(); D.router.go(it.path); }
        input.addEventListener('input', function () { active = 0; paint(); });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowDown') { active = Math.min(active + 1, results.length - 1); paint(); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); paint(); e.preventDefault(); }
          else if (e.key === 'Enter' && results[active]) { go(results[active]); }
        });
        paint();
      }
    });
    setTimeout(function () { var i = document.querySelector('#cmdk-input'); if (i) i.focus(); }, 40);
    return ov;
  }

  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
  });

  /* ---------------- after render ---------------- */
  function paintActive() {
    var path = '/' + (location.hash.replace(/^#/, '').split('?')[0] || '/overview').replace(/^\//, '');
    var hit = D.router.resolve('#' + path);
    var activePath = hit.route && hit.route.parent ? hit.route.parent : path;
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      var on = a.getAttribute('data-nav') === activePath;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    /* Active item must never sit inside a collapsed group after navigation
       (tabs/search can jump anywhere). Open that group and persist it. */
    var activeLink = document.querySelector('#sidebar [data-nav].is-active');
    if (activeLink) {
      var region = activeLink.closest ? activeLink.closest('.nav-group__items') : null;
      if (region && region.hidden) {
        region.hidden = false;
        var groupEl = activeLink.closest('.nav-group');
        var btn = groupEl ? groupEl.querySelector('[data-nav-group]') : null;
        if (btn) {
          btn.setAttribute('aria-expanded', 'true');
          var chev = btn.querySelector('.nav-group__chevron');
          if (chev) chev.textContent = 'expand_less';
          var map = readNavGroups();
          map[btn.getAttribute('data-nav-group')] = true;
          writeNavGroups(map);
        }
      }
    }
    paintCrumbs();
    pushTab(path);
    document.body.classList.remove('is-mobile-open');
    var mbBtn = document.getElementById('mobile-menu');
    if (mbBtn) mbBtn.setAttribute('aria-expanded', 'false');
    paintScrim();
  }

  function paintAll() {
    paintSidebar();
    paintTopbar();
    paintModeBanner();
    paintActive();
  }

  /* Hanya bila data inti benar-benar belum terhubung (mode bukan live).
   * Transport REST maupun MCP yang live keduanya sudah membaca data inti,
   * jadi banner ini tidak tampil hanya karena transport bukan MCP.
   * Mode demo dikecualikan: banner mode demo sudah menyatakan data contoh,
   * dan teks banner ini menyebut sesi API yang aktif. */
  function paintV1Banner() {
    var root = document.getElementById('view-root');
    if (!root) return;
    var page = root.querySelector('.page');
    if (!page) return;
    var existing = document.getElementById('v1-banner');
    var needs = store.mode !== 'live' && store.transport !== 'demo';
    if (!needs) { if (existing) existing.remove(); return; }
    if (existing) return;
    var el = document.createElement('div');
    el.id = 'v1-banner';
    el.className = 'banner banner--warning';
    el.innerHTML = '<span class="material-symbols-outlined">link_off</span><div>' +
      '<b>Data v1 belum terhubung.</b> Sesi API aktif, tetapi gateway MCP (127.0.0.1:8765) belum menerima token ops, ' +
      'jadi work package, mandat, eksekusi, dan audit tidak terbaca. Angka kosong di halaman ini berarti ' +
      '<i>tidak ada sumber</i>, bukan berarti tidak ada pekerjaan. ' +
      '<a href="#/login" class="link-underline">Pasang token ops di halaman masuk</a>.</div>';
    page.insertBefore(el, page.firstChild);
  }

  var shell = {
    nav: NAV,
    init: function () {
      var savedSidebar = 'open';
      var savedRole = 'operations_manager';
      try {
        savedSidebar = localStorage.getItem('dextra_sidebar') || 'open';
        savedRole = localStorage.getItem('dextra_role') || 'operations_manager';
      } catch (e) {}
      if (savedSidebar === 'collapsed' && window.innerWidth > 1080) document.body.classList.add('is-collapsed');
      session.user.role = savedRole;
      var qRole = U.qs('role', null);
      if (qRole) session.user.role = qRole;
      paintAll();
      window.addEventListener('resize', U.debounce(function () { paintActive(); }, 150));
    },
    afterRender: function (route) {
      var bare = !!(route && route.bare);
      document.body.classList.toggle('is-bare', bare);
      if (!bare) paintActive();
      if (!bare) paintModeBanner();
      if (!bare) labelDemoTables();
      if (!bare) paintV1Banner();
      /* The panel is mounted once and survives navigation; sync() only re-scopes
         it to the new route and closes it on bare pages (login, errors). */
      if (D.copilotPanel) {
        if (!D._copilotMounted) { D.copilotPanel.mount(); D._copilotMounted = true; }
        D.copilotPanel.sync();
      }
    },
    paintAll: paintAll,
    refresh: function () { paintSidebar(); paintTopbar(); }
  };

  D.shell = shell;
})();
