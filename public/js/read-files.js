// Reads an Excel workbook (.xlsx) or a calendar export (.ics) into rows, the same shape the CSV importer uses.
// No libraries: an .xlsx is a zip of XML files, unzipped with the browser's own DecompressionStream.
// Plain CSV (no formula guard: this text only goes back into the importer, never into a spreadsheet).
const cell = (v) => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const toCsv = (header, rows) => [header, ...rows].map((r) => r.map(cell).join(',')).join('\n');

// ---------------------------------------------------------------------------
// Excel (.xlsx)
// ---------------------------------------------------------------------------
async function unzip(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i -= 1) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file doesn't look like an Excel workbook (.xlsx).");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    files[name] = { method, csize, local };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return async (name) => {
    const f = files[name];
    if (!f) return null;
    const start = f.local + 30 + v.getUint16(f.local + 26, true) + v.getUint16(f.local + 28, true);
    const data = new Uint8Array(buf, start, f.csize);
    if (f.method === 0) return dec.decode(data);
    if (f.method !== 8) throw new Error('That workbook uses a compression the app cannot read. Save it as CSV instead.');
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV instead, or use a newer browser.');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  };
}

const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const kids = (el, tag) => Array.from(el.getElementsByTagName(tag));
const colIndex = (ref) => {
  const letters = /^[A-Z]+/.exec(ref || '')?.[0] || 'A';
  return letters.split('').reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;
};

// Excel keeps dates as day numbers and times as fractions of a day; the cell's style says which it is.
const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const pad = (n) => String(n).padStart(2, '0');
function fromSerial(n) {
  const ms = Math.round((Number(n) - 25569) * 86400000);
  const d = new Date(ms);
  const date = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (Number(n) < 1) return time;                 // a time on its own
  return Number(n) % 1 ? `${date} ${time}` : date;
}

/** First worksheet of an .xlsx as rows of text. */
export async function readXlsx(buf) {
  const get = await unzip(buf);
  const wb = await get('xl/workbook.xml');
  if (!wb) throw new Error("That file doesn't look like an Excel workbook (.xlsx).");
  const rels = xml((await get('xl/_rels/workbook.xml.rels')) || '<r/>');
  const first = kids(xml(wb), 'sheet')[0];
  const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  let target = kids(rels, 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') || 'worksheets/sheet1.xml';
  target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
  const sheet = await get(`xl/${target}`);
  if (!sheet) throw new Error('Could not find the first sheet in that workbook.');

  const shared = kids(xml((await get('xl/sharedStrings.xml')) || '<s/>'), 'si')
    .map((si) => kids(si, 't').map((t) => t.textContent).join(''));
  const stylesDoc = xml((await get('xl/styles.xml')) || '<s/>');
  const customDates = new Set(kids(stylesDoc, 'numFmt')
    .filter((f) => /[dmy]/i.test((f.getAttribute('formatCode') || '').replace(/"[^"]*"|\[[^\]]*\]/g, '')) || /h+:m/i.test(f.getAttribute('formatCode') || ''))
    .map((f) => Number(f.getAttribute('numFmtId'))));
  const xfs = kids(stylesDoc, 'cellXfs')[0];
  const styleIsDate = xfs ? kids(xfs, 'xf').map((x) => {
    const id = Number(x.getAttribute('numFmtId') || 0);
    return DATE_FORMATS.has(id) || customDates.has(id) || (id >= 18 && id <= 21);
  }) : [];

  const rows = [];
  for (const row of kids(xml(sheet), 'row')) {
    const out = [];
    for (const c of kids(row, 'c')) {
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = kids(c, 't').map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'str' || t === 'e') val = v;
      else if (v !== '' && styleIsDate[Number(c.getAttribute('s') || 0)]) val = fromSerial(v);
      else val = v;
      out[colIndex(c.getAttribute('r'))] = val;
    }
    rows.push(Array.from(out, (x) => x ?? ''));
  }
  while (rows.length && rows[rows.length - 1].every((x) => String(x).trim() === '')) rows.pop();
  return rows;
}

// ---------------------------------------------------------------------------
// Calendar export (.ics from Google Calendar, Outlook, Apple Calendar)
// ---------------------------------------------------------------------------
function londonParts(date) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.day}/${p.month}/${p.year}`, time: `${p.hour}:${p.minute}` };
}

/** DTSTART / DTEND value -> { date: 'dd/mm/yyyy', time: 'HH:MM' or '' } in UK time. */
function icsWhen(params, value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (h == null || /VALUE=DATE(?!-)/i.test(params)) return { date: `${d}/${mo}/${y}`, time: '' };
  if (z) return londonParts(new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi)));
  // A named time zone other than London, or a floating time: take the clock time as written (club rides are in the UK).
  return { date: `${d}/${mo}/${y}`, time: `${h}:${mi}` };
}
const unescapeIcs = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

export const CAL_HEADER = ['Ride', 'Date', 'Meeting place', 'Meeting time', 'Finish place', 'Finish time', 'Miles', 'Notes'];

/** Events in an .ics file as ride rows (with a header). Past events are left out. */
export function readIcs(text, today = new Date().toISOString().slice(0, 10)) {
  const lines = String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some((l) => /^BEGIN:VCALENDAR/i.test(l))) throw new Error("That file doesn't look like a calendar export (.ics).");
  const rows = [CAL_HEADER];
  let ev = null;
  let skippedPast = 0;
  for (const line of lines) {
    if (/^BEGIN:VEVENT/i.test(line)) { ev = {}; continue; }
    if (/^END:VEVENT/i.test(line)) {
      if (ev?.start && ev.summary) {
        const iso = ev.start.date.split('/').reverse().join('-');
        if (iso < today) skippedPast += 1;
        else {
          const desc = ev.description || '';
          const miles = /(\d{1,4})\s*(?:miles|mi)\b/i.exec(desc)?.[1] || '';
          rows.push([ev.summary, ev.start.date, ev.location || 'To be confirmed', ev.start.time || '09:00',
            'To be confirmed', ev.end?.date === ev.start.date ? ev.end.time : '', miles, desc.slice(0, 2000)]);
        }
      }
      ev = null;
      continue;
    }
    if (!ev) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const value = line.slice(i + 1);
    const key = name.toUpperCase();
    if (key === 'SUMMARY') ev.summary = unescapeIcs(value).trim().slice(0, 120);
    else if (key === 'LOCATION') ev.location = unescapeIcs(value).trim().slice(0, 200);
    else if (key === 'DESCRIPTION') ev.description = unescapeIcs(value).trim();
    else if (key === 'DTSTART') ev.start = icsWhen(params.join(';'), value);
    else if (key === 'DTEND') ev.end = icsWhen(params.join(';'), value);
    else if (key === 'STATUS' && /CANCELLED/i.test(value)) ev.summary = '';
  }
  return { rows, skippedPast };
}

/** Any of CSV, Excel or calendar -> CSV text for the import screen. */
export async function fileToCsvText(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.xlsx') || /spreadsheetml/.test(file.type)) {
    const rows = await readXlsx(await file.arrayBuffer());
    return { text: rows.length ? toCsv(rows[0], rows.slice(1)) : '', note: '' };
  }
  if (name.endsWith('.xls')) throw new Error('That is an old Excel file (.xls). Open it in Excel and save it as .xlsx or CSV first.');
  if (name.endsWith('.ics') || /calendar/.test(file.type)) {
    const { rows, skippedPast } = readIcs(await file.text());
    return {
      text: toCsv(rows[0], rows.slice(1)),
      note: `Read from a calendar: the finish place is set to "To be confirmed" (calendars don't hold one), so edit each ride or fix it in the box below before posting.${skippedPast ? ` ${skippedPast} past ${skippedPast === 1 ? 'event was' : 'events were'} left out.` : ''}`,
    };
  }
  return { text: await file.text(), note: '' };
}
