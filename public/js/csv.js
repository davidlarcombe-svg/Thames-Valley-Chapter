// CSV reading (for the Membermojo import) and writing (for reports). No browser code in here.

/** Reads CSV text into an array of rows (arrays of strings). Handles quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  // a semicolon-separated file (common in some European Excel exports)
  const first = src.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ALIASES = {
  member_number: ['member number', 'membership number', 'member no', 'member id', 'membership no', 'membership id', 'unique number', 'unique id', 'member ref'],
  full_name: ['name', 'full name', 'member name', 'member'],
  first: ['first name', 'forename', 'given name'],
  last: ['last name', 'surname', 'family name'],
  email: ['email', 'email address', 'e mail', 'member email'],
  mobile: ['mobile number', 'mobile', 'mobile phone', 'cell', 'phone', 'telephone', 'phone number'],
  phone2: ['contact number'],
  hog_number: ['hog number', 'hog no', 'hog membership number', 'hog membership no', 'hog membership', 'hog id', 'hog'],
  hog_expiry: ['hog expiry', 'hog expiry date', 'hog expires', 'hog membership expiry', 'hog renewal', 'hog renewal date', 'expiry', 'expiry date'],
  membership_type: ['membership', 'membership type'],
  member_status: ['member status', 'status'],
  membership_state: ['membership state'],
  joined_on: ['date of joining tvhog', 'date of joining', 'date joined', 'joined', 'member since'],
  expires_on: ['expires on', 'membership expires', 'membership expiry', 'expires'],
  emergency_name: ['name of emergency contact', 'emergency contact name', 'emergency contact', 'emergency name'],
  emergency_relationship: ['emergency contact relationship', 'emergency relationship', 'relationship'],
  emergency_phone: ['emergency contact number', 'emergency contact phone', 'emergency number', 'emergency phone'],
  advanced_rider: ['any advance rider qualification', 'any advanced rider qualification', 'advanced rider qualification', 'advanced rider'],
  first_aid: ['any first aid qualification', 'first aid qualification', 'first aid'],
  membermojo_id: ['membermojo id'],
};

/** Works out which column holds what. Returns { map: { field: columnIndex }, missing: [...] }. */
export function mapColumns(header) {
  const heads = header.map(norm);
  const map = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    for (const n of names) {
      const i = heads.indexOf(n);
      if (i !== -1) { map[field] = i; break; }
    }
  }
  const missing = [];
  // Membermojo's own list has no "member number" column: the number comes from the HOG number (or the Membermojo ID)
  if (map.member_number == null && map.hog_number == null && map.membermojo_id == null) missing.push('member number (or HOG number)');
  if (map.email == null) missing.push('email');
  if (map.full_name == null && !(map.first != null || map.last != null)) missing.push('name');
  return { map, missing };
}

/** Accepts 2027-03-31, 31/03/2027, 31-03-2027, 31/3/27, '31 Mar 2027'. Returns yyyy-mm-dd or ''. */
export function parseDateLoose(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  let y; let mo; let d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(t))) {
    [, d, mo, y] = m;
    if (y.length === 2) y = `20${y}`;
  } else if ((m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{2,4})/.exec(t))) {
    const idx = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase());
    if (idx === -1) return '';
    d = m[1]; mo = String(idx + 1); y = m[3].length === 2 ? `20${m[3]}` : m[3];
  } else return '';
  const dt = new Date(Number(y), Number(mo) - 1, Number(d));
  if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) return '';
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** What can be used as the member number, in the order the importer tries them. */
export const NUMBER_SOURCES = {
  auto: 'Automatic (member number column if there is one, otherwise HOG number, otherwise Membermojo ID)',
  hog: 'HOG number (Membermojo ID if someone has none)',
  mmid: 'Membermojo ID',
  membership: 'The "Membership" column',
};

/** Turns parsed CSV rows into members ready to import, plus a list of problems for the preview. */
export function buildMembers(rows, { numberFrom = 'auto' } = {}) {
  if (!rows.length) return { members: [], problems: ['The file is empty.'], missing: [] };
  const { map, missing } = mapColumns(rows[0]);
  if (missing.length) return { members: [], problems: [], missing };
  const get = (r, f) => (map[f] == null ? '' : String(r[map[f]] ?? '').trim());
  const pickNumber = (r) => {
    const own = get(r, 'member_number');
    const hog = get(r, 'hog_number');
    const mm = get(r, 'membermojo_id');
    const ms = get(r, 'membership_type');
    if (numberFrom === 'hog') return hog || mm;
    if (numberFrom === 'mmid') return mm;
    if (numberFrom === 'membership') return ms;
    return own || hog || mm;
  };
  const members = [];
  const problems = [];
  const seen = new Set();
  let fallbacks = 0;
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const number = pickNumber(r);
    const name = get(r, 'full_name') || [get(r, 'first'), get(r, 'last')].filter(Boolean).join(' ');
    const email = get(r, 'email');
    if (!number) { problems.push(`Line ${line}: ${name || 'someone'} has no member number to use, skipped`); return; }
    if (numberFrom !== 'mmid' && numberFrom !== 'membership' && !get(r, 'member_number') && !get(r, 'hog_number')) fallbacks += 1;
    if (seen.has(number.toUpperCase())) { problems.push(`Line ${line}: number ${number} appears twice (${name || 'unnamed'}), skipped`); return; }
    seen.add(number.toUpperCase());
    if (!email) problems.push(`Line ${line}: ${name || number} has no email, so they could not link their account`);
    const date = (f) => {
      const raw = get(r, f);
      const d = parseDateLoose(raw);
      if (raw && !d) problems.push(`Line ${line}: could not read the date "${raw}" in the ${f.replace(/_/g, ' ')} column, left blank`);
      return d;
    };
    members.push({
      member_number: number, full_name: name, email,
      mobile: get(r, 'mobile') || get(r, 'phone2'), hog_number: get(r, 'hog_number'), hog_expiry: date('hog_expiry'),
      membership_type: get(r, 'membership_type'), member_status: get(r, 'member_status') || get(r, 'membership_state'),
      joined_on: date('joined_on'), expires_on: date('expires_on'),
      emergency_name: get(r, 'emergency_name'), emergency_relationship: get(r, 'emergency_relationship'), emergency_phone: get(r, 'emergency_phone'),
      advanced_rider: get(r, 'advanced_rider'), first_aid: get(r, 'first_aid'), membermojo_id: get(r, 'membermojo_id'),
    });
  });
  if (fallbacks) problems.unshift(`${fallbacks} ${fallbacks === 1 ? 'person has' : 'people have'} no HOG number, so their Membermojo ID is used as their member number`);
  const noEmergency = members.filter((m) => !m.emergency_phone).length;
  if (noEmergency) problems.push(`${noEmergency} ${noEmergency === 1 ? 'member has' : 'members have'} no emergency contact number`);
  return { members, problems, missing: [], usedColumns: Object.keys(map), numberFrom };
}

// ---------------------------------------------------------------------------
// Importing a year of planned rides
// ---------------------------------------------------------------------------
const RIDE_ALIASES = {
  title: ['ride', 'ride name', 'title', 'name', 'event', 'ride title', 'subject', 'event name'],
  ride_date: ['date', 'ride date', 'start date', 'event date'],
  meet_place: ['meet place', 'meeting place', 'meet', 'start', 'start place', 'start location', 'meet at', 'meet location'],
  meet_time: ['meet time', 'meeting time', 'time', 'start time', 'kickstands up'],
  meet_detail: ['meet detail', 'meeting detail', 'meet where exactly'],
  end_place: ['finish', 'finish place', 'end', 'end place', 'end location', 'destination', 'finish location'],
  end_time: ['end time', 'finish time', 'approx end time'],
  end_detail: ['finish detail', 'end detail'],
  distance_miles: ['miles', 'distance', 'distance miles', 'distance in miles', 'mileage', 'ride distance'],
  notes: ['notes', 'ride notes', 'description', 'details'],
};

/** '9:30', '09:30:00', '9.30', '0930', '9am', '9:30 pm' -> '09:30' (or '' when it cannot be read) */
export function parseTimeLoose(v) {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return '';
  const m = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?::\d{2})?\s*(am|pm)?$/.exec(t);
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Turns parsed CSV rows into rides ready to post. Everything arrives as published. */
export function buildRides(rows) {
  if (!rows.length) return { rides: [], problems: ['The file is empty.'], missing: [] };
  const heads = rows[0].map(norm);
  const map = {};
  for (const [field, names] of Object.entries(RIDE_ALIASES)) {
    for (const n of names) {
      const i = heads.indexOf(n);
      if (i !== -1) { map[field] = i; break; }
    }
  }
  const missing = [['title', 'ride name'], ['ride_date', 'date'], ['meet_place', 'meeting place'], ['meet_time', 'meeting time'], ['end_place', 'finish place']]
    .filter(([f]) => map[f] == null).map(([, label]) => label);
  if (missing.length) return { rides: [], problems: [], missing };
  const get = (r, f) => (map[f] == null ? '' : String(r[map[f]] ?? '').trim());
  const rides = [];
  const problems = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const title = get(r, 'title');
    const date = parseDateLoose(get(r, 'ride_date'));
    const time = parseTimeLoose(get(r, 'meet_time'));
    const place = get(r, 'meet_place');
    const end = get(r, 'end_place');
    if (!title && !get(r, 'ride_date')) return; // blank line
    if (!title || !date || !time || !place || !end) {
      problems.push(`Line ${line}: ${title || 'a ride'} is missing ${[!title && 'a name', !date && 'a readable date', !time && 'a readable meeting time', !place && 'a meeting place', !end && 'a finish place'].filter(Boolean).join(', ')}, skipped`);
      return;
    }
    const rawMiles = get(r, 'distance_miles').replace(/[^\d.]/g, '');
    const miles = rawMiles === '' ? null : Math.round(Number(rawMiles));
    if (miles != null && (!Number.isFinite(miles) || miles > 2000)) { problems.push(`Line ${line}: ${title} has a distance I cannot use, skipped`); return; }
    const endTime = parseTimeLoose(get(r, 'end_time'));
    rides.push({
      title, ride_date: date, meet_place: place, meet_time: time, meet_detail: get(r, 'meet_detail'),
      end_place: end, end_time: endTime, end_detail: get(r, 'end_detail'), notes: get(r, 'notes'), distance_miles: miles, status: 'published', captain_id: '',
    });
  });
  return { rides, problems, missing: [] };
}

export const RIDES_TEMPLATE = 'Ride,Date,Meeting place,Meeting time,Finish place,Miles,Notes\r\nBreakfast run: Ace Cafe,14/03/2027,"Reading Services, M4 eastbound",08:00,"Ace Cafe, London",70,Arrive fuelled\r\nCotswolds loop,28/03/2027,"Alexandra Gardens, Windsor",09:00,Bourton-on-the-Water,95,\r\n';

/** One CSV cell. Text that a spreadsheet could run as a formula is defused with a leading apostrophe. */
export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Builds CSV text (Excel-friendly: BOM + CRLF) from a header list and an array of arrays. */
export function toCsv(header, rows) {
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
