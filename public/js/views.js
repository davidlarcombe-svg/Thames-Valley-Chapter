// Every screen is a plain function that turns data into HTML. No data fetching in here.
import { html, raw, icon, dateParts, longDate, shortDate } from './ui.js';
import { RIDER_FEATURES, ROLE_LABEL, isStaff, isManager, todayStr, hhmm, initials, bikeLabel, addDays, isExpired, niceDate, fmtMiles, summariseAttendance } from './shared.js';

const mapsLink = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
const telHref = (n) => `tel:${String(n || '').replace(/[^\d+]/g, '')}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const attr = (cond, text) => (cond ? raw(text) : '');

// ---------------------------------------------------------------------------
// Page frame
// ---------------------------------------------------------------------------

export function page({ me, active, mode, pending = 0 }, content, modal = '') {
  const items = [
    ['rides', '#/', 'Rides', icon.rides],
    isStaff(me.role) && ['checkin', '#/checkin', 'Check-in', icon.checkin],
    isManager(me.role) && ['new', '#/new', 'New ride', icon.plus],
    ['garage', '#/garage', RIDER_FEATURES ? 'Garage' : 'Account', icon.garage],
  ].filter(Boolean);
  return html`
    ${mode === 'demo' ? html`<div class="demo-banner">Demo mode: sample data, saved only on this device</div>` : ''}
    <header class="topbar">
      <a class="brand" href="#/" aria-label="Thames Valley Chapter, home">
        <img src="icons/logo-96.png" alt="" width="40" height="40">
        <span class="brand-text"><b>THAMES VALLEY</b><small>CHAPTER</small></span>
      </a>
      <a class="avatar" href="#/garage" aria-label="My garage and details">${initials(me.full_name)}</a>
    </header>
    <main id="main">${content}</main>
    <nav class="tabbar" aria-label="Main">
      ${items.map(([key, href, label, ic]) => html`
        <a class="tab" href="${href}" ${attr(active === key, 'aria-current="page"')}>
          ${ic}<span>${label}</span>
          ${key === 'garage' && pending > 0 ? html`<span class="dot" aria-label="${pending} awaiting approval">${pending}</span>` : ''}
        </a>`)}
    </nav>
    ${modal}`;
}

/** Frame for screens shown before someone is signed in / approved. */
export function authShell(content) {
  return html`
    <header class="topbar solo">
      <span class="brand">
        <img src="icons/logo-96.png" alt="" width="40" height="40">
        <span class="brand-text"><b>THAMES VALLEY</b><small>CHAPTER</small></span>
      </span>
    </header>
    <main id="main">${content}</main>`;
}

/** The home page for anyone who has not signed in: upcoming rides, nothing else. */
export function publicRidesView({ rides }) {
  const card = (r) => {
    const p = dateParts(r.ride_date);
    const cancelled = r.status === 'cancelled';
    return html`
      <article class="card ride ${cancelled ? 'is-cancelled' : ''}">
        <div class="ride-top">
          <div class="datebox" aria-hidden="true"><span class="mon">${p.mon}</span><span class="day">${p.day}</span><span class="dow">${p.dow}</span></div>
          <div class="ride-main">
            <p class="ride-title">${r.title}</p>
            <span class="visually-hidden">${longDate(r.ride_date)}</span>
            ${cancelled ? html`<span class="badge danger">Cancelled</span>` : ''}
            <dl class="where">
              <div><dt>Meet</dt><dd>${hhmm(r.meet_time)} · ${r.meet_place}${r.meet_detail ? html`<br><span class="muted">${r.meet_detail}</span>` : ''}</dd></div>
              <div><dt>Finish</dt><dd>${r.end_time ? `${hhmm(r.end_time)} · ` : ''}${r.end_place}${r.end_detail ? html`<br><span class="muted">${r.end_detail}</span>` : ''}</dd></div>
            </dl>
            ${r.notes ? html`<p class="muted pub-notes">${r.notes}</p>` : ''}
          </div>
        </div>
      </article>`;
  };
  return authShell(html`
    <h1 class="title">Upcoming rides</h1>
    <p class="muted">Open to everyone. No sign-in needed.</p>
    ${rides.length ? html`<div class="stack">${rides.map(card)}</div>` : html`<p class="empty">No rides are listed at the moment. Check back soon.</p>`}
    <div class="card pub-signin">
      <p><strong>Road captain or club manager?</strong></p>
      <button class="btn primary block" type="button" data-action="show-signin">Sign in</button>
    </div>`);
}

export function signInView({ step, email, name, error }) {
  return authShell(html`
    <p><button class="link" type="button" data-action="hide-signin">← Upcoming rides</button></p>
    <h1 class="title">Sign in</h1>
    <p class="muted">For road captains and the club manager. No password to remember.</p>
    ${error ? html`<div class="notice danger" role="alert">${error}</div>` : ''}
    ${step === 'code' ? html`
      <div class="notice" role="status">We've emailed <strong>${email}</strong>. Tap the link in the email, or type the 6-digit code from it below.</div>
      <form class="stack" data-form="verify" autocomplete="off">
        <div class="field"><label for="code">6-digit code</label>
          <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required autofocus></div>
        <button class="btn primary block" type="submit">Sign in</button>
      </form>
      <p><button class="link" type="button" data-action="signin-restart">Use a different email</button></p>
    ` : html`
      <form class="stack" data-form="signin">
        <div class="field"><label for="name">Your name <span class="muted">(first time only)</span></label>
          <input id="name" name="name" autocomplete="name" maxlength="80" value="${name || ''}"></div>
        <div class="field"><label for="email">Email address</label>
          <input id="email" name="email" type="email" autocomplete="email" inputmode="email" required value="${email || ''}"></div>
        <button class="btn primary block" type="submit">Email me a sign-in link</button>
      </form>
    `}`);
}

export function pendingView({ me, error }) {
  if (!RIDER_FEATURES) {
    return authShell(html`
      <h1 class="title">Thanks, ${me.full_name.split(' ')[0] || 'there'}</h1>
      <div class="notice" role="status">This app is for the club's road captains and manager at the moment. Your account is waiting for the club manager to approve it. Riders can see the upcoming rides on the home page without signing in.</div>
      <div class="row-actions">
        <button class="btn outline" type="button" data-action="refresh">Check again</button>
        <button class="btn ghost" type="button" data-action="signout">Sign out</button>
      </div>`);
  }
  return authShell(html`
    <h1 class="title">Welcome, ${me.full_name.split(' ')[0] || 'rider'}</h1>
    <p class="muted">One more step: link your club membership so we know it's you.</p>
    ${error ? html`<div class="notice danger" role="alert">${error}</div>` : ''}
    <form class="stack" data-form="claim" autocomplete="off">
      <div class="field"><label for="mn">Your member number</label>
        <input id="mn" name="member_number" maxlength="30" required autocapitalize="characters" autocomplete="off" autofocus>
        <p class="muted small">It must match the email you signed in with (${me.email}). For privacy, the app never shows anyone's details at this stage, it only says whether it matched.</p></div>
      <button class="btn primary block" type="submit">Link my membership</button>
    </form>
    <div class="notice" role="status">Number not working, or not on the list yet? Your sign-up is also waiting for the club manager, who can approve you by hand.</div>
    <div class="row-actions">
      <button class="btn outline" type="button" data-action="refresh">Check again</button>
      <button class="btn ghost" type="button" data-action="signout">Sign out</button>
    </div>`);
}

export const messageView = (title, text, back = true) => html`
  ${back ? html`<a class="back" href="#/">${icon.back} Rides</a>` : ''}
  <h1 class="title">${title}</h1><p class="muted">${text}</p>`;

// ---------------------------------------------------------------------------
// Rides list
// ---------------------------------------------------------------------------

function rideCard(r, today) {
  const p = dateParts(r.ride_date);
  const going = !!r.my_signup;
  const cancelled = r.status === 'cancelled';
  const past = r.ride_date < today;
  return html`
    <article class="card ride ${cancelled ? 'is-cancelled' : ''}">
      <div class="ride-top">
        <div class="datebox" aria-hidden="true"><span class="mon">${p.mon}</span><span class="day">${p.day}</span><span class="dow">${p.dow}</span></div>
        <div class="ride-main">
          <a class="ride-title" href="#/ride/${r.id}">${r.title}</a>
          <span class="visually-hidden">${longDate(r.ride_date)}</span>
          ${r.status === 'draft' ? html`<span class="badge">Draft</span>` : ''}
          ${cancelled ? html`<span class="badge danger">Cancelled</span>` : ''}
          <dl class="where">
            <div><dt>Meet</dt><dd>${hhmm(r.meet_time)} · ${r.meet_place}</dd></div>
            <div><dt>Finish</dt><dd>${r.end_time ? `${hhmm(r.end_time)} · ` : ''}${r.end_place}</dd></div>
          </dl>
        </div>
      </div>
      ${RIDER_FEATURES ? html`<div class="ride-foot">
        <span class="muted">${plural(r.going_count, 'rider', 'riders')} ${past ? 'went' : 'going'}</span>
        ${cancelled || past ? '' : going
          ? html`<button class="btn outline" type="button" data-action="toggle-going" data-id="${r.id}" data-going="1">${icon.tick} You're going</button>`
          : html`<button class="btn primary" type="button" data-action="toggle-going" data-id="${r.id}">I'm going</button>`}
      </div>` : ''}
    </article>`;
}

export function ridesView({ rides }, ui) {
  const today = todayStr();
  let list;
  let empty;
  if (ui.tab === 'going') {
    list = rides.filter((r) => r.ride_date >= today && r.my_signup && r.status !== 'cancelled');
    empty = "You haven't said you're going to any rides yet.";
  } else if (ui.tab === 'past') {
    list = rides.filter((r) => r.ride_date < today).reverse();
    empty = 'No past rides yet.';
  } else {
    list = rides.filter((r) => r.ride_date >= today);
    empty = 'No rides posted yet. Check back soon.';
  }
  const tab = (key, label) => html`<button type="button" class="pill ${ui.tab === key ? 'on' : ''}" data-action="tab" data-tab="${key}" aria-pressed="${ui.tab === key}">${label}</button>`;
  return html`
    <h1 class="title">Rides</h1>
    <div class="pills" role="group" aria-label="Show">${tab('upcoming', 'Upcoming')}${RIDER_FEATURES ? tab('going', "I'm going") : ''}${tab('past', 'Past')}</div>
    <div class="stack">
      ${list.length ? list.map((r) => rideCard(r, today)) : html`<p class="empty">${empty}</p>`}
    </div>`;
}

// ---------------------------------------------------------------------------
// Ride details
// ---------------------------------------------------------------------------

export function rideView({ me, ride, going, bikes }) {
  const today = todayStr();
  const past = ride.ride_date < today;
  const cancelled = ride.status === 'cancelled';
  const mine = !!ride.my_signup;
  const open = !past && !cancelled && ride.status !== 'draft';
  const selected = mine ? ride.my_signup.bike_id || '' : (bikes.find((b) => b.is_default) || bikes[0])?.id || '';
  return html`
    <a class="back" href="#/">${icon.back} Rides</a>
    <p class="eyebrow">${longDate(ride.ride_date)}</p>
    <h1 class="title">${ride.title}</h1>
    ${ride.status === 'draft' ? html`<span class="badge">Draft, only you can see this</span>` : ''}
    ${ride.captain_name ? html`<p class="muted">Road captain: <strong>${ride.captain_name}</strong></p>` : ''}
    ${cancelled ? html`<div class="notice danger" role="alert">This ride has been cancelled.</div>` : ''}

    <section class="card route" aria-label="Route">
      <div class="stop">
        <span class="node on" aria-hidden="true"></span>
        <div>
          <p class="label">Meet · ${hhmm(ride.meet_time)}</p>
          <p class="place">${ride.meet_place}</p>
          ${ride.meet_detail ? html`<p class="muted">${ride.meet_detail}</p>` : ''}
          <a class="link" href="${mapsLink(ride.meet_place)}" target="_blank" rel="noopener">${icon.pin} Open in Maps</a>
        </div>
      </div>
      <div class="stop last">
        <span class="node" aria-hidden="true"></span>
        <div>
          <p class="label">Finish${ride.end_time ? ` · approx ${hhmm(ride.end_time)}` : ''}</p>
          <p class="place">${ride.end_place}</p>
          ${ride.end_detail ? html`<p class="muted">${ride.end_detail}</p>` : ''}
        </div>
      </div>
    </section>

    ${ride.notes ? html`<section class="card note"><h2 class="label accent">Ride notes</h2><p class="pre">${ride.notes}</p></section>` : ''}

    ${open && RIDER_FEATURES ? html`
      <section class="stack">
      <div class="field">
        <label for="bike">Which bike are you bringing?</label>
        ${bikes.length ? html`
          <select id="bike" data-change="set-bike" data-id="${ride.id}">
            ${bikes.map((b) => html`<option value="${b.id}" ${attr(b.id === selected, 'selected')}>${bikeLabel(b)}</option>`)}
            <option value="" ${attr(!selected, 'selected')}>Another bike / not listed</option>
          </select>` : html`<p class="muted">You haven't added a bike yet. <a href="#/garage">Add one in your garage</a> so the ride captain can see it.</p>`}
      </div>
      <div class="field">
        <label for="pillion">Taking a pillion? <span class="muted">(optional)</span></label>
        <input id="pillion" name="pillion" maxlength="80" placeholder="Passenger's name" autocomplete="off"
          value="${mine ? ride.my_signup.pillion_name || '' : me.passenger_name || ''}" data-change="set-pillion" data-id="${ride.id}">
      </div>
      </section>` : ''}

    ${RIDER_FEATURES ? html`<section>
      <div class="split"><h2 class="h2">Who's going</h2><span class="muted">${plural(going.length, 'rider', 'riders')}</span></div>
      ${going.length
        ? html`<ul class="chips">${going.map((p) => html`<li class="chip ${p.is_me ? 'me' : ''}">${p.is_me ? 'You' : p.name}${p.road_name && !p.is_me ? html` <span class="muted">“${p.road_name}”</span>` : ''}</li>`)}</ul>`
        : html`<p class="empty">Nobody yet. Be the first.</p>`}
    </section>` : ''}

    ${isStaff(me.role) ? html`
      <section class="card staff">
        <h2 class="label accent">${isManager(me.role) ? 'Manager and road captain tools' : 'Road captain tools'}</h2>
        <div class="row-actions">
          <a class="btn outline" href="#/checkin/${ride.id}">${icon.checkin} Open check-in</a>
          ${isManager(me.role) ? html`
            <a class="btn outline" href="#/edit/${ride.id}">Edit ride</a>
            ${cancelled
              ? html`<button class="btn outline" type="button" data-action="reinstate-ride" data-id="${ride.id}">Reinstate ride</button>`
              : html`<button class="btn outline danger" type="button" data-action="cancel-ride" data-id="${ride.id}">Cancel ride</button>`}` : ''}
        </div>
      </section>` : ''}

    ${open ? html`
      <div class="actionbar">
        ${mine
          ? html`<button class="btn outline block" type="button" data-action="withdraw" data-id="${ride.id}">You're going · tap to cancel</button>`
          : html`<button class="btn primary block" type="button" data-action="go" data-id="${ride.id}">I'm going</button>`}
      </div>` : ''}`;
}

// ---------------------------------------------------------------------------
// Check-in
// ---------------------------------------------------------------------------

export function checkinIndexView({ rides }) {
  const today = todayStr();
  const soon = addDays(today, 14);
  const recent = addDays(today, -14);
  const usable = rides.filter((r) => r.status !== 'draft' && r.ride_date >= recent && r.ride_date <= soon);
  const groups = [
    ['Today', usable.filter((r) => r.ride_date === today)],
    ['Coming up', usable.filter((r) => r.ride_date > today)],
    ['Recent', usable.filter((r) => r.ride_date < today).reverse()],
  ];
  const card = (r) => html`
    <a class="card link-card" href="#/checkin/${r.id}">
      <div>
        <p class="ride-title">${r.title}</p>
        <p class="muted">${shortDate(r.ride_date)} · ${hhmm(r.meet_time)} · ${r.meet_place}</p>
      </div>
      <span class="muted">${plural(r.going_count, 'rider', 'riders')}</span>
    </a>`;
  return html`
    <p class="eyebrow">Road captain</p>
    <h1 class="title">Check-in</h1>
    <p class="muted">Pick a ride to open its register.</p>
    ${groups.map(([label, list]) => (list.length ? html`<h2 class="h2">${label}</h2><div class="stack">${list.map(card)}</div>` : ''))}
    ${usable.length ? '' : html`<p class="empty">No rides in the last or next two weeks.</p>`}`;
}

export function registerView({ me, reg }, ui) {
  const { ride, rows, counts, closed } = reg;
  const canEdit = !closed || isManager(me.role);
  const pct = counts.signedUp ? Math.round((counts.checkedSigned / counts.signedUp) * 100) : 0;
  const row = (r) => html`
    <li class="reg-row ${r.checkin ? 'is-in' : ''}" data-search="${`${r.name} ${r.road_name} ${r.bike_label} ${r.pillion?.name || ''}`.toLowerCase()}">
      <div class="reg-main">
        <p class="reg-name">${r.name}${r.road_name ? html` <span class="muted">“${r.road_name}”</span>` : ''}
          ${!r.signed_up && (r.guest || counts.signedUp) ? html`<span class="badge">${r.guest ? 'Guest' : 'Walk-up'}</span>` : ''}</p>
        ${r.member_number ? html`<p class="muted reg-num">Member ${r.member_number}</p>` : ''}
        <p class="reg-bike">${r.bike_label ? html`<span class="plate-text">${r.bike_label}</span>` : html`<span class="muted">No bike listed</span>`}</p>
        ${r.pillion ? html`<p class="reg-pillion">${icon.pillion} Pillion: <strong>${r.pillion.name}</strong>${r.pillion.checked ? '' : html` <span class="muted">(planned)</span>`}</p>` : ''}
        ${r.checkin ? html`
          <p class="reg-odo">${r.miles != null ? html`Odometer ${r.odo_start.toLocaleString('en-GB')} → ${r.odo_end.toLocaleString('en-GB')} · <strong>${fmtMiles(r.miles)}</strong>`
            : r.odo_start != null ? html`Odometer start ${r.odo_start.toLocaleString('en-GB')}` : html`<span class="muted">No odometer reading yet</span>`}</p>
          <div class="reg-tools">
            <button class="btn small outline" type="button" data-action="pillion-open" data-id="${r.checkin.id}" data-name="${r.pillion?.name || r.passenger_name || ''}" data-has="${r.pillion?.checked ? '1' : ''}" data-who="${r.name}" ${attr(!canEdit, 'disabled')}>${r.pillion?.checked ? 'Pillion' : '+ Pillion'}</button>
            <button class="btn small outline" type="button" data-action="odo-open" data-id="${r.checkin.id}" data-start="${r.odo_start ?? ''}" data-end="${r.odo_end ?? ''}" data-who="${r.name}" ${attr(!canEdit, 'disabled')}>Odometer</button>
          </div>` : ''}
        ${!r.guest ? html`
          <details class="reg-details">
            <summary>Rider card</summary>
            ${r.phone ? html`<p>Mobile: <a href="${telHref(r.phone)}">${r.phone}</a></p>` : html`<p class="muted">No mobile number on file.</p>`}
            ${r.hog_number ? html`<p>HOG number: <strong>${r.hog_number}</strong>${r.hog_expiry ? html` · expires ${niceDate(r.hog_expiry)}${isExpired(r.hog_expiry) ? html` <span class="badge danger">Expired</span>` : ''}` : ''}</p>` : html`<p class="muted">No HOG number on file.</p>`}
          </details>` : ''}
      </div>
      ${r.checkin
        ? html`<button class="btn here" type="button" data-action="undo-checkin" data-id="${r.checkin.id}" aria-label="${r.name} is checked in. Tap to undo" ${attr(!canEdit, 'disabled')}>${icon.tick} Here</button>`
        : html`<button class="btn outline" type="button" data-action="checkin" data-rider="${r.rider_id}" data-name="${r.name}" data-bike="${r.bike_label}" data-pillion="${r.pillion?.name || ''}" aria-label="Check in ${r.name}" ${attr(!canEdit, 'disabled')}>Check in</button>`}
    </li>`;

  return html`
    <a class="back" href="#/checkin">${icon.back} All rides</a>
    <p class="eyebrow">Check-in</p>
    <h1 class="title">${ride.title}</h1>
    <p class="muted">${shortDate(ride.ride_date)} · ${hhmm(ride.meet_time)} · ${ride.meet_place}</p>

    <section class="card progress" aria-label="Progress">
      <p class="big"><b>${counts.people}</b> <span>on the ride</span></p>
      <p class="muted">${plural(counts.checked, 'rider', 'riders')}${counts.pillions ? ` + ${plural(counts.pillions, 'pillion', 'pillions')}` : ''}${counts.signedUp ? ` · ${counts.checkedSigned} of ${counts.signedUp} signed up${counts.walkUps ? ` · ${plural(counts.walkUps, 'walk-up', 'walk-ups')}` : ''}` : ''}</p>
      ${counts.signedUp ? html`<div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : ''}
    </section>

    ${closed ? html`<div class="notice" role="status">This register is closed.${isManager(me.role) ? ' As manager you can still make changes or reopen it.' : ' Ask the club manager if something needs correcting.'}</div>` : ''}

    <div class="field">
      <label class="visually-hidden" for="rsearch">Search riders</label>
      <input id="rsearch" type="search" placeholder="Search name, road name or plate" data-input="reg-search" autocomplete="off">
    </div>

    ${rows.length ? html`<ul class="reg-list" id="reg-list">${rows.map(row)}</ul><p class="empty" id="reg-none" hidden>No match.</p>`
      : html`<p class="empty">Nobody is on the register yet. Tap “Add rider” and search the member list as people arrive.</p>`}

    <div class="actionbar two">
      <button class="btn outline" type="button" data-action="walkup-open" ${attr(!canEdit, 'disabled')}>+ Add rider</button>
      ${closed
        ? (isManager(me.role) ? html`<button class="btn primary" type="button" data-action="register-toggle" data-id="${ride.id}" data-closed="1">Reopen register</button>` : '')
        : html`<button class="btn primary" type="button" data-action="register-toggle" data-id="${ride.id}">Close register</button>`}
    </div>
    ${ui.modal?.type === 'walkup' ? walkupModal(ui.modal) : ''}
    ${ui.modal?.type === 'pillion' ? pillionModal(ui.modal) : ''}
    ${ui.modal?.type === 'odo' ? odoModal(ui.modal) : ''}`;
}

function pillionModal(m) {
  return modal('Pillion', html`
    <p class="muted">Riding with <strong>${m.who}</strong>. Pillions are counted as people on the ride.</p>
    <form class="stack" data-form="pillion">
      <input type="hidden" name="id" value="${m.id}">
      <div class="field"><label for="pn2">Pillion's name</label><input id="pn2" name="name" value="${m.name}" maxlength="80" autofocus autocomplete="off"></div>
      <div class="row-actions">
        <button class="btn primary" type="submit">Save pillion</button>
        ${m.has ? html`<button class="btn outline danger" type="button" data-action="pillion-remove" data-id="${m.id}">Remove pillion</button>` : ''}
        <button class="btn ghost" type="button" data-action="modal-close">Cancel</button>
      </div>
    </form>`);
}

function odoModal(m) {
  return modal('Odometer', html`
    <p class="muted">Miles for <strong>${m.who}</strong>. Fill in the start now and the end after the ride. Their pillion gets the same miles.</p>
    <form class="stack" data-form="odo">
      <input type="hidden" name="id" value="${m.id}">
      <div class="two-col">
        <div class="field"><label for="os">Start (miles)</label><input id="os" name="start" value="${m.start}" inputmode="numeric" pattern="[0-9]{1,7}" maxlength="7" autofocus></div>
        <div class="field"><label for="oe">End (miles)</label><input id="oe" name="end" value="${m.end}" inputmode="numeric" pattern="[0-9]{1,7}" maxlength="7"></div>
      </div>
      <div class="row-actions"><button class="btn primary" type="submit">Save</button><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>
    </form>`);
}

function walkupModal(m) {
  const tab = (key, label) => html`<button type="button" class="pill ${m.mode === key ? 'on' : ''}" data-action="walkup-mode" data-mode="${key}" aria-pressed="${m.mode === key}">${label}</button>`;
  const pick = m.pick;
  return modal('Add a rider', html`
    <div class="pills" role="group" aria-label="Who is it">${tab('member', 'Club member')}${tab('guest', 'Guest')}</div>
    <form class="stack" data-form="walkup">
      <input type="hidden" name="mode" value="${m.mode}">
      ${m.mode === 'member' ? (pick ? html`
        <input type="hidden" name="number" value="${pick.member_number}">
        <div class="card pick">
          <p class="reg-name">${pick.full_name || `Member ${pick.member_number}`}</p>
          <p class="muted">Member ${pick.member_number}${pick.hog_number ? html` · HOG ${pick.hog_number}${pick.hog_expiry ? html` · expires ${niceDate(pick.hog_expiry)}` : ''}${isExpired(pick.hog_expiry) ? html` <span class="badge danger">Expired</span>` : ''}` : ''}</p>
          <button class="link" type="button" data-action="dir-unpick">Choose someone else</button>
        </div>
        <div class="field"><label for="wb">Bike and number plate <span class="muted">(optional)</span></label><input id="wb" name="bike_text" maxlength="120" placeholder="e.g. Street Glide · WR19 TVC" autocomplete="off"></div>
      ` : html`
        <div class="field"><label for="dq">Find a member</label>
          <input id="dq" type="search" placeholder="Name or member number" data-input="dir-search" autocomplete="off" autofocus></div>
        <div id="dir-results" aria-live="polite"><p class="muted">Type at least two letters.</p></div>
      `) : html`
        <div class="field"><label for="gn">Name</label><input id="gn" name="name" maxlength="80" required autofocus></div>
        <div class="field"><label for="gb">Bike and number plate</label><input id="gb" name="bike_text" maxlength="120" placeholder="e.g. Triumph Bonneville · AB12 CDE"></div>
      `}
      ${m.mode === 'guest' || pick ? html`
        <div class="field"><label for="gp">Pillion <span class="muted">(optional)</span></label><input id="gp" name="pillion" maxlength="80" placeholder="Passenger's name" autocomplete="off"></div>
        <div class="row-actions"><button class="btn primary" type="submit">Check in</button><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>`
        : html`<div class="row-actions"><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>`}
    </form>`);
}

/** Search results from the member list. `done` is the set of member numbers and account ids already checked in. */
export function directoryResults(list, q, done) {
  if (String(q).trim().length < 2) return html`<p class="muted">Type at least two letters.</p>`;
  if (!list.length) return html`<p class="muted">No match on the member list. If they are a guest, use the Guest tab.</p>`;
  return html`<ul class="dir-list">${list.map((x) => {
    const here = done.has(x.member_number) || (x.rider_id && done.has(x.rider_id));
    return html`<li><button type="button" class="dir-item" data-action="dir-pick" data-number="${x.member_number}" data-name="${x.full_name}" data-hog="${x.hog_number || ''}" data-exp="${x.hog_expiry || ''}" ${attr(here, 'disabled')}>
      <span class="reg-name">${x.full_name || `Member ${x.member_number}`}</span>
      <span class="muted">Member ${x.member_number}${x.hog_number ? ` · HOG ${x.hog_number}` : ''}${here ? ' · already here' : ''}</span></button></li>`;
  })}</ul>`;
}

// ---------------------------------------------------------------------------
// Garage (profile and bikes)
// ---------------------------------------------------------------------------

export function garageView({ me, bikes, stats, signedUp, pending, mode }, ui) {
  const bike = (b) => html`
    <article class="card bike">
      <div class="split">
        <div><p class="ride-title">${b.make_model}</p>
          <p class="muted">${[b.year, b.colour].filter(Boolean).join(' · ') || 'No other details'}</p></div>
        ${b.is_default ? html`<span class="badge accent">Default</span>` : ''}
      </div>
      <p><span class="plate">${b.reg}</span></p>
      <div class="row-actions">
        <button class="btn small outline" type="button" data-action="bike-edit" data-id="${b.id}">Edit</button>
        ${b.is_default ? '' : html`<button class="btn small outline" type="button" data-action="bike-default" data-id="${b.id}">Make default</button>`}
        <button class="btn small outline danger" type="button" data-action="bike-delete" data-id="${b.id}" data-name="${b.make_model}">Remove</button>
      </div>
    </article>`;
  const roleBtn = (role) => html`<button type="button" class="pill ${me.role === role ? 'on' : ''}" data-action="demo-role" data-role="${role}" aria-pressed="${me.role === role}">${ROLE_LABEL[role]}</button>`;
  return html`
    <div class="profile-head">
      <div class="avatar big" aria-hidden="true">${initials(me.full_name)}</div>
      <div><h1 class="title tight">${me.full_name || (RIDER_FEATURES ? 'Your garage' : 'Your account')}</h1>
        <p class="muted">${ROLE_LABEL[me.role]}${me.road_name ? ` · “${me.road_name}”` : ''}</p></div>
    </div>
    ${RIDER_FEATURES ? html`<div class="stats">
      <div class="card stat"><b>${stats.attended}</b><span>Rides this year</span></div>
      <div class="card stat"><b>${signedUp}</b><span>Signed up</span></div>
      <div class="card stat"><b>${bikes.length}</b><span>${bikes.length === 1 ? 'Bike' : 'Bikes'}</span></div>
    </div>

    ${me.member_number ? html`
      <section class="card membership" aria-label="Club membership">
        <p class="label accent">Club membership</p>
        <dl class="where">
          <div><dt>Member</dt><dd>No. ${me.member_number}</dd></div>
          <div><dt>HOG</dt><dd>${me.hog_number ? html`${me.hog_number}${me.hog_expiry ? html` · expires ${niceDate(me.hog_expiry)}${isExpired(me.hog_expiry) ? html` <span class="badge danger">Expired</span>` : ''}` : ''}` : html`<span class="muted">Not on file</span>`}</dd></div>
        </dl>
        <p class="muted small">These come from the club's member list and can't be edited here.</p>
      </section>` : ''}

    <h2 class="h2">My bikes</h2>
    <div class="stack">
      ${bikes.length ? bikes.map(bike) : html`<p class="empty">No bikes yet. Add one so road captains can see what you are riding.</p>`}
      <button class="btn dashed block" type="button" data-action="bike-add">+ Add a bike</button>
    </div>

    <h2 class="h2">My details</h2>
    <form class="card stack" data-form="profile">
      <div class="field"><label for="pn">Full name</label><input id="pn" name="full_name" value="${me.full_name}" maxlength="80" required autocomplete="name"></div>
      <div class="field"><label for="pr">Road name <span class="muted">(optional)</span></label><input id="pr" name="road_name" value="${me.road_name || ''}" maxlength="40"></div>
      <div class="field"><label for="pp">Your mobile</label><input id="pp" name="phone" value="${me.phone || ''}" maxlength="30" inputmode="tel" autocomplete="tel"></div>
      <div class="field"><label for="ps">Regular passenger <span class="muted">(optional)</span></label><input id="ps" name="passenger_name" value="${me.passenger_name || ''}" maxlength="80" placeholder="Your usual pillion's name"></div>
      <div class="field"><label for="pq">Passenger's mobile <span class="muted">(optional)</span></label><input id="pq" name="passenger_phone" value="${me.passenger_phone || ''}" maxlength="30" inputmode="tel"></div>
      <div class="field"><label for="en">Emergency contact name</label><input id="en" name="emergency_name" value="${me.emergency_name || ''}" maxlength="80"></div>
      <div class="field"><label for="ep">Emergency contact number</label><input id="ep" name="emergency_phone" value="${me.emergency_phone || ''}" maxlength="30" inputmode="tel"></div>
      <p class="muted small">Road captains can see your mobile number and HOG details on the day. Only you and the club manager can see your emergency contact.</p>
      <button class="btn primary" type="submit">Save details</button>
    </form>` : ''}

    ${isManager(me.role) ? html`
      <h2 class="h2">Club manager</h2>
      <a class="card link-card" href="#/members"><div><p class="ride-title">Members</p><p class="muted">Approve road crew and choose road captains</p></div>
        ${pending ? html`<span class="badge accent">${pending} waiting</span>` : ''}</a>
      <a class="card link-card" href="#/reports"><div><p class="ride-title">Attendance report</p><p class="muted">Everyone on every ride, rides and miles, CSV download</p></div></a>
      <a class="card link-card" href="#/import"><div><p class="ride-title">Import members</p><p class="muted">Upload the Membermojo list (HOG numbers, member numbers)</p></div></a>` : ''}

    ${mode === 'demo' ? html`
      <h2 class="h2">Demo controls</h2>
      <div class="card stack">
        <p class="muted">See the app as each kind of person:</p>
        <div class="pills" role="group" aria-label="View the app as">${RIDER_FEATURES ? roleBtn('rider') : ''}${roleBtn('captain')}${roleBtn('manager')}</div>
        <button class="btn outline" type="button" data-action="demo-reset">Reset sample data</button>
      </div>` : html`
      <div class="row-actions"><button class="btn ghost" type="button" data-action="signout">Sign out</button></div>
      <p class="muted small">Signed in as ${me.email}</p>`}

    ${ui.modal?.type === 'bike' ? bikeModal(ui.modal.bike) : ''}`;
}

function bikeModal(b) {
  return modal(b?.id ? 'Edit bike' : 'Add a bike', html`
    <form class="stack" data-form="bike">
      <input type="hidden" name="id" value="${b?.id || ''}">
      <div class="field"><label for="bm">Make and model</label><input id="bm" name="make_model" value="${b?.make_model || ''}" maxlength="80" required autofocus placeholder="e.g. Harley-Davidson Street Glide"></div>
      <div class="field"><label for="br">Number plate</label><input id="br" name="reg" value="${b?.reg || ''}" maxlength="12" required autocapitalize="characters" placeholder="e.g. WR19 TVC"></div>
      <div class="two-col">
        <div class="field"><label for="by">Year</label><input id="by" name="year" value="${b?.year || ''}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4"></div>
        <div class="field"><label for="bc">Colour</label><input id="bc" name="colour" value="${b?.colour || ''}" maxlength="40"></div>
      </div>
      <div class="row-actions"><button class="btn primary" type="submit">Save bike</button><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>
    </form>`);
}

function modal(title, body) {
  return html`
    <div class="overlay" data-action="modal-backdrop">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h2 class="h2" id="modal-title">${title}</h2>
        ${body}
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Manager: post / edit a ride, members
// ---------------------------------------------------------------------------

export function rideFormView({ ride, members }) {
  const r = ride || {};
  const captains = members.filter((m) => m.approved && isStaff(m.role));
  const isNew = !ride;
  const isDraft = isNew || r.status === 'draft';
  return html`
    <a class="back" href="${isNew ? '#/' : `#/ride/${r.id}`}">${icon.back} ${isNew ? 'Rides' : 'Back to ride'}</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">${isNew ? 'Post a ride' : 'Edit ride'}</h1>
    <form class="stack" data-form="ride" data-id="${r.id || ''}">
      <div class="field"><label for="t">Ride name</label><input id="t" name="title" value="${r.title || ''}" maxlength="120" required placeholder="e.g. Breakfast run: Ace Cafe"></div>
      <div class="field"><label for="d">Date</label><input id="d" name="ride_date" type="date" value="${r.ride_date || ''}" required></div>
      <fieldset class="card stack"><legend>Meet</legend>
        <div class="field"><label for="mp">Meeting place</label><input id="mp" name="meet_place" value="${r.meet_place || ''}" maxlength="200" required></div>
        <div class="field"><label for="mt">Meeting time</label><input id="mt" name="meet_time" type="time" value="${hhmm(r.meet_time)}" required></div>
        <div class="field"><label for="md">Where exactly? <span class="muted">(optional)</span></label><input id="md" name="meet_detail" value="${r.meet_detail || ''}" maxlength="200" placeholder="e.g. By the fuel station"></div>
      </fieldset>
      <fieldset class="card stack"><legend>Finish</legend>
        <div class="field"><label for="ep">End location</label><input id="ep" name="end_place" value="${r.end_place || ''}" maxlength="200" required></div>
        <div class="field"><label for="et">Approx. end time <span class="muted">(optional)</span></label><input id="et" name="end_time" type="time" value="${hhmm(r.end_time)}"></div>
        <div class="field"><label for="ed">Where exactly? <span class="muted">(optional)</span></label><input id="ed" name="end_detail" value="${r.end_detail || ''}" maxlength="200"></div>
      </fieldset>
      <div class="field"><label for="c">Road captain</label>
        <select id="c" name="captain_id"><option value="">Not decided yet</option>
          ${captains.map((m) => html`<option value="${m.id}" ${attr(m.id === r.captain_id, 'selected')}>${m.full_name}</option>`)}
        </select></div>
      <div class="field"><label for="n">Ride notes <span class="muted">(optional)</span></label>
        <textarea id="n" name="notes" rows="5" maxlength="2000" placeholder="Distance, stops, kit to bring…">${r.notes || ''}</textarea></div>
      <div class="row-actions">
        ${isDraft ? html`
          <button class="btn outline" type="submit" name="intent" value="draft">Save draft</button>
          <button class="btn primary" type="submit" name="intent" value="publish">Publish ride</button>`
          : html`<button class="btn primary" type="submit" name="intent" value="save">Save changes</button>`}
      </div>
    </form>`;
}

export function membersView({ me, members }) {
  const pending = members.filter((m) => !m.approved);
  const active = members.filter((m) => m.approved);
  return html`
    <a class="back" href="#/garage">${icon.back} Garage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Members</h1>
    ${pending.length ? html`
      <h2 class="h2">Waiting for approval</h2>
      <div class="stack">${pending.map((m) => html`
        <div class="card split"><div><p class="ride-title">${m.full_name || 'New member'}</p><p class="muted">Signed up, not yet approved</p></div>
          <button class="btn primary small" type="button" data-action="approve" data-id="${m.id}">Approve</button></div>`)}</div>` : ''}
    <h2 class="h2">Club members <span class="muted">(${active.length})</span></h2>
    <div class="stack">${active.map((m) => html`
      <div class="card split">
        <div><p class="ride-title">${m.full_name}${m.id === me.id ? ' (you)' : ''}</p><p class="muted">${m.road_name ? `“${m.road_name}”` : 'No road name'}</p></div>
        <div class="field compact"><label class="visually-hidden" for="role-${m.id}">Role for ${m.full_name}</label>
          <select id="role-${m.id}" data-change="role" data-id="${m.id}" ${attr(m.id === me.id, 'disabled')}>
            ${['rider', 'captain', 'manager'].map((role) => html`<option value="${role}" ${attr(m.role === role, 'selected')}>${ROLE_LABEL[role]}</option>`)}
          </select></div>
      </div>`)}</div>`;
}

// ---------------------------------------------------------------------------
// Manager: attendance report and member import
// ---------------------------------------------------------------------------

export function reportsView({ rows, from, to }) {
  const totals = summariseAttendance(rows);
  const rideCount = new Set(rows.map((r) => r.ride_id)).size;
  const people = totals.length;
  const miles = totals.reduce((n, p) => n + p.miles, 0);
  return html`
    <a class="back" href="#/garage">${icon.back} Garage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Attendance</h1>
    <p class="muted">Everyone who was actually checked in, riders and pillions. Sign-ups don't count, only the road captains' register does.</p>
    <form class="card stack" data-form="report">
      <div class="two-col">
        <div class="field"><label for="rf">From</label><input id="rf" name="from" type="date" value="${from}" required></div>
        <div class="field"><label for="rt">To</label><input id="rt" name="to" type="date" value="${to}" required></div>
      </div>
      <button class="btn outline" type="submit">Show</button>
    </form>
    <div class="stats stats-flat">
      <div class="card stat"><b>${rideCount}</b><span>Rides</span></div>
      <div class="card stat"><b>${people}</b><span>People</span></div>
      <div class="card stat"><b>${miles.toLocaleString('en-GB')}</b><span>Miles logged</span></div>
    </div>
    <div class="row-actions">
      <button class="btn primary" type="button" data-action="csv-attendance" ${attr(!rows.length, 'disabled')}>Download every attendee (CSV)</button>
      <button class="btn outline" type="button" data-action="csv-totals" ${attr(!rows.length, 'disabled')}>Download totals (CSV)</button>
    </div>
    ${rows.length ? html`
      <div class="table-wrap"><table class="report">
        <caption class="visually-hidden">Rides and miles per person</caption>
        <thead><tr><th scope="col">Name</th><th scope="col" class="num">Rides</th><th scope="col" class="num">Miles</th></tr></thead>
        <tbody>${totals.map((p) => html`<tr>
          <th scope="row">${p.name}${p.guest ? html` <span class="badge">Guest</span>` : ''}${p.pillionOnly ? html` <span class="badge">Pillion</span>` : ''}</th>
          <td class="num">${p.rides}</td><td class="num">${p.miles ? p.miles.toLocaleString('en-GB') : '·'}</td></tr>`)}</tbody>
      </table></div>
      <p class="muted small">Miles come from the odometer readings road captains enter. Pillions are matched by name, so the same spelling counts as the same person.</p>`
      : html`<p class="empty">No one was checked in between those dates.</p>`}`;
}

export function importView({ parsed, text, result }) {
  const sample = 'Member number,Name,Email,Mobile,HOG number,HOG expiry';
  return html`
    <a class="back" href="#/garage">${icon.back} Garage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Import members</h1>
    <p class="muted">Export your member list from Membermojo as a CSV file and upload it here. Run it again whenever the list changes: existing members are updated, nobody is duplicated.</p>
    <div class="notice">Each person links their account by entering their <strong>member number</strong> and signing in with the <strong>same email</strong> as on this list. The list is only visible to you, and the app never shows it to anyone else.</div>
    ${result ? html`<div class="notice" role="status"><strong>Done.</strong> ${plural(result.added, 'member', 'members')} added, ${result.updated} updated${result.skipped ? `, ${result.skipped} skipped` : ''}.</div>` : ''}
    <div class="field"><label for="csvfile">Choose the CSV file</label><input id="csvfile" type="file" accept=".csv,text/csv,text/plain" data-change="import-file"></div>
    <div class="field"><label for="csvtext">…or paste it here</label>
      <textarea id="csvtext" rows="5" data-change="import-text" placeholder="${sample}">${text || ''}</textarea></div>
    <p class="muted small">Needed columns: member number, name (or first and last name), email. Optional: mobile, HOG number, HOG expiry. Column names are matched automatically.</p>
    ${parsed?.missing?.length ? html`<div class="notice danger" role="alert">Couldn't find a column for: ${parsed.missing.join(', ')}. Check the header row of your file.</div>` : ''}
    ${parsed?.members?.length ? html`
      <h2 class="h2">Preview <span class="muted">(${plural(parsed.members.length, 'member', 'members')})</span></h2>
      <div class="table-wrap"><table class="report">
        <thead><tr><th scope="col">No.</th><th scope="col">Name</th><th scope="col">HOG</th></tr></thead>
        <tbody>${parsed.members.slice(0, 6).map((m) => html`<tr><td>${m.member_number}</td><th scope="row">${m.full_name || '·'}</th><td>${m.hog_number || '·'}${m.hog_expiry ? html`<br><span class="muted small">${niceDate(m.hog_expiry)}</span>` : ''}</td></tr>`)}</tbody>
      </table></div>
      ${parsed.members.length > 6 ? html`<p class="muted small">…and ${parsed.members.length - 6} more.</p>` : ''}
      ${parsed.problems.length ? html`<details class="notice"><summary>${plural(parsed.problems.length, 'thing to check', 'things to check')}</summary><ul>${parsed.problems.slice(0, 30).map((p) => html`<li>${p}</li>`)}</ul></details>` : ''}
      <button class="btn primary block" type="button" data-action="import-go">Import ${plural(parsed.members.length, 'member', 'members')}</button>` : ''}`;
}
