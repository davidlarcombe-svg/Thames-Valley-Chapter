// Small helpers shared by the app and both data stores (no browser-only code in here).

export const ROLE_LABEL = { rider: 'Rider', captain: 'Ride captain', manager: 'Club manager' };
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
 * Turns raw sign-ups and check-ins into the rows the captain sees.
 *   signups:  [{ rider_id, bike_label }]
 *   checkins: [{ id, rider_id|null, display_name, bike_label }]
 *   people:   { [rider_id]: { full_name, road_name, phone, emergency_name, emergency_phone } }
 */
export function buildRegister({ signups, checkins, people }) {
  const byRider = new Map(checkins.filter((c) => c.rider_id).map((c) => [c.rider_id, c]));
  const seen = new Set();
  const rows = [];
  const contact = (p = {}) => ({
    phone: p.phone || '',
    emergency_name: p.emergency_name || '',
    emergency_phone: p.emergency_phone || '',
  });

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
      ...contact(p),
    });
  }
  for (const c of checkins) {
    if (c.rider_id && seen.has(c.rider_id)) continue;
    const p = c.rider_id ? people[c.rider_id] || {} : {};
    rows.push({
      key: c.id,
      rider_id: c.rider_id || null,
      name: c.display_name,
      road_name: p.road_name || '',
      bike_label: c.bike_label || '',
      signed_up: false,
      guest: !c.rider_id,
      checkin: c,
      ...contact(p),
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  return rows;
}

export function registerCounts(rows) {
  const signed = rows.filter((r) => r.signed_up);
  return {
    signedUp: signed.length,
    checkedSigned: signed.filter((r) => r.checkin).length,
    walkUps: rows.filter((r) => !r.signed_up).length,
    checked: rows.filter((r) => r.checkin).length,
  };
}
