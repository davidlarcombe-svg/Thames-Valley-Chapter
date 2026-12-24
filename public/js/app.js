// App shell: routing, event handling and rendering. Screens live in views.js, data in the stores.
import { createStore } from './store.js';
import {
  RIDER_FEATURES, isStaff, isManager, isReviewer, isNewToReview, canSetLevels, todayStr, addDays, cleanReg, summariseAttendance, recentRounds, parseMiles,
} from './shared.js';
import { parseCsv, buildMembers, buildRides, RIDES_TEMPLATE, toCsv } from './csv.js';
import { buildXlsx } from './xlsx.js';
import { shrinkPhoto } from './image.js';
import { fileToCsvText } from './read-files.js';
import { html } from './ui.js';
import * as V from './views.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

let store;
let me = null;
let realMe = null;
const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Keep what's been typed in the email form when the screen redraws. */
function saveMailDraft() {
  ui.mail ||= {};
  const su = document.getElementById('esu'); const bo = document.getElementById('ebo');
  if (su) ui.mail.subject = su.value;
  if (bo) ui.mail.body = bo.value;
  const panel = document.querySelector('details[data-panel="email"]');
  if (panel) ui.mail.open = panel.open;
}
/** What the email panel needs: group sizes, the member list for "Individuals", and what has been sent. */
async function loadMail() {
  ui.mail ||= {};
  const [counts, sent, members] = await Promise.all([
    store.emailCounts().catch(() => null), store.listEmails().catch(() => []), store.emailMemberList().catch(() => []),
  ]);
  ui.mail.counts = counts;
  return { mail: ui.mail, counts, sent, members, mailReady: !!(window.APP_CONFIG || {}).EMAIL_READY };
}
const readViewAs = () => { try { return localStorage.getItem('tvc-view-as'); } catch { return null; } };
let session = null;
const thisYear = new Date().getFullYear();
const ui = {
  manageOpen: {},
  folds: {},
  tab: 'upcoming', openMonths: { public: {} }, modal: null, signin: { step: 'email', email: '', name: '', error: '' },
  claimError: '', report: { from: `${thisYear}-01-01`, to: todayStr() }, import: { text: '', result: null, numberFrom: 'auto' },
  summary: { from: `${thisYear}-01-01`, to: todayStr(), selected: new Set(), filter: 'all' }, odo: { round: '', filter: 'all' }, rides: { text: '', result: null }, regFilter: 'all',
};
let renderToken = 0;
let toastTimer;

function toast(text, bad = false) {
  $toast.textContent = text;
  $toast.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.className = ''; }, bad ? 5000 : 2600);
}
const fail = (e) => { console.error(e); toast(e?.message || 'Something went wrong', true); };

/** Run an action, then redraw. Errors show as a toast instead of breaking the screen. */
async function act(fn, okText) {
  try {
    await fn();
    if (okText) toast(okText);
  } catch (e) { fail(e); }
  await redraw();
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function route() {
  const h = location.hash;
  if (!h.startsWith('#/')) return { name: 'home', arg: null };
  const [name, arg] = h.slice(2).split('?')[0].split('/');
  return { name: name || 'home', arg: arg || null };
}

const notAvailable = (text) => ({ active: 'rides', content: V.messageView('Not available', text) });

async function getPage(r) {
  const staff = isStaff(me.role);
  const manager = isManager(me.role);
  switch (r.name) {
    case 'rides': {
      const rides = await store.listRides();
      return { active: 'rides', content: V.ridesView({ rides }, ui) };
    }
    case 'ride': {
      const [data, bikes] = await Promise.all([store.getRide(r.arg), store.listBikes()]);
      if (!data) return { active: 'rides', content: V.messageView('Ride not found', 'It may have been removed or not published yet.') };
      return { active: 'rides', content: V.rideView({ me, ride: data.ride, going: data.going, bikes, modal: ui.modal }) };
    }
    case 'checkin': {
      if (!staff) return notAvailable('Check-in is for road captains and the club manager.');
      if (!r.arg) return { active: 'checkin', content: V.checkinIndexView({ rides: await store.listRides() }) };
      const reg = await store.getRegister(r.arg);
      if (!reg) return { active: 'checkin', content: V.messageView('Ride not found', 'That ride is no longer available.') };
      ui.regRows = reg.rows;
      return { active: 'checkin', content: V.registerView({ me, reg }, ui) };
    }
    case 'garage': {
      const [bikes, stats, rides, members, recent] = await Promise.all([
        store.listBikes(), store.myStats(), store.listRides(), manager ? store.listMembers() : [],
        isReviewer(me.role) ? store.rideSummaries(addDays(todayStr(), -365), todayStr()) : [],
      ]);
      const signedUp = rides.filter((x) => x.ride_date >= todayStr() && x.my_signup?.status === 'going' && x.status !== 'cancelled').length;
      const pending = members.filter((m) => !m.approved).length;
      return { active: 'garage', content: V.garageView({ me, bikes, stats, signedUp, pending, mode: store.mode, newToReview: recent.filter(isNewToReview).length }, ui) };
    }
    case 'new':
    case 'edit': {
      if (!manager) return notAvailable('Only the club manager can post rides.');
      const [members, data] = await Promise.all([store.listMembers(), r.name === 'edit' ? store.getRide(r.arg) : null]);
      if (r.name === 'edit' && !data) return { active: 'rides', content: V.messageView('Ride not found', 'It may have been removed.') };
      return { active: 'new', content: V.rideFormView({ ride: data?.ride, members }) };
    }
    case 'home': {
      const news = await store.listNews().catch(() => []);
      return { active: 'home', content: V.homeBody({ signedIn: true, latestNews: news[0] }) };
    }
    case 'news': {
      return { active: 'home', content: V.newsView({ items: await store.listNews() }) };
    }
    case 'manage-news': {
      if (!(me.committee || isManager(me.role))) return notAvailable('News is posted by the committee and the club manager.');
      return { active: 'manage', content: V.newsView({ items: await store.listNews(), canEdit: true, editing: ui.newsEditing, back: '#/manage' }) };
    }
    case 'committee': {
      if (!(me.committee || isManager(me.role))) return notAvailable('The committee calendar is for committee members and the club manager.');
      const [items, mailArgs, committee, replies] = await Promise.all([store.listMeetings(), loadMail(), store.listCommittee().catch(() => []), store.listMeetingReplies().catch(() => [])]);
      ui.meetings = items;
      return { active: 'manage', content: V.committeeView({ me, items, editing: ui.meetingEditing, adding: ui.meetingAdding, showAll: ui.meetingsAll, committee, replies, openMeeting: ui.openMeeting, ...mailArgs }) };
    }
    case 'emails': {
      if (!(me.committee || isReviewer(me.role))) return notAvailable('Emails are for the committee, the head road captain and the club manager.');
      return { active: 'manage', content: V.emailsView({ me, ...(await loadMail()) }) };
    }
    case 'manage': {
      if (!isReviewer(me.role) && !canSetLevels(me)) return notAvailable('This is for the club manager, head road captain and committee.');
      const [members, recent] = await Promise.all([
        isManager(me.role) ? store.listMembers() : [],
        isReviewer(me.role) ? store.rideSummaries(addDays(todayStr(), -365), todayStr()) : [],
      ]);
      return { active: 'manage', content: V.manageView({ me, open: ui.manageOpen, pending: members.filter((m) => !m.approved).length, newToReview: recent.filter(isNewToReview).length }) };
    }
    case 'summary': {
      if (!isReviewer(me.role)) return notAvailable('Only the head road captain and the club manager can see ride summaries.');
      if (r.arg) {
        const reg = await store.getRegister(r.arg);
        if (!reg) return { active: 'manage', content: V.messageView('Ride not found', 'That ride is no longer available.', false) };
        const day = reg.ride.ride_date;
        const summary = (await store.rideSummaries(day, day)).find((x) => x.ride_id === r.arg);
        return { active: 'manage', content: V.rideSummaryView({ reg, summary }) };
      }
      const rows = await store.rideSummaries(ui.summary.from, ui.summary.to);
      ui.summary.rows = rows;
      const ids = new Set(rows.map((x) => x.ride_id));
      ui.summary.selected = new Set([...ui.summary.selected].filter((id) => ids.has(id)));
      return { active: 'manage', content: V.summaryView({ me, rows, from: ui.summary.from, to: ui.summary.to, selected: ui.summary.selected, filter: ui.summary.filter, incidentCount: rows.reduce((n, x) => n + Number(x.incidents || 0), 0) }) };
    }
    case 'odometer': {
      if (!manager) return notAvailable('Only the club manager can see the odometer round.');
      const rounds = recentRounds(6);
      const round = rounds.find((x) => x.from === ui.odo.round) || rounds[0];
      ui.odo.round = round.from;
      const report = await store.odometerReport(round.from, round.to);
      ui.odo.last = { report, round };
      return { active: 'manage', content: V.odometerView({ report, round, rounds, filter: ui.odo.filter }) };
    }
    case 'reports': {
      if (!manager) return notAvailable('Only the club manager can see reports.');
      const rows = await store.listAttendance(ui.report.from, ui.report.to);
      return { active: 'manage', content: V.reportsView({ rows, from: ui.report.from, to: ui.report.to }) };
    }
    case 'import': {
      if (!manager) return notAvailable('Only the club manager can import members.');
      const parsed = ui.import.text.trim() ? buildMembers(parseCsv(ui.import.text), { numberFrom: ui.import.numberFrom }) : null;
      ui.import.parsed = parsed;
      return { active: 'manage', content: V.importView({ parsed: parsed ? { ...parsed, numberFrom: ui.import.numberFrom } : { numberFrom: ui.import.numberFrom }, text: ui.import.text, result: ui.import.result }) };
    }
    case 'import-rides': {
      if (!manager) return notAvailable('Only the club manager can import rides.');
      const parsed = ui.rides.text.trim() ? buildRides(parseCsv(ui.rides.text)) : null;
      ui.rides.parsed = parsed;
      return { active: 'manage', content: V.importRidesView({ parsed, text: ui.rides.text, result: ui.rides.result, template: 'Ride,Date,Meeting place,Meeting time,Finish place,Miles', note: ui.rides.note }) };
    }
    case 'members': {
      if (!canSetLevels(me)) return notAvailable('Only the club manager and committee can manage members.');
      return { active: 'manage', content: V.membersView({ me, members: await store.listMembers() }) };
    }
    default:
      return { active: 'rides', content: V.messageView('Page not found', 'That page does not exist.') };
  }
}

async function render() {
  const token = ++renderToken;
  const scroll = window.scrollY;
  try {
    const signedOutBrowsing = !session && !ui.showSignin && ui.signin.step === 'email' && !ui.signin.error;
    const where = route().name;
    if (location.hash === '#/public' || (signedOutBrowsing && where === 'public')) {
      $app.innerHTML = V.publicRidesView({ rides: await store.listPublicRides(), openMonths: ui.openMonths.public });
      return;
    }
    if (signedOutBrowsing && where === 'news') {
      $app.innerHTML = V.authShell(V.newsView({ items: await store.listNews() }), html`<button class="btn primary small signin-chip" type="button" data-action="show-signin">Sign in</button>`);
      return;
    }
    if (signedOutBrowsing) {
      const news = await store.listNews().catch(() => []);
      $app.innerHTML = V.homeView({ signedIn: false, latestNews: news[0] });
      return;
    }
    if (!session) {
      $app.innerHTML = V.signInView(ui.signin);
      return;
    }
    realMe = await store.getMe();
    if (token !== renderToken) return;
    // The club manager can look at the app as another level would see it (screen only; the database still knows who they are).
    const viewAs = realMe.role === 'manager' && (store.mode === 'supabase' || window.__TVC_TEST_VIEW_AS) ? (readViewAs() || 'manager') : null;
    me = viewAs && viewAs !== 'manager'
      ? { ...realMe, role: viewAs === 'member' || viewAs === 'committee' ? 'rider' : viewAs, committee: viewAs === 'committee' }
      : realMe;
    if (!me.approved) {
      $app.innerHTML = V.pendingView({ me, error: ui.claimError });
      return;
    }
    if (!RIDER_FEATURES && me.role === 'rider') {
      $app.innerHTML = V.authShell(html`<h1 class="title">Road crew only</h1><p class="muted">This app is for road captains and the club manager at the moment. You can see the upcoming rides on the home page without signing in.</p>
        <div class="row-actions">${store.mode === 'demo' ? html`<button class="btn primary" type="button" data-action="demo-reset">Start the demo again</button>` : ''}<a class="btn outline" href="#/public">See upcoming rides</a><button class="btn ghost" type="button" data-action="signout">Sign out</button></div>`);
      return;
    }
    const r = route();
    const pg = await getPage(r);
    if (token !== renderToken) return;
    if (viewAs && (pg.active === 'rides' && r.name === 'rides' || pg.active === 'garage' && r.name === 'garage')) pg.content = html`${V.viewSwitcher(viewAs)}${pg.content}`;
    const pending = isManager(me.role) && store.mode === 'supabase' ? (await store.listMembers()).filter((m) => !m.approved).length : 0;
    $app.innerHTML = V.page({ me, active: pg.active, mode: store.mode, pending, viewAs }, pg.content);
    document.title = 'Thames Valley Chapter';
    if (ui.keepScroll) { window.scrollTo(0, scroll); ui.keepScroll = false; }
    applyRegFilter();
    applyOdoFilter();
    const focus = $app.querySelector('[autofocus]');
    if (focus) focus.focus();
  } catch (e) {
    if (token !== renderToken) return;
    console.error(e);
    $app.innerHTML = html`<main id="main"><h1 class="title">Something went wrong</h1><p class="muted">${e.message || 'Please try again.'}</p>
      <button class="btn primary" type="button" data-action="refresh">Try again</button>
      ${store.mode === 'supabase' ? html`<button class="btn ghost" type="button" data-action="signout">Sign out</button>` : ''}</main>`;
  }
}

/** Saves a file for the person: text (CSV) or bytes (Excel). */
function download(name, data, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[^\w .-]+/g, '');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const redraw = () => { ui.keepScroll = true; return render(); };

/** Search box and filter pills on the register: shows or hides rows without redrawing. */
function applyRegFilter() {
  const list = document.getElementById('reg-list');
  if (!list) return;
  const q = (document.getElementById('rsearch')?.value || '').trim().toLowerCase();
  const f = ui.regFilter || 'all';
  let shown = 0;
  list.querySelectorAll('.reg-row').forEach((row) => {
    const hit = (!q || row.dataset.search.includes(q)) && (f === 'all' || row.dataset.state === f);
    row.hidden = !hit;
    if (hit) shown += 1;
  });
  const none = document.getElementById('reg-none');
  if (none) none.hidden = shown > 0;
  document.querySelectorAll('[data-action="reg-filter"]').forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
function applyOdoFilter() {
  const list = document.getElementById('odo-list');
  if (!list) return;
  const f = ui.odo.filter || 'all';
  list.querySelectorAll('.odo-row').forEach((row) => { row.hidden = !(f === 'all' || row.dataset.state === f); });
  document.querySelectorAll('[data-action="odo-filter"]').forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

// ---------------------------------------------------------------------------
// Spreadsheets
// ---------------------------------------------------------------------------
let logoCache;
/** The club logo for the Excel front cover (a smaller copy of the app icon). */
async function logoBytes() {
  if (logoCache !== undefined) return logoCache;
  try { logoCache = new Uint8Array(await (await fetch('icons/icon-192.png')).arrayBuffer()); } catch { logoCache = null; }
  return logoCache;
}
const niceDay = (d) => { const [y, m, dd] = String(d).split('-'); return `${dd}/${m}/${y}`; };
/** One Excel file for the rides between two dates; with rideIds, only those rides. */
async function masterWorkbook(from, to, rideIds = null) {
  let [rides, people, incidents] = await Promise.all([store.rideSummaries(from, to), store.listAttendance(from, to), store.listIncidents(from, to)]);
  if (rideIds) {
    const keep = new Set(rideIds);
    rides = rides.filter((r) => keep.has(r.ride_id)); people = people.filter((p) => keep.has(p.ride_id)); incidents = incidents.filter((i) => keep.has(i.ride_id));
  }
  const yn = (b) => (b ? 'Yes' : 'No');
  const total = (k) => rides.reduce((n, r) => n + Number(r[k] || 0), 0);
  const one = rides.length === 1 ? rides[0] : null;
  const logo = await logoBytes();
  const cover = {
    name: 'Cover',
    cover: {
      image: logo ? { bytes: logo, width: 170, height: 170 } : null,
      lines: [
        { text: 'Thames Valley Chapter', style: 'title' },
        { text: one ? one.title : 'Ride data', style: 'subtitle' },
        null,
        one ? { text: 'Date of ride', style: 'label', value: one.ride_date, type: 'date' }
          : { text: 'Rides from', style: 'label', value: `${niceDay(from)} to ${niceDay(to)}` },
        one ? { text: 'Road captain', style: 'label', value: one.captain_name || 'Not set' } : { text: 'Rides', style: 'label', value: rides.length, type: 'number' },
        { text: 'Distance (miles)', style: 'label', value: one ? one.distance_miles ?? 'Not set' : total('distance_miles'), type: one && one.distance_miles == null ? 'text' : 'number' },
        { text: 'Riders', style: 'label', value: total('riders'), type: 'number' },
        { text: 'Pillions', style: 'label', value: total('pillions'), type: 'number' },
        { text: 'Guests', style: 'label', value: total('guests'), type: 'number' },
        { text: 'Total people', style: 'label', value: total('total_people'), type: 'number' },
        { text: 'Rider miles', style: 'label', value: total('rider_miles'), type: 'number' },
        { text: 'Incidents', style: 'label', value: total('incidents'), type: 'number' },
        null,
        { text: 'Downloaded', style: 'label', value: todayStr(), type: 'date' },
        { text: 'The Rides, Attendance and Incidents sheets hold the detail.' },
      ],
    },
  };
  return buildXlsx([
    cover,
    {
      name: 'Rides',
      columns: [
        { header: 'Date', type: 'date', width: 12 }, { header: 'Ride', width: 34 }, { header: 'Status', width: 11 }, { header: 'Road captain', width: 20 },
        { header: 'Distance (miles)', type: 'number', width: 15 }, { header: 'Said going', type: 'number' }, { header: "Said can't make it", type: 'number', width: 17 },
        { header: 'Going and came', type: 'number', width: 15 }, { header: 'Said going, did not come', type: 'number', width: 22 }, { header: 'Riders', type: 'number' },
        { header: 'Pillions', type: 'number' }, { header: 'Members', type: 'number' }, { header: 'Members not signed up', type: 'number', width: 21 }, { header: 'Guests', type: 'number' },
        { header: 'Total people', type: 'number' }, { header: 'Rider miles', type: 'number' }, { header: 'Incidents', type: 'number' }, { header: 'Register finished', width: 16 },
        { header: 'Reviewed by', width: 20 },
      ],
      rows: rides.map((r) => [r.ride_date, r.title, r.status, r.captain_name, r.distance_miles, r.pre_registered, r.declined, r.pre_registered_attended, r.no_shows,
        r.riders, r.pillions, r.members, r.walk_ins, r.guests, r.total_people, r.rider_miles, r.incidents, yn(r.register_closed), r.reviewed_at ? r.reviewed_by_name || 'Yes' : '']),
    },
    {
      name: 'Attendance',
      columns: [
        { header: 'Date', type: 'date', width: 12 }, { header: 'Ride', width: 34 }, { header: 'Ride distance (miles)', type: 'number', width: 20 }, { header: 'Name', width: 24 },
        { header: 'Role', width: 9 }, { header: 'Member or guest', width: 15 }, { header: 'Member number', width: 15 }, { header: 'HOG number', width: 13 },
        { header: 'HOG expiry', type: 'date', width: 12 }, { header: 'Signed up in advance', width: 19 }, { header: 'Travelling with', width: 20 }, { header: 'Bike', width: 30 },
        { header: 'Odometer start', type: 'number', width: 14 }, { header: 'Odometer end', type: 'number', width: 14 }, { header: 'Odometer miles', type: 'number', width: 14 },
      ],
      rows: people.map((p) => [p.ride_date, p.ride_title, p.ride_distance, p.name, p.role === 'pillion' ? 'Pillion' : 'Rider',
        p.role === 'pillion' ? 'Pillion' : (p.member_id || p.member_number ? 'Member' : 'Guest'), p.member_number, p.hog_number, p.hog_expiry,
        p.role === 'pillion' ? '' : yn(p.pre_registered), p.rides_with, p.bike_label, p.odo_start, p.odo_end,
        p.odo_start != null && p.odo_end != null ? p.odo_end - p.odo_start : null]),
    },
    {
      name: 'Incidents',
      columns: [{ header: 'Date', type: 'date', width: 12 }, { header: 'Ride', width: 34 }, { header: 'Type', width: 12 }, { header: 'People involved', width: 24 }, { header: 'What happened', width: 70 }, { header: 'Reported by', width: 20 }],
      rows: incidents.map((i) => [i.ride_date, i.ride_title, ({ accident: 'Accident', medical: 'Medical', breakdown: 'Breakdown', near_miss: 'Near miss', other: 'Other' })[i.kind] || i.kind, i.people, i.description, i.reported_by_name]),
    },
  ]);
}

function odometerWorkbook(report, round) {
  const statusText = { done: 'Done', due: 'Due', none: 'No reading yet' };
  return buildXlsx([
    {
      name: 'Odometer readings',
      columns: [
        { header: 'Member', width: 24 }, { header: 'Member number', width: 15 }, { header: 'HOG number', width: 13 }, { header: 'Bike', width: 30 }, { header: 'Number plate', width: 13 },
        { header: 'Latest reading (miles)', type: 'number', width: 21 }, { header: 'Date read', type: 'date', width: 12 }, { header: `Round ${round.label}`, width: 22 },
      ],
      rows: report.rows.map((r) => [r.member_name, r.member_number, r.hog_number, r.bike, r.reg, r.reading, r.read_on, statusText[r.status]]),
    },
    { name: 'No log-in yet', columns: [{ header: 'Member', width: 28 }, { header: 'Member number', width: 15 }], rows: report.noLogin.map((m) => [m.name, m.member_number]) },
    { name: 'No bike listed', columns: [{ header: 'Member', width: 28 }, { header: 'Member number', width: 15 }], rows: report.noBike.map((m) => [m.name, m.member_number]) },
  ]);
}

// ---------------------------------------------------------------------------
// Actions (buttons)
// ---------------------------------------------------------------------------
const actions = {
  tab(el) { ui.tab = el.dataset.tab; return redraw(); },

  /** "I'm going" / "Can't make it". Tapping the answer you already gave clears it. */
  async rsvp(el) {
    const { id, status, current } = el.dataset;
    const onPage = !!el.dataset.page;
    if (status === current) return act(() => store.withdraw(id), 'Answer cleared');
    if (status === 'not_going') return act(() => store.declineRide(id), "Thanks, we've noted you can't make it");
    const sel = onPage ? document.getElementById('bike') : null;
    const pil = onPage ? document.getElementById('pillion') : null;
    const bike = sel ? sel.value : (await store.listBikes()).find((b) => b.is_default)?.id;
    return act(() => store.signUp(id, bike || null, pil ? pil.value.trim() : null), "You're going");
  },

  'cancel-ride'(el) {
    if (!confirm('Cancel this ride? Riders who signed up will see that it has been cancelled.')) return;
    return act(() => store.setRideStatus(el.dataset.id, 'cancelled'), 'Ride cancelled');
  },
  'reinstate-ride'(el) { return act(() => store.setRideStatus(el.dataset.id, 'published'), 'Ride reinstated'); },

  // check-in
  checkin(el) {
    const id = route().arg;
    const { rider, name, bike, pillion } = el.dataset;
    return act(() => store.checkIn(id, { riderId: rider || null, name, bikeLabel: bike, pillion: pillion || null }), `${name} checked in`);
  },
  'undo-checkin'(el) { return act(() => store.undoCheckIn(el.dataset.id), 'Check-in removed'); },
  'register-toggle'(el) {
    return act(() => store.setRegisterClosed(el.dataset.id, false), 'Register reopened');
  },
  'finish-open'() { ui.modal = { type: 'finish' }; return redraw(); },
  'incident-open'() { ui.modal = { type: 'incident' }; return redraw(); },
  'incident-delete'(el) {
    if (!confirm('Delete this incident report? This cannot be undone.')) return;
    return act(() => store.deleteIncident(el.dataset.id), 'Incident deleted');
  },
  'reg-filter'(el) { ui.regFilter = el.dataset.filter; applyRegFilter(); },
  'pillion-open'(el) {
    ui.modal = { type: 'pillion', id: el.dataset.id, name: el.dataset.name, phone: el.dataset.phone, en: el.dataset.en, ep: el.dataset.ep, who: el.dataset.who, has: !!el.dataset.has };
    return redraw();
  },
  'pillion-remove'(el) { ui.modal = null; return act(() => store.setPillion(el.dataset.id, ''), 'Pillion removed'); },
  'odo-open'(el) {
    ui.modal = { type: 'odo', id: el.dataset.id, start: el.dataset.start, end: el.dataset.end, who: el.dataset.who };
    return redraw();
  },
  'walkup-open'() { ui.modal = { type: 'walkup', mode: 'member', pick: null }; return redraw(); },
  'walkup-mode'(el) { ui.modal = { type: 'walkup', mode: el.dataset.mode, pick: null }; return redraw(); },
  'dir-pick'(el) {
    ui.modal.pick = { member_number: el.dataset.number, full_name: el.dataset.name, hog_number: el.dataset.hog, hog_expiry: el.dataset.exp };
    return redraw().then(() => document.querySelector('#wb')?.focus());
  },
  'dir-unpick'() { ui.modal.pick = null; return redraw(); },

  // garage
  'bike-add'() { ui.modal = { type: 'bike', bike: null }; return redraw(); },
  async 'bike-edit'(el) {
    ui.modal = { type: 'bike', bike: (await store.listBikes()).find((b) => b.id === el.dataset.id) };
    return redraw();
  },
  'bike-default'(el) { return act(() => store.setDefaultBike(el.dataset.id), 'Default bike updated'); },
  'bike-delete'(el) {
    if (!confirm(`Remove ${el.dataset.name}? Its odometer readings and photo go with it, and it is taken off any rides you're signed up to.`)) return;
    return act(() => store.deleteBike(el.dataset.id), 'Bike removed');
  },
  async 'photo-open'(el) {
    const b = (await store.listBikes()).find((x) => x.id === el.dataset.id);
    ui.modal = { type: 'photo', id: b.id, name: b.make_model, photo_url: b.photo_url };
    return redraw();
  },
  'photo-remove'(el) { ui.modal = null; return act(() => store.removeBikePhoto(el.dataset.id), 'Photo removed'); },
  async 'reading-open'(el) {
    ui.modal = { type: 'reading', id: el.dataset.id, name: el.dataset.name, today: todayStr(), history: (await store.listReadings(el.dataset.id)).slice(0, 8) };
    return redraw();
  },
  async 'reading-delete'(el) {
    if (!confirm('Delete this reading?')) return;
    try {
      await store.deleteReading(el.dataset.id);
      ui.modal.history = (await store.listReadings(el.dataset.bike)).slice(0, 8);
      toast('Reading deleted');
    } catch (e) { fail(e); }
    return redraw();
  },
  'modal-close'() { ui.modal = null; return redraw(); },
  'meetings-all'() { ui.meetingsAll = !ui.meetingsAll; return redraw(); },
  'email-remove-person'(el) { saveMailDraft(); ui.mail.people = (ui.mail.people || []).filter((p) => p.member_number !== el.dataset.number); return redraw(); },
  'cancel-go'(el) { ui.nextModal = { type: 'cancel', id: el.dataset.id, reason: 'weather' }; location.hash = '#/ride/' + el.dataset.id; },
  'cancel-open'(el) { ui.modal = { type: 'cancel', id: el.dataset.id, reason: 'weather' }; return redraw(); },
  async 'meeting-reply'(el) {
    const mine = (await store.listMeetingReplies()).find((r) => r.meeting_id === el.dataset.id && r.member_id === me.id);
    const attending = el.dataset.attending === '1';
    ui.openMeeting = el.dataset.id;
    return act(() => store.setMeetingReply(el.dataset.id, mine?.attending === attending ? null : attending), mine?.attending === attending ? 'Answer cleared' : attending ? "You're attending" : "Thanks, we've noted you can't make it");
  },
  'meeting-add'() { ui.meetingAdding = true; ui.meetingEditing = null; return redraw().then(() => document.getElementById('md')?.focus()); },
  'meeting-edit'(el) { ui.meetingEditing = el.dataset.id; ui.meetingAdding = false; return redraw(); },
  'meeting-cancel'() { ui.meetingEditing = null; ui.meetingAdding = false; return redraw(); },
  'meeting-delete'(el) {
    if (!confirm('Delete this meeting?')) return;
    return act(() => store.deleteMeeting(el.dataset.id), 'Meeting deleted');
  },
  'meeting-ics'(el) {
    const m = (ui.meetings || []).find((x) => x.id === el.dataset.id);
    if (!m) return;
    const d = m.meet_on.replace(/-/g, '');
    const t = (m.meet_time || '19:00').slice(0, 5).replace(':', '');
    const end = String(Number(t.slice(0, 2)) + 2).padStart(2, '0') + t.slice(2);
    const esc = (s) => String(s || '').replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Thames Valley Chapter//Ride app//EN', 'BEGIN:VEVENT',
      `UID:${m.id}@thames-valley-chapter`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      m.meet_time ? `DTSTART;TZID=Europe/London:${d}T${t}00` : `DTSTART;VALUE=DATE:${d}`,
      m.meet_time ? `DTEND;TZID=Europe/London:${d}T${Number(end.slice(0, 2)) > 23 ? '2359' : end}00` : '',
      `SUMMARY:${esc(m.title)}`, `LOCATION:${esc(m.place)}`, m.notes ? `DESCRIPTION:${esc(m.notes)}` : '',
      'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
    download(`${m.title} ${m.meet_on}.ics`, ics, 'text/calendar;charset=utf-8');
  },
  'news-edit'(el) { ui.newsEditing = el.dataset.id; return redraw(); },
  'news-cancel'() { ui.newsEditing = null; return redraw(); },
  'news-delete'(el) {
    if (!confirm('Delete this news item? This cannot be undone.')) return;
    return act(() => store.deleteNews(el.dataset.id), 'News deleted');
  },
  'menu-toggle'(el) {
    const menu = document.getElementById('user-menu');
    if (!menu) return;
    const open = menu.hidden;
    menu.hidden = !open;
    el.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('.um-item')?.focus();
  },
  'modal-backdrop'(el, ev) { if (ev.target === el) { ui.modal = null; return redraw(); } },

  // manager
  'range-year'() { Object.assign(ui.summary, { from: `${thisYear}-01-01`, to: todayStr() }); return render(); },
  'range-all'() { Object.assign(ui.summary, { from: addDays(todayStr(), -365), to: todayStr() }); return render(); },
  'sum-filter'(el) { ui.summary.filter = el.dataset.filter; return redraw(); },
  'pick-last'(el) {
    const done = (ui.summary.rows || []).filter((r) => r.ride_date <= todayStr() && r.status !== 'cancelled')
      .sort((a, b) => b.ride_date.localeCompare(a.ride_date)).slice(0, Number(el.dataset.n) || 6);
    ui.summary.selected = new Set(done.map((r) => r.ride_id)); return redraw();
  },
  'pick-new'() { ui.summary.selected = new Set((ui.summary.rows || []).filter(isNewToReview).map((r) => r.ride_id)); return redraw(); },
  'pick-none'() { ui.summary.selected = new Set(); return redraw(); },
  async 'xlsx-master'() {
    try {
      const bytes = await masterWorkbook(ui.summary.from, ui.summary.to);
      download(`Thames Valley ride data ${ui.summary.from} to ${ui.summary.to}.xlsx`, bytes, XLSX_TYPE);
      toast('Excel file downloaded');
    } catch (e) { fail(e); }
  },
  async 'xlsx-selected'() {
    const chosen = (ui.summary.rows || []).filter((r) => ui.summary.selected.has(r.ride_id));
    if (!chosen.length) return;
    const dates = chosen.map((r) => r.ride_date).sort();
    try {
      const bytes = await masterWorkbook(dates[0], dates[dates.length - 1], chosen.map((r) => r.ride_id));
      download(chosen.length === 1 ? `Thames Valley ride ${chosen[0].ride_date} ${chosen[0].title}.xlsx` : `Thames Valley ${chosen.length} rides ${dates[0]} to ${dates[dates.length - 1]}.xlsx`, bytes, XLSX_TYPE);
      toast('Excel file downloaded');
    } catch (e) { fail(e); }
  },
  async 'xlsx-ride'(el) {
    const { id, date } = el.dataset;
    try {
      const title = (await store.getRide(id))?.ride.title || 'ride';
      download(`Thames Valley ride ${date} ${title}.xlsx`, await masterWorkbook(date, date, [id]), XLSX_TYPE);
      toast('Excel file downloaded');
    } catch (e) { fail(e); }
  },
  review(el) {
    const on = el.dataset.on === '1';
    return act(() => store.markReviewed(el.dataset.id, on), on ? 'Marked as reviewed' : 'Marked as new');
  },
  'xlsx-odometer'() {
    const { report, round } = ui.odo.last || {};
    if (!report) return;
    download(`Thames Valley odometer round ${round.label}.xlsx`, odometerWorkbook(report, round), XLSX_TYPE);
    toast('Excel file downloaded');
  },
  'odo-filter'(el) { ui.odo.filter = el.dataset.filter; applyOdoFilter(); },
  async 'csv-attendance'() {
    const rows = await store.listAttendance(ui.report.from, ui.report.to);
    const header = ['Date', 'Ride', 'Name', 'Role', 'Member number', 'Travelling with', 'Bike', 'Odometer start', 'Odometer end', 'Miles', 'HOG number', 'HOG expiry'];
    const data = rows.map((r) => [
      r.ride_date, r.ride_title, r.name, r.role === 'pillion' ? 'Pillion' : 'Rider', r.member_number, r.rides_with, r.bike_label,
      r.odo_start, r.odo_end, r.odo_start != null && r.odo_end != null ? r.odo_end - r.odo_start : null, r.hog_number, r.hog_expiry,
    ]);
    download(`attendance ${ui.report.from} to ${ui.report.to}.csv`, toCsv(header, data));
  },
  async 'csv-totals'() {
    const totals = summariseAttendance(await store.listAttendance(ui.report.from, ui.report.to));
    const header = ['Name', 'Member', 'Rides', 'As rider', 'As pillion', 'Miles'];
    download(`totals ${ui.report.from} to ${ui.report.to}.csv`, toCsv(header, totals.map((p) => [p.name, p.guest || p.pillionOnly ? 'No' : 'Yes', p.rides, p.asRider, p.asPillion, p.miles])));
  },
  async 'import-go'() {
    const members = ui.import.parsed?.members || [];
    if (!members.length) return;
    if (!confirm(`Import ${members.length} members? Existing members with the same number will be updated.`)) return;
    try {
      ui.import.result = await store.importDirectory(members);
      ui.import.text = ''; ui.import.parsed = null;
      toast('Member list imported');
    } catch (e) { fail(e); }
    return render();
  },
  'rides-template'() { download('rides example.csv', `\uFEFF${RIDES_TEMPLATE}`); },
  async 'rides-go'() {
    const list = ui.rides.parsed?.rides || [];
    if (!list.length) return;
    if (!confirm(`Post ${list.length} rides? They will be visible to everyone straight away.`)) return;
    try {
      ui.rides.result = await store.importRides(list);
      ui.rides.text = ''; ui.rides.parsed = null;
      toast('Rides posted');
    } catch (e) { fail(e); }
    return render();
  },
  approve(el) { return act(() => store.approveMember(el.dataset.id), 'Member approved'); },

  // sign-in
  'show-signin'() {
    ui.showSignin = true;
    if (location.hash && location.hash !== '#/') { location.hash = '#/'; return; } // the hash change draws the sign-in screen
    return render();
  },
  'go-home'() {
    ui.showSignin = false; ui.modal = null; ui.signin = { step: 'email', email: '', name: '', error: '' };
    if (location.hash === '#/' || location.hash === '') return render();
    location.hash = '#/';
  },
  'hide-signin'() { ui.showSignin = false; ui.signin = { step: 'email', email: '', name: '', error: '' }; return render(); },
  'signin-restart'() { ui.signin = { step: 'email', email: ui.signin.email, name: ui.signin.name, error: '' }; return render(); },
  refresh() { return render(); },
  async signout() { await store.signOut(); session = null; me = null; ui.showSignin = false; ui.signin = { step: 'email', email: '', name: '', error: '' }; location.hash = '#/'; return render(); },

  'view-as'(el) {
    try { if (el.dataset.level === 'manager') localStorage.removeItem('tvc-view-as'); else localStorage.setItem('tvc-view-as', el.dataset.level); } catch { /* private mode */ }
    toast(`Now viewing as ${el.dataset.level === 'manager' ? 'club manager' : el.textContent.trim().toLowerCase()}`);
    return render();
  },

  // demo only
  'demo-level'(el) { store.demo.setLevel(el.dataset.level); toast(`Now viewing as ${el.textContent.trim().toLowerCase()}`); location.hash = '#/garage'; return render(); },
  'demo-reset'() {
    if (!confirm('Reset all the sample data?')) return;
    store.demo.reset(); ui.modal = null; toast('Sample data reset'); location.hash = '#/'; return render();
  },
};

document.addEventListener('click', (ev) => {
  // close the account menu when tapping anywhere else
  const menu = document.getElementById('user-menu');
  if (menu && !menu.hidden && !ev.target.closest('.avatar-wrap')) {
    menu.hidden = true;
    document.querySelector('.avatar[aria-expanded]')?.setAttribute('aria-expanded', 'false');
  }
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { if (el.tagName === 'A') ev.preventDefault(); Promise.resolve(fn(el, ev)).catch(fail); }
});

// ---------------------------------------------------------------------------
// Forms and field changes
// ---------------------------------------------------------------------------
const wholeMiles = (v, max) => {
  const t = String(v ?? '').trim();
  if (t === '') return { value: null };
  const n = parseMiles(t);
  return n == null || n > max ? { error: true } : { value: n };
};

const forms = {
  async signin(f) {
    ui.signin.email = String(f.get('email')).trim();
    ui.signin.name = String(f.get('name') || '').trim();
    ui.signin.error = '';
    try {
      await store.sendCode(ui.signin.email, ui.signin.name);
      ui.signin.step = 'code';
    } catch (e) { ui.signin.error = e.message; }
    return render();
  },
  async verify(f) {
    ui.signin.error = '';
    try {
      await store.verifyCode(ui.signin.email, String(f.get('code')).trim());
      // the auth listener redraws
    } catch (e) { ui.signin.error = e.message; return render(); }
  },
  async claim(f) {
    ui.claimError = '';
    try {
      const matched = await store.claimMembership(String(f.get('member_number')));
      if (!matched) ui.claimError = "We couldn't match that number to your email address. Check both, or wait for the club manager to approve you.";
      else toast('Membership linked. Welcome!');
    } catch (e) { ui.claimError = e.message; }
    return render();
  },
  pillion(f) {
    ui.modal = null;
    return act(() => store.setPillion(f.get('id'), {
      name: String(f.get('name') || '').trim(), phone: String(f.get('phone') || '').trim(),
      emergencyName: String(f.get('emergency_name') || '').trim(), emergencyPhone: String(f.get('emergency_phone') || '').trim(),
    }), 'Pillion saved');
  },
  odo(f) {
    const num = (v) => { const t = String(v || '').replace(/[,\s]/g, ''); return t === '' ? null : Number(t); };
    const start = num(f.get('start'));
    const end = num(f.get('end'));
    if ([start, end].some((n) => n != null && (!Number.isInteger(n) || n < 0 || n > 9999999))) { toast('Enter whole miles, e.g. 12450', true); return; }
    if (start != null && end != null && end < start) { toast('The end reading is lower than the start', true); return; }
    ui.modal = null;
    return act(() => store.setOdometer(f.get('id'), start, end), 'Odometer saved');
  },
  incident(f) {
    const description = String(f.get('description') || '').trim();
    if (!description) { toast('Say what happened', true); return; }
    ui.modal = null;
    return act(() => store.addIncident(route().arg, { kind: f.get('kind'), people: String(f.get('people') || '').trim(), description }), 'Incident reported');
  },
  finish(f) {
    const d = wholeMiles(f.get('distance'), 2000);
    if (d.error) { toast('Enter the distance as whole miles, e.g. 62', true); return; }
    ui.modal = null;
    return act(() => store.finishRide(f.get('id'), d.value), 'Ride finished and saved');
  },
  reading(f) {
    const reading = parseMiles(f.get('reading'));
    const readOn = String(f.get('read_on') || '');
    if (reading == null) { toast('Enter the miles as a whole number, e.g. 12450', true); return; }
    if (!readOn || readOn > todayStr()) { toast('Choose today or an earlier date', true); return; }
    const latest = ui.modal?.history?.[0];
    if (latest && reading < latest.reading && readOn >= latest.read_on
      && !confirm(`That is lower than your last reading (${latest.reading.toLocaleString('en-GB')} miles). Save it anyway?`)) return;
    const bikeId = f.get('id');
    ui.modal = null;
    return act(() => store.addReading(bikeId, reading, readOn), 'Reading saved');
  },
  report(f) {
    const from = String(f.get('from'));
    const to = String(f.get('to'));
    if (from > to) { toast('The start date is after the end date', true); return; }
    ui.report = { from, to };
    return render();
  },
  'summary-range'(f) {
    const from = String(f.get('from'));
    const to = String(f.get('to'));
    if (from > to) { toast('The start date is after the end date', true); return; }
    Object.assign(ui.summary, { from, to });
    return render();
  },
  async email(f) {
    saveMailDraft();
    const m = ui.mail;
    const audience = String(f.get('audience') || 'everyone');
    const subject = String(f.get('subject') || '').trim();
    const body = String(f.get('body') || '').trim();
    const people = m.people || [];
    if (audience === 'individuals' && !people.length) { toast('Choose at least one person', true); return; }
    if (!subject || !body) { toast('Add a subject and a message', true); return; }
    const n = audience === 'individuals' ? people.length : m.counts?.[audience] ?? 0;
    const who = audience === 'individuals' ? (people.length === 1 ? people[0].full_name : `${people.length} people`) : ({ everyone: 'everyone', captains: 'all road captains', committee: 'the committee' })[audience];
    if (!n) { toast('Nobody to send to in that group yet', true); return; }
    if (!confirm(`Send "${subject}" to ${who}${audience === 'individuals' ? '' : ` (${n} ${n === 1 ? 'person' : 'people'})`}?`)) return;
    try {
      await store.queueEmail({ audience, members: people.map((p) => p.member_number), subject, body });
      ui.mail = { open: true };
      toast((window.APP_CONFIG || {}).EMAIL_READY ? 'Email sent' : 'Email queued. It goes out once the email sender is set up');
    } catch (e) { fail(e); }
    return redraw();
  },
  cancel(f) {
    const reason = String(f.get('reason') || 'weather');
    const note = String(f.get('note') || '').trim();
    if (reason === 'other' && !note) { toast('Say why the ride is cancelled', true); return; }
    if (!confirm('Cancel this ride and email everyone in the club?')) return;
    const id = f.get('id');
    ui.modal = null;
    return act(async () => {
      const n = await store.cancelRide(id, reason, note);
      toast(n ? `Ride cancelled. Email to ${n} ${n === 1 ? 'person' : 'people'} queued` : 'Ride cancelled');
    });
  },
  meeting(f, form) {
    const row = { title: String(f.get('title') || '').trim(), meet_on: String(f.get('meet_on') || ''), meet_time: String(f.get('meet_time') || ''), place: String(f.get('place') || '').trim(), notes: String(f.get('notes') || '').trim() };
    if (!row.title || !row.meet_on || !row.place) { toast('Add what, the date and where', true); return; }
    const id = form.dataset.id || undefined;
    ui.meetingEditing = null; ui.meetingAdding = false;
    return act(() => store.saveMeeting(row, id), id ? 'Meeting updated' : 'Meeting added');
  },
  news(f, form) {
    const row = { title: String(f.get('title') || '').trim(), body: String(f.get('body') || '').trim(), published_on: String(f.get('published_on') || todayStr()) };
    if (!row.title || !row.body) { toast('Add a headline and a message', true); return; }
    const id = form.dataset.id || undefined;
    ui.newsEditing = null;
    return act(() => store.saveNews(row, id), id ? 'News updated' : 'News posted');
  },
  profile(f) {
    return act(() => store.updateMe(Object.fromEntries(f)), 'Details saved');
  },
  bike(f) {
    const id = f.get('id');
    const row = { make_model: String(f.get('make_model')).trim(), reg: cleanReg(f.get('reg')), year: String(f.get('year') || '').trim(), colour: String(f.get('colour') || '').trim() };
    if (!row.make_model || !row.reg) { toast('Add the make, model and number plate', true); return; }
    const odoText = String(f.get('odo') || '').trim();
    const reading = odoText ? parseMiles(odoText) : null;
    const readOn = String(f.get('odo_date') || todayStr());
    if (odoText && reading == null) { toast('Enter the odometer as whole miles, e.g. 12450', true); return; }
    if (readOn > todayStr()) { toast('The reading date cannot be in the future', true); return; }
    ui.modal = null;
    return act(async () => {
      const saved = await store.saveBike(row, id || undefined);
      if (reading != null) await store.addReading(saved?.id || id, reading, readOn);
    }, reading != null ? 'Bike and reading saved' : 'Bike saved');
  },
  walkup(f) {
    const id = route().arg;
    const text = (k) => String(f.get(k) || '').trim();
    let who;
    if (f.get('mode') === 'member') {
      const number = f.get('number');
      if (!number) { toast('Find and choose a member first', true); return; }
      const name = ui.modal.pick?.full_name || `Member ${number}`;
      who = { memberNumber: number, name, bikeLabel: text('bike_text'), pillion: text('pillion') || null };
    } else {
      const name = text('name');
      if (!name) { toast('Add a name', true); return; }
      who = { riderId: null, name, bikeLabel: text('bike_text'), pillion: text('pillion') || null, phone: text('phone'), emergencyName: text('emergency_name'), emergencyPhone: text('emergency_phone') };
    }
    ui.modal = null;
    return act(() => store.checkIn(id, who), `${who.name} checked in`);
  },
  async ride(f, form, ev) {
    const intent = ev.submitter?.value || 'save';
    const id = form.dataset.id || undefined;
    const row = Object.fromEntries(f);
    delete row.intent;
    const miles = wholeMiles(row.distance_miles, 2000);
    if (miles.error) { toast('Enter the distance as whole miles, e.g. 60', true); return; }
    row.distance_miles = miles.value;
    row.status = intent === 'publish' ? 'published' : intent === 'draft' ? 'draft' : (id ? undefined : 'published');
    try {
      if (!row.status) {
        // keep whatever status the ride already has (editing a published or cancelled ride)
        row.status = (await store.getRide(id)).ride.status;
      }
      const saved = await store.saveRide(row, id);
      toast(intent === 'draft' ? 'Draft saved' : id ? 'Ride updated' : 'Ride published');
      location.hash = `#/ride/${saved.id}`;
    } catch (e) { fail(e); }
  },
};

document.addEventListener('submit', (ev) => {
  const form = ev.target.closest('[data-form]');
  if (!form) return;
  ev.preventDefault();
  const fn = forms[form.dataset.form];
  if (!fn) return;
  const btn = form.querySelector('button[type=submit]');
  Promise.resolve(fn(new FormData(form), form, ev)).catch(fail).finally(() => { if (btn) btn.disabled = false; });
  // stop double taps while the request is running
  form.querySelectorAll('button[type=submit]').forEach((b) => { b.disabled = true; });
  setTimeout(() => form.querySelectorAll('button[type=submit]').forEach((b) => { b.disabled = false; }), 1500);
});

document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]');
  if (!el) return;
  const kind = el.dataset.change;
  if (kind === 'set-bike') {
    // only matters if already going; otherwise the choice is used when tapping "I'm going"
    store.getRide(el.dataset.id).then((d) => (d?.ride.my_signup?.status === 'going' ? act(() => store.setSignupBike(el.dataset.id, el.value), 'Bike updated') : null)).catch(fail);
  } else if (kind === 'set-pillion') {
    store.getRide(el.dataset.id).then((d) => (d?.ride.my_signup?.status === 'going' ? act(() => store.setSignupPillion(el.dataset.id, el.value.trim()), 'Pillion saved') : null)).catch(fail);
  } else if (kind === 'import-file' || kind === 'rides-file') {
    const file = el.files?.[0];
    if (!file) return;
    if (file.size > 3_000_000) { toast('That file is too big', true); return; }
    fileToCsvText(file).then(({ text, note }) => {
      if (kind === 'import-file') { ui.import.text = text; ui.import.result = null; } else { ui.rides.text = text; ui.rides.result = null; ui.rides.note = note; }
      return render();
    }).catch(fail);
  } else if (kind === 'import-text') {
    ui.import.text = el.value; ui.import.result = null; render();
  } else if (kind === 'rides-text') {
    ui.rides.text = el.value; ui.rides.result = null; ui.rides.note = ''; render();
  } else if (kind === 'import-number') {
    ui.import.numberFrom = el.value; render();
  } else if (kind === 'email-audience') {
    saveMailDraft(); ui.mail.audience = el.value; redraw();
  } else if (kind === 'email-add-person') {
    if (!el.value) return;
    saveMailDraft();
    const opt = el.selectedOptions[0];
    ui.mail.people = [...(ui.mail.people || []), { member_number: el.value, full_name: opt?.dataset.name || el.value }];
    redraw().then(() => document.getElementById('ep')?.focus());
  } else if (kind === 'cancel-reason') {
    ui.modal = { ...ui.modal, reason: el.value }; redraw();
  } else if (kind === 'sum-pick') {
    if (el.checked) ui.summary.selected.add(el.dataset.id); else ui.summary.selected.delete(el.dataset.id);
    redraw();
  } else if (kind === 'level') {
    act(() => store.setLevel(el.dataset.id, el.value), 'Level updated');
  } else if (kind === 'odo-round') {
    ui.odo.round = el.value; render();
  } else if (kind === 'bike-photo') {
    const file = el.files?.[0];
    if (!file) return;
    const id = el.dataset.id;
    shrinkPhoto(file, store.mode === 'demo' ? { maxEdge: 640, quality: 0.7 } : { maxEdge: 1200, quality: 0.8 })
      .then((img) => store.setBikePhoto(id, img))
      .then(() => { ui.modal = null; toast('Photo saved'); return redraw(); })
      .catch(fail);
  }
});

let dirTimer;
let dirSeq = 0;
document.addEventListener('input', (ev) => {
  const kind = ev.target.dataset?.input;
  if (kind === 'dir-search') {
    const q = ev.target.value;
    clearTimeout(dirTimer);
    const seq = ++dirSeq;
    dirTimer = setTimeout(async () => {
      const box = document.getElementById('dir-results');
      if (!box) return;
      try {
        const list = q.trim().length >= 2 ? await store.searchDirectory(q) : [];
        if (seq !== dirSeq) return; // a newer search has started
        const done = new Set((ui.regRows || []).filter((r) => r.checkin).flatMap((r) => [r.member_number, r.rider_id].filter(Boolean)));
        box.innerHTML = V.directoryResults(list, q, done).toString();
      } catch (e) { fail(e); }
    }, 250);
  } else if (kind === 'reg-search') {
    applyRegFilter();
  } else if (kind === 'member-search') {
    const q = ev.target.value.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('#member-list .member-row').forEach((row) => {
      const hit = !q || row.dataset.search.includes(q);
      row.hidden = !hit;
      if (hit) shown += 1;
    });
    const none = document.getElementById('member-none');
    if (none) none.hidden = shown > 0;
  }
});

// Remember which months someone has opened or shut, so a redraw keeps them that way.
document.addEventListener('toggle', (ev) => {
  const el = ev.target;
  if (el.matches?.('details.manage-section')) { ui.manageOpen[el.dataset.section] = el.open; return; }
  if (el.matches?.('details[data-fold]')) { ui.folds[el.dataset.fold] = el.open; return; }
  if (el.matches?.('details[data-panel="email"]')) { ui.mail ||= {}; ui.mail.open = el.open; return; }
  if (el.matches?.('details.meet')) { if (el.open) ui.openMeeting = el.dataset.meeting; else if (ui.openMeeting === el.dataset.meeting) ui.openMeeting = null; return; }
  if (!el.matches?.('details.month-group')) return;
  const where = !session || location.hash === '#/public' ? 'public' : ui.tab;
  (ui.openMonths[where] ||= {})[el.dataset.month] = el.open;
}, true);

document.addEventListener('keydown', (ev) => {
  const menu = document.getElementById('user-menu');
  if (ev.key === 'Escape' && menu && !menu.hidden) {
    menu.hidden = true;
    const btn = document.querySelector('.avatar[aria-expanded]');
    btn?.setAttribute('aria-expanded', 'false'); btn?.focus();
    return;
  }
  if (ev.key === 'Escape' && ui.modal) { ui.modal = null; redraw(); }
});

window.addEventListener('hashchange', () => { ui.modal = ui.nextModal || null; ui.nextModal = null; window.scrollTo(0, 0); render(); });

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
async function boot() {
  // Sign-in links come back with tokens or errors in the address; keep them out of the router.
  const authError = /error_description=([^&]+)/.exec(location.hash);
  try {
    store = await createStore();
    session = await store.init();
  } catch (e) {
    console.error(e);
    $app.innerHTML = html`<main id="main"><h1 class="title">Can't start</h1><p class="muted">${e.message}</p></main>`;
    return;
  }
  if (authError) ui.signin.error = decodeURIComponent(authError[1].replace(/\+/g, ' '));
  if (location.hash && !location.hash.startsWith('#/')) history.replaceState(null, '', location.pathname + location.search + '#/');
  store.onAuthChange(async (s) => {
    const wasOut = !session;
    session = s;
    if (!s) { render(); return; }
    if (wasOut) { if (location.hash && !location.hash.startsWith('#/')) location.hash = '#/'; render(); }
  });
  await render();
}
boot();
