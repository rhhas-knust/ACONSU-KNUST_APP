/* ============================================================
   Shepherding Portal. The pastoral side of the union.
   Sunday attendance, the people directory (editable here), and
   the contact messages members send in. Sunday check-in at the
   door and bringing the chapter's list in are in shepherd-list.js.
   ============================================================ */

const SHEP_ROWS_PER_PAGE = 15;
const ATTENDANCE_STATUSES = ['new', 'regular', 'irregular', 'inactive'];
const SERVICE_TYPES = [
  { value: 'sunday', label: 'Sunday Service' },
  { value: 'midweek', label: 'Midweek Meeting' },
  { value: 'special', label: 'Special Programme' }
];
const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const personKey = (p) => (p.source === 'visitor' ? p.recordId : p.memberId);
const birthdayLabel = (p) => (p.birthdayMonth && p.birthdayDay ? `${MONTHS[p.birthdayMonth]} ${p.birthdayDay}` : '-');

function avatar(person) {
  return person.imageFileId
    ? `<span class="avatar-chip"><img src="/api/files/${person.imageFileId}" alt=""></span>`
    : `<span class="avatar-chip">${escapeHtml((person.name || '?').charAt(0).toUpperCase())}</span>`;
}

// ---------- overview ----------
async function renderShepOverview(el) {
  const [people, services, messages] = await Promise.all([
    fetchJSON('/api/shepherd/members'),
    fetchJSON('/api/shepherd/attendance'),
    fetchJSON('/api/shepherd/contact-messages')
  ]);

  const recent = services.slice(0, 8).reverse();
  const average = recent.length ? Math.round(recent.reduce((s, r) => s + r.total, 0) / recent.length) : 0;
  const followUp = people.filter(p => ['irregular', 'inactive'].includes(p.attendanceStatus));
  const unread = messages.filter(m => m.status !== 'replied');
  const lastService = services[0];

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Shepherding Overview</h2>
        <p class="sub">Who is here, who has drifted, and who is waiting to hear back from us.</p>
      </div>
      ${PORTAL.canEdit ? `<div class="panel-actions">
        <button class="btn btn-primary btn-sm" id="quickCheckinBtn">Sunday Check-In</button>
        <button class="btn btn-outline btn-sm" id="quickRegisterBtn">Attendance Register</button>
      </div>` : ''}
    </div>

    <div class="stat-grid">
      ${statCard('People Tracked', people.length, {
        foot: `${people.filter(p => p.source === 'member').length} with app accounts · ${people.filter(p => p.origin === 'import').length} from your list · ${people.filter(p => p.source === 'visitor' && p.origin !== 'import').length} visitors`
      })}
      ${statCard('Last Service', lastService ? String(lastService.total) : '-', {
        tone: 'good',
        foot: lastService ? `${shortDate(lastService.date)} · ${lastService.present} on the register + ${lastService.visitorCount} walk-ins` : 'No register taken yet'
      })}
      ${statCard('Average Attendance', average, { foot: `across the last ${recent.length || 0} services` })}
      ${statCard('Need Follow-Up', followUp.length, { tone: followUp.length ? 'bad' : '', foot: 'marked irregular or inactive' })}
    </div>

    <div class="portal-card">
      <h3>Attendance Trend</h3>
      <p class="hint">Total people counted at each of the most recent services.</p>
      ${barChart(recent.map(r => ({ label: shortDate(r.date).replace(/ \d{4}$/, ''), value: r.total })), {
        emptyMessage: 'No attendance has been recorded yet. Take the first register on Sunday.'
      })}
    </div>

    <div class="card-split">
      <div class="portal-card">
        <h3>People to Reach Out To</h3>
        <p class="hint">Anyone marked irregular or inactive, oldest contact first.</p>
        <div class="table-wrap">
          <table class="portal-table" style="min-width:0;">
            <tbody>
              ${followUp
                .sort((a, b) => (a.lastContactDate || '').localeCompare(b.lastContactDate || ''))
                .slice(0, 8)
                .map(p => `
                  <tr>
                    <td>${escapeHtml(p.name)}<br><small class="muted">${escapeHtml(p.phone || p.email || 'no contact on file')}</small></td>
                    <td>${pill(p.attendanceStatus)}</td>
                    <td class="tiny muted">${p.lastContactDate ? `last contact ${shortDate(p.lastContactDate)}` : 'never contacted'}</td>
                  </tr>
                `).join('') || '<tr><td class="muted">Nobody needs following up right now.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="portal-card">
        <h3>Unanswered Messages (${unread.length})</h3>
        <p class="hint">Sent through the contact form on the app.</p>
        <div class="table-wrap">
          <table class="portal-table" style="min-width:0;">
            <tbody>
              ${unread.slice(0, 6).map(m => `
                <tr>
                  <td>${escapeHtml(m.name)}<br><small class="muted">${escapeHtml(m.email)}</small></td>
                  <td class="tiny">${escapeHtml((m.message || '').slice(0, 90))}${(m.message || '').length > 90 ? '…' : ''}</td>
                </tr>
              `).join('') || '<tr><td class="muted">Everything has been replied to.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const quick = document.getElementById('quickRegisterBtn');
  if (quick) quick.addEventListener('click', () => openPanel('attendance'));
  const quickCheckin = document.getElementById('quickCheckinBtn');
  if (quickCheckin) quickCheckin.addEventListener('click', () => openPanel('checkin'));
}

// ---------- attendance ----------
const registerState = { date: lastSundayISO(), serviceType: 'sunday', marks: {}, loaded: false };

// ---------- fingerprint check-in ----------
// The church computer at the door runs the fingerprint bridge
// (fingerprint-bridge/), which signs in with a key made here. The fingerprints
// stay on that computer; the app is only told who was recognised.
async function renderFingerprint(el, made) {
  const data = await fetchJSON('/api/shepherd/fingerprint/stations');
  const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Fingerprint Check-In</h2>
        <p class="sub">People check in at the door with a finger. The fingerprints are kept only on the church computer, with each person's agreement.</p>
      </div>
    </div>
    <div class="stat-grid">${statCard('Enrolled', data.enrolled)}${statCard('Stations', data.stations.filter(s => s.active).length)}</div>
    ${made ? `
    <div class="portal-card" style="max-width:620px;">
      <h3 style="margin-top:0;">Station key for ${escapeHtml(made.station.name)}</h3>
      <p>Put this key in the fingerprint bridge's settings on the church computer. It is shown only now.</p>
      <p><code id="fpKey" style="word-break:break-all;">${escapeHtml(made.key)}</code></p>
      <button type="button" class="btn btn-outline" id="fpCopy">Copy the key</button>
    </div>` : ''}
    <form class="portal-card" id="fpNew" style="max-width:620px; margin-top:18px;">
      <div class="field"><label for="fpName">New station</label>
        <input type="text" id="fpName" maxlength="40" placeholder="Main door"></div>
      <button type="submit" class="btn btn-primary">Make a station key</button>
      <div class="form-msg" id="fpMsg" role="status"></div>
    </form>
    <div class="table-wrap" style="margin-top:18px;">
      <table class="portal-table">
        <thead><tr><th>Station</th><th>Last seen</th><th>Status</th><th></th></tr></thead>
        <tbody>${data.stations.map(s => `
          <tr>
            <td>${escapeHtml(s.name)}<br><small class="muted">Made by ${escapeHtml(s.createdBy || 'Shepherding')}</small></td>
            <td>${escapeHtml(when(s.lastSeenAt))}</td>
            <td>${s.active ? pill('on', 'green') : pill('closed', 'grey')}</td>
            <td class="row-actions">${s.active ? `<button data-close-station="${escapeHtml(s.id)}" class="danger">Close</button>` : ''}</td>
          </tr>`).join('') || emptyRow(4, 'No station yet.')}</tbody>
      </table>
    </div>`;
  const copy = document.getElementById('fpCopy');
  if (copy) copy.addEventListener('click', () => { navigator.clipboard.writeText(made.key).then(() => showToast('Copied.', 'success')).catch(() => {}); });
  document.getElementById('fpNew').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const out = await fetchJSON('/api/shepherd/fingerprint/stations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: document.getElementById('fpName').value }) });
      renderFingerprint(el, out);
    } catch (err) { setFormMsg('fpMsg', err.message || 'Could not make it.', 'error'); }
  });
  el.querySelectorAll('[data-close-station]').forEach(b => b.addEventListener('click', async () => {
    if (!window.confirm('Close this station? Its key stops working at once.')) return;
    await fetchJSON(`/api/shepherd/fingerprint/stations/${encodeURIComponent(b.dataset.closeStation)}/close`, { method: 'POST' });
    renderFingerprint(el);
  }));
}

async function renderAttendance(el) {
  const [people, services, existing] = await Promise.all([
    fetchJSON('/api/shepherd/members'),
    fetchJSON('/api/shepherd/attendance'),
    fetchJSON(`/api/shepherd/attendance/${registerState.date}?serviceType=${registerState.serviceType}`)
  ]);

  // Re-open an already-saved register with its marks intact, so corrections
  // during the week are an edit rather than a re-count.
  const record = existing.record;
  registerState.marks = {};
  if (record) {
    record.marks.forEach((m) => { registerState.marks[m.memberId || m.recordId] = m.status; });
  }

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Attendance Register</h2>
        <p class="sub">Mark who was in the room. Saving the same date again updates that register instead of creating a second one.</p>
      </div>
    </div>

    <div class="portal-card">
      <div class="inline-form" style="margin-bottom:0;">
        <div class="field"><label>Service date</label><input type="date" id="regDate" value="${registerState.date}"></div>
        <div class="field"><label>Service</label>
          <select id="regService">
            ${SERVICE_TYPES.map(s => `<option value="${s.value}" ${registerState.serviceType === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Walk-in visitors (headcount)</label>
          <input type="number" id="regVisitors" min="0" value="${record?.visitorCount || 0}" style="min-width:110px;">
        </div>
        <button type="button" class="btn btn-outline btn-sm" id="loadRegisterBtn">Load</button>
      </div>
      ${record ? `<p class="tiny muted" style="margin-top:10px;">A register already exists for this service. Saving will update it. Last saved by ${escapeHtml(record.recordedBy || 'someone')}.</p>` : ''}
    </div>

    ${PORTAL.canEdit ? `
      <div class="portal-card">
        <p style="margin:0;">On Sunday, use <button type="button" class="link-btn" id="toCheckinBtn">Sunday Check-In</button> at the door. This register is for corrections and excused.</p>
      </div>
    ` : ''}

    ${PORTAL.canEdit ? `
      <div class="portal-card">
        <div class="panel-head" style="margin-bottom:14px;">
          <div>
            <h3 style="margin:0;">Mark the register (${people.length} people)</h3>
            <p class="sub" id="registerTally"></p>
          </div>
          <div class="panel-actions">
            <input type="search" id="regSearch" placeholder="Search a name…" style="padding:9px 12px; border:1px solid var(--line); border-radius:9px;">
            <button type="button" class="btn btn-outline btn-sm" id="markAllPresentBtn">All present</button>
            <button type="button" class="btn btn-outline btn-sm" id="markAllAbsentBtn">Clear</button>
          </div>
        </div>
        <div class="register-list" id="registerList"></div>
        <div class="field" style="margin-top:18px;"><label>Notes about this service</label>
          <input type="text" id="regNotes" value="${escapeHtml(record?.notes || '')}" placeholder="Optional. Rain kept numbers down, guest speaker, etc.">
        </div>
        <button type="button" class="btn btn-primary" id="saveRegisterBtn">Save Register</button>
        <div class="form-msg" id="registerMsg"></div>
      </div>
    ` : ''}

    <div class="portal-card">
      <div class="panel-head" style="margin-bottom:14px;">
        <h3 style="margin:0;">Past Services (${services.length})</h3>
        <div class="panel-actions">
          <a class="btn btn-outline btn-sm" href="/api/shepherd/attendance-summary.pdf" target="_blank" rel="noopener">Attendance % Report (PDF)</a>
          <a class="btn btn-outline btn-sm" href="/api/shepherd/members/report.pdf" target="_blank" rel="noopener">Membership Report (PDF)</a>
        </div>
      </div>
      <div class="table-wrap">
        <table class="portal-table">
          <thead>
            <tr><th>Date</th><th>Service</th><th class="num">Present</th><th class="num">Excused</th><th class="num">Absent</th><th class="num">Walk-ins</th><th class="num">Total</th>${PORTAL.canEdit ? '<th>Actions</th>' : ''}</tr>
          </thead>
          <tbody>
            ${paginate(services, 1, SHEP_ROWS_PER_PAGE).map(s => `
              <tr>
                <td>${shortDate(s.date)}</td>
                <td>${escapeHtml((SERVICE_TYPES.find(t => t.value === s.serviceType) || {}).label || s.serviceType)}</td>
                <td class="num">${s.present}</td>
                <td class="num">${s.excused}</td>
                <td class="num">${s.absent}</td>
                <td class="num">${s.visitorCount}</td>
                <td class="num"><strong>${s.total}</strong></td>
                ${PORTAL.canEdit ? `<td class="row-actions">
                  <button data-open-register="${s.date}" data-service="${s.serviceType}">Open</button>
                  <a href="/api/shepherd/attendance/${s.date}/report.pdf?serviceType=${s.serviceType}" target="_blank" rel="noopener" style="border:none; background:var(--tint-mid); color:var(--brand-strong); padding:6px 11px; border-radius:7px; font-size:0.77rem; font-weight:700; text-decoration:none;">PDF</a>
                  <button class="danger" data-delete-register="${s.id}">Delete</button>
                </td>` : ''}
              </tr>
            `).join('') || emptyRow(PORTAL.canEdit ? 8 : 7, 'No registers taken yet.')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('loadRegisterBtn').addEventListener('click', () => {
    registerState.date = document.getElementById('regDate').value || lastSundayISO();
    registerState.serviceType = document.getElementById('regService').value;
    openPanel('attendance');
  });

  el.querySelectorAll('[data-open-register]').forEach(btn => {
    btn.addEventListener('click', () => {
      registerState.date = btn.dataset.openRegister;
      registerState.serviceType = btn.dataset.service;
      openPanel('attendance');
    });
  });
  el.querySelectorAll('[data-delete-register]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this whole register? The attendance for that service will be lost.')) return;
      await fetchJSON(`/api/shepherd/attendance/${btn.dataset.deleteRegister}`, { method: 'DELETE' });
      showToast('Register deleted.', 'success');
      openPanel('attendance');
    });
  });

  if (!PORTAL.canEdit) return;

  document.getElementById('toCheckinBtn').addEventListener('click', () => {
    checkinState.date = registerState.date;
    checkinState.serviceType = registerState.serviceType;
    openPanel('checkin');
  });

  const listEl = document.getElementById('registerList');
  const tallyEl = document.getElementById('registerTally');

  function statusOf(person) {
    return registerState.marks[personKey(person)] || 'absent';
  }

  function updateTally() {
    const counts = people.reduce((acc, p) => {
      acc[statusOf(p)] = (acc[statusOf(p)] || 0) + 1;
      return acc;
    }, {});
    const visitors = Number(document.getElementById('regVisitors').value || 0);
    tallyEl.textContent = `${counts.present || 0} present · ${counts.excused || 0} excused · ${counts.absent || 0} absent · ${visitors} walk-ins: ${(counts.present || 0) + visitors} in the room`;
  }

  function drawList() {
    const term = (document.getElementById('regSearch').value || '').toLowerCase();
    const shown = people.filter(p => !term || (p.name || '').toLowerCase().includes(term));
    listEl.innerHTML = shown.map(p => {
      const key = personKey(p);
      const status = statusOf(p);
      return `
        <div class="register-row">
          ${avatar(p)}
          <div class="who">
            <strong>${escapeHtml(p.name)}</strong>
            <small>${escapeHtml(p.phone || p.email || 'no contact on file')}${p.source === 'visitor' ? ' · visitor' : ''}</small>
          </div>
          <div class="marks">
            ${['present', 'excused', 'absent'].map(s => `
              <button type="button" class="mark-btn ${status === s ? 'on' : ''}" data-status="${s}" data-person="${key}">
                ${s === 'present' ? 'Present' : s === 'excused' ? 'Excused' : 'Absent'}
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }).join('') || '<p class="empty-state">Nobody matches that search.</p>';

    listEl.querySelectorAll('.mark-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        registerState.marks[btn.dataset.person] = btn.dataset.status;
        // Only repaint this row's buttons - redrawing the whole list would
        // lose the scroll position halfway through a congregation.
        btn.parentElement.querySelectorAll('.mark-btn').forEach(b => b.classList.toggle('on', b === btn));
        updateTally();
      });
    });
    updateTally();
  }

  drawList();
  document.getElementById('regSearch').addEventListener('input', drawList);
  document.getElementById('regVisitors').addEventListener('input', updateTally);
  document.getElementById('markAllPresentBtn').addEventListener('click', () => {
    people.forEach(p => { registerState.marks[personKey(p)] = 'present'; });
    drawList();
  });
  document.getElementById('markAllAbsentBtn').addEventListener('click', () => {
    registerState.marks = {};
    drawList();
  });

  document.getElementById('saveRegisterBtn').addEventListener('click', async () => {
    const btn = document.getElementById('saveRegisterBtn');
    btn.disabled = true;
    try {
      await fetchJSON('/api/shepherd/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: registerState.date,
          serviceType: registerState.serviceType,
          // The version this register was opened at: if people have been
          // checked in at the door since, the server asks for it to be opened
          // again rather than marking them absent.
          rev: record ? (record.rev || 0) : 0,
          visitorCount: Number(document.getElementById('regVisitors').value || 0),
          notes: document.getElementById('regNotes').value,
          marks: people.map(p => ({
            memberId: p.source === 'visitor' ? '' : p.memberId,
            recordId: p.source === 'visitor' ? p.recordId : '',
            name: p.name,
            status: statusOf(p)
          }))
        })
      });
      showToast('Register saved.', 'success');
      openPanel('attendance');
    } catch (err) {
      setFormMsg('registerMsg', err.message || 'Could not save this register.', 'error');
      if (/checked in since/.test(err.message || '')) {
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'link-btn';
        again.textContent = 'Open it again';
        again.addEventListener('click', () => openPanel('attendance'));
        document.getElementById('registerMsg').append(' ', again);
      }
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- members ----------
let shepMembersPage = 1;
let memberSearch = '';

async function renderShepMembers(el) {
  const [people, departments] = await Promise.all([
    fetchJSON('/api/shepherd/members'),
    fetchJSON('/api/departments')
  ]);
  const deptName = (id) => (departments.find(d => d.id === id) || {}).name || '';
  const filtered = memberSearch
    ? people.filter(p => `${p.name} ${p.email} ${p.phone}`.toLowerCase().includes(memberSearch.toLowerCase()))
    : people;
  const pageItems = paginate(filtered, shepMembersPage, SHEP_ROWS_PER_PAGE);

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Members (${filtered.length}${memberSearch ? ` of ${people.length}` : ''})</h2>
        <p class="sub">Everyone with an ACONSU account, plus visitors you have added by hand. You can correct anyone's details here.</p>
      </div>
      <div class="panel-actions">
        <input type="search" id="memberSearch" value="${escapeHtml(memberSearch)}" placeholder="Search name, email, phone…" style="padding:9px 12px; border:1px solid var(--line); border-radius:9px;">
        ${PORTAL.canEdit ? `
          <button class="btn btn-outline btn-sm" id="importListBtn">Import list (CSV)</button>
          <button class="btn btn-primary btn-sm" id="addVisitorBtn">+ Add Visitor</button>` : ''}
      </div>
    </div>

    <div class="table-wrap">
      <table class="portal-table">
        <thead>
          <tr><th>Name</th><th>Contact</th><th>Department</th><th>Birthday</th><th>Attendance</th><th>Last Contact</th>${PORTAL.canEdit ? '<th>Actions</th>' : ''}</tr>
        </thead>
        <tbody>
          ${pageItems.map(p => `
            <tr>
              <td><div style="display:flex; align-items:center; gap:10px;">
                ${avatar(p)}
                <span>${escapeHtml(p.name)}${p.source === 'visitor' ? `<br><small class="muted">${escapeHtml(listLabel(p))}</small>` : ''}
                  ${p.suggestion ? `<br><small class="link-hint">Possible app account: ${escapeHtml(p.suggestion.name)} (${LINK_HOW[p.suggestion.how]})</small>` : ''}
                  ${p.linkedHow ? `<br><small class="muted">On the chapter list, linked ${p.linkedHow === 'hand' ? 'by hand' : `by ${LINK_HOW[p.linkedHow]}`}</small>` : ''}</span>
              </div></td>
              <td>${escapeHtml(p.email || '-')}${p.phone ? `<br>${escapeHtml(p.phone)}` : ''}</td>
              <td>${escapeHtml(deptName(p.department) || '-')}</td>
              <td>${birthdayLabel(p)}</td>
              <td>${pill(p.attendanceStatus)}</td>
              <td>${p.lastContactDate ? shortDate(p.lastContactDate) : '-'}</td>
              ${PORTAL.canEdit ? `<td class="row-actions">
                <button data-care="${personKey(p)}">Care Notes</button>
                ${p.source === 'member' ? `<button data-details="${p.memberId}">Details</button>` : ''}
                ${p.source === 'visitor' && p.recordId ? `<button data-list-details="${p.recordId}">Details</button>` : ''}
                <button data-history="${personKey(p)}">History</button>
                ${p.source === 'visitor' ? `<button data-link="${p.recordId}">Link to account</button>` : ''}
                ${p.canUnlink ? `<button data-unlink="${p.recordId}">Unlink</button>` : ''}
                ${p.recordId ? `<button class="danger" data-delete="${p.recordId}">Delete</button>` : ''}
              </td>` : ''}
            </tr>
          `).join('') || emptyRow(PORTAL.canEdit ? 7 : 6, 'Nobody here yet.')}
        </tbody>
      </table>
    </div>
    <div id="shepMembersPagination"></div>
  `;

  renderPaginationControls('shepMembersPagination', filtered.length, SHEP_ROWS_PER_PAGE, shepMembersPage, (p) => {
    shepMembersPage = p;
    openPanel('members');
  });

  const search = document.getElementById('memberSearch');
  search.addEventListener('change', () => {
    memberSearch = search.value;
    shepMembersPage = 1;
    openPanel('members');
  });

  const addBtn = document.getElementById('addVisitorBtn');
  if (addBtn) addBtn.addEventListener('click', () => openCareForm(null, departments));
  const importBtn = document.getElementById('importListBtn');
  if (importBtn) importBtn.addEventListener('click', () => openImportList(() => { shepMembersPage = 1; openPanel('members'); }));

  el.querySelectorAll('[data-care]').forEach(btn => {
    btn.addEventListener('click', () => openCareForm(people.find(p => personKey(p) === btn.dataset.care), departments));
  });
  el.querySelectorAll('[data-details]').forEach(btn => {
    btn.addEventListener('click', () => openMemberDetailsForm(people.find(p => p.memberId === btn.dataset.details), departments));
  });
  el.querySelectorAll('[data-list-details]').forEach(btn => {
    btn.addEventListener('click', () => openListDetailsForm(people.find(p => p.recordId === btn.dataset.listDetails && p.source === 'visitor'), departments));
  });
  el.querySelectorAll('[data-history]').forEach(btn => {
    btn.addEventListener('click', () => openAttendanceHistory(people.find(p => personKey(p) === btn.dataset.history)));
  });
  el.querySelectorAll('[data-link]').forEach(btn => {
    btn.addEventListener('click', () => openLinkForm(people.find(p => p.recordId === btn.dataset.link && p.source === 'visitor'), people));
  });
  el.querySelectorAll('[data-unlink]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const p = people.find(x => x.recordId === btn.dataset.unlink);
      if (!confirm(`Unlink ${p ? p.name : 'them'} from the chapter list? They go back to being two: the account, and the person on your list, with the Sundays they were checked in at as a list person.`)) return;
      try {
        await fetchJSON(`/api/shepherd/records/${btn.dataset.unlink}/unlink`, { method: 'POST' });
        showToast('Unlinked.', 'success');
        openPanel('members');
      } catch (err) { showToast(err.message || 'Could not unlink.', 'error'); }
    });
  });
  el.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this shepherding record? Their ACONSU account, if they have one, is untouched.')) return;
      await fetchJSON(`/api/shepherd/records/${btn.dataset.delete}`, { method: 'DELETE' });
      showToast('Record deleted.', 'success');
      openPanel('members');
    });
  });
}

const LINK_HOW = { phone: 'same phone number', email: 'same email', name: 'same name', hand: 'by hand' };

// Someone on the list who has opened an app account: Shepherding picks the
// account, and from then on they are one person (lib/listLink.js). The likely
// account comes first; any account in the chapter can be found by name.
function openLinkForm(person, people) {
  const accounts = people.filter(p => p.source === 'member' && !p.linkedHow);
  let chosen = person.suggestion ? person.suggestion.memberId : '';
  showModal(`
    <h3>Link ${escapeHtml(person.name)} to their app account</h3>
    <p class="tiny muted">From then on they are one person: your notes about them, and the Sundays they were checked in at, go with the account. Nothing from your list is shown to them, and you can unlink it if it was wrong.</p>
    <div class="field"><label for="linkSearch">Find their account</label>
      <input type="search" id="linkSearch" placeholder="Type a name, email or phone" autocomplete="off">
    </div>
    <ul class="link-choices" id="linkChoices" aria-label="App accounts"></ul>
    <div class="form-msg" id="linkMsg" role="alert"></div>
    <div class="of-actions">
      <button type="button" class="btn btn-primary" id="linkGo" ${chosen ? '' : 'disabled'}>Link</button>
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
    </div>
  `);
  const list = document.getElementById('linkChoices');
  const go = document.getElementById('linkGo');
  const draw = () => {
    const term = document.getElementById('linkSearch').value.trim().toLowerCase();
    const shown = accounts
      .filter(a => !term || `${a.name} ${a.email} ${a.phone}`.toLowerCase().includes(term))
      .sort((a, b) => (b.memberId === (person.suggestion || {}).memberId) - (a.memberId === (person.suggestion || {}).memberId) || a.name.localeCompare(b.name))
      .slice(0, 8);
    list.innerHTML = shown.map(a => `
      <li><label class="of-check-line">
        <input type="radio" name="linkTo" value="${escapeHtml(a.memberId)}" ${a.memberId === chosen ? 'checked' : ''}>
        <span><strong>${escapeHtml(a.name)}</strong>${person.suggestion && person.suggestion.memberId === a.memberId ? ` <span class="pill">${escapeHtml(LINK_HOW[person.suggestion.how])}</span>` : ''}
        <br><small class="muted">${escapeHtml([a.email, a.phone].filter(Boolean).join(' · '))}</small></span>
      </label></li>`).join('') || '<li class="muted">No account matches. They may not have registered yet.</li>';
    list.querySelectorAll('input[name="linkTo"]').forEach(r => r.addEventListener('change', () => { chosen = r.value; go.disabled = false; }));
  };
  draw();
  document.getElementById('linkSearch').addEventListener('input', draw);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const res = await fetchJSON(`/api/shepherd/records/${person.recordId}/link`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: chosen })
      });
      closeModal();
      showToast(`${person.name} is linked${res.movedSundays ? `, with ${res.movedSundays} Sunday${res.movedSundays === 1 ? '' : 's'} of attendance` : ''}.`, 'success');
      openPanel('members');
    } catch (err) {
      go.disabled = false;
      setFormMsg('linkMsg', err.message || 'Could not link them.', 'error');
    }
  });
}

// The account details a member typed in themselves. Editable here because
// shepherding is the office that finds out a number has changed.
function openMemberDetailsForm(person, departments) {
  showModal(`
    <h3>Edit ${escapeHtml(person.name)}</h3>
    <p class="tiny muted" style="margin-bottom:16px;">These are the details on their ACONSU account. Their email address and password can only be changed by them, from their own profile.</p>
    <form id="memberDetailsForm">
      <div class="field"><label>Full Name</label><input type="text" id="dName" value="${escapeHtml(person.name || '')}" required></div>
      <div class="field-row">
        <div class="field"><label>Phone</label><input type="tel" id="dPhone" value="${escapeHtml(person.phone || '')}"></div>
        <div class="field"><label>Level / Year</label><input type="text" id="dLevel" value="${escapeHtml(person.level || '')}" placeholder="e.g. 200"></div>
      </div>
      <div class="field"><label>Department</label>
        <select id="dDepartment">
          <option value="">None</option>
          ${departments.map(d => `<option value="${d.id}" ${person.department === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field-row">
        <div class="field"><label>Birthday Month</label>
          <select id="dBMonth">
            <option value="">-</option>
            ${MONTHS.slice(1).map((m, i) => `<option value="${i + 1}" ${person.birthdayMonth === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Birthday Day</label><input type="number" id="dBDay" min="1" max="31" value="${person.birthdayDay || ''}"></div>
      </div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save Details</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="memberDetailsMsg"></div>
    </form>
  `);

  document.getElementById('memberDetailsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await fetchJSON(`/api/shepherd/members/${person.memberId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: document.getElementById('dName').value,
          phone: document.getElementById('dPhone').value,
          level: document.getElementById('dLevel').value,
          department: document.getElementById('dDepartment').value,
          birthdayMonth: document.getElementById('dBMonth').value,
          birthdayDay: document.getElementById('dBDay').value
        })
      });
      closeModal();
      showToast('Member details updated.', 'success');
      openPanel('members');
    } catch (err) {
      setFormMsg('memberDetailsMsg', err.message || 'Could not save.', 'error');
    }
  });
}

// Who someone on the list is: what Shepherding knows of a person with no app
// account. Used to add someone by hand, and by Details to correct them.
function listDetailsFields(person, departments) {
  return `
        <div class="field"><label for="cName">Full Name</label><input type="text" id="cName" value="${escapeHtml(person?.name || '')}" required></div>
        <div class="field-row">
          <div class="field"><label for="cPhone">Phone</label><input type="tel" id="cPhone" value="${escapeHtml(person?.phone || '')}"></div>
          <div class="field"><label for="cEmail">Email</label><input type="email" id="cEmail" value="${escapeHtml(person?.email || '')}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label for="cLevel">Level / Year</label><input type="text" id="cLevel" value="${escapeHtml(person?.level || '')}" placeholder="e.g. 200"></div>
          <div class="field"><label for="cProgramme">Programme</label><input type="text" id="cProgramme" value="${escapeHtml(person?.programme || '')}"></div>
        </div>
        <div class="field"><label for="cDepartment">Department</label>
          <select id="cDepartment">
            <option value="">None</option>
            ${(departments || []).map(d => `<option value="${d.id}" ${person?.department === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field-row">
          <div class="field"><label for="cBMonth">Birthday Month</label>
            <select id="cBMonth">
              <option value="">-</option>
              ${MONTHS.slice(1).map((m, i) => `<option value="${i + 1}" ${person?.birthdayMonth === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="cBDay">Birthday Day</label><input type="number" id="cBDay" min="1" max="31" value="${person?.birthdayDay || ''}"></div>
        </div>
  `;
}

function appendListDetails(formData) {
  formData.append('name', document.getElementById('cName').value);
  formData.append('phone', document.getElementById('cPhone').value);
  formData.append('email', document.getElementById('cEmail').value);
  formData.append('level', document.getElementById('cLevel').value);
  formData.append('programme', document.getElementById('cProgramme').value);
  formData.append('department', document.getElementById('cDepartment').value);
  formData.append('birthdayMonth', document.getElementById('cBMonth').value);
  formData.append('birthdayDay', document.getElementById('cBDay').value);
}

// Details for someone on the list (brought in from the chapter's list, added
// at the door, or by hand): their name, phone and the rest, kept apart from the
// care notes, which this form leaves as they are.
function openListDetailsForm(person, departments) {
  showModal(`
    <h3>Edit ${escapeHtml(person.name)}</h3>
    <p class="tiny muted" style="margin-bottom:16px;">They have no app account, so these are the details Shepherding keeps for them. If they open an account, link it and their own details take over.</p>
    <form id="listDetailsForm">
      ${listDetailsFields(person, departments)}
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save Details</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="listDetailsMsg" role="alert"></div>
    </form>
  `);
  document.getElementById('listDetailsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('recordId', person.recordId);
    appendListDetails(formData);
    try {
      const res = await fetch('/api/shepherd/records', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save');
      closeModal();
      showToast('Details saved.', 'success');
      openPanel('members');
    } catch (err) {
      setFormMsg('listDetailsMsg', err.message, 'error');
    }
  });
}

// The pastoral layer that only shepherding keeps: address, next of kin, how
// they're doing, and what was said last time.
function openCareForm(person, departments) {
  const isNew = !person;
  const isVisitor = isNew || person.source === 'visitor';
  showModal(`
    <h3>${person ? `Care Notes: ${escapeHtml(person.name)}` : 'Add a Visitor'}</h3>
    <form id="careForm">
      ${isNew ? listDetailsFields(person, departments) : `<p class="tiny muted" style="margin-bottom:16px;">${isVisitor ? 'Their name, phone and what the list says about them are under “Details”.' : 'Name, phone and photo come from their account. Edit those under “Details”.'}</p>`}
      <div class="field"><label>Address / Hall</label><input type="text" id="cAddress" value="${escapeHtml(person?.address || '')}"></div>
      <div class="field"><label>Emergency Contact</label><input type="text" id="cEmergency" value="${escapeHtml(person?.emergencyContact || '')}"></div>
      <div class="field"><label>Attendance Pattern</label>
        <select id="cAttendance">
          ${ATTENDANCE_STATUSES.map(s => `<option value="${s}" ${person?.attendanceStatus === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>Last Contacted</label><input type="date" id="cLastContact" value="${person?.lastContactDate || ''}"></div>
      <div class="field"><label>Pastoral Notes</label><textarea id="cNotes" placeholder="Kept private to the shepherding team.">${escapeHtml(person?.pastoralNotes || '')}</textarea></div>
      <div class="field"><label>Photo${isVisitor ? '' : ' (used here instead of their profile photo)'}</label><input type="file" id="cImage" accept="image/*"></div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="careFormMsg"></div>
    </form>
  `);

  document.getElementById('careForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData();
    if (isNew) {
      appendListDetails(formData);
    } else if (isVisitor) {
      formData.append('recordId', person.recordId);
    } else {
      formData.append('memberId', person.memberId);
    }
    formData.append('address', document.getElementById('cAddress').value);
    formData.append('emergencyContact', document.getElementById('cEmergency').value);
    formData.append('attendanceStatus', document.getElementById('cAttendance').value);
    formData.append('lastContactDate', document.getElementById('cLastContact').value);
    formData.append('pastoralNotes', document.getElementById('cNotes').value);
    const fileInput = document.getElementById('cImage');
    if (fileInput.files.length) formData.append('image', fileInput.files[0]);

    try {
      const res = await fetch('/api/shepherd/records', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save');
      closeModal();
      showToast('Record saved.', 'success');
      openPanel('members');
    } catch (err) {
      setFormMsg('careFormMsg', err.message, 'error');
    }
  });
}

async function openAttendanceHistory(person) {
  showModal(`<h3>${escapeHtml(person.name)}</h3><p class="empty-state">Loading attendance…</p>`);
  try {
    const data = await fetchJSON(`/api/shepherd/attendance-history/${personKey(person)}`);
    document.getElementById('modalContent').innerHTML = `
      <h3>${escapeHtml(person.name)}</h3>
      <div class="stat-grid" style="margin-bottom:18px;">
        ${statCard('Attendance Rate', data.rate === null ? '-' : `${data.rate}%`, { tone: data.rate >= 70 ? 'good' : data.rate === null ? '' : 'bad' })}
        ${statCard('Services Attended', `${data.attended} of ${data.servicesRecorded}`)}
      </div>
      <div class="table-wrap">
        <table class="portal-table" style="min-width:0;">
          <thead><tr><th>Date</th><th>Service</th><th>Status</th></tr></thead>
          <tbody>
            ${data.history.map(h => `
              <tr><td>${shortDate(h.date)}</td><td>${escapeHtml(h.serviceType)}</td><td>${pill(h.status)}</td></tr>
            `).join('') || emptyRow(3, 'No registers include this person yet.')}
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-outline" id="cancelModalBtn" style="margin-top:18px;">Close</button>
    `;
    document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  } catch (err) {
    document.getElementById('modalContent').innerHTML = '<p class="empty-state">Could not load attendance history.</p>';
  }
}

// ---------- contact messages ----------
let messagesPage = 1;

async function renderMessages(el) {
  const messages = await fetchJSON('/api/shepherd/contact-messages');
  const pageItems = paginate(messages, messagesPage, SHEP_ROWS_PER_PAGE);
  const unread = messages.filter(m => m.status !== 'replied').length;

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Contact Messages (${messages.length})</h2>
        <p class="sub">Everything sent through the app's contact form comes here, and a copy goes to the shepherding email address set in Site Settings.</p>
      </div>
      ${unread ? `<div class="panel-actions">${pill(`${unread} awaiting reply`, 'amber')}</div>` : ''}
    </div>

    <div class="table-wrap">
      <table class="portal-table">
        <thead><tr><th>From</th><th>Message</th><th>Received</th><th>Status</th>${PORTAL.canEdit ? '<th>Actions</th>' : ''}</tr></thead>
        <tbody>
          ${pageItems.map(m => `
            <tr>
              <td>${escapeHtml(m.name)}<br><a href="mailto:${escapeHtml(m.email)}" class="tiny">${escapeHtml(m.email)}</a></td>
              <td>${escapeHtml(m.message)}</td>
              <td class="tiny muted">${dateTimeLabel(m.createdAt)}</td>
              <td>${pill(m.status === 'replied' ? 'replied' : 'new', m.status === 'replied' ? 'green' : 'amber')}</td>
              ${PORTAL.canEdit ? `<td class="row-actions">
                <button data-reply="${escapeHtml(m.email)}" data-name="${escapeHtml(m.name)}">Reply by Email</button>
                <button data-toggle="${m.id}" data-status="${m.status}">${m.status === 'replied' ? 'Mark Unhandled' : 'Mark Replied'}</button>
              </td>` : ''}
            </tr>
          `).join('') || emptyRow(PORTAL.canEdit ? 5 : 4, 'No messages have come in yet.')}
        </tbody>
      </table>
    </div>
    <div id="messagesPagination"></div>
  `;

  renderPaginationControls('messagesPagination', messages.length, SHEP_ROWS_PER_PAGE, messagesPage, (p) => {
    messagesPage = p;
    openPanel('messages');
  });

  el.querySelectorAll('[data-reply]').forEach(btn => {
    btn.addEventListener('click', () => {
      window.location.href = `mailto:${btn.dataset.reply}?subject=${encodeURIComponent('Re: your message to ACONSU')}`;
    });
  });
  el.querySelectorAll('[data-toggle]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await fetchJSON(`/api/shepherd/contact-messages/${btn.dataset.toggle}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: btn.dataset.status === 'replied' ? 'new' : 'replied' })
      });
      openPanel('messages');
    });
  });
}

// ---------- membership workflow (section 7) ----------
// REGISTERED -> VISITOR -> SHEPHERDING REVIEW -> ACCEPTED -> ASSIGNED
// SHEPHERD -> ACTIVE. Every registration lands here first; this is the one
// place that moves someone forward.
const STAGE_LABELS = {
  visitor: 'Visitor',
  under_review: 'Under Review',
  accepted: 'Accepted',
  active: 'Active Member',
  worker: 'Worker',
  executive: 'Executive',
  alumni: 'Alumni'
};
const NEXT_STAGE = { visitor: 'under_review', under_review: 'accepted', active: 'worker', worker: 'executive', executive: 'alumni' };
const NEXT_ACTION_LABEL = {
  visitor: 'Begin Review',
  under_review: 'Accept as Member',
  active: 'Promote to Worker',
  worker: 'Promote to Executive',
  executive: 'Mark as Alumni'
};

async function moveStage(memberId, stage, extra, successMessage) {
  try {
    await fetchJSON(`/api/shepherd/members/${memberId}/stage`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, ...(extra || {}) })
    });
    showToast(successMessage || `Marked as ${STAGE_LABELS[stage]}.`, 'success');
    openPanel('visitors');
  } catch (err) {
    showToast(err.message || 'Could not update this person.', 'error');
  }
}

// Picking a shepherd is a choice from the check-up team, never a typed name.
// A typed name is not a link to anybody: it cannot be counted, it cannot be
// followed, and it goes stale the moment the person's name is corrected.
// `stage` is the stage to leave the person on. Activating from the pipeline
// moves them to 'active'; changing an existing member's shepherd must leave
// their stage exactly where it was, which is why it is passed in rather than
// assumed.
async function assignShepherdForm(person, stage) {
  const toStage = stage || 'active';
  // Leaving someone on the stage they are already on means this is only about
  // who looks after them; moving them onto a new stage means it is activation.
  const reassigning = person.membershipStage === toStage;
  let team = [];
  try {
    ({ team } = await fetchJSON('/api/shepherd/team'));
  } catch (err) {
    showToast(err.message || 'Could not load the check-up team.', 'error');
    return;
  }
  // Nobody shepherds themselves - so they are not even offered. The server
  // refuses it too; this is only so the choice never appears in the first place.
  const choices = team.filter(t => t.memberId !== person.memberId);
  if (!choices.length) {
    showModal(`
      <h3>No one on the check-up team yet</h3>
      <p class="hint">A shepherd is drawn from the check-up team. Put someone on the team first, the Check-up Team tab, and they can then be assigned here.</p>
      <div style="display:flex; gap:10px;">
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Close</button>
      </div>
    `);
    return;
  }
  showModal(`
    <h3>${reassigning ? 'Change Shepherd' : 'Assign Shepherd &amp; Activate'}</h3>
    <p class="hint">${reassigning
      ? `${escapeHtml(person.name)} is currently looked after by ${escapeHtml(person.shepherdName || 'nobody')}.`
      : `${escapeHtml(person.name)} becomes an active member once a shepherd is assigned. Their digital membership card is issued at the same time.`}</p>
    <form id="assignShepherdForm">
      <div class="field"><label>Shepherd</label>
        <select id="shepherdPick" required>
          <option value="">Choose from the check-up team…</option>
          ${choices.map(t => `<option value="${escapeHtml(t.memberId)}"${t.memberId === person.shepherdMemberId ? ' selected' : ''}>${escapeHtml(t.name)}${t.isAlumni ? ' (alumni)' : ''}${t.byOffice ? ' (Coordinator)' : ''}, looking after ${t.flockSize}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">${reassigning ? 'Save Shepherd' : 'Activate Membership'}</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="assignShepherdMsg"></div>
    </form>
  `);
  document.getElementById('assignShepherdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const shepherdMemberId = document.getElementById('shepherdPick').value;
    if (!shepherdMemberId) return;
    await moveStage(person.memberId, toStage, { shepherdMemberId },
      reassigning ? 'Shepherd updated.' : undefined);
    closeModal();
  });
}

// Putting someone on a different stage, forwards or back: a promotion made by
// mistake (to Alumni, to Worker) is undone here. Their shepherd, membership
// number and card are kept.
function changeStageForm(person) {
  if (!person) return;
  const current = person.membershipStage;
  showModal(`
    <h3>${current === 'alumni' ? `Bring ${escapeHtml(person.name)} back` : `Change ${escapeHtml(person.name)}'s stage`}</h3>
    <p class="hint">Now: <strong>${escapeHtml(STAGE_LABELS[current] || current)}</strong>. Their shepherd, membership number and card stay as they are.</p>
    <form id="restageForm">
      <div class="field"><label for="restagePick">Move them to</label>
        <select id="restagePick">
          ${Object.keys(STAGE_LABELS).filter(s => s !== current).map(s => `<option value="${s}"${s === (current === 'alumni' ? 'active' : '') ? ' selected' : ''}>${escapeHtml(STAGE_LABELS[s])}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
    </form>`);
  document.getElementById('restageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const to = document.getElementById('restagePick').value;
    closeModal();
    await moveStage(person.memberId, to, null, `${person.name} is now ${STAGE_LABELS[to]}.`);
  });
}

// Accept and activate one person or many in one step: each becomes an active
// member with a membership number and a shepherd. "Share out" gives each one
// whoever on the check-up team is looking after the fewest, so a big intake is
// spread evenly; or one shepherd can take them all.
async function acceptAndActivate(people) {
  if (!people.length) return;
  let team = [];
  try { ({ team } = await fetchJSON('/api/shepherd/team')); }
  catch (err) { showToast(err.message || 'Could not load the check-up team.', 'error'); return; }
  if (!team.length) {
    showModal(`
      <h3>No one on the check-up team yet</h3>
      <p class="hint">Each new member is given a shepherd from the check-up team. Put people on the team first (the Check-up Team tab), then accept.</p>
      <div style="display:flex; gap:10px;"><button type="button" class="btn btn-outline" id="cancelModalBtn">Close</button></div>`);
    return;
  }
  const one = people.length === 1;
  const choices = team.filter(t => !(one && t.memberId === people[0].memberId));
  showModal(`
    <h3>Accept and activate ${one ? escapeHtml(people[0].name) : `${people.length} people`}</h3>
    <p class="hint">${one ? 'They become' : 'They each become'} an active member, with a membership number and their digital card.</p>
    ${one ? '' : `<p class="tiny muted">${people.slice(0, 8).map(p => escapeHtml(p.name)).join(', ')}${people.length > 8 ? ` and ${people.length - 8} more` : ''}</p>`}
    <form id="acceptForm">
      <div class="field"><label for="acceptShepherd">Shepherd</label>
        <select id="acceptShepherd">
          <option value="share">${one ? 'Whoever on the team has the fewest' : 'Share out among the check-up team (fewest first)'}</option>
          ${choices.map(t => `<option value="${escapeHtml(t.memberId)}">${escapeHtml(t.name)}${t.isAlumni ? ' (alumni)' : ''}${t.byOffice ? ' (Coordinator)' : ''}, looking after ${t.flockSize}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex; gap:10px;">
        <button type="submit" class="btn btn-primary">Accept &amp; activate${one ? '' : ` ${people.length}`}</button>
        <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      </div>
      <div class="form-msg" id="acceptMsg"></div>
    </form>`);
  document.getElementById('acceptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const out = await fetchJSON('/api/shepherd/members/bulk-stage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberIds: people.map(p => p.memberId), stage: 'active', shepherd: document.getElementById('acceptShepherd').value })
      });
      if (out.failed.length) {
        document.getElementById('modalContent').innerHTML = `
          <h3>${out.done.length} accepted</h3>
          <p class="hint">${out.failed.length} could not be:</p>
          <ul>${out.failed.map(f => `<li><strong>${escapeHtml(f.name || 'Someone')}</strong>: ${escapeHtml(f.error)}</li>`).join('')}</ul>
          <div style="display:flex; gap:10px;"><button type="button" class="btn btn-primary" id="acceptDone">Done</button></div>`;
        document.getElementById('acceptDone').addEventListener('click', () => { closeModal(); openPanel('visitors'); });
        return;
      }
      closeModal();
      showToast(out.done.length === 1 ? `${out.done[0].name} is an active member, looked after by ${out.done[0].shepherdName || 'their shepherd'}.` : `${out.done.length} people are active members now.`, 'success');
      openPanel('visitors');
    } catch (err) {
      setFormMsg('acceptMsg', err.message || 'Could not accept them.', 'error');
      btn.disabled = false;
    }
  });
}

// ---------- the check-up team ----------
async function renderShepTeam(el) {
  const { team, candidates, unassignedCount } = await fetchJSON('/api/shepherd/team');
  const alumniCount = team.filter(t => t.isAlumni).length;

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>The Check-up Team</h2>
        <p class="sub">The members Shepherding sends out to visit and follow up. Every shepherd is drawn from this team. Nobody outside it can be assigned to anyone.</p>
      </div>
    </div>

    <div class="stat-grid">
      ${statCard('On the Team', team.length, { foot: 'the pool every shepherd comes from' })}
      ${statCard('Alumni Among Them', alumniCount, { foot: 'still shepherding, no longer on campus' })}
      ${statCard('Nobody Assigned', unassignedCount, { tone: unassignedCount ? 'bad' : 'good', foot: 'members with no shepherd yet' })}
    </div>

    ${PORTAL.canEdit ? `
    <div class="portal-card">
      <h3>Add to the team</h3>
      <p class="hint">A shepherd is an <strong>active</strong> member of this chapter. Alumni included, being off campus does not end it, but someone still being received is shepherded, not a shepherd. The Chapter Coordinator is on the team by virtue of the office.</p>
      <form id="addToTeamForm" style="margin-top:14px; display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;">
        <div class="field" style="flex:1; min-width:220px; margin:0;">
          <label>Add a member to the team</label>
          <select id="teamCandidate" required>
            <option value="">${candidates.length ? 'Choose a member…' : 'No active members left to add'}</option>
            ${candidates.map(c => `<option value="${escapeHtml(c.memberId)}">${escapeHtml(c.name)}${c.isAlumni ? ' (alumni)' : ''}</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn btn-primary">Add to team</button>
      </form>
    </div>` : ''}

    <div class="portal-card">
      <h3>Who they look after</h3>
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr><th></th><th>Name</th><th>Stage</th><th>Looking after</th><th>On the team since</th><th></th></tr></thead>
          <tbody>
            ${team.map(t => `
              <tr>
                <td>${avatar(t)}</td>
                <td>${escapeHtml(t.name)}${t.isAlumni ? ' <span class="tiny muted">(alumni)</span>' : ''}${t.byOffice ? ' <span class="tiny muted">(Coordinator)</span>' : ''}</td>
                <td>${pill(STAGE_LABELS[t.membershipStage] || t.membershipStage)}</td>
                <td class="tiny">${t.flockSize}</td>
                <td class="tiny muted">${t.since ? new Date(t.since).toLocaleDateString() : '-'}</td>
                <td>${PORTAL.canEdit && !t.byOffice ? `<button class="btn btn-outline btn-sm" style="white-space:nowrap;" data-standdown="${escapeHtml(t.memberId)}">Stand down</button>` : ''}</td>
              </tr>
            `).join('') || emptyRow(6, 'Nobody on the check-up team yet.')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const addForm = el.querySelector('#addToTeamForm');
  if (addForm) addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const memberId = el.querySelector('#teamCandidate').value;
    if (!memberId) return;
    try {
      await fetchJSON('/api/shepherd/team', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId })
      });
      showToast('Added to the check-up team.', 'success');
      renderShepTeam(el);
    } catch (err) {
      showToast(err.message || 'Could not add this member.', 'error');
    }
  });

  el.querySelectorAll('[data-standdown]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await fetchJSON(`/api/shepherd/team/${btn.dataset.standdown}`, { method: 'DELETE' });
        showToast('Stood down from the check-up team.', 'success');
        renderShepTeam(el);
      } catch (err) {
        // The server refuses while people still look to them, and says how many.
        showToast(err.message || 'Could not remove this member.', 'error');
      }
    });
  });
}

async function renderVisitors(el) {
  const people = await fetchJSON('/api/shepherd/members');
  // Only ACONSU accounts go through this workflow - a manually-added visitor
  // record with no account isn't a "registration" to review yet.
  const withAccount = people.filter(p => p.source === 'member');
  const pipeline = withAccount.filter(p => ['visitor', 'under_review', 'accepted'].includes(p.membershipStage));
  const active = withAccount.filter(p => ['active', 'worker', 'executive'].includes(p.membershipStage));
  const alumni = withAccount.filter(p => p.membershipStage === 'alumni');

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Membership Workflow</h2>
        <p class="sub">Visitor &rarr; Shepherding Review &rarr; Accepted &rarr; Assigned Shepherd &rarr; Active Member. Tick as many as you like and accept them in one go: each gets a membership number, and a shepherd from the check-up team.</p>
      </div>
    </div>

    <div class="stat-grid">
      ${statCard('New Visitors', withAccount.filter(p => p.membershipStage === 'visitor').length, { tone: 'gold' })}
      ${statCard('Under Review', withAccount.filter(p => p.membershipStage === 'under_review').length)}
      ${statCard('Accepted, Awaiting Shepherd', withAccount.filter(p => p.membershipStage === 'accepted').length)}
      ${statCard('Active Members', active.length, { tone: 'good' })}
    </div>

    <div class="portal-card">
      <h3>In Progress</h3>
      ${PORTAL.canEdit && pipeline.length ? `
        <div class="bulk-bar" id="pipelineBar">
          <label class="bulk-all"><input type="checkbox" id="pipelineAll"> Select all ${pipeline.length}</label>
          <span class="bulk-count" id="pipelineCount" aria-live="polite">None selected</span>
          <button type="button" class="btn btn-primary btn-sm" id="pipelineAccept" disabled>Accept &amp; activate</button>
          <button type="button" class="btn btn-outline btn-sm" id="pipelineReview" disabled>Begin review</button>
        </div>` : ''}
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr>${PORTAL.canEdit ? '<th><span class="sr-only">Select</span></th>' : ''}<th></th><th>Name</th><th>Contact</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${pipeline.map(p => `
              <tr>
                ${PORTAL.canEdit ? `<td><label class="pick-wrap"><input type="checkbox" class="pick" data-pick="${escapeHtml(p.memberId)}" aria-label="Select ${escapeHtml(p.name)}"></label></td>` : ''}
                <td>${avatar(p)}</td>
                <td><strong>${escapeHtml(p.name)}</strong></td>
                <td class="tiny muted">${escapeHtml(p.email || p.phone || '-')}</td>
                <td>${pill(STAGE_LABELS[p.membershipStage] || p.membershipStage)}</td>
                <td>
                  <div class="row-actions">
                    ${PORTAL.canEdit ? `<button data-accept-one="${escapeHtml(p.memberId)}">Accept &amp; activate</button>` : ''}
                    ${p.membershipStage === 'visitor' && PORTAL.canEdit ? `<button data-advance="${p.memberId}" data-stage="under_review">Begin Review</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('') || emptyRow(PORTAL.canEdit ? 6 : 5, 'Nobody is in the visitor pipeline right now.')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="portal-card">
      <h3>Active Members</h3>
      <p class="hint">${active.length} member${active.length === 1 ? '' : 's'} with an assigned shepherd and a digital membership card.</p>
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr><th></th><th>Name</th><th>Stage</th><th>Membership No.</th><th>Shepherd</th><th></th></tr></thead>
          <tbody>
            ${active.slice(0, 20).map(p => `
              <tr>
                <td>${avatar(p)}</td>
                <td>${escapeHtml(p.name)}</td>
                <td>${pill(STAGE_LABELS[p.membershipStage] || p.membershipStage)}</td>
                <td class="tiny muted">${escapeHtml(p.membershipNumber || '-')}</td>
                <td class="tiny muted">${escapeHtml(p.shepherdName || '-')}</td>
                <td>
                  ${NEXT_STAGE[p.membershipStage] ? `<button data-advance="${p.memberId}" data-stage="${NEXT_STAGE[p.membershipStage]}">${NEXT_ACTION_LABEL[p.membershipStage]}</button>` : ''}
                  ${PORTAL.canEdit ? `<button class="btn btn-outline btn-sm" style="white-space:nowrap;" data-reshepherd="${escapeHtml(p.memberId)}">Change shepherd</button>` : ''}
                  ${PORTAL.canEdit ? `<button class="btn btn-outline btn-sm" style="white-space:nowrap;" data-restage="${escapeHtml(p.memberId)}">Change stage</button>` : ''}
                </td>
              </tr>
            `).join('') || emptyRow(6, 'No active members yet.')}
          </tbody>
        </table>
      </div>
      ${active.length > 20 ? `<p class="tiny muted" style="margin-top:10px;">Showing the first 20, see the Members tab for everyone.</p>` : ''}
    </div>

    <div class="portal-card">
      <h3>Alumni</h3>
      <p class="hint">${alumni.length} member${alumni.length === 1 ? '' : 's'} transitioned to alumni stage.</p>
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr><th>Name</th><th>Membership No.</th><th>Shepherd</th>${PORTAL.canEdit ? '<th></th>' : ''}</tr></thead>
          <tbody>
            ${alumni.map(p => `
              <tr><td>${escapeHtml(p.name)}</td><td class="tiny muted">${escapeHtml(p.membershipNumber || '-')}</td><td class="tiny muted">${escapeHtml(p.shepherdName || '-')}</td>
              ${PORTAL.canEdit ? `<td><button class="btn btn-outline btn-sm" data-restage="${escapeHtml(p.memberId)}">Bring back</button></td>` : ''}</tr>
            `).join('') || emptyRow(PORTAL.canEdit ? 4 : 3, 'No alumni transitions yet.')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-advance]').forEach(btn => {
    btn.addEventListener('click', () => {
      // Alumni is easy to press by mistake and was hard to undo: ask first.
      if (btn.dataset.stage === 'alumni') {
        const who = withAccount.find(p => p.memberId === btn.dataset.advance);
        if (!confirm(`Mark ${who ? who.name : 'them'} as alumni? Do this when they have finished their studies. You can bring them back from the Alumni list if it was a mistake.`)) return;
      }
      moveStage(btn.dataset.advance, btn.dataset.stage);
    });
  });
  el.querySelectorAll('[data-restage]').forEach(btn => {
    btn.addEventListener('click', () => changeStageForm(withAccount.find(p => p.memberId === btn.dataset.restage)));
  });
  el.querySelectorAll('[data-accept-one]').forEach(btn => {
    btn.addEventListener('click', () => acceptAndActivate(pipeline.filter(p => p.memberId === btn.dataset.acceptOne)));
  });

  // Ticking many, then one action for all of them.
  const picks = () => [...el.querySelectorAll('.pick:checked')].map(c => c.dataset.pick);
  const syncBar = () => {
    const n = picks().length;
    const count = document.getElementById('pipelineCount');
    if (!count) return;
    count.textContent = n ? `${n} selected` : 'None selected';
    document.getElementById('pipelineAccept').disabled = !n;
    document.getElementById('pipelineReview').disabled = !n;
    const all = document.getElementById('pipelineAll');
    all.checked = n === pipeline.length;
    all.indeterminate = n > 0 && n < pipeline.length;
  };
  el.querySelectorAll('.pick').forEach(c => c.addEventListener('change', syncBar));
  const allBox = document.getElementById('pipelineAll');
  if (allBox) {
    allBox.addEventListener('change', () => { el.querySelectorAll('.pick').forEach(c => { c.checked = allBox.checked; }); syncBar(); });
    document.getElementById('pipelineAccept').addEventListener('click', () => acceptAndActivate(pipeline.filter(p => picks().includes(p.memberId))));
    document.getElementById('pipelineReview').addEventListener('click', async () => {
      const ids = picks();
      try {
        const out = await fetchJSON('/api/shepherd/members/bulk-stage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberIds: ids, stage: 'under_review' }) });
        showToast(`${out.done.length} now under review.`, 'success');
        openPanel('visitors');
      } catch (err) { showToast(err.message || 'Could not update them.', 'error'); }
    });
  }
  // Reassigning leaves the member's stage alone - only who looks after them
  // changes. Without this there would be no way to move a flock, and standing
  // someone down would be blocked forever.
  el.querySelectorAll('[data-reshepherd]').forEach(btn => {
    const person = active.find(p => p.memberId === btn.dataset.reshepherd);
    btn.addEventListener('click', () => assignShepherdForm(person, person.membershipStage));
  });
}

// ---------- pastoral care: welfare referrals + milestones (sections 22, 33, 36) ----------
async function renderCare(el) {
  const [people, milestones, retentionAlerts] = await Promise.all([
    fetchJSON('/api/shepherd/members'),
    fetchJSON('/api/shepherd/milestones'),
    fetchJSON('/api/shepherd/retention-alerts').catch(() => [])
  ]);
  const memberOptions = people.filter(p => p.source === 'member');

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>Pastoral Care</h2>
        <p class="sub">Raise a welfare referral when you notice someone needs support, or celebrate a milestone.</p>
      </div>
    </div>
    <div class="card-split">
      <div class="portal-card">
        <h3>Welfare Referral</h3>
        <p class="hint">Goes straight to the Welfare team. You won't see the outcome here, that stays confidential to them.</p>
        <form id="referralForm">
          <div class="field"><label>Member</label>
            <select id="refMember" required>${memberOptions.map(p => `<option value="${p.memberId}">${escapeHtml(p.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label>Category</label>
            <select id="refCategory">
              <option value="financial">Financial</option><option value="medical">Medical</option>
              <option value="bereavement">Bereavement</option><option value="academic">Academic</option><option value="other">Other</option>
            </select>
          </div>
          <div class="field"><label>What did you notice?</label><textarea id="refDescription" required></textarea></div>
          <button type="submit" class="btn btn-primary btn-sm">Submit Referral</button>
          <div class="form-msg" id="referralMsg"></div>
        </form>
      </div>
      <div class="portal-card">
        <h3>Log a Milestone</h3>
        <p class="hint">Graduation, a membership anniversary, or anything else worth a shout-out. Posts a celebration to the chapter.</p>
        <form id="milestoneForm">
          <div class="field"><label>Member</label>
            <select id="mstMember" required>${memberOptions.map(p => `<option value="${p.memberId}">${escapeHtml(p.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label>Type</label>
            <select id="mstType">
              <option value="graduation">Graduation</option>
              <option value="membership_anniversary">Membership Anniversary</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="field"><label>Note (optional)</label><input type="text" id="mstNote" placeholder="e.g. 3 years as a member!"></div>
          <button type="submit" class="btn btn-primary btn-sm">Post Celebration</button>
          <div class="form-msg" id="milestoneMsg"></div>
        </form>
      </div>
    </div>
    <div class="portal-card">
      <h3>Recent Milestones</h3>
      <div class="table-wrap">
        <table class="portal-table" style="min-width:0;">
          <tbody>
            ${milestones.slice(0, 10).map(m => `
              <tr><td>${escapeHtml(m.memberName)}</td><td>${pill(m.type.replace('_', ' '))}</td><td class="tiny muted">${escapeHtml(m.note || '-')}</td></tr>
            `).join('') || emptyRow(3, 'No milestones logged yet.')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="portal-card">
      <h3>30-Day Inactivity Alerts</h3>
      <p class="hint">System-generated alerts shared with Welfare for follow-up.</p>
      <div class="table-wrap">
        <table class="portal-table" style="min-width:0;">
          <tbody>
            ${retentionAlerts.slice(0, 12).map(a => `
              <tr>
                <td><strong>${escapeHtml(a.memberName)}</strong><br><small class="muted">${a.lastPresentDate ? `last present ${shortDate(a.lastPresentDate)}` : 'no attendance recorded yet'}</small></td>
                <td class="num">${a.daysAbsent} day(s)</td>
                <td>${pill(a.status, a.status === 'resolved' ? 'green' : a.status === 'contacted' ? 'amber' : 'red')}</td>
                <td class="row-actions">${a.status !== 'resolved' ? `<button data-alert-contacted="${a.id}">Mark Contacted</button><button data-alert-resolved="${a.id}">Resolve</button>` : ''}</td>
              </tr>
            `).join('') || emptyRow(4, 'No open inactivity alerts.')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('referralForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await fetchJSON('/api/shepherd/welfare-referrals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: document.getElementById('refMember').value,
          category: document.getElementById('refCategory').value,
          description: document.getElementById('refDescription').value
        })
      });
      showToast('Referral submitted to the Welfare team.', 'success');
      document.getElementById('referralForm').reset();
    } catch (err) {
      setFormMsg('referralMsg', err.message || 'Could not submit this referral.', 'error');
    }
  });

  document.getElementById('milestoneForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await fetchJSON('/api/shepherd/milestones', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: document.getElementById('mstMember').value,
          type: document.getElementById('mstType').value,
          note: document.getElementById('mstNote').value
        })
      });
      showToast('Milestone posted!', 'success');
      openPanel('care');
    } catch (err) {
      setFormMsg('milestoneMsg', err.message || 'Could not log this milestone.', 'error');
    }
  });
  el.querySelectorAll('[data-alert-contacted]').forEach(btn => btn.addEventListener('click', async () => {
    await fetchJSON(`/api/shepherd/retention-alerts/${btn.dataset.alertContacted}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'contacted' })
    });
    showToast('Alert marked contacted.', 'success');
    openPanel('care');
  }));
  el.querySelectorAll('[data-alert-resolved]').forEach(btn => btn.addEventListener('click', async () => {
    await fetchJSON(`/api/shepherd/retention-alerts/${btn.dataset.alertResolved}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'resolved' })
    });
    showToast('Alert resolved.', 'success');
    openPanel('care');
  }));
}

// Today: Shepherding's week (today.js).
initPortal({
  role: 'shepherding',
  label: 'Shepherding',
  today: {
    intro: 'Who is here, who has drifted, and who is waiting to hear from you.',
    actions: [
      { panel: 'checkin', label: 'Sunday check-in' },
      { panel: 'care', label: 'People who have stopped coming', count: async (get) => (await get('/api/shepherd/retention-alerts')).filter(a => a.status === 'open').length, one: 'to check on', many: 'to check on' },
      { panel: 'visitors', label: 'Membership workflow', count: async (get) => (await get('/api/shepherd/members')).filter(p => p.source === 'member' && ['visitor', 'under_review', 'accepted'].includes(p.membershipStage)).length, one: 'new person to welcome', many: 'new people to welcome' },
      { panel: 'messages', label: 'Messages', count: async (get) => (await get('/api/shepherd/contact-messages')).filter(m => m.status !== 'replied').length, one: 'to answer', many: 'to answer' },
      { panel: 'attendance', label: 'Attendance register' }
    ],
    checklist: [
      { key: 'checkin', label: 'Try the Sunday check-in' },
      { key: 'members', label: 'Look through your members' },
      { key: 'visitors', label: 'Move a new person along' },
      { key: 'care', label: 'Open pastoral care' }
    ]
  },
  panels: [
    { key: 'overview', label: 'Overview', render: renderShepOverview },
    { key: 'checkin', label: 'Sunday Check-In', render: renderCheckIn },
    { key: 'visitors', label: 'Membership Workflow', render: renderVisitors },
    { key: 'team', label: 'Check-up Team', render: renderShepTeam },
    { key: 'attendance', label: 'Attendance Register', render: renderAttendance },
    { key: 'fingerprint', label: 'Fingerprint Check-In', render: renderFingerprint },
    { key: 'members', label: 'Members', render: renderShepMembers },
    { key: 'care', label: 'Pastoral Care', render: renderCare },
    { key: 'messages', label: 'Messages', render: renderMessages },
    { key: 'account', label: 'My Account', render: (el) => PortalAccount.render(el) }
  ]
});
