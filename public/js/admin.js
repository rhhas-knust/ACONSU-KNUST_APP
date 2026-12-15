let CURRENT_SETTINGS = {};
// Who's actually driving this dashboard - the legacy env admin (national-
// equivalent, sees only public-app/national panels once a second chapter
// exists) or a chapter-scoped Chapter Admin/Coordinator account (runs their
// own chapter's full operations). Set by checkAuth() before the shell ever
// renders.
let ADMIN_SCOPE = { isNational: true, chapterId: '', role: 'admin', access: {} };
const ADMIN_NAV_STATE_KEY = 'aconsu_admin_nav_state';
// How many active chapters exist - the only thing national scope needs to
// know here now that this dashboard no longer offers a way to step into a
// specific chapter's operations (that's each chapter's own admin's job; see
// GOVERNANCE_TIER_REVIEW.md). Chapter oversight lives on the National Portal
// instead (readiness rollup, national events) - see loadAdminChapterCount().
let ADMIN_CHAPTERS = [];
// The live push connection behind the operational dashboard (Phase 2) - see
// closeOverviewStream() and GET /api/admin/overview/stream in server.js.
let OVERVIEW_STREAM = null;

function showModal(html, { bottomSheet = false } = {}) {
  document.getElementById('modalContent').innerHTML = html;
  document.getElementById('modalContent').classList.toggle('bottom-sheet', !!bottomSheet);
  document.getElementById('modalBackdrop').classList.add('open');
}
function closeModal() {
  document.getElementById('modalContent').classList.remove('bottom-sheet');
  document.getElementById('modalBackdrop').classList.remove('open');
}
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

// ---------- auth ----------
// Two accounts can open this dashboard: the original env-based admin login
// (kept working unchanged - see /api/admin/login), and, going forward, a
// Chapter Admin or Chapter Coordinator account created under Leadership
// Accounts (signed in the same way every other portal does). Both are
// checked here so nothing about the legacy login has to change.
// Who is signed in, for the card at the top of the side menu.
let ADMIN_ME = null;

async function checkAuth() {
  try {
    const { isAdmin } = await fetchJSON('/api/admin/check');
    if (isAdmin) {
      if (window.ACONSU_BRAND) window.ACONSU_BRAND.use('');
      ADMIN_SCOPE = { isNational: true, chapterId: '', role: 'admin', access: {} };
      ADMIN_ME = { name: 'Administrator', roleLabel: 'National admin', chapterName: 'All chapters' };
      return showAdminShell();
    }
  } catch (e) { /* fall through to the portal-login check below */ }
  try {
    const me = await fetchJSON('/api/portal/me');
    if (window.ACONSU_BRAND) window.ACONSU_BRAND.use(me.chapter ? me.chapter.id : '');
    const role = me.staff && me.staff.role;
    // Past their days to set up a second step: that first, on its own page.
    if (me.staff && me.staff.mustSetUpSecondStep) {
      window.location.href = `/second-step.html?back=${encodeURIComponent(location.pathname)}`;
      return;
    }
    // Executives are deliberately not admitted here: this dashboard's panels
    // are all gated on isChapterAdminOrAbove, which excludes them, so they
    // used to land in a 22-panel shell where almost everything 401'd. Their
    // own portal is /executive.html.
    if (me.isNational || role === 'coordinator' || role === 'chapterAdmin') {
      ADMIN_SCOPE = {
        isNational: !!me.isNational,
        chapterId: (me.staff && me.staff.chapterId) || '',
        role: role || '',
        access: me.access || {}
      };
      ADMIN_ME = {
        name: (me.staff && me.staff.name) || '',
        roleLabel: (me.staff && me.staff.roleLabel) || (me.isNational ? 'National' : ''),
        chapterName: me.chapter ? me.chapter.name : (me.isNational ? 'All chapters' : '')
      };
      return showAdminShell();
    }
  } catch (e) { /* not signed in either way */ }
  document.getElementById('loginWrap').style.display = 'flex';
  // Come from "Your office" with the username filled in: the password is next.
  const officeUser = document.getElementById('username');
  if (officeUser && officeUser.value && !document.getElementById('password').value) document.getElementById('password').focus();
  document.getElementById('adminShell').style.display = 'none';
}

// A sign-in that ended while the dashboard was open: back to the sign-in
// screen, saying why. Only while the dashboard is showing, and checked with the
// server first, so checkAuth's own look at who is signed in never loops here.
let adminSignedOutShown = 0;
window.AconsuSignedOut = async () => {
  const shell = document.getElementById('adminShell');
  if (!shell || shell.style.display === 'none') return;
  if (Date.now() - adminSignedOutShown < 3000) return;
  adminSignedOutShown = Date.now();
  const still = await fetch('/api/portal/me').then(r => r.json()).catch(() => ({}));
  const adminStill = await fetch('/api/admin/check').then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  if (adminStill.isAdmin || (still.staff && !still.staff.mustSetUpSecondStep)) return;
  closeModal();
  await checkAuth();
  const msg = document.getElementById('loginMsg');
  if (msg) { msg.textContent = 'Your sign-in had ended, so the last change was not saved. Sign in again and do it once more.'; msg.className = 'form-msg error'; }
};

// ---------- the card at the top of the side menu ----------
function renderNavProfile() {
  const nav = document.getElementById('adminNav');
  if (!nav || nav.querySelector('.nav-profile') || !ADMIN_ME) return;
  const initial = (ADMIN_ME.name || '?').trim().charAt(0).toUpperCase();
  const card = document.createElement('div');
  card.className = 'nav-profile';
  card.innerHTML = `
    <span class="nav-profile-mark" aria-hidden="true">${escapeHtml(initial)}</span>
    <span class="nav-profile-text">
      <strong>${escapeHtml(ADMIN_ME.name || 'Signed in')}</strong>
      <span>${escapeHtml(ADMIN_ME.roleLabel || '')}</span>
      ${ADMIN_ME.chapterName ? `<span class="nav-profile-chapter">${escapeHtml(ADMIN_ME.chapterName)}</span>` : ''}
    </span>`;
  nav.prepend(card);
}

// ---------- counts on the side menu ----------
// What is waiting, on the item that deals with it. The same questions the
// Today buttons ask (renderAdminToday), so the two can never disagree. An item
// this account does not have, or a count that cannot be read, shows nothing.
const NAV_COUNTS = {
  joinRequests: async () => (await fetchJSON('/api/admin/join-requests')).filter(r => r.status === 'new').length,
  prayerRequests: async () => (await fetchJSON('/api/admin/prayer-requests')).filter(r => r.status === 'new').length,
  contactMessages: async () => (await fetchJSON('/api/admin/contact-messages')).filter(m => m.status !== 'replied').length,
  welfare: async () => (await fetchJSON('/api/welfare/requests')).filter(w => ['submitted', 'under_review'].includes(w.status)).length
};
let navBadgeTimer = null;
function refreshNavBadges() {
  clearTimeout(navBadgeTimer);
  navBadgeTimer = setTimeout(async () => {
    for (const [panel, count] of Object.entries(NAV_COUNTS)) {
      const btn = document.querySelector(`#adminNav button[data-panel="${panel}"]`);
      if (!btn || btn.closest('[hidden]') || getComputedStyle(btn).display === 'none') continue;
      let n = 0;
      try { n = Number(await count()) || 0; } catch (e) { n = 0; }
      let badge = btn.querySelector('.nav-count');
      if (!n) { if (badge) badge.remove(); continue; }
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nav-count';
        btn.appendChild(badge);
      }
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.setAttribute('aria-label', `${n} waiting`);
    }
  }, 250);
}

// "National by default, chapter operations belong to chapters"
// (GOVERNANCE_TIER_REVIEW.md). True once there's more than one active
// chapter - deliberately inert with a single chapter (ADMIN_CHAPTERS.length
// !== 1), the same "single chapter, zero friction" rule the server applies,
// so nothing changes for ACONSU's current single-chapter deployment.
function isTrueNationalScope() {
  return ADMIN_SCOPE.isNational && ADMIN_CHAPTERS.length !== 1;
}

// ---------- National oversees, it does not run ----------
// The server already refuses a National Coordinator's writes to anything a
// chapter runs (the oversight chokepoint in server.js), so this is not the
// security boundary. It is what keeps the screen honest: without it National
// was shown every Save, Delete and Approve a chapter admin gets, and every
// one of them answered with a refusal.
//
// Only the nationalCoordinator role, exactly as on the server. The env admin
// login is the break-glass account and keeps every button.
const NATIONAL_WRITABLE_PANELS = new Set(['staff', 'settings']);
// Default-deny, like the server: in a read-only panel every control is hidden
// unless it is listed here as one that only looks. A control left off this
// list is hidden, which costs a view; a write left visible costs a refusal.
const OVERSIGHT_READ_CONTROLS = [
  '[data-activity-panel]', '[data-open-kpi-panel]', // overview drill-downs
  '[data-view-regs]', '[data-view-topic]', '[data-view-form-subs]',
  '[data-add-note]',                                // opens the case notes; saving them is hidden
  '#cancelModalBtn'
].join(',');
let CURRENT_PANEL = 'overview';

function isOversightOnly() {
  return ADMIN_SCOPE.role === 'nationalCoordinator';
}
function oversightLocks(panelName) {
  return isOversightOnly() && !NATIONAL_WRITABLE_PANELS.has(panelName);
}

// Idempotent, so it can run on every re-render: hiding and disabling are
// attribute changes, and the note is only added when it is missing.
function lockForOversight(root, { note = false, text = '' } = {}) {
  root.querySelectorAll('button, input[type="submit"], input[type="button"]').forEach(el => {
    if (!el.matches(OVERSIGHT_READ_CONTROLS)) el.style.display = 'none';
  });
  root.querySelectorAll('input, select, textarea').forEach(el => { el.disabled = true; });
  if (note && !root.querySelector(':scope > .oversight-note')) {
    const p = document.createElement('p');
    p.className = 'oversight-note';
    p.textContent = text || 'View only. National oversees chapters. Changes here are made by the chapter’s own admin.';
    root.prepend(p);
  }
}

// ---------- A chapter is its own ----------
// The main admin can change a chapter's look (site settings, artwork, media,
// custom pages, department pages), its events, its members and its leadership
// accounts only while that chapter has asked it to (see
// routes/chapter-requests.js, which is what actually refuses). Here the panels
// say so, and lock, rather than offering buttons that would all be refused.
// Each panel names what in it is the chapter's, for the note at its top.
const CHAPTER_OWN_PANELS = new Map([
  ['chapterSettings', 'look'], ['pages', 'look'], ['media', 'look'], ['departments', 'look'],
  ['events', 'events'], ['members', 'members'], ['joinRequests', 'members'], ['alumni', 'members'],
  ['executives', 'executive offices'], ['staff', 'leadership accounts']
]);
// Leadership Accounts is locked row by row instead (renderStaffAccounts): the
// National Coordinator accounts in it are the main admin's own.
const LOCKED_BY_ROW = new Set(['staff']);
let LOOK_STATUS = null;
const HELPING_KEY = 'aconsu.helpingChapter';
function helpingChapter() { try { return sessionStorage.getItem(HELPING_KEY) || ''; } catch (e) { return ''; } }

function chapterLocked(panelName) {
  return ADMIN_SCOPE.role === 'admin' && !!LOOK_STATUS && LOOK_STATUS.canChange === false && CHAPTER_OWN_PANELS.has(panelName);
}

function chapterNoteText(panelName) {
  const name = (LOOK_STATUS && LOOK_STATUS.chapterName) || 'This chapter';
  const what = CHAPTER_OWN_PANELS.get(panelName) || 'look';
  const owns = what === 'look' ? `${name}'s look belongs to ${name}. You can change it` : `${name}'s ${what} belong to ${name}. You can change them`;
  return `${owns} only when the chapter asks: their Chapter Admin or Coordinator sends a request from Ask National for Help. View only until then.`;
}

// A line at the top of each of the chapter's panels while working at its
// request, so it is clear whose this is and why it is open.
function markAskedPanel(panel) {
  if (!LOOK_STATUS || LOOK_STATUS.reason !== 'asked' || panel.querySelector(':scope > .cr-notice')) return;
  const r = LOOK_STATUS.request || {};
  const div = document.createElement('div');
  div.className = 'cr-notice good';
  div.setAttribute('role', 'status');
  div.textContent = `${LOOK_STATUS.chapterName} asked for help: "${r.message || ''}". You can make changes for it until ${r.expiresAt ? new Date(r.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'the request is closed'}.`;
  panel.prepend(div);
}

async function initLookGuard() {
  if (ADMIN_SCOPE.role !== 'admin') return;
  try { LOOK_STATUS = await fetchJSON('/api/chapter-requests/status'); } catch (e) { LOOK_STATUS = null; }
  const watch = (el, decide) => {
    if (!el) return;
    const run = () => decide(el);
    new MutationObserver(run).observe(el, { childList: true, subtree: true });
    run();
  };
  CHAPTER_OWN_PANELS.forEach((what, name) => watch(document.getElementById(`panel-${name}`), (panel) => {
    if (!chapterLocked(name)) markAskedPanel(panel);
    else if (!LOCKED_BY_ROW.has(name)) lockForOversight(panel, { note: true, text: chapterNoteText(name) });
  }));
  watch(document.getElementById('modalContent'), (modal) => {
    if (chapterLocked(CURRENT_PANEL) && !LOCKED_BY_ROW.has(CURRENT_PANEL)) lockForOversight(modal);
  });
}

// Working on another chapter's look, at its request, from a dashboard that
// otherwise shows national work only. The chapter is chosen for this browser
// tab, and only the look panels open.
function startHelping(chapterId) {
  try {
    sessionStorage.setItem(HELPING_KEY, chapterId);
    sessionStorage.setItem(HELPING_KEY + '.previous', getSelectedChapterId());
  } catch (e) { /* the tab will simply not remember */ }
  setSelectedChapterId(chapterId);
  window.location.reload();
}
function stopHelping() {
  let previous = '';
  try { previous = sessionStorage.getItem(HELPING_KEY + '.previous') || ''; sessionStorage.removeItem(HELPING_KEY); sessionStorage.removeItem(HELPING_KEY + '.previous'); } catch (e) { /* nothing kept */ }
  setSelectedChapterId(previous);
  window.location.reload();
}

// Panels re-render themselves after every action and modals are rebuilt on
// every open, so rather than touch twenty renderers, watch for new content
// and lock it as it lands.
function initOversightMode() {
  if (!isOversightOnly()) return;
  document.body.classList.add('oversight-only');
  const hub = document.getElementById('navContentHubBtn');
  if (hub) hub.style.display = 'none';
  const quick = document.getElementById('mobileQuickActionsBtn');
  if (quick) quick.style.display = 'none';
  const watch = (el, locks, opts) => {
    if (!el) return;
    const run = () => { if (locks()) lockForOversight(el, opts); };
    new MutationObserver(run).observe(el, { childList: true, subtree: true });
    run();
  };
  document.querySelectorAll('.admin-panel').forEach(panel => {
    const name = panel.id.replace(/^panel-/, '');
    watch(panel, () => oversightLocks(name), { note: true });
  });
  // A modal belongs to whichever panel opened it.
  watch(document.getElementById('modalContent'), () => oversightLocks(CURRENT_PANEL));
}

// Phase D - the national actor's admin nav is a wall of 22 chapter-operations
// panels that were never national's to begin with (see Finding 1). Panels
// tagged data-scope="chapter" in admin.html are hidden at true national
// scope; a group collapses entirely once every one of its panels is hidden.
// Global Settings and the National Portal link are untagged and always
// follow their own national-only visibility, set in showAdminShell.
function applyNavScopeVisibility() {
  const pruned = isTrueNationalScope();
  document.querySelectorAll('#adminNav [data-scope="chapter"]').forEach(el => {
    el.style.display = pruned ? 'none' : '';
  });
  document.querySelectorAll('#adminNav .nav-group').forEach(group => {
    const body = group.querySelector('.nav-group-body');
    if (!body) return;
    const anyVisible = Array.from(body.children).some(child => child.style.display !== 'none');
    group.style.display = anyVisible ? '' : 'none';
  });
  if (pruned && ADMIN_SCOPE.role === 'admin' && helpingChapter()) {
    document.querySelectorAll('#adminNav [data-scope="chapter"]').forEach(el => {
      if (CHAPTER_OWN_PANELS.has(el.dataset.panel)) el.style.display = '';
    });
    document.querySelectorAll('#adminNav .nav-group').forEach(group => {
      const body = group.querySelector('.nav-group-body');
      if (body && Array.from(body.children).some(child => child.style.display !== 'none')) group.style.display = '';
    });
  }
  const hint = document.getElementById('adminNavScopeHint');
  if (hint) hint.hidden = !pruned;
  return pruned;
}

// Just enough to know whether a second chapter exists - this dashboard no
// longer offers a way to step into one (chapter operations are that
// chapter's own admin's job), so there's nothing else to fetch here.
async function loadAdminChapterCount() {
  if (!ADMIN_SCOPE.isNational) return;
  try { ADMIN_CHAPTERS = await fetchJSON('/api/national/chapters'); }
  catch (e) { ADMIN_CHAPTERS = []; }
}

async function showAdminShell() {
  document.getElementById('loginWrap').style.display = 'none';
  document.getElementById('adminShell').style.display = 'block';

  initAdminNav();
  renderNavProfile();
  initMobileAdminUi();
  initCommandPalette();
  // Awaited so ADMIN_CHAPTERS is populated before the nav is pruned and the
  // first panel loads - otherwise both would briefly judge scope off an
  // empty chapter list and mis-render on the very first paint.
  await loadAdminChapterCount();
  await initLookGuard();
  applyNavScopeVisibility();
  initOversightMode();
  refreshNavBadges();
  setInterval(() => { if (!document.hidden) refreshNavBadges(); }, 120000);
  window.addEventListener('focus', () => refreshNavBadges());
  // Asking for help is the chapter's; seeing the requests is National's.
  const askBtn = document.getElementById('navAskNationalBtn');
  const inboxBtn = document.getElementById('navChapterRequestsBtn');
  if (askBtn) askBtn.style.display = ['coordinator', 'chapterAdmin'].includes(ADMIN_SCOPE.role) ? 'flex' : 'none';
  if (inboxBtn) inboxBtn.style.display = ADMIN_SCOPE.isNational ? 'flex' : 'none';
  if (ADMIN_SCOPE.role === 'admin' && helpingChapter()) {
    const main = document.getElementById('adminMain');
    const bar = document.createElement('div');
    bar.className = 'cr-notice good';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `You are working on <strong>${escapeHtml((LOOK_STATUS && LOOK_STATUS.chapterName) || 'a chapter')}</strong> at its request.${LOOK_STATUS && !LOOK_STATUS.canChange ? ' The request has closed, so it is view only now.' : ''} <button type="button" class="btn btn-outline btn-sm" id="stopHelpingBtn">Stop</button>`;
    if (main) main.prepend(bar);
    document.getElementById('stopHelpingBtn').addEventListener('click', stopHelping);
  }

  // Chapter badge + brand: national is its own identity; a chapter-scoped
  // account's portal identity IS its chapter, front and center.
  const badge = document.getElementById('adminChapterBadge');
  const brand = document.getElementById('adminBrandName');
  if (ADMIN_SCOPE.isNational) {
    if (badge) badge.textContent = isOversightOnly() ? 'National · View only'
      : (isTrueNationalScope() ? 'National, Public App & Events' : 'National Admin');
    if (brand) brand.textContent = 'ACONSU Admin';
    const natBtn = document.getElementById('navNationalBtn');
    const globBtn = document.getElementById('navGlobalSettingsBtn');
    if (natBtn) natBtn.style.display = 'flex';
    if (globBtn) globBtn.style.display = 'flex';
    // Shown after the nav was first pruned, so their group has to be judged
    // again: a group whose every button was hidden at that moment was hidden
    // with them, and stayed hidden once they appeared.
    applyNavScopeVisibility();
  } else if (ADMIN_SCOPE.chapterId) {
    fetchJSON('/api/admin/chapter-settings')
      .then(cs => {
        const name = cs.name || ADMIN_SCOPE.chapterId;
        // Named once: "ACONSU-KNUST", not "ACONSU: ACONSU-KNUST" with the same
        // name again in the badge beside it, which crowded a phone's header.
        const named = /^aconsu\b/i.test(name);
        if (badge) badge.textContent = named ? 'Chapter admin' : `${name}`;
        if (brand) brand.textContent = named ? name : `ACONSU: ${name}`;
      })
      .catch(() => {
        if (badge) badge.textContent = `${ADMIN_SCOPE.chapterId}`;
        if (brand) brand.textContent = `ACONSU: ${ADMIN_SCOPE.chapterId}`;
      });
  }

  // The Log Out button has always been in the markup but was never bound to
  // anything, so clicking it did nothing at all. Bound once here, after the
  // shell exists (admin.html and chapter.html both load this file).
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn && !logoutBtn.dataset.bound) {
    logoutBtn.dataset.bound = '1';
    logoutBtn.addEventListener('click', async () => {
      closeOverviewStream();
      await fetchJSON('/api/portal/logout', { method: 'POST' }).catch(() => {});
      window.location.href = '/admin.html';
    });
  }

  loadPanel('overview');
}

function readAdminNavState() {
  try { return JSON.parse(localStorage.getItem(ADMIN_NAV_STATE_KEY) || '{}'); } catch (e) { return {}; }
}

function writeAdminNavState(state) {
  try { localStorage.setItem(ADMIN_NAV_STATE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}

function setNavGroupOpen(groupName, isOpen) {
  const group = document.querySelector(`.nav-group[data-nav-group="${groupName}"]`);
  if (!group) return;
  group.classList.toggle('open', isOpen);
  const state = readAdminNavState();
  state[groupName] = !!isOpen;
  writeAdminNavState(state);
}

function expandGroupForPanel(name) {
  const btn = document.querySelector(`#adminNav button[data-panel="${name}"]`);
  const group = btn && btn.closest('.nav-group');
  if (group && group.dataset.navGroup) setNavGroupOpen(group.dataset.navGroup, true);
}

function openAdminPanel(name) {
  const btn = document.querySelector(`#adminNav button[data-panel="${name}"]`);
  if (btn) {
    if (window.AconsuToday) AconsuToday.visited('admin', name);
    document.getElementById('adminNav').querySelectorAll('button[data-panel]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    expandGroupForPanel(name);
    document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
    const panel = document.getElementById(`panel-${name}`);
    if (panel) panel.classList.add('active');
    closeMobileNav();
    loadPanel(name);
    refreshNavBadges();
  }
}

function closeMobileNav() {
  const nav = document.getElementById('adminNav');
  const backdrop = document.getElementById('adminSideBackdrop');
  if (nav) nav.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
  const btn = document.getElementById('mobileNavBtn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function initMobileAdminUi() {
  const navBtn = document.getElementById('mobileNavBtn');
  const actionsBtn = document.getElementById('mobileQuickActionsBtn');
  const nav = document.getElementById('adminNav');
  const backdrop = document.getElementById('adminSideBackdrop');
  if (navBtn && nav && backdrop) {
    navBtn.setAttribute('aria-expanded', 'false');
    navBtn.addEventListener('click', () => {
      nav.classList.toggle('open');
      backdrop.classList.toggle('open', nav.classList.contains('open'));
      navBtn.setAttribute('aria-expanded', nav.classList.contains('open') ? 'true' : 'false');
    });
    backdrop.addEventListener('click', closeMobileNav);
  }
  if (actionsBtn) {
    actionsBtn.addEventListener('click', () => {
      showModal(`
        <h3 style="margin-top:0;">Shortcuts</h3>
        <div class="sheet-list">
          <div class="sheet-item"><button class="btn btn-primary btn-sm" data-mobile-action="members">Open Members</button></div>
          <div class="sheet-item"><button class="btn btn-primary btn-sm" data-mobile-action="events">Create Event</button></div>
          <div class="sheet-item"><button class="btn btn-primary btn-sm" data-mobile-action="notifications">Send Notification</button></div>
          <div class="sheet-item"><button class="btn btn-primary btn-sm" data-mobile-action="chapterSettings">Chapter Settings</button></div>
        </div>
      `, { bottomSheet: true });
      document.querySelectorAll('[data-mobile-action]').forEach(btn => {
        btn.addEventListener('click', () => {
          const panel = btn.dataset.mobileAction;
          closeModal();
          openAdminPanel(panel);
          if (panel === 'events') whenElementReady('#addBtn-events', (el) => el.click());
          if (panel === 'notifications') whenElementReady('#notifTitle', (el) => el.focus());
        });
      });
    });
  }
}

// ---------- nav ----------
function initAdminNav() {
  const navState = readAdminNavState();
  document.getElementById('adminNav').querySelectorAll('[data-toggle-group]').forEach(btn => {
    const groupName = btn.dataset.toggleGroup;
    const group = btn.closest('.nav-group');
    const initialOpen = navState[groupName] !== undefined ? !!navState[groupName] : group.classList.contains('open');
    group.classList.toggle('open', initialOpen);
    btn.addEventListener('click', () => setNavGroupOpen(groupName, !group.classList.contains('open')));
  });
  document.getElementById('adminNav').querySelectorAll('button[data-panel]').forEach(btn => {
    btn.addEventListener('click', () => {
      openAdminPanel(btn.dataset.panel);
    });
  });
}

async function loadPanel(name) {
  const handlers = {
    overview: renderOverview,
    departments: () => renderResourcePanel('departments', DEPARTMENT_FIELDS, 'Department'),
    executives: renderExecutives,
    members: renderMembers,
    notifications: renderNotifications,
    events: () => renderResourcePanel('events', EVENT_FIELDS, 'Event'),
    sermons: () => renderResourcePanel('sermons', SERMON_FIELDS, 'Sermon'),
    bibleStudies: renderBibleStudies,
    groups: renderGroupsAdmin,
    welfare: renderWelfareAdmin,
    chatModeration: renderChatModeration,
    forms: renderFormsAdmin,
    pages: () => renderResourcePanel('pages', PAGE_FIELDS, 'Page'),
    media: renderMediaLibrary,
    reports: renderReportsPanel,
    staff: renderStaffAccounts,
    joinRequests: renderJoinRequests,
    prayerRequests: renderPrayerRequests,
    testimonies: renderTestimonies,
    contactMessages: renderContactMessages,
    // Alumni requests for this chapter, and the church's monthly theme (this
    // chapter proposes; National approves). Screens shared with the National
    // portal: js/church-life-ui.js.
    alumni: () => renderChapterPanel('panel-alumni', (el) =>
      ChurchLifeUI.alumniPanel(el, { base: '/api/admin/alumni', national: false, reopen: () => loadPanel('alumni') })),
    theme: () => renderChapterPanel('panel-theme', (el) =>
      ChurchLifeUI.themeProposalPanel(el, { reopen: () => loadPanel('theme') })),
    chapterSettings: renderChapterSettings,
    askNational: () => renderChapterPanel('panel-askNational', (el) => ChapterRequests.renderAsk(el)),
    chapterRequests: () => renderChapterPanel('panel-chapterRequests', (el) =>
      ChapterRequests.renderInbox(el, { onWork: ADMIN_SCOPE.role === 'admin' && ADMIN_CHAPTERS.length > 1 ? startHelping : null })),
    settings: renderSettings
  };
  // Navigating away from the overview panel leaves nothing listening for its
  // pushes; renderOverview() re-opens the connection when it's shown again.
  if (name !== 'overview') closeOverviewStream();
  CURRENT_PANEL = name;
  if (handlers[name]) handlers[name]();
}

// A panel that loads from the server, and says in words when it cannot,
// instead of sitting on "Loading..." for good.
async function renderChapterPanel(id, draw) {
  const el = document.getElementById(id);
  el.innerHTML = skeletonHtml();
  try { await draw(el); }
  catch (e) { el.innerHTML = `<p class="empty-state">${escapeHtml(e.message || 'Could not load this.')}</p>`; }
}

// ---------- overview ----------
function closeOverviewStream() {
  if (OVERVIEW_STREAM) { OVERVIEW_STREAM.close(); OVERVIEW_STREAM = null; }
}

function overviewTrendLabel(trend = {}) {
  const symbol = trend.direction === 'up' ? '▲' : (trend.direction === 'down' ? '▼' : '•');
  const pct = Math.abs(Number(trend.percent || 0));
  const detail = pct ? `${pct}%` : 'no change';
  return `${symbol} ${detail} vs previous week`;
}
function overviewActivityTime(value) {
  if (!value) return 'Unknown time';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Unknown time';
  return d.toLocaleString();
}

// Pure render: builds the panel from one overview payload. Called for the
// first paint (from fetchJSON below) and again for every live push the SSE
// connection delivers, so a push looks exactly like a fresh load - no
// separate "delta" shape to keep in sync with the server.
// Panels are referred to by their internal key ('prayerRequests',
// 'chatModeration'), which is fine in code and wrong on a button - the
// dashboard was offering "Open prayerRequests" to a Chapter Admin. The nav
// already holds the human name for every panel, so it is read from there
// rather than kept in a second list that would drift from it. Falls back to
// spacing out the key if a panel is somehow not in this page's nav.
function panelLabel(panelKey) {
  const btn = document.querySelector(`#adminNav button[data-panel="${panelKey}"]`);
  if (btn) {
    const copy = btn.cloneNode(true);
    copy.querySelectorAll('.nav-icon, .nav-count').forEach(n => n.remove());
    const text = (copy.textContent || '').trim();
    if (text) return text;
  }
  return String(panelKey)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

function renderOverviewData(el, data) {
  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2 style="margin:0;">Operational Dashboard</h2>
        <p class="hint" style="margin:4px 0 0;">${escapeHtml((data.chapter && data.chapter.name) || 'Chapter')} • Live as of ${overviewActivityTime(data.generatedAt)}</p>
      </div>
      <div class="hint">Tap any figure to see what is behind it</div>
    </div>
    <div class="kpi-grid">
      ${data.kpis.map((kpi, idx) => `
        <button type="button" class="kpi-card" data-kpi-index="${idx}">
          <div class="kpi-label">${escapeHtml(kpi.label)}</div>
          <div class="kpi-value">${escapeHtml(String(kpi.value))}</div>
          <div class="kpi-trend ${escapeHtml(kpi.trend.direction || 'flat')}">${escapeHtml(overviewTrendLabel(kpi.trend))}</div>
        </button>
      `).join('')}
    </div>
    <div class="overview-stream">
      <div class="panel-head" style="margin-bottom:10px;">
        <h3 style="margin:0;">Live Pastoral Care &amp; Activity Stream</h3>
        <small class="hint">${data.activity.length} recent updates</small>
      </div>
      <ul>
        ${data.activity.map((item) => `
          <li>
            <strong>${escapeHtml(item.label || 'Activity')}</strong>: ${escapeHtml(item.title || '')}<br>
            <small>${escapeHtml(item.detail || '')}</small><br>
            <small class="hint">${escapeHtml(overviewActivityTime(item.at))}</small><br>
            ${item.panel ? `<button type="button" class="btn btn-outline btn-sm" data-activity-panel="${escapeHtml(item.panel)}">Open ${escapeHtml(panelLabel(item.panel))}</button>` : ''}
          </li>
        `).join('') || '<li><span class="hint">No recent updates yet.</span></li>'}
      </ul>
    </div>
  `;
  el.querySelectorAll('[data-kpi-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kpi = data.kpis[Number(btn.dataset.kpiIndex)];
      const list = Array.isArray(kpi.drilldown) ? kpi.drilldown : [];
      showModal(`
        <h3 style="margin-top:0;">${escapeHtml(kpi.label)}</h3>
        <p class="hint" style="margin-top:4px;">Current value: <strong>${escapeHtml(String(kpi.value))}</strong></p>
        <div class="sheet-list">
          ${list.map((row) => `
            <div class="sheet-item">
              <h4>${escapeHtml(row.title || row.name || row.date || 'Item')}</h4>
              <p>${escapeHtml(row.detail || row.location || row.serviceType || row.level || '')}</p>
            </div>
          `).join('') || '<p class="hint">No drill-down rows yet.</p>'}
        </div>
        ${kpi.drilldownPanel ? `<button class="btn btn-primary btn-sm" data-open-kpi-panel="${escapeHtml(kpi.drilldownPanel)}" style="margin-top:12px;">Open ${escapeHtml(panelLabel(kpi.drilldownPanel))}</button>` : ''}
      `, { bottomSheet: true });
      const openBtn = document.querySelector('[data-open-kpi-panel]');
      if (openBtn) {
        openBtn.addEventListener('click', () => {
          closeModal();
          openAdminPanel(openBtn.dataset.openKpiPanel);
        });
      }
    });
  });
  el.querySelectorAll('[data-activity-panel]').forEach((btn) => {
    btn.addEventListener('click', () => openAdminPanel(btn.dataset.activityPanel));
  });
}

// Opens (or replaces) the live push connection for one chapter's dashboard.
// Native EventSource reconnects on its own after a drop, so there is no
// client-side polling fallback to maintain alongside it.
function subscribeOverviewStream(chapterId) {
  closeOverviewStream();
  if (!chapterId || typeof EventSource === 'undefined') return;
  const es = new EventSource(`/api/admin/overview/stream?chapterId=${encodeURIComponent(chapterId)}`);
  OVERVIEW_STREAM = es;
  es.addEventListener('overview', (evt) => {
    const panel = document.getElementById('panel-overview');
    if (!panel || !panel.classList.contains('active') || es !== OVERVIEW_STREAM) return;
    try { renderOverviewData(document.getElementById('overviewBody') || panel, JSON.parse(evt.data)); } catch (e) { /* wait for the next push */ }
  });
}

async function renderOverview() {
  const el = document.getElementById('panel-overview');
  el.innerHTML = skeletonHtml();
  closeOverviewStream();
  // The operational dashboard is a chapter's dashboard - there is no
  // meaningful cross-chapter version of "this week's attendance", and running
  // one is each chapter's own admin's job now, not national's. Point at the
  // National Portal's aggregate/readiness view instead of a raw error.
  if (isTrueNationalScope()) {
    el.innerHTML = `
      <div class="panel-head">
        <div>
          <h2>Operational Dashboard</h2>
          <p class="hint" style="margin:4px 0 0;">This dashboard belongs to a chapter.</p>
        </div>
      </div>
      <p class="empty-state">
        Chapter operations are run by each chapter's own admin. Open the <a href="/national.html">National Portal</a>
        for chapter readiness and the cross-chapter picture.
      </p>`;
    return;
  }
  // Today first, then the dashboard under it. The live updates redraw only
  // the dashboard, so the Today screen is not thrown away by each one.
  el.innerHTML = `<div id="adminToday"></div><div id="overviewBody">${skeletonHtml()}</div>`;
  renderAdminToday(document.getElementById('adminToday'));
  const body = document.getElementById('overviewBody');
  try {
    const data = await fetchJSON('/api/admin/overview');
    renderOverviewData(body, data);
    subscribeOverviewStream(data.chapter && data.chapter.id);
  } catch (e) {
    body.innerHTML = `<p class="empty-state">Could not load overview. ${escapeHtml(e.message || '')}</p>`;
  }
}

// The chapter admin's week (today.js): five buttons over the dashboard, and
// the first steps for a new admin. Counts are read from the routes the panels
// use; a panel this account does not have is left off.
function renderAdminToday(el) {
  if (!window.AconsuToday || !el) return;
  const shown = (key) => {
    const btn = document.querySelector(`#adminNav button[data-panel="${key}"]`);
    return !!btn && !btn.closest('[hidden]') && getComputedStyle(btn).display !== 'none';
  };
  AconsuToday.render(el, {
    portal: 'admin',
    intro: 'What is waiting for the chapter admin this week. The full dashboard is below.',
    actions: [
      { panel: 'joinRequests', label: 'Join requests', count: async (get) => (await get('/api/admin/join-requests')).filter(r => r.status === 'new').length, one: 'to answer', many: 'to answer' },
      { panel: 'prayerRequests', label: 'Prayer requests', count: async (get) => (await get('/api/admin/prayer-requests')).filter(r => r.status === 'new').length },
      { panel: 'contactMessages', label: 'Messages', count: async (get) => (await get('/api/admin/contact-messages')).filter(m => m.status !== 'replied').length, one: 'to answer', many: 'to answer' },
      { panel: 'welfare', label: 'Welfare requests', count: async (get) => (await get('/api/welfare/requests')).filter(w => ['submitted', 'under_review'].includes(w.status)).length },
      { panel: 'events', label: 'Add an event' }
    ],
    checklist: [
      { key: 'chapterSettings', label: 'Set your chapter\'s service time and place' },
      { key: 'staff', label: 'Create your leaders\' accounts' },
      { key: 'members', label: 'Look through your members' },
      { key: 'events', label: 'Add an event' }
    ],
    has: shown,
    open: (key) => { openAdminPanel(key); window.scrollTo(0, 0); },
    menuId: 'adminNav',
    allTools: () => {
      const nav = document.getElementById('adminNav');
      nav.classList.add('open');
      const backdrop = document.getElementById('adminSideBackdrop');
      if (backdrop) backdrop.classList.add('open');
      const first = nav.querySelector('button[data-panel]:not([data-panel="overview"])');
      if (first) first.focus();
    }
  });
}

// ---------- resource field configs ----------
const DEPARTMENT_FIELDS = [
  { key: 'name', label: 'Department Name', type: 'text', required: true },
  { key: 'tagline', label: 'Tagline', type: 'text' },
  { key: 'description', label: 'Description', type: 'textarea' },
  { key: 'meetingDay', label: 'Meeting Day', type: 'text' },
  { key: 'meetingTime', label: 'Meeting Time', type: 'text' },
  { key: 'meetingLocation', label: 'Meeting Location', type: 'text' },
  { key: 'mapUrl', label: 'Map link for the meeting place (optional)', type: 'maplink' }
  // No leader field: who runs a department is the executive holding it (see
  // attachDepartmentLeaders in server.js), not a name typed in here.
];
const EVENT_FIELDS = [
  { key: 'title', label: 'Event Title', type: 'text', required: true },
  { key: 'date', label: 'Date', type: 'date', required: true },
  { key: 'time', label: 'Time', type: 'time', required: true },
  { key: 'location', label: 'Location', type: 'text' },
  { key: 'mapUrl', label: 'Map link for the location (optional)', type: 'maplink' },
  { key: 'description', label: 'Description', type: 'textarea' },
  { key: 'repeat', label: 'Repeats', type: 'repeat' },
  { key: 'registrationEnabled', label: 'Enable registration for this event', type: 'checkbox' },
  { key: 'capacity', label: 'Capacity (0 = unlimited)', type: 'number' },
  { key: 'registrationDeadline', label: 'Registration Deadline', type: 'datetime-local' }
];
const SERMON_FIELDS = [
  { key: 'title', label: 'Title', type: 'text', required: true },
  { key: 'speaker', label: 'Speaker', type: 'text' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'type', label: 'Type (audio/video)', type: 'text' },
  { key: 'url', label: 'Link URL', type: 'text' },
  { key: 'description', label: 'Description', type: 'textarea' }
];
const PAGE_FIELDS = [
  { key: 'title', label: 'Page Title', type: 'text', required: true },
  { key: 'slug', label: 'URL Slug (e.g. ebook-store)', type: 'text', required: true },
  { key: 'navLabel', label: 'Label Shown in Menu', type: 'text' },
  { key: 'type', label: 'Page Type', type: 'select', options: [
    { value: 'gallery', label: 'Photo Gallery (e.g. Sunday Service Pictures)' },
    { value: 'bookshelf', label: 'E-Book / Resource Shelf' },
    { value: 'text', label: 'Plain Info Page' }
  ], required: true },
  { key: 'description', label: 'Short Description (shown under the title)', type: 'text' },
  { key: 'content', label: 'Page Content (only used for "Plain Info Page", separate paragraphs with a blank line)', type: 'textarea' },
  { key: 'showInNav', label: 'Show this page in the main menu', type: 'checkbox' }
];

// ---------- generic CRUD panel ----------
const resourcePageState = {};

async function renderResourcePanel(resource, fields, singular) {
  const el = document.getElementById(`panel-${resource}`);
  el.innerHTML = skeletonHtml();
  const items = await fetchJSON(`/api/${resource}`);
  const page = resourcePageState[resource] || 1;
  const pageItems = paginate(items, page, ROWS_PER_PAGE);

  el.innerHTML = `
    <div class="panel-head">
      <h2>${singular}s (${items.length})</h2>
      <button class="btn btn-primary btn-sm" id="addBtn-${resource}">+ Add ${singular}</button>
    </div>
    <table>
      <thead><tr>${resource === 'departments' ? '<th>Header</th>' : ''}${fields.slice(0, 3).map(f => `<th>${f.label}</th>`).join('')}${resource === 'events' ? '<th>Registrations</th>' : ''}<th>Actions</th></tr></thead>
      <tbody>
        ${pageItems.map(item => `
          <tr>
            ${resource === 'departments' ? `<td>
              <button type="button" class="dept-thumb" data-header-image="${item.id}" aria-label="${item.headerImageFileId ? 'Change' : 'Add'} the header for ${escapeHtml(item.name || '')}">
                ${item.headerImageFileId ? `<img src="/api/files/${item.headerImageFileId}" alt="">` : 'Add a header'}
              </button>
            </td>` : ''}
            ${fields.slice(0, 3).map((f, idx) => `<td>${idx === 0 && resource === 'events' && item.isNational ? '<span class="badge" style="margin-right:6px;">National</span>' : ''}${escapeHtml(String(item[f.key] || ''))}${idx === 0 && resource === 'events' && item.repeats ? `<br><small class="muted">${escapeHtml(item.recurring || 'Repeats')}${item.moved ? ', moved this time' : ''}</small>` : ''}</td>`).join('')}
            ${resource === 'events' ? `<td>${item.registrationEnabled ? `<button data-view-regs="${item.id}" data-title="${escapeHtml(item.title)}">View (${item.capacity > 0 ? `cap ${item.capacity}` : 'unlimited'})</button>` : '-'}</td>` : ''}
            <td class="row-actions">
              ${resource === 'events' && item.isNational ? `<span class="tiny muted">Managed from the National Portal</span>` : `
                ${resource === 'departments' ? `<button data-header-image="${item.id}">Header Image</button>` : ''}
                ${resource === 'events' && item.repeats ? `<button data-next-one="${item.id}">This one</button>` : ''}
                <button data-edit="${item.id}">Edit</button>
                <button class="danger" data-delete="${item.id}">Delete</button>
              `}
            </td>
          </tr>
        `).join('') || `<tr><td colspan="${fields.length + (resource === 'events' ? 2 : 1) + (resource === 'departments' ? 1 : 0)}">No ${singular.toLowerCase()}s yet.</td></tr>`}
      </tbody>
    </table>
    <div id="resourcePagination-${resource}"></div>
  `;

  renderPaginationControls(`resourcePagination-${resource}`, items.length, ROWS_PER_PAGE, page, (p) => {
    resourcePageState[resource] = p;
    renderResourcePanel(resource, fields, singular);
  });

  if (resource === 'events') {
    el.querySelectorAll('[data-view-regs]').forEach(btn => {
      btn.addEventListener('click', () => openRegistrationsModal(btn.dataset.viewRegs, btn.dataset.title));
    });
    el.querySelectorAll('[data-next-one]').forEach(btn => {
      btn.addEventListener('click', () => AconsuRepeat.openNextOne(items.find(i => i.id === btn.dataset.nextOne), '/api/admin/events', () => renderResourcePanel(resource, fields, singular)));
    });
  }
  if (resource === 'departments') {
    el.querySelectorAll('[data-header-image]').forEach(btn => {
      btn.addEventListener('click', () => openDepartmentImageModal(items.find(i => i.id === btn.dataset.headerImage)));
    });
  }

  document.getElementById(`addBtn-${resource}`).addEventListener('click', () => openResourceForm(resource, fields, singular));
  el.querySelectorAll('[data-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = items.find(i => i.id === btn.dataset.edit);
      openResourceForm(resource, fields, singular, item);
    });
  });
  el.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Delete this ${singular.toLowerCase()}? This can't be undone.`)) return;
      await fetchJSON(`/api/admin/${resource}/${btn.dataset.delete}`, { method: 'DELETE' });
      renderResourcePanel(resource, fields, singular);
    });
  });
}

function openResourceForm(resource, fields, singular, item) {
  const isEdit = !!item;
  const formHtml = `
    <h3>${isEdit ? 'Edit' : 'Add'} ${singular}</h3>
    <form id="resourceForm">
      ${fields.map(f => {
        const val = item ? item[f.key] : undefined;
        if (f.type === 'textarea') {
          return `<div class="field"><label>${f.label}</label><textarea data-key="${f.key}">${escapeHtml(val || '')}</textarea></div>`;
        }
        if (f.type === 'select') {
          return `<div class="field"><label>${f.label}</label>
            <select data-key="${f.key}" ${f.required ? 'required' : ''}>
              ${f.options.map(o => `<option value="${o.value}" ${val === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}
            </select></div>`;
        }
        if (f.type === 'checkbox') {
          return `<div class="field checkbox-field">
            <input type="checkbox" data-key="${f.key}" id="field-${f.key}" ${val ? 'checked' : ''}>
            <label for="field-${f.key}" style="margin:0;">${f.label}</label></div>`;
        }
        if (f.type === 'maplink') return mapLinkFieldHtml(`field-${f.key}`, val, f.label);
        if (f.type === 'repeat') return AconsuRepeat.fieldsHtml(item);
        return `<div class="field"><label>${f.label}</label>
          <input type="${f.type}" data-key="${f.key}" value="${escapeHtml(val !== undefined ? val : '')}" ${f.required ? 'required' : ''}></div>`;
      }).join('')}
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="resourceFormMsg"></div>
    </form>
  `;
  showModal(formHtml);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  if (fields.some(f => f.type === 'repeat')) AconsuRepeat.wire(document.getElementById('resourceForm'), '[data-key="date"]');
  document.getElementById('resourceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {};
    fields.forEach(f => {
      if (f.type === 'repeat') { payload[f.key] = AconsuRepeat.read(document.getElementById('resourceForm')); return; }
      const el = document.querySelector(`[data-key="${f.key}"]`) || document.getElementById(`field-${f.key}`);
      if (f.type === 'checkbox') {
        payload[f.key] = el.checked;
      } else if (f.type === 'number') {
        payload[f.key] = Number(el.value || 0);
      } else {
        payload[f.key] = el.value;
      }
    });
    try {
      if (isEdit) {
        await fetchJSON(`/api/admin/${resource}/${item.id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
      } else {
        await fetchJSON(`/api/admin/${resource}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
      }
      closeModal();
      renderResourcePanel(resource, fields, singular);
    } catch (err) {
      document.getElementById('resourceFormMsg').textContent = err.message || 'Could not save.';
      document.getElementById('resourceFormMsg').className = 'form-msg error';
      const box = err.field && (document.querySelector(`[data-key="${err.field}"]`) || document.getElementById(`field-${err.field}`));
      if (box) box.focus();
    }
  });
}

// ---------- leadership accounts ----------
// One portal account per leader, so access follows the person holding the office
// rather than a password everybody knows.
const OFFICES_RUN_BY_EXECUTIVES = ['finance', 'shepherding', 'publicity', 'welfare', 'media'];
const PORTAL_ROLES = [
  { value: 'nationalCoordinator', label: 'National Coordinator', blurb: 'Oversight across every ACONSU chapter. Dashboard, chapters, announcements.', href: '/national.html' },
  { value: 'coordinator', label: 'Chapter Coordinator', blurb: 'Highest chapter authority. Oversight, approvals, chapter-wide announcements.', href: '/coordinator.html' },
  { value: 'chapterAdmin', label: 'Chapter Admin', blurb: 'Day-to-day chapter administration. Chapter-scoped dashboard.', href: '/chapter.html' },
  // Executive is deliberately absent: an executive is a member the Chapter
  // Coordinator promotes, either by approving their application or from the
  // Coordinator's own Leadership Accounts panel, which asks which member.
  { value: 'finance', label: 'Finance', blurb: 'Budgets, ledger, financial reports.', href: '/finance.html' },
  { value: 'shepherding', label: 'Shepherding', blurb: 'Attendance, member care, contact messages.', href: '/shepherding.html' },
  { value: 'publicity', label: 'Publicity', blurb: 'Announcements, SMS, events, testimonies.', href: '/publicity.html' },
  { value: 'welfare', label: 'Welfare', blurb: 'Welfare requests and referrals.', href: '/welfare-portal.html' },
  { value: 'media', label: 'Media', blurb: 'The live stream and the sermons. For media volunteers; the Media Head has their own sign-in.', href: '/media-portal.html' }
];
// Only a National Coordinator may hand out these two - see /api/admin/staff.
const NATIONAL_ONLY_STAFF_ROLES = ['nationalCoordinator', 'coordinator'];
// Every chapter office is held by a member of that chapter, so the server asks
// which one. A National Coordinator belongs to the union rather than to any
// chapter, and is the one account here that doesn't.
const MEMBER_BACKED_STAFF_ROLES = ['coordinator', 'chapterAdmin', 'finance', 'shepherding', 'publicity', 'welfare', 'media'];

async function renderStaffAccounts() {
  const el = document.getElementById('panel-staff');
  el.innerHTML = skeletonHtml();
  const users = await fetchJSON('/api/admin/staff');
  // Until the chapter asks, the main admin keeps only what is its own here:
  // the National Coordinator accounts. The chapter's accounts are view only.
  const locked = chapterLocked('staff');
  const mayEdit = (u) => !locked || u.role === 'nationalCoordinator';

  el.innerHTML = `
    ${locked ? `<p class="oversight-note">${escapeHtml(chapterNoteText('staff'))} National Coordinator accounts are yours and stay open.</p>` : ''}
    <div class="panel-head">
      <h2 style="margin:0;">Leadership Accounts (${users.length})</h2>
      <button class="btn btn-primary btn-sm" id="addStaffBtn">${locked ? '+ Add National Coordinator' : '+ Add Account'}</button>
    </div>
    <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:18px;">
      Each account opens one portal. Give the leader their username and password, then send them the portal link below,
      they sign in there, not here.
    </p>

    <div class="media-grid" style="grid-template-columns: repeat(auto-fill, minmax(220px,1fr)); margin-bottom:26px;">
      ${PORTAL_ROLES.map(r => `
        <div class="media-card" style="padding:14px;">
          <h4 style="margin:0 0 4px;">${r.label}</h4>
          <small class="hint" style="margin:0 0 8px;">${r.blurb}</small>
          <a href="${r.href}" target="_blank" rel="noopener" style="font-size:0.8rem; font-weight:700; color:var(--brand);">${r.href}</a>
          <div style="margin-top:6px; font-size:0.78rem; color:var(--ink-faint);">${users.filter(u => u.role === r.value).length} account(s)</div>
        </div>
      `).join('')}
    </div>

    <table>
      <thead><tr><th>Name</th><th>Username</th><th>Portal</th><th>Status</th><th>Last Sign-In</th><th>Actions</th></tr></thead>
      <tbody>
        ${users.map(u => `
          <tr>
            <td>${escapeHtml(u.name || '-')}</td>
            <td>${escapeHtml(u.username)}</td>
            <td>${escapeHtml((PORTAL_ROLES.find(r => r.value === u.role) || {}).label || u.role)}</td>
            <td><span class="status-pill ${u.active ? 'done' : ''}">${u.active ? 'active' : 'disabled'}</span></td>
            <td>${u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'never'}</td>
            <td class="row-actions">
              ${mayEdit(u) ? `<button data-edit-staff="${u.id}">Edit</button>
              ${u.secondStepOn || u.lockedMinutes ? `<button data-reset-step="${u.id}" data-name="${escapeHtml(u.name || u.username)}">${u.lockedMinutes ? 'Unlock' : 'Reset second step'}</button>` : ''}
              <button class="danger" data-delete-staff="${u.id}">Delete</button>` : '<span class="tiny muted">View only</span>'}
            </td>
          </tr>
        `).join('') || '<tr><td colspan="6">No leadership accounts yet. Add one to give a leader their portal.</td></tr>'}
      </tbody>
    </table>
  `;

  document.getElementById('addStaffBtn').addEventListener('click', () => openStaffForm(null));
  // A lost phone, or an account resting after wrong tries (routes/second-step.js).
  el.querySelectorAll('[data-reset-step]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm(`Reset ${btn.dataset.name}'s second step and unlock the account? They will set it up again when they next sign in, and are signed out now. This is recorded on their account.`)) return;
    try {
      await fetchJSON(`/api/admin/staff/${btn.dataset.resetStep}/second-step/reset`, { method: 'POST' });
      showToast('Done. They can sign in with their password and set it up again.', 'success');
      renderStaffAccounts();
    } catch (err) { showToast(err.message, 'error'); }
  }));
  el.querySelectorAll('[data-edit-staff]').forEach(btn => {
    btn.addEventListener('click', () => openStaffForm(users.find(u => u.id === btn.dataset.editStaff)));
  });
  el.querySelectorAll('[data-delete-staff]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this account? That leader will lose access to their portal immediately.')) return;
      await fetchJSON(`/api/admin/staff/${btn.dataset.deleteStaff}`, { method: 'DELETE' });
      showToast('Account deleted.', 'success');
      renderStaffAccounts();
    });
  });
}

async function openStaffForm(user) {
  const isEdit = !!user;
  // A chapter-scoped admin can't hand out Chapter Coordinator (only National
  // can - see NATIONAL_ONLY_STAFF_ROLES) and never needs a chapter picker,
  // since the server always scopes their accounts to their own chapter.
  // Until the chapter asks, the main admin may open only a National
  // Coordinator's account (see chapterLocked).
  // Finance, Shepherding, Publicity, Welfare and Media are run by the executive
  // in that office (the Financial Secretary, the Shepherding Head...), appointed
  // by the Chapter Coordinator for their year. They are not separate accounts to
  // give out any more; one made before keeps its role when edited.
  const roleOptions = PORTAL_ROLES.filter(r => ADMIN_SCOPE.isNational || !NATIONAL_ONLY_STAFF_ROLES.includes(r.value))
    .filter(r => !chapterLocked('staff') || r.value === 'nationalCoordinator')
    .filter(r => !OFFICES_RUN_BY_EXECUTIVES.includes(r.value) || (isEdit && user.role === r.value));
  let chapters = [];
  if (ADMIN_SCOPE.isNational) {
    chapters = await fetchJSON('/api/national/chapters').catch(() => []);
  }

  showModal(`
    <h3>${isEdit ? 'Edit' : 'New'} Leadership Account</h3>
    <form id="staffForm">
      <div class="field" id="stNameWrap"><label for="stName">Full Name</label>
        <input type="text" id="stName" value="${escapeHtml(user?.name || '')}" placeholder="e.g. Ama Mensah" required>
        ${isEdit ? '' : '<small class="hint">Only for an account with no member behind it. For everyone else the name on their member record is used.</small>'}</div>
      <div class="field"><label>Username</label>
        ${isEdit
          ? `<input type="text" value="${escapeHtml(user.username)}" disabled>`
          : '<input type="text" id="stUsername" placeholder="e.g. finance.ama" required>'}
        ${isEdit ? '<small class="hint" data-keep>Usernames cannot be changed. Delete and recreate the account if it must change.</small>' : ''}
      </div>
      <div class="field"><label>Which portal does this account open?</label>
        <select id="stRole" ${isEdit ? '' : 'required'}>
          ${roleOptions.map(r => `<option value="${r.value}" ${user?.role === r.value ? 'selected' : ''}>${r.label}, ${r.blurb}</option>`).join('')}
        </select>
        ${isEdit ? '' : '<small class="hint">Finance, Shepherding, Publicity, Welfare and Media are run by their executives (Financial Secretary, Shepherding, Publicity, Welfare and Media Heads), appointed in the Coordinator portal under Leadership Accounts.</small>'}
      </div>
      ${isEdit ? '' : `
        <div class="field" id="stMemberWrap">
          <label>Member holding this office</label>
          <select id="stMemberId"><option value="">Loading members…</option></select>
          <small class="hint">Every chapter leader is a member of the chapter first, so the account is attached to their member record.</small>
        </div>`}
      ${ADMIN_SCOPE.isNational ? `
        <div class="field"><label>Chapter</label>
          <select id="stChapter">
            ${chapters.map(c => `<option value="${c.id}" ${(user?.chapterId || ADMIN_SCOPE.chapterId) === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
          <small class="hint">Ignored for National Coordinator accounts.</small>
        </div>
      ` : ''}
      <div class="field"><label>${isEdit ? 'New Password (leave blank to keep the current one)' : 'Password'}</label>
        <input type="text" id="stPassword" ${isEdit ? '' : 'required'} placeholder="At least 12 characters">
        <small class="hint">Shown in plain text so you can copy it to the leader. It is stored hashed and can never be read back.</small>
      </div>
      ${isEdit ? `
        <div class="field checkbox-field">
          <input type="checkbox" id="stActive" ${user.active ? 'checked' : ''}>
          <label for="stActive" style="margin:0;">Account is active</label>
        </div>` : ''}
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save Account</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="staffFormMsg"></div>
    </form>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);

  // The roster follows whichever chapter the account is being created in -
  // otherwise a national actor would be offered one chapter's members while
  // creating an account in another, and the server would rightly refuse it.
  const roleSelect = document.getElementById('stRole');
  const memberWrap = document.getElementById('stMemberWrap');
  const memberSelect = document.getElementById('stMemberId');
  const chapterSelect = document.getElementById('stChapter');

  async function loadMembersForChapter() {
    if (!memberSelect) return;
    const chapterId = chapterSelect ? chapterSelect.value : '';
    memberSelect.innerHTML = '<option value="">Loading members…</option>';
    try {
      const members = await fetchJSON('/api/admin/members' + (chapterId ? `?chapterId=${encodeURIComponent(chapterId)}` : ''));
      memberSelect.innerHTML = '<option value="">Choose the member</option>'
        + members.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name || m.email || m.id)}</option>`).join('');
    } catch (err) {
      memberSelect.innerHTML = '<option value="">Could not load members</option>';
    }
  }

  // A new account for a member takes the name on their record: no Full Name
  // to type. Only an account with no member behind it (a National Coordinator,
  // a National Patron) asks for one.
  function syncMemberField() {
    if (!memberWrap) return;
    const memberBacked = MEMBER_BACKED_STAFF_ROLES.includes(roleSelect.value);
    memberWrap.hidden = !memberBacked;
    const nameWrap = document.getElementById('stNameWrap');
    nameWrap.hidden = memberBacked;
    document.getElementById('stName').required = !memberBacked;
  }
  if (memberWrap) {
    roleSelect.addEventListener('change', syncMemberField);
    if (chapterSelect) chapterSelect.addEventListener('change', loadMembersForChapter);
    syncMemberField();
    loadMembersForChapter();
  }

  document.getElementById('staffForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { role: document.getElementById('stRole').value };
    if (isEdit || !MEMBER_BACKED_STAFF_ROLES.includes(payload.role)) payload.name = document.getElementById('stName').value;
    if (ADMIN_SCOPE.isNational && document.getElementById('stChapter')) {
      payload.chapterId = document.getElementById('stChapter').value;
    }
    const password = document.getElementById('stPassword').value;
    if (password) payload.password = password;
    if (isEdit) payload.active = document.getElementById('stActive').checked;
    else {
      payload.username = document.getElementById('stUsername').value;
      if (memberSelect && MEMBER_BACKED_STAFF_ROLES.includes(payload.role)) {
        payload.memberId = memberSelect.value;
      }
    }

    try {
      await fetchJSON(isEdit ? `/api/admin/staff/${user.id}` : '/api/admin/staff', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      closeModal();
      showToast('Account saved.', 'success');
      renderStaffAccounts();
    } catch (err) {
      document.getElementById('staffFormMsg').textContent = err.message || 'Could not save this account.';
      document.getElementById('staffFormMsg').className = 'form-msg error';
    }
  });
}

// ---------- department header images ----------
// A department's header is the banner across the top of its page, so it gets a
// dedicated screen: see what is there now, replace it, or pick something already
// in the library.
async function openDepartmentImageModal(dept) {
  showModal(`<h3>Header Image, ${escapeHtml(dept.name)}</h3><p class="empty-state">Loading library...</p>`);
  const files = await fetchJSON('/api/files?category=photo').catch(() => []);
  const images = files.filter(f => (f.contentType || '').startsWith('image/'));

  document.getElementById('modalContent').innerHTML = `
    <h3>Header Image: ${escapeHtml(dept.name)}</h3>
    <p class="hint" style="margin-bottom:16px;">
      This photo appears as the banner across the top of the ${escapeHtml(dept.name)} page, and on its card in the departments list.
      Landscape photos work best. Anything wider than it is tall.
    </p>

    <div style="aspect-ratio:16/6; border-radius:12px; overflow:hidden; background:var(--tint-light); display:flex; align-items:center; justify-content:center; margin-bottom:18px;">
      ${dept.headerImageFileId
        ? `<img src="/api/files/${dept.headerImageFileId}" alt="" style="width:100%; height:100%; object-fit:cover;">`
        : '<span style="color:var(--ink-faint); font-weight:700;">No header image yet</span>'}
    </div>

    <form id="deptImageForm">
      <div class="field"><label>Upload a new header</label><input type="file" id="deptImageFile" accept="image/*"></div>
      <button type="submit" class="btn btn-primary btn-sm" id="deptImageBtn">Upload &amp; Set as Header</button>
      <div class="form-msg" id="deptImageMsg"></div>
    </form>

    <h4 style="margin:22px 0 10px;">…or pick one already in the library</h4>
    <div class="media-grid" style="grid-template-columns: repeat(auto-fill, minmax(110px,1fr));">
      ${images.slice(0, 24).map(f => `
        <div class="media-card" style="cursor:pointer;" data-pick="${f.id}">
          <div class="thumb"><img src="/api/files/${f.id}" alt="${escapeHtml(f.title)}"></div>
        </div>
      `).join('') || '<p class="hint">Nothing in the library yet.</p>'}
    </div>

    <div style="display:flex; gap:10px; margin-top:22px;">
      ${dept.headerImageFileId ? '<button type="button" class="btn btn-outline btn-sm" id="clearHeaderBtn">Remove header</button>' : ''}
      <button type="button" class="btn btn-outline btn-sm" id="cancelModalBtn">Close</button>
    </div>
  `;
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);

  async function setHeader(fileId) {
    await fetchJSON(`/api/admin/departments/${dept.id}/header-image`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ headerImageFileId: fileId })
    });
    closeModal();
    showToast(fileId ? 'Header image set.' : 'Header image removed.', 'success');
    renderResourcePanel('departments', DEPARTMENT_FIELDS, 'Department');
  }

  document.querySelectorAll('[data-pick]').forEach(card => {
    card.addEventListener('click', () => setHeader(card.dataset.pick));
  });
  const clearBtn = document.getElementById('clearHeaderBtn');
  if (clearBtn) clearBtn.addEventListener('click', () => setHeader(''));

  document.getElementById('deptImageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('deptImageFile');
    if (!input.files.length) return;
    const btn = document.getElementById('deptImageBtn');
    btn.disabled = true; btn.textContent = 'Uploading...';
    const formData = new FormData();
    formData.append('file', input.files[0]);
    formData.append('category', 'photo');
    formData.append('placement', 'department-header');
    formData.append('targetId', dept.id);
    formData.append('title', `${dept.name} header`);
    try {
      const res = await fetch('/api/admin/uploads', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      closeModal();
      showToast(`Header set for ${dept.name}.`, 'success');
      renderResourcePanel('departments', DEPARTMENT_FIELDS, 'Department');
    } catch (err) {
      document.getElementById('deptImageMsg').textContent = err.message;
      document.getElementById('deptImageMsg').className = 'form-msg error';
    } finally {
      btn.disabled = false; btn.textContent = 'Upload & Set as Header';
    }
  });
}

// ---------- join requests ----------
let joinReqPage = 1;
const ROWS_PER_PAGE = 15;

async function renderJoinRequests() {
  const el = document.getElementById('panel-joinRequests');
  el.innerHTML = skeletonHtml();
  const [items, departments] = await Promise.all([
    fetchJSON('/api/admin/join-requests'),
    fetchJSON('/api/departments')
  ]);
  const deptName = (id) => (departments.find(d => d.id === id) || {}).name || id;
  const pageItems = paginate(items, joinReqPage, ROWS_PER_PAGE);
  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Join Requests (${items.length})</h2>
    <table>
      <thead><tr><th>Name</th><th>Department</th><th>Contact</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${pageItems.map(r => `
          <tr>
            <td>${escapeHtml(r.name)}${r.message ? `<br><small class="hint">${escapeHtml(r.message)}</small>` : ''}</td>
            <td>${escapeHtml(deptName(r.departmentId))}</td>
            <td>${escapeHtml(r.email)}${r.phone ? `<br>${escapeHtml(r.phone)}` : ''}</td>
            <td>${new Date(r.createdAt).toLocaleDateString()}</td>
            <td><span class="status-pill ${r.status === 'contacted' ? 'done' : ''}">${r.status}</span></td>
            <td class="row-actions">
              ${r.status !== 'contacted' ? `<button data-mark="${r.id}">Mark Contacted</button>` : ''}
            </td>
          </tr>
        `).join('') || `<tr><td colspan="6">No join requests yet.</td></tr>`}
      </tbody>
    </table>
    <div id="joinReqPagination"></div>
  `;
  renderPaginationControls('joinReqPagination', items.length, ROWS_PER_PAGE, joinReqPage, (p) => {
    joinReqPage = p;
    renderJoinRequests();
  });
  el.querySelectorAll('[data-mark]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await fetchJSON(`/api/admin/join-requests/${btn.dataset.mark}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'contacted' })
      });
      renderJoinRequests();
    });
  });
}

// ---------- prayer requests ----------
let prayerReqPage = 1;
async function renderPrayerRequests() {
  const el = document.getElementById('panel-prayerRequests');
  el.innerHTML = skeletonHtml();
  const items = await fetchJSON('/api/admin/prayer-requests');
  const pageItems = paginate(items, prayerReqPage, ROWS_PER_PAGE);
  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Prayer Requests (${items.length})</h2>
    <table>
      <thead><tr><th>Name</th><th>Request</th><th>Contact</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${pageItems.map(r => `
          <tr>
            <td>${escapeHtml(r.name)} ${r.isPrivate ? '<span class="badge">Private</span>' : ''}</td>
            <td>${escapeHtml(r.request)}</td>
            <td>${escapeHtml(r.email || '-')}</td>
            <td>${new Date(r.createdAt).toLocaleDateString()}</td>
            <td><span class="status-pill ${r.status === 'prayed' ? 'done' : ''}">${r.status}</span></td>
            <td class="row-actions">
              ${r.status !== 'prayed' ? `<button data-mark="${r.id}">Mark Prayed</button>` : ''}
            </td>
          </tr>
        `).join('') || `<tr><td colspan="6">No prayer requests yet.</td></tr>`}
      </tbody>
    </table>
    <div id="prayerReqPagination"></div>
  `;
  renderPaginationControls('prayerReqPagination', items.length, ROWS_PER_PAGE, prayerReqPage, (p) => {
    prayerReqPage = p;
    renderPrayerRequests();
  });
  el.querySelectorAll('[data-mark]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await fetchJSON(`/api/admin/prayer-requests/${btn.dataset.mark}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'prayed' })
      });
      renderPrayerRequests();
    });
  });
}

// ---------- testimonies ----------
let testimoniesPage = 1;
async function renderTestimonies() {
  const el = document.getElementById('panel-testimonies');
  el.innerHTML = skeletonHtml();
  const items = await fetchJSON('/api/admin/testimonies');
  const pageItems = paginate(items, testimoniesPage, ROWS_PER_PAGE);
  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Testimonies (${items.length})</h2>
    <table>
      <thead><tr><th>Name</th><th>Testimony</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${pageItems.map(t => `
          <tr>
            <td>${escapeHtml(t.name)}</td>
            <td>${escapeHtml(t.testimony)}</td>
            <td>${new Date(t.createdAt).toLocaleDateString()}</td>
            <td><span class="status-pill ${t.published ? 'done' : ''}">${t.published ? 'published' : 'pending'}</span></td>
            <td class="row-actions">
              <button data-toggle="${t.id}" data-current="${t.published}">${t.published ? 'Unpublish' : 'Publish'}</button>
            </td>
          </tr>
        `).join('') || `<tr><td colspan="5">No testimonies yet.</td></tr>`}
      </tbody>
    </table>
    <div id="testimoniesPagination"></div>
  `;
  renderPaginationControls('testimoniesPagination', items.length, ROWS_PER_PAGE, testimoniesPage, (p) => {
    testimoniesPage = p;
    renderTestimonies();
  });
  el.querySelectorAll('[data-toggle]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const newVal = btn.dataset.current !== 'true';
      await fetchJSON(`/api/admin/testimonies/${btn.dataset.toggle}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ published: newVal })
      });
      renderTestimonies();
    });
  });
}

// ---------- contact messages ----------
let contactMsgPage = 1;
async function renderContactMessages() {
  const el = document.getElementById('panel-contactMessages');
  el.innerHTML = skeletonHtml();
  const items = await fetchJSON('/api/admin/contact-messages');
  const pageItems = paginate(items, contactMsgPage, ROWS_PER_PAGE);
  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Contact Messages (${items.length})</h2>
    <table>
      <thead><tr><th>Name</th><th>Email</th><th>Message</th><th>Date</th></tr></thead>
      <tbody>
        ${pageItems.map(m => `
          <tr>
            <td>${escapeHtml(m.name)}</td>
            <td>${escapeHtml(m.email)}</td>
            <td>${escapeHtml(m.message)}</td>
            <td>${new Date(m.createdAt).toLocaleDateString()}</td>
          </tr>
        `).join('') || `<tr><td colspan="4">No messages yet.</td></tr>`}
      </tbody>
    </table>
    <div id="contactMsgPagination"></div>
  `;
  renderPaginationControls('contactMsgPagination', items.length, ROWS_PER_PAGE, contactMsgPage, (p) => {
    contactMsgPage = p;
    renderContactMessages();
  });
}

// ---------- notifications ----------
let notifHistoryPage = 1;
async function renderNotifications() {
  const el = document.getElementById('panel-notifications');
  el.innerHTML = skeletonHtml();
  // The whole history: members see each one for two days only.
  const items = await fetchJSON('/api/notifications?all=1');

  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Notifications</h2>
    <div class="upload-form">
      <h3 style="margin-bottom:14px;">Send an Announcement</h3>
      <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:14px;">This posts to everyone's in-app notification feed and sends a real push alert to anyone who has enabled push notifications. Members see it for 2 days, then it leaves their feed; it stays in the history below.</p>
      <form id="notifForm">
        <div class="field"><label>Title</label><input type="text" id="notifTitle" required placeholder="e.g. Service moved to 9AM"></div>
        <div class="field"><label>Message</label><textarea id="notifBody" required placeholder="Short, clear message..."></textarea></div>
        <div class="field"><label>Link (optional, where tapping the notification should go)</label>
          <select id="notifUrl">
            <option value="/index.html">Home</option>
            <option value="/events.html">Events</option>
            <option value="/media.html">Sermons & Media</option>
            <option value="/prayer.html">Prayer Wall</option>
            <option value="/bible.html">Bible</option>
            <option value="/departments.html">Departments</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary" id="notifSubmitBtn">Send Announcement</button>
        <div class="form-msg" id="notifMsg"></div>
      </form>
    </div>

    <h3 style="margin-bottom:14px;">History (${items.length})</h3>
    <table>
      <thead><tr><th>Title</th><th>Message</th><th>Source</th><th>Sent</th></tr></thead>
      <tbody>
        ${paginate(items, notifHistoryPage, ROWS_PER_PAGE).map(n => `
          <tr>
            <td>${escapeHtml(n.title)}</td>
            <td>${escapeHtml(n.body)}</td>
            <td><span class="status-pill ${n.source === 'system' ? 'done' : ''}">${n.source}</span></td>
            <td>${new Date(n.createdAt).toLocaleString()}</td>
          </tr>
        `).join('') || '<tr><td colspan="4">No notifications sent yet.</td></tr>'}
      </tbody>
    </table>
    <div id="notifHistoryPagination"></div>
  `;
  renderPaginationControls('notifHistoryPagination', items.length, ROWS_PER_PAGE, notifHistoryPage, (p) => {
    notifHistoryPage = p;
    renderNotifications();
  });

  document.getElementById('notifForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('notifSubmitBtn');
    const msg = document.getElementById('notifMsg');
    btn.disabled = true; btn.textContent = 'Sending...';
    try {
      await fetchJSON('/api/admin/notifications', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: document.getElementById('notifTitle').value,
          body: document.getElementById('notifBody').value,
          url: document.getElementById('notifUrl').value
        })
      });
      msg.textContent = 'Announcement sent!';
      msg.className = 'form-msg success';
      renderNotifications();
    } catch (err) {
      msg.textContent = err.message || 'Could not send';
      msg.className = 'form-msg error';
    } finally {
      btn.disabled = false; btn.textContent = 'Send Announcement';
    }
  });
}


// ---------- Bible Study (section 16) ----------
async function renderBibleStudies() {
  const el = document.getElementById('panel-bibleStudies');
  el.innerHTML = skeletonHtml();
  const studies = await fetchJSON('/api/bible-studies');

  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Bible Study</h2>
    <div class="upload-form">
      <h3 style="margin-bottom:14px;">New Bible Study</h3>
      <form id="studyForm">
        <div class="field-row">
          <div class="field"><label>Topic</label><input type="text" id="stTopic" required></div>
          <div class="field"><label>Date</label><input type="date" id="stDate"></div>
        </div>
        <div class="field"><label>Scripture Reference</label><input type="text" id="stScripture" placeholder="e.g. John 3:1-21. Links straight into the Bible reader"></div>
        <div class="field"><label>Study Material</label><textarea id="stMaterial" placeholder="The main teaching content"></textarea></div>
        <div class="field"><label>Questions (one per line)</label><textarea id="stQuestions"></textarea></div>
        <div class="field"><label>Notes</label><textarea id="stNotes"></textarea></div>
        <div class="field"><label>Additional Resources (one per line)</label><textarea id="stResources"></textarea></div>
        <button type="submit" class="btn btn-primary" id="studySubmitBtn">Save Bible Study</button>
        <div class="form-msg" id="studyMsg"></div>
      </form>
    </div>
    <table>
      <thead><tr><th>Topic</th><th>Date</th><th>Scripture</th><th>Actions</th></tr></thead>
      <tbody>
        ${studies.map(s => `
          <tr>
            <td>${escapeHtml(s.topic)}</td>
            <td>${escapeHtml(s.date || '-')}</td>
            <td>${escapeHtml(s.scriptureReference || '-')}</td>
            <td class="row-actions"><button class="danger" data-delete-study="${s.id}">Delete</button></td>
          </tr>
        `).join('') || '<tr><td colspan="4">No Bible studies posted yet.</td></tr>'}
      </tbody>
    </table>
  `;

  document.getElementById('studyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('studySubmitBtn');
    const msg = document.getElementById('studyMsg');
    btn.disabled = true;
    try {
      await fetchJSON('/api/admin/bible-studies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: document.getElementById('stTopic').value,
          date: document.getElementById('stDate').value,
          scriptureReference: document.getElementById('stScripture').value,
          studyMaterial: document.getElementById('stMaterial').value,
          questions: document.getElementById('stQuestions').value.split('\n').map(s => s.trim()).filter(Boolean),
          notes: document.getElementById('stNotes').value,
          resources: document.getElementById('stResources').value.split('\n').map(s => s.trim()).filter(Boolean)
        })
      });
      msg.textContent = 'Bible study saved.';
      msg.className = 'form-msg success';
      renderBibleStudies();
    } catch (err) {
      msg.textContent = err.message || 'Could not save.';
      msg.className = 'form-msg error';
    } finally {
      btn.disabled = false;
    }
  });

  el.querySelectorAll('[data-delete-study]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this Bible study?')) return;
      await fetchJSON(`/api/admin/bible-studies/${btn.dataset.deleteStudy}`, { method: 'DELETE' });
      renderBibleStudies();
    });
  });
}

// ---------- Groups (section 20) ----------
const GROUP_TYPE_LABELS = { bible_study: 'Bible Study', prayer: 'Prayer', fellowship: 'Fellowship', department: 'Department', cell: 'Cell', other: 'Other' };

async function renderGroupsAdmin() {
  const el = document.getElementById('panel-groups');
  el.innerHTML = skeletonHtml();
  const [groups, members] = await Promise.all([fetchJSON('/api/groups'), fetchJSON('/api/admin/members')]);

  el.innerHTML = `
    <div class="panel-head">
      <h2 style="margin:0;">Groups (${groups.length})</h2>
      <button class="btn btn-primary btn-sm" id="newGroupBtn">+ New Group</button>
    </div>
    <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin:8px 0 18px;">The group's own leader can update meeting details and resources from the group's page. This is for creating groups and reassigning leadership.</p>
    <table>
      <thead><tr><th>Name</th><th>Type</th><th>Leader</th><th>Members</th><th>Actions</th></tr></thead>
      <tbody>
        ${groups.map(g => `
          <tr>
            <td>${escapeHtml(g.name)}</td>
            <td>${GROUP_TYPE_LABELS[g.type] || g.type}</td>
            <td>${escapeHtml(g.leaderName || '-')}</td>
            <td>${g.memberCount}</td>
            <td class="row-actions">
              <button data-edit-group="${g.id}">Edit</button>
              <button class="danger" data-delete-group="${g.id}">Delete</button>
            </td>
          </tr>
        `).join('') || '<tr><td colspan="5">No groups yet.</td></tr>'}
      </tbody>
    </table>
  `;

  function openGroupForm(group) {
    const isEdit = !!group;
    showModal(`
      <h3>${isEdit ? 'Edit' : 'New'} Group</h3>
      <form id="groupForm">
        <div class="field"><label>Name</label><input type="text" id="gName" value="${escapeHtml(group?.name || '')}" required></div>
        <div class="field"><label>Type</label>
          <select id="gType">${Object.entries(GROUP_TYPE_LABELS).map(([v, l]) => `<option value="${v}" ${group?.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Description</label><textarea id="gDescription">${escapeHtml(group?.description || '')}</textarea></div>
        <div class="field"><label>Leader</label>
          <select id="gLeader">
            <option value="">No leader assigned</option>
            ${members.map(m => `<option value="${m.id}" ${group?.leaderMemberId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field-row">
          <div class="field"><label>Meeting Day</label><input type="text" id="gDay" value="${escapeHtml(group?.meetingDay || '')}"></div>
          <div class="field"><label>Meeting Time</label><input type="text" id="gTime" value="${escapeHtml(group?.meetingTime || '')}"></div>
        </div>
        <div class="field"><label>Meeting Location</label><input type="text" id="gLocation" value="${escapeHtml(group?.meetingLocation || '')}"></div>
        ${mapLinkFieldHtml('gMapUrl', group?.mapUrl)}
        <div style="display:flex; gap:10px;">
          <button type="submit" class="btn btn-primary">Save Group</button>
          <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        </div>
        <div class="form-msg" id="groupFormMsg"></div>
      </form>
    `);
    document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
    document.getElementById('groupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        name: document.getElementById('gName').value,
        type: document.getElementById('gType').value,
        description: document.getElementById('gDescription').value,
        leaderMemberId: document.getElementById('gLeader').value,
        meetingDay: document.getElementById('gDay').value,
        meetingTime: document.getElementById('gTime').value,
        meetingLocation: document.getElementById('gLocation').value,
        mapUrl: document.getElementById('gMapUrl').value
      };
      try {
        await fetchJSON(isEdit ? `/api/admin/groups/${group.id}` : '/api/admin/groups', {
          method: isEdit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        closeModal();
        showToast('Group saved.', 'success');
        renderGroupsAdmin();
      } catch (err) {
        document.getElementById('groupFormMsg').textContent = err.message || 'Could not save.';
        document.getElementById('groupFormMsg').className = 'form-msg error';
        if (err.field === 'mapUrl') document.getElementById('gMapUrl').focus();
      }
    });
  }

  document.getElementById('newGroupBtn').addEventListener('click', () => openGroupForm(null));
  el.querySelectorAll('[data-edit-group]').forEach(btn => btn.addEventListener('click', () => openGroupForm(groups.find(g => g.id === btn.dataset.editGroup))));
  el.querySelectorAll('[data-delete-group]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('Delete this group? Its posts and meeting logs go with it.')) return;
    await fetchJSON(`/api/admin/groups/${btn.dataset.deleteGroup}`, { method: 'DELETE' });
    renderGroupsAdmin();
  }));
}

// ---------- Welfare (section 33) ----------
const WELFARE_STATUS_LABELS = { submitted: 'Submitted', under_review: 'Under Review', approved: 'Approved', declined: 'Declined', fulfilled: 'Fulfilled' };

async function renderWelfareAdmin() {
  const el = document.getElementById('panel-welfare');
  el.innerHTML = skeletonHtml();
  try {
    const items = await fetchJSON('/api/welfare/requests');
    el.innerHTML = `
      <h2 style="margin-bottom:8px;">Welfare Requests (${items.length})</h2>
      <p style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:18px;">Sensitive. Visible only to Welfare Officers and Chapter Admin/Coordinator.</p>
      <table>
        <thead><tr><th>Member</th><th>Category</th><th>Description</th><th>Status</th><th>Referred By</th><th>Actions</th></tr></thead>
        <tbody>
          ${items.map(w => `
            <tr>
              <td>${escapeHtml(w.memberName || 'Unknown')}</td>
              <td>${escapeHtml(w.category)}</td>
              <td style="max-width:220px;">${escapeHtml((w.description || '').slice(0, 100))}</td>
              <td>
                <select data-status-for="${w.id}">
                  ${Object.entries(WELFARE_STATUS_LABELS).map(([v, l]) => `<option value="${v}" ${w.status === v ? 'selected' : ''}>${l}</option>`).join('')}
                </select>
              </td>
              <td>${escapeHtml(w.referredBy || '-')}</td>
              <td class="row-actions"><button data-add-note="${w.id}">Case Notes</button></td>
            </tr>
          `).join('') || '<tr><td colspan="6">No welfare requests right now.</td></tr>'}
        </tbody>
      </table>
    `;
    el.querySelectorAll('[data-status-for]').forEach(sel => sel.addEventListener('change', async () => {
      await fetchJSON(`/api/welfare/requests/${sel.dataset.statusFor}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: sel.value })
      });
      showToast('Status updated.', 'success');
    }));
    el.querySelectorAll('[data-add-note]').forEach(btn => btn.addEventListener('click', () => {
      const item = items.find(w => w.id === btn.dataset.addNote);
      showModal(`
        <h3>Case Notes: ${escapeHtml(item.memberName || 'Unknown')}</h3>
        <p style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:12px;">${escapeHtml(item.description)}</p>
        <form id="noteForm">
          <div class="field"><label>Internal Notes (never shown to the member)</label><textarea id="wNotes">${escapeHtml(item.notes || '')}</textarea></div>
          <div style="display:flex; gap:10px;">
            <button type="submit" class="btn btn-primary">Save</button>
            <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
      document.getElementById('noteForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await fetchJSON(`/api/welfare/requests/${item.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes: document.getElementById('wNotes').value })
        });
        closeModal();
        showToast('Notes saved.', 'success');
        renderWelfareAdmin();
      });
    }));
  } catch (e) {
    el.innerHTML = `<p class="empty-state">${escapeHtml(e.message || 'Could not load welfare requests, you may not have access to this office.')}</p>`;
  }
}

// ---------- Community Chat moderation (section 19) ----------
async function renderChatModeration() {
  const el = document.getElementById('panel-chatModeration');
  el.innerHTML = skeletonHtml();
  let topics;
  try { topics = await fetchJSON('/api/chat/topics'); }
  catch (e) {
    // Said in words, like the welfare panel does, rather than left on "Loading..."
    el.innerHTML = `<p class="empty-state">${escapeHtml(e.message || 'Could not load discussions.')}</p>`;
    return;
  }
  el.innerHTML = `
    <h2 style="margin-bottom:8px;">Community Chat Moderation</h2>
    <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:18px;">Lock a discussion, hide a message (never destroyed, just stops showing), or restrict a member from posting further from the Members tab.</p>
    <table>
      <thead><tr><th>Discussion</th><th>Started By</th><th>Messages</th><th>Actions</th></tr></thead>
      <tbody>
        ${topics.map(t => `
          <tr>
            <td>${escapeHtml(t.title)}</td>
            <td>${escapeHtml(t.createdByName || 'Unknown')}</td>
            <td>${t.messageCount}</td>
            <td class="row-actions">
              <button data-view-topic="${t.id}">View Messages</button>
              <button data-lock-topic="${t.id}" data-locked="${t.locked}">${t.locked ? 'Unlock' : 'Lock'}</button>
            </td>
          </tr>
        `).join('') || '<tr><td colspan="4">No discussions started yet.</td></tr>'}
      </tbody>
    </table>
  `;

  el.querySelectorAll('[data-lock-topic]').forEach(btn => btn.addEventListener('click', async () => {
    await fetchJSON(`/api/chat/topics/${btn.dataset.lockTopic}/lock`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locked: btn.dataset.locked !== 'true' })
    });
    renderChatModeration();
  }));
  el.querySelectorAll('[data-view-topic]').forEach(btn => btn.addEventListener('click', async () => {
    const messages = await fetchJSON(`/api/chat/topics/${btn.dataset.viewTopic}/messages`);
    showModal(`
      <h3>Messages</h3>
      <div class="media-grid" style="grid-template-columns:1fr;">
        ${messages.map(m => `
          <div style="border:1px solid var(--line); border-radius:8px; padding:10px 12px;">
            <strong>${escapeHtml(m.authorName || 'Unknown')}</strong>
            <p style="margin:4px 0;">${escapeHtml(m.body)}</p>
            ${m.reportCount ? `<span class="status-pill" style="background:var(--bad-bg); color:var(--bad-ink);">${m.reportCount} report(s)</span>` : ''}
            <button data-hide-msg="${m.id}" style="margin-top:6px;">Hide This Message</button>
          </div>
        `).join('') || '<p class="empty-state">No messages yet.</p>'}
      </div>
      <button type="button" class="btn btn-outline" id="cancelModalBtn" style="margin-top:14px;">Close</button>
    `, true);
    document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
    document.querySelectorAll('[data-hide-msg]').forEach(hideBtn => hideBtn.addEventListener('click', async () => {
      await fetchJSON(`/api/chat/messages/${hideBtn.dataset.hideMsg}/moderate`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: true })
      });
      showToast('Message hidden.', 'success');
      closeModal();
      renderChatModeration();
    }));
  }));
}

let membersPage = 1;
const MEMBERS_PER_PAGE = 15;

async function renderMembers() {
  const el = document.getElementById('panel-members');
  el.innerHTML = skeletonHtml();
  const members = await fetchJSON('/api/admin/members');
  const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const bday = (m) => m.birthdayMonth && m.birthdayDay ? `${monthNames[m.birthdayMonth]} ${m.birthdayDay}` : '-';
  const pageItems = paginate(members, membersPage, MEMBERS_PER_PAGE);

  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Members (${members.length})</h2>
    <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin:-12px 0 18px;">Membership status (visitor → active) is moved forward by Shepherding, not from here.</p>
    <table>
      <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Level</th><th>Status</th><th>Birthday</th><th>Joined</th><th>Actions</th></tr></thead>
      <tbody>
        ${pageItems.map(m => `
          <tr>
            <td>${escapeHtml(m.name)}</td>
            <td>${escapeHtml(m.email)}</td>
            <td>${escapeHtml(m.phone || '-')}</td>
            <td>${escapeHtml(m.level || '-')}</td>
            <td><span class="status-pill ${m.membershipStage === 'active' ? 'done' : ''}">${escapeHtml(m.membershipStage || 'visitor')}</span></td>
            <td>${bday(m)}</td>
            <td>${new Date(m.createdAt).toLocaleDateString()}</td>
            <td class="row-actions">
              <button data-edit-member="${m.id}">Edit</button>
              <button class="danger" data-delete-member="${m.id}">Delete</button>
            </td>
          </tr>
        `).join('') || '<tr><td colspan="8">No members have signed up yet.</td></tr>'}
      </tbody>
    </table>
    <div id="membersPagination"></div>
  `;

  renderPaginationControls('membersPagination', members.length, MEMBERS_PER_PAGE, membersPage, (p) => {
    membersPage = p;
    renderMembers();
  });

  el.querySelectorAll('[data-edit-member]').forEach(btn => {
    btn.addEventListener('click', () => {
      const member = members.find(m => m.id === btn.dataset.editMember);
      openMemberEditForm(member);
    });
  });
  el.querySelectorAll('[data-delete-member]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm("Delete this member's account? This can't be undone.")) return;
      await fetchJSON(`/api/admin/members/${btn.dataset.deleteMember}`, { method: 'DELETE' });
      renderMembers();
    });
  });
}

function openMemberEditForm(member) {
  showModal(`
    <h3>Edit Member</h3>
    <p style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:14px;">Email and password can only be changed by the member themselves, from their own account.</p>
    <form id="memberEditForm">
      <div class="field"><label>Full Name</label><input type="text" id="editMemberName" value="${escapeHtml(member.name || '')}" required></div>
      <div class="field"><label>Phone</label><input type="tel" id="editMemberPhone" value="${escapeHtml(member.phone || '')}"></div>
      <div class="field-row">
        <div class="field"><label>Level / Year of Study</label><input type="text" id="editMemberLevel" value="${escapeHtml(member.level || '')}"></div>
        <div class="field"><label>Programme</label><input type="text" id="editMemberProgramme" value="${escapeHtml(member.programme || '')}"></div>
      </div>
      <div class="field"><label>Hostel / Residence</label><input type="text" id="editMemberHostel" value="${escapeHtml(member.hostel || '')}"></div>
      <div class="field checkbox-field">
        <input type="checkbox" id="editMemberChatRestricted" ${member.chatRestricted ? 'checked' : ''}>
        <label for="editMemberChatRestricted" style="margin:0;">Restrict from Community Chat (can still read, can't post)</label>
      </div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="memberEditMsg"></div>
    </form>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('memberEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await fetchJSON(`/api/admin/members/${member.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: document.getElementById('editMemberName').value,
          phone: document.getElementById('editMemberPhone').value,
          level: document.getElementById('editMemberLevel').value,
          programme: document.getElementById('editMemberProgramme').value,
          hostel: document.getElementById('editMemberHostel').value
        })
      });
      const chatRestricted = document.getElementById('editMemberChatRestricted').checked;
      if (chatRestricted !== !!member.chatRestricted) {
        await fetchJSON(`/api/admin/members/${member.id}/chat-restriction`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatRestricted })
        });
      }
      closeModal();
      showToast('Member updated.', 'success');
      renderMembers();
    } catch (err) {
      document.getElementById('memberEditMsg').textContent = err.message || 'Could not save.';
      document.getElementById('memberEditMsg').className = 'form-msg error';
    }
  });
}


async function renderExecutives() {
  const el = document.getElementById('panel-executives');
  el.innerHTML = skeletonHtml();
  const [execs, applications, positionList, departments] = await Promise.all([
    fetchJSON('/api/executives'),
    fetchJSON('/api/admin/executive-applications').catch(() => []),
    fetchJSON('/api/executive-positions').catch(() => []),
    fetchJSON('/api/departments').catch(() => [])
  ]);

  // The position decides what its holder can do, so it is chosen from the real
  // list rather than typed. A portfolio position runs a department; an officer
  // answers for the whole chapter and must not be given one - the picker
  // follows that rule so the server never has to refuse the form.
  const positionOptions = (selected) => positionList.map(p =>
    `<option value="${escapeHtml(p.key)}" data-requires-department="${p.requiresDepartment}" ${p.key === selected ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
  ).join('');
  const departmentOptions = (selected) => departments.map(d =>
    `<option value="${escapeHtml(d.id)}" ${d.id === selected ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
  ).join('');
  // Shows the department picker only for the positions that need one, and
  // clears it otherwise so an officer can never be submitted holding one.
  function wirePositionPicker(positionId, departmentWrapId, departmentId) {
    const select = document.getElementById(positionId);
    const wrap = document.getElementById(departmentWrapId);
    const dept = document.getElementById(departmentId);
    if (!select || !wrap || !dept) return;
    const sync = () => {
      const opt = select.options[select.selectedIndex];
      const needs = opt && opt.dataset.requiresDepartment === 'true';
      wrap.style.display = needs ? '' : 'none';
      dept.required = !!needs;
      if (!needs) dept.value = '';
    };
    select.addEventListener('change', sync);
    sync();
  }

  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Executives</h2>
    <div class="portal-card" style="margin-bottom:22px;">
      <h3>Executive Applications (${applications.length})</h3>
      <p class="hint">Review these the same way you review members. Approving verifies the member and activates their executive identity.</p>
      <div class="table-wrap" tabindex="0"><table>
        <thead><tr><th>Name</th><th>Contact</th><th>Role</th><th>Department</th><th>Scope</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${applications.map(a => `
          <tr>
            <td>${escapeHtml(a.name || '-')}</td>
            <td>${escapeHtml(a.email || '-')}</td>
            <td>${escapeHtml(a.role || '-')}</td>
            <td>${escapeHtml(a.department || '-')}</td>
            <td>${escapeHtml(a.scope || '-')}</td>
            <td><span class="status-pill ${a.executiveStatus === 'verified' ? 'done' : ''}">${escapeHtml(a.executiveStatus || 'pending')}</span></td>
            <td class="row-actions">${a.executiveStatus === 'pending' ? `
              <button data-verify-exec="${a.memberId}" data-exec-name="${escapeHtml(a.name || '')}">Verify</button>
              <button class="danger" data-reject-exec="${a.memberId}">Reject</button>` : '-'}</td>
          </tr>`).join('') || '<tr><td colspan="7">No executive applications yet.</td></tr>'}
        </tbody>
      </table></div>
    </div>
    <div class="upload-form">
      <h3 style="margin-bottom:14px;">Add an Executive</h3>
      <form id="execForm">
        <div class="field-row">
          <div class="field"><label>Full Name</label><input type="text" id="execName" required></div>
          <div class="field"><label>Position</label>
            <select id="execRole" required>
              <option value="">Choose a position</option>
              ${positionOptions('')}
            </select>
          </div>
        </div>
        <div class="field" id="execDeptWrap" style="display:none;"><label>Department</label>
          <select id="execDepartment">
            <option value="">Choose the department</option>
            ${departmentOptions('')}
          </select>
        </div>
        <p class="hint">This adds a card to the public page only. To give someone a portal login, promote a member under Leadership Accounts.</p>
        <div class="field"><label>Bio / Credentials</label><textarea id="execBio" placeholder="Short bio, course of study, achievements..."></textarea></div>
        <div class="field-row">
          <div class="field"><label>Display Order (lower shows first)</label><input type="number" id="execOrder" value="0"></div>
          <div class="field"><label>Photo</label><input type="file" id="execImage" accept="image/*"></div>
        </div>
        <button type="submit" class="btn btn-primary" id="execSubmitBtn">Add Executive</button>
        <div class="form-msg" id="execMsg"></div>
      </form>
    </div>
    <div class="media-grid" id="execGridAdmin">
      ${execs.map(e => execCardHtml(e)).join('') || '<p class="empty-state">No executives added yet.</p>'}
    </div>
  `;

  // Approving an executive is one action that promotes the member, issues
  // their portal login for this academic year and creates their public
  // roster card - so it asks for the sign-in details rather than leaving
  // someone "verified" with no way in.
  function approveExecutiveForm(memberIdToApprove, name) {
    showModal(`
      <h3>Approve ${escapeHtml(name || 'this executive')}</h3>
      <p class="hint">This promotes them, creates their public roster card and issues the office's own login for the current academic year (for example <code>president.knust</code>, starting password <code>president123</code>). They choose their own password the first time they sign in. Their term ends with the academic year and can be renewed.</p>
      <form id="approveExecForm">
        <div class="field"><label for="apPosition">Position</label>
          <select id="apPosition" required>
            <option value="">Choose the position they are approved into</option>
            ${positionOptions('')}
          </select>
          <small class="hint">This is what decides which parts of the portal open for them.</small>
        </div>
        <div class="field" id="apDeptWrap" style="display:none;"><label>Department</label>
          <select id="apDepartment">
            <option value="">Choose the department they will run</option>
            ${departmentOptions('')}
          </select>
        </div>
        <div style="display:flex; gap:10px; margin-top:22px;">
          <button type="submit" class="btn btn-primary">Approve &amp; Issue Login</button>
          <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
        </div>
        <div class="form-msg" id="approveExecMsg"></div>
      </form>
    `);
    const cancel = document.getElementById('cancelModalBtn');
    if (cancel) cancel.addEventListener('click', closeModal);
    wirePositionPicker('apPosition', 'apDeptWrap', 'apDepartment');
    document.getElementById('approveExecForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const out = await fetchJSON(`/api/admin/executive-applications/${memberIdToApprove}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision: 'approve',
            positionKey: document.getElementById('apPosition').value,
            department: document.getElementById('apDepartment').value
          })
        });
        const issued = out && out.item && out.item.issued;
        if (issued) {
          document.getElementById('modalContent').innerHTML = `
            <h3>${escapeHtml(name || 'They')} can now sign in</h3>
            <p>Give them these. On the Executive Portal they sign in with them once, and must then choose their own password.</p>
            <p><strong>Username:</strong> <code>${escapeHtml(issued.username)}</code><br><strong>Starting password:</strong> <code>${escapeHtml(issued.password)}</code></p>
            <p class="hint">The starting password stops working after 14 days if it is not used.</p>
            <div style="display:flex; gap:10px; margin-top:18px;"><button type="button" class="btn btn-primary" id="issuedDone">Done</button></div>`;
          document.getElementById('issuedDone').addEventListener('click', () => { closeModal(); renderExecutives(); });
        } else {
          closeModal();
          showToast('Executive approved. Their existing login was renewed for this year.', 'success');
          renderExecutives();
        }
      } catch (err) {
        setFormMsg('approveExecMsg', err.message || 'Could not approve this executive.', 'error');
      }
    });
  }

  el.querySelectorAll('[data-verify-exec], [data-reject-exec]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const decision = btn.dataset.verifyExec ? 'approve' : 'reject';
      if (decision === 'reject') {
        if (!confirm('Reject this executive application?')) return;
        await fetchJSON(`/api/admin/executive-applications/${btn.dataset.rejectExec}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision })
        });
        showToast('Application rejected.', 'success');
        return renderExecutives();
      }
      // Approving promotes the member, issues their portal login for this
      // academic year and creates their public roster card in one action -
      // so it needs the sign-in details up front.
      approveExecutiveForm(btn.dataset.verifyExec, btn.dataset.execName || '');
    });
  });

  wirePositionPicker('execRole', 'execDeptWrap', 'execDepartment');

  // Mid-year reshuffles: the Secretary steps up, a portfolio changes hands.
  document.querySelectorAll('[data-position-exec]').forEach(btn => {
    btn.addEventListener('click', () => {
      const exec = execs.find(x => x.id === btn.dataset.positionExec);
      if (!exec) return;
      showModal(`
        <h3>Change position: ${escapeHtml(exec.name || '')}</h3>
        <p class="hint">The office they are leaving is kept on file, so their history stays intact.</p>
        <form id="execPositionForm">
          <div class="field"><label>Position</label>
            <select id="cpPosition" required>
              <option value="">Choose a position</option>
              ${positionOptions(exec.positionKey || '')}
            </select>
          </div>
          <div class="field" id="cpDeptWrap" style="display:none;"><label>Department</label>
            <select id="cpDepartment">
              <option value="">Choose the department</option>
              ${departmentOptions(exec.department || '')}
            </select>
          </div>
          <div style="display:flex; gap:10px; margin-top:22px;">
            <button type="submit" class="btn btn-primary">Save Position</button>
            <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
          </div>
          <div class="form-msg" id="cpMsg"></div>
        </form>
      `);
      const cancelCp = document.getElementById('cancelModalBtn');
      if (cancelCp) cancelCp.addEventListener('click', closeModal);
      wirePositionPicker('cpPosition', 'cpDeptWrap', 'cpDepartment');
      document.getElementById('execPositionForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await fetchJSON(`/api/admin/executives/${exec.id}/position`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              positionKey: document.getElementById('cpPosition').value,
              department: document.getElementById('cpDepartment').value
            })
          });
          closeModal();
          showToast('Position updated.', 'success');
          renderExecutives();
        } catch (err) {
          setFormMsg('cpMsg', err.message || 'Could not change this position.', 'error');
        }
      });
    });
  });

  document.getElementById('execForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('execSubmitBtn');
    const msg = document.getElementById('execMsg');
    btn.disabled = true; btn.textContent = 'Saving...';
    const formData = new FormData();
    formData.append('name', document.getElementById('execName').value);
    formData.append('positionKey', document.getElementById('execRole').value);
    formData.append('department', document.getElementById('execDepartment').value);
    formData.append('bio', document.getElementById('execBio').value);
    formData.append('order', document.getElementById('execOrder').value);
    const fileInput = document.getElementById('execImage');
    if (fileInput.files.length) formData.append('image', fileInput.files[0]);
    try {
      const res = await fetch('/api/admin/executives', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save');
      msg.textContent = 'Executive added.';
      msg.className = 'form-msg success';
      renderExecutives();
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg error';
    } finally {
      btn.disabled = false; btn.textContent = 'Add Executive';
    }
  });

  document.querySelectorAll('[data-delete-exec]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Remove this executive?')) return;
      await fetchJSON(`/api/admin/executives/${btn.dataset.deleteExec}`, { method: 'DELETE' });
      renderExecutives();
    });
  });
  document.querySelectorAll('[data-edit-exec]').forEach(btn => {
    btn.addEventListener('click', () => {
      const exec = execs.find(x => x.id === btn.dataset.editExec);
      openExecEditForm(exec);
    });
  });
}

function execCardHtml(e) {
  return `
    <div class="media-card">
      <div class="thumb">${e.imageFileId ? `<img src="/api/files/${e.imageFileId}" alt="${escapeHtml(e.name)}">` : '<span style="font-family:var(--font-display); font-size:1.4rem; color:var(--brand);">' + escapeHtml((e.name || '?').charAt(0)) + '</span>'}</div>
      <div class="info">
        <h4>${escapeHtml(e.name)}</h4>
        <small>${escapeHtml(e.role || '')}</small>
        <div class="row-actions" style="margin-top:8px;">
          <button data-edit-exec="${e.id}">Edit</button>
          <button data-position-exec="${e.id}">Position</button>
          <button class="danger" data-delete-exec="${e.id}">Delete</button>
        </div>
      </div>
    </div>
  `;
}

function openExecEditForm(exec) {
  showModal(`
    <h3>Edit Executive</h3>
    <form id="execEditForm">
      <div class="field"><label>Full Name</label><input type="text" id="editExecName" value="${escapeHtml(exec.name || '')}" required></div>
      <div class="field"><label>Position</label>
        <p style="margin:0; font-weight:600;">${escapeHtml(exec.role || 'Not set')}</p>
        <small class="hint">Use the <strong>Position</strong> button on their card to change this. It decides what their portal opens.</small>
      </div>
      <div class="field"><label>Bio / Credentials</label><textarea id="editExecBio">${escapeHtml(exec.bio || '')}</textarea></div>
      <div class="field"><label>Display Order</label><input type="number" id="editExecOrder" value="${exec.order || 0}"></div>
      <div class="field"><label>Replace Photo (optional)</label><input type="file" id="editExecImage" accept="image/*"></div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="editExecMsg"></div>
    </form>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('execEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('name', document.getElementById('editExecName').value);
    formData.append('bio', document.getElementById('editExecBio').value);
    formData.append('order', document.getElementById('editExecOrder').value);
    const fileInput = document.getElementById('editExecImage');
    if (fileInput.files.length) formData.append('image', fileInput.files[0]);
    try {
      const res = await fetch(`/api/admin/executives/${exec.id}`, { method: 'PUT', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save');
      closeModal();
      renderExecutives();
    } catch (err) {
      document.getElementById('editExecMsg').textContent = err.message;
      document.getElementById('editExecMsg').className = 'form-msg error';
    }
  });
}


async function openRegistrationsModal(eventId, title) {
  showModal(`<h3>Registrations, ${escapeHtml(title)}</h3><p class="empty-state">Loading...</p>`);
  try {
    const regs = await fetchJSON(`/api/admin/events/${eventId}/registrations`);
    // A repeating event's registrations are for one date each: newest first,
    // with the date they are for.
    const dates = new Set(regs.map(r => r.occurrenceDate || ''));
    const byDate = dates.size > 1 || [...dates].some(Boolean);
    if (byDate) regs.sort((a, b) => String(b.occurrenceDate || '').localeCompare(String(a.occurrenceDate || '')));
    document.getElementById('modalContent').innerHTML = `
      <h3>Registrations: ${escapeHtml(title)}</h3>
      <p style="color:var(--ink-faint); font-size:0.85rem; margin-bottom:14px;">${regs.length} ${regs.length === 1 ? 'person' : 'people'} registered</p>
      <table>
        <thead><tr>${byDate ? '<th>For</th>' : ''}<th>Name</th><th>Email</th><th>Phone</th></tr></thead>
        <tbody>
          ${regs.map(r => `<tr>${byDate ? `<td>${escapeHtml(r.occurrenceDate ? formatDate(r.occurrenceDate) : '-')}</td>` : ''}<td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.email)}</td><td>${escapeHtml(r.phone || '-')}</td></tr>`).join('') || `<tr><td colspan="${byDate ? 4 : 3}">No registrations yet.</td></tr>`}
        </tbody>
      </table>
      <button type="button" class="btn btn-outline" id="cancelModalBtn" style="margin-top:16px;">Close</button>
    `;
    document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  } catch (e) {
    document.getElementById('modalContent').innerHTML = '<p class="empty-state">Could not load registrations.</p>';
  }
}

// ---------- header look: restyle a header picture that is already up ----------
async function initHeroLookEdit(placementData) {
  const body = document.getElementById('heroLookEditBody');
  if (!body) return;
  const targets = [];
  if (placementData.homeHeader && placementData.homeHeader.fileId) targets.push({ id: 'home-header', name: 'Home page banner', ...placementData.homeHeader });
  (placementData.heroPages || []).filter(pg => pg.fileId).forEach(pg => targets.push({ id: pg.id, name: `${pg.name} page`, fileId: pg.fileId, textColor: pg.textColor, veil: pg.veil, tone: pg.tone }));
  if (!targets.length) {
    body.innerHTML = '<p class="hint">No header picture has been uploaded yet. Upload one above and choose its look there.</p>';
    return;
  }
  body.innerHTML = `
    <div class="field"><label for="heroLookTarget">Which header?</label>
      <select id="heroLookTarget">${targets.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('')}</select></div>
    <div id="heroLookEditMount"></div>
    <button type="button" class="btn btn-primary" id="heroLookSave">Save header look</button>
    <div class="form-msg" id="heroLookMsg"></div>`;
  const select = document.getElementById('heroLookTarget');
  let look = null;
  async function load() {
    const t = targets.find(x => x.id === select.value);
    look = await HeroLook.mount(document.getElementById('heroLookEditMount'), { textColor: t.textColor || '', veil: t.veil === undefined ? null : t.veil });
    if (look) await look.setImage(`/api/files/${encodeURIComponent(t.fileId)}`);
  }
  select.addEventListener('change', load);
  await load();
  document.getElementById('heroLookSave').addEventListener('click', async () => {
    const msg = document.getElementById('heroLookMsg');
    if (!look) return;
    if (!look.ready()) { msg.textContent = 'The preview is still measuring the picture. Try again in a moment.'; msg.className = 'form-msg error'; return; }
    const v = look.value();
    if (!v.ok && !window.confirm(`With these choices the words would be hard to read (contrast ${v.ratio}:1, visitors need 4.5:1). Save anyway?`)) return;
    try {
      const body2 = { target: select.value, textColor: v.textColor, veil: v.veil, tone: v.tone };
      if (ADMIN_SCOPE.isNational && ADMIN_SCOPE.chapterId) body2.chapterId = ADMIN_SCOPE.chapterId;
      await fetchJSON('/api/admin/hero-look', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body2) });
      const t = targets.find(x => x.id === select.value);
      t.textColor = v.textColor; t.veil = v.veil;
      msg.textContent = 'Saved. The header now looks like the preview.';
      msg.className = 'form-msg success';
    } catch (err) {
      msg.textContent = err.message || 'Could not save.';
      msg.className = 'form-msg error';
    }
  });
}

// ---------- media library ----------
let mediaLibraryPage = 1;
const MEDIA_PER_PAGE = 12;
// Placement options and their targets, loaded with the panel and reused by the
// cards so each one can say where its image actually ended up.
let MEDIA_PLACEMENTS = { placements: [], departments: [], pages: [] };
async function renderMediaLibrary() {
  const el = document.getElementById('panel-media');
  el.innerHTML = skeletonHtml();
  const [files, pages, placementData] = await Promise.all([
    fetchJSON('/api/files'),
    fetchJSON('/api/pages'),
    fetchJSON('/api/admin/image-placements')
  ]);
  const galleryBookPages = pages.filter(p => p.type === 'gallery' || p.type === 'bookshelf');
  MEDIA_PLACEMENTS = placementData;

  el.innerHTML = `
    <h2 style="margin-bottom:20px;">Media Library</h2>
    <div class="upload-form">
      <h3 style="margin-bottom:6px;">Upload a File</h3>
      <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:16px;">
        Say where the image is going and the app puts it there for you. No second step, and no guessing later about
        which picture is doing what.
      </p>
      <form id="uploadForm">
        <div class="field">
          <label>Where will this image be used?</label>
          <select id="uploadPlacement">
            ${placementData.placements.map(p => `<option value="${p.value}">${escapeHtml(p.label)}</option>`).join('')}
          </select>
        </div>

        <div class="field" id="targetFieldWrap" style="display:none;">
          <label id="targetLabel">Which one?</label>
          <select id="uploadTarget"></select>
        </div>

        <div class="field" id="toneFieldWrap" style="display:none;">
          <label>Is the artwork light or dark?</label>
          <select id="uploadTone">
            <option value="light">Light artwork. Keep the dark heading</option>
            <option value="dark">Dark artwork. Use white text over it</option>
          </select>
          <small class="hint">The heading sits on top of the picture, so this is what keeps it readable.</small>
        </div>

        <div class="field" id="heroLookWrap" style="display:none;">
          <span class="field-label" id="heroLookLabel">Header look: the colour of the words, and how much the picture is darkened</span>
          <p class="hint">Choose a picture first. The preview shows the heading over it, and tells you if it would be hard to read.</p>
          <div id="heroLookMount" role="group" aria-labelledby="heroLookLabel"></div>
        </div>

        <div id="placementExplain" style="background:var(--tint-light); border:1px solid var(--line); border-radius:8px; padding:12px 14px; font-size:0.85rem; color:var(--brand-strong); margin-bottom:18px;"></div>

        <div class="field-row">
          <div class="field">
            <label>File Type</label>
            <select id="uploadCategory">
              <option value="photo">Photo (Sunday service pictures, etc.)</option>
              <option value="book">E-Book / Document</option>
            </select>
          </div>
          <div class="field">
            <label>Title</label>
            <input type="text" id="uploadTitle" placeholder="e.g. Sunday Service: July 12">
          </div>
        </div>
        <div class="field">
          <label>Description (optional)</label>
          <input type="text" id="uploadDescription">
        </div>
        <div class="field">
          <label>File (images or PDF, up to 30MB)</label>
          <input type="file" id="uploadFile" required>
        </div>
        <div class="field" id="uploadPreviewWrap" style="display:none;">
          <span class="field-label">Preview. Check this is the right picture before you upload.</span>
          <img id="uploadPreviewImg" class="upload-preview" alt="Preview of the chosen picture">
        </div>
        <button type="submit" class="btn btn-primary" id="uploadSubmitBtn">Upload</button>
        <div class="form-msg" id="uploadMsg"></div>
      </form>
      ${!galleryBookPages.length ? '<small class="hint">Tip: create a Gallery or Bookshelf page under "Custom Pages" first, so photos can be placed on it.</small>' : ''}
    </div>

    <div class="upload-form" id="heroLookEditCard">
      <h3 style="margin-bottom:6px;">Header look</h3>
      <p data-tip style="font-size:0.85rem; color:var(--ink-faint); margin-bottom:16px;">
        Change the colour of the words over a header picture, or how much the picture is darkened, without uploading it again.
      </p>
      <div id="heroLookEditBody"></div>
    </div>

    <h3 style="margin-bottom:14px;">All Files (${files.length})</h3>
    <div class="media-grid" id="mediaGrid">
      ${paginate(files, mediaLibraryPage, MEDIA_PER_PAGE).map(f => mediaCardHtml(f)).join('') || '<p class="empty-state">No files uploaded yet.</p>'}
    </div>
    <div id="mediaPagination"></div>
  `;
  renderPaginationControls('mediaPagination', files.length, MEDIA_PER_PAGE, mediaLibraryPage, (p) => {
    mediaLibraryPage = p;
    renderMediaLibrary();
  });

  // The whole point of the picker: as soon as a placement is chosen, say in plain
  // words where the image will show up - and, when it needs one, ask which
  // department or page it belongs to.
  // Which placement the "Which one?" list was last written for. The list is only
  // rewritten when the placement changes. Rewriting it on every call also threw
  // away the person's choice: picking About in the list fired this function,
  // which wrote the list again and put the choice back on its first entry (Home),
  // so artwork went to a different page from the one they had just picked.
  let targetListFor = null;
  function refreshPlacementUI() {
    const value = document.getElementById('uploadPlacement').value;
    const spec = placementData.placements.find(p => p.value === value);
    const wrap = document.getElementById('targetFieldWrap');
    const targetSelect = document.getElementById('uploadTarget');
    const explain = document.getElementById('placementExplain');

    const TARGET_LISTS = {
      department: placementData.departments,
      page: placementData.pages,
      'page-hero': placementData.heroPages || [],
      event: placementData.events
    };
    const TARGET_LABELS = {
      department: 'Which department?',
      page: 'Which page?',
      'page-hero': 'Which page gets this artwork?',
      event: 'Which event?'
    };

    if (spec.needsTarget) {
      if (targetListFor !== value) {
        const list = TARGET_LISTS[spec.needsTarget] || [];
        document.getElementById('targetLabel').textContent = TARGET_LABELS[spec.needsTarget] || 'Which one?';
        targetSelect.innerHTML = list.length
          ? list.map(t => `<option value="${t.id}">${escapeHtml(t.name)}${t.hasHeader || t.fileId ? ' (replaces what is there now)' : ''}</option>`).join('')
          : `<option value="">Nothing to choose yet</option>`;
        targetListFor = value;
      }
      wrap.style.display = 'block';
    } else {
      wrap.style.display = 'none';
      targetSelect.innerHTML = '';
      targetListFor = null;
    }

    // The option's own words include "(replaces what is there now)"; the sentence
    // below wants only the name.
    const targetName = spec.needsTarget
      ? ((targetSelect.options[targetSelect.selectedIndex] || {}).text || '').replace(' (replaces what is there now)', '')
      : '';
    const messages = {
      'department-header': `This image becomes the banner across the top of the <strong>${escapeHtml(targetName || 'selected')}</strong> department page, and appears on its card in the departments list. Landscape photos work best.`,
      'page-gallery': `This image is added to the <strong>${escapeHtml(targetName || 'selected')}</strong> page, where members will see it in that page's gallery.`,
      'home-header': 'This image becomes the large weekly header banner at the top of the home page. It is different from the floating decorative photo.',
      'home-floating': 'This image drifts around the hero area on the home page and department pages as a decorative photo. Only the first few uploaded are used, and they are hidden on small phones.',
      'executive-photo': 'This image is kept in the library ready to use as an executive portrait. Attach it to a person from the <strong>Executives</strong> panel.',
      'library': 'Nothing on the public site changes. The image simply sits in the library until you place it somewhere.'
    };
    if (value === 'page-hero') {
      const chosen = (placementData.heroPages || []).find(pg => pg.id === targetSelect.value);
      const cleanName = escapeHtml(targetName || 'selected');
      messages['page-hero'] = `This becomes the artwork behind the heading at the top of the <strong>${cleanName}</strong> page,`
        + ` replacing its built-in background${chosen && chosen.sceneDescription ? ` (${escapeHtml(chosen.sceneDescription)})` : ''}.`
        + ' Wide landscape images work best. The heading sits on top of it.';
    }
    explain.innerHTML = `<strong>Where this goes:</strong> ${messages[value] || spec.description}`;

    // Only artwork that sits behind text needs to say which way it reads.
    // The old light-or-dark question is now the Header look control below, which
    // answers it from the picture itself; the field stays only so the form keeps its shape.
    document.getElementById('toneFieldWrap').style.display = 'none';
    if (value === 'page-hero') {
      const chosen = (placementData.heroPages || []).find(pg => pg.id === targetSelect.value);
      document.getElementById('uploadTone').value = (chosen && chosen.tone) || 'light';
    }
    syncUploadPreview();

    // A department header is always a photo, never a document.
    if (['department-header', 'home-header', 'home-floating', 'executive-photo', 'page-hero'].includes(value)) {
      document.getElementById('uploadCategory').value = 'photo';
    }
  }

  // ---- preview before upload ----
  // Every picture is shown before it is sent. A header or page artwork is shown as
  // the header itself, with the words over it and the contrast they give.
  let uploadObjectUrl = '';
  let uploadLook = null;
  let uploadLookKey = '';
  async function syncUploadPreview() {
    const placement = document.getElementById('uploadPlacement').value;
    const isHeader = placement === 'home-header' || placement === 'page-hero';
    const input = document.getElementById('uploadFile');
    const file = input.files && input.files[0];
    const isImage = !!file && /^image\//.test(file.type);
    const wrap = document.getElementById('uploadPreviewWrap');
    const img = document.getElementById('uploadPreviewImg');
    const lookWrap = document.getElementById('heroLookWrap');
    if (uploadObjectUrl) { URL.revokeObjectURL(uploadObjectUrl); uploadObjectUrl = ''; }
    if (isImage) uploadObjectUrl = URL.createObjectURL(file);
    wrap.style.display = isImage && !isHeader ? 'block' : 'none';
    if (isImage && !isHeader) img.src = uploadObjectUrl;
    lookWrap.style.display = isHeader ? 'block' : 'none';
    if (!isHeader) return;
    // One control per target, so a page's own saved look starts it off.
    const targetId = document.getElementById('uploadTarget').value;
    const key = placement + ':' + targetId;
    if (!uploadLook || uploadLookKey !== key) {
      const saved = placement === 'page-hero'
        ? ((placementData.heroPages || []).find(pg => pg.id === targetId) || {})
        : (placementData.homeHeader || {});
      uploadLook = await HeroLook.mount(document.getElementById('heroLookMount'), { textColor: saved.textColor || '', veil: saved.veil === undefined ? null : saved.veil });
      uploadLookKey = key;
    }
    if (uploadLook) await uploadLook.setImage(isImage ? uploadObjectUrl : '');
  }
  document.getElementById('uploadFile').addEventListener('change', syncUploadPreview);
  initHeroLookEdit(placementData);

  document.getElementById('uploadPlacement').addEventListener('change', refreshPlacementUI);
  document.getElementById('uploadTarget').addEventListener('change', refreshPlacementUI);
  refreshPlacementUI();

  document.getElementById('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('uploadSubmitBtn');
    const msg = document.getElementById('uploadMsg');
    const fileInput = document.getElementById('uploadFile');
    if (!fileInput.files.length) return;
    const placement = document.getElementById('uploadPlacement').value;
    const isHeader = placement === 'home-header' || placement === 'page-hero';
    if (isHeader) {
      if (!uploadLook || !uploadLook.hasImage()) {
        msg.textContent = 'Choose a picture first. The preview shows how the header will look.';
        msg.className = 'form-msg error';
        return;
      }
      if (!uploadLook.ready()) {
        msg.textContent = 'The preview is still measuring the picture. Try again in a moment.';
        msg.className = 'form-msg error';
        return;
      }
      const chosenLook = uploadLook.value();
      if (!chosenLook.ok && !window.confirm(`With these choices the words would be hard to read (contrast ${chosenLook.ratio}:1, visitors need 4.5:1). Upload anyway?`)) return;
    }
    btn.disabled = true; btn.textContent = 'Uploading...';
    const formData = new FormData();
    formData.append('file', fileInput.files[0]);
    formData.append('category', document.getElementById('uploadCategory').value);
    formData.append('placement', placement);
    formData.append('targetId', document.getElementById('uploadTarget').value || '');
    formData.append('title', document.getElementById('uploadTitle').value);
    formData.append('description', document.getElementById('uploadDescription').value);
    if (isHeader && uploadLook) {
      const chosenLook = uploadLook.value();
      formData.append('textColor', chosenLook.textColor || '');
      formData.append('veil', chosenLook.veil === null ? '' : String(chosenLook.veil));
      formData.append('tone', chosenLook.tone);
    }
    // This form posts raw FormData rather than going through fetchJSON, so the
    // selected chapter is not added to it for us. A placement that writes to a
    // chapter record has to name the chapter, or a national actor's upload has
    // nowhere to land.
    if (ADMIN_SCOPE.isNational && ADMIN_SCOPE.chapterId) formData.append('chapterId', ADMIN_SCOPE.chapterId);
    try {
      const res = await fetch('/api/admin/uploads', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      msg.textContent = data.message ? `Uploaded: ${data.message}` : 'Uploaded!';
      msg.className = 'form-msg success';
      showToast('Image uploaded and placed.', 'success');
      renderMediaLibrary();
    } catch (err) {
      msg.textContent = err.message || 'Upload failed.';
      msg.className = 'form-msg error';
    } finally {
      btn.disabled = false; btn.textContent = 'Upload';
    }
  });

  document.querySelectorAll('[data-delete-file]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this file? This cannot be undone.')) return;
      await fetchJSON(`/api/admin/files/${btn.dataset.deleteFile}`, { method: 'DELETE' });
      renderMediaLibrary();
    });
  });
}

// Where each file ended up, in the admin's own words rather than a raw key.
function placementSummary(f) {
  const data = MEDIA_PLACEMENTS;
  const name = (list, id) => ((list || []).find(t => t.id === id) || {}).name || id;
  switch (f.placement) {
    case 'department-header': return `Header for ${name(data.departments, f.targetId)}`;
    case 'page-gallery': return `On the ${name(data.pages, f.targetId || f.pageSlug)} page`;
    case 'home-header': return 'Home page header banner';
    case 'home-floating': return 'Floating photo on the home page';
    case 'executive-photo': return 'Executive portrait';
    default: return f.pageSlug ? `On the ${escapeHtml(f.pageSlug)} page` : 'In the library only';
  }
}

function mediaCardHtml(f) {
  const isImage = (f.contentType || '').startsWith('image/');
  return `
    <div class="media-card">
      <div class="thumb ${isImage ? '' : 'doc'}">
        ${isImage ? `<img src="/api/files/${f.id}" alt="${escapeHtml(f.title)}">` : (f.contentType.includes('pdf') ? 'PDF' : 'FILE')}
      </div>
      <div class="info">
        <h4>${escapeHtml(f.title)}</h4>
        <small style="display:block; color:var(--brand); font-weight:700;">${escapeHtml(placementSummary(f))}</small>
        <small>${f.category} · ${formatFileSize(f.length)}</small>
        <div class="row-actions" style="margin-top:8px;">
          <button class="danger" data-delete-file="${f.id}">Delete</button>
        </div>
      </div>
    </div>
  `;
}

// ---------- form builder ----------
const FORM_FIELD_TYPE_LABELS = {
  short_text: 'Short text', long_text: 'Long text', multiple_choice: 'Multiple choice',
  checkboxes: 'Checkboxes', dropdown: 'Dropdown', date: 'Date', time: 'Time',
  phone: 'Phone', email: 'Email', file: 'File upload'
};
const FORM_CATEGORY_LABELS = {
  event_registration: 'Event Registration', travelling_event: 'Travelling Event',
  executive: 'Executive Info', department: 'Department Activity', welfare: 'Welfare', custom: 'Custom'
};

function formFieldRow(field) {
  const f = field || { id: '', label: '', type: 'short_text', required: false, options: [] };
  const needsOptions = ['multiple_choice', 'checkboxes', 'dropdown'].includes(f.type);
  return `
    <div class="media-card" data-field-row style="padding:14px; margin-bottom:10px;">
      <input type="hidden" data-field-id value="${escapeHtml(f.id || '')}">
      <div class="field-row">
        <div class="field"><label>Question</label><input type="text" data-field-label value="${escapeHtml(f.label || '')}" required></div>
        <div class="field"><label>Type</label>
          <select data-field-type>
            ${Object.entries(FORM_FIELD_TYPE_LABELS).map(([value, label]) => `<option value="${value}" ${f.type === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field" data-options-field style="${needsOptions ? '' : 'display:none;'}">
        <label>Options (one per line)</label>
        <textarea data-field-options rows="3">${escapeHtml((f.options || []).join('\n'))}</textarea>
      </div>
      <label style="display:flex; align-items:center; gap:8px; font-size:0.85rem; font-weight:700; color:var(--brand-strong);">
        <input type="checkbox" data-field-required style="width:auto;" ${f.required ? 'checked' : ''}> Required
      </label>
      <button type="button" class="btn btn-outline btn-sm" data-remove-field style="margin-top:8px;">Remove Question</button>
    </div>
  `;
}

function wireFormFieldRows(host) {
  host.querySelectorAll('[data-field-type]').forEach((select) => {
    select.onchange = () => {
      const row = select.closest('[data-field-row]');
      row.querySelector('[data-options-field]').style.display = ['multiple_choice', 'checkboxes', 'dropdown'].includes(select.value) ? '' : 'none';
    };
  });
  host.querySelectorAll('[data-remove-field]').forEach((btn) => {
    btn.onclick = () => {
      if (host.querySelectorAll('[data-field-row]').length === 1) return;
      btn.closest('[data-field-row]').remove();
    };
  });
}

function collectFormFields(host) {
  return [...host.querySelectorAll('[data-field-row]')].map((row, i) => ({
    id: row.querySelector('[data-field-id]').value || undefined,
    label: row.querySelector('[data-field-label]').value.trim(),
    type: row.querySelector('[data-field-type]').value,
    required: row.querySelector('[data-field-required]').checked,
    options: row.querySelector('[data-field-options]').value.split('\n').map(s => s.trim()).filter(Boolean),
    order: i
  })).filter(field => field.label);
}

async function openFormBuilder(form) {
  const isEdit = !!form;
  const fields = form ? form.fields : [{}];
  const chapters = ADMIN_SCOPE.isNational ? await fetchJSON('/api/national/chapters').catch(() => []) : [];
  const defaultChapterId = form?.chapterId || ADMIN_SCOPE.chapterId || (chapters[0] && chapters[0].id) || '';
  showModal(`
    <h3>${isEdit ? 'Edit' : 'New'} Form</h3>
    <form id="formBuilderForm">
      <div class="field"><label>Title</label><input type="text" id="fTitle" value="${escapeHtml(form?.title || '')}" required></div>
      <div class="field"><label>Description</label><textarea id="fDescription" rows="2">${escapeHtml(form?.description || '')}</textarea></div>
      <div class="field-row">
        <div class="field"><label>Category</label>
          <select id="fCategory">${Object.entries(FORM_CATEGORY_LABELS).map(([value, label]) => `<option value="${value}" ${form?.category === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Closes At (optional)</label><input type="datetime-local" id="fClosesAt" value="${escapeHtml((form?.closesAt || '').slice(0, 16))}"></div>
      </div>
      ${ADMIN_SCOPE.isNational ? `
        <div class="field"><label>Chapter</label>
          <select id="fChapterId" ${chapters.length ? '' : 'disabled'}>
            ${chapters.map(c => `<option value="${c.id}" ${defaultChapterId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
      ` : ''}
      <label style="display:block; font-weight:700; font-size:0.85rem; margin:14px 0 8px; color:var(--brand-strong);">Questions</label>
      <div id="fieldRows">${fields.map((field) => formFieldRow(field)).join('')}</div>
      <button type="button" class="btn btn-outline btn-sm" id="addFieldBtn">+ Add Question</button>
      <div style="display:flex; gap:10px; margin-top:20px;">
        <button type="submit" class="btn btn-primary">Save Form</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="formBuilderMsg"></div>
    </form>
  `);
  const rowsHost = document.getElementById('fieldRows');
  wireFormFieldRows(rowsHost);
  document.getElementById('addFieldBtn').addEventListener('click', () => {
    rowsHost.insertAdjacentHTML('beforeend', formFieldRow(null));
    wireFormFieldRows(rowsHost);
  });
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('formBuilderForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      title: document.getElementById('fTitle').value,
      description: document.getElementById('fDescription').value,
      category: document.getElementById('fCategory').value,
      closesAt: document.getElementById('fClosesAt').value || '',
      fields: collectFormFields(rowsHost)
    };
    const chapterField = document.getElementById('fChapterId');
    if (chapterField && chapterField.value) payload.chapterId = chapterField.value;
    try {
      await fetchJSON(isEdit ? `/api/admin/forms/${form.id}` : '/api/admin/forms', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      closeModal();
      showToast('Form saved.', 'success');
      renderFormsAdmin();
    } catch (err) {
      document.getElementById('formBuilderMsg').textContent = err.message || 'Could not save this form.';
      document.getElementById('formBuilderMsg').className = 'form-msg error';
    }
  });
}

async function viewFormSubmissions(formId) {
  const { form, submissions } = await fetchJSON(`/api/admin/forms/${formId}/submissions`);
  showModal(`
    <h3>${escapeHtml(form.title)}: Submissions (${submissions.length})</h3>
    <div style="overflow:auto; max-height:60vh;">
      <table>
        <thead><tr><th>Submitted By</th><th>When</th>${form.fields.map(field => `<th>${escapeHtml(field.label)}</th>`).join('')}</tr></thead>
        <tbody>
          ${submissions.map(item => `
            <tr>
              <td>${escapeHtml(item.submitterName || 'Anonymous')}${item.submitterEmail ? `<br><small class="hint">${escapeHtml(item.submitterEmail)}</small>` : ''}</td>
              <td>${new Date(item.createdAt).toLocaleString()}</td>
              ${form.fields.map(field => `<td>${escapeHtml(String(item.answers?.[field.id] ?? '-'))}</td>`).join('')}
            </tr>
          `).join('') || `<tr><td colspan="${form.fields.length + 2}">No submissions yet.</td></tr>`}
        </tbody>
      </table>
    </div>
    <div style="margin-top:18px;"><button type="button" class="btn btn-outline" id="cancelModalBtn">Close</button></div>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
}

async function renderFormsAdmin() {
  const el = document.getElementById('panel-forms');
  el.innerHTML = skeletonHtml();
  try {
    const forms = await fetchJSON('/api/admin/forms');
    el.innerHTML = `
      <div class="panel-head">
        <div>
          <h2 style="margin:0 0 4px;">Dynamic Form Builder</h2>
          <p style="color:var(--ink-faint); font-size:0.88rem; margin:0;">Create reusable forms for registrations, executive info, department workflows, and welfare follow-up.</p>
        </div>
        <button class="btn btn-primary btn-sm" id="newFormBtn">+ New Form</button>
      </div>
      <table>
        <thead><tr><th>Title</th><th>Category</th><th>Questions</th><th>Status</th><th>Submissions</th><th>Actions</th></tr></thead>
        <tbody>
          ${forms.map(form => `
            <tr>
              <td><strong>${escapeHtml(form.title)}</strong>${form.description ? `<br><small class="hint">${escapeHtml(form.description)}</small>` : ''}</td>
              <td>${escapeHtml(FORM_CATEGORY_LABELS[form.category] || form.category || 'Custom')}</td>
              <td>${Array.isArray(form.fields) ? form.fields.length : (form.fieldCount || 0)}</td>
              <td><span class="status-pill ${form.isOpen ? 'done' : ''}">${form.isOpen ? 'open' : 'closed'}</span></td>
              <td><button type="button" data-view-form-subs="${form.id}">View</button></td>
              <td class="row-actions">
                <button type="button" data-edit-form="${form.id}">Edit</button>
                <button type="button" data-toggle-form="${form.id}">${form.isOpen ? 'Close' : 'Reopen'}</button>
                <button type="button" class="danger" data-delete-form="${form.id}">Delete</button>
              </td>
            </tr>
          `).join('') || '<tr><td colspan="6">No forms created yet.</td></tr>'}
        </tbody>
      </table>
    `;
    document.getElementById('newFormBtn').addEventListener('click', () => openFormBuilder(null));
    el.querySelectorAll('[data-edit-form]').forEach((btn) => btn.addEventListener('click', () => openFormBuilder(forms.find(form => form.id === btn.dataset.editForm))));
    el.querySelectorAll('[data-view-form-subs]').forEach((btn) => btn.addEventListener('click', () => viewFormSubmissions(btn.dataset.viewFormSubs)));
    el.querySelectorAll('[data-toggle-form]').forEach((btn) => btn.addEventListener('click', async () => {
      const form = forms.find(item => item.id === btn.dataset.toggleForm);
      await fetchJSON(`/api/admin/forms/${form.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOpen: !form.isOpen })
      });
      showToast(form.isOpen ? 'Form closed.' : 'Form reopened.', 'success');
      renderFormsAdmin();
    }));
    el.querySelectorAll('[data-delete-form]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('Delete this form and its submissions? This cannot be undone.')) return;
      await fetchJSON(`/api/admin/forms/${btn.dataset.deleteForm}`, { method: 'DELETE' });
      showToast('Form deleted.', 'success');
      renderFormsAdmin();
    }));
  } catch (err) {
    el.innerHTML = `<p class="empty-state">${escapeHtml(err.message || 'Could not load forms.')}</p>`;
  }
}

async function renderReportsPanel() {
  const el = document.getElementById('panel-reports');
  // Pastoral records and the chapter's books are confidential offices: the
  // server gates these four behind canView('shepherding'|'finance'), which a
  // Chapter Coordinator passes and a delegated Chapter Admin does not. That is
  // deliberate, so the answer is not to widen it - it is to stop offering a
  // download that would answer 401. The two portal links stay for everyone;
  // those portals do their own gating at their own front door.
  const seesConfidential = ADMIN_SCOPE.isNational || ADMIN_SCOPE.role === 'coordinator';
  const cards = [
    { title: 'Membership Report', desc: 'Download the latest membership PDF from the shepherding tools.', href: '/api/shepherd/members/report.pdf', cta: 'Download PDF', confidential: true },
    { title: 'Attendance Summary', desc: 'Export chapter attendance percentage summaries as PDF.', href: '/api/shepherd/attendance-summary.pdf', cta: 'Download PDF', confidential: true },
    { title: 'Finance Ledger PDF', desc: 'Generate a printable PDF version of the finance ledger.', href: '/api/finance/export.pdf', cta: 'Download PDF', confidential: true },
    { title: 'Finance Ledger CSV', desc: 'Download the finance ledger as CSV for spreadsheets and reporting.', href: '/api/finance/export.csv', cta: 'Download CSV', confidential: true },
    { title: 'Open Shepherding Portal', desc: 'Use the shepherding portal for attendance registers and pastoral care workflows.', href: '/shepherding.html', cta: 'Open Portal' },
    { title: 'Open Finance Portal', desc: 'Use the finance portal for budgets, entries, and ledger filtering before export.', href: '/finance.html', cta: 'Open Portal' }
  ].filter(card => seesConfidential || !card.confidential);
  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2 style="margin:0 0 4px;">Reports &amp; PDF Export</h2>
        <p style="color:var(--ink-faint); font-size:0.88rem; margin:0;">Quick access to the existing membership, attendance, and finance exports. Some links require coordinator or office-level permissions.</p>
      </div>
    </div>
    <div class="media-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px,1fr));">
      ${cards.map(card => `
        <div class="media-card" style="padding:18px;">
          <h4 style="margin:0 0 8px;">${escapeHtml(card.title)}</h4>
          <p style="font-size:0.84rem; color:var(--ink-faint); margin:0 0 14px;">${escapeHtml(card.desc)}</p>
          <a class="btn btn-outline btn-sm" href="${card.href}" ${card.href.endsWith('.html') ? '' : 'target="_blank" rel="noopener"'}>${escapeHtml(card.cta)}</a>
        </div>
      `).join('')}
    </div>
  `;
}


async function renderSettings() {
  const el = document.getElementById('panel-settings');
  el.innerHTML = skeletonHtml();
  const settings = await fetchJSON('/api/settings?global=1');
  CURRENT_SETTINGS = settings;
  // The national app's own settings. A chapter's (and its offices' email
  // addresses) are in its Chapter Site Settings, and are never filled from here.
  const fields = [
    { key: 'fellowshipName', label: 'Short Name' },
    { key: 'fullName', label: 'Full Name' },
    { key: 'tagline', label: 'Tagline' },
    { key: 'verseOfTheWeek', label: 'Verse of the Week' },
    { key: 'address', label: 'Address' },
    { key: 'email', label: 'National contact email (national notices, such as alumni and monthly theme requests, come here)' },
    { key: 'phone', label: 'Phone' },
    { key: 'whatsapp', label: 'WhatsApp Number (digits only, with country code)' },
    { key: 'instagram', label: 'Instagram URL' },
    { key: 'facebook', label: 'Facebook URL' },
    { key: 'youtube', label: 'YouTube URL' },
    { key: 'twitter', label: 'X / Twitter URL' },
    { key: 'tiktok', label: 'TikTok URL' },
    { key: 'telegram', label: 'Telegram URL' },
    { key: 'spotify', label: 'Spotify Playlist or Profile URL' },
    { key: 'homeHeaderImageFileId', label: 'Home Header Image File ID (recommended: set via Media Library > Home page header banner)' }
  ];
  const move = settings.movedToChapter;
  el.innerHTML = `
    <h2 style="margin-bottom:8px;">Global Settings</h2>
    <p class="hint" style="max-width:640px; margin:0 0 16px;">The national app's own name, contacts and banner. Each chapter keeps its own in its Chapter Site Settings, and a chapter's page never borrows from here.</p>
    ${move && move.chapterId ? `<div class="cr-notice good" role="status" style="max-width:640px;">What was set here belonged to ${escapeHtml(move.chapterName || move.chapterId)}, so it was moved to its Chapter Site Settings on ${escapeHtml(new Date(move.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}, and these were set back to the national defaults.</div>` : ''}
    <form class="form-card" id="settingsForm" style="max-width:640px; margin:0;">
      ${fields.map(f => `
        <div class="field">
          <label>${f.label}</label>
          <input type="text" data-key="${f.key}" value="${escapeHtml(settings[f.key] || '')}">
        </div>
      `).join('')}
      <div class="field">
        <span class="field-label" id="brandColorLabel">App colour</span>
        <p class="hint">The colour of buttons, headers and links across the national app. Chapters that have not chosen their own use this one.</p>
        <div id="brandPickerMount" role="group" aria-labelledby="brandColorLabel"></div>
      </div>
      <div class="field">
        <label for="seasonChoice">Christmas look</label>
        <select id="seasonChoice">
          <option value="auto" ${(settings.season || 'auto') === 'auto' ? 'selected' : ''}>Automatic: from 1 December to 6 January</option>
          <option value="christmas" ${settings.season === 'christmas' ? 'selected' : ''}>On now</option>
          <option value="off" ${settings.season === 'off' ? 'selected' : ''}>Off</option>
        </select>
        <p class="hint">A holly garland and a star on the home page, Christmas greetings, a card for the season's services from your events, and a Christmas verse card. Every chapter sees it.</p>
      </div>
      <div class="field checkbox-field" style="min-height:44px;">
        <input type="checkbox" id="showNationalCoordinator" ${settings.showNationalCoordinator ? 'checked' : ''}>
        <label for="showNationalCoordinator" style="margin:0;">Show the National Coordinator on the public leadership lists</label>
      </div>
      <p class="hint" style="margin-top:-8px;">Off: the About page and the national executives list leave the National Coordinator out. The council still lists them.</p>
      <button type="submit" class="btn btn-primary btn-block">Save Settings</button>
      <div class="form-msg" id="settingsMsg"></div>
    </form>
    ${ADMIN_SCOPE.isNational && !isOversightOnly() ? `
    <form class="form-card" id="testEmailForm" style="max-width:640px; margin:18px 0 0;">
      <h3 style="margin-top:0;">Email</h3>
      <p class="hint">Password-reset links and other notices go out by email. Send yourself a test to check it works: if it does not, this says why.</p>
      <div class="field"><label for="testEmailTo">Send a test to</label><input type="email" id="testEmailTo" autocomplete="email" placeholder="you@example.com" required></div>
      <button type="submit" class="btn btn-outline" id="testEmailBtn">Send a test email</button>
      <div class="form-msg" id="testEmailMsg" role="status"></div>
    </form>` : ''}
  `;
  const testForm = document.getElementById('testEmailForm');
  if (testForm) testForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('testEmailMsg');
    const btn = document.getElementById('testEmailBtn');
    btn.disabled = true; btn.textContent = 'Sending...';
    try {
      const r = await fetchJSON('/api/admin/test-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: document.getElementById('testEmailTo').value }) });
      msg.textContent = r.sent
        ? `Sent${r.via === 'brevo' ? ' through Brevo' : ''} from ${r.from}. Check the inbox (and the spam folder).`
        : (r.error || 'It was not sent.');
      msg.className = `form-msg ${r.sent ? 'success' : 'error'}`;
    } catch (err) {
      msg.textContent = err.message || 'Could not send the test.';
      msg.className = 'form-msg error';
    } finally {
      btn.disabled = false; btn.textContent = 'Send a test email';
    }
  });
  const brandPicker = BrandPicker.mount(document.getElementById('brandPickerMount'), { value: settings.brandColor || '', fallback: '#0B1A43' });
  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {};
    fields.forEach(f => { payload[f.key] = document.querySelector(`[data-key="${f.key}"]`).value; });
    if (!brandPicker.isValid()) {
      document.getElementById('settingsMsg').textContent = 'Type the app colour like #0B1A43, or pick one of the suggestions.';
      document.getElementById('settingsMsg').className = 'form-msg error';
      brandPicker.focus();
      return;
    }
    payload.brandColor = brandPicker.value();
    payload.season = document.getElementById('seasonChoice').value;
    payload.showNationalCoordinator = document.getElementById('showNationalCoordinator').checked;
    try {
      await fetchJSON('/api/admin/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      if (window.ACONSU_BRAND) window.ACONSU_BRAND.use('');
      const themeLink = document.getElementById('brandTheme');
      if (themeLink) themeLink.setAttribute('href', '/theme.css?v=' + Date.now());
      document.getElementById('settingsMsg').textContent = 'Settings saved.';
      document.getElementById('settingsMsg').className = 'form-msg success';
    } catch (err) {
      document.getElementById('settingsMsg').textContent = err.message || 'Could not save.';
      document.getElementById('settingsMsg').className = 'form-msg error';
    }
  });
}

// ---------- Chapter-Scoped Site Settings (Phase 1) ----------
// How giving is paid (routes/giving.js, lib/payments): the way in use and,
// for a payment provider added later, the address to give it. Read only:
// it is set on the server, not here.
async function loadPaymentsSetup() {
  const box = document.getElementById('paymentsSetup');
  if (!box) return;
  try {
    const s = await fetchJSON('/api/admin/payments-setup');
    box.innerHTML = s.provider === 'manual'
      ? `<p><strong>Manual.</strong></p><p data-tip>People, with or without an account, send money with their own MoMo or bank app to the details below and say what they sent on the Give page. Finance (or Welfare, for tithe) checks the account and confirms what arrived. No payment provider is used, so there is nothing to connect.</p>${s.problem ? `<p class="hint">${escapeHtml(s.problem)}</p>` : ''}`
      : `<p><strong>${escapeHtml(s.provider)}</strong>, ${s.mode === 'live' ? 'live: real money' : `sandbox: test payments only (live needs ${escapeHtml(s.liveNeeds)} on the server)`}.</p>
         ${s.webhookUrl ? `<p>Paste this address into the provider's dashboard, for its payment notifications:</p><p class="payments-url"><code>${escapeHtml(s.webhookUrl)}</code></p>` : '<p class="hint">The app has no web address set yet, so there is no notification address to give the provider.</p>'}`;
  } catch (e) {
    box.innerHTML = '<p class="hint">Could not load how giving is paid.</p>';
  }
}

async function renderChapterSettings() {
  const el = document.getElementById('panel-chapterSettings');
  el.innerHTML = skeletonHtml();
  try {
    const [data, smsSetup] = await Promise.all([
      fetchJSON('/api/admin/chapter-settings'),
      fetchJSON('/api/admin/chapter-sms').catch(() => null)
    ]);
    const contact = data.contact || {};
    const officeEmails = data.officeEmails || {};
    const payment = data.payment || {};
    const about = data.about || {};
    const serviceTimesStr = (data.serviceTimes || []).join('\n');

    el.innerHTML = `
      <div class="panel-head">
        <div>
          <h2 style="margin:0 0 4px;">Chapter Site Settings</h2>
          <p style="color:var(--ink-faint); font-size:0.88rem; margin:0;">
            Manage your chapter's site branding, scripture theme, service times, contacts, and home banner.
          </p>
        </div>
      </div>

      <div class="portal-card" style="margin-bottom:24px; background:var(--surface); border-radius:12px; padding:20px; border:1px solid var(--line);">
        <h3 style="margin-bottom:8px;" id="chapterBannerLabel">Chapter Homepage Banner</h3>
        <p class="hint">The picture across the top of your chapter's home page. Choose a picture to see it with the heading over it before you upload, and choose the colour of the words.</p>
        <div class="field" style="margin-top:14px;">
          <label for="chapterBannerFile">New banner picture</label>
          <input type="file" id="chapterBannerFile" accept="image/*">
        </div>
        <div id="chapterBannerLook" role="group" aria-labelledby="chapterBannerLabel"></div>
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" id="uploadChapterBannerBtn">Upload New Banner</button>
          ${data.homeHeaderImageFileId ? '<button type="button" class="btn btn-outline btn-sm" id="saveChapterBannerLookBtn">Save text colour only</button>' : ''}
        </div>
        <p id="bannerUploadMsg" role="status" style="margin:10px 0 0; font-size:0.9rem; font-weight:700;"></p>
      </div>

      <div class="portal-card" style="margin-bottom:24px; background:var(--surface); border-radius:12px; padding:20px; border:1px solid var(--line);">
        <h3 style="margin-bottom:8px;" id="chapterColorLabel">App colour</h3>
        <p class="hint">The colour of buttons, headers and links when people use your chapter. Leave it on the national colour, or choose your own.</p>
        <div id="chapterBrandMount" role="group" aria-labelledby="chapterColorLabel"></div>
      </div>

      <form class="form-card" id="chapterSettingsForm" style="max-width:780px; margin:0;">
        <h3 style="margin-bottom:16px;">General &amp; Branding</h3>
        <div class="field-row">
          <div class="field">
            <label>Chapter Display Name</label>
            <input type="text" id="csName" value="${escapeHtml(data.name || '')}" required>
            <small class="hint">e.g. ACONSU-KNUST</small>
          </div>
          <div class="field">
            <label>Full Name</label>
            <input type="text" id="csFullName" value="${escapeHtml(data.fullName || '')}">
            <small class="hint">e.g. Apostles' Continuation Students Union: KNUST</small>
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Institution / University</label>
            <input type="text" id="csInstitution" value="${escapeHtml(data.institution || '')}">
          </div>
          <div class="field">
            <label>Meeting Venue / Location</label>
            <input type="text" id="csLocation" value="${escapeHtml(data.location || '')}">
          </div>
        </div>

        <div class="field">
          <label>Campus Address / Directions</label>
          <input type="text" id="csAddress" value="${escapeHtml(data.address || '')}">
        </div>

        ${mapLinkFieldHtml('csMapUrl', data.mapUrl, 'Map link for the meeting place (optional)')}

        <div class="field">
          <label>Chapter Tagline / Annual Theme</label>
          <input type="text" id="csTagline" value="${escapeHtml(data.tagline || '')}" placeholder="e.g. Carrying the fire. Continuing the pattern.">
        </div>

        <div class="field">
          <label>Verse of the Week / Scripture Theme</label>
          <textarea id="csVerse" rows="2" placeholder="e.g. Acts 2:42: And they continued steadfastly...">${escapeHtml(data.verseOfTheWeek || '')}</textarea>
          <small class="hint">Powers the homepage daily scripture banner and the downloadable PNG card generator.</small>
        </div>

        <div class="field">
          <label>Weekly Fellowship &amp; Service Times (one schedule per line)</label>
          <textarea id="csServiceTimes" rows="3" placeholder="Sundays 8:00 AM - 11:00 AM (Main Fellowship Auditorium)&#10;Wednesdays 6:30 PM - 8:00 PM (Midweek Service)">${escapeHtml(serviceTimesStr)}</textarea>
        </div>

        <h3 style="margin:24px 0 16px;">Official Contacts &amp; Social Channels</h3>
        <div class="field-row">
          <div class="field">
            <label>Chapter Email</label>
            <input type="email" id="csEmail" value="${escapeHtml(contact.email || '')}">
          </div>
          <div class="field">
            <label>Chapter Phone</label>
            <input type="tel" id="csPhone" value="${escapeHtml(contact.phone || '')}">
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>WhatsApp Group Link or Number</label>
            <input type="text" id="csWhatsapp" value="${escapeHtml(contact.whatsapp || '')}" placeholder="https://chat.whatsapp.com/... or 233...">
          </div>
          <div class="field">
            <label>YouTube Channel URL</label>
            <input type="text" id="csYoutube" value="${escapeHtml(contact.youtube || '')}">
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Instagram URL</label>
            <input type="text" id="csInstagram" value="${escapeHtml(contact.instagram || '')}">
          </div>
          <div class="field">
            <label>Facebook URL</label>
            <input type="text" id="csFacebook" value="${escapeHtml(contact.facebook || '')}">
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Telegram URL</label>
            <input type="text" id="csTelegram" value="${escapeHtml(contact.telegram || '')}">
          </div>
          <div class="field">
            <label>TikTok URL</label>
            <input type="text" id="csTiktok" value="${escapeHtml(contact.tiktok || '')}">
          </div>
          <div class="field">
            <label>X / Twitter URL</label>
            <input type="text" id="csTwitter" value="${escapeHtml(contact.twitter || '')}">
          </div>
        </div>
        <div class="field">
          <label for="csSpotify">Spotify playlist or profile URL</label>
          <input type="text" id="csSpotify" value="${escapeHtml(contact.spotify || '')}">
        </div>

        <h3 style="margin:24px 0 8px;">Office email addresses</h3>
        <p class="hint" style="margin:0 0 14px;">Where each office's copy of a new message goes. Left blank, it goes to the chapter's contact email above. Only this chapter's messages come here.</p>
        <div class="field-row">
          <div class="field">
            <label for="csShepherdingEmail">Shepherding (contact-form messages)</label>
            <input type="email" id="csShepherdingEmail" value="${escapeHtml(officeEmails.shepherding || '')}">
          </div>
          <div class="field">
            <label for="csPublicityEmail">Publicity (new testimonies)</label>
            <input type="email" id="csPublicityEmail" value="${escapeHtml(officeEmails.publicity || '')}">
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="csFinanceEmail">Finance</label>
            <input type="email" id="csFinanceEmail" value="${escapeHtml(officeEmails.finance || '')}">
          </div>
          <div class="field">
            <label for="csWelfareEmail">Welfare</label>
            <input type="email" id="csWelfareEmail" value="${escapeHtml(officeEmails.welfare || '')}">
          </div>
        </div>

        <h3 style="margin:24px 0 16px;">Giving &amp; Mobile Money</h3>
        <div class="payments-setup" id="paymentsSetup" role="status"><p class="hint">Loading how giving is paid...</p></div>
        <div class="field-row">
          <div class="field">
            <label>Payment Method Label</label>
            <input type="text" id="csProvider" value="${escapeHtml(payment.provider || '')}" placeholder="e.g. Manual MoMo, Paystack, Bank Transfer">
          </div>
          <div class="field">
            <label>Mobile Money (MoMo) Number</label>
            <input type="text" id="csMomoNumber" value="${escapeHtml(payment.momoNumber || '')}">
          </div>
          <div class="field">
            <label>MoMo Account Name / Merchant Name</label>
            <input type="text" id="csMomoName" value="${escapeHtml(payment.momoName || '')}">
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Bank Name</label>
            <input type="text" id="csBankName" value="${escapeHtml(payment.bankName || '')}">
          </div>
          <div class="field">
            <label>Bank Account Name</label>
            <input type="text" id="csBankAccountName" value="${escapeHtml(payment.bankAccountName || '')}">
          </div>
          <div class="field">
            <label>Bank Account Number</label>
            <input type="text" id="csBankAccountNumber" value="${escapeHtml(payment.bankAccountNumber || '')}">
          </div>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Donation Destination Label</label>
            <input type="text" id="csDonationDestination" value="${escapeHtml(payment.donationDestination || '')}" placeholder="e.g. General Fund">
          </div>
          <div class="field">
            <label>Welfare Destination Label</label>
            <input type="text" id="csWelfareDestination" value="${escapeHtml(payment.welfareDestination || '')}" placeholder="e.g. Welfare Fund">
          </div>
        </div>

        <h3 style="margin:24px 0 16px;">About, Vision &amp; History</h3>
        <div class="field">
          <label>Chapter Vision</label>
          <textarea id="csVision" rows="2">${escapeHtml(about.vision || '')}</textarea>
        </div>
        <div class="field">
          <label>Chapter Mission</label>
          <textarea id="csMission" rows="2">${escapeHtml(about.mission || '')}</textarea>
        </div>
        <div class="field">
          <label>Chapter Values</label>
          <textarea id="csValues" rows="2">${escapeHtml(about.values || '')}</textarea>
        </div>
        <div class="field">
          <label>Chapter History</label>
          <textarea id="csHistory" rows="3">${escapeHtml(about.history || '')}</textarea>
        </div>
        <div class="field">
          <label>Chapter Leadership Bio</label>
          <textarea id="csLeadership" rows="3">${escapeHtml(about.leadership || '')}</textarea>
        </div>
        <div class="field">
          <label for="csFirstVisit">What a first-time visitor should know</label>
          <textarea id="csFirstVisit" rows="4" aria-describedby="csFirstVisitHint">${escapeHtml(about.firstVisit || '')}</textarea>
          <small class="hint" id="csFirstVisitHint">Shown on the Plan your visit page. For example: how long a service lasts, where to go when you arrive, who will meet you, anything to bring.</small>
        </div>

        <button type="submit" class="btn btn-primary btn-block" id="saveChapterSettingsBtn" style="margin-top:20px;">Save Chapter Settings</button>
        <div class="form-msg" id="chapterSettingsMsg"></div>
      </form>

      ${smsSetup ? `
      <form class="form-card" id="chapterSmsForm" style="max-width:780px; margin:22px 0 0;">
        <h3 style="margin:0 0 4px;">SMS Setup</h3>
        <p data-tip style="color:var(--ink-faint); font-size:0.88rem; margin:0 0 16px;">
          Your chapter's own mNotify account. The credit is yours and the sender name is yours,
          so no other chapter can send on it or spend it. Get an API key at
          <a href="https://mnotify.com" target="_blank" rel="noopener">mnotify.com</a> and register your sender ID there first.
        </p>
        ${smsSetup.usingSharedFallback ? `
          <div class="portal-card" style="border-color: var(--flame-gold); background:#FFF8EC; margin-bottom:14px;">
            <strong>Currently sending on the shared server account.</strong>
            <span class="muted"> Add your own credentials below to send under your chapter's name and credit.</span>
          </div>` : ''}
        <div class="field">
          <label for="smsSenderId">Sender ID</label>
          <input type="text" id="smsSenderId" maxlength="11" value="${escapeHtml(smsSetup.senderId || '')}" placeholder="e.g. ACONSUKN">
          <small class="hint" data-keep>What members see as the sender. Maximum 11 characters, and it must be registered with mNotify.</small>
        </div>
        <div class="field">
          <label for="smsApiKey">API Key</label>
          <input type="password" id="smsApiKey" autocomplete="off" placeholder="${smsSetup.hasApiKey ? `Saved (${escapeHtml(smsSetup.apiKeyHint)}). Leave blank to keep it` : 'Paste your mNotify API key'}">
          <small class="hint">Stored on the server and never shown again. Leave blank to keep the saved one.</small>
        </div>
        <div style="display:flex; gap:10px; margin-top:18px;">
          <button type="submit" class="btn btn-primary">Save SMS Setup</button>
          ${smsSetup.hasApiKey ? '<button type="button" class="btn btn-outline" id="clearSmsBtn">Remove Credentials</button>' : ''}
        </div>
        <div class="form-msg" id="chapterSmsMsg"></div>
      </form>` : ''}
    `;

    const smsForm = document.getElementById('chapterSmsForm');
    if (smsForm) {
      smsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = document.getElementById('chapterSmsMsg');
        try {
          const saved = await fetchJSON('/api/admin/chapter-sms', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              senderId: document.getElementById('smsSenderId').value,
              apiKey: document.getElementById('smsApiKey').value
            })
          });
          msg.textContent = saved.canSend
            ? 'Saved. This chapter can now send SMS under its own name.'
            : 'Saved. Add both a sender ID and an API key before SMS can send.';
          msg.className = 'form-msg success';
          renderChapterSettings();
        } catch (err) {
          msg.textContent = err.message || 'Could not save your SMS setup.';
          msg.className = 'form-msg error';
        }
      });
      const clearBtn = document.getElementById('clearSmsBtn');
      if (clearBtn) {
        clearBtn.addEventListener('click', async () => {
          if (!confirm('Remove this chapter\'s SMS credentials? It will stop sending until new ones are added.')) return;
          try {
            await fetchJSON('/api/admin/chapter-sms', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            showToast('SMS credentials removed.', 'success');
            renderChapterSettings();
          } catch (err) {
            showToast(err.message || 'Could not remove them.', 'error');
          }
        });
      }
    }

    // Banner: preview with the words over it, the colour of the words, then upload.
    const bannerSaved = data.homeHeader || {};
    const bannerLook = await HeroLook.mount(document.getElementById('chapterBannerLook'), {
      textColor: bannerSaved.textColor || '', veil: bannerSaved.veil === undefined ? null : bannerSaved.veil
    });
    let bannerObjectUrl = '';
    if (bannerLook && data.homeHeaderImageFileId) await bannerLook.setImage(`/api/files/${encodeURIComponent(data.homeHeaderImageFileId)}`);
    const bannerMsg = (text, kind) => {
      const m = document.getElementById('bannerUploadMsg');
      m.textContent = text;
      m.style.color = kind === 'error' ? 'var(--bad-ink)' : kind === 'ok' ? 'var(--ok-ink)' : 'var(--ink-soft)';
    };
    const bannerLookIsReadable = (verb) => {
      if (!bannerLook) return true;
      if (!bannerLook.ready()) { bannerMsg('The preview is still measuring the picture. Try again in a moment.', 'error'); return false; }
      const v = bannerLook.value();
      return v.ok || window.confirm(`With these choices the words would be hard to read (contrast ${v.ratio}:1, visitors need 4.5:1). ${verb} anyway?`);
    };
    document.getElementById('chapterBannerFile').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (bannerObjectUrl) URL.revokeObjectURL(bannerObjectUrl);
      bannerObjectUrl = file && /^image\//.test(file.type) ? URL.createObjectURL(file) : '';
      if (bannerLook) await bannerLook.setImage(bannerObjectUrl || (data.homeHeaderImageFileId ? `/api/files/${encodeURIComponent(data.homeHeaderImageFileId)}` : ''));
      bannerMsg(file ? 'This is a preview. Nothing is uploaded until you press Upload New Banner.' : '');
    });
    document.getElementById('uploadChapterBannerBtn').addEventListener('click', async () => {
      const file = document.getElementById('chapterBannerFile').files[0];
      if (!file) { bannerMsg('Please choose an image file first.', 'error'); return; }
      if (!bannerLookIsReadable('Upload')) return;
      const formData = new FormData();
      formData.append('image', file);
      if (bannerLook) {
        const v = bannerLook.value();
        formData.append('textColor', v.textColor || '');
        formData.append('veil', v.veil === null ? '' : String(v.veil));
      }
      bannerMsg('Uploading banner...');
      try {
        await fetchJSON('/api/admin/chapter-settings/banner', { method: 'POST', body: formData });
        showToast('Banner uploaded successfully.', 'success');
        renderChapterSettings();
      } catch (err) {
        bannerMsg(err.message || 'Upload failed.', 'error');
      }
    });
    const saveLookBtn = document.getElementById('saveChapterBannerLookBtn');
    if (saveLookBtn) saveLookBtn.addEventListener('click', async () => {
      if (!bannerLook) return;
      if (document.getElementById('chapterBannerFile').files[0]) { bannerMsg('You have chosen a new picture. Press Upload New Banner to use it with these colours.', 'error'); return; }
      if (!bannerLookIsReadable('Save')) return;
      const v = bannerLook.value();
      try {
        await fetchJSON('/api/admin/hero-look', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: 'home-header', textColor: v.textColor, veil: v.veil, chapterId: data.id }) });
        bannerMsg('Saved. The banner now looks like the preview.', 'ok');
      } catch (err) {
        bannerMsg(err.message || 'Could not save.', 'error');
      }
    });

    // Chapter settings save handler
    const chapterBrand = BrandPicker.mount(document.getElementById('chapterBrandMount'), {
      value: data.brandColor || '', inherit: true, fallback: data.nationalBrandColor || '#0B1A43'
    });
    loadPaymentsSetup();
    document.getElementById('chapterSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!chapterBrand.isValid()) {
        const m = document.getElementById('chapterSettingsMsg');
        m.textContent = 'Type the app colour like #0B1A43, or pick one of the suggestions.';
        m.className = 'form-msg error';
        chapterBrand.focus();
        return;
      }
      const btn = document.getElementById('saveChapterSettingsBtn');
      const msg = document.getElementById('chapterSettingsMsg');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      msg.textContent = '';
      msg.className = 'form-msg';

      const payload = {
        name: document.getElementById('csName').value,
        fullName: document.getElementById('csFullName').value,
        institution: document.getElementById('csInstitution').value,
        location: document.getElementById('csLocation').value,
        address: document.getElementById('csAddress').value,
        mapUrl: document.getElementById('csMapUrl').value,
        tagline: document.getElementById('csTagline').value,
        verseOfTheWeek: document.getElementById('csVerse').value,
        brandColor: chapterBrand.value(),
        serviceTimes: document.getElementById('csServiceTimes').value.split('\n').map(s => s.trim()).filter(Boolean),
        contact: {
          email: document.getElementById('csEmail').value,
          phone: document.getElementById('csPhone').value,
          whatsapp: document.getElementById('csWhatsapp').value,
          youtube: document.getElementById('csYoutube').value,
          instagram: document.getElementById('csInstagram').value,
          facebook: document.getElementById('csFacebook').value,
          telegram: document.getElementById('csTelegram').value,
          tiktok: document.getElementById('csTiktok').value,
          twitter: document.getElementById('csTwitter').value,
          spotify: document.getElementById('csSpotify').value
        },
        officeEmails: {
          shepherding: document.getElementById('csShepherdingEmail').value,
          publicity: document.getElementById('csPublicityEmail').value,
          finance: document.getElementById('csFinanceEmail').value,
          welfare: document.getElementById('csWelfareEmail').value
        },
        payment: {
          provider: document.getElementById('csProvider').value,
          momoNumber: document.getElementById('csMomoNumber').value,
          momoName: document.getElementById('csMomoName').value,
          bankName: document.getElementById('csBankName').value,
          bankAccountName: document.getElementById('csBankAccountName').value,
          donationDestination: document.getElementById('csDonationDestination').value,
          welfareDestination: document.getElementById('csWelfareDestination').value,
          bankAccountNumber: document.getElementById('csBankAccountNumber').value
        },
        about: {
          vision: document.getElementById('csVision').value,
          mission: document.getElementById('csMission').value,
          values: document.getElementById('csValues').value,
          history: document.getElementById('csHistory').value,
          leadership: document.getElementById('csLeadership').value,
          firstVisit: document.getElementById('csFirstVisit').value
        }
      };

      try {
        await fetchJSON('/api/admin/chapter-settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        msg.textContent = 'Chapter site settings saved successfully.';
        msg.className = 'form-msg success';
        showToast('Chapter settings saved.', 'success');
        const themeLink = document.getElementById('brandTheme');
        if (themeLink) themeLink.setAttribute('href', '/theme.css?chapter=' + encodeURIComponent(data.id || '') + '&v=' + Date.now());
      } catch (err) {
        msg.textContent = err.message || 'Could not save chapter settings.';
        msg.className = 'form-msg error';
        if (err.field === 'mapUrl') document.getElementById('csMapUrl').focus();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Chapter Settings';
      }
    });

  } catch (err) {
    el.innerHTML = `<p class="empty-state">Could not load chapter settings: ${escapeHtml(err.message)}</p>`;
  }
}

function whenElementReady(selector, callback, tries = 20) {
  const el = document.querySelector(selector);
  if (el) return callback(el);
  if (tries <= 0) return null;
  return setTimeout(() => whenElementReady(selector, callback, tries - 1), 120);
}

// ---------- Universal Command Palette (Ctrl + K) ----------
function initCommandPalette() {
  const backdrop = document.getElementById('cmdPaletteBackdrop');
  const input = document.getElementById('cmdInput');
  const list = document.getElementById('cmdList');
  const trigger = document.getElementById('cmdPaletteBtn');

  if (!backdrop || !input || !list) return;

  const COMMANDS = [
    { title: '+ New Member', group: 'Quick Actions', icon: '', keywords: 'register member sign up', action: () => window.open('/register.html', '_blank', 'noopener') },
    { title: '+ Create Event', group: 'Quick Actions', icon: '', keywords: 'new event calendar', action: () => { openAdminPanel('events'); whenElementReady('#addBtn-events', (el) => el.click()); } },
    { title: '+ Send Notification', group: 'Quick Actions', icon: '', keywords: 'announcement broadcast push', action: () => { openAdminPanel('notifications'); whenElementReady('#notifTitle', (el) => el.focus()); } },
    { title: '+ Upload Banner', group: 'Quick Actions', icon: '', keywords: 'chapter banner hero image', action: () => { openAdminPanel('chapterSettings'); whenElementReady('#chapterBannerFile', (el) => el.focus()); } },
    { title: '+ New Form', group: 'Quick Actions', icon: '', keywords: 'dynamic form builder', action: () => { openAdminPanel('forms'); whenElementReady('#newFormBtn', (el) => el.click()); } },
    { title: 'Overview Dashboard', group: 'Dashboard', panel: 'overview', icon: '', keywords: 'home summary' },
    { title: 'Chapter Site Settings (Branding & Banner)', group: 'Settings', panel: 'chapterSettings', icon: '', keywords: 'settings banner branding' },
    { title: 'Members Roster & Profiles', group: 'People & Leadership', panel: 'members', icon: '', keywords: 'directory people' },
    { title: 'Alumni Wall (approve requests)', group: 'People & Leadership', panel: 'alumni', icon: '', keywords: 'alumni graduates wall approve' },
    { title: 'Executive Applications & Verification', group: 'People & Leadership', panel: 'executives', icon: '', keywords: 'executives roster approvals' },
    { title: 'Leadership Accounts & Roles', group: 'People & Leadership', panel: 'staff', icon: '', keywords: 'staff roles portal accounts' },
    { title: 'Join Requests (New Visitors)', group: 'People & Leadership', panel: 'joinRequests', icon: '', keywords: 'new converts visitors' },
    { title: 'Bible Studies & Outlines', group: 'Ministry & Discipleship', panel: 'bibleStudies', icon: '', keywords: 'study scripture' },
    { title: 'Small Groups & Fellowship Cells', group: 'Ministry & Discipleship', panel: 'groups', icon: '', keywords: 'cells groups' },
    { title: 'Prayer Requests Wall', group: 'Ministry & Discipleship', panel: 'prayerRequests', icon: '', keywords: 'prayer wall' },
    { title: 'Testimonies Moderation', group: 'Ministry & Discipleship', panel: 'testimonies', icon: '', keywords: 'testimony review' },
    { title: 'Sermons & Audio/Video Media', group: 'Ministry & Discipleship', panel: 'sermons', icon: '', keywords: 'media sermons' },
    { title: 'Events & Gathering Calendar', group: 'Operations & Gatherings', panel: 'events', icon: '', keywords: 'events calendar service schedules' },
    { title: 'Departments & Ministries', group: 'Operations & Gatherings', panel: 'departments', icon: '', keywords: 'departments ministries' },
    { title: 'Push Notifications Broadcast', group: 'Operations & Gatherings', panel: 'notifications', icon: '', keywords: 'notifications broadcast' },
    { title: 'Dynamic Form Builder', group: 'Operations & Gatherings', panel: 'forms', icon: '', keywords: 'forms builder registrations' },
    { title: 'Monthly Theme (send for approval)', group: 'Operations & Gatherings', panel: 'theme', icon: '', keywords: 'theme month prayer flyers' },
    { title: 'Welfare Requests & Support Cases', group: 'Care & Community', panel: 'welfare', icon: '', keywords: 'welfare care' },
    { title: 'Community Chat Moderation', group: 'Care & Community', panel: 'chatModeration', icon: '', keywords: 'chat moderation community' },
    { title: 'Contact Form Inquiries', group: 'Care & Community', panel: 'contactMessages', icon: '', keywords: 'contact messages' },
    { title: 'Custom Pages Builder', group: 'System & Chapter Settings', panel: 'pages', icon: '', keywords: 'pages custom' },
    { title: 'Media Library & Uploads', group: 'System & Chapter Settings', panel: 'media', icon: '', keywords: 'files uploads gridfs' },
    { title: 'Reports & PDF Export', group: 'System & Chapter Settings', panel: 'reports', icon: '', keywords: 'reports pdf export' }
  // Every quick action makes something, and National makes nothing in a chapter.
  ].filter(c => !(isOversightOnly() && c.group === 'Quick Actions'));

  function executeCommand(command) {
    if (command.action) command.action();
    else if (command.panel) openAdminPanel(command.panel);
    closePalette();
  }

  function openPalette() {
    backdrop.classList.add('open');
    input.value = '';
    renderList(COMMANDS);
    setTimeout(() => input.focus(), 50);
  }

  function closePalette() {
    backdrop.classList.remove('open');
  }

  function renderList(items) {
    if (!items.length) {
      list.innerHTML = '<div style="padding:18px; text-align:center; color:#888;">No matching panels found</div>';
      return;
    }
    let lastGroup = '';
    list.innerHTML = items.map((cmd, idx) => {
      let groupHeader = '';
      if (cmd.group !== lastGroup) {
        lastGroup = cmd.group;
        groupHeader = `<div class="cmd-item-group">${escapeHtml(cmd.group)}</div>`;
      }
      return `
        ${groupHeader}
        <div class="cmd-item ${idx === 0 ? 'selected' : ''}" data-index="${idx}">
          <span>${cmd.icon} &nbsp;${escapeHtml(cmd.title)}</span>
          <span style="font-size:0.75rem; color:var(--ink-faint);">${cmd.action ? 'Run' : 'Jump'} &rsaquo;</span>
        </div>
      `;
    }).join('');

    list.querySelectorAll('.cmd-item').forEach(item => {
      item.addEventListener('click', () => {
        executeCommand(items[Number(item.dataset.index)]);
      });
    });
  }

  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim();
    const filtered = COMMANDS.filter(c =>
      c.title.toLowerCase().includes(q) ||
      c.group.toLowerCase().includes(q) ||
      (c.panel || '').toLowerCase().includes(q) ||
      (c.keywords || '').toLowerCase().includes(q)
    );
    renderList(filtered);
  });

  input.addEventListener('keydown', (e) => {
    const items = Array.from(list.querySelectorAll('.cmd-item'));
    if (!items.length) return;
    const currentIdx = items.findIndex(i => i.classList.contains('selected'));
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (currentIdx + 1) % items.length;
      items.forEach(i => i.classList.remove('selected'));
      items[nextIdx].classList.add('selected');
      items[nextIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = (currentIdx - 1 + items.length) % items.length;
      items.forEach(i => i.classList.remove('selected'));
      items[prevIdx].classList.add('selected');
      items[prevIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (currentIdx >= 0 && items[currentIdx]) {
        const commands = input.value.toLowerCase().trim()
          ? COMMANDS.filter(c =>
            c.title.toLowerCase().includes(input.value.toLowerCase().trim()) ||
            c.group.toLowerCase().includes(input.value.toLowerCase().trim()) ||
            (c.panel || '').toLowerCase().includes(input.value.toLowerCase().trim()) ||
            (c.keywords || '').toLowerCase().includes(input.value.toLowerCase().trim())
          )
          : COMMANDS;
        executeCommand(commands[currentIdx]);
      }
    } else if (e.key === 'Escape') {
      closePalette();
    }
  });

  if (trigger) trigger.addEventListener('click', openPalette);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePalette();
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (backdrop.classList.contains('open')) {
        closePalette();
      } else {
        openPalette();
      }
    }
  });
}

prefillOfficeLogin('username', 'password');

// "Your chapter" above the username, when there is more than one to choose from.
const chapterPick = window.LeaderChapter
  ? LeaderChapter.attach(document.getElementById('loginForm'), 'username')
  : Promise.resolve({ value: () => undefined });

// Fingerprint or face for chapter admins and Coordinators (passkey.js).
(function () {
  const loginBtn = document.getElementById('loginBtn');
  if (!loginBtn || !window.AconsuPasskey || !AconsuPasskey.supported()) return;
  const pk = document.createElement('button');
  pk.type = 'button';
  pk.className = 'btn btn-outline btn-block passkey-signin';
  pk.id = 'adminPasskeyBtn';
  pk.textContent = 'Sign in with fingerprint or face';
  loginBtn.insertAdjacentElement('afterend', pk);
  pk.addEventListener('click', async () => {
    const msg = document.getElementById('loginMsg');
    pk.disabled = true;
    try {
      const chapterId = (await chapterPick).value();
      await AconsuPasskey.signIn({ portal: 'admin', chapterId });
      await checkAuth();
    } catch (err) { if (msg) { msg.textContent = err.message || 'That did not work. Use your password.'; msg.className = 'form-msg error'; } }
    pk.disabled = false;
  });
})();

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  // This file is shared by admin.html and chapter.html, so nothing here may
  // assume an element exists on both. It once did: chapter.html's submit
  // button had no id, so this line threw before the request was ever sent and
  // the Chapter Admin login silently did nothing at all. The button has its
  // id now, and these stay optional so a missing one can never again cost
  // somebody their way in.
  const btn = document.getElementById('loginBtn');
  const msg = document.getElementById('loginMsg');
  const setMsg = (text, cls) => { if (msg) { msg.textContent = text; msg.className = cls; } };
  if (btn) { btn.disabled = true; btn.textContent = 'Logging in...'; }
  setMsg('', 'form-msg');
  try {
    const chapterId = (await chapterPick).value();
    const r = await fetchJSON('/api/portal/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('username').value,
        password: document.getElementById('password').value,
        portal: 'admin',
        ...(chapterId ? { chapterId } : {})
      })
    });
    // A second step set up: the six digits from their phone, then on as usual.
    if (r && r.needsSecondStep) {
      let recovery = false;
      for (;;) {
        const value = window.prompt(recovery
          ? 'Type one of your recovery codes.'
          : 'Type the six digits your authenticator app shows for ACONSU. (Lost your phone? Leave this empty and press OK to use a recovery code.)');
        if (value === null) return;
        if (!value.trim() && !recovery) { recovery = true; continue; }
        try {
          await fetchJSON('/api/portal/login/second-step', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(recovery ? { recoveryCode: value } : { code: value })
          });
          break;
        } catch (err2) {
          setMsg(err2.message || 'That code did not work.', 'form-msg error');
          if (/password again|Too many/i.test(err2.message || '')) return;
        }
      }
    }
    await checkAuth();
  } catch (err) {
    setMsg(err.message || 'Could not log in.', 'form-msg error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Log In'; }
  }
});

checkAuth();
