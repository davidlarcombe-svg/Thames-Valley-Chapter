// App shell: routing, event handling and rendering. Screens live in views.js, data in the stores.
import { createStore } from './store.js';
import { isStaff, isManager, todayStr, cleanReg, bikeLabel } from './shared.js';
import { html } from './ui.js';
import * as V from './views.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

let store;
let me = null;
let session = null;
const ui = { tab: 'upcoming', modal: null, signin: { step: 'email', email: '', name: '', error: '' } };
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
      if (!staff) return { active: 'rides', content: V.messageView('Not available', 'Check-in is for ride captains and the club manager.') };
      if (!r.arg) return { active: 'checkin', content: V.checkinIndexView({ rides: await store.listRides() }) };
      const reg = await store.getRegister(r.arg);
      if (!reg) return { active: 'checkin', content: V.messageView('Ride not found', 'That ride is no longer available.') };
      let members = [];
      let memberBikes = [];
      if (ui.modal?.type === 'walkup') {
        members = await store.listMembers();
        if (ui.modal.memberId) memberBikes = await store.listMemberBikes(ui.modal.memberId);
      }
      return { active: 'checkin', content: V.registerView({ me, reg, members, memberBikes }, ui) };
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
    if (!session) {
      $app.innerHTML = V.signInView(ui.signin);
      return;
    }
    me = await store.getMe();
    if (token !== renderToken) return;
    if (!me.approved) {
      $app.innerHTML = V.pendingView({ me });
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
    return act(() => store.signUp(id, bike?.id), "You're going");
  },
  async go(el) {
    const sel = document.getElementById('bike');
    return act(() => store.signUp(el.dataset.id, sel ? sel.value : null), "You're going");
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
    const { rider, name, bike } = el.dataset;
    return act(() => store.checkIn(id, { riderId: rider || null, name, bikeLabel: bike }), `${name} checked in`);
  },
  'undo-checkin'(el) { return act(() => store.undoCheckIn(el.dataset.id), 'Check-in removed'); },
  'register-toggle'(el) {
    const closing = !el.dataset.closed;
    if (closing && !confirm('Close the register? Only the club manager can change it afterwards.')) return;
    return act(() => store.setRegisterClosed(el.dataset.id, closing), closing ? 'Register closed' : 'Register reopened');
  },
  'walkup-open'() { ui.modal = { type: 'walkup', mode: 'member', memberId: '' }; return redraw(); },
  'walkup-mode'(el) { ui.modal = { type: 'walkup', mode: el.dataset.mode, memberId: '' }; return redraw(); },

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

  approve(el) { return act(() => store.approveMember(el.dataset.id), 'Member approved'); },

  // sign-in
  'signin-restart'() { ui.signin = { step: 'email', email: ui.signin.email, name: ui.signin.name, error: '' }; return render(); },
  refresh() { return render(); },
  async signout() { await store.signOut(); session = null; me = null; ui.signin = { step: 'email', email: '', name: '', error: '' }; location.hash = '#/'; return render(); },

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
      const memberId = f.get('member');
      if (!memberId) { toast('Choose a member', true); return; }
      const sel = document.querySelector('#wm');
      const name = sel.options[sel.selectedIndex].textContent.replace(/\s*“.*”$/, '').trim();
      const bsel = document.querySelector('#wb');
      const bikeText = f.get('bike') ? bsel.options[bsel.selectedIndex].textContent : '';
      who = { riderId: memberId, name, bikeLabel: bikeText };
    } else {
      const name = String(f.get('name')).trim();
      if (!name) { toast('Add a name', true); return; }
      who = { riderId: null, name, bikeLabel: String(f.get('bike_text') || '').trim() };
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
  } else if (kind === 'role') {
    act(() => store.setRole(el.dataset.id, el.value), 'Role updated');
  } else if (kind === 'walkup-member') {
    ui.modal.memberId = el.value;
    redraw().then(() => { const s = document.querySelector('#wm'); if (s) s.focus(); });
  }
});

document.addEventListener('input', (ev) => {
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
