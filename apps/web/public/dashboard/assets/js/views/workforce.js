/* View — Workforce: the specialist roster, read from workbuddy/agents/*.md.
 *
 * This page used to be two screens (Workforce + Specialist Directory) showing
 * demo data with fields the server never had: version numbers, "status aktif",
 * tag lists, workload counters. All of it was invented in data.js.
 *
 * Now there is one screen and it renders exactly four things per specialist —
 * name, role, limits, tools — because those are the four things the agent files
 * state. Workload is gone: the server records no specialist on a plan, so any
 * "beban kerja" number would have been fiction. If the server is not running,
 * the page says so instead of falling back to example rows.
 */
(function () {
  'use strict';
  var D = window.DEXTRA, U = D.util, ui = D.ui, esc = U.esc;
  var store = D.store;

  /* Only fields the data actually carries are rendered. The live roster
   * (core.js) keeps exactly id/name/role/limits/tools; demo rows may also
   * carry status/capabilities/etc. Absent field means absent section. */
  function asList(v) {
    if (!v) return [];
    return Array.isArray(v) ? v.filter(Boolean) : [v];
  }
  function modelOf(s) { return s.model || s.provider || s.model_provider || null; }
  function statusBadge(s) {
    if (!s.status) return '';
    var tone = { active: 'success', suspended: 'danger', revoked: 'danger', deprecated: 'warning', offline: 'warning', registered: 'info', verified: 'info' }[String(s.status).toLowerCase()] || 'outline';
    return '<span class="badge badge--' + tone + '">' + esc(s.status) + '</span>';
  }
  function plansFor(s) {
    return (store.plans || []).filter(function (p) { return p.specialist && p.specialist === s.id; });
  }
  function tagSection(title, items) {
    if (!items.length) return '';
    return '<div class="divider"></div><h3 class="u-mb-2">' + title + '</h3>' +
      '<div class="tag-row">' + items.map(function (t) { return '<span class="tag mono">' + esc(t) + '</span>'; }).join('') + '</div>';
  }

  function openSpecialist(s) {
    var relatedPlans = plansFor(s);
    var relatedAudit = (store.audit || []).filter(function (e) {
      return e.actor === s.id || e.actor === s.name;
    }).slice(0, 5);
    ui.drawer({
      eyebrow: 'Spesialis AI',
      title: s.name,
      subtitle: 'workbuddy/agents/' + s.id + '.md',
      body:
        '<div class="row u-gap-2 u-mb-2">' + statusBadge(s) +
          (modelOf(s) ? '<span class="badge badge--outline mono">' + esc(modelOf(s)) + '</span>' : '') + '</div>' +
        '<p class="small text-2 lh-16">' + esc(s.role) + '</p>' +
        (s.desc ? '<p class="small muted lh-16 u-mt-2">' + esc(s.desc) + '</p>' : '') +
        tagSection('Capabilities', asList(s.capabilities)) +
        tagSection('Skills', asList(s.skills)) +
        (s.mandates ? '<div class="divider"></div><h3 class="u-mb-2">Mandat</h3><p class="small muted lh-16">' + esc(s.mandates) + '</p>' : '') +
        (relatedPlans.length
          ? '<div class="divider"></div><h3 class="u-mb-2">Work package terkait</h3><div class="stack u-gap-1">' +
            relatedPlans.slice(0, 5).map(function (p) {
              return '<div class="row u-gap-2"><a class="mono tiny text-brand" href="#/work-packages/' + encodeURIComponent(p.plan_id) + '">' + U.idSpan(p.plan_id) + '</a>' +
                '<span class="tiny muted">' + esc(store.displayStatus ? store.displayStatus(p) : (p.status || '')) + '</span></div>';
            }).join('') + '</div>'
          : '') +
        (relatedAudit.length
          ? '<div class="divider"></div><h3 class="u-mb-2">Audit terkait</h3><div class="stack u-gap-1">' +
            relatedAudit.map(function (e) {
              return '<div class="row u-gap-2"><span class="tiny mono">' + esc(String(e.type || '').replace(/_/g, ' ')) + '</span>' +
                '<span class="tiny muted">' + esc(U.rel(e.at)) + '</span></div>';
            }).join('') + '</div>'
          : '') +
        '<div class="divider"></div>' +
        '<h3 class="u-mb-2">Batas yang dinyatakan</h3>' +
        (s.limits.length
          ? '<div class="stack u-gap-2 u-mb-3">' + s.limits.map(function (c) {
              return '<div class="row u-gap-2 items-start"><span class="material-symbols-outlined fs-15 text-danger u-mt-1">cancel</span><span class="small">' + esc(c) + '</span></div>';
            }).join('') + '</div>'
          : '<p class="small muted">Berkas ini tidak menyatakan batas eksplisit.</p>') +
        '<div class="divider"></div>' +
        '<h3 class="u-mb-2">Tool yang boleh dipanggil</h3>' +
        (s.tools.length
          ? '<div class="tag-row">' + s.tools.map(function (t) { return '<span class="tag mono">' + esc(t) + '</span>'; }).join('') + '</div>'
          : '<p class="small muted">Berkas ini tidak mencantumkan daftar tool. Wewenang tetap ditentukan token, bukan peran.</p>'),
      footer: '<button class="btn btn--secondary" data-dismiss>Tutup</button>' +
        '<a class="btn btn--primary" href="#/policies">Lihat aturan aktif</a>'
    });
  }

  D.views.workforce = function (root) {
    var live = store.mode === 'live';
    var roster = live ? (store.specialists || []) : [];

    if (!live) {
      root.innerHTML =
        ui.pageHead({
          eyebrow: 'Workforce',
          title: 'Workforce',
          desc: 'Roster spesialis dibaca dari berkas definisi agen di server.'
        }) +
        '<div class="card card--pad narrow">' +
          '<div class="row u-gap-3 items-start">' +
            '<span class="material-symbols-outlined text-warning">cloud_off</span>' +
            '<div><div class="small strong">Butuh server MCP</div>' +
            '<p class="small muted u-mt-1 lh-16">Halaman ini tidak punya data contoh. Roster hanya bisa dibaca lewat tool <span class="mono">list_specialists</span>, yang membaca <span class="mono">workbuddy/agents/*.md</span> di server.</p>' +
            '<p class="small muted u-mt-2">Jalankan <span class="mono">pnpm run demo:seed</span> lalu <span class="mono">pnpm run dev:mcp</span>, kemudian masuk lewat halaman Login.</p>' +
            '</div></div></div>';
      return;
    }

    if (!roster.length) {
      root.innerHTML =
        ui.pageHead({ eyebrow: 'Workforce', title: 'Workforce', desc: 'Roster spesialis dari berkas definisi agen.' }) +
        '<div class="card card--pad"><div class="row u-gap-3 items-start">' +
          '<span class="material-symbols-outlined text-warning">folder_off</span>' +
          '<div><div class="small strong">Roster kosong</div>' +
          '<p class="small muted u-mt-1">Server menjawab, tetapi tidak menemukan berkas di <span class="mono">workbuddy/agents/</span>. Saya tidak akan mengisi daftar ini dengan data contoh.</p></div>' +
        '</div></div>';
      return;
    }

    var withTools = roster.filter(function (s) { return s.tools.length; });
    var totalLimits = roster.reduce(function (n, s) { return n + s.limits.length; }, 0);

    root.innerHTML =
      ui.pageHead({
        eyebrow: 'Workforce',
        title: 'Workforce',
        desc: 'Empat spesialis AI. Wewenang tulis selalu berasal dari mandat, bukan dari peran spesialis, dan batas di bawah ini dikutip dari berkas definisi agennya.',
        actions: '<a class="btn btn--secondary" href="#/policies"><span class="material-symbols-outlined">policy</span>Aturan aktif</a>'
      }) +
      '<div class="u-mb-4">' + ui.statstrip([
        { label: 'Spesialis', value: roster.length, hint: 'Dibaca dari workbuddy/agents' },
        { label: 'Batas dinyatakan', value: totalLimits, hint: 'Kutipan langsung dari berkas', tone: 'info' },
        { label: 'Punya daftar tool', value: withTools.length, hint: 'Sisanya bergantung pada token', tone: 'success' }
      ]) + '</div>' +
      '<div class="grid grid--3">' +
        roster.map(function (s) {
          return '<article class="card spec-card card--hover cursor-pointer" data-spec="' + esc(s.id) + '">' +
            '<div class="spec-card__top">' +
              '<span class="spec-avatar"><span class="material-symbols-outlined">badge</span></span>' +
              '<div class="fill minw-0"><h3>' + esc(s.name) + '</h3>' +
              '<div class="role">' + U.idSpan(s.id) + '</div></div>' +
              statusBadge(s) +
            '</div>' +
            '<p class="spec-card__desc">' + esc(s.role) + '</p>' +
            (modelOf(s) ? '<div class="tiny muted u-mt-1">Model/provider <span class="mono">' + esc(modelOf(s)) + '</span></div>' : '') +
            (plansFor(s).length ? '<div class="u-mt-2"><span class="badge badge--outline">' + plansFor(s).length + ' work package terkait</span></div>' : '') +
            (asList(s.capabilities).length
              ? '<div class="tag-row u-mt-2">' + asList(s.capabilities).slice(0, 3).map(function (c) { return '<span class="tag mono">' + esc(c) + '</span>'; }).join('') + '</div>'
              : '') +
            (asList(s.skills).length
              ? '<div class="tag-row u-mt-2">' + asList(s.skills).slice(0, 3).map(function (c) { return '<span class="tag mono">' + esc(c) + '</span>'; }).join('') + '</div>'
              : '') +
            '<div class="stack u-gap-1 u-mt-1">' +
              s.limits.slice(0, 3).map(function (l) {
                return '<div class="row u-gap-2 items-start">' +
                  '<span class="material-symbols-outlined fs-13 text-danger u-mt-1">block</span>' +
                  '<span class="tiny muted lh-145">' + esc(l) + '</span></div>';
              }).join('') +
            '</div>' +
            (s.tools.length
              ? '<div class="tag-row u-mt-3">' + s.tools.slice(0, 3).map(function (t) { return '<span class="tag mono">' + esc(t) + '</span>'; }).join('') +
                (s.tools.length > 3 ? '<span class="tag">+' + (s.tools.length - 3) + '</span>' : '') + '</div>'
              : '') +
          '</article>';
        }).join('') +
        '<article class="card spec-card spec-card--legend">' +
          '<div class="spec-card__top"><span class="spec-avatar spec-avatar--engine"><span class="material-symbols-outlined">menu_book</span></span>' +
            '<div class="fill minw-0"><h3>Cara membaca halaman ini</h3><div class="role">Sumber, bukan ringkasan</div></div></div>' +
          '<p class="spec-card__desc">Setiap kartu adalah kutipan dari berkas agen. Tidak ada versi, status, atau beban kerja di sini, berkasnya tidak menyatakan itu, jadi halaman ini juga tidak.</p>' +
          '<div class="stack u-gap-2">' +
            [['Peran', 'Apa yang dikerjakan spesialis.'],
             ['Batas', 'Apa yang secara eksplisit tidak boleh dilakukan.'],
             ['Tool', 'Operasi yang boleh dipanggil, bila berkas mencantumkannya.']].map(function (r) {
              return '<div class="row u-gap-2 items-start">' +
                '<span class="badge badge--outline shrink-0">' + esc(r[0]) + '</span>' +
                '<span class="tiny muted lh-145">' + esc(r[1]) + '</span></div>';
            }).join('') +
          '</div>' +
        '</article>' +
      '</div>' +
      '<div class="card u-mt-4"><div class="card__body">' +
        '<div class="row items-start u-gap-3"><span class="material-symbols-outlined text-brand">info</span>' +
        '<div><div class="small strong">Policy Validator bukan bagian dari roster ini</div>' +
        '<p class="small muted u-mt-1 lh-16">Ia mesin aturan deterministik di <span class="mono">packages/policy-engine</span>, bukan agen. Perbedaannya penting: mesin aturan boleh memblokir eksekusi tanpa persetujuan manusia, sedangkan agen AI tidak. Karena itu setiap blokir dapat ditelusuri ke aturan tertentu lewat reason code.</p></div></div>' +
      '</div></div>';

    root.querySelectorAll('[data-spec]').forEach(function (card) {
      card.addEventListener('click', function () {
        var id = card.getAttribute('data-spec');
        var s = roster.filter(function (x) { return x.id === id; })[0];
        if (s) openSpecialist(s);
      });
    });
  };
})();
