// ---------- shared helpers ----------
// Every request automatically carries whichever chapter is selected (see
// "chapter selection" below) via a header, so chapter-scoped API routes know
// which chapter's content to return without every single call site having
// to remember to pass it.
async function fetchJSON(url, options) {
  const opts = { ...(options || {}) };
  if (typeof url === 'string' && url.startsWith('/api/')) {
    const chapterId = getSelectedChapterId();
    if (chapterId) opts.headers = { ...(opts.headers || {}), 'X-Chapter-Id': chapterId };
  }
  // An upload that is slow is not a sleeping server - it is a big photo on a
  // mobile connection, which is the normal case at registration. Telling those
  // two apart decides which message is honest.
  const done = beginRequest(opts.body instanceof FormData);
  try {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // A sign-in that ended while the page was open (it lasted its time, or
      // was ended elsewhere) used to say only "Not authenticated" when Save was
      // pressed. It says what happened, and a portal page that has said how to
      // handle it (window.AconsuSignedOut) shows its sign-in screen.
      const ended = res.status === 401 && /^not authenticated$/i.test(String(data.error || ''));
      const err = new Error(ended ? 'Your sign-in has ended, so that was not saved. Sign in again, then try once more.' : (data.error || 'Request failed'));
      err.status = res.status;
      if (data.field) err.field = data.field; // which box the problem is in, so a form can point at it
      if (ended && typeof window.AconsuSignedOut === 'function') {
        try { window.AconsuSignedOut(); } catch (e) { /* the message above still says it */ }
      }
      throw err;
    }
    return data;
  } finally {
    done();
  }
}

// ---------- slow first request (free-tier cold start) ----------
// The server sleeps when nobody has used it for a while, and the request that
// wakes it can take the better part of a minute. To a member that is a dead
// screen, and a dead screen reads as a broken app - so say what is happening
// rather than leaving them to guess. Only shown when a request is genuinely
// slow, so a warm server never shows it at all.
const SLOW_REQUEST_MS = 4000;
let inFlight = 0;
let slowTimer = null;

function beginRequest(isUpload) {
  inFlight++;
  if (inFlight === 1) {
    slowTimer = setTimeout(() => showSlowBanner(isUpload), SLOW_REQUEST_MS);
  }
  let settled = false;
  return function finish() {
    if (settled) return; // a caller finishing twice must not unbalance the count
    settled = true;
    inFlight = Math.max(0, inFlight - 1);
    if (inFlight === 0) {
      clearTimeout(slowTimer);
      slowTimer = null;
      hideSlowBanner();
    }
  };
}

function showSlowBanner(isUpload) {
  if (document.getElementById('wakingBanner')) return;
  const message = isUpload
    ? 'Still uploading. A photo can take a while on mobile data.'
    : 'Waking the server up. This can take a moment the first time today.';
  const el = document.createElement('div');
  el.id = 'wakingBanner';
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <span style="width:14px; height:14px; border:2px solid rgba(255,255,255,0.32); border-top-color:#E8971E; border-radius:50%; display:inline-block; animation:aconsuSpin 0.8s linear infinite; flex-shrink:0;"></span>
    <span></span>
  `;
  el.lastElementChild.textContent = message;
  el.style.cssText = 'position:fixed; left:16px; right:16px; top:16px; z-index:395; background:var(--brand-rich); color:#fff; border-radius:12px; padding:12px 16px; display:flex; align-items:center; gap:11px; box-shadow:0 12px 30px rgba(0,0,0,0.26); max-width:440px; margin:0 auto; font-family:Manrope,sans-serif; font-size:0.84rem; font-weight:600;';
  if (!document.getElementById('aconsuSpinKeyframes')) {
    const style = document.createElement('style');
    style.id = 'aconsuSpinKeyframes';
    style.textContent = '@keyframes aconsuSpin { to { transform: rotate(360deg); } }';
    document.head.appendChild(style);
  }
  document.body.appendChild(el);
}

function hideSlowBanner() {
  const el = document.getElementById('wakingBanner');
  if (el) el.remove();
}

// ---------- signing out ----------
// Clearing the session cookie is not enough on a shared phone. The service
// worker has been keeping /api/ responses so the app works offline, and those
// responses are the departing member's records. Drop them before the next
// person opens the app.
async function clearCachedAccountData() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    if (reg && reg.active) reg.active.postMessage({ type: 'CLEAR_API_CACHE' });
  } catch (e) { /* signing out must never be blocked by cache cleanup */ }
}

// ---------- chapter selection ----------
// ACONSU is a multi-chapter platform: every chapter-scoped page needs to know
// which chapter it's showing. With a single active chapter (true for most
// deployments most of the time) this resolves itself silently on first
// visit. The moment a second chapter exists, a visitor is asked once and
// it's remembered on that device from then on - a signed-in member's own
// account overrides it automatically once they log in (see initLayout).
const CHAPTER_STORAGE_KEY = 'aconsu_chapter_id';

function getSelectedChapterId() {
  try { return localStorage.getItem(CHAPTER_STORAGE_KEY) || ''; } catch (e) { return ''; }
}
function setSelectedChapterId(id) {
  try {
    if (id) localStorage.setItem(CHAPTER_STORAGE_KEY, id);
    else localStorage.removeItem(CHAPTER_STORAGE_KEY);
  } catch (e) { /* private-browsing storage errors are non-fatal here */ }
}

function showChapterPicker(chapters) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.style.cssText = 'position:fixed; inset:0; background:rgba(var(--brand-ink-rgb), 0.55); z-index:500; display:flex; align-items:center; justify-content:center; padding:20px;';
    backdrop.innerHTML = `
      <div style="background:var(--surface); color:var(--ink); border-radius:16px; padding:28px; max-width:420px; width:100%; max-height:85vh; overflow-y:auto; font-family:var(--font-body);">
        <h3 style="margin:0 0 6px; font-family:'Fraunces',serif; color:var(--heading);">Choose your ACONSU chapter</h3>
        <p style="color:var(--ink-soft); font-size:0.9rem; margin:0 0 18px;">This app now serves several ACONSU chapters. Pick yours to continue. You can change this later from your profile.</p>
        <div id="chapterPickList" style="display:flex; flex-direction:column; gap:10px;"></div>
      </div>
    `;
    document.body.appendChild(backdrop);
    const list = backdrop.querySelector('#chapterPickList');
    chapters.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline';
      btn.style.cssText = 'text-align:left; padding:12px 16px;';
      btn.innerHTML = `<strong>${escapeHtml(c.name)}</strong>${c.institution ? `<br><small style="opacity:0.7;">${escapeHtml(c.institution)}</small>` : ''}`;
      btn.addEventListener('click', () => {
        setSelectedChapterId(c.id);
        backdrop.remove();
        resolve(c.id);
      });
      list.appendChild(btn);
    });
  });
}

// Resolves (and, if needed, asks) which chapter this browser is looking at.
// Safe to call on every page load - instant once a chapter is already
// chosen. Called from initLayout, so ordinary pages never need this directly.
async function ensureChapterSelected() {
  if (getSelectedChapterId()) return getSelectedChapterId();
  try {
    const chapters = await fetch('/api/chapters').then(r => r.json());
    if (Array.isArray(chapters) && chapters.length === 1) {
      setSelectedChapterId(chapters[0].id);
      return chapters[0].id;
    }
    if (Array.isArray(chapters) && chapters.length > 1) {
      return await showChapterPicker(chapters);
    }
  } catch (e) { /* chapters not reachable yet - pages fall back to unscoped content */ }
  return '';
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

// Initials for somebody with no photograph yet.
//
// Nearly every name on these pages carries a title, and taking the first
// letter of the name as written gives "Apostle E. K. Owusu" the initials AE -
// the A belongs to the office, not the man. Titles are skipped, unless the
// title is all that was written, in which case it is kept rather than leaving
// an empty circle.
const NAME_TITLE = /^(apostle|prophet|prophetess|evangelist|pastor|pas|rev|reverend|bishop|elder|deacon|deaconess|dr|prof|mr|mrs|ms|miss|sis|sister|bro|brother)\.?$/i;
function initialsOf(name) {
  let words = String(name || '?').trim().split(/\s+/);
  const named = words.filter((w) => !NAME_TITLE.test(w));
  if (named.length) words = named;
  const initials = words.slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase()).join('');
  return initials || '?';
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

// ---------- bottom tab bar (mobile app navigation) ----------
const ICON_HOME = '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>';
const ICON_EVENTS = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>';
const ICON_BIBLE = '<path d="M12 6.2c-2-1.5-5-2-8-1v13c3-1 6-.5 8 1 2-1.5 5-2 8-1V5.2c-3-1-6-.5-8 1Z"/><path d="M12 6.2v13"/>';
const ICON_PRAYER = '<path d="M12 21s-7-4.5-9.5-9C1 8 2.5 4.5 6 4c2-.3 4 .8 6 3 2-2.2 4-3.3 6-3 3.5.5 5 4 3.5 8-2.5 4.5-9.5 9-9.5 9Z"/>';
const ICON_MORE = '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>';
const ICON_BELL = '<path d="M6 8a6 6 0 0 1 12 0c0 4.5 1.5 6 2 7H4c.5-1 2-2.5 2-7Z"/><path d="M10 19a2 2 0 0 0 4 0"/>';
const ICON_USERS = '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2c2.6.4 4.5 2.6 4.5 5.3"/>';
const ICON_HEADPHONES = '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="2.5" y="13" width="4" height="6" rx="1.5"/><rect x="17.5" y="13" width="4" height="6" rx="1.5"/>';
const ICON_VIDEO = '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>';
const ICON_BOOK = '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>';
const ICON_GIVE = '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>';
const ICON_CHAT = '<path d="M21 11.5a8.5 8.5 0 0 1-9.5 8.4L4 21l1.3-4.2A8.5 8.5 0 1 1 21 11.5z"/>';
// Profile badges. Each is drawn in the same line style as every other icon in the
// app; the server names which one a badge uses.
const BADGE_ICONS = {
  welcome: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2c2.6.4 4.5 2.4 4.5 5.8"/>',
  flame: '<path d="M12 3c1.2 3.6 4.8 5.1 4.8 9.6A4.8 4.8 0 0 1 12 17.4a4.8 4.8 0 0 1-4.8-4.8c0-2.1 1-3.2 2.1-4.3.3 1.3 1 1.9 1.8 2.1C11.4 8.6 11 5.6 12 3Z"/>',
  bolt: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8Z"/>',
  book: '<path d="M12 6.2c-2-1.5-5-2-8-1v13c3-1 6-.5 8 1 2-1.5 5-2 8-1V5.2c-3-1-6-.5-8 1Z"/><path d="M12 6.2v13"/>',
  sprout: '<path d="M12 21v-9"/><path d="M12 12.5c0-3.7-2.6-6.2-6.8-6.2 0 3.7 2.6 6.2 6.8 6.2Z"/><path d="M12 15c0-3.1 2.3-5.6 6.2-5.6 0 3.3-2.3 5.6-6.2 5.6Z"/>',
  prayer: '<path d="M12 21s-7-4.5-9.5-9C1 8 2.5 4.5 6 4c2-.3 4 .8 6 3 2-2.2 4-3.3 6-3 3.5.5 5 4 3.5 8-2.5 4.5-9.5 9-9.5 9Z"/>',
  give: '<path d="M3 12h4l3 2h4.5a1.8 1.8 0 0 1 0 3.6H10"/><path d="M7 12v7h8.6l5-3.2a1.7 1.7 0 0 0-1.9-2.8L15 15.6"/><path d="M15.5 9.2c-.9-.9-1.7-1.6-1.7-2.8a1.9 1.9 0 0 1 3.4-1.2 1.9 1.9 0 0 1 3.4 1.2c0 1.2-.8 1.9-1.7 2.8L17.2 11l-1.7-1.8Z"/>',
  events: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="m9 15.5 2 2 4-4"/>'
};
function badgeIconSvg(name) {
  return svgIcon(BADGE_ICONS[name] || '<circle cx="12" cy="12" r="9"/>');
}

const ICON_PIN = '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>';
const ICON_INFO = '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none"/>';
const ICON_MAIL = '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 6.5 9 6 9-6"/>';
const ICON_CARD = '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>';

// ---------- social platform icons (footer, chapter contact, connect) ----------
const ICON_FACEBOOK = '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>';
const ICON_INSTAGRAM = '<rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>';
const ICON_YOUTUBE = '<path d="M22.5 6.4a2.8 2.8 0 0 0-2-2C18.9 4 12 4 12 4s-6.9 0-8.6.4a2.8 2.8 0 0 0-2 2A29.4 29.4 0 0 0 1 11.8a29.4 29.4 0 0 0 .4 5.3 2.8 2.8 0 0 0 2 2c1.7.4 8.6.4 8.6.4s6.9 0 8.6-.4a2.8 2.8 0 0 0 2-2 29.4 29.4 0 0 0 .4-5.3 29.4 29.4 0 0 0-.4-5.4z"/><path d="M9.8 15V8.5l5.7 3.3z" fill="currentColor" stroke="none"/>';
const ICON_WHATSAPP = '<path d="M21 11.5a8.4 8.4 0 0 1-9.9 8.3 8.4 8.4 0 0 1-3.4-.9L3 21l1.9-4.7a8.4 8.4 0 0 1-.9-3.8 8.4 8.4 0 1 1 17 0z"/><path d="M8.5 9.3c.2-.5.5-.5.8-.5h.5c.2 0 .4 0 .6.4s.6 1.5.7 1.6c.1.1.1.3 0 .5s-.2.3-.4.5-.3.4-.1.7a5.6 5.6 0 0 0 2.4 2.1c.3.1.4.1.6-.1s.7-.8.9-1.1.4-.2.6-.1l1.5.7c.2.1.4.2.4.3.1.3.1.9-.2 1.4s-1.3 1-2.2 1c-1.6.1-4.3-.9-5.8-2.9a6.8 6.8 0 0 1-1.4-3.6c0-.9.3-1.5.4-1.9z"/>';
const ICON_TIKTOK = '<path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"/>';
const ICON_TWITTER = '<path d="M22 4s-.7 2.1-2 3.4c1.6 10-9.4 17.3-18 11.6 2.2.1 4.4-.6 6-2C3 15.5.5 9.6 3 5c2.2 2.6 5.6 4.1 9 4-.9-4.2 4-6.6 7-3.8 1.1 0 3-1.2 3-1.2z"/>';
const ICON_TELEGRAM = '<path d="M21.5 2 2 9.5l7 3 2.5 7.5 3-4 6 4.5z"/>';
const ICON_SPOTIFY = '<circle cx="12" cy="12" r="10"/><path d="M7.5 9c2.5-1.5 6 0 7.5 2m0-5.5c3.5-2 8 0 11 3M9 13.5c1.5-.5 4 0 5 1.5" fill="none"/>';

// Renders the platform icons for whatever links a settings/contact object
// has set - used by the site footer, contact page, and social connect strips.
function socialLinksHtml(s) {
  const cfg = s || {};
  const links = [
    (cfg.whatsapp || cfg.phone) && {
      href: cfg.whatsapp ? (cfg.whatsapp.startsWith('http') ? cfg.whatsapp : `https://wa.me/${String(cfg.whatsapp).replace(/[^\d]/g, '')}`) : `https://wa.me/${String(cfg.phone || '').replace(/[^\d]/g, '')}`,
      icon: ICON_WHATSAPP,
      label: 'WhatsApp',
      cls: 'social-whatsapp'
    },
    cfg.youtube && { href: cfg.youtube, icon: ICON_YOUTUBE, label: 'YouTube', cls: 'social-youtube' },
    cfg.instagram && { href: cfg.instagram, icon: ICON_INSTAGRAM, label: 'Instagram', cls: 'social-instagram' },
    cfg.facebook && { href: cfg.facebook, icon: ICON_FACEBOOK, label: 'Facebook', cls: 'social-facebook' },
    cfg.tiktok && { href: cfg.tiktok, icon: ICON_TIKTOK, label: 'TikTok', cls: 'social-tiktok' },
    cfg.twitter && { href: cfg.twitter, icon: ICON_TWITTER, label: 'X / Twitter', cls: 'social-twitter' },
    cfg.telegram && { href: cfg.telegram, icon: ICON_TELEGRAM, label: 'Telegram', cls: 'social-telegram' },
    cfg.spotify && { href: cfg.spotify, icon: ICON_SPOTIFY, label: 'Spotify', cls: 'social-spotify' }
  ].filter(Boolean);

  // Only the accounts a chapter has actually set. There used to be a row of
  // generic YouTube, Instagram and Facebook home-page links here when nothing was
  // set; those pointed nowhere that belonged to the union, so a chapter with no
  // accounts now shows no row at all.
  const list = links;

  return list.map(l => `
    <a href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer" aria-label="${l.label} (opens in a new tab)" title="${l.label}" class="social-icon-link ${l.cls}">
      ${svgIcon(l.icon)}
    </a>
  `).join('');
}

function svgIcon(pathData) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${pathData}</svg>`;
}

// ---------- push notification subscription ----------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

async function isPushSubscribed() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return !!sub;
}

async function subscribeToPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications are not supported on this browser.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');

  const { publicKey } = await fetchJSON('/api/push/vapid-public-key');
  if (!publicKey) throw new Error('Push notifications are not configured on the server yet.');

  const reg = await navigator.serviceWorker.ready;
  const subscription = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey)
  });
  await fetchJSON('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription })
  });
  return true;
}

// Quietly re-register a device that has already granted permission - no prompt,
// no button, nothing shown. This keeps the server's subscription list accurate
// (browsers rotate endpoints) without ever asking a member twice.
async function resubscribePushIfAlreadyAllowed() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await fetchJSON('/api/push/vapid-public-key');
      if (!publicKey) return;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
    }
    await fetchJSON('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub })
    });
  } catch (e) { /* alerts are optional - never let this surface to the member */ }
}

async function unsubscribeFromPush() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await fetchJSON('/api/push/unsubscribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint })
    }).catch(() => {});
    await sub.unsubscribe();
  }
}

// ---------- unread notification badge ----------
// Every page asks for the notifications more than once (the bell, the More tab,
// the home page's own card), and each ask used to be its own request. They now
// share one for a few seconds.
let notificationsInFlight = null;
function fetchNotificationsShared() {
  if (!notificationsInFlight) {
    notificationsInFlight = fetchJSON('/api/notifications');
    notificationsInFlight.catch(() => {});
    setTimeout(() => { notificationsInFlight = null; }, 10000);
  }
  return notificationsInFlight;
}

async function getUnreadNotificationCount() {
  try {
    const items = await fetchNotificationsShared();
    if (!items.length) return 0;
    const lastSeen = localStorage.getItem('aconsu_last_seen_notif') || '';
    return items.filter((n) => n.createdAt > lastSeen).length;
  } catch (e) {
    return 0;
  }
}

function markNotificationsSeen() {
  localStorage.setItem('aconsu_last_seen_notif', new Date().toISOString());
}

// ---------- shared pagination (admin & shepherding dashboards) ----------
function paginate(array, page, perPage) {
  const start = (page - 1) * perPage;
  return array.slice(start, start + perPage);
}

function renderPaginationControls(containerId, totalItems, perPage, currentPage, onPageChange) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  if (totalPages <= 1) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:center; gap:14px; margin-top:16px;">
      <button type="button" id="${containerId}-prev" class="btn btn-outline btn-sm" ${currentPage <= 1 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}>&larr; Prev</button>
      <span style="font-size:0.85rem; color:var(--ink-soft); font-weight:700;">Page ${currentPage} of ${totalPages}</span>
      <button type="button" id="${containerId}-next" class="btn btn-outline btn-sm" ${currentPage >= totalPages ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}>Next &rarr;</button>
    </div>
  `;
  const prevBtn = document.getElementById(`${containerId}-prev`);
  const nextBtn = document.getElementById(`${containerId}-next`);
  if (prevBtn) prevBtn.addEventListener('click', () => currentPage > 1 && onPageChange(currentPage - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => currentPage < totalPages && onPageChange(currentPage + 1));
}

// ---------- daily streak check-in ----------
function dailyCheckin() {
  const todayKey = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem('aconsu_last_checkin') === todayKey) return; // already pinged today
  fetchJSON('/api/member/checkin', { method: 'POST' })
    .then(() => localStorage.setItem('aconsu_last_checkin', todayKey))
    .catch(() => {}); // non-critical - silently skip if it fails
}

const BOTTOM_TABS = [
  { href: '/index.html', label: 'Home', icon: ICON_HOME },
  { href: '/events.html', label: 'Events', icon: ICON_EVENTS },
  { href: '/bible.html', label: 'Bible', icon: ICON_BIBLE },
  { href: '/prayer.html', label: 'Prayer', icon: ICON_PRAYER }
];

function renderBottomNav(activePath, customPages, member) {
  document.getElementById('bottomNav')?.remove();

  const tabHrefs = BOTTOM_TABS.map(t => t.href);
  const isMoreActive = activePath && !tabHrefs.includes(activePath);

  // "More" is a full page of its own rather than a pop-up sheet, so it can be
  // linked to, shared, and reached with the back button like anything else.
  const nav = document.createElement('nav');
  nav.id = 'bottomNav';
  nav.setAttribute('aria-label', 'App tabs');
  nav.className = 'bottom-nav';
  nav.innerHTML = `
    ${BOTTOM_TABS.map(t => `
      <a href="${t.href}" class="bottom-nav-item ${activePath === t.href ? 'active' : ''}">
        ${svgIcon(t.icon)}
        <span>${t.label}</span>
      </a>
    `).join('')}
    <a href="/more.html" class="bottom-nav-item ${isMoreActive ? 'active' : ''}" id="moreTabBtn" style="position:relative;">
      ${svgIcon(ICON_MORE)}
      <span>More</span>
    </a>
  `;
  document.body.appendChild(nav);

  getUnreadNotificationCount().then((count) => {
    if (count > 0) {
      const moreBtn = document.getElementById('moreTabBtn');
      const dot = document.createElement('span');
      dot.style.cssText = 'position:absolute; top:2px; right:22%; width:8px; height:8px; border-radius:50%; background:var(--flame-red);';
      moreBtn.appendChild(dot);
    }
  });
}


// The verse on the home screen. Two things can fill it, and the more specific
// one wins: today's verse from the chapter's Bible Studies Coordinator if they
// have posted one, otherwise the Verse of the Week an admin typed into Site
// Settings. Before this, the Coordinator could post a daily verse that nothing
// in the app ever showed.
async function renderVerseOfDay(settings) {
  const verseEl = document.getElementById('verseStrip');
  if (!verseEl) return;

  const daily = await fetchJSON('/api/daily-verse').then(r => r && r.item).catch(() => null);
  if (daily && daily.reference) {
    verseEl.textContent = daily.text
      ? `"${daily.text}": ${daily.reference}`
      : daily.reference;
    // Kept apart as well as joined: sharing this verse as an image needs the
    // two halves, and guessing them back out of one string is guesswork.
    verseEl.dataset.reference = daily.reference;
    if (daily.text) verseEl.dataset.text = daily.text;
    // The reflection is the Coordinator's own thought on it, so it is shown
    // under the verse rather than folded into the quote itself.
    const card = document.getElementById('verseOfDayCard');
    if (card && daily.reflection && !card.querySelector('.verse-reflection')) {
      const note = document.createElement('p');
      note.className = 'verse-reflection';
      note.style.cssText = 'margin:10px 0 0; font-size:0.85rem; opacity:0.85;';
      note.textContent = daily.reflection;
      verseEl.insertAdjacentElement('afterend', note);
    }
    return;
  }

  if (settings && settings.verseOfTheWeek) verseEl.textContent = settings.verseOfTheWeek;
}

const NAV_LINKS = [
  { href: '/index.html', label: 'Home' },
  { href: '/visit.html', label: 'Plan Your Visit' },
  { href: '/about.html', label: 'About' },
  { href: '/departments.html', label: 'Departments' },
  { href: '/events.html', label: 'Events' },
  { href: '/media.html', label: 'Sermons' },
  { href: '/bible.html', label: 'Bible' },
  { href: '/prayer.html', label: 'Prayer Wall' },
  { href: '/contact.html', label: 'Contact' }
];

function renderHeader(activePath, customPages, member) {
  const el = document.getElementById('site-header');
  if (!el) return;
  const custom = (customPages || []).filter(p => p.showInNav).map(p => ({
    href: `/page.html?slug=${encodeURIComponent(p.slug)}`,
    label: p.navLabel || p.title
  }));
  const allLinks = [...NAV_LINKS.slice(0, -1), ...custom, NAV_LINKS[NAV_LINKS.length - 1]];
  const links = allLinks.map(l => `<li><a href="${l.href}" class="${activePath === l.href ? 'active' : ''}">${l.label}</a></li>`).join('');
  const accountLink = member
    ? `<a href="/profile.html" class="btn btn-outline btn-sm nav-btn-account">${escapeHtml(member.name.split(' ')[0])}</a>`
    : `<a href="/login.html" class="btn btn-outline btn-sm nav-btn-account">Log In</a>`;
  el.innerHTML = `
    <nav class="nav" aria-label="Main">
      <a href="/index.html" class="nav-brand">
        <img src="/images/logo.jpg" alt="" width="40" height="40">
        <span>ACONSU</span>
      </a>
      <ul class="nav-links" id="navLinks">${links}</ul>
      <div class="nav-cta">
        <button type="button" class="theme-toggle" id="themeToggle" aria-label="Switch between light and dark">
          ${themeToggleIcon()}
        </button>
        <a href="/notifications.html" class="bell-link" id="navBellLink" aria-label="Notifications" style="position:relative; color:var(--brand); display:flex; align-items:center;">
          ${svgIcon(ICON_BELL)}
        </a>
        ${accountLink}
        <a href="/prayer.html" class="btn btn-primary btn-sm nav-btn-prayer">Prayer Request</a>
      </div>
    </nav>
  `;
  wireNotificationBell();
  wireThemeToggle();
}

// ---------- light and dark ----------
// The theme is set on <html> by an inline script in each page's <head>, before
// any of this runs, so the page never paints light and then flips. Everything
// below only has to keep that in step with what the reader clicks.
const THEME_KEY = 'aconsu.theme';

// What the reader chose, or '' for "whatever this device prefers". Storage can
// throw in a private window, so it is never allowed to take the page down.
function storedTheme() {
  try { return localStorage.getItem(THEME_KEY) || ''; } catch (e) { return ''; }
}

function systemPrefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function currentTheme() {
  return document.documentElement.getAttribute('data-theme')
    || storedTheme()
    || (systemPrefersDark() ? 'dark' : 'light');
}

// The icon shows what you would GET, not what you are on: a moon while you are
// in the light, because that is the thing the button does.
function themeToggleIcon() {
  const dark = currentTheme() === 'dark';
  return dark
    ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* private window */ }
  const btn = document.getElementById('themeToggle');
  if (btn) {
    btn.innerHTML = themeToggleIcon();
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  }
}

function wireThemeToggle() {
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  if (btn.dataset.wired) return;
  btn.dataset.wired = '1';
  // The staff portals carry the button in static markup, so it arrives empty.
  if (!btn.querySelector('svg')) btn.innerHTML = themeToggleIcon();
  btn.setAttribute('aria-label', currentTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  btn.addEventListener('click', () => {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });

  // Until someone chooses for themselves, follow the device. Once they have
  // chosen, their choice stands - changing the phone's theme at dusk should not
  // overrule someone who deliberately picked the other one.
  if (!storedTheme() && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = (e) => {
      if (storedTheme()) return;
      document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light');
      btn.innerHTML = themeToggleIcon();
    };
    if (mq.addEventListener) mq.addEventListener('change', follow);
    else if (mq.addListener) mq.addListener(follow);
  }
}

// ---------- in-app notifications ----------
// The bell stays a real link to /notifications.html - it works with no script,
// it can be opened in a new tab, and it is still where the full history lives.
// The click is only intercepted to show the last few in place, because reading
// one notice should not cost you the page you were on.
function wireNotificationBell() {
  const bell = document.getElementById('navBellLink');
  if (!bell) return;

  getUnreadNotificationCount().then((count) => {
    bell.querySelector('.notif-count')?.remove();
    if (count <= 0) return;
    const badge = document.createElement('span');
    badge.className = 'notif-count';
    badge.textContent = count > 9 ? '9+' : String(count);
    badge.setAttribute('aria-label', `${count} unread`);
    bell.appendChild(badge);
  });

  bell.addEventListener('click', (e) => {
    // Let a modified click do what the person plainly meant by it.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    toggleNotificationPanel(bell);
  });
}

function closeNotificationPanel() {
  document.getElementById('notifPanel')?.remove();
  document.removeEventListener('keydown', notifEscHandler);
}

function notifEscHandler(e) {
  if (e.key === 'Escape') closeNotificationPanel();
}

async function toggleNotificationPanel(bell) {
  if (document.getElementById('notifPanel')) return closeNotificationPanel();

  const panel = document.createElement('div');
  panel.id = 'notifPanel';
  panel.className = 'notif-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Notifications');
  panel.innerHTML = `
    <div class="notif-panel-head">
      <strong>Notifications</strong>
      <a href="/notifications.html">See all</a>
    </div>
    <div class="notif-panel-body"><p class="notif-empty">Loading\u2026</p></div>
  `;
  document.body.appendChild(panel);
  document.addEventListener('keydown', notifEscHandler);

  // Anything outside closes it - including the bell, which toggles.
  setTimeout(() => {
    document.addEventListener('click', function away(e) {
      if (panel.contains(e.target) || bell.contains(e.target)) return;
      closeNotificationPanel();
      document.removeEventListener('click', away);
    });
  }, 0);

  const body = panel.querySelector('.notif-panel-body');
  let items = [];
  try {
    items = await fetchNotificationsShared();
  } catch (err) {
    body.innerHTML = '<p class="notif-empty">Could not load notifications right now.</p>';
    return;
  }
  if (!items.length) {
    body.innerHTML = '<p class="notif-empty">Nothing yet. You are all caught up.</p>';
  } else {
    const lastSeen = (() => {
      try { return localStorage.getItem('aconsu_last_seen_notif') || ''; } catch (e) { return ''; }
    })();
    body.innerHTML = items.slice(0, 8).map((n) => `
      <a class="notif-row ${n.createdAt > lastSeen ? 'unread' : ''}" href="${escapeHtml(n.url || '/notifications.html')}">
        <span class="notif-row-title">${escapeHtml(n.title || 'Notice')}</span>
        <span class="notif-row-body">${escapeHtml(n.body || '')}</span>
        <span class="notif-row-when">${timeAgo(n.createdAt)}</span>
      </a>
    `).join('');
  }

  // Marked seen on opening, not on visiting the full page - opening the panel
  // IS having seen them, and the badge should agree with what you just read.
  markNotificationsSeen();
  bell.querySelector('.notif-count')?.remove();
}

// Short, and tolerant of a clock that disagrees with the server's. A phone
// running fast makes the difference negative; every branch below already falls
// through to 'just now' in that case, and the clamp keeps it that way if the
// order of those branches ever changes.
function timeAgo(iso) {
  const then = new Date(iso).getTime();
  if (!then) return '';
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (secs < 60) return 'just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// ---------- the side rail (wide screens) ----------
// The same links the top bar and the bottom tabs already carry, laid out as a
// rail. Grouped, because a flat list of fourteen is a list you scan rather than
// a place you know your way around.
//
// It is built here rather than written into each page for the same reason the
// header is: there are twenty-one pages, and a link added in one place should
// not need finding in twenty-one others.
const SIDE_NAV_GROUPS = [
  {
    title: '',
    links: [
      { href: '/index.html', label: 'Home', icon: ICON_HOME },
      // The first thing a newcomer looks for: when, where, what to expect.
      { href: '/visit.html', label: 'Plan Your Visit', icon: ICON_PIN }
    ]
  },
  {
    title: 'Gather',
    links: [
      { href: '/content.html?kind=live_service', label: 'Live Service', icon: ICON_VIDEO },
      { href: '/media.html', label: 'Sermons', icon: ICON_HEADPHONES },
      { href: '/events.html', label: 'Events', icon: ICON_EVENTS }
    ]
  },
  {
    title: 'Grow',
    links: [
      { href: '/bible.html', label: 'Bible', icon: ICON_BIBLE },
      { href: '/bible-study.html', label: 'Bible Study', icon: ICON_BOOK },
      { href: '/prayer.html', label: 'Prayer Wall', icon: ICON_PRAYER }
    ]
  },
  {
    title: 'Belong',
    links: [
      { href: '/departments.html', label: 'Departments', icon: ICON_USERS },
      { href: '/groups.html', label: 'Groups', icon: ICON_USERS },
      { href: '/chat.html', label: 'Community Chat', icon: ICON_CHAT },
      { href: '/alumni.html', label: 'Alumni Connect', icon: ICON_USERS }
    ]
  },
  {
    title: 'Support',
    links: [
      { href: '/give.html', label: 'Giving', icon: ICON_GIVE },
      { href: '/welfare.html', label: 'Welfare', icon: ICON_GIVE },
      { href: '/notifications.html', label: 'Notifications', icon: ICON_BELL },
      { href: '/about.html', label: 'About', icon: ICON_INFO },
      { href: '/contact.html', label: 'Contact', icon: ICON_MAIL }
    ]
  }
];

function renderSideNav(activePath, customPages, member) {
  document.getElementById('sideNav')?.remove();

  // A page the chapter added itself is as much part of the app as a built-in
  // one, so it sits in the rail rather than being reachable only from a menu.
  const custom = (customPages || []).filter(p => p.showInNav).map(p => ({
    href: `/page.html?slug=${encodeURIComponent(p.slug)}`,
    label: p.navLabel || p.title,
    icon: ICON_BOOK
  }));
  const groups = custom.length
    ? [...SIDE_NAV_GROUPS, { title: 'More from your chapter', links: custom }]
    : SIDE_NAV_GROUPS;

  const item = (l) => `
    <a href="${l.href}" class="side-nav-item ${activePath === l.href ? 'active' : ''}">
      ${svgIcon(l.icon)}<span>${escapeHtml(l.label)}</span>
    </a>`;

  const account = member
    ? `<a href="/profile.html" class="side-nav-me">
         <span class="side-nav-avatar">${escapeHtml((member.name || '?').trim().charAt(0).toUpperCase())}</span>
         <span class="side-nav-me-text">
           <strong>${escapeHtml(member.name || 'My profile')}</strong>
           <small>View profile</small>
         </span>
       </a>`
    : `<a href="/login.html" class="btn btn-primary btn-sm btn-block">Log In</a>`;

  const rail = document.createElement('aside');
  rail.id = 'sideNav';
  rail.className = 'side-nav';
  rail.innerHTML = `
    <a href="/index.html" class="side-nav-brand">
      <img src="/images/logo.jpg" alt=""><span>ACONSU</span>
    </a>
    <nav class="side-nav-scroll" aria-label="App sections">
      ${groups.map(g => `
        ${g.title ? `<p class="side-nav-title">${escapeHtml(g.title)}</p>` : ''}
        ${g.links.map(item).join('')}
      `).join('')}
    </nav>
    <div class="side-nav-foot">${account}</div>
  `;
  document.body.appendChild(rail);
  // The markup says which pages get the rail so the gap is right on the first
  // paint rather than after a fetch. Setting it here too means a page that
  // starts rendering the rail can never be left without the room for it.
  document.body.classList.add('has-side-rail');
}

function renderFooter(settings) {
  const el = document.getElementById('site-footer');
  if (!el) return;
  const s = settings || {};
  el.innerHTML = `
    <div class="container">
      <div class="footer-grid">
        <div>
          <p class="footer-title">ACONSU</p>
          <p style="color:rgba(255,255,255,0.86); font-size:0.95rem;">${escapeHtml(s.fullName || "The Apostles' Continuation Students Union")}</p>
          <div class="social-row">${socialLinksHtml(s)}</div>
        </div>
        <div>
          <p class="footer-title">Explore</p>
          <a href="/departments.html">Departments</a>
          <a href="/events.html">Events</a>
          <a href="/media.html">Sermons &amp; Media</a>
          <a href="/prayer.html">Prayer Wall</a>
        </div>
        <div>
          <p class="footer-title">Get Involved</p>
          <a href="/visit.html">Plan your visit</a>
          <a href="/departments.html">Join a Department</a>
          <a href="/alumni.html">Alumni Connect</a>
          <a href="/prayer.html">Submit a Prayer Request</a>
          <a href="/contact.html">Contact Us</a>
        </div>
        <div>
          <p class="footer-title">Legal</p>
          <a href="/privacy.html">Privacy policy</a>
          <a href="/terms.html">Terms of use</a>
          <a href="/cookies.html">Cookies and storage</a>
          <a href="/refunds.html">Giving and refunds</a>
        </div>
        <div>
          <p class="footer-title">Reach Us</p>
          ${(() => {
            // Where we meet: a link to the chapter's map when it has one, since a
            // place is more use found than read. Nothing at all when not set.
            const where = s.address || s.meetingPlace || '';
            const map = safeMapUrl(s.mapUrl);
            if (map) return `<a href="${escapeHtml(map)}" target="_blank" rel="noopener noreferrer">${escapeHtml(where || 'Find us on the map')}</a>`;
            return where ? `<span style="display:block; padding:6px 0; color:rgba(255,255,255,0.86); font-size:0.95rem;">${escapeHtml(where)}</span>` : '';
          })()}
          ${s.email ? `<a href="mailto:${s.email}">${escapeHtml(s.email)}</a>` : ''}
          ${s.phone ? `<a href="tel:${s.phone}">${escapeHtml(s.phone)}</a>` : ''}
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; ${new Date().getFullYear()} ACONSU. All Rights Reserved.</span>
      </div>
      <div style="text-align:center; padding-top:10px; font-size:0.85rem; color:rgba(255,255,255,0.74);">Powered by HasTech Solutions</div>
    </div>
  `;
}

const PHOTO_FREE_PAGES = ['/photo.html', '/privacy.html', '/terms.html', '/cookies.html'];

async function initLayout(activePath) {
  // Arrived straight after deleting their account (my-data.js): say it is done.
  if (/[?&]deleted=1(&|$)/.test(location.search)) {
    showToast('Your account has been deleted.', 'success');
    history.replaceState(null, '', location.pathname);
  }
  // Who is signed in comes first. It used to come second, after the chapter
  // chooser, so the moment a second chapter existed every member opening the app
  // on a new phone was asked "Choose your ACONSU chapter" before anything
  // drew, and then had their answer overruled by their own account.
  let member = null;
  try {
    const authRes = await fetchJSON('/api/auth/me');
    member = authRes.member;
    // Signed up but no photo yet: that comes first (photo.html). The pages
    // they may need on the way (the photo step itself, the Terms and the
    // privacy pages) are let through.
    if (member && member.needsPhoto && !PHOTO_FREE_PAGES.includes(location.pathname)) {
      location.replace(`/photo.html?next=${encodeURIComponent(location.pathname + location.search)}`);
      return new Promise(() => {});
    }
    if (member) {
      dailyCheckin();
      // A signed-in member's own chapter is authoritative - keeps this
      // browser in step even if it last browsed anonymously as another
      // chapter (a shared/public computer, a link from a friend, etc.).
      if (member.chapterId && member.chapterId !== getSelectedChapterId()) {
        setSelectedChapterId(member.chapterId);
      }
    }
  } catch (e) { /* nav still works without auth state */ }
  // Only a visitor who is not signed in, or whose account has no chapter, is asked.
  await ensureChapterSelected();
  let customPages = [];
  try {
    customPages = await fetchJSON('/api/pages');
  } catch (e) { /* nav still works without custom pages */ }
  renderHeader(activePath, customPages, member);
  renderBottomNav(activePath, customPages, member);
  renderSideNav(activePath, customPages, member);
  try {
    const settings = await fetchJSON('/api/settings');
    if (window.ACONSU_BRAND) window.ACONSU_BRAND.fromSettings(settings);
    // The Christmas look (lib/season.js): the stylesheet does the rest.
    if (settings.season) document.documentElement.dataset.season = settings.season;
    else delete document.documentElement.dataset.season;
    renderFooter(settings);
    applyHeroArtwork(settings);
    await renderVerseOfDay(settings);
    return settings;
  } catch (e) {
    renderFooter({});
    return {};
  }
}

// ---------- hero artwork ----------
// Each page's built-in scene is drawn by CSS from the data-art on its own
// hero, so it is already on screen before this runs and before any request
// returns. This only adds the picture a chapter has uploaded for that page,
// when it has uploaded one.
function applyHeroArtwork(settings) {
  const hero = document.querySelector('.hero[data-hero-page]');
  if (!hero || hero.querySelector('.hero-art')) return;
  const own = ((settings && settings.heroArt) || {})[hero.dataset.heroPage];
  if (!own || !own.fileId) return;

  const url = `/api/files/${encodeURIComponent(own.fileId)}`;
  const layer = document.createElement('div');
  layer.className = 'hero-art';

  // Nothing is shown until the picture has actually decoded. A slow file leaves
  // the scene where it is, and a missing one leaves it there for good - better
  // than a blank rectangle, and much better than dark text on a dark image
  // because the tone was flipped before the veil under it existed.
  const probe = new Image();
  probe.onload = async () => {
    layer.style.backgroundImage = `url('${url}')`;
    hero.dataset.artTone = own.tone === 'dark' ? 'dark' : 'light';
    // The words over it take the colour the chapter chose, or whichever reads
    // best on this picture, before the picture is shown.
    await applyHeroLook(hero, url, own);
    hero.prepend(layer);
    requestAnimationFrame(() => layer.classList.add('is-loaded'));
  };
  probe.src = url;
}

// The colour of the words over a header picture, and the veil that keeps them
// readable (public/js/hero-tone.js). `look` is { textColor, veil }: either may be
// blank, which means "work it out from the picture".
let heroToneLoading = null;
function loadHeroTone() {
  if (window.HeroTone) return Promise.resolve();
  if (!heroToneLoading) {
    heroToneLoading = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/js/hero-tone.js';
      s.onload = resolve;
      s.onerror = resolve;
      document.head.appendChild(s);
    });
  }
  return heroToneLoading;
}
async function applyHeroLook(hero, url, look) {
  try {
    await loadHeroTone();
    if (!window.HeroTone) return;
    const luma = await window.HeroTone.measure(url);
    const chosen = look || {};
    window.HeroTone.apply(hero, window.HeroTone.plan({ luma, textColor: chosen.textColor, veil: chosen.veil }));
  } catch (e) { /* the page keeps its plain header */ }
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- countdown ----------
function startCountdown(targetDate, targetTime, elId) {
  const el = document.getElementById(elId);
  if (!el || !targetDate) return;
  const target = new Date(`${targetDate}T${targetTime || '00:00'}:00`);

  function tick() {
    const now = new Date();
    let diff = target - now;
    if (diff <= 0) {
      el.innerHTML = '<div class="countdown-caption">We are live now. See you inside!</div>';
      clearInterval(timer);
      return;
    }
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const mins = Math.floor((diff / (1000 * 60)) % 60);
    const secs = Math.floor((diff / 1000) % 60);
    el.querySelector('[data-d]').textContent = String(days).padStart(2, '0');
    el.querySelector('[data-h]').textContent = String(hours).padStart(2, '0');
    el.querySelector('[data-m]').textContent = String(mins).padStart(2, '0');
    el.querySelector('[data-s]').textContent = String(secs).padStart(2, '0');
  }
  tick();
  const timer = setInterval(tick, 1000);
}

function nextUpcomingEvent(events) {
  const now = new Date();
  const upcoming = events
    .filter(e => new Date(`${e.date}T${e.time || '00:00'}:00`) >= now)
    .sort((a, b) => new Date(`${a.date}T${a.time}:00`) - new Date(`${b.date}T${b.time}:00`));
  return upcoming[0] || null;
}

// ---------- PWA: service worker + install prompt ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* offline support just won't be available */ });
  });
}

window.addEventListener('load', maybeOfferIosInstall);

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  showInstallBanner();
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const banner = document.getElementById('installBanner');
  if (banner) banner.remove();
});

// Safari never fires `beforeinstallprompt` - there is no programmatic install on
// iOS at all. Since we are not shipping through the App Store, Add to Home Screen
// is the *only* way an iPhone member can get the app, and Apple surfaces it
// nowhere obvious. Without this, every iOS visitor stays on a browser tab
// forever and never sees a home-screen icon or a full-screen app.
function isIosSafari() {
  const ua = navigator.userAgent || '';
  // iPadOS 13+ reports itself as a Mac; the touch-point count is what gives it away.
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isIos = /iPad|iPhone|iPod/.test(ua) || isIpadOs;
  if (!isIos) return false;
  // Chrome, Firefox and Edge on iOS cannot install to the home screen at all,
  // so pointing their users at a Share menu that lacks the option is worse than
  // saying nothing. Only Safari proper gets the prompt.
  return !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

function isStandalone() {
  return window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
}

function showIosInstallSheet() {
  if (document.getElementById('iosInstallSheet')) return;
  if (localStorage.getItem('aconsu_install_dismissed') === '1') return;

  const sheet = document.createElement('div');
  sheet.id = 'iosInstallSheet';
  sheet.innerHTML = `
    <div style="display:flex; align-items:center; gap:12px; margin-bottom:14px;">
      <img src="/icons/icon-72.png" alt="" style="width:44px; height:44px; border-radius:12px; flex-shrink:0;">
      <div>
        <strong style="display:block; font-size:0.95rem;">Add ACONSU to your Home Screen</strong>
        <span style="font-size:0.78rem; opacity:0.8;">Opens full screen and works offline</span>
      </div>
      <button id="iosInstallDismiss" aria-label="Dismiss" style="margin-left:auto; background:none; color:#fff; border:none; font-size:1.4rem; line-height:1; cursor:pointer; opacity:0.75; flex-shrink:0;">&times;</button>
    </div>
    <ol style="margin:0; padding-left:20px; font-size:0.85rem; line-height:1.85; opacity:0.92;">
      <li>Tap the <strong>Share</strong> button <span aria-hidden="true">&#x2191;</span> at the bottom of Safari</li>
      <li>Scroll down and tap <strong>Add to Home Screen</strong></li>
      <li>Tap <strong>Add</strong></li>
    </ol>
  `;
  sheet.style.cssText = 'position:fixed; left:16px; right:16px; bottom:16px; z-index:390; background:var(--brand-rich); color:#fff; border-radius:16px; padding:16px 18px; box-shadow:0 16px 40px rgba(0,0,0,0.32); max-width:420px; margin:0 auto; font-family:Manrope,sans-serif;';
  document.body.appendChild(sheet);

  document.getElementById('iosInstallDismiss').addEventListener('click', () => {
    try { localStorage.setItem('aconsu_install_dismissed', '1'); } catch (e) { /* private mode */ }
    sheet.remove();
  });
}

// Don't ambush a first-time visitor with this before they know what the app is.
// Show it once they've come back, or once they've been reading for a while.
function maybeOfferIosInstall() {
  if (!isIosSafari() || isStandalone()) return;
  let visits = 0;
  try {
    visits = parseInt(localStorage.getItem('aconsu_visits') || '0', 10) + 1;
    localStorage.setItem('aconsu_visits', String(visits));
  } catch (e) { return; } // no storage means no way to stop nagging, so don't start
  if (visits >= 2) setTimeout(showIosInstallSheet, 2500);
}

function showInstallBanner() {
  if (document.getElementById('installBanner')) return;
  if (localStorage.getItem('aconsu_install_dismissed') === '1') return;
  if (isStandalone()) return;
  const banner = document.createElement('div');
  banner.id = 'installBanner';
  banner.innerHTML = `
    <div style="display:flex; align-items:center; gap:12px;">
      <img src="/icons/icon-72.png" alt="" style="width:38px; height:38px; border-radius:10px;">
      <div>
        <strong style="display:block; font-size:0.9rem;">Install the ACONSU App</strong>
        <span style="font-size:0.78rem; opacity:0.85;">Quick access, works offline</span>
      </div>
    </div>
    <div style="display:flex; gap:8px; flex-shrink:0;">
      <button id="installBtn" style="background:#fff; color:var(--brand-rich); border:none; padding:8px 16px; border-radius:6px; font-weight:700; font-size:0.85rem; cursor:pointer;">Install</button>
      <button id="dismissInstallBtn" style="background:none; color:#fff; border:none; font-size:1.2rem; cursor:pointer; opacity:0.8;">&times;</button>
    </div>
  `;
  banner.style.cssText = 'position:fixed; left:16px; right:16px; bottom:16px; z-index:390; background:var(--brand-rich); color:#fff; border-radius:14px; padding:14px 16px; display:flex; align-items:center; justify-content:space-between; gap:12px; box-shadow:0 16px 40px rgba(0,0,0,0.28); max-width:480px; margin:0 auto; font-family:Manrope,sans-serif;';
  document.body.appendChild(banner);

  document.getElementById('installBtn').addEventListener('click', async () => {
    banner.remove();
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
  });
  document.getElementById('dismissInstallBtn').addEventListener('click', () => {
    localStorage.setItem('aconsu_install_dismissed', '1');
    banner.remove();
  });
}

// ---------- toast notifications ----------
function ensureToastHost() {
  let host = document.getElementById('toastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastHost';
    host.style.cssText = 'position:fixed; bottom:20px; right:20px; z-index:400; display:flex; flex-direction:column; gap:10px; max-width:320px;';
    document.body.appendChild(host);
  }
  return host;
}
function showToast(message, type) {
  const host = ensureToastHost();
  const toast = document.createElement('div');
  const bg = type === 'error' ? '#A93226' : type === 'success' ? 'var(--ok-ink)' : 'var(--brand-rich)';
  toast.textContent = message;
  toast.style.cssText = `background:${bg}; color:#fff; padding:14px 18px; border-radius:10px; font-family:var(--font-body); font-weight:600; font-size:0.9rem; box-shadow:0 12px 28px rgba(0,0,0,0.2); opacity:0; transform:translateY(12px); transition:opacity 0.25s ease, transform 0.25s ease;`;
  host.appendChild(toast);
  requestAnimationFrame(() => { toast.style.opacity = '1'; toast.style.transform = 'translateY(0)'; });
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(12px)';
    setTimeout(() => toast.remove(), 300);
  }, 3600);
}

// ---------- scroll-reveal for cards/sections ----------
// Content is simply there when the page is; nothing is hidden until it scrolls into view.
function initScrollReveal() { /* intentionally empty */ }

// Grey blocks where a list is still loading, so the page does not jump when it arrives.
function skeletonHtml() {
  return '<div class="skeleton-stack" role="status" aria-label="Loading"><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div><div class="skeleton skeleton-row"></div></div>';
}

// A table wider than the screen scrolls sideways. A keyboard user can only
// scroll it if it can take focus, so every scrolling table wrapper gets that, and
// a name a screen reader can announce. Done once for tables that exist and again
// for any a script draws later.
(function () {
  function mark(root) {
    (root.querySelectorAll ? root.querySelectorAll('.table-wrap:not([tabindex])') : []).forEach((el) => {
      el.setAttribute('tabindex', '0');
    });
  }
  function start() {
    mark(document);
    new MutationObserver((list) => { list.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) mark(n); })); })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

// ---------- floating decorative images ----------
// Floating decorative pictures were removed; kept so older callers do not break.
function renderFloatingImages() { /* intentionally empty */ }

// ---------- mobile haptic feedback & share ----------
function triggerHaptic(duration = 10) {
  try {
    if ('vibrate' in navigator) navigator.vibrate(duration);
  } catch (e) { /* ignore if unsupported */ }
}

async function shareContent({ title, text, url }) {
  const shareUrl = url || window.location.href;
  const shareData = {
    title: title || document.title,
    text: text || '',
    url: shareUrl
  };
  triggerHaptic(12);
  if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
    try {
      await navigator.share(shareData);
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') showToast('Could not share content', 'error');
      return false;
    }
  }
  // Fallback: Copy link to clipboard
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Link copied to clipboard!', 'success');
      return true;
    }
  } catch (err) { /* clipboard failure */ }
  showToast('Sharing is not supported on this browser', 'error');
  return false;
}

// ---------- sharing a verse as a card ----------
// One path for both places a verse can be shared from, so the picker, the
// share sheet and the download fallback exist once.
const VERSE_STYLE_PREF = 'aconsu.verseCardStyle';

function rememberedVerseStyle() {
  try { return localStorage.getItem(VERSE_STYLE_PREF) || ''; } catch (e) { return ''; }
}

async function pickVerseCardStyle() {
  let styles = [];
  let fallback = 'brand';
  try {
    const data = await fetchJSON('/api/verse-styles');
    styles = data.styles || [];
    fallback = data.defaultStyle || fallback;
  } catch (e) {
    return rememberedVerseStyle() || fallback; // offline: use whatever they chose last
  }
  if (!styles.length) return fallback;

  const chosen = rememberedVerseStyle();
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.style.cssText = 'position:fixed; inset:0; background:rgba(var(--brand-ink-rgb), 0.58); z-index:9999; display:flex; align-items:flex-end; justify-content:center; padding:0;';
    backdrop.innerHTML = `
      <div role="dialog" aria-label="Choose a background" style="background:var(--surface); color:var(--ink); width:100%; max-width:480px; border-radius:18px 18px 0 0; padding:20px 20px calc(20px + env(safe-area-inset-bottom,0px)); font-family:var(--font-body);">
        <h3 style="margin:0 0 4px; font-family:'Fraunces',serif; font-size:1.15rem; color:var(--brand-strong);">Choose a background</h3>
        <p style="margin:0 0 16px; font-size:0.85rem; color:var(--ink-faint);">Your choice is remembered for next time.</p>
        <div id="verseStyleGrid" style="display:grid; grid-template-columns:repeat(3,1fr); gap:10px;"></div>
        <button type="button" id="verseStyleCancel" class="btn btn-outline btn-sm" style="width:100%; margin-top:16px;">Cancel</button>
      </div>
    `;
    document.body.appendChild(backdrop);

    const grid = backdrop.querySelector('#verseStyleGrid');
    styles.forEach((style) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isChosen = style.value === chosen;
      btn.style.cssText = `border:2px solid ${isChosen ? 'var(--brand-deep)' : 'transparent'}; background:none; padding:0; cursor:pointer; border-radius:12px; overflow:hidden; display:block;`;
      const chip = document.createElement('span');
      chip.style.cssText = `display:block; height:74px; border-radius:9px; background:${style.swatch || 'var(--brand-deep)'};`;
      const name = document.createElement('span');
      name.style.cssText = 'display:block; font-size:0.72rem; font-weight:700; color:var(--brand-strong); padding:6px 2px 4px; text-align:center;';
      name.textContent = style.label;
      btn.append(chip, name);
      btn.addEventListener('click', () => {
        try { localStorage.setItem(VERSE_STYLE_PREF, style.value); } catch (e) { /* private mode */ }
        backdrop.remove();
        resolve(style.value);
      });
      grid.appendChild(btn);
    });

    const close = () => { backdrop.remove(); resolve(''); };
    backdrop.querySelector('#verseStyleCancel').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  });
}

// Share sheets take a file where they can, which is how a verse card ends up
// in a WhatsApp status rather than a downloads folder. Everything else falls
// back to a plain download.
async function shareVerseCard({ text, reference, filename }) {
  const style = await pickVerseCardStyle();
  if (!style) return false; // they backed out of the picker

  const params = new URLSearchParams({ verse: text || '', style });
  if (reference) params.set('reference', reference);
  const url = `/api/verse-image?${params.toString()}`;
  const name = `${(filename || reference || 'verse').replace(/[\s:]+/g, '_')}.png`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('image failed');
    const blob = await res.blob();
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: reference || 'Verse of the Day' });
      return true;
    }
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = name;
    a.click();
    URL.revokeObjectURL(objectUrl);
    showToast('Verse image saved.', 'success');
    return true;
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
    showToast('Could not make the verse image.', 'error');
    return false;
  }
}

// ---------- offline / online network connectivity banner ----------
window.addEventListener('offline', () => {
  showToast('You are currently offline. Viewing cached content.', 'error');
});
window.addEventListener('online', () => {
  showToast('Back online! Connection restored.', 'success');
});


// The staff portals and the admin pages build their own top bar rather than
// going through renderHeader, so the switch has to be picked up here too.
document.addEventListener('DOMContentLoaded', wireThemeToggle);


// ---------- show / hide for every password box ----------
// A password typed on a phone is easy to get wrong, and a wrong one means a leader
// locked out on a Sunday. Every password field, on every page, gets an eye
// button that shows or hides it. It is added here rather than page by page so that no sign-in form, now
// or later, can be left without one: pages that build their forms after they load
// (the portals' modals) are picked up as they appear.
//
// The password goes back to hidden when the form is sent and whenever the page is
// put in the background, so one that was shown to check a typing mistake is not
// left on a screen somebody walks past.
(function () {
  const marked = new WeakSet();

  // An open eye offers to show the password; a crossed-out eye offers to hide it.
  // The picture is decoration: what the button does is in its label, which a
  // screen reader reads and a mouse shows as a tooltip.
  const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';

  function setShown(input, button, shown) {
    input.type = shown ? 'text' : 'password';
    button.innerHTML = shown ? EYE_OFF : EYE;
    const label = shown ? 'Hide password' : 'Show password';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('data-shown', shown ? 'true' : 'false');
  }

  function enhance(input) {
    if (marked.has(input) || !input.parentNode) return;
    marked.add(input);
    const wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pw-toggle';
    wrap.appendChild(button);
    setShown(input, button, false);
    button.addEventListener('click', () => setShown(input, button, input.type === 'password'));
    input.dataset.pwToggle = 'on';
    if (input.form && !input.form.dataset.pwHide) {
      input.form.dataset.pwHide = 'on';
      input.form.addEventListener('submit', () => hideAll(input.form));
    }
  }

  function hideAll(root) {
    (root || document).querySelectorAll('.pw-wrap').forEach(wrap => {
      const input = wrap.querySelector('input');
      const button = wrap.querySelector('.pw-toggle');
      if (input && button && input.type === 'text') setShown(input, button, false);
    });
  }

  function scan() {
    document.querySelectorAll('input[type="password"]:not([data-pw-toggle])').forEach(enhance);
  }

  function start() {
    scan();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; scan(); });
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideAll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// ---------- maps: where to find a place ----------
// A chapter's meeting place, an event, a department or a group can carry a map
// link (usually the Share link from Google Maps). Wherever the place is named it
// gets two things:
//   "Open in Maps": the link as the chapter gave it. On a phone it opens the
//   maps app, which is where directions are.
//   "Show the map here": the map inside the page. It loads only when asked for,
//   because the map comes from Google (which then sees the visit) and is heavy
//   on a phone's data. Nothing goes to Google until the button is pressed.
// The server has already checked the link and worked out the spot (lib/maps.js);
// it is checked again here, so a page never links or frames anything else.
const MAP_HOST = /^(maps\.app\.goo\.gl|goo\.gl|maps\.google\.[a-z.]{2,8}|(www\.)?google\.[a-z.]{2,8}|maps\.apple\.com|(www\.)?openstreetmap\.org|osm\.org)$/i;
function safeMapUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && MAP_HOST.test(u.hostname) ? u.toString() : '';
  } catch (e) { return ''; }
}

// What goes in the frame: Google's own embed link when the chapter pasted one,
// otherwise the spot (or the place's name) on Google's map.
function mapEmbedSrc(place, fallbackQuery) {
  const p = place || {};
  if (p.embed && /^https:\/\/(www|maps)\.google\.com\/maps\/embed\?/.test(p.embed)) return p.embed;
  const at = (Number.isFinite(p.lat) && Number.isFinite(p.lng)) ? `${p.lat},${p.lng}`
    : (p.query || fallbackQuery || '').trim();
  return at ? `https://www.google.com/maps?q=${encodeURIComponent(at)}&z=17&output=embed` : '';
}

// The buttons for one place, or '' when there is nothing to show. `fallbackQuery`
// (the place's name and address) is used only for a chapter's own meeting place,
// which has an address to search for; a bare room name for an event could
// find the wrong building.
let mapBlockCount = 0;
function mapBlockHtml({ url, place, label, fallbackQuery }) {
  const link = safeMapUrl(url)
    || (fallbackQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackQuery)}` : '');
  if (!link) return '';
  const src = mapEmbedSrc(place, fallbackQuery);
  const id = `mapFrame${++mapBlockCount}`;
  const name = label || 'the place';
  return `
    <div class="map-block">
      <div class="map-actions">
        <a class="btn btn-outline" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${svgIcon(ICON_PIN)}<span>Open in Maps</span></a>
        ${src ? `<button type="button" class="btn btn-outline" data-map-src="${escapeHtml(src)}" data-map-title="${escapeHtml(`Map showing ${name}`)}" aria-expanded="false" aria-controls="${id}">Show the map here</button>` : ''}
      </div>
      ${src ? `<div class="map-frame" id="${id}" hidden></div>` : ''}
    </div>`;
}

// The box for a map link, next to every place a location is typed. Plain text
// rather than type="url", so a pasted "Embed a map" snippet is accepted too;
// the server checks it either way.
function mapLinkFieldHtml(id, value, label) {
  return `<div class="field"><label for="${id}">${escapeHtml(label || 'Map link (optional)')}</label>
    <input type="text" id="${id}" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(value || '')}" placeholder="https://maps.app.goo.gl/..." aria-describedby="${id}Hint">
    <small class="hint" id="${id}Hint">In Google Maps, find the place, press Share, then Copy link, and paste it here. People can then open it in their maps app or see the map in the app.</small></div>`;
}

document.addEventListener('click', (e) => {
  const button = e.target.closest && e.target.closest('[data-map-src]');
  if (!button) return;
  const frame = document.getElementById(button.getAttribute('aria-controls'));
  if (!frame) return;
  const open = button.getAttribute('aria-expanded') !== 'true';
  if (open && !frame.querySelector('iframe')) {
    const iframe = document.createElement('iframe');
    iframe.src = button.dataset.mapSrc;
    iframe.title = button.dataset.mapTitle || 'Map';
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allowFullscreen = true;
    const note = document.createElement('p');
    note.className = 'map-note';
    note.textContent = 'Map from Google Maps, shown because you asked for it.';
    frame.append(iframe, note);
  }
  frame.hidden = !open;
  button.setAttribute('aria-expanded', open ? 'true' : 'false');
  button.textContent = open ? 'Hide the map' : 'Show the map here';
});

// A button that goes to another page (data-href), where a link would not fit
// the menu it sits in. In place of an onclick written into the page, which
// the browser refuses (lib/securityHeaders.js).
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button[data-href]');
  if (b && /^\/[^/]/.test(b.dataset.href)) location.href = b.dataset.href;
});

// On a phone a wide table in a leader's portal or the admin becomes a stack of
// cards (style.css, .stack-table): each value is shown beside its column's
// name, which is copied onto the cells here as tables are drawn, so no table
// has to be written twice. Three columns or fewer fit a phone as they are;
// some tables keep a phone layout of their own (card-table, hp-table,
// bk-sundays) or need their columns side by side (imp-preview, or any table
// marked data-keep-table).
(function stackWideTables() {
  const KEEP = '.card-table, .hp-table, .bk-sundays, .imp-preview, [data-keep-table]';
  const width = (row) => [...row.cells].reduce((sum, cell) => sum + (cell.colSpan || 1), 0);
  const label = (table) => {
    if (table.matches(KEEP)) return;
    let names;
    if (table.tHead && table.tHead.rows.length) {
      names = [...table.tHead.rows[0].cells].flatMap((th) => Array(th.colSpan || 1).fill(th.textContent.trim()));
    } else {
      // No headings: each value on its own line, with no name to put beside it.
      const row = [...(table.tBodies[0] ? table.tBodies[0].rows : [])].find((r) => !(r.cells.length === 1 && r.cells[0].colSpan > 1));
      names = row ? Array(width(row)).fill('') : [];
    }
    if (names.length < 4) return;
    table.classList.add('stack-table');
    [...table.tBodies].forEach((body) => [...body.rows].forEach((row) => {
      let col = 0;
      [...row.cells].forEach((cell) => {
        if (!cell.hasAttribute('data-label')) cell.setAttribute('data-label', cell.colSpan > 1 ? '' : (names[col] || ''));
        col += cell.colSpan || 1;
      });
    }));
  };
  let queued = false;
  const run = () => { queued = false; document.querySelectorAll('.portal-main table, .admin-main table, .modal table').forEach(label); };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true });
  queue();
})();

// Opened from "Your office" on a member's profile (/finance.html?as=fin.knust):
// the office username is filled in and the password asked for, which stays
// theirs to type. Only a plain username is taken from the address.
function prefillOfficeLogin(usernameId, passwordId) {
  let as = '';
  try { as = new URLSearchParams(location.search).get('as') || ''; } catch (e) { as = ''; }
  if (!/^[A-Za-z0-9._@-]{2,80}$/.test(as)) return;
  const user = document.getElementById(usernameId);
  const pass = document.getElementById(passwordId);
  if (!user || user.value) return;
  user.value = as;
  if (pass) pass.focus();
}

// ---------- shorter page descriptions ----------
// Each screen of the portals and the admin opens with a paragraph saying what
// it is for. Read once, it is in the way every time after. Anything longer
// than a line is cut to its first line, with "More" to read the rest.
// ---------- tips: the explanations, hidden until asked for ----------
// The portals and the admin explained every screen in paragraphs, and the
// paragraphs got in the way of the buttons. Now the screen shows its title and
// what can be done; the explanations (a panel's opening line, a field's hint,
// anything marked data-tip) stay out of sight until "Tips" next to the title
// is pressed, and that choice is remembered on this device. A rule someone has
// to follow, such as a password's length, is marked data-keep and always shows.
(function tipsToggle() {
  const KEY = 'aconsu.tips';
  const root = document.documentElement;
  let on = false;
  try { on = localStorage.getItem(KEY) === 'on'; } catch (e) { /* stays off */ }
  const apply = () => {
    root.classList.toggle('show-tips', on);
    document.querySelectorAll('.tips-toggle').forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'Hide tips' : 'Tips';
    });
  };
  const HEADS = '.portal-main .panel-head, .admin-main .panel-head';
  const add = (head) => {
    if (head.dataset.tips) return;
    head.dataset.tips = '1';
    // Only where there is something to show: the panel's own words or hints.
    const panel = head.parentElement || head;
    if (!head.querySelector('.sub, p') && !panel.querySelector('.hint:not([data-keep]), [data-tip]')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tips-toggle';
    b.addEventListener('click', () => {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* this visit only */ }
      apply();
    });
    const title = head.querySelector('h1, h2, h3');
    (title || head).insertAdjacentElement(title ? 'afterend' : 'beforeend', b);
    apply();
  };
  let queued = false;
  // A screen with tips but no header strip gets the button by its first title.
  const SCREENS = '.portal-panel, .admin-panel, .modal';
  const addByTitle = (tip) => {
    const screen = tip.closest(SCREENS);
    if (!screen || screen.querySelector('.tips-toggle') || screen.dataset.tips) return;
    const title = screen.querySelector('h2, h3');
    if (!title) return;
    screen.dataset.tips = '1';
    const holder = document.createElement('div');
    holder.className = 'panel-head tips-head';
    title.insertAdjacentElement('beforebegin', holder);
    holder.appendChild(title);
    add(holder);
  };
  const run = () => {
    queued = false;
    document.querySelectorAll(HEADS).forEach(add);
    document.querySelectorAll('.portal-main [data-tip], .admin-main [data-tip], .modal [data-tip], .modal .hint:not([data-keep])').forEach(addByTitle);
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true });
  apply();
  queue();
})();
