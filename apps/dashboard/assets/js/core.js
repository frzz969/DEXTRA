/* DEXTRA Dashboard — core runtime: utils, session, permissions, API bridge, router. */
(function () {
  'use strict';
  var D = (window.DEXTRA = window.DEXTRA || {});

  var API = 'http://127.0.0.1:8765';
  var TOKEN_KEY = 'dextra_ops_token';

  /* ---------------- utils ---------------- */
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function attr(s) { return esc(s).replace(/`/g, '&#96;'); }
  function shortId(s) { var v = String(s === undefined || s === null ? '' : s); return v.length > 16 ? v.slice(0, 12) + '\u2026' : v; }
  function idSpan(s, cls) { var v = String(s === undefined || s === null ? '' : s); if (!v) return '<span class="faint">tidak tersedia</span>'; return '<span class="mono id-short ' + (cls || '') + '" title="' + esc(v) + '">' + esc(shortId(v)) + '</span>'; }
  function fmtDate(iso) {
    if (!iso) return 'tidak tersedia';
    try { return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }); }
    catch (e) { return String(iso); }
  }
  function fmtDay(iso) {
    if (!iso) return 'tidak tersedia';
    try { return new Date(iso).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (e) { return String(iso); }
  }
  function fmtTime(iso) {
    if (!iso) return 'tidak tersedia';
    try { return new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB'; }
    catch (e) { return String(iso); }
  }
  function rel(iso) {
    if (!iso) return 'tidak tersedia';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return 'tidak tersedia';
    var m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return 'baru saja';
    if (m < 60) return m + ' mnt lalu';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' jam lalu';
    var d = Math.floor(h / 24);
    if (d === 1) return 'kemarin';
    if (d < 7) return d + ' hari lalu';
    return fmtDay(iso);
  }
  function initials(name) {
    return String(name || '?').split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
  }
  function debounce(fn, ms) {
    var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms || 200); };
  }
  function qs(name, fallback) {
    var v = new URLSearchParams(location.search).get(name);
    return v === null ? fallback : v;
  }
  function csv(rows) {
    return rows.map(function (r) {
      return r.map(function (c) { var s = String(c === undefined || c === null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\n');
  }
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'html') el.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== false) el.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }

  /* ---------------- status vocabulary ---------------- */
  var STATUS = {
    DRAFT: { label: 'Draf', tone: 'outline', icon: 'edit_note', desc: 'Belum diajukan untuk validasi.' },
    READY: { label: 'Siap Ditinjau', tone: 'warning', icon: 'pending_actions', desc: 'Lolos validasi, menunggu keputusan manusia.' },
    NEEDS_REVIEW: { label: 'Perlu Tinjauan', tone: 'warning', icon: 'rate_review', desc: 'Ada temuan yang butuh perhatian manusia.' },
    BLOCKED: { label: 'Diblokir', tone: 'danger', icon: 'block', desc: 'Kebijakan memblokir eksekusi.' },
    APPROVED: { label: 'Disetujui', tone: 'success', icon: 'verified', desc: 'Mandat terbit, eksekusi belum berjalan.' },
    REJECTED: { label: 'Ditolak', tone: 'danger', icon: 'cancel', desc: 'Ditolak oleh manusia.' },
    EXECUTED: { label: 'Terlaksana', tone: 'success', icon: 'check_circle', desc: 'Dieksekusi dengan mandat.' }
  };
  var RISK = {
    low: { label: 'Risiko rendah', tone: 'success' },
    medium: { label: 'Risiko sedang', tone: 'warning' },
    high: { label: 'Risiko tinggi', tone: 'danger' },
    critical: { label: 'Risiko kritis', tone: 'danger' }
  };
  var MANDATE_STATUS = {
    active: { label: 'Aktif', tone: 'success' },
    expired: { label: 'Kedaluwarsa', tone: 'outline' },
    revoked: { label: 'Dicabut', tone: 'danger' }
  };

  var ACTORS = {
    workforce_dispatcher: 'Workforce Dispatcher', ea: 'Executive Assistant', ao: 'Administrative Officer',
    adversarial_reviewer: 'Adversarial Reviewer', policy_validator: 'Policy Validator',
    executor: 'Executor', mandate_engine: 'Mandate Engine', audit_log: 'Audit Log', system: 'Sistem'
  };
  function actorName(id) { if (ACTORS[id]) return ACTORS[id]; if (!id) return 'sistem'; return /^\w+(_\w+)+$/.test(id) ? id.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }) : id; }

  /* readable labels for audit event types, shared by audit trail / activity rails */
  var EVENTS = {
    request_received: 'Permintaan diterima',
    intent_interpreted: 'Niat dipecah',
    specialist_assigned: 'Spesialis ditugaskan',
    plan_drafted: 'Rencana disusun',
    policy_validated: 'Validasi kebijakan',
    policy_blocked: 'Diblokir kebijakan',
    adversarial_review: 'Sidik adversarial',
    approval_granted: 'Disetujui manusia',
    approval_rejected: 'Ditolak manusia',
    revision_requested: 'Revisi diminta',
    mandate_issued: 'Mandat terbit',
    mandate_revoked: 'Mandat dicabut',
    action_executed: 'Tindakan dieksekusi',
    plan_created: 'Plan dibuat',
    /* "diakui adapter", bukan "diterima manusia": transport palsu juga menjawab
       ok, dan dashboard tidak boleh menyiratkan lebih dari itu. */
    alert_dispatched: 'Notifikasi diakui adapter',
    alert_failed: 'Notifikasi gagal',
    audit_recorded: 'Dicatat di audit'
  };
  function reasonLabel(code) { var v = String(code || ''); return v.replace(/[_-]+/g, ' ').trim() || 'tidak tersedia'; }
  function eventLabel(type) {
    return EVENTS[type] || String(type || '').replace(/_/g, ' ');
  }
  function eventTone(type) {
    if (/block|reject|revoke/.test(type)) return 'danger';
    if (/granted|issued|executed|validated/.test(type)) return 'success';
    if (/revis|clarif/.test(type)) return 'warning';
    return '';
  }

  function badge(label, tone, dot) {
    return '<span class="badge badge--' + (tone || '') + '">' + (dot ? '<i class="dot"></i>' : '') + esc(label) + '</span>';
  }
  function statusBadge(s) {
    var m = STATUS[s] || { label: s || 'tidak tersedia', tone: '' };
    return '<span class="badge badge--' + m.tone + '">' + esc(m.label) + '</span>';
  }
  function riskBadge(r) {
    var m = RISK[r] || RISK.low;
    return '<span class="badge badge--' + m.tone + '">' + esc(m.label) + '</span>';
  }
  function mandateBadge(s) {
    var m = MANDATE_STATUS[s] || { label: s, tone: '' };
    return '<span class="badge badge--' + m.tone + '">' + esc(m.label) + '</span>';
  }

  /* ---------------- session & permissions ---------------- */
  var ROLE_LABEL = {
    operations_manager: 'Operations Manager', governance_lead: 'Governance Lead',
    legal_reviewer: 'Legal Reviewer', finance_approver: 'Finance Approver',
    requester: 'Requester', auditor: 'Auditor', org_admin: 'Organization Admin'
  };

  /*
   * Session.
   *
   * `user` is a DISPLAY persona. It is not an identity and carries no authority:
   * the server never receives it, so it cannot be the basis of any decision.
   * What actually decides is `serverCapabilities`, reported by the MCP server
   * for the token this browser authenticated with (get_caller_context).
   *
   * In demo mode there is no server, so the simulated permission matrix is used.
   * Demo mode says so on every screen that uses it.
   */
  var session = {
    user: {
      id: 'user_001', name: 'Farhan Pratama', role: 'operations_manager',
      title: 'Operations Manager', dept: 'Operasi', org: 'Kenari Group'
    },
    scope: null,
    serverCapabilities: null,
    serverUnbacked: null,
    serverTools: null,
    /* The person the server binds to this token, or null. Server-stated only. */
    principal: null,

    applyServerContext: function (ctx) {
      if (!ctx) {
        this.scope = null;
        this.serverCapabilities = null;
        this.serverUnbacked = null;
        this.serverTools = null;
        this.principal = null;
        return;
      }
      this.scope = typeof ctx.scope === 'string' ? ctx.scope : null;
      this.serverCapabilities = Array.isArray(ctx.capabilities) ? ctx.capabilities.slice() : [];
      this.serverUnbacked = Array.isArray(ctx.unbacked_capabilities) ? ctx.unbacked_capabilities.slice() : [];
      this.serverTools = Array.isArray(ctx.tools) ? ctx.tools.slice() : [];
      this.principal = ctx.principal && typeof ctx.principal === 'object' ? ctx.principal : null;
    },

    /* True when the browser is relying on the simulated matrix instead of the server. */
    simulated: function () { return this.serverCapabilities === null; },

    /*
     * Three outcomes, and the distinction is the whole point:
     *   granted     — the server says this scope holds it
     *   denied      — the capability exists, this scope does not hold it
     *   unavailable — the server implements no authorization for it at all
     * "unavailable" is not a refusal. Rendering it as one would claim a decision
     * that was never made.
     */
    capState: function (cap) {
      if (!cap) return 'granted';
      if (this.serverCapabilities) {
        if (this.serverCapabilities.indexOf(cap) >= 0) return 'granted';
        if (this.serverUnbacked && this.serverUnbacked.indexOf(cap) >= 0) return 'unavailable';
        return 'denied';
      }
      var row = (D.demo.permMatrix || {})[this.user.role] || {};
      var v = row[cap];
      return (v === 'yes' || v === 'lim') ? 'granted' : 'denied';
    },

    can: function (cap) { return this.capState(cap) === 'granted'; },

    limited: function (cap) {
      if (this.serverCapabilities) return false; /* the server does not model partial grants */
      var row = (D.demo.permMatrix || {})[this.user.role] || {};
      return row[cap] === 'lim';
    },

    /*
     * Identity as the server understands it, or the demo persona. Never mixed.
     *
     * Three states, not two:
     *   principal present — the server binds a named person to this token, so
     *                       the name and role come from the roster, not from `user`
     *   live, no principal — the server authenticated a scope but binds nobody;
     *                       say so instead of inventing a name
     *   demo             — the display persona, which never reaches the server
     */
    hasPrincipal: function () {
      return this.principal !== null && this.principal !== undefined;
    },

    roleLabel: function () {
      if (this.hasPrincipal()) {
        return (ROLE_LABEL[this.principal.role] || this.principal.role) + ' · ' + this.scope;
      }
      if (this.serverCapabilities) return 'Token ' + this.scope + ' · server';
      return ROLE_LABEL[this.user.role] || this.user.role;
    },

    /*
     * What to put in the user chip. In live mode without a principal there is no
     * person behind the token — the server authenticates a scope, and the demo
     * persona's name is not an identity that exists anywhere. Printing "Farhan
     * Pratama" next to a live session would attribute real authority to a
     * fictional person, so the chip shows the scope instead.
     */
    displayName: function () {
      if (this.hasPrincipal()) return this.principal.display_name;
      if (this.serverCapabilities) return 'Token ' + this.scope;
      return this.user.name;
    },

    /* Second line of the user chip: who is bound, or what backs the session. */
    subtitle: function () {
      if (this.hasPrincipal()) return this.principal.role;
      if (this.serverCapabilities) {
        return 'server · ' + this.serverCapabilities.length + ' kapabilitas';
      }
      return ROLE_LABEL[this.user.role] || this.user.role;
    },

    /*
     * The resolvable id behind the session. The persona's e-mail is demo data
     * and must never be shown as a real account.
     */
    contactLine: function () {
      if (this.hasPrincipal()) return this.principal.principal_id;
      if (this.serverCapabilities) return 'tanpa identitas per orang';
      return this.user.email || '';
    },

    /*
     * The id to record as the approver. When the server binds a principal, that
     * is the only correct answer — it is what the server will record anyway.
     * Otherwise record the authority that actually decided, never 'user_001':
     * a name no system can resolve and nobody can be held to.
     */
    identityId: function () {
      if (this.hasPrincipal()) return this.principal.principal_id;
      if (this.serverCapabilities) return 'scope:' + this.scope;
      return this.user.id;
    },

    identityLine: function () {
      if (this.hasPrincipal()) {
        return 'Masuk sebagai ' + this.principal.display_name + '. Nama ini terikat pada token sesi oleh server.';
      }
      if (this.serverCapabilities) {
        return 'Masuk dengan token sesi, tanpa nama per orang. Token membawa izin, bukan nama pengguna.';
      }
      /* No server context. Say which one is missing instead of calling an
       * authenticated session a "demo persona". */
      if (D.store && D.store.mode === 'live') {
        return 'Sesi server aktif, tetapi konteks pemanggil belum diterima: ' +
          'data work package, mandat, eksekusi, dan audit tidak terbaca.';
      }
      return 'Mode demo: persona contoh, bukan identitas terautentikasi.';
    }
  };

  /*
   * Audit `detail` is a Record<string,string> per AuditEventSchema, but several
   * views rendered it with esc() as if it were a string, which prints
   * "[object Object]". Flatten it once, here, and let every caller share it.
   */
  function detailText(d) {
    if (d === null || d === undefined) return '';
    if (typeof d === 'string') return d;
    if (typeof d === 'number' || typeof d === 'boolean') return String(d);
    if (Array.isArray(d)) return d.map(detailText).filter(Boolean).join(' · ');
    if (typeof d === 'object') {
      return Object.keys(d).map(function (k) {
        var v = d[k];
        var s = (v === null || v === undefined) ? 'tidak tersedia'
          : (typeof v === 'object' ? JSON.stringify(v) : String(v));
        return k + '=' + s;
      }).join(' · ');
    }
    return String(d);
  }

  /* ---------------- API bridge ----------------
     Transport tinggal di packages/api-client/src/api-client.js. Berkas ini hanya
     merakitnya; kalau bridge tidak dimuat, gagal keras alih-alih diam-diam
     mengarang perilaku lain. */
  if (!window.DEXTRA_API || typeof window.DEXTRA_API.create !== 'function') {
    throw new Error('packages/api-client tidak dimuat sebelum core.js');
  }
  /* REST base HANYA dari resolver api-client (window.DEXTRA_CONFIG.apiBase,
   * '' = same-origin) — sama seperti enterprise/api.js. baseUrl di bawah
   * adalah gateway MCP, bukan asal-usul URL REST. */
  var createOpts = { baseUrl: API, tokenKey: TOKEN_KEY };
  if (typeof window.DEXTRA_API.resolveApiBase === 'function') {
    createOpts.restUrl = window.DEXTRA_API.resolveApiBase();
  }
  var api = window.DEXTRA_API.create(createOpts);

  /* ---------------- REST adapter (satu transport untuk UI inti) ----------------
   * D.api.call(toolName, args) adalah interface publik lama dan TIDAK berubah:
   * views memanggil nama tool, adapter di bawah menerjemahkannya ke REST
   * FastAPI dan mengembalikan bentuk data yang sama persis dengan handler MCP
   * (apps/mcp-server/src/handlers.ts: mapPlan/mapMandate/mapExecution/
   * mapAuditEvent/mapSpecialist/mapOrgRules, urutan audit, ringkasan eksekusi).
   * Jadi store/views tidak berubah; hanya jaringan di bawahnya yang pindah.
   *
   * Mode ditentukan boot (lihat D.boot):
   *   api._restMode === true  -> semua tool di bawah dipetakan ke REST.
   *   api._restMode === false -> fallback lama: token ops MCP tanpa sesi REST,
   *     api.call diteruskan ke gateway MCP persis seperti sebelum ini.
   * Tool tanpa padanan REST menolak dengan error eksplisit; tidak ada
   * panggilan MCP diam-diam dari jalur REST, terutama untuk mutasi. */
  var rawMcpCall = api.call.bind(api);
  api._rawMcpCall = rawMcpCall;
  api._restMode = true;

  function restQs(params) {
    var parts = [];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v !== null && v !== undefined && v !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function restGet(path, params) { return api.rest('GET', '/api/v1' + path + restQs(params)); }
  function restPost(path, body) { return api.rest('POST', '/api/v1' + path, body || {}); }
  /* Backend membatasi limit per halaman (plans 100, mandates/executions 200,
   * audit 500); handler MCP mengambil semua halaman sampai cap. Samakan:
   * halaman diteruskan sampai halaman pendek atau cap tercapai. */
  function fetchAllItems(path, params, pageSize, cap) {
    var out = [], offset = 0;
    cap = cap || 500;
    function next() {
      var q = Object.assign({}, params || {}, { limit: pageSize, offset: offset });
      return restGet(path, q).then(function (d) {
        var items = (d && d.items) || [];
        out = out.concat(items);
        offset += items.length;
        if (items.length === pageSize && out.length < cap) return next();
        return { items: out.slice(0, cap), truncated: out.length > cap || (items.length === pageSize && out.length >= cap) };
      });
    }
    return next();
  }
  function isRec(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function str(v) { return typeof v === 'string' && v !== '' ? v : undefined; }
  function prefixedPlanHash(hash) {
    if (typeof hash !== 'string' || hash === '') return undefined;
    return hash.indexOf('sha256:') === 0 ? hash : 'sha256:' + hash;
  }
  /* Backend plan status -> status kontrak yang views/UI kenal (persis
   * PLAN_STATUS_TO_CONTRACT di handlers.ts): received->DRAFT,
   * approved->READY, partially_approved->NEEDS_REVIEW, rejected->BLOCKED.
   * Nilai backend lain (termasuk nilai kontrak yang sudah benar) diteruskan
   * apa adanya; counts()/displayStatus() di store menangani sisanya. */
  var PLAN_STATUS_TO_CONTRACT = { received: 'DRAFT', approved: 'READY', partially_approved: 'NEEDS_REVIEW', rejected: 'BLOCKED' };
  function mapPlan(row) {
    var rawStatus = (row && typeof row.status === 'string') ? row.status : '';
    var mapped = {
      plan_id: row && row.plan_id, request_id: row && row.request_id,
      created_at: row && row.created_at,
      status: PLAN_STATUS_TO_CONTRACT[rawStatus] || rawStatus,
      intent: '', actions: (row && Array.isArray(row.actions)) ? row.actions : [],
      findings: (row && Array.isArray(row.findings)) ? row.findings : []
    };
    var hash = prefixedPlanHash(row && row.plan_hash);
    if (hash !== undefined) mapped.plan_hash = hash;
    return mapped;
  }
  var MANDATE_STATUS_TO_CONTRACT = { issued: 'active', approved: 'active', executing: 'active' };
  function mapMandate(row) {
    var rawStatus = (row && typeof row.status === 'string') ? row.status : '';
    var mapped = {
      mandate_id: row && row.id, plan_id: row && row.plan_id,
      approval_id: (row && row.approval_id) || '', issued_at: row && row.issued_at,
      expires_at: row && row.expires_at,
      allowed_action_ids: str(row && row.action_id) ? [row.action_id] : [],
      allowed_action_types: str(row && row.action_type) ? [row.action_type] : [],
      status: MANDATE_STATUS_TO_CONTRACT[rawStatus] || rawStatus,
      issued_by: str(row && row.approver_id) || ''
    };
    var owner = str(row && row.owner_principal_id);
    if (owner !== undefined) mapped.owner_principal_id = owner;
    return mapped;
  }
  var EXECUTION_STATUS_TO_CONTRACT = { succeeded: 'sent', failed: 'failed', running: 'queued', pending: 'queued', blocked: 'blocked' };
  function parseResultJson(row) {
    var raw = row && row.result;
    if (typeof raw === 'string') {
      try { var p = JSON.parse(raw); return (p && typeof p === 'object') ? p : {}; } catch (e) { return {}; }
    }
    return (raw && typeof raw === 'object') ? raw : {};
  }
  function mapExecution(row) {
    var rawStatus = (row && typeof row.status === 'string') ? row.status : '';
    var result = parseResultJson(row);
    var evidence = { provider: str(result.provider) || str(row && row.adapter) || 'outbox' };
    if (str(result.result_id)) evidence.result_id = result.result_id;
    if (str(result.path)) evidence.outbox_path = result.path;
    evidence.note = 'backend_status:' + rawStatus;
    var mapped = {
      execution_id: row && row.id, mandate_id: row && row.mandate_id,
      action_id: row && row.action_id,
      result: EXECUTION_STATUS_TO_CONTRACT[rawStatus] || 'queued',
      reason_code: str(result.code) || null, evidence: evidence
    };
    if (str(row && row.started_at)) mapped.executed_at = row.started_at;
    if (row && typeof row.duration_ms === 'number') {
      mapped.usage = { provider: evidence.provider, model: null, tokens_in: null, tokens_out: null, cost_usd: null, latency_ms: row.duration_ms };
    }
    return mapped;
  }
  function summarizeExecutions(rows) {
    var byResult = { sent: 0, blocked: 0, failed: 0, queued: 0 }, latencies = [];
    var tokenRows = 0, tokensIn = 0, tokensOut = 0, costRows = 0, costTotal = 0;
    var costBySource = { provider_reported: 0, rate_card: 0, unknown: 0 };
    rows.forEach(function (row) {
      if (typeof row.result === 'string' && row.result in byResult) byResult[row.result] += 1;
      var usage = row.usage;
      if (!usage || typeof usage !== 'object') return;
      if (typeof usage.latency_ms === 'number') latencies.push(usage.latency_ms);
      if (usage.tokens_in !== null && usage.tokens_out !== null && typeof usage.tokens_in === 'number' && typeof usage.tokens_out === 'number') { tokenRows++; tokensIn += usage.tokens_in; tokensOut += usage.tokens_out; }
      if (typeof usage.cost_usd === 'number') {
        costRows++; costTotal += usage.cost_usd;
        if (usage.cost_source === 'provider_reported' || usage.cost_source === 'rate_card') costBySource[usage.cost_source]++; else costBySource.unknown++;
      }
    });
    var sorted = latencies.slice().sort(function (a, b) { return a - b; });
    function pct(p) { if (!sorted.length) return null; var rank = Math.ceil((p / 100) * sorted.length) - 1; return sorted[Math.min(Math.max(rank, 0), sorted.length - 1)]; }
    return {
      total: rows.length, by_result: byResult,
      dispatch_rate: rows.length === 0 ? null : (byResult.sent || 0) / rows.length,
      latency: { scope: 'adapter_call', measured: sorted.length, p50_ms: pct(50), p95_ms: pct(95), max_ms: sorted.length ? sorted[sorted.length - 1] : null },
      tokens: { measured: tokenRows, input: tokensIn, output: tokensOut, total: tokensIn + tokensOut },
      cost_usd: { measured: costRows, total: costTotal, by_source: costBySource }
    };
  }
  var AUDIT_ACTOR_TO_CONTRACT = { agent: 'agent', dashboard: 'dashboard', executor: 'executor', service: 'service', user: 'dashboard', ops: 'executor', system: 'service' };
  function mapAuditEvent(row) {
    var rawType = str(row && row.event_type) || '', rawActor = str(row && row.actor) || '';
    var detail = {}, rawDetail = (row && isRec(row.detail)) ? row.detail : {};
    Object.keys(rawDetail).forEach(function (k) { var v = rawDetail[k]; detail[k] = typeof v === 'string' ? v : JSON.stringify(v); });
    if (rawActor !== '' && AUDIT_ACTOR_TO_CONTRACT[rawActor] !== undefined && AUDIT_ACTOR_TO_CONTRACT[rawActor] !== rawActor) detail._actor_raw = rawActor;
    if (str(row && row.action)) detail._action = row.action;
    if (str(row && row.resource)) detail._resource = row.resource;
    if (str(row && row.decision)) detail._decision = row.decision;
    if (str(row && row.scope)) detail._scope = row.scope;
    if (row && typeof row.seq === 'number') detail._seq = String(row.seq);
    if (str(row && row.correlation_id)) detail._correlation_id = row.correlation_id;
    var mapped = { event_id: row && row.id, at: row && row.at, type: rawType, actor: AUDIT_ACTOR_TO_CONTRACT[rawActor] || 'service', detail: detail };
    if (str(row && row.plan_id)) mapped.plan_id = row.plan_id;
    if (str(row && row.mandate_id)) mapped.mandate_id = row.mandate_id;
    if (str(row && row.execution_id)) mapped.action_id = row.execution_id;
    if (str(rawDetail.plan_hash)) mapped.plan_hash = rawDetail.plan_hash;
    if (str(rawDetail.code)) mapped.reason_code = rawDetail.code;
    if (str(row && row.entry_hash)) mapped.hash = row.entry_hash;
    return mapped;
  }
  function mapSpecialist(row) {
    var mapped = {};
    var slug = str(row && row.slug) || str(row && row.id); if (slug !== undefined) mapped.id = slug;
    var name = str(row && row.display_name) || str(row && row.name); if (name !== undefined) mapped.name = name;
    var role = str(row && row.agent_type) || str(row && row.role); if (role !== undefined) mapped.role = role;
    if (row && Array.isArray(row.capabilities)) mapped.tools = row.capabilities.filter(function (t) { return typeof t === 'string'; });
    else if (row && Array.isArray(row.tools)) mapped.tools = row.tools.filter(function (t) { return typeof t === 'string'; });
    return mapped;
  }
  function mapOrgRules(raw) {
    var src = isRec(raw && raw.org) ? raw.org : isRec(raw && raw.settings) ? Object.assign({}, raw.settings, raw) : isRec(raw) ? raw : {};
    var mapped = {};
    if (str(src.org_id)) mapped.org_id = src.org_id;
    if (Array.isArray(src.timezones)) { var zones = src.timezones.filter(function (z) { return typeof z === 'string' && z !== ''; }); if (zones.length) mapped.timezones = zones; }
    if (isRec(src.office_hours) && str(src.office_hours.start) && str(src.office_hours.end)) mapped.office_hours = { start: src.office_hours.start, end: src.office_hours.end };
    if (src.friday_prayer === null) mapped.friday_prayer = null;
    else if (isRec(src.friday_prayer) && str(src.friday_prayer.start) && str(src.friday_prayer.end)) mapped.friday_prayer = { start: src.friday_prayer.start, end: src.friday_prayer.end };
    if (Array.isArray(src.holidays)) mapped.holidays = src.holidays.filter(function (hh) { return typeof hh === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hh); });
    if (str(src.approval_matrix_version)) mapped.approval_matrix_version = src.approval_matrix_version;
    if (str(src.contract_version)) mapped.contract_version = src.contract_version;
    return mapped;
  }
  function canonicalSerialize(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canonicalSerialize).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonicalSerialize(v[k]); }).join(',') + '}';
  }
  /* Draft action -> backend action; sama dengan toBackendAction di handlers.ts. */
  function toBackendAction(rawAction, index) {
    var raw = isRec(rawAction) ? rawAction : {};
    var target = isRec(raw.target) ? raw.target : null;
    var schedule = isRec(raw.schedule) ? raw.schedule : null;
    var content = isRec(raw.content) ? raw.content : null;
    var params = isRec(raw.params) ? Object.assign({}, raw.params) : {};
    var actionType = typeof raw.action_type === 'string' ? raw.action_type : '';
    if (target) params.target = target;
    if (schedule) params.schedule = schedule;
    if (content) params.content = content;
    var to = params.to !== undefined ? params.to : (target && (target.masked_address !== undefined ? target.masked_address : target.address !== undefined ? target.address : target.email !== undefined ? target.email : target.to));
    if (to !== undefined && params.to === undefined) params.to = to;
    if (params.subject === undefined && content && content.subject !== undefined) params.subject = content.subject;
    if (params.body === undefined && content && content.body !== undefined) params.body = content.body;
    if (params.title === undefined && content && content.subject !== undefined) params.title = content.subject;
    if (params.detail === undefined && actionType === 'create_task' && content && content.body !== undefined) params.detail = content.body;
    var start = schedule && (schedule.start_at !== undefined ? schedule.start_at : schedule.start);
    if (params.start === undefined && start !== undefined) params.start = start;
    if (params.end_at === undefined && schedule && schedule.end_at !== undefined) params.end_at = schedule.end_at;
    var tz = schedule && (schedule.timezone !== undefined ? schedule.timezone : schedule.tz);
    if (params.timezone === undefined && tz !== undefined) params.timezone = tz;
    if (params.channel === undefined && target && target.channel !== undefined) params.channel = target.channel;
    if (params.risk === undefined && raw.risk !== undefined) params.risk = raw.risk;
    return {
      action_id: (typeof raw.action_id === 'string' && raw.action_id !== '') ? raw.action_id : 'action_' + ('00' + (index + 1)).slice(-3),
      action_type: actionType, params: params,
      source_ref: isRec(raw.source_ref) ? raw.source_ref : { origin: 'mcp_create_plan' }
    };
  }
  function recipientsOf(rawAction, params) {
    var out = [];
    function push(v) {
      if (typeof v === 'string' && v !== '') out.push(v);
      else if (Array.isArray(v)) v.forEach(push);
      else if (isRec(v)) {
        var a = v.masked_address !== undefined ? v.masked_address : v.address !== undefined ? v.address : v.email !== undefined ? v.email : v.to;
        if (typeof a === 'string' && a !== '') out.push(a);
        else if (typeof v.contact_id === 'string' && v.contact_id !== '') out.push(v.contact_id);
      }
    }
    ['recipients', 'to', 'recipient', 'emails', 'attendees', 'cc'].forEach(function (k) { push(params[k]); });
    push(params.target); push(rawAction && rawAction.target);
    return out.filter(function (v, i) { return out.indexOf(v) === i; });
  }
  function unmapped(tool) {
    var e = new Error('Tool ' + tool + ' tidak dipetakan ke REST dan tidak ada endpoint backend untuk itu; panggilan ditolak, bukan difabrikasi.');
    e.code = 'TOOL_UNMAPPED_REST';
    return Promise.reject(e);
  }

  api.call = function (tool, args) {
    args = args || {};
    if (api._restMode === false) return rawMcpCall(tool, args);
    switch (tool) {
      case 'get_caller_context':
        return restGet('/permissions').catch(function (e) {
          /* Baca konteks saja yang boleh fallback ke token ops: login ops
           * (views/auth.js) memverifikasi token sebelum sesi REST ada. */
          if (api.token()) return rawMcpCall(tool, args);
          throw e;
        });
      case 'get_org_rules':
        return restGet('/org-rules').then(mapOrgRules);
      case 'find_precedent':
        /* Tidak ada endpoint preseden di backend (sama dengan handler MCP). */
        return Promise.reject(new Error('find_precedent has no backend source: no precedent endpoint exists in the DEXTRA API yet.'));
      case 'list_plans': {
        var backendStatus = args.status ? (({ DRAFT: 'received', READY: 'approved', NEEDS_REVIEW: 'partially_approved', BLOCKED: 'rejected' })[args.status] || args.status) : null;
        var limit = typeof args.limit === 'number' ? args.limit : 100;
        var offset = typeof args.offset === 'number' ? args.offset : 0;
        return fetchAllItems('/office-agent/plans', { status: backendStatus, q: args.q || null }, 100, 1000).then(function (f) {
          var mapped = f.items.map(mapPlan).filter(function (p) {
            return (!args.requester_id || p.requester_id === args.requester_id) && (!args.assignee_id || p.assignee_id === args.assignee_id);
          });
          return { plans: mapped.slice(offset, offset + limit), total: mapped.length, offset: offset, limit: limit, truncated: !!f.truncated };
        });
      }
      case 'get_plan':
        return restGet('/office-agent/plans/' + encodeURIComponent(String(args.plan_id || '')))
          .then(function (d) { return { plan: mapPlan(d) }; })
          .catch(function (e) { if (e && e.status === 404) return { plan: null }; throw e; });
      case 'list_mandates': {
        var mLimit = typeof args.limit === 'number' ? args.limit : 100;
        var mOffset = typeof args.offset === 'number' ? args.offset : 0;
        var mStatus = (!args.status || args.status === 'active') ? null : args.status;
        return fetchAllItems('/mandates', { status: mStatus, q: args.q || null, mandate_id: args.mandate_id || null, action_id: args.action_id || null }, 200, 1000).then(function (f) {
          var mapped = f.items.map(mapMandate);
          var filtered = args.status ? mapped.filter(function (m) { return m.status === args.status; }) : mapped;
          return { mandates: filtered.slice(mOffset, mOffset + mLimit), total: filtered.length, offset: mOffset, limit: mLimit, truncated: !!f.truncated };
        });
      }
      case 'get_mandate':
        return restGet('/mandates/' + encodeURIComponent(String(args.mandate_id || '')))
          .then(function (d) { return { mandate: mapMandate(d) }; })
          .catch(function (e) { if (e && e.status === 404) return { mandate: null }; throw e; });
      case 'list_executions': {
        var eLimit = typeof args.limit === 'number' ? args.limit : 100;
        var eOffset = typeof args.offset === 'number' ? args.offset : 0;
        return fetchAllItems('/executions', { q: args.q || null, mandate_id: args.mandate_id || null, action_id: args.action_id || null }, 200, 1000).then(function (f) {
          var mapped = f.items.map(mapExecution);
          return { executions: mapped.slice(eOffset, eOffset + eLimit), total: mapped.length, offset: eOffset, limit: eLimit, summary: summarizeExecutions(mapped), truncated: !!f.truncated };
        });
      }
      case 'get_audit_log': {
        var aLimit = typeof args.limit === 'number' ? args.limit : 50;
        var aOffset = typeof args.offset === 'number' ? args.offset : 0;
        return fetchAllItems('/audit-events', { q: args.q || null }, 500, 500).then(function (f) {
          var all = f.items.map(mapAuditEvent).reverse();
          return restGet('/audit-events/verify').then(function (v) { return { all: all, f: f, v: v }; }, function () { return { all: all, f: f, v: null }; });
        }).then(function (r) {
          var v = r.v;
          var brokenSeq = (v && typeof v.broken_at_seq === 'number') ? v.broken_at_seq : null;
          var checked = (v && typeof v.checked === 'number') ? v.checked : 0;
          var integrity = v ? {
            verified: v.ok ? checked : brokenSeq !== null ? Math.max(0, brokenSeq - 1) : 0,
            unchained: 0, broken_at: brokenSeq !== null ? String(brokenSeq) : null,
            broken_index: brokenSeq !== null ? brokenSeq - 1 : null, malformed_at: null,
            checkpoint: null, checkpoint_status: 'missing', ok: !!v.ok, backend_verify: v
          } : { verified: 0, unchained: 0, broken_at: null, broken_index: null, malformed_at: null, checkpoint: null, checkpoint_status: 'missing', ok: false, backend_verify_available: false };
          var end = Math.max(0, r.all.length - aOffset), start = Math.max(0, end - aLimit);
          var out = { events: r.all.slice(start, end), total: r.all.length, scanned: r.f.items.length, offset: aOffset, limit: aLimit, integrity: integrity };
          if (r.f.truncated) out.truncated = true;
          return out;
        });
      }
      case 'list_specialists':
        return restGet('/agents').then(function (d) {
          var items = Array.isArray(d && d.items) ? d.items : Array.isArray(d) ? d : [];
          var specialists = items.map(mapSpecialist);
          return { specialists: specialists, total: specialists.length };
        });
      case 'request_approval_challenge': {
        if (!args.plan_id) return Promise.reject(new Error('plan_id is required.'));
        return restGet('/office-agent/plans/' + encodeURIComponent(String(args.plan_id))).then(function (d) {
          var plan = mapPlan(d);
          return restPost('/approvals/challenges', { plan_id: args.plan_id }).then(function (r) {
            var out = { challenge_id: r.challenge_id, expires_at: r.expires_at, plan_id: args.plan_id, approval_token: r.challenge_id + '.' + r.code };
            if (plan.plan_hash) out.plan_hash = plan.plan_hash;
            return out;
          });
        });
      }
      case 'submit_approval': {
        /* Cermin handler MCP: ambil plan tersimpan, cocokkan hash klien bila
         * ada, POST /approvals per aksi; approval_token hanya pada aksi
         * pertama (single-use); kegagalan per aksi menghentikan loop. */
        var decisionMap = { approve: 'approved', reject: 'rejected', revise: 'revision' };
        var backendDecision = decisionMap[args.decision];
        if (!args.plan_id) return Promise.reject(new Error('plan_id is required.'));
        if (!backendDecision) return Promise.reject(new Error('decision must be one of: approve, reject, revise.'));
        return restGet('/office-agent/plans/' + encodeURIComponent(String(args.plan_id))).then(function (d) {
          var plan = mapPlan(d);
          var clientHash = typeof args.plan_hash === 'string' ? args.plan_hash.replace(/^sha256:/, '') : '';
          var storedHash = typeof plan.plan_hash === 'string' ? plan.plan_hash.replace(/^sha256:/, '') : '';
          if (clientHash && storedHash && clientHash !== storedHash) throw new Error('PLAN_HASH_MISMATCH: Plan hash mismatch.');
          var actions = Array.isArray(plan.actions) ? plan.actions : [];
          if (!actions.length) throw new Error('INVALID_PLAN: Plan has no actions to submit for approval.');
          var approvalIds = [], mandateIds = [];
          var chain = Promise.resolve();
          actions.forEach(function (action, i) {
            chain = chain.then(function () {
              var body = {
                plan_id: args.plan_id, action_id: action.action_id || '', action_type: action.action_type || '',
                params: isRec(action.params) ? action.params : {}, plan_hash: storedHash,
                decision: backendDecision, reason: typeof args.reason === 'string' ? args.reason : '',
                ttl_minutes: typeof args.ttl_minutes === 'number' ? args.ttl_minutes : 30
              };
              if (i === 0 && args.approval_token) body.approval_token = args.approval_token;
              return restPost('/approvals', body).then(function (r) {
                if (r && r.id) approvalIds.push(r.id);
                if (r && r.mandate_id) mandateIds.push(r.mandate_id);
              }, function (e) { throw new Error('Approval failed for action ' + (action.action_id || ('index_' + i)) + ': ' + (e && e.message)); });
            });
          });
          return chain.then(function () {
            var out = { status: backendDecision === 'approved' ? 'granted' : backendDecision === 'rejected' ? 'rejected' : 'revision_requested' };
            if (approvalIds.length) out.approval_ids = approvalIds;
            if (mandateIds.length) out.mandate_ids = mandateIds;
            if (approvalIds.length === 1) out.approval_id = approvalIds[0];
            if (mandateIds.length === 1) out.mandate_id = mandateIds[0];
            return out;
          });
        });
      }
      case 'execute_action': {
        if (!args.mandate_id || !args.action_id || !args.execution_key) return Promise.reject(new Error('mandate_id, action_id and execution_key are required.'));
        return restPost('/executions', { mandate_id: args.mandate_id, action_id: args.action_id, correlation_id: args.execution_key }).then(function (r) {
          return { result: mapExecution({ id: r.id, mandate_id: args.mandate_id, action_id: args.action_id, status: r.status, adapter: r.adapter, duration_ms: r.duration_ms, started_at: r.started_at, result: r.result }) };
        });
      }
      case 'revoke_mandate': {
        if (!args.mandate_id) return Promise.reject(new Error('mandate_id is required.'));
        return restPost('/mandates/' + encodeURIComponent(String(args.mandate_id)) + '/revoke', { reason: args.reason || 'Revoked via MCP execute path' })
          .then(function (d) { return { mandate: mapMandate(d) }; });
      }
      case 'create_plan': {
        /* Cermin handler MCP: payload backend dari draft, replay idempoten
         * perbandingan actions kanonis, konflik konten = error. */
        var requestId = typeof args.request_id === 'string' ? args.request_id : '';
        if (requestId.length < 4 || requestId.length > 96) return Promise.reject(new Error('request_id is required and must be 4-96 characters.'));
        if (!Array.isArray(args.actions) || args.actions.length < 1 || args.actions.length > 50) return Promise.reject(new Error('actions must be an array of 1-50 actions.'));
        var actions = args.actions.map(toBackendAction);
        if (actions.some(function (a) { return a.action_type === ''; })) return Promise.reject(new Error('each action requires a non-empty action_type.'));
        var planId = (typeof args.plan_id === 'string' && args.plan_id !== '') ? args.plan_id : 'plan_' + requestId.replace(/^req_/, '');
        var submitted = canonicalSerialize(actions);
        function conflict() { return new Error('PLAN_ALREADY_EXISTS: Plan ' + planId + ' already exists for request_id "' + requestId + '" with different content.'); }
        var payload = {
          request_id: requestId, plan_id: planId,
          source: Object.assign({ origin: 'mcp_create_plan' },
            typeof args.intent === 'string' && args.intent !== '' ? { intent: args.intent } : {},
            typeof args.assignee_id === 'string' && args.assignee_id !== '' ? { assignee_id: args.assignee_id } : {}),
          document: {}, actions: actions, findings: [], validation: { origin: 'mcp_create_plan' }
        };
        return restGet('/office-agent/plans/' + encodeURIComponent(planId)).then(function (existing) {
          if (canonicalSerialize(existing.actions || []) === submitted) return { plan: mapPlan(existing), idempotent_replay: true };
          throw conflict();
        }).catch(function (e) {
          if (e && e.status !== 404) throw e;
          return null;
        }).then(function (replayed) {
          if (replayed) return replayed;
          return restPost('/office-agent/plans', payload).then(function (d) {
            if (canonicalSerialize(d.actions || []) !== submitted) throw conflict();
            return { plan: mapPlan(d) };
          });
        });
      }
      case 'validate_plan': {
        /* Evaluasi per aksi ke POST /policies/evaluate; tidak mempersist plan.
         * is_holiday/is_friday_prayer/contains_injection tidak diturunkan di
         * klien (gap 6: deteksi injeksi harus server-side) — dikirim false,
         * dan evidence menamakannya, bukan menyembunyikannya. */
        var inputPlan = isRec(args.plan) ? args.plan : {};
        var rawActions = Array.isArray(inputPlan.actions) ? inputPlan.actions : [];
        var findings = [], perAction = [], sawDeny = false, sawReview = false;
        var vChain = Promise.resolve();
        rawActions.forEach(function (rawAction) {
          var backend = toBackendAction(rawAction, 0);
          var params = isRec(backend.params) ? backend.params : {};
          var recipients = recipientsOf(rawAction, params);
          var at = params.start || params.start_at || params.at || (isRec(params.schedule) ? (params.schedule.start_at || params.schedule.start) : undefined);
          vChain = vChain.then(function () {
            var body = { action_type: backend.action_type, recipients: recipients, recipient_count: recipients.length || 1, plan_id: inputPlan.plan_id || '', contains_injection: false, is_holiday: false, is_friday_prayer: false };
            if (at) body.at = at;
            return restPost('/policies/evaluate', body).then(function (r) {
              var decision = typeof r.decision === 'string' ? r.decision : 'review';
              if (decision === 'deny') sawDeny = true; else if (decision === 'review') sawReview = true;
              var bf = Array.isArray(r.findings) ? r.findings : [];
              bf.forEach(function (f) { findings.push({ code: f.code || 'POLICY_REVIEW', severity: f.decision === 'deny' ? 'blocking' : f.decision === 'review' ? 'warning' : 'info', action_id: backend.action_id, message: f.message || '' }); });
              if (!bf.length && decision !== 'allow') findings.push({ code: r.reason_code || 'POLICY_REVIEW', severity: decision === 'deny' ? 'blocking' : 'warning', action_id: backend.action_id, message: r.detail || '' });
              perAction.push({ action_id: backend.action_id, action_type: backend.action_type, decision: decision, reason_code: r.reason_code || '', recipients_count: recipients.length, notes: ['contains_injection/is_holiday/is_friday_prayer sent as false: not derived client-side (server-side detection is authoritative follow-up)'] });
            });
          });
        });
        return vChain.then(function () {
          var status = sawDeny ? 'BLOCKED' : (sawReview || findings.some(function (f) { return f.severity === 'warning'; })) ? 'NEEDS_REVIEW' : 'READY';
          var plan = Object.assign({}, inputPlan, { actions: rawActions, findings: findings, status: status });
          return { plan: plan, evidence: { persisted: false, evaluator: 'POST /api/v1/policies/evaluate', actions_evaluated: rawActions.length, per_action: perAction } };
        });
      }
      default:
        return unmapped(tool);
    }
  };

  /* ---------------- store (demo + live overlay) ---------------- */
  var store = {
    mode: 'demo',
    /* Which transport actually answered, not which one we hoped for:
     *   'demo' — no server authority at all
     *   'rest' — FastAPI session authenticated; data inti dibaca lewat REST
     *   'mcp'  — fallback: no REST session, gateway accepted this tab's ops token
     */
    transport: 'demo',
    mcpAuthorized: false,
    restAuthorized: false,
    plans: [], mandates: [], audit: [], executions: [], policies: [], org: null,
    executionSummary: null,
    auditIntegrity: null,
    users: [], roles: [], specialists: [], integrations: [], notifications: [], board: [],
    contacts: [], capabilities: [], permMatrix: {}, assistantThread: [],
    overlay: {}, // local prototype mutations (demo only), keyed by plan id

    hydrateDemo: function () {
      var s = D.demo;
      this.plans = s.plans.map(function (p) { return Object.assign({}, p); });
      this.mandates = s.mandates.slice();
      this.audit = s.audit.slice();
      this.executions = s.executions.slice();
      this.policies = s.policies.map(function (p) { return Object.assign({}, p); });
      this.org = s.org;
      this.users = s.users.slice();
      this.roles = s.roles.slice();
      this.specialists = s.specialists.slice();
      this.integrations = s.integrations.slice();
      this.notifications = s.notifications.slice();
      this.board = s.board.map(function (b) { return Object.assign({}, b); });
      this.contacts = s.contacts.slice();
      this.capabilities = s.capabilities;
      this.permMatrix = s.permMatrix;
      this.assistantThread = s.assistantThread.slice();
    },

    /* Kosongkan hanya data yang sumbernya gateway v1. Dipakai saat sesi REST
     * aktif tanpa token ops: layar harus kosong dan menyatakan sebabnya,
     * bukan menampilkan angka contoh sebagai keadaan workspace. */
    clearV1Data: function () {
      this.plans = [];
      this.mandates = [];
      this.audit = [];
      this.executions = [];
      this.policies = [];
      this.specialists = [];
      this.executionSummary = null;
      this.auditIntegrity = null;
    },

    /* live: list_plans / list_mandates are the primary source; the audit-derived
       path stays as a fallback for an older server that only has get-by-id. */
    hydrateLive: function () {
      var self = this;

      var auditP = api.call('get_audit_log', { limit: 500 }).then(function (d) {
        self.audit = (d.events || []).slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
        /*
         * The server's verdict on the hash chain, computed over the whole log.
         * The dashboard must not recompute it from the page it fetched — that
         * would verify 500 events and call it "the audit log".
         */
        self.auditIntegrity = d.integrity || null;
      }).catch(function () { self.audit = []; self.auditIntegrity = null; });

      var plansP = auditP.then(function () {
        return api.call('list_plans', { limit: 200 }).then(function (d) {
          return (d.plans || []).slice();
        }).catch(function () {
          var ids = [];
          self.audit.forEach(function (e) { if (e.plan_id && ids.indexOf(e.plan_id) < 0) ids.push(e.plan_id); });
          return Promise.all(ids.map(function (id) {
            return api.call('get_plan', { plan_id: id }).then(function (r) { return r.plan; }).catch(function () { return null; });
          })).then(function (rows) { return rows.filter(Boolean); });
        });
      });

      var mandatesP = api.call('list_mandates', { limit: 200 }).then(function (d) {
        return (d.mandates || []).map(function (m) {
          return {
            mandate_id: m.mandate_id,
            plan_id: m.plan_id,
            plan_hash: m.plan_hash,
            scope: (m.allowed_action_types || []).join(' · ') + ' · maks risiko ' + m.max_risk,
            issued_by: m.issued_by,
            issued_at: m.issued_at,
            expires_at: m.expires_at,
            status: m.status,
            max_uses: (m.allowed_action_ids || []).length,
            uses: null /* the server does not report consumption; do not invent it */
          };
        });
      }).catch(function () { return null; });

      var executionsP = api.call('list_executions', { limit: 200 }).then(function (d) {
        /*
         * The server computes the summary over the whole filtered set, not over
         * the page it returned. Recomputing it here from the 200 rows we asked
         * for would silently change every number the moment the dataset grows
         * past the limit.
         */
        self.executionSummary = d.summary || null;
        return (d.executions || []).map(function (e) {
          var ev = e.evidence || {};
          return {
            execution_id: e.execution_id,
            plan_id: null, /* filled from the mandate below — the store does not denormalise it */
            action_id: e.action_id,
            mandate_id: e.mandate_id,
            at: e.executed_at,
            result: e.result,
            adapter: self.transport === 'mcp' ? 'mcp' : (ev.provider || e.adapter || 'rest'),
            detail: ev.mock_message_id || ev.mock_event_id || ev.mock_task_id || e.reason_code || 'tidak tersedia',
            /* Was hardcoded 0 — a duration the server never measured. Now the
             * executor's real measurement, or null when the record predates it. */
            duration_ms: e.usage ? e.usage.latency_ms : null,
            usage: e.usage || null
          };
        });
      }).catch(function () { return null; });

      /* The roster is read from the agent definition files, not from demo data.
       * Only the four fields the files actually contain are kept. */
      var specialistsP = api.call('list_specialists', {}).then(function (d) {
  /* */
        return (d.specialists || []).map(function (s) {
          return { id: s.id, name: s.name, role: s.role, limits: s.limits || [], tools: s.tools || [] };
        });
      }).catch(function () { return null; });

      /* Principal is server-bound to the token; null when none — never invent one. */
      var principalP = api.call('get_caller_context', {}).then(function (d) {
        return (d && d.principal) ? d.principal : null;
      }).catch(function () { return null; });

      /* Policies lewat REST langsung (tidak ada tool MCP padanannya).
       * Backend: {items:[{id,slug,title,scope,is_active,versions,
       * current_version,rules_json,created_at,updated_at}], writable}.
       * Dipetakan ke bentuk store yang views baca ({id,name,desc,category,
       * severity,active,scope,updated,by}); severity/category/desc hanya
       * diisi bila rules_json (JSON) benar-benar memuatnya — tidak dikarang.
       * Hanya mengganti roster bila server menjawab (pola specialists). */
      var policiesP = api.rest('GET', '/api/v1/policies').then(function (d) {
        var items = (d && d.items) || [];
        return items.map(function (p) {
          var rules = {};
          try { rules = p.rules_json ? JSON.parse(p.rules_json) : {}; } catch (e) { rules = {}; }
          if (!isRec(rules)) rules = {};
          var out = {
            id: p.slug || p.id, slug: p.slug, title: p.title,
            name: p.title || p.slug || p.id,
            desc: rules.desc || rules.description || '',
            category: rules.category || '',
            active: p.is_active !== false, scope: p.scope || '',
            updated: p.updated_at || p.created_at || null, by: '',
            is_active: p.is_active, versions: p.versions, current_version: p.current_version,
            rules_json: p.rules_json
          };
          if (rules.severity === 'blocking' || rules.severity === 'warning') out.severity = rules.severity;
          return out;
        });
      }).catch(function () { return null; });

      return Promise.all([plansP, mandatesP, executionsP, specialistsP, principalP, policiesP]).then(function (res) {
        self.plans = res[0].map(function (p) {
          /* The Plan contract has no `specialist` field. Defaulting it to
           * 'dispatcher' (as this used to) attributed every plan to an agent the
           * server never mentioned — on the main list screens, which is exactly
           * the "no fabricated state" rule this product is built on. Left null;
           * views render '—'. */
          p.specialist = p.specialist || null;
          p.risk = (p.actions || []).reduce(function (m, a) {
            var order = { low: 0, medium: 1, high: 2, critical: 3 };
            return (order[a.risk] || 0) > (order[m] || 0) ? a.risk : m;
          }, 'low');
          /* The MCP server authenticates a scope (agent/ops), not a person, and the
           * Plan contract carries no requester field. Stamping the signed-in user
           * here would invent ownership and make /requests lie. Leave it null and
           * let the view say ownership is not recorded. */
          p.requester = p.requester || p.requester_id || null;
          return p;
        }).sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); });

        if (res[1]) {
          self.mandates = res[1];
        } else {
          var seen = {};
          self.mandates = self.audit.filter(function (e) { return e.type === 'approval_granted' && e.mandate_id; })
            .filter(function (e) { if (seen[e.mandate_id]) return false; seen[e.mandate_id] = true; return true; })
            .map(function (e) { return { mandate_id: e.mandate_id, plan_id: e.plan_id, scope: 'lihat detail work package', issued_at: e.at, expires_at: null, issued_by: e.actor || 'tidak tersedia', status: 'active', plan_hash: e.plan_hash || '', uses: null, max_uses: null }; });
        }

        if (res[2]) {
          var planByMandate = {};
          self.mandates.forEach(function (m) { planByMandate[m.mandate_id] = m.plan_id; });
          self.executions = res[2].map(function (e) {
            e.plan_id = planByMandate[e.mandate_id] || null;
            e.source = 'execution';
            return e;
          });
        } else {
          /*
           * list_executions failed. Fall back to audit events, but do NOT dress
           * them up as execution records:
           *   - no invented execution_id (the old code minted 'EX-5500')
           *   - result is null, because an audit event records that something
           *     was executed, not that the send succeeded
           * `source` lets the view say where the row came from. An audit event
           * and an execution record are different evidence; showing one as the
           * other would make the page claim more than the server said.
           */
          self.executions = self.audit.filter(function (e) { return e.type === 'action_executed'; }).map(function (e) {
            return {
              execution_id: null,
              source: 'audit',
              plan_id: e.plan_id,
              action_id: e.action_id,
              mandate_id: e.mandate_id,
              at: e.at,
              result: null,
              adapter: self.transport === 'mcp' ? 'mcp' : 'rest',
              detail: (e.detail && e.detail.mock_message_id) || 'tidak tersedia',
              duration_ms: null
            };
          });
        }

        /* Only replace the roster when the server actually answered; otherwise
           the page shows its "needs server" state rather than stale demo rows. */
        if (res[3]) self.specialists = res[3];
        self.principal = res[4] || null;
        if (res[5]) self.policies = res[5];

        /*
         * The Plan contract has four statuses — DRAFT, READY, NEEDS_REVIEW,
         * BLOCKED — and none of them is "approved" or "executed". Those two are
         * facts the server records elsewhere: a granted approval, and an
         * execution. Deriving them here from those records keeps the screens
         * from claiming a plan is still "awaiting a decision" after a human
         * approved it and it ran.
         */
        var approvedPlans = {};
        self.mandates.forEach(function (m) { if (m.plan_id) approvedPlans[m.plan_id] = true; });
        var executedPlans = {};
        self.executions.forEach(function (e) { if (e.plan_id) executedPlans[e.plan_id] = true; });

        self.plans.forEach(function (p) {
          p.approved = approvedPlans[p.plan_id] === true;
          p.executed = executedPlans[p.plan_id] === true;
        });

        return api.call('get_org_rules', { org_id: 'org_kenari' }).catch(function () { return null; });
      }).then(function (o) {
        if (o) self.org = o;
      });
    },

    plan: function (id) {
      for (var i = 0; i < this.plans.length; i++) if (this.plans[i].plan_id === id) return this.plans[i];
      return null;
    },
    plansBy: function (fn) { return this.plans.filter(fn); },
    /* True only when the server actually attributed at least one plan to a
     * specialist. Views use this to hide a filter that would always be empty,
     * rather than offering a control that cannot do anything. */
    hasAttribution: function () {
      return this.plans.some(function (p) { return !!p.specialist; });
    },
    counts: function () {
      var c = { total: this.plans.length, awaiting: 0, blocked: 0, executed: 0, draft: 0, rejected: 0, needs: 0, approved: 0 };
      this.plans.forEach(function (p) {
        /* Executed and approved are derived from executions and mandates, not
         * from `status`, which the contract never sets to either. Checking them
         * first keeps a finished plan out of "awaiting decision". */
        if (p.executed) { c.executed++; return; }
        if (p.approved) { c.approved++; return; }
        if (p.status === 'READY') c.awaiting++;
        else if (p.status === 'NEEDS_REVIEW') { c.awaiting++; c.needs++; }
        else if (p.status === 'BLOCKED') c.blocked++;
        else if (p.status === 'DRAFT') c.draft++;
      });
      return c;
    },

    /*
     * What to show as a plan's state. The contract's `status` describes the
     * approval lifecycle only, so a plan that was approved and executed still
     * reads READY. This resolves the same facts counts() uses into the label the
     * screens show, so the badge and the KPI never disagree.
     */
    displayStatus: function (p) {
      if (!p) return 'DRAFT';
      if (p.executed) return 'EXECUTED';
      if (p.approved) return 'APPROVED';
      return p.status;
    },

    /* A plan still waiting on a human: not approved, not executed, and open. */
    awaitingDecision: function () {
      return this.plans.filter(function (p) {
        return !p.approved && !p.executed && (p.status === 'READY' || p.status === 'NEEDS_REVIEW');
      });
    },
    auditFor: function (planId) { return this.audit.filter(function (e) { return e.plan_id === planId; }); },
    mandateFor: function (planId) {
      for (var i = 0; i < this.mandates.length; i++) if (this.mandates[i].plan_id === planId) return this.mandates[i];
      return null;
    },
    specialist: function (id) {
      for (var i = 0; i < this.specialists.length; i++) if (this.specialists[i].id === id) return this.specialists[i];
      return null;
    },
    role: function (id) {
      for (var i = 0; i < this.roles.length; i++) if (this.roles[i].id === id) return this.roles[i];
      return null;
    },
    unreadCount: function () { return this.notifications.filter(function (n) { return !n.read; }).length; },

    /*
     * A mutation (approve, execute, revoke, create) makes every cached snapshot
     * wrong. A timer would be a guess; a flag is a fact. The mutation marks the
     * store dirty and the next navigation re-reads the server.
     *
     * This exists because the audit trail used to be fetched once at boot and
     * never again: execute an action, open /audit, and the event you just caused
     * was missing. For an app whose entire claim is "what you see is what the
     * server recorded", a stale audit page is a lie by omission.
     */
    stale: false,
    markStale: function () { this.stale = true; },
    refresh: function () {
      this.stale = false;
      if (this.mode !== 'live') return Promise.resolve();
      var self = this;
      return this.hydrateLive().catch(function () {
        /* Keep whatever we had; the next navigation tries again. */
        self.stale = true;
      });
    }
  };

  /*
   * Reads are get_/list_/find_; every other tool changes server state, so it
   * invalidates the cache. Wrapping the transport (instead of sprinkling
   * markStale() across six call sites) means a mutation added later cannot
   * forget to declare itself. A failed mutation still marks stale on purpose:
   * a refusal writes a mandate_rejected event the audit page must show.
   */
  (function () {
    var rawCall = api.call.bind(api);
    api.call = function (tool, args) {
      var p = rawCall(tool, args);
      if (/^(get_|list_|find_)/.test(String(tool))) return p;
      return p.then(function (r) { store.markStale(); return r; }, function (e) { store.markStale(); throw e; });
    };
  })();

  /* ---------------- router ---------------- */
  var routes = [];
  var router = {
    register: function (list) { routes = routes.concat(list); },
    routes: function () { return routes; },
    resolve: function (path) {
      var clean = (path || '').replace(/^#/, '').split('?')[0] || '/overview';
      var segs = clean.split('/').filter(Boolean);
      for (var i = 0; i < routes.length; i++) {
        var r = routes[i];
        var rs = r.path.split('/').filter(Boolean);
        if (rs.length !== segs.length) continue;
        var params = {}, ok = true;
        for (var j = 0; j < rs.length; j++) {
          if (rs[j].charAt(0) === ':') params[rs[j].slice(1)] = decodeURIComponent(segs[j]);
          else if (rs[j] !== segs[j]) { ok = false; break; }
        }
        if (ok) return { route: r, params: params, path: clean };
      }
      return { route: null, params: {}, path: clean };
    },
    go: function (path, opts) {
      var target = '#' + (path.charAt(0) === '/' ? path : '/' + path);
      if (location.hash === target) { router.render(); return; }
      location.hash = target;
      if (opts && opts.replace) history.replaceState(null, '', target);
    },
    render: function () {
      /*
       * If a mutation happened since the last paint, re-read the server before
       * drawing. Skipping the stale draw is deliberate: showing the old audit
       * trail for a frame, then replacing it, is a worse answer than a short
       * pause — and the E2E proves the page reflects the server, not a cache.
       */
      if (store.mode === 'live' && store.stale) {
        if (router._refreshing) return;
        router._refreshing = store.refresh().then(function () {
          router._refreshing = null;
          router.draw();
        });
        return;
      }
      router.draw();
    },
    draw: function () {
      var hit = router.resolve(location.hash);
      var view = hit.route ? hit.route : null;
      if (!view) { view = routes.filter(function (r) { return r.path === '/not-found'; })[0]; }
      if (!view) return;
      /*
       * Route guard is UX, not a security boundary. It decides what to draw; it
       * does not decide what is permitted. Every operation behind these screens
       * is still refused by the server on its own (see handleTool), so bypassing
       * this guard by editing the URL yields no extra authority — only a screen
       * the server would refuse to feed.
       */
      var blockedCap = null;
      if (view.cap) {
        var capState = session.capState(view.cap);
        if (capState === 'unavailable') {
          blockedCap = view.cap;
          view = routes.filter(function (r) { return r.path === '/unavailable'; })[0] || view;
        } else if (capState !== 'granted') {
          view = routes.filter(function (r) { return r.path === '/forbidden'; })[0];
        }
      }
      var root = document.getElementById('view-root');
      if (!root) return;
      // tear down previous page
      if (D._cleanup) { try { D._cleanup(); } catch (e) {} D._cleanup = null; }
      root.innerHTML = '';
      var page = h('div', { class: 'page' });
      root.appendChild(page);
      document.title = (view.title || 'DEXTRA') + ' · DEXTRA Dashboard';
      try {
        hit.blockedCap = blockedCap;
        (D.views[view.view] || D.views['notFound'])(page, hit.params, hit);
      } catch (err) {
        page.innerHTML = '<div class="banner banner--danger"><span class="material-symbols-outlined">error</span><div><b>Tampilan gagal dimuat.</b> ' + esc(err.message) + '</div></div>';
      }
      if (D.shell) D.shell.afterRender(view, hit.params);
      window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
    },
    start: function () {
      window.addEventListener('hashchange', router.render);
      if (!location.hash) location.replace('#/overview');
      router.render();
    }
  };

  /* ---------------- theme ---------------- */
  var theme = {
    get: function () {
      var q = qs('theme', null);
      if (q === 'dark' || q === 'light') return q;
      try { return localStorage.getItem('dextra_theme') || 'light'; } catch (e) { return 'light'; }
    },
    apply: function (t) {
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('dextra_theme', t); } catch (e) {}
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', t === 'dark' ? '#0e0e16' : '#ffffff');
    },
    toggle: function () { var next = theme.get() === 'dark' ? 'light' : 'dark'; theme.apply(next); return next; }
  };

  /* ---------------- boot ---------------- */
  D.util = { esc: esc, attr: attr, shortId: shortId, idSpan: idSpan, reasonLabel: reasonLabel, detailText: detailText, actorName: actorName, eventLabel: eventLabel, eventTone: eventTone, fmtDate: fmtDate, fmtDay: fmtDay, fmtTime: fmtTime, rel: rel, initials: initials, debounce: debounce, qs: qs, csv: csv, download: download, h: h };
  D.badge = badge; D.statusBadge = statusBadge; D.riskBadge = riskBadge; D.mandateBadge = mandateBadge;
  /* Badge for a plan: uses the derived state so an approved or executed plan is
     never labelled as still awaiting a decision. */
  D.planStatusBadge = function (p) { return statusBadge(store.displayStatus(p)); };
  D.STATUS = STATUS; D.RISK = RISK;
  D.session = session; D.api = api; D.store = store; D.router = router; D.theme = theme;
  D.views = D.views || {};
  D.boot = function () {
    theme.apply(theme.get());
    store.hydrateDemo();
    /* Keputusan transport (satu jalur utama: REST):
     *   1. Sesi REST FastAPI terautentikasi -> transport 'rest':
     *      api._restMode = true, konteks dari GET /permissions, lalu
     *      hydrateLive() membaca semua data inti lewat adapter REST.
     *      Gateway MCP tidak diprobe sama sekali di jalur ini.
     *   2. Tanpa sesi REST, tetapi token ops MCP ada -> fallback lama:
     *      api._restMode = false, get_caller_context lewat gateway MCP;
     *      hanya bila gateway menjawab (scope/principal) transport
     *      jadi 'mcp' dan hydrateLive berjalan di jalur MCP apa adanya.
     *   3. Tidak ada keduanya -> demo berlabel, seperti sebelumnya.
     * Token ops yang ditolak gateway pada jalur 2 diperlakukan seperti
     * sebelumnya: token dibersihkan, diarahkan ke login, mode demo. */
    var hasBearer = !!api.token();
    /* Demo eksplisit dari URL (?demo=1, ditautkan landing) dibaca di sini,
     * sebelum probe sesi apa pun. location.search tidak berubah saat
     * hash-routing berjalan (router hanya mengganti fragmen), jadi parameter
     * ini tetap terbaca setelah pindah halaman. */
    var wantDemo = (qs('demo', '') === '1' || qs('demo', '') === 'true');
    function withTimeout(promise, ms) {
      return Promise.race([promise, new Promise(function (resolve) {
        setTimeout(function () { resolve(null); }, ms);
      })]);
    }
    function toDemo(err) {
      session.applyServerContext(null);
      store.mcpAuthorized = false;
      store.restAuthorized = false;
      api._restMode = true;
      store.mode = 'demo';
      store.transport = 'demo';
      store.hydrateDemo();
      if (err && String(err.message || '').toLowerCase().indexOf('unauthorized') >= 0) {
        api.clearToken();
        D.authRejected = true;
        /* Jangan lempar pengguna ke layar login: kunjungan tanpa sesi yang
         * hidup (mis. origin statis tanpa API) harus langsung masuk demo
         * berlabel. Banner mode di shell menyatakan token ditolak dan
         * menautkan ke login bila pengguna memang ingin masuk live. */
      }
      return null;
    }
    if (wantDemo) return Promise.resolve(toDemo(null));
    /* Probe sesi diberi batas waktu: origin tanpa API (mis. hosting statis)
     * tidak boleh menggantung boot tanpa batas. Gagal/timeout -> sesi null
     * -> jalur demo di bawah, bukan layar kosong. */
    return withTimeout(api.auth.getSession().catch(function () { return null; }), 3000).then(function (sessionInfo) {
      var authenticated = !!(sessionInfo && sessionInfo.authenticated);
      if (authenticated) {
        api._restMode = true;
        return api.rest('GET', '/api/v1/permissions')
          .then(function (ctx) { return ctx || sessionInfo; })
          .catch(function () { return sessionInfo; })
          .then(function (restCtx) {
            if (restCtx) session.applyServerContext(restCtx);
            store.mode = 'live';
            store.transport = 'rest';
            store.restAuthorized = true;
            store.mcpAuthorized = false;
            return store.hydrateLive().then(function () { return null; }, function () { return null; });
          });
      }
      if (!hasBearer) return toDemo(null);
      return withTimeout(api._rawMcpCall('get_caller_context', {}), 2500).then(function (ctx) {
        if (!ctx || (!ctx.scope && !ctx.principal)) return toDemo(null);
        api._restMode = false;
        session.applyServerContext(ctx);
        store.mcpAuthorized = true;
        store.restAuthorized = false;
        store.mode = 'live';
        store.transport = 'mcp';
        return store.hydrateLive().then(function () { return null; }, function (err) { return toDemo(err); });
      }).catch(function (err) { return toDemo(err); });
    });
  };
})();
