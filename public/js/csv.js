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
  member_number: ['member number', 'membership number', 'member no', 'member id', 'membership no', 'membership id', 'unique number', 'unique id', 'member ref', 'number', 'id'],
  full_name: ['name', 'full name', 'member name', 'member'],
  first: ['first name', 'forename', 'given name'],
  last: ['last name', 'surname', 'family name'],
  email: ['email', 'email address', 'e mail', 'member email'],
  mobile: ['mobile', 'mobile phone', 'mobile number', 'cell', 'phone', 'telephone', 'phone number', 'contact number'],
  hog_number: ['hog number', 'hog no', 'hog membership number', 'hog membership no', 'hog membership', 'hog id', 'hog'],
  hog_expiry: ['hog expiry', 'hog expiry date', 'hog expires', 'hog membership expiry', 'hog renewal', 'hog renewal date', 'expiry', 'expiry date', 'expires'],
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
  if (map.member_number == null) missing.push('member number');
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

/** Turns parsed CSV rows into members ready to import, plus a list of problems for the preview. */
export function buildMembers(rows) {
  if (!rows.length) return { members: [], problems: ['The file is empty.'], missing: [] };
  const { map, missing } = mapColumns(rows[0]);
  if (missing.length) return { members: [], problems: [], missing };
  const get = (r, f) => (map[f] == null ? '' : String(r[map[f]] ?? '').trim());
  const members = [];
  const problems = [];
  const seen = new Set();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const number = get(r, 'member_number');
    const name = get(r, 'full_name') || [get(r, 'first'), get(r, 'last')].filter(Boolean).join(' ');
    const email = get(r, 'email');
    if (!number) { problems.push(`Line ${line}: no member number, skipped`); return; }
    if (seen.has(number.toUpperCase())) { problems.push(`Line ${line}: member number ${number} appears twice, skipped`); return; }
    seen.add(number.toUpperCase());
    if (!email) problems.push(`Line ${line}: ${name || number} has no email, so they could not link their account`);
    const rawExpiry = get(r, 'hog_expiry');
    const expiry = parseDateLoose(rawExpiry);
    if (rawExpiry && !expiry) problems.push(`Line ${line}: could not read the HOG expiry "${rawExpiry}", left blank`);
    members.push({
      member_number: number, full_name: name, email,
      mobile: get(r, 'mobile'), hog_number: get(r, 'hog_number'), hog_expiry: expiry,
    });
  });
  return { members, problems, missing: [] };
}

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
