(() => {
  'use strict';

  const STORAGE_KEY = 'project_anchor_state_v1';
  const SYNC_KEY = 'project_anchor_sync_v1';
  const DB_NAME = 'project_anchor_media_db';
  const DB_STORE = 'private_media';
  const PHOTO_KEY = 'personal_reminder_photo';
  const PLEDGE_TEXT = 'I HAVE PURCHASED A NEW DEVICE WITH MY OWN EARNED MONEY';
  const VERIFY_STALE_DAYS = 7;

  const DNS_PROVIDERS = {
    adguard_family: {
      name: 'AdGuard Family DNS (Free)',
      hostname: 'family.adguard-dns.com',
      ipv4: '94.140.14.15 / 94.140.15.16',
      ipv6: '2a10:50c0::bad1:ff / 2a10:50c0::bad2:ff',
      doh: 'https://family.adguard-dns.com/dns-query',
      categories: 'Adult domains, SafeSearch enforcement, Ads & Trackers, Phishing/Malware'
    },
    cleanbrowsing_adult: {
      name: 'CleanBrowsing Adult Filter (Free)',
      hostname: 'adult-filter-dns.cleanbrowsing.org',
      ipv4: '185.228.168.10 / 185.228.169.11',
      ipv6: '2a0d:2a00:1::1 / 2a0d:2a00:2::1',
      doh: 'https://doh.cleanbrowsing.org/doh/adult-filter/',
      categories: 'Adult domains, Malicious/Phishing domains, Mixed-content proxies'
    },
    nextdns: {
      name: 'NextDNS Free Tier',
      hostname: '<your-id>.dns.nextdns.io',
      ipv4: 'Linked IP / NextDNS CLI / DoH',
      ipv6: 'Assigned per profile in NextDNS dashboard',
      doh: 'https://dns.nextdns.io/<your-id>',
      categories: 'Custom Porn/Adult blocklists, SafeSearch, YouTube Restricted, Redirects'
    }
  };

  const DEFAULT_MILESTONES = [
    { days: 14, title: '14 Days — Two-Week Anchor', reward: 'Two full weeks of discipline. Take an intentional rest evening or enjoy a favorite healthy meal.' },
    { days: 28, title: '28 Days — Four-Week Foundation', reward: 'Four weeks complete. You have proven consistency over impulse.' },
    { days: 30, title: '1 Month — First Month Mastery', reward: 'One full month achieved. Treat yourself to a meaningful book, gear, or outing.' },
    { days: 60, title: '2 Months — Sixty-Day Resolve', reward: 'Two months of steady control. Your habits are visibly shifting.' },
    { days: 90, title: '90 Days — Quarter-Year Standard', reward: 'Ninety days. Discipline is now your default operating system.' },
    { days: 180, title: '180 Days — Half-Year Ironclad', reward: 'Six months of focus. Half a year reclaimed for your real goals.' },
    { days: 365, title: '365 Days — Full-Year Sovereign', reward: 'One full year. Complete transformation through daily commitment.' }
  ];

  const CHECKLIST_LABELS = [
    '15 Push-ups',
    '15 Squats',
    '15 Push-ups'
  ];

  let deferredInstallPrompt = null;
  let selectedTriggerCategory = 'Boredom';
  let cooldownTimerId = null;
  let cooldownRemaining = 0;
  let cooldownCompleted = false;
  let cachedPhotoUrl = null;

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function addDaysISO(iso, delta) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function isStale(isoString, maxDays) {
    if (!isoString) return true;
    const ms = Date.now() - new Date(isoString).getTime();
    if (Number.isNaN(ms) || ms < 0) return true;
    return ms > maxDays * 86400000;
  }

  function formatShortTime(isoString) {
    if (!isoString) return 'Never';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'Never';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function defaultState() {
    return {
      version: 2,
      updatedAt: new Date().toISOString(),
      lastSyncAt: null,
      completedDates: [],
      currentStreak: 0,
      totalCompletedDays: 0,
      lastResetAt: null,
      unlockedMilestones: [],
      customRewards: {},
      reminderMessage: 'Stay grounded. Remember why you started and protect your future.',
      checklist: [false, false, false],
      triggers: [],
      strictMode: {
        enabled: false,
        targetDays: 30,
        passphraseHash: '',
        activatedAt: null,
        deactivatedAt: null
      },
      protection: {
        dnsProvider: 'adguard_family',
        android: {
          privateDnsConfigured: false,
          familyLinkConfigured: false,
          lastVerifiedAt: null
        },
        windows: {
          familySafetyConfigured: false,
          standardUserConfigured: false,
          edgeFilteringConfigured: false,
          dnsConfigured: false,
          lastVerifiedAt: null
        },
        network: {
          homeWifiDnsConfigured: false,
          mobileDataPrivateDnsConfigured: false,
          lastDnsProbeAt: null,
          lastDnsProbeOk: null
        }
      }
    };
  }

  function normalizeState(raw) {
    const base = defaultState();
    const s = Object.assign({}, base, raw || {});
    s.version = 2;
    s.completedDates = Array.isArray(s.completedDates) ? Array.from(new Set(s.completedDates)).sort() : [];
    s.unlockedMilestones = Array.isArray(s.unlockedMilestones) ? Array.from(new Set(s.unlockedMilestones)) : [];
    s.customRewards = (s.customRewards && typeof s.customRewards === 'object') ? s.customRewards : {};
    s.checklist = Array.isArray(s.checklist) && s.checklist.length === 3 ? s.checklist.map(Boolean) : [false, false, false];
    s.triggers = Array.isArray(s.triggers) ? s.triggers : [];
    s.strictMode = Object.assign({}, base.strictMode, s.strictMode || {});
    const rawProt = (raw && raw.protection) || {};
    s.protection = {
      dnsProvider: DNS_PROVIDERS[rawProt.dnsProvider] ? rawProt.dnsProvider : 'adguard_family',
      android: Object.assign({}, base.protection.android, rawProt.android || {}),
      windows: Object.assign({}, base.protection.windows, rawProt.windows || {}),
      network: Object.assign({}, base.protection.network, rawProt.network || {})
    };
    recomputeMetrics(s);
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return normalizeState(JSON.parse(raw));
    } catch {
      return defaultState();
    }
  }

  function recomputeMetrics(s) {
    const dateSet = new Set(s.completedDates);
    s.totalCompletedDays = dateSet.size;

    const today = todayISO();
    const yesterday = addDaysISO(today, -1);
    let cursor = dateSet.has(today) ? today : (dateSet.has(yesterday) ? yesterday : null);
    let streak = 0;
    while (cursor && dateSet.has(cursor)) {
      if (s.lastResetAt && cursor < s.lastResetAt.slice(0, 10)) break;
      streak += 1;
      cursor = addDaysISO(cursor, -1);
    }
    s.currentStreak = streak;

    for (const m of DEFAULT_MILESTONES) {
      if (s.currentStreak >= m.days && !s.unlockedMilestones.includes(m.days)) {
        s.unlockedMilestones.push(m.days);
      }
    }
    s.unlockedMilestones.sort((a, b) => a - b);
  }

  let state = loadState();

  function saveState() {
    state.updatedAt = new Date().toISOString();
    recomputeMetrics(state);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }

  // Honest Protection Status Computation (never falsely reports ACTIVE)
  function computeProtectionStatuses() {
    const a = state.protection.android;
    const w = state.protection.windows;
    const n = state.protection.network;

    const androidDns = !a.privateDnsConfigured
      ? 'DISABLED'
      : (isStale(a.lastVerifiedAt, VERIFY_STALE_DAYS) ? 'UNVERIFIED' : 'ACTIVE');

    const androidFiltering = (!a.privateDnsConfigured && !a.familyLinkConfigured)
      ? 'DISABLED'
      : (a.privateDnsConfigured && a.familyLinkConfigured
        ? (isStale(a.lastVerifiedAt, VERIFY_STALE_DAYS) ? 'UNVERIFIED' : 'ACTIVE')
        : 'INCOMPLETE');

    const winFamily = (!w.familySafetyConfigured && !w.edgeFilteringConfigured)
      ? 'DISABLED'
      : (w.familySafetyConfigured && w.edgeFilteringConfigured
        ? (isStale(w.lastVerifiedAt, VERIFY_STALE_DAYS) ? 'UNVERIFIED' : 'ACTIVE')
        : 'INCOMPLETE');

    const winStdUser = !w.standardUserConfigured
      ? 'DISABLED'
      : (isStale(w.lastVerifiedAt, VERIFY_STALE_DAYS) ? 'UNVERIFIED' : 'ACTIVE');

    const winDns = !w.dnsConfigured
      ? 'DISABLED'
      : (isStale(w.lastVerifiedAt, VERIFY_STALE_DAYS) ? 'UNVERIFIED' : 'ACTIVE');

    const netProbe = (!n.homeWifiDnsConfigured && !n.mobileDataPrivateDnsConfigured)
      ? 'DISABLED'
      : (n.lastDnsProbeOk === true && !isStale(n.lastDnsProbeAt, VERIFY_STALE_DAYS)
        ? (n.homeWifiDnsConfigured && n.mobileDataPrivateDnsConfigured ? 'ACTIVE' : 'INCOMPLETE')
        : 'UNVERIFIED');

    const strictStatus = state.strictMode.enabled ? 'ACTIVE' : 'DISABLED';

    const coreList = [androidDns, androidFiltering, winFamily, winStdUser, winDns, strictStatus];
    let overall = 'UNVERIFIED';
    if (coreList.every((s) => s === 'ACTIVE')) {
      overall = 'ACTIVE';
    } else if (coreList.every((s) => s === 'DISABLED')) {
      overall = 'DISABLED';
    } else if (coreList.some((s) => s === 'DISABLED' || s === 'INCOMPLETE')) {
      overall = 'INCOMPLETE';
    }

    return {
      androidDns,
      androidFiltering,
      winFamily,
      winStdUser,
      winDns,
      netProbe,
      strictStatus,
      overall
    };
  }

  function applyStatusPill(el, status) {
    if (!el) return;
    el.textContent = status;
    el.className = `status-pill status-${status.toLowerCase()}`;
  }

  // IndexedDB for local-only private photograph
  function openMediaDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePhotoLocal(dataUrl) {
    try {
      const db = await openMediaDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(dataUrl, PHOTO_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      cachedPhotoUrl = dataUrl;
    } catch {
      cachedPhotoUrl = dataUrl;
    }
  }

  async function loadPhotoLocal() {
    if (cachedPhotoUrl) return cachedPhotoUrl;
    try {
      const db = await openMediaDB();
      const res = await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(PHOTO_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      cachedPhotoUrl = res;
      return res;
    } catch {
      return null;
    }
  }

  async function clearPhotoLocal() {
    cachedPhotoUrl = null;
    try {
      const db = await openMediaDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(PHOTO_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Ignore
    }
  }

  async function hashText(text) {
    try {
      if (window.crypto && window.crypto.subtle) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch {
      // Fallback
    }
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}`;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function openModal(title, htmlContent) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = htmlContent;
    document.getElementById('modalBackdrop').classList.add('open');
  }

  function closeModal() {
    document.getElementById('modalBackdrop').classList.remove('open');
  }

  function switchView(viewName) {
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');
    const nav = document.querySelector(`.nav-btn[data-view="${viewName}"]`);
    if (nav) nav.classList.add('active');
  }

  function getNextMilestone() {
    for (const m of DEFAULT_MILESTONES) {
      if (state.currentStreak < m.days) return m;
    }
    const last = DEFAULT_MILESTONES[DEFAULT_MILESTONES.length - 1];
    return { days: last.days + 365, title: 'Ongoing Mastery', reward: 'Continued discipline.' };
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderDashboard() {
    const today = todayISO();
    const checkedToday = state.completedDates.includes(today);
    const nextM = getNextMilestone();
    const pct = Math.min(100, Math.round((state.currentStreak / nextM.days) * 100));
    const remaining = Math.max(0, nextM.days - state.currentStreak);

    document.getElementById('dashStreak').textContent = state.currentStreak;
    document.getElementById('dashTotalDays').textContent = state.totalCompletedDays;
    document.getElementById('dashNextMilestone').textContent = `${nextM.days}d`;
    document.getElementById('dashDaysRemaining').textContent = `${remaining} day${remaining === 1 ? '' : 's'} remaining`;
    document.getElementById('dashProgressLabel').textContent = `Progress toward ${nextM.days}-day milestone`;
    document.getElementById('dashProgressPct').textContent = `${pct}%`;
    document.getElementById('dashProgressBar').style.width = `${pct}%`;

    const todayStatusEl = document.getElementById('dashTodayStatus');
    const checkInBtn = document.getElementById('checkInBtn');
    if (checkedToday) {
      todayStatusEl.textContent = `Completed for today (${today}).`;
      checkInBtn.textContent = 'Completed Today';
      checkInBtn.disabled = true;
    } else {
      todayStatusEl.textContent = `Not checked in for ${today} yet.`;
      checkInBtn.textContent = 'Complete Today';
      checkInBtn.disabled = false;
    }

    const strictOn = Boolean(state.strictMode.enabled);
    const resetBtn = document.getElementById('resetStreakBtn');
    resetBtn.disabled = strictOn;
    resetBtn.title = strictOn ? 'Disabled while Strict Mode is active' : '';

    const doneChecks = state.checklist.filter(Boolean).length;
    document.getElementById('dashChecklistStatus').textContent = `${doneChecks} / 3`;
    document.getElementById('dashReminderPreview').textContent = state.reminderMessage;

    // Central Protection Matrix
    const st = computeProtectionStatuses();
    applyStatusPill(document.getElementById('overallProtBadge'), st.overall);
    applyStatusPill(document.getElementById('protAndroidDns'), st.androidDns);
    applyStatusPill(document.getElementById('protAndroidFilter'), st.androidFiltering);
    document.getElementById('protAndroidVerified').textContent = formatShortTime(state.protection.android.lastVerifiedAt);

    applyStatusPill(document.getElementById('protWinFamily'), st.winFamily);
    applyStatusPill(document.getElementById('protWinStdUser'), st.winStdUser);
    applyStatusPill(document.getElementById('protWinDns'), st.winDns);

    applyStatusPill(document.getElementById('protSharedStrict'), st.strictStatus);
    document.getElementById('protSharedSync').textContent = state.lastSyncAt ? formatShortTime(state.lastSyncAt) : 'Local-only';
    applyStatusPill(document.getElementById('protSharedOverall'), st.overall);

    document.getElementById('dashOverallStatus').textContent = st.overall;
    document.getElementById('dashSyncSummary').textContent = state.lastSyncAt ? `Synced ${formatShortTime(state.lastSyncAt)}` : 'Local-only';

    // 14-day strip
    const strip = document.getElementById('dayStrip');
    const dateSet = new Set(state.completedDates);
    let html = '';
    for (let i = 13; i >= 0; i--) {
      const iso = addDaysISO(today, -i);
      const isDone = dateSet.has(iso);
      const isToday = iso === today;
      html += `<div class="day-dot ${isDone ? 'done' : ''} ${isToday ? 'today' : ''}">
        <span>${iso.slice(5)}</span>
        <strong>${isDone ? '✓' : '·'}</strong>
      </div>`;
    }
    strip.innerHTML = html;
  }

  function renderProtectionView() {
    const p = state.protection;
    const st = computeProtectionStatuses();
    const prov = DNS_PROVIDERS[p.dnsProvider] || DNS_PROVIDERS.adguard_family;

    document.getElementById('dnsProviderSelect').value = p.dnsProvider;
    document.getElementById('dnsProviderDetails').innerHTML = `
      <strong>${escapeHTML(prov.name)}</strong><br>
      Hostname (Android Private DNS): <span class="mono">${escapeHTML(prov.hostname)}</span><br>
      IPv4 (Windows / Router): <span class="mono">${escapeHTML(prov.ipv4)}</span><br>
      Categories: ${escapeHTML(prov.categories)}
    `;
    document.getElementById('androidDnsHostname').textContent = prov.hostname;
    document.getElementById('winDnsIpv4').textContent = prov.ipv4;

    document.getElementById('chkWifiDns').checked = Boolean(p.network.homeWifiDnsConfigured);
    document.getElementById('chkMobileDns').checked = Boolean(p.network.mobileDataPrivateDnsConfigured);
    document.getElementById('chkAndroidDns').checked = Boolean(p.android.privateDnsConfigured);
    document.getElementById('chkAndroidFamily').checked = Boolean(p.android.familyLinkConfigured);
    document.getElementById('chkWinStd').checked = Boolean(p.windows.standardUserConfigured);
    document.getElementById('chkWinFamily').checked = Boolean(p.windows.familySafetyConfigured);
    document.getElementById('chkWinEdge').checked = Boolean(p.windows.edgeFilteringConfigured);
    document.getElementById('chkWinDns').checked = Boolean(p.windows.dnsConfigured);

    applyStatusPill(document.getElementById('dnsProbeBadge'), st.netProbe);
    const androidOverall = st.androidFiltering === 'ACTIVE' && st.androidDns === 'ACTIVE' ? 'ACTIVE' : st.androidFiltering;
    applyStatusPill(document.getElementById('androidCardBadge'), androidOverall);

    const winStates = [st.winFamily, st.winStdUser, st.winDns];
    const winOverall = winStates.every((x) => x === 'ACTIVE')
      ? 'ACTIVE'
      : (winStates.every((x) => x === 'DISABLED') ? 'DISABLED' : (winStates.some((x) => x === 'DISABLED' || x === 'INCOMPLETE') ? 'INCOMPLETE' : 'UNVERIFIED'));
    applyStatusPill(document.getElementById('windowsCardBadge'), winOverall);

    document.getElementById('dnsProbeResultText').textContent = p.network.lastDnsProbeAt
      ? `Last probe (${formatShortTime(p.network.lastDnsProbeAt)}): ${p.network.lastDnsProbeOk ? 'DoH reachable' : 'Failed / Offline'}`
      : 'Not probed yet.';
    document.getElementById('androidVerifyNote').textContent = p.android.lastVerifiedAt
      ? `Last verified: ${new Date(p.android.lastVerifiedAt).toLocaleString()}`
      : 'Not verified yet.';
    document.getElementById('windowsVerifyNote').textContent = p.windows.lastVerifiedAt
      ? `Last verified: ${new Date(p.windows.lastVerifiedAt).toLocaleString()}`
      : 'Not verified yet.';
  }

  function renderMilestones() {
    const listEl = document.getElementById('milestonesList');
    const selectEl = document.getElementById('customMilestoneSelect');
    let html = '';
    let optionsHtml = '';

    for (const m of DEFAULT_MILESTONES) {
      const unlocked = state.unlockedMilestones.includes(m.days) || state.currentStreak >= m.days;
      const rewardText = state.customRewards[m.days] || m.reward;
      const pct = Math.min(100, Math.round((state.currentStreak / m.days) * 100));

      html += `<div class="milestone-row ${unlocked ? 'unlocked' : ''}">
        <div style="flex: 1;">
          <div class="flex-row">
            <strong>${escapeHTML(m.title)}</strong>
            <span class="milestone-status ${unlocked ? 'unlocked' : 'locked'}">${unlocked ? 'Unlocked' : 'Locked'}</span>
          </div>
          <div class="stat-note" style="margin-top: 6px;">
            ${unlocked ? escapeHTML(rewardText) : `Restricted content — unlocks upon completing ${m.days} consecutive days (${pct}%).`}
          </div>
        </div>
        <div>
          ${unlocked
            ? `<button class="btn btn-success btn-sm" data-claim-milestone="${m.days}" type="button">View Reward</button>`
            : `<button class="btn btn-secondary btn-sm" disabled type="button">Locked</button>`}
        </div>
      </div>`;

      if (!unlocked) {
        optionsHtml += `<option value="${m.days}">${escapeHTML(m.title)}</option>`;
      }
    }

    listEl.innerHTML = html;
    selectEl.innerHTML = optionsHtml || '<option value="">All initial milestones unlocked</option>';
    document.getElementById('saveMilestoneRewardBtn').disabled = !optionsHtml;
  }

  async function renderReminderAndChecklist() {
    const photoFrame = document.getElementById('reminderPhotoFrame');
    const photoUrl = await loadPhotoLocal();
    if (photoUrl) {
      photoFrame.innerHTML = `<img src="${photoUrl}" alt="Personal reminder photograph">`;
    } else {
      photoFrame.innerHTML = `<div class="photo-placeholder">No personal photograph selected yet. Choose one below.</div>`;
    }

    document.getElementById('reminderMessageDisplay').textContent = state.reminderMessage;
    document.getElementById('reminderMessageInput').value = state.reminderMessage;

    const container = document.getElementById('checklistContainer');
    let html = '';
    CHECKLIST_LABELS.forEach((label, idx) => {
      const checked = Boolean(state.checklist[idx]);
      html += `<label class="checklist-item ${checked ? 'checked' : ''}">
        <input type="checkbox" data-check-idx="${idx}" ${checked ? 'checked' : ''}>
        <span class="checklist-text">${escapeHTML(label)}</span>
      </label>`;
    });
    container.innerHTML = html;
    document.getElementById('checklistCompleteBanner').style.display = state.checklist.every(Boolean) ? 'block' : 'none';
  }

  function renderTriggers() {
    const logList = document.getElementById('triggerLogList');
    const summary = document.getElementById('triggerSummary');

    const counts = { Boredom: 0, Stress: 0, Habit: 0, Urge: 0 };
    state.triggers.forEach((t) => {
      if (counts[t.category] !== undefined) counts[t.category] += 1;
    });

    summary.textContent = state.triggers.length
      ? `Total: ${state.triggers.length} (Boredom: ${counts.Boredom}, Stress: ${counts.Stress}, Habit: ${counts.Habit}, Urge: ${counts.Urge})`
      : 'No triggers logged yet.';

    if (!state.triggers.length) {
      logList.innerHTML = '<div class="notice">No triggers logged yet. Use the form above whenever an impulse hits.</div>';
      return;
    }

    const recent = [...state.triggers].reverse().slice(0, 20);
    logList.innerHTML = recent.map((t) => {
      const time = new Date(t.createdAt).toLocaleString();
      return `<div class="log-item">
        <div class="flex-row" style="justify-content: space-between;">
          <strong>${escapeHTML(t.category)}</strong>
          <span class="stat-note">${escapeHTML(time)}</span>
        </div>
        <div class="stat-note" style="color: var(--text); margin-top: 4px;">Alternative: ${escapeHTML(t.alternative)}</div>
        ${t.note ? `<div class="stat-note" style="margin-top: 2px;">Note: ${escapeHTML(t.note)}</div>` : ''}
      </div>`;
    }).join('');
  }

  function renderStrictAndSync() {
    const strictOn = Boolean(state.strictMode.enabled);
    const badge = document.getElementById('strictBadge');
    const panelBadge = document.getElementById('strictPanelBadge');

    badge.textContent = strictOn ? 'Strict Mode: ON' : 'Strict Mode: OFF';
    badge.className = `badge ${strictOn ? 'strict-on' : ''}`;
    panelBadge.textContent = strictOn ? 'ACTIVE' : 'OFF';
    panelBadge.className = `badge ${strictOn ? 'strict-on' : ''}`;

    document.getElementById('strictEnablePanel').style.display = strictOn ? 'none' : 'block';
    document.getElementById('strictDisablePanel').style.display = strictOn ? 'block' : 'none';
    document.getElementById('strictActiveTarget').textContent = state.strictMode.targetDays;

    const syncCfg = loadSyncConfig();
    document.getElementById('syncUrlInput').value = syncCfg.url || '';
    document.getElementById('syncKeyInput').value = syncCfg.key || '';
    document.getElementById('syncProfileIdInput').value = syncCfg.profileId || '';
    document.getElementById('syncStatusText').textContent = syncCfg.url && syncCfg.key && syncCfg.profileId
      ? `Configured for profile "${syncCfg.profileId}". Last sync: ${state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString() : 'Never'}.`
      : 'Local-only mode active.';
  }

  async function renderAll() {
    renderDashboard();
    renderProtectionView();
    renderMilestones();
    await renderReminderAndChecklist();
    renderTriggers();
    renderStrictAndSync();
  }

  // Require Admin / Commitment Passphrase when Strict Mode is ON for protection downgrades
  function requireAdminApproval(actionLabel, onApproved) {
    if (!state.strictMode.enabled) {
      onApproved();
      return;
    }
    openModal('Administrator Approval Required', `
      <p class="mb-12">Strict Mode is active. Enter your Commitment / Admin Passphrase to ${escapeHTML(actionLabel)}.</p>
      <div class="field">
        <label for="adminPassInput">Commitment / Admin Passphrase</label>
        <input id="adminPassInput" class="input" type="password" placeholder="Enter passphrase">
      </div>
      <button id="adminApproveBtn" class="btn btn-warning" type="button">Approve Change</button>
    `);
    document.getElementById('adminApproveBtn').addEventListener('click', async () => {
      const val = document.getElementById('adminPassInput').value;
      const hashed = await hashText(val);
      if (hashed !== state.strictMode.passphraseHash) {
        showToast('Incorrect passphrase. Change blocked.');
        return;
      }
      closeModal();
      onApproved();
    });
  }

  function showMilestoneModal(days) {
    const m = DEFAULT_MILESTONES.find((x) => x.days === days) || { title: `${days} Days`, reward: 'Milestone achieved!' };
    const reward = state.customRewards[days] || m.reward;
    openModal('Milestone Achieved', `
      <div class="notice notice-success mb-12"><strong>${escapeHTML(m.title)}</strong></div>
      <p style="margin-bottom: 14px; color: var(--text);">${escapeHTML(reward)}</p>
      <p class="stat-note">Earned through consistent daily discipline.</p>
    `);
  }

  async function showInterceptModal(siteParam) {
    const photoUrl = await loadPhotoLocal();
    const photoHtml = photoUrl
      ? `<div class="photo-frame"><img src="${photoUrl}" alt="Personal reminder"></div>`
      : `<div class="notice mb-12">No personal photograph set yet. Add one in the Reminder tab.</div>`;
    const siteNote = siteParam ? `<div class="notice notice-warning mb-12">Intercepted request: <span class="mono">${escapeHTML(siteParam)}</span></div>` : '';

    openModal('Personal Anchor Reminder', `
      ${siteNote}
      ${photoHtml}
      <div class="notice mb-12" style="color: var(--text); font-size: 0.95rem;">${escapeHTML(state.reminderMessage)}</div>
      <div class="stat-label" style="margin-bottom: 8px;">Optional Interruption Checklist</div>
      <div id="modalChecklist">
        ${CHECKLIST_LABELS.map((lbl, idx) => `
          <label class="checklist-item ${state.checklist[idx] ? 'checked' : ''}">
            <input type="checkbox" data-modal-check="${idx}" ${state.checklist[idx] ? 'checked' : ''}>
            <span class="checklist-text">${escapeHTML(lbl)}</span>
          </label>
        `).join('')}
      </div>
      <div class="flex-row mt-12">
        <button class="btn btn-primary btn-sm" id="modalGoTriggers" type="button">Log Trigger</button>
      </div>
    `);

    document.querySelectorAll('[data-modal-check]').forEach((cb) => {
      cb.addEventListener('change', async (e) => {
        const idx = Number(e.target.dataset.modalCheck);
        state.checklist[idx] = e.target.checked;
        saveState();
        e.target.closest('.checklist-item').classList.toggle('checked', e.target.checked);
        await renderAll();
      });
    });

    const goTrig = document.getElementById('modalGoTriggers');
    if (goTrig) {
      goTrig.addEventListener('click', () => {
        closeModal();
        switchView('triggers');
      });
    }
  }

  function mergeStates(local, remote) {
    if (!remote || typeof remote !== 'object') return local;
    const merged = defaultState();
    const r = normalizeState(remote);

    merged.completedDates = Array.from(new Set([...local.completedDates, ...r.completedDates])).sort();
    if (local.lastResetAt && r.lastResetAt) {
      merged.lastResetAt = local.lastResetAt > r.lastResetAt ? local.lastResetAt : r.lastResetAt;
    } else {
      merged.lastResetAt = local.lastResetAt || r.lastResetAt || null;
    }

    merged.unlockedMilestones = Array.from(new Set([...local.unlockedMilestones, ...r.unlockedMilestones])).sort((a, b) => a - b);
    merged.customRewards = Object.assign({}, r.customRewards, local.customRewards);
    merged.reminderMessage = (local.updatedAt >= (r.updatedAt || '')) ? local.reminderMessage : r.reminderMessage;
    merged.checklist = local.checklist.map((v, i) => Boolean(v || r.checklist[i]));

    const trigMap = new Map();
    [...r.triggers, ...local.triggers].forEach((t) => {
      if (t && t.id) trigMap.set(t.id, t);
    });
    merged.triggers = Array.from(trigMap.values()).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

    // Strict mode monotonic merge
    const lStrict = local.strictMode || {};
    const rStrict = r.strictMode || {};
    const latestDeact = [lStrict.deactivatedAt, rStrict.deactivatedAt].filter(Boolean).sort().pop() || null;
    const latestAct = [lStrict.activatedAt, rStrict.activatedAt].filter(Boolean).sort().pop() || null;

    if (lStrict.enabled || rStrict.enabled) {
      merged.strictMode.enabled = !(latestDeact && (!latestAct || latestDeact > latestAct));
    }
    merged.strictMode.targetDays = Math.max(Number(lStrict.targetDays) || 30, Number(rStrict.targetDays) || 30);
    merged.strictMode.passphraseHash = lStrict.passphraseHash || rStrict.passphraseHash || '';
    merged.strictMode.activatedAt = latestAct;
    merged.strictMode.deactivatedAt = latestDeact;

    // Protection merge (keep configured protections and most recent verification)
    const lp = local.protection;
    const rp = r.protection;
    merged.protection = {
      dnsProvider: (local.updatedAt >= (r.updatedAt || '')) ? lp.dnsProvider : rp.dnsProvider,
      android: {
        privateDnsConfigured: Boolean(lp.android.privateDnsConfigured || rp.android.privateDnsConfigured),
        familyLinkConfigured: Boolean(lp.android.familyLinkConfigured || rp.android.familyLinkConfigured),
        lastVerifiedAt: [lp.android.lastVerifiedAt, rp.android.lastVerifiedAt].filter(Boolean).sort().pop() || null
      },
      windows: {
        familySafetyConfigured: Boolean(lp.windows.familySafetyConfigured || rp.windows.familySafetyConfigured),
        standardUserConfigured: Boolean(lp.windows.standardUserConfigured || rp.windows.standardUserConfigured),
        edgeFilteringConfigured: Boolean(lp.windows.edgeFilteringConfigured || rp.windows.edgeFilteringConfigured),
        dnsConfigured: Boolean(lp.windows.dnsConfigured || rp.windows.dnsConfigured),
        lastVerifiedAt: [lp.windows.lastVerifiedAt, rp.windows.lastVerifiedAt].filter(Boolean).sort().pop() || null
      },
      network: {
        homeWifiDnsConfigured: Boolean(lp.network.homeWifiDnsConfigured || rp.network.homeWifiDnsConfigured),
        mobileDataPrivateDnsConfigured: Boolean(lp.network.mobileDataPrivateDnsConfigured || rp.network.mobileDataPrivateDnsConfigured),
        lastDnsProbeAt: [lp.network.lastDnsProbeAt, rp.network.lastDnsProbeAt].filter(Boolean).sort().pop() || null,
        lastDnsProbeOk: lp.network.lastDnsProbeOk ?? rp.network.lastDnsProbeOk ?? null
      }
    };

    recomputeMetrics(merged);
    return merged;
  }

  function loadSyncConfig() {
    try {
      return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveSyncConfig(cfg) {
    try {
      localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
    } catch {
      // Ignore
    }
  }

  async function syncWithSupabase() {
    const cfg = loadSyncConfig();
    if (!cfg.url || !cfg.key || !cfg.profileId) {
      showToast('Enter Supabase URL, Anon Key, and Profile ID first.');
      return;
    }
    const baseUrl = cfg.url.replace(/\/+$/, '');
    const endpoint = `${baseUrl}/rest/v1/anchor_states?id=eq.${encodeURIComponent(cfg.profileId)}&select=*`;

    try {
      const res = await fetch(endpoint, {
        headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
        state = mergeStates(state, rows[0].payload);
      }
      state.lastSyncAt = new Date().toISOString();
      saveState();

      const upsertRes = await fetch(`${baseUrl}/rest/v1/anchor_states`, {
        method: 'POST',
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${cfg.key}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify({
          id: cfg.profileId,
          payload: state,
          updated_at: state.lastSyncAt
        })
      });
      if (!upsertRes.ok) throw new Error(`HTTP ${upsertRes.status}`);
      await renderAll();
      showToast('Synced & merged without overwriting progress.');
    } catch (err) {
      showToast(`Sync failed: ${err.message}`);
    }
  }

  function updateNetworkBadge() {
    const b = document.getElementById('networkBadge');
    if (navigator.onLine) {
      b.textContent = 'Online';
      b.className = 'badge online';
    } else {
      b.textContent = 'Offline (Local)';
      b.className = 'badge offline';
    }
  }

  function wireEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.goto));
    });

    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') closeModal();
    });

    document.getElementById('emergencyInterceptBtn').addEventListener('click', () => showInterceptModal(''));

    // Dashboard Streak
    document.getElementById('checkInBtn').addEventListener('click', async () => {
      const today = todayISO();
      if (state.completedDates.includes(today)) return;
      const prevUnlocked = new Set(state.unlockedMilestones);
      state.completedDates.push(today);
      saveState();
      await renderAll();
      const newlyUnlocked = state.unlockedMilestones.find((d) => !prevUnlocked.has(d));
      if (newlyUnlocked) {
        showMilestoneModal(newlyUnlocked);
      } else {
        showToast('Today marked complete. Keep going.');
      }
    });

    document.getElementById('resetStreakBtn').addEventListener('click', () => {
      if (state.strictMode.enabled) {
        showToast('Strict Mode is active. Impulsive resets are disabled.');
        return;
      }
      openModal('Confirm Streak Reset', `
        <p style="margin-bottom: 14px;">Resetting your current streak will restart your consecutive day counter from 0. Your total completed days history is preserved.</p>
        <button id="confirmResetBtn" class="btn btn-danger" type="button">Reset Current Streak</button>
      `);
      document.getElementById('confirmResetBtn').addEventListener('click', async () => {
        state.lastResetAt = new Date().toISOString();
        saveState();
        closeModal();
        await renderAll();
        showToast('Current streak reset. Total history preserved.');
      });
    });

    // Protection Toggles (Strict Mode requires admin approval to disable)
    document.querySelectorAll('[data-prot-toggle]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const path = e.target.dataset.protToggle.split('.');
        const nextVal = e.target.checked;
        if (!nextVal && state.strictMode.enabled) {
          e.target.checked = true;
          requireAdminApproval('disable a protection setting', async () => {
            state.protection[path[0]][path[1]] = false;
            saveState();
            await renderAll();
            showToast('Protection setting updated by administrator.');
          });
          return;
        }
        state.protection[path[0]][path[1]] = nextVal;
        saveState();
        renderAll();
      });
    });

    document.getElementById('dnsProviderSelect').addEventListener('change', (e) => {
      const newProv = e.target.value;
      const prevProv = state.protection.dnsProvider;
      if (state.strictMode.enabled) {
        e.target.value = prevProv;
        requireAdminApproval('change the DNS provider', async () => {
          state.protection.dnsProvider = newProv;
          saveState();
          await renderAll();
          showToast('DNS provider updated.');
        });
        return;
      }
      state.protection.dnsProvider = newProv;
      saveState();
      renderAll();
    });

    document.getElementById('runDnsProbeBtn').addEventListener('click', async () => {
      if (!navigator.onLine) {
        state.protection.network.lastDnsProbeAt = new Date().toISOString();
        state.protection.network.lastDnsProbeOk = false;
        saveState();
        await renderAll();
        showToast('Offline — cannot run live DNS probe.');
        return;
      }
      const prov = DNS_PROVIDERS[state.protection.dnsProvider] || DNS_PROVIDERS.adguard_family;
      const probeUrl = state.protection.dnsProvider === 'cleanbrowsing_adult'
        ? 'https://doh.cleanbrowsing.org/doh/adult-filter/?name=example.com&type=A'
        : 'https://family.adguard-dns.com/resolve?name=example.com&type=A';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(probeUrl, {
          headers: { Accept: 'application/dns-json' },
          signal: controller.signal
        });
        clearTimeout(timer);
        state.protection.network.lastDnsProbeAt = new Date().toISOString();
        state.protection.network.lastDnsProbeOk = res.ok;
        saveState();
        await renderAll();
        showToast(res.ok ? `DoH probe succeeded (${prov.name}).` : `Probe returned HTTP ${res.status}.`);
      } catch {
        clearTimeout(timer);
        state.protection.network.lastDnsProbeAt = new Date().toISOString();
        state.protection.network.lastDnsProbeOk = false;
        saveState();
        await renderAll();
        showToast('Live DoH probe unreachable from this network/browser.');
      }
    });

    document.getElementById('verifyAndroidBtn').addEventListener('click', async () => {
      if (!state.protection.android.privateDnsConfigured) {
        showToast('Enable Android Private DNS first before verifying.');
        return;
      }
      state.protection.android.lastVerifiedAt = new Date().toISOString();
      saveState();
      await renderAll();
      showToast('Android protection verification timestamp recorded.');
    });

    document.getElementById('verifyWindowsBtn').addEventListener('click', async () => {
      if (!state.protection.windows.standardUserConfigured && !state.protection.windows.dnsConfigured) {
        showToast('Configure at least Windows Standard User or DNS first.');
        return;
      }
      state.protection.windows.lastVerifiedAt = new Date().toISOString();
      saveState();
      await renderAll();
      showToast('Windows protection verification timestamp recorded.');
    });

    // Milestones
    document.getElementById('milestonesList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-claim-milestone]');
      if (!btn) return;
      showMilestoneModal(Number(btn.dataset.claimMilestone));
    });

    document.getElementById('saveMilestoneRewardBtn').addEventListener('click', () => {
      const days = Number(document.getElementById('customMilestoneSelect').value);
      const text = document.getElementById('customMilestoneReward').value.trim();
      if (!days || !text) {
        showToast('Select a milestone and enter a reward note.');
        return;
      }
      state.customRewards[days] = text;
      saveState();
      document.getElementById('customMilestoneReward').value = '';
      renderMilestones();
      showToast('Reward note saved and locked until milestone is reached.');
    });

    // Photo & Reminder
    document.getElementById('photoInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        await savePhotoLocal(reader.result);
        await renderReminderAndChecklist();
        showToast('Personal reminder photo saved locally.');
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('clearPhotoBtn').addEventListener('click', async () => {
      await clearPhotoLocal();
      await renderReminderAndChecklist();
      showToast('Personal photo removed from this device.');
    });

    document.getElementById('saveReminderBtn').addEventListener('click', async () => {
      const msg = document.getElementById('reminderMessageInput').value.trim();
      if (!msg) {
        showToast('Please enter a short reminder message.');
        return;
      }
      state.reminderMessage = msg;
      saveState();
      await renderAll();
      showToast('Personal reminder message saved.');
    });

    // Checklist
    document.getElementById('checklistContainer').addEventListener('change', async (e) => {
      const cb = e.target.closest('[data-check-idx]');
      if (!cb) return;
      state.checklist[Number(cb.dataset.checkIdx)] = cb.checked;
      saveState();
      await renderAll();
    });

    document.getElementById('resetChecklistBtn').addEventListener('click', async () => {
      state.checklist = [false, false, false];
      saveState();
      await renderAll();
      showToast('Checklist reset.');
    });

    document.getElementById('testInterceptBtn').addEventListener('click', () => showInterceptModal('blocked-site.example'));

    document.getElementById('copyBookmarkletBtn').addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}?intercept=1`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => showToast('Interception URL copied.')).catch(() => showToast(url));
      } else {
        showToast(url);
      }
    });

    // Triggers
    document.getElementById('triggerCategoryGroup').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      selectedTriggerCategory = chip.dataset.cat;
      document.querySelectorAll('#triggerCategoryGroup .chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
    });

    document.getElementById('triggerAlternative').addEventListener('change', (e) => {
      document.getElementById('customAltField').style.display = e.target.value === 'Custom' ? 'block' : 'none';
    });

    document.getElementById('logTriggerBtn').addEventListener('click', () => {
      let alt = document.getElementById('triggerAlternative').value;
      if (alt === 'Custom') {
        alt = document.getElementById('customAlternativeInput').value.trim();
        if (!alt) {
          showToast('Enter your custom alternative activity.');
          return;
        }
      }
      const note = document.getElementById('triggerNote').value.trim();
      state.triggers.push({
        id: `trg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        category: selectedTriggerCategory,
        alternative: alt,
        note,
        createdAt: new Date().toISOString()
      });
      saveState();
      document.getElementById('triggerNote').value = '';
      document.getElementById('customAlternativeInput').value = '';
      renderTriggers();
      showToast('Trigger logged. Follow through on your alternative.');
    });

    // Strict Mode
    document.getElementById('enableStrictBtn').addEventListener('click', async () => {
      const days = Number(document.getElementById('strictTargetDays').value);
      const pass = document.getElementById('strictPassphraseInput').value;
      if (!days || days < 14) {
        showToast('Minimum Strict Mode target is 14 days.');
        return;
      }
      if (!pass || pass.length < 8) {
        showToast('Passphrase must be at least 8 characters.');
        return;
      }
      state.strictMode.enabled = true;
      state.strictMode.targetDays = Math.max(days, state.strictMode.targetDays || 14);
      state.strictMode.passphraseHash = await hashText(pass);
      state.strictMode.activatedAt = new Date().toISOString();
      saveState();
      document.getElementById('strictPassphraseInput').value = '';
      await renderAll();
      showToast('Strict Mode activated.');
    });

    function validateUnlockReadiness() {
      const btn = document.getElementById('confirmDisableStrictBtn');
      const pledgeOk = document.getElementById('unlockPledgeInput').value.trim() === PLEDGE_TEXT;
      const boxOk = document.getElementById('unlockDeviceCheckbox').checked;
      const passOk = document.getElementById('unlockPassphraseInput').value.length >= 8;
      btn.disabled = !(pledgeOk && boxOk && passOk && cooldownCompleted);
    }

    ['unlockPassphraseInput', 'unlockPledgeInput', 'unlockDeviceCheckbox'].forEach((id) => {
      document.getElementById(id).addEventListener('input', validateUnlockReadiness);
      document.getElementById(id).addEventListener('change', validateUnlockReadiness);
    });

    document.getElementById('startCooldownBtn').addEventListener('click', () => {
      if (cooldownTimerId) return;
      cooldownCompleted = false;
      cooldownRemaining = 60;
      const statusEl = document.getElementById('cooldownStatus');
      const startBtn = document.getElementById('startCooldownBtn');
      startBtn.disabled = true;
      statusEl.textContent = `Cooling-off period active: ${cooldownRemaining}s remaining...`;

      cooldownTimerId = setInterval(() => {
        cooldownRemaining -= 1;
        if (cooldownRemaining <= 0) {
          clearInterval(cooldownTimerId);
          cooldownTimerId = null;
          cooldownCompleted = true;
          startBtn.disabled = false;
          statusEl.textContent = '60s cooling-off period complete.';
          validateUnlockReadiness();
        } else {
          statusEl.textContent = `Cooling-off period active: ${cooldownRemaining}s remaining...`;
        }
      }, 1000);
    });

    document.getElementById('confirmDisableStrictBtn').addEventListener('click', async () => {
      const pass = document.getElementById('unlockPassphraseInput').value;
      const enteredHash = await hashText(pass);
      if (enteredHash !== state.strictMode.passphraseHash) {
        showToast('Incorrect commitment passphrase.');
        return;
      }
      if (document.getElementById('unlockPledgeInput').value.trim() !== PLEDGE_TEXT || !document.getElementById('unlockDeviceCheckbox').checked || !cooldownCompleted) {
        showToast('All deactivation requirements must be completed.');
        return;
      }
      state.strictMode.enabled = false;
      state.strictMode.deactivatedAt = new Date().toISOString();
      cooldownCompleted = false;
      saveState();
      document.getElementById('unlockPassphraseInput').value = '';
      document.getElementById('unlockPledgeInput').value = '';
      document.getElementById('unlockDeviceCheckbox').checked = false;
      document.getElementById('cooldownStatus').textContent = '';
      await renderAll();
      showToast('Strict Mode deactivated.');
    });

    // Backups & Safe Technical Recovery
    document.getElementById('exportBackupBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `project-anchor-v2-backup-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Backup exported (private photo excluded).');
    });

    document.getElementById('importBackupInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          state = mergeStates(state, JSON.parse(reader.result));
          saveState();
          await renderAll();
          showToast('Backup merged safely without overwriting progress.');
        } catch {
          showToast('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('techRecoveryBtn').addEventListener('click', async () => {
      state.protection.network.lastDnsProbeAt = null;
      state.protection.network.lastDnsProbeOk = null;
      saveState();
      await renderAll();
      showToast('Probe cache reset safely. Streak, milestones, and Strict Mode preserved.');
    });

    document.getElementById('saveSyncConfigBtn').addEventListener('click', () => {
      saveSyncConfig({
        url: document.getElementById('syncUrlInput').value.trim(),
        key: document.getElementById('syncKeyInput').value.trim(),
        profileId: document.getElementById('syncProfileIdInput').value.trim()
      });
      renderStrictAndSync();
      showToast('Sync settings saved locally.');
    });

    document.getElementById('syncNowBtn').addEventListener('click', syncWithSupabase);

    // PWA Install
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
    });

    document.getElementById('installBtn').addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        return;
      }
      openModal('Install PROJECT ANCHOR 2.0', `
        <p style="margin-bottom: 10px;"><strong>Android (Chrome):</strong> Tap ⋮ → <em>Install app</em> or <em>Add to Home screen</em>.</p>
        <p style="margin-bottom: 10px;"><strong>Windows (Edge / Chrome):</strong> Click the install icon in the address bar or Menu → <em>Apps → Install this site as an app</em>.</p>
        <div class="notice">Requires serving over HTTPS (e.g., Vercel) for full offline Service Worker installation.</div>
      `);
    });

    window.addEventListener('online', updateNetworkBadge);
    window.addEventListener('offline', updateNetworkBadge);
  }

  async function init() {
    updateNetworkBadge();
    wireEvents();
    await renderAll();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('intercept') === '1') {
      await showInterceptModal(params.get('site') || '');
    } else if (params.get('view')) {
      switchView(params.get('view'));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
