// Small helpers shared by the app and both data stores (no browser-only code in here).

/**
 * Rider accounts (attend yes/no, bikes and photos, odometer readings, member levels) are switched on with
 * RIDER_FEATURES: true in config.js. When it is off, only road crew sign in and everyone else sees the public ride list.
 * In demo mode only (no database connected, so no real data), adding ?full=1 to the address previews the full version on
 * that device, and ?full=0 goes back. It does nothing on a live, connected site.
 */
/** ?demo=1 shows the demo with sample data even once the real database is connected (?demo=0 leaves it). */
function demoForcedOn() {
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location.search).get('demo');
    if (q === '1') window.localStorage.setItem('tvc-demo', '1');
    if (q === '0') window.localStorage.removeItem('tvc-demo');
    return window.localStorage.getItem('tvc-demo') === '1';
  } catch { return false; }
}
export const DEMO_FORCED = demoForcedOn();

function riderFeaturesOn() {
  if (typeof window === 'undefined') return false;
  const cfg = window.APP_CONFIG || {};
  if (cfg.RIDER_FEATURES === true || DEMO_FORCED) return true;
  if (cfg.SUPABASE_URL) return false;
  try {
    const q = new URLSearchParams(window.location.search).get('full');
    if (q === '1') window.localStorage.setItem('tvc-preview-full', '1');
    if (q === '0') window.localStorage.removeItem('tvc-preview-full');
    return window.localStorage.getItem('tvc-preview-full') === '1';
  } catch { return false; }
}
export const RIDER_FEATURES = riderFeaturesOn();

export const ROLE_LABEL = { rider: 'Member', captain: 'Road captain', head_captain: 'Head road captain', manager: 'Club manager' };
export const isStaff = (role) => role === 'captain' || role === 'head_captain' || role === 'manager';
/** Head road captain and club manager: ride summaries, review flags and ride downloads. */
export const isReviewer = (role) => role === 'head_captain' || role === 'manager';
export const isManager = (role) => role === 'manager';

/** Member levels. The database keeps a role (rider / captain / manager) and a committee flag; this is how they read together. */
export const LEVELS = {
  member: 'Member', committee: 'Committee', captain: 'Road captain', committee_captain: 'Committee + Road captain',
  head_captain: 'Head road captain', committee_head_captain: 'Committee + Head road captain', manager: 'Club manager',
};
export function levelOf(p) {
  if (p?.role === 'manager') return 'manager';
  if (p?.role === 'captain') return p.committee ? 'committee_captain' : 'captain';
  if (p?.role === 'head_captain') return p.committee ? 'committee_head_captain' : 'head_captain';
  return p?.committee ? 'committee' : 'member';
}
export const levelLabel = (p) => LEVELS[levelOf(p)];
/** The club manager and committee members can open the levels screen (committee can only add or remove Road captain). */
export const canSetLevels = (p) => p?.role === 'manager' || !!p?.committee;

const pad = (n) => String(n).padStart(2, '0');

/** Today as YYYY-MM-DD in the visitor's own time zone. */
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** '09:30:00' -> '09:30' */
export const hhmm = (t) => (t ? String(t).slice(0, 5) : '');

export const bikeLabel = (b) => (b ? `${b.make_model} · ${b.reg}` : '');

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  const first = parts[0]?.[0] || '?';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/** 'wr19  tvc ' -> 'WR19 TVC' */
export const cleanReg = (s) => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();

/** Empty strings become null before they are saved. */
export const orNull = (v) => {
  const t = String(v ?? '').trim();
  return t === '' ? null : t;
};

/**
 * Turns raw sign-ups and check-ins into the rows the road captain sees.
 *   signups:  [{ rider_id, bike_label, pillion_name }]
 *   checkins: [{ id, rider_id|null, role, parent_id, display_name, bike_label, odo_start, odo_end }]
 *             (a pillion is its own check-in row, role 'pillion', parent_id = the rider's check-in)
 *   people:   { [rider_id]: { full_name, road_name, phone, hog_number, hog_expiry, passenger_name } }
 *   contacts: { [checkin_id]: { mobile, emergency_name, emergency_relationship, emergency_phone, hog_number, hog_expiry,
 *               first_aid, advanced_rider, member_status } }   (only for people who are checked in; road crew only)
 */
export function buildRegister({ signups, checkins, people, contacts = {} }) {
  const riders = checkins.filter((c) => c.role !== 'pillion');
  const pillionOf = new Map(checkins.filter((c) => c.role === 'pillion').map((c) => [c.parent_id, c]));
  const byRider = new Map(riders.filter((c) => c.rider_id).map((c) => [c.rider_id, c]));
  const seen = new Set();
  const rows = [];

  const extras = (p = {}, c = null, plannedPillion = '') => {
    const pil = c ? pillionOf.get(c.id) : null;
    const odoStart = c?.odo_start ?? null;
    const odoEnd = c?.odo_end ?? null;
    const k = c ? contacts[c.id] : null;
    const pk = pil ? contacts[pil.id] : null;
    return {
      phone: k?.mobile || p.phone || '',
      hog_number: k?.hog_number || p.hog_number || '',
      hog_expiry: k?.hog_expiry || p.hog_expiry || '',
      first_aid: k?.first_aid || '',
      advanced_rider: k?.advanced_rider || '',
      member_status: k?.member_status || '',
      emergency: k && (k.emergency_name || k.emergency_phone)
        ? { name: k.emergency_name || '', relationship: k.emergency_relationship || '', phone: k.emergency_phone || '' } : null,
      passenger_name: p.passenger_name || '',
      pillion: pil
        ? {
          id: pil.id, name: pil.display_name, checked: true, phone: pk?.mobile || '',
          emergency: pk && (pk.emergency_name || pk.emergency_phone) ? { name: pk.emergency_name || '', phone: pk.emergency_phone || '' } : null,
        }
        // a planned pillion only shows until the rider is checked in; after that the captain's record is what counts
        : plannedPillion && !c ? { id: null, name: plannedPillion, checked: false } : null,
      odo_start: odoStart,
      odo_end: odoEnd,
      miles: odoStart != null && odoEnd != null ? odoEnd - odoStart : null,
    };
  };

  for (const s of signups) {
    const p = people[s.rider_id] || {};
    const c = byRider.get(s.rider_id) || null;
    seen.add(s.rider_id);
    rows.push({
      key: s.rider_id,
      rider_id: s.rider_id,
      name: p.full_name || 'Member',
      road_name: p.road_name || '',
      bike_label: c?.bike_label || s.bike_label || '',
      signed_up: true,
      guest: false,
      checkin: c,
      ...extras(p, c, s.pillion_name || ''),
    });
  }
  for (const c of riders) {
    if (c.rider_id && seen.has(c.rider_id)) continue;
    const p = c.rider_id ? people[c.rider_id] || {} : (c.member_number ? people['n:' + c.member_number] || {} : {});
    rows.push({
      key: c.id,
      member_number: c.member_number || '',
      rider_id: c.rider_id || null,
      name: c.display_name,
      road_name: p.road_name || '',
      bike_label: c.bike_label || '',
      signed_up: false,
      guest: !c.rider_id && !c.member_number,
      checkin: c,
      ...extras(p, c, ''),
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  return rows;
}

export function registerCounts(rows) {
  const signed = rows.filter((r) => r.signed_up);
  const riders = rows.filter((r) => r.checkin).length;
  const pillions = rows.filter((r) => r.pillion?.checked).length;
  return {
    signedUp: signed.length,
    checkedSigned: signed.filter((r) => r.checkin).length,
    walkUps: rows.filter((r) => !r.signed_up).length,
    checked: riders,
    pillions,
    people: riders + pillions,
  };
}

/** True when a HOG membership has run out (expiry is a yyyy-mm-dd string). */
export const isExpired = (d) => !!d && String(d) < todayStr();

/** '2027-03-31' -> '31 Mar 2027' */
export function niceDate(d) {
  if (!d) return '';
  return parseDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const fmtMiles = (n) => (n == null ? '' : `${Number(n).toLocaleString('en-GB')} mi`);

/** Rides and miles per person from listAttendance rows. People are matched by member number, then member id, otherwise by name. */
export function summariseAttendance(rows) {
  const by = new Map();
  for (const r of rows) {
    const key = r.member_number ? `no:${r.member_number}` : r.member_id || `name:${String(r.name).trim().toLowerCase()}`;
    let p = by.get(key);
    if (!p) {
      p = { key, name: r.name, guest: !r.member_id && !r.member_number && r.role !== 'pillion', rides: new Set(), miles: 0, asRider: 0, asPillion: 0 };
      by.set(key, p);
    }
    p.rides.add(r.ride_id);
    if (r.role === 'pillion') p.asPillion += 1; else p.asRider += 1;
    if (r.odo_start != null && r.odo_end != null) p.miles += r.odo_end - r.odo_start;
  }
  return [...by.values()].map((p) => ({ ...p, rides: p.rides.size, pillionOnly: p.asRider === 0 && p.asPillion > 0 }))
    .sort((a, b) => b.rides - a.rides || b.miles - a.miles || a.name.localeCompare(b.name, 'en-GB'));
}

// ---------------------------------------------------------------------------
// The club's 4-monthly odometer round: Jan-Apr, May-Aug, Sep-Dec
// ---------------------------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The 4-month round a date falls in: { from, to, label } */
export function roundOf(dateStr) {
  const d = parseDate(dateStr);
  const y = d.getFullYear();
  const start = Math.floor(d.getMonth() / 4) * 4; // 0, 4 or 8
  const last = new Date(y, start + 4, 0).getDate(); // last day of the final month
  return { from: `${y}-${pad(start + 1)}-01`, to: `${y}-${pad(start + 4)}-${pad(last)}`, label: `${MONTHS[start]} to ${MONTHS[start + 3]} ${y}` };
}
/** The current round and the ones before it, newest first. */
export function recentRounds(count = 6, today = todayStr()) {
  const out = [];
  let r = roundOf(today);
  for (let i = 0; i < count; i += 1) {
    out.push(r);
    r = roundOf(addDays(r.from, -1));
  }
  return out;
}

/** Groups rides by month for the long, year-ahead list: [{ key: '2027-03', label: 'March 2027', rides: [...] }] */
export function groupByMonth(rides) {
  const groups = [];
  for (const r of rides) {
    const key = String(r.ride_date).slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      g = { key, label: parseDate(`${key}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), rides: [] };
      groups.push(g);
    }
    g.rides.push(r);
  }
  return groups;
}

export const INCIDENT_KINDS = { accident: 'Accident', medical: 'Medical', breakdown: 'Breakdown', near_miss: 'Near miss', other: 'Other' };

/** Whole miles from text like '12,450' or '12450 mi'. Returns null when it is not a sensible reading. */
export function parseMiles(v) {
  const t = String(v ?? '').replace(/[,\s]|mi(les)?$/gi, '');
  if (!/^\d{1,7}$/.test(t)) return null;
  return Number(t);
}

/** The most recent reading per bike. readings: [{ bike_id, reading, read_on, created_at }] */
export function latestReadings(readings) {
  const best = new Map();
  for (const r of readings) {
    const cur = best.get(r.bike_id);
    if (!cur || r.read_on > cur.read_on || (r.read_on === cur.read_on && String(r.created_at || '') > String(cur.created_at || ''))) best.set(r.bike_id, r);
  }
  return best;
}

/** Level name -> what is stored: { role, committee }. */
export function levelToRole(level) {
  const role = { captain: 'captain', committee_captain: 'captain', head_captain: 'head_captain', committee_head_captain: 'head_captain', manager: 'manager' }[level] || 'rider';
  return { role, committee: ['committee', 'committee_captain', 'committee_head_captain'].includes(level) };
}
/** A finished ride the head road captain or manager has not looked at yet. */
export const isNewToReview = (r) => !!r.register_closed && !r.reviewed_at && r.status !== 'cancelled';
