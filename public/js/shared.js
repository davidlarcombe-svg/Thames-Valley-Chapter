// Small helpers shared by the app and both data stores (no browser-only code in here).

/**
 * Rider accounts (sign up for rides, a garage of bikes, membership claim) are switched OFF in this phase.
 * Road crew sign in; everyone else sees the public list of upcoming rides.
 * To switch them on later set RIDER_FEATURES: true in config.js and run the grant at the end of supabase/schema.sql.
 */
export const RIDER_FEATURES = typeof window !== 'undefined' && window.APP_CONFIG?.RIDER_FEATURES === true;

export const ROLE_LABEL = { rider: 'Rider', captain: 'Road captain', manager: 'Club manager' };
export const isStaff = (role) => role === 'captain' || role === 'manager';
export const isManager = (role) => role === 'manager';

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
 */
export function buildRegister({ signups, checkins, people }) {
  const riders = checkins.filter((c) => c.role !== 'pillion');
  const pillionOf = new Map(checkins.filter((c) => c.role === 'pillion').map((c) => [c.parent_id, c]));
  const byRider = new Map(riders.filter((c) => c.rider_id).map((c) => [c.rider_id, c]));
  const seen = new Set();
  const rows = [];

  const extras = (p = {}, c = null, plannedPillion = '') => {
    const pil = c ? pillionOf.get(c.id) : null;
    const odoStart = c?.odo_start ?? null;
    const odoEnd = c?.odo_end ?? null;
    return {
      phone: p.phone || '',
      hog_number: p.hog_number || '',
      hog_expiry: p.hog_expiry || '',
      passenger_name: p.passenger_name || '',
      pillion: pil
        ? { id: pil.id, name: pil.display_name, checked: true }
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
