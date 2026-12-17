// App shell: routing, event handling and rendering. Screens live in views.js, data in the stores.
import { createStore } from './store.js';
import { RIDER_FEATURES, isStaff, isManager, todayStr, cleanReg, summariseAttendance } from './shared.js';
import { parseCsv, buildMembers, toCsv } from './csv.js';
import { html } from './ui.js';
import * as V from './views.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

let store;
let me = null;
let session = null;
const ui = {
  tab: 'upcoming', modal: null, signin: { step: 'email', email: '', name: '', error: '' },
  claimError: '', report: { from: `${new Date().getFullYear()}-01-01`, to: todayStr() }, import: { text: '', result: null },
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
  await render();
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function route() {
  const h = location.hash;
  if (!h.startsWith('#/')) return { name: 'rides', arg: null };
  const [name, arg] = h.slice(2).split('?')[0].split('/');
  return { name: name || 'rides', arg: arg || null };
}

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
      return { active: 'rides', content: V.rideView({ me, ride: data.ride, going: data.going, bikes }) };
    }
    case 'checkin': {
      if (!staff) return { active: 'rides', content: V.messageView('Not available', 'Check-in is for road captains and the club manager.') };
      if (!r.arg) return { active: 'checkin', content: V.checkinIndexView({ rides: await store.listRides() }) };
      const reg = await store.getRegister(r.arg);
      if (!reg) return { active: 'checkin', content: V.messageView('Ride not found', 'That ride is no longer available.') };
      ui.regRows = reg.rows;
      return { active: 'checkin', content: V.registerView({ me, reg }, ui) };
    }
    case 'garage': {
      const [bikes, stats, rides, members] = await Promise.all([
        store.listBikes(), store.myStats(), store.listRides(), manager ? store.listMembers() : [],
      ]);
      const signedUp = rides.filter((x) => x.ride_date >= todayStr() && x.my_signup && x.status !== 'cancelled').length;
      const pending = members.filter((m) => !m.approved).length;
      return { active: 'garage', content: V.garageView({ me, bikes, stats, signedUp, pending, mode: store.mode }, ui) };
    }
    case 'new':
    case 'edit': {
      if (!manager) return { active: 'rides', content: V.messageView('Not available', 'Only the club manager can post rides.') };
      const [members, data] = await Promise.all([store.listMembers(), r.name === 'edit' ? store.getRide(r.arg) : null]);
      if (r.name === 'edit' && !data) return { active: 'rides', content: V.messageView('Ride not found', 'It may have been removed.') };
      return { active: 'new', content: V.rideFormView({ ride: data?.ride, members }) };
    }
    case 'reports': {
      if (!manager) return { active: 'rides', content: V.messageView('Not available', 'Only the club manager can see reports.') };
      const rows = await store.listAttendance(ui.report.from, ui.report.to);
      return { active: 'garage', content: V.reportsView({ rows, from: ui.report.from, to: ui.report.to }) };
    }
    case 'import': {
      if (!manager) return { active: 'rides', content: V.messageView('Not available', 'Only the club manager can import members.') };
      const parsed = ui.import.text.trim() ? buildMembers(parseCsv(ui.import.text)) : null;
      ui.import.parsed = parsed;
      return { active: 'garage', content: V.importView({ parsed, text: ui.import.text, result: ui.import.result }) };
    }
    case 'members': {
      if (!manager) return { active: 'rides', content: V.messageView('Not available', 'Only the club manager can manage members.') };
      return { active: 'garage', content: V.membersView({ me, members: await store.listMembers() }) };
    }
    default:
      return { active: 'rides', content: V.messageView('Page not found', 'That page does not exist.') };
  }
}

async function render() {
  const token = ++renderToken;
  const scroll = window.scrollY;
  try {
    if (location.hash === '#/public' || (!session && !ui.showSignin && ui.signin.step === 'email' && !ui.signin.error)) {
      $app.innerHTML = V.publicRidesView({ rides: await store.listPublicRides() });
      return;
    }
    if (!session) {
      $app.innerHTML = V.signInView(ui.signin);
      return;
    }
    me = await store.getMe();
    if (token !== renderToken) return;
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
    const pending = isManager(me.role) && store.mode === 'supabase' ? (await store.listMembers()).filter((m) => !m.approved).length : 0;
    $app.innerHTML = V.page({ me, active: pg.active, mode: store.mode, pending }, pg.content);
    document.title = 'Thames Valley Chapter';
    if (ui.keepScroll) { window.scrollTo(0, scroll); ui.keepScroll = false; }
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
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[^\w .-]+/g, '');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const redraw = () => { ui.keepScroll = true; return render(); };

// ---------------------------------------------------------------------------
// Actions (buttons)
// ---------------------------------------------------------------------------
const actions = {
  tab(el) { ui.tab = el.dataset.tab; return redraw(); },

  async 'toggle-going'(el) {
    const id = el.dataset.id;
    if (el.dataset.going) return act(() => store.withdraw(id), 'Removed from this ride');
    const bike = (await store.listBikes()).find((b) => b.is_default);
    return act(() => store.signUp(id, bike?.id, null), "You're going");
  },
  async go(el) {
    const sel = document.getElementById('bike');
    const pil = document.getElementById('pillion');
    return act(() => store.signUp(el.dataset.id, sel ? sel.value : null, pil ? pil.value.trim() : null), "You're going");
  },
  withdraw(el) { return act(() => store.withdraw(el.dataset.id), 'Removed from this ride'); },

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
    const closing = !el.dataset.closed;
    if (closing && !confirm('Close the register? Only the club manager can change it afterwards.')) return;
    return act(() => store.setRegisterClosed(el.dataset.id, closing), closing ? 'Register closed' : 'Register reopened');
  },
  'pillion-open'(el) {
    ui.modal = { type: 'pillion', id: el.dataset.id, name: el.dataset.name, who: el.dataset.who, has: !!el.dataset.has };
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
    if (!confirm(`Remove ${el.dataset.name}? It will be taken off any rides you're signed up to.`)) return;
    return act(() => store.deleteBike(el.dataset.id), 'Bike removed');
  },
  'modal-close'() { ui.modal = null; return redraw(); },
  'modal-backdrop'(el, ev) { if (ev.target === el) { ui.modal = null; return redraw(); } },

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
  approve(el) { return act(() => store.approveMember(el.dataset.id), 'Member approved'); },

  // sign-in
  'show-signin'() { ui.showSignin = true; if (location.hash === '#/public') location.hash = '#/'; return render(); },
  'hide-signin'() { ui.showSignin = false; ui.signin = { step: 'email', email: '', name: '', error: '' }; return render(); },
  'signin-restart'() { ui.signin = { step: 'email', email: ui.signin.email, name: ui.signin.name, error: '' }; return render(); },
  refresh() { return render(); },
  async signout() { await store.signOut(); session = null; me = null; ui.showSignin = false; ui.signin = { step: 'email', email: '', name: '', error: '' }; location.hash = '#/'; return render(); },

  // demo only
  'demo-role'(el) { store.demo.setRole(el.dataset.role); toast(`Now viewing as ${el.textContent.trim().toLowerCase()}`); location.hash = '#/garage'; return render(); },
  'demo-reset'() {
    if (!confirm('Reset all the sample data?')) return;
    store.demo.reset(); ui.modal = null; toast('Sample data reset'); location.hash = '#/'; return render();
  },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { if (el.tagName === 'A') ev.preventDefault(); Promise.resolve(fn(el, ev)).catch(fail); }
});

// ---------------------------------------------------------------------------
// Forms and field changes
// ---------------------------------------------------------------------------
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
    return act(() => store.setPillion(f.get('id'), String(f.get('name') || '').trim()), 'Pillion saved');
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
  report(f) {
    const from = String(f.get('from'));
    const to = String(f.get('to'));
    if (from > to) { toast('The start date is after the end date', true); return; }
    ui.report = { from, to };
    return render();
  },
  profile(f) {
    return act(() => store.updateMe(Object.fromEntries(f)), 'Details saved');
  },
  bike(f) {
    const id = f.get('id');
    const row = { make_model: String(f.get('make_model')).trim(), reg: cleanReg(f.get('reg')), year: String(f.get('year') || '').trim(), colour: String(f.get('colour') || '').trim() };
    if (!row.make_model || !row.reg) { toast('Add the make, model and number plate', true); return; }
    ui.modal = null;
    return act(() => store.saveBike(row, id || undefined), 'Bike saved');
  },
  walkup(f) {
    const id = route().arg;
    let who;
    if (f.get('mode') === 'member') {
      const number = f.get('number');
      if (!number) { toast('Find and choose a member first', true); return; }
      const name = ui.modal.pick?.full_name || `Member ${number}`;
      who = { memberNumber: number, name, bikeLabel: String(f.get('bike_text') || '').trim(), pillion: String(f.get('pillion') || '').trim() || null };
    } else {
      const name = String(f.get('name')).trim();
      if (!name) { toast('Add a name', true); return; }
      who = { riderId: null, name, bikeLabel: String(f.get('bike_text') || '').trim(), pillion: String(f.get('pillion') || '').trim() || null };
    }
    ui.modal = null;
    return act(() => store.checkIn(id, who), `${who.name} checked in`);
  },
  async ride(f, form, ev) {
    const intent = ev.submitter?.value || 'save';
    const id = form.dataset.id || undefined;
    const row = Object.fromEntries(f);
    delete row.intent;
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
    // only matters if already signed up; otherwise the choice is used when tapping "I'm going"
    store.getRide(el.dataset.id).then((d) => (d?.ride.my_signup ? act(() => store.setSignupBike(el.dataset.id, el.value), 'Bike updated') : null)).catch(fail);
  } else if (kind === 'set-pillion') {
    store.getRide(el.dataset.id).then((d) => (d?.ride.my_signup ? act(() => store.setSignupPillion(el.dataset.id, el.value.trim()), 'Pillion saved') : null)).catch(fail);
  } else if (kind === 'import-file') {
    const file = el.files?.[0];
    if (!file) return;
    if (file.size > 3_000_000) { toast('That file is too big for a member list', true); return; }
    file.text().then((t) => { ui.import.text = t; ui.import.result = null; return render(); }).catch(fail);
  } else if (kind === 'import-text') {
    ui.import.text = el.value; ui.import.result = null; render();
  } else if (kind === 'role') {
    act(() => store.setRole(el.dataset.id, el.value), 'Role updated');
  }
});

let dirTimer;
let dirSeq = 0;
document.addEventListener('input', (ev) => {
  if (ev.target.dataset?.input === 'dir-search') {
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
    return;
  }
  if (ev.target.dataset?.input !== 'reg-search') return;
  const q = ev.target.value.trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('#reg-list .reg-row').forEach((row) => {
    const hit = !q || row.dataset.search.includes(q);
    row.hidden = !hit;
    if (hit) shown += 1;
  });
  const none = document.getElementById('reg-none');
  if (none) none.hidden = shown > 0;
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && ui.modal) { ui.modal = null; redraw(); }
});

window.addEventListener('hashchange', () => { ui.modal = null; window.scrollTo(0, 0); render(); });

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
