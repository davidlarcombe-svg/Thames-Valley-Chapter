// Every screen is a plain function that turns data into HTML. No data fetching in here.
import { html, raw, icon, dateParts, longDate, shortDate } from './ui.js';
import {
  RIDER_FEATURES, DEMO_FORCED, isStaff, isManager, isReviewer, isNewToReview, todayStr, hhmm, initials, bikeLabel, addDays, isExpired, niceDate, fmtMiles, summariseAttendance,
  LEVELS, levelOf, levelLabel, canSetLevels, roundOf, recentRounds, groupByMonth, INCIDENT_KINDS,
} from './shared.js';
import { NUMBER_SOURCES } from './csv.js';

const mapsLink = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
const telHref = (n) => `tel:${String(n || '').replace(/[^\d+]/g, '')}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const attr = (cond, text) => (cond ? raw(text) : '');
const miles = (n) => (n == null || n === '' ? '' : `${Number(n).toLocaleString('en-GB')} mi`);
const num = (n) => Number(n || 0).toLocaleString('en-GB');

// ---------------------------------------------------------------------------
// Page frame
// ---------------------------------------------------------------------------

/** Club manager only: look at the app as a member, road captain or head road captain would. Changes nothing in the database. */
export function viewSwitcher(viewAs) {
  const opt = (level, label) => html`<button type="button" class="pill ${viewAs === level ? 'on' : ''}" data-action="view-as" data-level="${level}" aria-pressed="${(viewAs === level) ? 'true' : 'false'}">${label}</button>`;
  return html`<div class="card view-switch">
    <p class="label">View the app as</p>
    <div class="pills" role="group" aria-label="View the app as">${opt('member', 'Member')}${opt('committee', 'Committee')}${opt('captain', 'Road captain')}${opt('head_captain', 'Head road captain')}${opt('manager', 'Club manager')}</div>
    <p class="muted small">Only you can see this. It changes what's shown on screen, not anyone's access.</p>
  </div>`;
}

export function page({ me, active, mode, pending = 0, viewAs = null }, content, modal = '') {
  const items = [
    ['rides', '#/rides', 'Rides', icon.rides],
    isStaff(me.role) && ['checkin', '#/checkin', 'Check-in', icon.checkin],
    isManager(me.role) && ['new', '#/new', 'New ride', icon.plus],
    ['garage', '#/garage', RIDER_FEATURES ? 'Garage' : 'Account', icon.garage],
    (isReviewer(me.role) || canSetLevels(me)) && ['manage', '#/manage', 'Manage', icon.manage],
  ].filter(Boolean);
  return html`
    ${mode === 'demo' ? html`<div class="demo-banner">Demo mode: sample data, saved only on this device${DEMO_FORCED ? html` · <a href="?demo=0#/">leave the demo</a>` : RIDER_FEATURES && !(window.APP_CONFIG || {}).RIDER_FEATURES ? html` · <a href="?full=0#/">switch to the current version</a>` : ''}</div>` : ''}
    ${viewAs && viewAs !== 'manager' ? html`<div class="demo-banner view-banner">Viewing as ${LEVELS[viewAs]} · <button type="button" class="linklike" data-action="view-as" data-level="manager">back to club manager</button></div>` : ''}
    <header class="topbar">
      <a class="brand" href="#/" aria-label="Thames Valley Chapter, home">
        <img src="icons/logo-96.png" alt="" width="40" height="40">
        <span class="brand-text"><b>THAMES VALLEY</b><small>CHAPTER</small></span>
      </a>
      <div class="avatar-wrap">
        <button class="avatar" type="button" data-action="menu-toggle" aria-haspopup="true" aria-expanded="false" aria-controls="user-menu" aria-label="Account menu for ${me.full_name || 'you'}">${initials(me.full_name)}</button>
        <div class="user-menu card" id="user-menu" hidden>
          <p class="um-name">${me.full_name || ''}</p>
          ${me.email ? html`<p class="muted small">${me.email}</p>` : ''}
          <a class="um-item" href="#/garage">${RIDER_FEATURES ? 'My garage and details' : 'My details'}</a>
          ${mode === 'demo' ? html`<button class="um-item" type="button" data-action="demo-reset">Reset sample data</button>`
            : html`<button class="um-item" type="button" data-action="signout">Sign out</button>`}
        </div>
      </div>
    </header>
    <main id="main">${content}</main>
    <nav class="tabbar" aria-label="Main">
      ${items.map(([key, href, label, ic]) => html`
        <a class="tab" href="${href}" ${attr(active === key, 'aria-current="page"')}>
          ${ic}<span>${label}</span>
          ${key === 'manage' && pending > 0 ? html`<span class="dot" aria-label="${pending} awaiting approval">${pending}</span>` : ''}
        </a>`)}
    </nav>
    ${modal}`;
}

/** Frame for screens shown before someone is signed in / approved. */
/** Larco Apps credit: logo on the sign-in screen, one text line on the rides home pages.
 *  The address is plain text for now. Once the domain is registered, make it a link. */
const larcoCredit = (withLogo = false) => (withLogo
  ? html`<div class="larco">App created by<b><svg viewBox="0 0 68 68" width="22" height="22" aria-hidden="true"><rect x="4" y="4" width="60" height="60" rx="14" fill="#00a86b"/><path d="M20 16V48H50" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="46" cy="24" r="6" fill="#ffd6e0"/></svg>Larco Apps</b>www.larcoapps.je</div>`
  : html`<p class="larco">App created by Larco Apps · www.larcoapps.je</p>`);

export function authShell(content, action = '') {
  return html`
    <header class="topbar solo">
      <a class="brand" href="#/" data-action="go-home" aria-label="Thames Valley Chapter, home">
        <img src="icons/logo-96.png" alt="" width="40" height="40">
        <span class="brand-text"><b>THAMES VALLEY</b><small>CHAPTER</small></span>
      </a>
      ${action}
    </header>
    <main id="main">${content}</main>`;
}

/** The home page for anyone who has not signed in: upcoming rides, nothing else. */
/** Rides grouped by month, each month folding open and shut. The first two months start open. */
function monthGroups(groups, card, openMonths = {}) {
  return groups.map((g, i) => {
    const open = openMonths[g.key] ?? i < 2;
    return html`<details class="month-group" data-month="${g.key}" ${attr(open, 'open')}>
      <summary class="h2 month"><span>${g.label}</span><span class="month-count">${plural(g.rides.length, 'ride', 'rides')}</span></summary>
      <div class="stack">${g.rides.map(card)}</div>
    </details>`;
  });
}

/** The front door: club logo, the main buttons, and the Larco credit at the bottom. */
export function homeView({ signedIn = false, latestNews = null }) {
  return html`<main id="main" class="home">${homeBody({ signedIn, latestNews })}</main>`;
}
export function homeBody({ signedIn = false, latestNews = null }) {
  return html`<div class="home">
      ${signedIn ? '' : html`<div class="home-top"><button class="btn primary small signin-chip" type="button" data-action="show-signin">Sign in</button></div>`}
      <div class="home-hero">
        <img class="home-logo" src="icons/icon-512.png" alt="Thames Valley Chapter" width="220" height="220">
      </div>
      <nav class="home-buttons" aria-label="Main">
        <a class="btn primary block big" href="${signedIn ? '#/rides' : '#/public'}">Upcoming rides</a>
        <a class="btn outline block big" href="#/news">News${latestNews ? html`<span class="home-news-date">${niceDate(latestNews.published_on)}</span>` : ''}</a>
      </nav>
      <footer class="home-foot">${larcoCredit(true)}</footer>
    </div>`;
}

/** Club news: newest first. The club manager can post, edit and delete. */
export function newsView({ items, canEdit = false, editing = null, back = '' }) {
  const form = (n) => html`
    <form class="card stack" data-form="news" data-id="${n?.id || ''}">
      <h2 class="h2">${n ? 'Edit news' : 'Post news'}</h2>
      <div class="field"><label for="nt">Headline</label><input id="nt" name="title" required maxlength="120" value="${n?.title || ''}"></div>
      <div class="field"><label for="nb">Message</label><textarea id="nb" name="body" rows="5" maxlength="4000" required>${n?.body || ''}</textarea></div>
      <div class="field"><label for="nd">Date</label><input id="nd" name="published_on" type="date" value="${n?.published_on || todayStr()}" required></div>
      <p class="muted small">Everyone can see news, including people who aren't signed in.</p>
      <div class="row-actions"><button class="btn primary" type="submit">${n ? 'Save' : 'Post'}</button>
        ${n ? html`<button class="btn ghost" type="button" data-action="news-cancel">Cancel</button>` : ''}</div>
    </form>`;
  return html`
    <a class="back" href="${back || '#/'}">${icon.back} ${back ? 'Manage' : 'Home'}</a>
    <h1 class="title">${canEdit ? 'Post news' : 'News'}</h1>
    ${canEdit && !editing ? form(null) : ''}
    ${items.length ? html`<div class="stack">${items.map((n) => (editing === n.id ? form(n) : html`
      <article class="card news-item">
        <p class="muted small">${longDate(n.published_on)}</p>
        <h2 class="ride-title">${n.title}</h2>
        <p class="news-body">${n.body}</p>
        ${canEdit ? html`<div class="row-actions">
          <button class="btn ghost small" type="button" data-action="news-edit" data-id="${n.id}">Edit</button>
          <button class="btn ghost small" type="button" data-action="news-delete" data-id="${n.id}">Delete</button></div>` : ''}
      </article>`))}</div>` : html`<p class="empty">No news yet.</p>`}`;
}

export function publicRidesView({ rides, openMonths = {} }) {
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
            ${cancelled ? html`<span class="badge danger">Cancelled${r.cancel_reason ? ` (${r.cancel_reason})` : ''}</span>` : ''}
            <dl class="where">
              <div><dt>Meet</dt><dd>${hhmm(r.meet_time)} · ${r.meet_place}${r.meet_detail ? html`<br><span class="muted">${r.meet_detail}</span>` : ''}</dd></div>
              <div><dt>Finish</dt><dd>${r.end_time ? `${hhmm(r.end_time)} · ` : ''}${r.end_place}${r.end_detail ? html`<br><span class="muted">${r.end_detail}</span>` : ''}</dd></div>
              ${r.distance_miles ? html`<div><dt>Miles</dt><dd>About ${num(r.distance_miles)} miles</dd></div>` : ''}
            </dl>
            ${r.notes ? html`<p class="muted pub-notes">${r.notes}</p>` : ''}
          </div>
        </div>
      </article>`;
  };
  const groups = groupByMonth(rides);
  return authShell(html`
    <a class="back" href="#/">${icon.back} Home</a>
    <h1 class="title">Upcoming rides</h1>
    <p class="muted">Open to everyone, guests welcomed.</p>
    ${rides.length ? monthGroups(groups, card, openMonths)
      : html`<p class="empty">No rides are listed at the moment. Check back soon.</p>`}
    ${larcoCredit()}`, html`<button class="btn primary small signin-chip" type="button" data-action="show-signin">Sign in</button>`);
}

export function signInView({ step, email, name, error }) {
  return authShell(html`
    <p><button class="link" type="button" data-action="hide-signin">← Back</button></p>
    <h1 class="title">Sign in</h1>
    <p class="muted">${RIDER_FEATURES ? 'Use the email address the club has for you. ' : 'For road captains and the club manager. '}No password to remember.</p>
    ${error ? html`<div class="notice danger" role="alert">${error}</div>` : ''}
    ${step === 'code' ? html`
      <div class="notice" role="status">We've emailed <strong>${email}</strong>. Open the email and tap <strong>Sign in</strong>. It works once and runs out after a while, so use the newest email.</div>
      <p class="muted small">Tap it on this device if you can. Can't see it? Check your junk folder.</p>
      ${(window.APP_CONFIG || {}).SIGNIN_CODE ? html`
      <details class="notice">
        <summary>Got a code in the email instead?</summary>
        <form class="stack" data-form="verify" autocomplete="off">
          <div class="field"><label for="code">Code from the email</label>
            <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required></div>
          <button class="btn primary block" type="submit">Sign in</button>
        </form>
      </details>` : ''}
      <p><button class="link" type="button" data-action="signin-restart">Use a different email</button></p>
    ` : html`
      <form class="stack" data-form="signin">
        ${RIDER_FEATURES ? '' : html`<div class="field"><label for="name">Your name <span class="muted">(first time only)</span></label>
          <input id="name" name="name" autocomplete="name" maxlength="80" value="${name || ''}"></div>`}
        <div class="field"><label for="email">Email address</label>
          <input id="email" name="email" type="email" autocomplete="email" inputmode="email" required value="${email || ''}"></div>
        <button class="btn primary block" type="submit">Email me a sign-in link</button>
      </form>
    `}
    ${larcoCredit(true)}`);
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
    <h1 class="title">Welcome${me.full_name && me.full_name.includes('@') === false && me.full_name !== me.email.split('@')[0] ? `, ${me.full_name.split(' ')[0]}` : ''}</h1>
    <p class="muted">One more step: link your club membership so we know it's you.</p>
    ${error ? html`<div class="notice danger" role="alert">${error}</div>` : ''}
    <form class="stack" data-form="claim" autocomplete="off">
      <div class="field"><label for="mn">Your HOG number <span class="muted">(or member number)</span></label>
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
  ${back ? html`<a class="back" href="#/rides">${icon.back} Rides</a>` : ''}
  <h1 class="title">${title}</h1><p class="muted">${text}</p>`;

// ---------------------------------------------------------------------------
// Rides list
// ---------------------------------------------------------------------------

/** "I'm going" / "Can't make it": the answer shows, and tapping it again clears it. */
function rsvpButtons(r, size = 'small') {
  const st = r.my_signup?.status || '';
  return html`<div class="rsvp" role="group" aria-label="Are you coming to ${r.title}?">
    <button class="btn ${size} ${st === 'going' ? 'primary' : 'outline'}" type="button" data-action="rsvp" data-id="${r.id}" data-status="going" data-current="${st}" aria-pressed="${(st === 'going') ? 'true' : 'false'}">${st === 'going' ? html`${icon.tick} Going` : "I'm going"}</button>
    <button class="btn ${size} ${st === 'not_going' ? 'no-on' : 'outline'}" type="button" data-action="rsvp" data-id="${r.id}" data-status="not_going" data-current="${st}" aria-pressed="${(st === 'not_going') ? 'true' : 'false'}">${st === 'not_going' ? 'Not going' : "Can't make it"}</button>
  </div>`;
}

function rideCard(r, today) {
  const p = dateParts(r.ride_date);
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
          ${cancelled ? html`<span class="badge danger">Cancelled${r.cancel_reason ? ` (${r.cancel_reason})` : ''}</span>` : ''}
          <dl class="where">
            <div><dt>Meet</dt><dd>${hhmm(r.meet_time)} · ${r.meet_place}</dd></div>
            <div><dt>Finish</dt><dd>${r.end_time ? `${hhmm(r.end_time)} · ` : ''}${r.end_place}</dd></div>
            ${r.distance_miles ? html`<div><dt>Miles</dt><dd>${num(r.distance_miles)}</dd></div>` : ''}
          </dl>
        </div>
      </div>
      ${RIDER_FEATURES ? html`<div class="ride-foot">
        <span class="muted">${plural(r.going_count, 'rider', 'riders')} ${past ? 'went' : 'going'}</span>
        ${cancelled || past || r.status === 'draft' ? '' : r.register_closed ? html`<span class="badge">Finished</span>` : rsvpButtons(r)}
      </div>` : ''}
    </article>`;
}

export function ridesView({ rides }, ui) {
  const today = todayStr();
  let list;
  let empty;
  if (ui.tab === 'going') {
    list = rides.filter((r) => r.ride_date >= today && r.my_signup?.status === 'going' && r.status !== 'cancelled');
    empty = "You haven't said you're going to any rides yet.";
  } else if (ui.tab === 'past') {
    list = rides.filter((r) => r.ride_date < today).reverse();
    empty = 'No past rides yet.';
  } else {
    list = rides.filter((r) => r.ride_date >= today);
    empty = 'No rides posted yet. Check back soon.';
  }
  const tab = (key, label) => html`<button type="button" class="pill ${ui.tab === key ? 'on' : ''}" data-action="tab" data-tab="${key}" aria-pressed="${(ui.tab === key) ? 'true' : 'false'}">${label}</button>`;
  const groups = ui.tab === 'past' ? groupByMonth(list.slice().reverse()).reverse().map((g) => ({ ...g, rides: g.rides.slice().reverse() })) : groupByMonth(list);
  return html`
    <h1 class="title">Rides</h1>
    <div class="pills" role="group" aria-label="Show">${tab('upcoming', 'Upcoming')}${RIDER_FEATURES ? tab('going', "I'm going") : ''}${tab('past', 'Past')}</div>
    ${list.length
      ? monthGroups(groups, (r) => rideCard(r, today), ui.openMonths?.[ui.tab] || {})
      : html`<p class="empty">${empty}</p>`}
    ${larcoCredit()}`;
}

// ---------------------------------------------------------------------------
// Ride details
// ---------------------------------------------------------------------------

export function rideView({ me, ride, going, bikes, modal: m = null }) {
  const today = todayStr();
  const past = ride.ride_date < today;
  const cancelled = ride.status === 'cancelled';
  const st = ride.my_signup?.status || '';
  const mine = st === 'going';
  const open = !past && !cancelled && ride.status !== 'draft' && !ride.register_closed;
  const selected = mine ? ride.my_signup.bike_id || '' : (bikes.find((b) => b.is_default) || bikes[0])?.id || '';
  return html`
    <a class="back" href="#/rides">${icon.back} Rides</a>
    <p class="eyebrow">${longDate(ride.ride_date)}</p>
    <h1 class="title">${ride.title}</h1>
    ${ride.status === 'draft' ? html`<span class="badge">Draft, only you can see this</span>` : ''}
    ${ride.captain_name ? html`<p class="muted">Road captain: <strong>${ride.captain_name}</strong></p>` : ''}
    ${ride.distance_miles ? html`<p class="muted">Distance: about <strong>${num(ride.distance_miles)} miles</strong></p>` : ''}
    ${cancelled ? html`<div class="notice danger" role="alert">This ride has been cancelled${ride.cancel_reason ? html` due to <strong>${ride.cancel_reason}</strong>` : ''}.</div>` : ''}
    ${ride.register_closed && !cancelled ? html`<div class="notice" role="status">This ride has been finished, so replies are closed.</div>` : ''}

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
      <section class="card stack coming">
      <h2 class="h2">Are you coming?</h2>
      <div class="rsvp big" role="group" aria-label="Are you coming?">
        <button class="btn ${mine ? 'primary' : 'outline'}" type="button" data-action="rsvp" data-id="${ride.id}" data-status="going" data-current="${st}" data-page="1" aria-pressed="${(mine) ? 'true' : 'false'}">${mine ? html`${icon.tick} Going` : 'Going'}</button>
        <button class="btn ${st === 'not_going' ? 'no-on' : 'outline'}" type="button" data-action="rsvp" data-id="${ride.id}" data-status="not_going" data-current="${st}" data-page="1" aria-pressed="${(st === 'not_going') ? 'true' : 'false'}">Not going</button>
      </div>
      ${st === 'not_going' ? '' : html`
      <div class="field">
        <label for="pillion">Taking a pillion?</label>
        <input id="pillion" name="pillion" maxlength="80" placeholder="Pillion's name (leave blank if not)" autocomplete="off"
          value="${mine ? ride.my_signup.pillion_name || '' : me.passenger_name || ''}" data-change="set-pillion" data-id="${ride.id}">
      </div>
      <div class="field">
        <label for="bike">Which bike?</label>
        ${bikes.length ? html`
          <select id="bike" data-change="set-bike" data-id="${ride.id}">
            ${bikes.map((b) => html`<option value="${b.id}" ${attr(b.id === selected, 'selected')}>${bikeLabel(b)}</option>`)}
            <option value="" ${attr(!selected, 'selected')}>Another bike</option>
          </select>` : html`<a class="btn outline small" href="#/garage">Add a bike</a>`}
      </div>`}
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
            <a class="btn outline" href="#/summary/${ride.id}">Ride summary</a>
            <a class="btn outline" href="#/edit/${ride.id}">Edit ride</a>` : ''}
          ${cancelled
            ? (isManager(me.role) ? html`<button class="btn outline" type="button" data-action="reinstate-ride" data-id="${ride.id}">Reinstate ride</button>` : '')
            : !ride.register_closed && !past ? html`<button class="btn outline danger" type="button" data-action="cancel-open" data-id="${ride.id}">Cancel ride</button>` : ''}
        </div>
      </section>` : ''}
    ${m?.type === 'cancel' ? cancelModal(ride, m) : ''}

`;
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

const callBtn = (label, number) => (number
  ? html`<a class="btn small outline" href="${telHref(number)}">${icon.phone} ${label}</a>` : '');

export function registerView({ me, reg }, ui) {
  const { ride, rows, counts, closed, incidents = [] } = reg;
  const canEdit = !closed || isManager(me.role);
  const pct = counts.signedUp ? Math.round((counts.checkedSigned / counts.signedUp) * 100) : 0;
  const waiting = rows.filter((r) => !r.checkin).length;
  const row = (r) => html`
    <li class="reg-row ${r.checkin ? 'is-in' : ''}" data-state="${r.checkin ? 'in' : 'out'}" data-search="${`${r.name} ${r.road_name} ${r.bike_label} ${r.pillion?.name || ''} ${r.member_number || ''} ${r.hog_number || ''}`.toLowerCase()}">
      <div class="reg-main">
        <p class="reg-name">${r.name}${r.road_name ? html` <span class="muted">“${r.road_name}”</span>` : ''}
          ${!r.signed_up && (r.guest || counts.signedUp) ? html`<span class="badge">${r.guest ? 'Guest' : 'Walk-up'}</span>` : ''}
          ${r.first_aid ? html`<span class="badge accent">First aid</span>` : ''}</p>
        ${r.member_number ? html`<p class="muted reg-num">Member ${r.member_number}</p>` : ''}
        <p class="reg-bike">${r.bike_label ? html`<span class="plate-text">${r.bike_label}</span>` : html`<span class="muted">No bike listed</span>`}</p>
        ${r.pillion ? html`<p class="reg-pillion">${icon.pillion} Pillion: <strong>${r.pillion.name}</strong>${r.pillion.checked ? '' : html` <span class="muted">(planned)</span>`}</p>` : ''}
        <details class="reg-details" ${attr(!!r.checkin && !r.phone && !r.emergency, 'open')}>
          <summary>Details</summary>
          ${r.phone ? html`<p>Mobile: <a href="${telHref(r.phone)}">${r.phone}</a></p>` : html`<p class="muted">No mobile number on file.</p>`}
          ${r.checkin
            ? (r.emergency
              ? html`<p>Emergency contact: <strong>${r.emergency.name || 'Not named'}</strong>${r.emergency.relationship ? ` (${r.emergency.relationship})` : ''}${r.emergency.phone ? html` · <a href="${telHref(r.emergency.phone)}">${r.emergency.phone}</a>` : ''}</p>`
              : html`<p class="warn">No emergency contact on file for ${r.name}.</p>`)
            : html`<p class="muted small">Their emergency contact appears here once they are checked in.</p>`}
          ${r.pillion?.checked ? html`<p>Pillion ${r.pillion.name}: ${r.pillion.phone ? html`<a href="${telHref(r.pillion.phone)}">${r.pillion.phone}</a>` : html`<span class="muted">no mobile</span>`}${r.pillion.emergency ? html` · emergency ${r.pillion.emergency.name || ''} ${r.pillion.emergency.phone ? html`<a href="${telHref(r.pillion.emergency.phone)}">${r.pillion.emergency.phone}</a>` : ''}` : ''}</p>` : ''}
          ${!r.guest ? (r.hog_number ? html`<p>HOG number: <strong>${r.hog_number}</strong>${r.hog_expiry ? html` · expires ${niceDate(r.hog_expiry)}${isExpired(r.hog_expiry) ? html` <span class="badge danger">Expired</span>` : ''}` : ''}</p>` : html`<p class="muted">No HOG number on file.</p>`) : ''}
          ${r.advanced_rider ? html`<p>Advanced rider: ${r.advanced_rider}</p>` : ''}
          ${r.first_aid ? html`<p>First aid: ${r.first_aid}</p>` : ''}
          ${r.member_status ? html`<p class="muted small">Membership status: ${r.member_status}</p>` : ''}
        </details>
        ${r.checkin ? html`
          <p class="reg-odo">${r.miles != null ? html`Odometer ${r.odo_start.toLocaleString('en-GB')} → ${r.odo_end.toLocaleString('en-GB')} · <strong>${fmtMiles(r.miles)}</strong>`
            : r.odo_start != null ? html`Odometer start ${r.odo_start.toLocaleString('en-GB')}` : html`<span class="muted">No odometer reading yet</span>`}</p>
          ${r.phone || r.emergency?.phone ? html`<div class="reg-calls">${callBtn('Call', r.phone)}${callBtn('Emergency', r.emergency?.phone)}</div>` : ''}
          <div class="reg-tools">
            <button class="btn small outline" type="button" data-action="pillion-open" data-id="${r.checkin.id}" data-name="${r.pillion?.name || r.passenger_name || ''}" data-phone="${r.pillion?.phone || ''}" data-en="${r.pillion?.emergency?.name || ''}" data-ep="${r.pillion?.emergency?.phone || ''}" data-has="${r.pillion?.checked ? '1' : ''}" data-who="${r.name}" ${attr(!canEdit, 'disabled')}>${r.pillion?.checked ? 'Pillion' : '+ Pillion'}</button>
            <button class="btn small outline" type="button" data-action="odo-open" data-id="${r.checkin.id}" data-start="${r.odo_start ?? ''}" data-end="${r.odo_end ?? ''}" data-who="${r.name}" ${attr(!canEdit, 'disabled')}>Odometer</button>
          </div>` : ''}
      </div>
      ${r.checkin
        ? html`<button class="btn here" type="button" data-action="undo-checkin" data-id="${r.checkin.id}" aria-label="${r.name} is checked in. Tap to undo" ${attr(!canEdit, 'disabled')}>${icon.tick} Here</button>`
        : html`<button class="btn outline" type="button" data-action="checkin" data-rider="${r.rider_id}" data-name="${r.name}" data-bike="${r.bike_label}" data-pillion="${r.pillion?.name || ''}" aria-label="Check in ${r.name}" ${attr(!canEdit, 'disabled')}>Check in</button>`}
    </li>`;
  const fpill = (key, label) => html`<button type="button" class="pill ${(ui.regFilter || 'all') === key ? 'on' : ''}" data-action="reg-filter" data-filter="${key}" aria-pressed="${((ui.regFilter || 'all') === key) ? 'true' : 'false'}">${label}</button>`;

  return html`
    <a class="back" href="#/checkin">${icon.back} All rides</a>
    <p class="eyebrow">Check-in</p>
    <h1 class="title">${ride.title}</h1>
    <p class="muted">${shortDate(ride.ride_date)} · ${hhmm(ride.meet_time)} · ${ride.meet_place}${ride.distance_miles ? ` · about ${num(ride.distance_miles)} miles` : ''}</p>

    <section class="card progress" aria-label="Progress">
      <p class="big"><b>${counts.people}</b> <span>on the ride</span></p>
      <p class="muted">${plural(counts.checked, 'rider', 'riders')}${counts.pillions ? ` + ${plural(counts.pillions, 'pillion', 'pillions')}` : ''}${counts.signedUp ? ` · ${counts.checkedSigned} of ${counts.signedUp} signed up${counts.walkUps ? ` · ${plural(counts.walkUps, 'walk-up', 'walk-ups')}` : ''}` : ''}</p>
      ${counts.signedUp ? html`<div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>` : ''}
    </section>

    ${closed ? html`<div class="notice" role="status">This ride has been finished and saved.${isManager(me.role) ? ' As manager you can still make changes or reopen it.' : ' Ask the club manager if something needs correcting.'}</div>` : ''}

    <div class="field reg-search">
      <label class="visually-hidden" for="rsearch">Search riders</label>
      <input id="rsearch" type="search" placeholder="Search name, road name, HOG number or plate" data-input="reg-search" autocomplete="off">
    </div>
    ${rows.length ? html`<div class="pills" role="group" aria-label="Show">${fpill('all', `Everyone (${rows.length})`)}${fpill('out', `Still to arrive (${waiting})`)}${fpill('in', `Here (${rows.length - waiting})`)}</div>` : ''}

    ${rows.length ? html`<ul class="reg-list" id="reg-list">${rows.map(row)}</ul><p class="empty" id="reg-none" hidden>No match.</p>`
      : html`<p class="empty">Nobody is on the register yet. Tap “Add rider” and search the member list as people arrive.</p>`}

    <section aria-label="Incidents">
      <div class="split"><h2 class="h2">Incidents</h2>
        <button class="btn small outline" type="button" data-action="incident-open">+ Report</button></div>
      ${incidents.length ? html`<ul class="stack">${incidents.map((i) => html`<li class="card incident">
        <p><span class="badge ${i.kind === 'accident' || i.kind === 'medical' ? 'danger' : ''}">${INCIDENT_KINDS[i.kind] || 'Other'}</span> ${i.people ? html`<strong>${i.people}</strong>` : ''}</p>
        <p class="pre">${i.description}</p>
        <p class="muted small">${i.reported_by_name ? `Reported by ${i.reported_by_name}` : 'Reported'}</p>
        ${canEdit ? html`<button class="btn ghost small" type="button" data-action="incident-delete" data-id="${i.id}">Delete</button>` : ''}
      </li>`)}</ul>` : html`<p class="muted">None reported.</p>`}
    </section>

    <div class="actionbar two">
      <button class="btn outline" type="button" data-action="walkup-open" ${attr(!canEdit, 'disabled')}>+ Add rider</button>
      ${closed
        ? (isManager(me.role) ? html`<button class="btn primary" type="button" data-action="register-toggle" data-id="${ride.id}" data-closed="1">Reopen register</button>` : '')
        : ride.ride_date > todayStr()
          ? (ride.status === 'cancelled' ? html`<button class="btn primary" type="button" disabled>Cancelled</button>` : html`<button class="btn outline danger" type="button" data-action="cancel-go" data-id="${ride.id}">Cancel ride</button>`)
          : html`<button class="btn primary" type="button" data-action="finish-open">Finish ride</button>`}
    </div>
    ${ui.modal?.type === 'walkup' ? walkupModal(ui.modal) : ''}
    ${ui.modal?.type === 'pillion' ? pillionModal(ui.modal) : ''}
    ${ui.modal?.type === 'odo' ? odoModal(ui.modal) : ''}
    ${ui.modal?.type === 'incident' ? incidentModal(ui.modal) : ''}
    ${ui.modal?.type === 'finish' ? finishModal(ui.modal, reg) : ''}`;
}

function pillionModal(m) {
  return modal('Pillion', html`
    <p class="muted">Riding with <strong>${m.who}</strong>. Pillions are counted as people on the ride.</p>
    <form class="stack" data-form="pillion">
      <input type="hidden" name="id" value="${m.id}">
      <div class="field"><label for="pn2">Pillion's name</label><input id="pn2" name="name" value="${m.name}" maxlength="80" autofocus autocomplete="off"></div>
      <div class="field"><label for="pn3">Their mobile <span class="muted">(optional)</span></label><input id="pn3" name="phone" value="${m.phone || ''}" maxlength="30" inputmode="tel" autocomplete="off"></div>
      <div class="two-col">
        <div class="field"><label for="pn4">Emergency contact <span class="muted">(optional)</span></label><input id="pn4" name="emergency_name" value="${m.en || ''}" maxlength="80" autocomplete="off"></div>
        <div class="field"><label for="pn5">Their number</label><input id="pn5" name="emergency_phone" value="${m.ep || ''}" maxlength="30" inputmode="tel" autocomplete="off"></div>
      </div>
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

function cancelModal(ride, m) {
  const reason = (key, label) => html`<label class="radio"><input type="radio" name="reason" value="${key}" ${attr((m.reason || 'weather') === key, 'checked')} data-change="cancel-reason"> ${label}</label>`;
  return modal('Cancel this ride', html`
    <form class="stack" data-form="cancel">
      <input type="hidden" name="id" value="${ride.id}">
      <p class="muted">${ride.title}, ${longDate(ride.ride_date)}</p>
      <fieldset class="field"><legend>Why?</legend>
        ${reason('weather', 'Adverse weather')}${reason('illness', 'Illness')}${reason('unforeseen', 'Unforeseen circumstances')}${reason('other', 'Another reason')}
      </fieldset>
      <div class="field"><label for="cn">${(m.reason || 'weather') === 'other' ? 'The reason' : 'Anything to add?'} <span class="muted">${(m.reason || 'weather') === 'other' ? '' : '(optional)'}</span></label>
        <textarea id="cn" name="note" rows="3" maxlength="500" ${attr(m.reason === 'other', 'required')} placeholder="${m.reason === 'other' ? 'e.g. the venue has closed' : 'e.g. the next ride is on Sunday'}"></textarea></div>
      <p class="muted small">The ride is marked cancelled for everyone, and an email goes to every club member: "Due to adverse weather, this ride has been cancelled."</p>
      <div class="row-actions"><button class="btn primary danger" type="submit">Cancel ride and email everyone</button><button class="btn ghost" type="button" data-action="modal-close">Keep the ride</button></div>
    </form>`);
}

function incidentModal() {
  return modal('Report an incident', html`
    <form class="stack" data-form="incident">
      <div class="field"><label for="ik">What kind of incident?</label>
        <select id="ik" name="kind">${Object.entries(INCIDENT_KINDS).map(([k, label]) => html`<option value="${k}" ${attr(k === 'other', 'selected')}>${label}</option>`)}</select></div>
      <div class="field"><label for="ip">Who was involved? <span class="muted">(optional)</span></label><input id="ip" name="people" maxlength="200" placeholder="Names" autocomplete="off"></div>
      <div class="field"><label for="id">What happened?</label><textarea id="id" name="description" rows="5" maxlength="2000" required autofocus placeholder="Where, when, what was done, who was told"></textarea></div>
      <div class="row-actions"><button class="btn primary" type="submit">Save report</button><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>
    </form>`);
}

function finishModal(m, reg) {
  const { counts, ride, incidents = [] } = reg;
  return modal('Finish this ride', html`
    <p class="muted"><strong>${counts.people}</strong> on the ride: ${plural(counts.checked, 'rider', 'riders')}${counts.pillions ? ` and ${plural(counts.pillions, 'pillion', 'pillions')}` : ''}${counts.walkUps ? `, ${plural(counts.walkUps, 'walk-up', 'walk-ups')}` : ''}. ${incidents.length ? `${plural(incidents.length, 'incident', 'incidents')} reported.` : 'No incidents reported.'}</p>
    <form class="stack" data-form="finish">
      <input type="hidden" name="id" value="${ride.id}">
      <div class="field"><label for="fd">Distance ridden (miles)</label>
        <input id="fd" name="distance" value="${m.distance ?? ride.distance_miles ?? ''}" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" autofocus>
        <p class="muted small">Planned: ${ride.distance_miles ? `${num(ride.distance_miles)} miles` : 'not set'}. Change it if the route was different.</p></div>
      <p class="muted small">This saves the ride and locks the register. Only the club manager can change it afterwards.</p>
      <div class="row-actions"><button class="btn primary" type="submit">Finish and save</button><button class="btn ghost" type="button" data-action="modal-close">Not yet</button></div>
    </form>`);
}

function walkupModal(m) {
  const tab = (key, label) => html`<button type="button" class="pill ${m.mode === key ? 'on' : ''}" data-action="walkup-mode" data-mode="${key}" aria-pressed="${(m.mode === key) ? 'true' : 'false'}">${label}</button>`;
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
          <input id="dq" type="search" placeholder="Name, HOG number or member number" data-input="dir-search" autocomplete="off" autofocus></div>
        <div id="dir-results" aria-live="polite"><p class="muted">Type at least two letters.</p></div>
      `) : html`
        <p class="muted small">For someone trying the club. Their details are kept with this ride for the road captains.</p>
        <div class="field"><label for="gn">Name</label><input id="gn" name="name" maxlength="80" required autofocus autocomplete="off"></div>
        <div class="field"><label for="gm">Mobile</label><input id="gm" name="phone" maxlength="30" inputmode="tel" autocomplete="off"></div>
        <div class="two-col">
          <div class="field"><label for="ge">Emergency contact</label><input id="ge" name="emergency_name" maxlength="80" autocomplete="off"></div>
          <div class="field"><label for="gq">Their number</label><input id="gq" name="emergency_phone" maxlength="30" inputmode="tel" autocomplete="off"></div>
        </div>
        <div class="field"><label for="gb">Bike and number plate</label><input id="gb" name="bike_text" maxlength="120" placeholder="e.g. Triumph Bonneville · AB12 CDE" autocomplete="off"></div>
      `}
      ${m.mode === 'guest' || pick ? html`
        <div class="field"><label for="gp">Pillion <span class="muted">(optional)</span></label><input id="gp" name="pillion" maxlength="80" placeholder="Pillion's name" autocomplete="off"></div>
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
      <span class="muted">${x.hog_number ? `HOG ${x.hog_number} · ` : ''}Member ${x.member_number}${here ? ' · already here' : ''}</span></button></li>`;
  })}</ul>`;
}

// ---------------------------------------------------------------------------
// Garage (profile, bikes, odometer)
// ---------------------------------------------------------------------------

/** Who is coming to a committee meeting: my answer, then everyone's. */
function meetingReplies(m, me, committee, replies) {
  const mine = replies.find((r) => r.meeting_id === m.id && r.member_id === me.id);
  const forMeeting = replies.filter((r) => r.meeting_id === m.id);
  const byId = new Map(forMeeting.map((r) => [r.member_id, r]));
  const yes = committee.filter((c) => byId.get(c.id)?.attending === true);
  const no = committee.filter((c) => byId.get(c.id)?.attending === false);
  const none = committee.filter((c) => !byId.has(c.id));
  const names = (list) => (list.length ? list.map((c) => c.full_name).join(', ') : 'Nobody');
  const past = m.meet_on < todayStr();
  return html`
    ${past || !(me.committee || isManager(me.role)) ? '' : html`
    <div class="rsvp big" role="group" aria-label="Are you attending?">
      <button class="btn small ${mine?.attending === true ? 'primary' : 'outline'}" type="button" data-action="meeting-reply" data-id="${m.id}" data-attending="1" aria-pressed="${(mine?.attending === true) ? 'true' : 'false'}">${mine?.attending === true ? html`${icon.tick} Attending` : 'Attending'}</button>
      <button class="btn small ${mine?.attending === false ? 'no-on' : 'outline'}" type="button" data-action="meeting-reply" data-id="${m.id}" data-attending="0" aria-pressed="${(mine?.attending === false) ? 'true' : 'false'}">Not attending</button>
    </div>`}
    <dl class="replies">
      <div><dt>Attending (${yes.length})</dt><dd>${names(yes)}</dd></div>
      <div><dt>Not attending (${no.length})</dt><dd>${names(no)}</dd></div>
      <div><dt>Not replied (${none.length})</dt><dd>${names(none)}</dd></div>
    </dl>`;
}

/** Write an email. Committee and club manager: any group. Head road captain: road captains or chosen people. Folds open and shut. */
export function emailPanel({ me, mail = {}, counts = null, sent = [], mailReady = false, members = [], open = false }) {
  const full = me.committee || isManager(me.role);
  const groups = full ? ['everyone', 'captains', 'committee', 'individuals'] : ['captains', 'individuals'];
  const label = { everyone: 'Everyone', captains: 'Road captains', committee: 'Committee', individuals: 'Individuals' };
  const audience = groups.includes(mail.audience) ? mail.audience : groups[0];
  const chosen = mail.people || [];
  const chosenSet = new Set(chosen.map((p) => p.member_number));
  const status = { queued: 'Waiting', sending: 'Sending', sent: 'Sent', failed: 'Failed', cancelled: 'Cancelled' };
  return html`
    <details class="card email-panel" ${attr(open || mail.open, 'open')} data-panel="email">
      <summary class="h2 month"><span>Emails</span>${sent.length ? html`<span class="month-count">${plural(sent.length, 'sent', 'sent')}</span>` : ''}</summary>
      ${mailReady ? '' : html`<div class="notice" role="status">The club's email sender isn't set up yet, so emails wait in the queue and go out once it is.</div>`}
      <form class="stack" data-form="email">
        <div class="field"><label for="ea">Send to</label>
          <select id="ea" name="audience" data-change="email-audience">
            ${groups.map((g) => html`<option value="${g}" ${attr(audience === g, 'selected')}>${label[g]}${counts && g !== 'individuals' ? ` (${counts[g] ?? 0})` : ''}</option>`)}
          </select></div>
        ${audience === 'individuals' ? html`
          <div class="field"><label for="ep">Add people</label>
            <select id="ep" data-change="email-add-person">
              <option value="">${members.length ? 'Choose a member…' : 'No members on the list yet'}</option>
              ${members.filter((x) => !chosenSet.has(x.member_number)).map((x) => html`<option value="${x.member_number}" data-name="${x.full_name}">${x.full_name} (${x.member_number})</option>`)}
            </select></div>
          ${chosen.length ? html`<ul class="pills chosen" aria-label="Sending to">${chosen.map((p) => html`<li><button class="pill on" type="button" data-action="email-remove-person" data-number="${p.member_number}" aria-label="Remove ${p.full_name}">${p.full_name} ✕</button></li>`)}</ul>`
            : html`<p class="muted small">Nobody chosen yet.</p>`}` : ''}
        <div class="field"><label for="esu">Subject</label><input id="esu" name="subject" required maxlength="150" value="${mail.subject || ''}"></div>
        <div class="field"><label for="ebo">Message</label><textarea id="ebo" name="body" rows="7" maxlength="10000" required>${mail.body || ''}</textarea></div>
        <div class="row-actions"><button class="btn primary" type="submit">Send</button></div>
      </form>
      ${sent.length ? html`
        <h3 class="label">Sent and queued</h3>
        <ul class="stack">${sent.map((e) => html`<li class="card email-row">
          <div><p class="ride-title">${e.subject}</p>
            <p class="muted small">${longDate(String(e.created_at).slice(0, 10))} · to ${e.audience_label} · ${plural(e.recipient_count, 'person', 'people')}${e.created_by_name ? ` · by ${e.created_by_name}` : ''}</p></div>
          <span class="badge ${e.status === 'sent' ? 'ok' : e.status === 'failed' ? 'danger' : ''}">${status[e.status] || e.status}</span>
        </li>`)}</ul>` : ''}
    </details>`;
}

export function emailsView(args) {
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <h1 class="title">Emails</h1>
    ${emailPanel({ ...args, open: true })}`;
}

/** Committee meetings: upcoming first, past ones folded away. Committee and club manager only. */
export function committeeView({ me, items, editing = null, adding = false, showAll = false, mail = {}, counts = null, sent = [], mailReady = false, members = [], committee = [], replies = [], openMeeting = null }) {
  const today = todayStr();
  const upcoming = items.filter((m) => m.meet_on >= today);
  const past = items.filter((m) => m.meet_on < today).reverse();
  const form = (m) => html`
    <form class="card stack" data-form="meeting" data-id="${m?.id || ''}">
      <h2 class="h2">${m ? 'Edit meeting' : 'Add a meeting'}</h2>
      <div class="field"><label for="mt">What</label><input id="mt" name="title" required maxlength="120" value="${m?.title || 'Committee meeting'}"></div>
      <div class="two-col">
        <div class="field"><label for="md">Date</label><input id="md" name="meet_on" type="date" required value="${m?.meet_on || ''}"></div>
        <div class="field"><label for="mh">Time</label><input id="mh" name="meet_time" type="time" value="${m?.meet_time ? hhmm(m.meet_time) : '19:30'}"></div>
      </div>
      <div class="field"><label for="mp">Where</label><input id="mp" name="place" required maxlength="200" value="${m?.place || ''}" placeholder="e.g. The Swan, Pangbourne, or Zoom"></div>
      <div class="field"><label for="mn">Notes <span class="muted">(optional)</span></label><textarea id="mn" name="notes" rows="3" maxlength="2000">${m?.notes || ''}</textarea></div>
      <div class="row-actions"><button class="btn primary" type="submit">Save</button>
        <button class="btn ghost" type="button" data-action="meeting-cancel">Cancel</button></div>
    </form>`;
  const item = (m) => (editing === m.id ? form(m) : html`
    <details class="card meet" data-meeting="${m.id}" ${attr(openMeeting === m.id, 'open')}>
      <summary>
        <span class="datebox" aria-hidden="true"><span class="mon">${dateParts(m.meet_on).mon}</span><span class="day">${dateParts(m.meet_on).day}</span><span class="dow">${dateParts(m.meet_on).dow}</span></span>
        <span class="ride-title">${m.title}</span>
        <span class="visually-hidden">${longDate(m.meet_on)}</span>
      </summary>
      <div class="meet-body">
        <p>${longDate(m.meet_on)}${m.meet_time ? ` · ${hhmm(m.meet_time)}` : ''}</p>
        <p>${m.place} · <a class="link" href="${mapsLink(m.place)}" target="_blank" rel="noopener">Map</a></p>
        ${m.notes ? html`<p class="muted news-body">${m.notes}</p>` : ''}
        ${meetingReplies(m, me, committee, replies)}
        <div class="pills">
          <button class="pill" type="button" data-action="meeting-ics" data-id="${m.id}">Add to my calendar</button>
          <button class="pill" type="button" data-action="meeting-edit" data-id="${m.id}">Edit</button>
          <button class="pill" type="button" data-action="meeting-delete" data-id="${m.id}">Delete</button>
        </div>
      </div>
    </details>`);
  const shown = showAll ? upcoming : upcoming.slice(0, 2);
    return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <h1 class="title one-line">Committee calendar</h1>
    ${adding ? form(null) : html`<button class="btn primary" type="button" data-action="meeting-add">+ Add a meeting</button>`}
    <h2 class="h2">Coming up</h2>
    ${shown.length ? html`<div class="stack">${shown.map(item)}</div>` : html`<p class="empty">No meetings in the diary.</p>`}
    ${upcoming.length > 2 ? html`<button class="btn ghost small" type="button" data-action="meetings-all">${showAll ? 'Show the next 2 only' : `Show all ${upcoming.length} coming up`}</button>` : ''}
    ${past.length ? html`<details class="month-group"><summary class="h2 month"><span>Past meetings</span><span class="month-count">${past.length}</span></summary><div class="stack">${past.map(item)}</div></details>` : ''}

    ${emailPanel({ me, mail, counts, sent, mailReady, members })}`;
}

/** The Manage tab: the club manager's, head road captain's and committee's screens in one place. */
export function manageView({ me, pending = 0, newToReview = 0, open = {} }) {
  const card = (href, title, text = '', badge = '') => html`<a class="card link-card compact" href="${href}"><div><p class="ride-title">${title}</p>${text ? html`<p class="muted small">${text}</p>` : ''}</div>${badge}</a>`;
  const mgr = isManager(me.role);
  const rev = isReviewer(me.role);
  const com = me.committee || mgr;
  const section = (key, title, body, badge = '') => html`
    <details class="manage-section" data-section="${key}" ${attr(!!open[key], 'open')}>
      <summary class="h2 month"><span>${title}</span>${badge}</summary>
      <div class="stack">${body}</div>
    </details>`;
  const badge = (n, word) => (n ? html`<span class="badge accent">${n} ${word}</span>` : '');
  return html`
    <p class="eyebrow">${mgr ? 'Club manager' : rev ? 'Head road captain' : 'Committee'}</p>
    <h1 class="title">Manage</h1>
    ${rev ? section('rides', 'Rides', html`
      ${card('#/summary', 'Ride summaries', '', badge(newToReview, 'new'))}
      ${mgr ? card('#/new', 'Post a ride', 'Add one ride') : ''}
      ${mgr ? card('#/import-rides', 'Import rides', 'Excel, CSV or calendar') : ''}`, badge(newToReview, 'new')) : ''}
    ${section('club', 'Emails and news', html`
      ${card('#/emails', 'Emails', 'Email members')}
      ${com ? card('#/manage-news', 'News', 'Post club news') : ''}`)}
    ${com ? section('committee', 'Committee', html`${card('#/committee', 'Committee calendar', "Meetings and who's coming")}`) : ''}
    ${canSetLevels(me) || mgr ? section('members', 'Members', html`
      ${canSetLevels(me) ? card('#/members', 'Members and levels', mgr ? 'Approve and set levels' : 'Choose road captains', badge(pending, 'waiting')) : ''}
      ${mgr ? html`
        ${card('#/import', 'Import members', 'Membermojo CSV or Excel')}
        ${card('#/odometer', 'Odometer round', 'Latest readings')}
        ${card('#/reports', 'Attendance report', 'Rides and miles per person')}` : ''}`, badge(pending, 'waiting')) : ''}`;
}

export function garageView({ me, bikes, stats, signedUp, pending, mode, newToReview = 0 }, ui) {
  const round = roundOf(todayStr());
  const dueBikes = bikes.filter((b) => !b.last_reading || b.last_reading.read_on < round.from);
  const bike = (b) => {
    const due = !b.last_reading || b.last_reading.read_on < round.from;
    const key = 'bike-' + b.id;
    return html`
    <details class="card bike fold" data-fold="${key}" ${attr(!!ui?.folds?.[key], 'open')}>
      <summary class="bike-sum">
        <span class="bike-thumb">${b.photo_url ? html`<img src="${b.photo_url}" alt="">` : icon.garage}</span>
        <span class="bike-sum-name"><span class="ride-title">${b.make_model}</span>${due ? html`<span class="badge danger">Reading due</span>` : ''}</span>
      </summary>
      <div class="bike-head">
        <button class="bike-photo" type="button" data-action="photo-open" data-id="${b.id}" aria-label="${b.photo_url ? 'Change' : 'Add'} photo of ${b.make_model}">
          ${b.photo_url ? html`<img src="${b.photo_url}" alt="${b.make_model}">` : html`<span class="ph">${icon.garage}<small>Add photo</small></span>`}
        </button>
        <div class="bike-info">
          <div class="split"><p class="ride-title">${b.make_model}</p>${b.is_default ? html`<span class="badge accent">Default</span>` : ''}</div>
          <p class="muted">${[b.year, b.colour].filter(Boolean).join(' · ') || 'No other details'}</p>
          <p><span class="plate">${b.reg}</span></p>
        </div>
      </div>
      <div class="odo-line ${due ? 'is-due' : ''}">
        <div>
          ${b.last_reading ? html`<p><strong>${miles(b.last_reading.reading)}</strong> <span class="muted">on ${niceDate(b.last_reading.read_on)}</span></p>` : html`<p class="muted">No odometer reading yet</p>`}
          ${due ? html`<span class="badge danger">Reading due</span>` : html`<span class="badge ok">Up to date</span>`}
        </div>
        <button class="btn small ${due ? 'primary' : 'outline'}" type="button" data-action="reading-open" data-id="${b.id}" data-name="${b.make_model}">Add reading</button>
      </div>
      <div class="row-actions">
        <button class="btn small outline" type="button" data-action="bike-edit" data-id="${b.id}">Edit</button>
        ${b.is_default ? '' : html`<button class="btn small outline" type="button" data-action="bike-default" data-id="${b.id}">Make default</button>`}
        <button class="btn small outline danger" type="button" data-action="bike-delete" data-id="${b.id}" data-name="${b.make_model}">Remove</button>
      </div>
    </details>`;
  };
  const levelBtn = (level) => html`<button type="button" class="pill ${levelOf(me) === level ? 'on' : ''}" data-action="demo-level" data-level="${level}" aria-pressed="${(levelOf(me) === level) ? 'true' : 'false'}">${LEVELS[level]}</button>`;
  return html`
    <div class="profile-head">
      <div class="avatar big" aria-hidden="true">${initials(me.full_name)}</div>
      <div><h1 class="title tight">${me.full_name || (RIDER_FEATURES ? 'Your garage' : 'Your account')}</h1>
        <p class="muted">${levelLabel(me)}${me.road_name ? ` · “${me.road_name}”` : ''}</p></div>
    </div>
    ${RIDER_FEATURES ? html`${dueBikes.length ? html`<div class="notice due-note" role="status"><strong>Odometer reading due.</strong> The club collects readings every four months (this round: ${round.label}). Tap "Add reading" on ${dueBikes.length === 1 ? 'your bike' : 'each bike'} below.</div>` : ''}
    <div class="stats">
      <div class="card stat"><b>${stats.attended}</b><span>Rides this year</span></div>
      <div class="card stat"><b>${signedUp}</b><span>Going to</span></div>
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

    <details class="fold details-fold" data-fold="details" ${attr(!!ui?.folds?.details, 'open')}>
    <summary class="h2 month"><span>My details</span></summary>
    <form class="card stack" data-form="profile">
      <div class="field"><label for="pn">Full name</label><input id="pn" name="full_name" value="${me.full_name}" maxlength="80" required autocomplete="name"></div>
      <div class="field"><label for="pr">Road name <span class="muted">(optional)</span></label><input id="pr" name="road_name" value="${me.road_name || ''}" maxlength="40"></div>
      <div class="field"><label for="pp">Your mobile</label><input id="pp" name="phone" value="${me.phone || ''}" maxlength="30" inputmode="tel" autocomplete="tel"></div>
      <div class="field"><label for="ps">Regular pillion <span class="muted">(optional)</span></label><input id="ps" name="passenger_name" value="${me.passenger_name || ''}" maxlength="80" placeholder="Your usual pillion's name"></div>
      <div class="field"><label for="pq">Pillion's mobile <span class="muted">(optional)</span></label><input id="pq" name="passenger_phone" value="${me.passenger_phone || ''}" maxlength="30" inputmode="tel"></div>
      <div class="field"><label for="en">Emergency contact name</label><input id="en" name="emergency_name" value="${me.emergency_name || ''}" maxlength="80"></div>
      <div class="two-col">
        <div class="field"><label for="er">Relationship</label><input id="er" name="emergency_relationship" value="${me.emergency_relationship || ''}" maxlength="40" placeholder="e.g. Wife"></div>
        <div class="field"><label for="ep">Their number</label><input id="ep" name="emergency_phone" value="${me.emergency_phone || ''}" maxlength="30" inputmode="tel"></div>
      </div>
      <p class="muted small">On a ride, the road captain can see your mobile number and emergency contact, but only if you are checked in to that ride. Please keep them up to date.</p>
      <button class="btn primary" type="submit">Save details</button>
    </form></details>` : ''}

    ${mode === 'demo' ? html`
      <h2 class="h2">Demo controls</h2>
      <div class="card stack">
        <p class="muted">See the app as each kind of person:</p>
        <div class="pills" role="group" aria-label="View the app as">${RIDER_FEATURES ? levelBtn('member') : ''}${RIDER_FEATURES ? levelBtn('committee') : ''}${RIDER_FEATURES ? levelBtn('committee_captain') : ''}${levelBtn('captain')}${levelBtn('head_captain')}${levelBtn('manager')}</div>
        <button class="btn outline" type="button" data-action="demo-reset">Reset sample data</button>
      </div>` : ''}

    ${ui.modal?.type === 'bike' ? bikeModal(ui.modal.bike) : ''}
    ${ui.modal?.type === 'reading' ? readingModal(ui.modal) : ''}
    ${ui.modal?.type === 'photo' ? photoModal(ui.modal) : ''}`;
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
      <div class="two-col">
        <div class="field"><label for="bo">Odometer reading <span class="muted">(miles)</span></label><input id="bo" name="odo" inputmode="numeric" pattern="[0-9,]{1,9}" maxlength="9" autocomplete="off" placeholder="${b?.last_reading ? `Last: ${num(b.last_reading.reading)}` : 'e.g. 12450'}"></div>
        <div class="field"><label for="bd">Date read</label><input id="bd" name="odo_date" type="date" value="${todayStr()}" max="${todayStr()}"></div>
      </div>
      <div class="row-actions"><button class="btn primary" type="submit">Save bike</button><button class="btn ghost" type="button" data-action="modal-close">Cancel</button></div>
    </form>`);
}

function readingModal(m) {
  return modal('Odometer reading', html`
    <p class="muted">${m.name}. Read the miles on the clock and the date you read it.</p>
    <form class="stack" data-form="reading">
      <input type="hidden" name="id" value="${m.id}">
      <div class="two-col">
        <div class="field"><label for="rr">Miles</label><input id="rr" name="reading" inputmode="numeric" pattern="[0-9,]{1,9}" maxlength="9" required autofocus autocomplete="off" placeholder="e.g. 12450"></div>
        <div class="field"><label for="rd">Date</label><input id="rd" name="read_on" type="date" value="${m.today}" max="${m.today}" required></div>
      </div>
      <div class="row-actions"><button class="btn primary" type="submit">Save reading</button><button class="btn ghost" type="button" data-action="modal-close">Close</button></div>
    </form>
    ${m.history?.length ? html`<h3 class="label">Earlier readings</h3>
      <ul class="history">${m.history.map((h) => html`<li><span><strong>${miles(h.reading)}</strong> <span class="muted">${niceDate(h.read_on)}</span></span>
        <button class="link" type="button" data-action="reading-delete" data-id="${h.id}" data-bike="${m.id}" aria-label="Delete the reading of ${miles(h.reading)}">Delete</button></li>`)}</ul>` : ''}`);
}

function photoModal(m) {
  return modal('Bike photo', html`
    <p class="muted">${m.name}</p>
    ${m.photo_url ? html`<img class="photo-preview" src="${m.photo_url}" alt="Photo of ${m.name}">` : html`<p class="empty">No photo yet.</p>`}
    <div class="field"><label for="pf">${m.photo_url ? 'Choose a new photo' : 'Choose a photo'}</label>
      <input id="pf" type="file" accept="image/*" data-change="bike-photo" data-id="${m.id}"></div>
    <p class="muted small">Photos are shrunk on your phone before they are saved. Only you and the road captains can see them.</p>
    <div class="row-actions">
      ${m.photo_url ? html`<button class="btn outline danger" type="button" data-action="photo-remove" data-id="${m.id}">Remove photo</button>` : ''}
      <button class="btn ghost" type="button" data-action="modal-close">Close</button>
    </div>`);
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
    <a class="back" href="${isNew ? '#/rides' : `#/ride/${r.id}`}">${icon.back} ${isNew ? 'Rides' : 'Back to ride'}</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">${isNew ? 'Post a ride' : 'Edit ride'}</h1>
    ${isNew ? html`<p class="muted">Planning the whole year? <a href="#/import-rides">Import the calendar from a spreadsheet</a> instead.</p>` : ''}
    <form class="stack" data-form="ride" data-id="${r.id || ''}">
      <div class="field"><label for="t">Ride name</label><input id="t" name="title" value="${r.title || ''}" maxlength="120" required placeholder="e.g. Breakfast run: Ace Cafe"></div>
      <div class="two-col">
        <div class="field"><label for="d">Date</label><input id="d" name="ride_date" type="date" value="${r.ride_date || ''}" required></div>
        <div class="field"><label for="dm">Distance (miles)</label><input id="dm" name="distance_miles" value="${r.distance_miles ?? ''}" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" placeholder="e.g. 60"></div>
      </div>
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
        <textarea id="n" name="notes" rows="5" maxlength="2000" placeholder="Stops, kit to bring…">${r.notes || ''}</textarea></div>
      <div class="row-actions">
        ${isDraft ? html`
          <button class="btn outline" type="submit" name="intent" value="draft">Save draft</button>
          <button class="btn primary" type="submit" name="intent" value="publish">Publish ride</button>`
          : html`<button class="btn primary" type="submit" name="intent" value="save">Save changes</button>`}
      </div>
    </form>`;
}

/** The levels a person may pick for someone else. The manager can pick any; a committee member can only add or remove Road captain. */
function levelOptions(me, m) {
  if (isManager(me.role)) return ['member', 'committee', 'captain', 'committee_captain', 'head_captain', 'committee_head_captain', 'manager'];
  return m.committee ? ['committee', 'committee_captain'] : ['member', 'captain'];
}

export function membersView({ me, members }) {
  const pending = isManager(me.role) ? members.filter((m) => !m.approved) : [];
  const active = members.filter((m) => m.approved);
  const crew = active.filter((m) => isStaff(m.role)).length;
  const committee = active.filter((m) => m.committee).length;
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <p class="eyebrow">${isManager(me.role) ? 'Club manager' : 'Committee'}</p>
    <h1 class="title">Members and levels</h1>
    <p class="muted">${isManager(me.role) ? 'Set each person\'s level. The head road captain gets ride summaries and downloads.' : 'You can make someone a Road captain, or take it away.'} ${plural(crew, 'person is', 'people are')} road crew and ${plural(committee, 'person is', 'people are')} on the committee.</p>
    <div class="field"><label class="visually-hidden" for="msearch">Search members</label>
      <input id="msearch" type="search" placeholder="Search by name" data-input="member-search" autocomplete="off"></div>
    ${pending.length ? html`
      <h2 class="h2">Waiting for approval</h2>
      <div class="stack">${pending.map((m) => html`
        <div class="card split"><div><p class="ride-title">${m.full_name || 'New member'}</p><p class="muted">Signed up, not yet approved</p></div>
          <button class="btn primary small" type="button" data-action="approve" data-id="${m.id}">Approve</button></div>`)}</div>` : ''}
    <h2 class="h2">Club members <span class="muted">(${active.length})</span></h2>
    <div class="stack" id="member-list">${active.map((m) => {
      const opts = levelOptions(me, m);
      const locked = ((m.role === 'manager' || m.role === 'head_captain') && !isManager(me.role)) || (isManager(me.role) && m.id === me.id);
      return html`
      <div class="card split member-row" data-search="${`${m.full_name} ${m.road_name || ''}`.toLowerCase()}">
        <div><p class="ride-title">${m.full_name}${m.id === me.id ? ' (you)' : ''}</p><p class="muted">${m.road_name ? `“${m.road_name}”` : 'No road name'}</p></div>
        <div class="field compact"><label class="visually-hidden" for="role-${m.id}">Level for ${m.full_name}</label>
          <select id="role-${m.id}" data-change="level" data-id="${m.id}" ${attr(locked, 'disabled')}>
            ${opts.map((lv) => html`<option value="${lv}" ${attr(levelOf(m) === lv, 'selected')}>${LEVELS[lv]}</option>`)}
          </select></div>
      </div>`;
    })}</div>
    <p class="empty" id="member-none" hidden>No match.</p>`;
}

// ---------------------------------------------------------------------------
// Manager: ride summaries, odometer round, attendance report, imports
// ---------------------------------------------------------------------------

export function summaryView({ me, rows, from, to, incidentCount, selected, filter }) {
  const sum = (k) => list.reduce((n, r) => n + Number(r[k] || 0), 0);
  const fresh = rows.filter(isNewToReview);
  const list = filter === 'new' ? fresh : rows;
  const chosen = rows.filter((r) => selected.has(r.ride_id));
  const fpill = (key, label) => html`<button type="button" class="pill ${filter === key ? 'on' : ''}" data-action="sum-filter" data-filter="${key}" aria-pressed="${(filter === key) ? 'true' : 'false'}">${label}</button>`;
  const card = (r) => {
    const p = dateParts(r.ride_date);
    const future = r.ride_date > todayStr();
    const isNew = isNewToReview(r);
    return html`
    <div class="card sum-card ${isNew ? 'is-new' : ''}">
      <div class="ride-top">
        <label class="tick"><input type="checkbox" data-change="sum-pick" data-id="${r.ride_id}" ${attr(selected.has(r.ride_id), 'checked')}><span class="visually-hidden">Select ${r.title}, ${longDate(r.ride_date)}</span></label>
        <div class="datebox" aria-hidden="true"><span class="mon">${p.mon}</span><span class="day">${p.day}</span><span class="dow">${p.dow}</span></div>
        <div class="ride-main">
          <a class="ride-title" href="#/summary/${r.ride_id}">${r.title}</a>
          <span class="visually-hidden">${longDate(r.ride_date)}</span>
          <div class="badges">
            ${isNew ? html`<span class="badge accent">New</span>` : ''}
            ${r.status === 'cancelled' ? html`<span class="badge danger">Cancelled</span>` : ''}
            ${r.incidents ? html`<span class="badge danger">${plural(r.incidents, 'incident', 'incidents')}</span>` : ''}
            ${future ? html`<span class="badge">Upcoming</span>` : !r.register_closed && r.status !== 'cancelled' ? html`<span class="badge">Register open</span>` : ''}
            ${r.reviewed_at ? html`<span class="badge ok">Reviewed${r.reviewed_by_name ? ` by ${r.reviewed_by_name.split(' ')[0]}` : ''}</span>` : ''}
          </div>
          <dl class="nums">
            <div><dt>Said going</dt><dd>${r.pre_registered}</dd></div>
            <div><dt>Came</dt><dd>${r.riders}</dd></div>
            <div><dt>Walk-ups</dt><dd>${r.walk_ins}</dd></div>
            <div><dt>Guests</dt><dd>${r.guests}</dd></div>
            <div><dt>Pillions</dt><dd>${r.pillions}</dd></div>
            <div><dt>Miles</dt><dd>${r.distance_miles ?? '·'}</dd></div>
          </dl>
        </div>
      </div>
    </div>`;
  };
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <p class="eyebrow">${isManager(me.role) ? 'Club manager' : 'Head road captain'}</p>
    <h1 class="title">Ride summaries</h1>
    ${fresh.length ? html`<div class="notice due-note" role="status"><strong>${plural(fresh.length, 'finished ride is', 'finished rides are')} new to review.</strong> Open a ride and tap “Mark as reviewed” once you've looked at it.</div>` : ''}
    <form class="card stack" data-form="summary-range">
      <div class="two-col">
        <div class="field"><label for="sf">From</label><input id="sf" name="from" type="date" value="${from}" required></div>
        <div class="field"><label for="st">To</label><input id="st" name="to" type="date" value="${to}" required></div>
      </div>
      <div class="row-actions">
        <button class="btn outline" type="submit">Show</button>
        <button class="btn outline" type="button" data-action="range-year">This year</button>
        <button class="btn outline" type="button" data-action="range-all">Last 12 months</button>
      </div>
    </form>
    <div class="stats stats-4">
      <div class="card stat"><b>${list.length}</b><span>Rides</span></div>
      <div class="card stat"><b>${num(sum('total_people'))}</b><span>People</span></div>
      <div class="card stat"><b>${num(sum('rider_miles'))}</b><span>Rider miles</span></div>
      <div class="card stat"><b>${num(filter === 'new' ? sum('incidents') : incidentCount)}</b><span>Incidents</span></div>
    </div>
    <div class="card stack">
      <h2 class="label">Download to Excel</h2>
      <div class="row-actions">
        <button class="btn primary" type="button" data-action="xlsx-selected" ${attr(!chosen.length, 'disabled')}>Download selected${chosen.length ? ` (${chosen.length})` : ''}</button>
        <button class="btn outline" type="button" data-action="xlsx-master" ${attr(!rows.length, 'disabled')}>Download all ${rows.length} shown</button>
      </div>
      <div class="row-actions">
        <button class="btn ghost small" type="button" data-action="pick-last" data-n="6" ${attr(!rows.length, 'disabled')}>Tick the last 6 rides</button>
        <button class="btn ghost small" type="button" data-action="pick-new" ${attr(!fresh.length, 'disabled')}>Tick the new ones</button>
        <button class="btn ghost small" type="button" data-action="pick-none" ${attr(!chosen.length, 'disabled')}>Clear ticks</button>
      </div>
      <p class="muted small">One file with a sheet of rides, a sheet with a row for every person on every ride (ready to paste into your master sheet), and a sheet of incidents.</p>
    </div>
    <div class="pills" role="group" aria-label="Show">${fpill('all', `All (${rows.length})`)}${fpill('new', `New to review (${fresh.length})`)}</div>
    ${list.length ? html`<div class="stack">${list.map(card)}</div>` : html`<p class="empty">${filter === 'new' ? 'Nothing new to review.' : 'No rides between those dates.'}</p>`}`;
}

export function rideSummaryView({ reg, summary }) {
  const { ride, rows, incidents = [] } = reg;
  const s = summary;
  const isNew = isNewToReview(s);
  const stat = (n, label) => html`<div class="card stat"><b>${num(n)}</b><span>${label}</span></div>`;
  return html`
    <a class="back" href="#/summary">${icon.back} Ride summaries</a>
    <p class="eyebrow">${longDate(ride.ride_date)}</p>
    <h1 class="title">${ride.title}</h1>
    <p class="muted">${ride.captain_name ? `Road captain ${ride.captain_name} · ` : ''}${ride.distance_miles ? `${num(ride.distance_miles)} miles` : 'Distance not recorded'}${ride.register_closed ? '' : ' · register still open'}</p>
    <div class="card split">
      <div><p class="ride-title">${isNew ? 'New to review' : s.reviewed_at ? `Reviewed${s.reviewed_by_name ? ` by ${s.reviewed_by_name}` : ''}` : 'Not finished yet'}</p>
        <p class="muted small">${s.reviewed_at ? `On ${longDate(String(s.reviewed_at).slice(0, 10))}` : isNew ? 'Finished by the road captain and waiting for you to look at it.' : 'It shows as new once the road captain taps “Finish ride”.'}</p></div>
      ${s.reviewed_at ? html`<button class="btn ghost small" type="button" data-action="review" data-id="${ride.id}" data-on="0">Mark as new</button>`
        : s.register_closed ? html`<button class="btn primary small" type="button" data-action="review" data-id="${ride.id}" data-on="1">Mark as reviewed</button>` : ''}
    </div>
    <div class="row-actions"><button class="btn outline" type="button" data-action="xlsx-ride" data-id="${ride.id}" data-date="${ride.ride_date}">Download this ride (Excel)</button></div>
    <div class="stats stats-3">
      ${stat(s.pre_registered, 'Said going')}${stat(s.riders, 'Riders')}${stat(s.pillions, 'Pillions')}
      ${stat(s.pre_registered_attended, 'Going and came')}${stat(s.no_shows, 'Said going, did not come')}${stat(s.declined, "Said can't")}
      ${stat(s.walk_ins, 'Members, not signed up')}${stat(s.guests, 'Guests')}${stat(s.rider_miles, 'Rider miles')}
    </div>
    <h2 class="h2">Who was there <span class="muted">(${s.total_people})</span></h2>
    ${rows.some((r) => r.checkin) ? html`<div class="table-wrap"><table class="report">
      <thead><tr><th scope="col">Name</th><th scope="col">Bike</th><th scope="col" class="num">Miles</th></tr></thead>
      <tbody>${rows.filter((r) => r.checkin).map((r) => html`<tr>
        <th scope="row">${r.name}${r.guest ? html` <span class="badge">Guest</span>` : r.signed_up ? '' : html` <span class="badge">Walk-up</span>`}${r.pillion?.checked ? html`<br><span class="muted small">${icon.pillion} ${r.pillion.name}</span>` : ''}</th>
        <td>${r.bike_label || '·'}</td><td class="num">${r.miles != null ? num(r.miles) : '·'}</td></tr>`)}</tbody>
    </table></div>` : html`<p class="empty">Nobody was checked in.</p>`}
    ${rows.some((r) => r.signed_up && !r.checkin) ? html`<h2 class="h2">Said going, did not come</h2>
      <ul class="chips">${rows.filter((r) => r.signed_up && !r.checkin).map((r) => html`<li class="chip">${r.name}</li>`)}</ul>` : ''}
    <h2 class="h2">Incidents <span class="muted">(${incidents.length})</span></h2>
    ${incidents.length ? html`<ul class="stack">${incidents.map((i) => html`<li class="card incident">
      <p><span class="badge ${i.kind === 'accident' || i.kind === 'medical' ? 'danger' : ''}">${INCIDENT_KINDS[i.kind] || 'Other'}</span> ${i.people ? html`<strong>${i.people}</strong>` : ''}</p>
      <p class="pre">${i.description}</p>
      <p class="muted small">${i.reported_by_name ? `Reported by ${i.reported_by_name}` : ''}</p></li>`)}</ul>` : html`<p class="muted">None reported.</p>`}
    <div class="row-actions"><a class="btn outline" href="#/checkin/${ride.id}">Open the register</a></div>`;
}

export function odometerView({ report, round, rounds, filter }) {
  const done = report.rows.filter((r) => r.status === 'done').length;
  const due = report.rows.filter((r) => r.status !== 'done').length;
  const pct = report.rows.length ? Math.round((done / report.rows.length) * 100) : 0;
  const fpill = (key, label) => html`<button type="button" class="pill ${filter === key ? 'on' : ''}" data-action="odo-filter" data-filter="${key}" aria-pressed="${(filter === key) ? 'true' : 'false'}">${label}</button>`;
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Odometer round</h1>
    <p class="muted">Each member adds readings from their own log-in. A bike counts as done when it has a reading dated inside the round.</p>
    <div class="field"><label for="round">Round</label>
      <select id="round" data-change="odo-round">${rounds.map((r) => html`<option value="${r.from}" ${attr(r.from === round.from, 'selected')}>${r.label}</option>`)}</select></div>
    <div class="stats stats-3">
      <div class="card stat"><b>${done}</b><span>Done</span></div>
      <div class="card stat"><b>${due}</b><span>Still to send</span></div>
      <div class="card stat"><b>${report.noBike.length}</b><span>No bike listed</span></div>
    </div>
    <div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <p class="muted small">${pct}% of listed bikes are done. ${plural(report.noLogin.length, 'member has', 'members have')} no log-in yet, so they cannot send readings.</p>
    <div class="row-actions">
      <button class="btn primary" type="button" data-action="xlsx-odometer" ${attr(!report.rows.length, 'disabled')}>Download (Excel)</button>
    </div>
    ${report.rows.length ? html`
      <div class="pills" role="group" aria-label="Show">${fpill('all', 'All bikes')}${fpill('due', 'Still to send')}${fpill('done', 'Done')}</div>
      <ul class="odo-list" id="odo-list">${report.rows.map((r) => html`<li class="card odo-row ${r.status === 'done' ? 'is-done' : ''}" data-state="${r.status === 'done' ? 'done' : 'due'}">
        <div><p class="reg-name">${r.member_name}</p><p class="muted small">${r.bike} · <span class="plate-text">${r.reg}</span></p></div>
        <div class="odo-r">${r.reading != null ? html`<strong>${miles(r.reading)}</strong><span class="muted small">${niceDate(r.read_on)}</span>` : html`<span class="muted">No reading</span>`}
          ${r.status === 'done' ? html`<span class="badge ok">Done</span>` : html`<span class="badge danger">${r.status === 'none' ? 'Never' : 'Due'}</span>`}</div>
      </li>`)}</ul>` : html`<p class="empty">No bikes have been added yet.</p>`}
    ${report.noBike.length ? html`<details class="notice"><summary>${plural(report.noBike.length, 'member has', 'members have')} a log-in but no bike listed</summary><ul>${report.noBike.map((m) => html`<li>${m.name}${m.member_number ? ` (${m.member_number})` : ''}</li>`)}</ul></details>` : ''}
    ${report.noLogin.length ? html`<details class="notice"><summary>${plural(report.noLogin.length, 'member has', 'members have')} not logged in yet</summary><ul>${report.noLogin.slice(0, 300).map((m) => html`<li>${m.name} (${m.member_number})</li>`)}</ul></details>` : ''}`;
}

export function reportsView({ rows, from, to }) {
  const totals = summariseAttendance(rows);
  const rideCount = new Set(rows.map((r) => r.ride_id)).size;
  const people = totals.length;
  const odoMiles = totals.reduce((n, p) => n + p.miles, 0);
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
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
      <div class="card stat"><b>${odoMiles.toLocaleString('en-GB')}</b><span>Odometer miles</span></div>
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
      <p class="muted small">Miles here come from the odometer readings road captains enter. Pillions are matched by name, so the same spelling counts as the same person.</p>`
      : html`<p class="empty">No one was checked in between those dates.</p>`}`;
}

export function importView({ parsed, text, result }) {
  const sample = 'First name,Last name,HOG number,HOG Expiry,Mobile number,Email,...';
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Import members</h1>
    <p class="muted">Export your member list from Membermojo as a CSV file and upload it here. Run it again whenever the list changes: existing members are updated, nobody is duplicated.</p>
    <div class="notice">${RIDER_FEATURES ? html`Each person links their account by entering their <strong>HOG number</strong> (or member number) and signing in with the <strong>same email</strong> as on this list.` : html`Road captains search this list to check riders in.`}
      The list is only visible to you. Date of birth, address and photo are never stored.</div>
    ${result ? html`<div class="notice" role="status"><strong>Done.</strong> ${plural(result.added, 'member', 'members')} added, ${result.updated} updated${result.skipped ? `, ${result.skipped} skipped` : ''}.</div>` : ''}
    <div class="field"><label for="csvfile">Choose the file <span class="muted">(CSV or Excel .xlsx)</span></label><input id="csvfile" type="file" accept=".csv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-change="import-file"></div>
    <div class="field"><label for="csvtext">…or paste it here</label>
      <textarea id="csvtext" rows="5" data-change="import-text" placeholder="${sample}">${text || ''}</textarea></div>
    <div class="field"><label for="numsrc">Which column is the member number?</label>
      <select id="numsrc" data-change="import-number">${Object.entries(NUMBER_SOURCES).map(([k, label]) => html`<option value="${k}" ${attr((parsed?.numberFrom || 'auto') === k, 'selected')}>${label}</option>`)}</select>
      <p class="muted small">Membermojo's list has no member number column of its own, so the HOG number is used. Members without one use their Membermojo ID.</p></div>
    ${parsed?.missing?.length ? html`<div class="notice danger" role="alert">Couldn't find a column for: ${parsed.missing.join(', ')}. Check the header row of your file.</div>` : ''}
    ${parsed?.members?.length ? html`
      <h2 class="h2">Preview <span class="muted">(${plural(parsed.members.length, 'member', 'members')})</span></h2>
      <div class="table-wrap"><table class="report">
        <thead><tr><th scope="col">Member no.</th><th scope="col">Name</th><th scope="col">Emergency</th></tr></thead>
        <tbody>${parsed.members.slice(0, 6).map((m) => html`<tr><td>${m.member_number}</td><th scope="row">${m.full_name || '·'}${m.hog_expiry ? html`<br><span class="muted small">HOG to ${niceDate(m.hog_expiry)}</span>` : ''}</th><td>${m.emergency_name ? `${m.emergency_name}` : html`<span class="muted">·</span>`}</td></tr>`)}</tbody>
      </table></div>
      ${parsed.members.length > 6 ? html`<p class="muted small">…and ${parsed.members.length - 6} more.</p>` : ''}
      ${parsed.problems.length ? html`<details class="notice"><summary>${plural(parsed.problems.length, 'thing to check', 'things to check')}</summary><ul>${parsed.problems.slice(0, 30).map((p) => html`<li>${p}</li>`)}</ul></details>` : ''}
      <button class="btn primary block" type="button" data-action="import-go">Import ${plural(parsed.members.length, 'member', 'members')}</button>` : ''}`;
}

export function importRidesView({ parsed, text, result, template, note }) {
  return html`
    <a class="back" href="#/manage">${icon.back} Manage</a>
    <p class="eyebrow">Club manager</p>
    <h1 class="title">Import rides</h1>
    <p class="muted">Post the year's rides in one go from an Excel or Google Sheets spreadsheet, a CSV file, or a calendar export (.ics from Google Calendar or Outlook). Rides on the same date with the same name are skipped, so it is safe to run again.</p>
    <p><button class="link" type="button" data-action="rides-template">Download an example file</button></p>
    ${result ? html`<div class="notice" role="status"><strong>Done.</strong> ${plural(result.added, 'ride', 'rides')} posted${result.skipped ? `, ${result.skipped} skipped because they were already there` : ''}.</div>` : ''}
    <div class="field"><label for="rfile">Choose a file <span class="muted">(Excel .xlsx, CSV or calendar .ics)</span></label><input id="rfile" type="file" accept=".xlsx,.csv,.ics,text/csv,text/plain,text/calendar,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-change="rides-file"></div>
    ${note ? html`<div class="notice" role="status">${note}</div>` : ''}
    <div class="field"><label for="rtext">…or paste it here</label>
      <textarea id="rtext" rows="5" data-change="rides-text" placeholder="${template}">${text || ''}</textarea></div>
    <p class="muted small">Needed columns: ride name, date, meeting place, meeting time, finish place. Optional: miles, notes, end time.</p>
    ${parsed?.missing?.length ? html`<div class="notice danger" role="alert">Couldn't find a column for: ${parsed.missing.join(', ')}.</div>` : ''}
    ${parsed?.rides?.length ? html`
      <h2 class="h2">Preview <span class="muted">(${plural(parsed.rides.length, 'ride', 'rides')})</span></h2>
      <div class="table-wrap"><table class="report">
        <thead><tr><th scope="col">Date</th><th scope="col">Ride</th><th scope="col" class="num">Miles</th></tr></thead>
        <tbody>${parsed.rides.slice(0, 8).map((r) => html`<tr><td>${niceDate(r.ride_date)}</td><th scope="row">${r.title}<br><span class="muted small">${r.meet_time} ${r.meet_place}</span></th><td class="num">${r.distance_miles ?? '·'}</td></tr>`)}</tbody>
      </table></div>
      ${parsed.rides.length > 8 ? html`<p class="muted small">…and ${parsed.rides.length - 8} more.</p>` : ''}
      ${parsed.problems.length ? html`<details class="notice" open><summary>${plural(parsed.problems.length, 'thing to check', 'things to check')}</summary><ul>${parsed.problems.slice(0, 30).map((p) => html`<li>${p}</li>`)}</ul></details>` : ''}
      <button class="btn primary block" type="button" data-action="rides-go">Post ${plural(parsed.rides.length, 'ride', 'rides')}</button>`
      : parsed?.problems?.length ? html`<details class="notice" open><summary>${plural(parsed.problems.length, 'thing to check', 'things to check')}</summary><ul>${parsed.problems.slice(0, 30).map((p) => html`<li>${p}</li>`)}</ul></details>` : ''}`;
}
