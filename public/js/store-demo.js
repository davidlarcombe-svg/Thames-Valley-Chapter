// Demo data store: everything lives in this browser (localStorage), nothing is sent anywhere.
// It lets the site be shown to people before the real database is connected.
import { RIDER_FEATURES, todayStr, addDays, bikeLabel, buildRegister, registerCounts, orNull } from './shared.js';

const KEY = 'tvc-demo-v3';
const ME = 'm-me';
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `id-${Math.random().toString(36).slice(2)}${Date.now()}`);

function seed() {
  const t = todayStr();
  const d = (n) => addDays(t, n);
  let n = 0;
  const person = (id, full_name, road_name, role = 'rider', extra = {}) => {
    n += 1;
    return {
      id, full_name, road_name, role, approved: true,
      member_number: `TV${String(100 + n)}`,
      hog_number: `H${String(48210 + n * 37)}`,
      hog_expiry: extra.exp || d(200 + n * 11),
      passenger_name: extra.pas || '', passenger_phone: extra.pas ? '07700 900' + String(200 + n) : '',
      phone: '07700 900' + String(300 + n * 7),
      emergency_name: extra.en || 'Next of kin', emergency_phone: '07700 900' + String(500 + n * 3),
    };
  };
  const members = [
    person(ME, 'Jamie Walker', 'Wolfie', RIDER_FEATURES ? 'rider' : 'captain', { en: 'Emma Walker', pas: 'Emma Walker' }),
    person('m-mark', 'Mark Taylor', 'Tails', 'captain', { en: 'Julie Taylor' }),
    person('m-sarah', 'Sarah Khan', 'Sparks', 'captain', { en: 'Imran Khan' }),
    person('m-chris', 'Chris Palmer', 'Boss', 'manager', { en: 'Helen Palmer' }),
    person('m-dave', 'Dave Morris', 'Moz', 'rider', { pas: 'Sue Morris' }),
    person('m-priya', 'Priya Shah', 'Pri'),
    person('m-gaz', 'Gary Hughes', 'Gaz', 'rider', { pas: 'Kath Hughes' }),
    person('m-tom', 'Tom Reid', '', 'rider', { exp: d(-20) }),
    person('m-lou', 'Lou Bennett', 'Lulu'),
    person('m-steve', 'Steve Park', 'Parky'),
  ];
  members.push({ id: 'm-new', full_name: 'Rachel Green', road_name: '', role: 'rider', approved: false, member_number: '', hog_number: '', hog_expiry: '', passenger_name: '', passenger_phone: '', phone: '', emergency_name: '', emergency_phone: '' });

  const bike = (id, owner_id, make_model, reg, is_default = true, year = null, colour = '') =>
    ({ id, owner_id, make_model, reg, is_default, year, colour, created_at: id });
  const bikes = [
    bike('b-me1', ME, 'Harley-Davidson Street Glide', 'WR19 TVC', true, 2019, 'Vivid Black'),
    bike('b-me2', ME, 'Triumph Bonneville T120', 'KX68 RDE', false, 2018, 'Jet Black'),
    bike('b-mark', 'm-mark', 'Harley-Davidson Road King', 'LV20 MTK'),
    bike('b-sarah', 'm-sarah', 'Harley-Davidson Sportster S', 'RE71 SKY'),
    bike('b-chris', 'm-chris', 'Harley-Davidson Heritage Classic', 'CP15 BOS'),
    bike('b-dave', 'm-dave', 'Harley-Davidson Fat Boy', 'OU17 DVM'),
    bike('b-priya', 'm-priya', 'Harley-Davidson Street Bob', 'PS22 RYD'),
    bike('b-gaz', 'm-gaz', 'Harley-Davidson Electra Glide', 'GH14 ZZR'),
    bike('b-tom', 'm-tom', 'Harley-Davidson Low Rider ST', 'TR23 LOW'),
    bike('b-lou', 'm-lou', 'Harley-Davidson Breakout', 'LB66 BRK'),
    bike('b-steve', 'm-steve', 'Harley-Davidson Pan America', 'SP72 ADV'),
  ];

  const ride = (id, n, title, meet_place, meet_time, end_place, end_time, captain_id, extra = {}) => ({
    id, title, ride_date: d(n), meet_place, meet_time, meet_detail: extra.meet_detail || '',
    end_place, end_time, end_detail: extra.end_detail || '', notes: extra.notes || '',
    captain_id, status: extra.status || 'published', register_closed: !!extra.closed, created_at: id,
  });
  const rides = [
    ride('r-today', 0, 'Chapter meet-up: Windsor', 'Alexandra Gardens, Windsor', '10:00', 'Windsor Great Park', '12:30', 'm-mark',
      { meet_detail: 'By the river, next to the pay and display', end_detail: 'Cafe by the Savill Garden', notes: 'Short and easy social ride. All bikes welcome. Hi-vis for the marshals please.' }),
    ride('r-1', 5, 'Breakfast run: Ace Cafe', 'Reading Services, M4 eastbound', '08:00', 'Ace Cafe, London', '10:00', 'm-mark',
      { meet_detail: 'Fuel station end of the car park', end_detail: 'Park on the forecourt', notes: 'Arrive fuelled. Motorway for the first 30 miles, then A-roads. If it is icy we will post a cancellation here by 07:00.' }),
    ride('r-2', 12, 'Cotswolds loop', 'Alexandra Gardens, Windsor', '09:00', 'Bourton-on-the-Water', '13:00', 'm-sarah',
      { notes: 'Approx 95 miles, one coffee stop at Burford. Bring cash for parking.' }),
    ride('r-3', 26, 'Henley riverside run', 'Membury Services, M4 westbound', '09:30', 'Henley riverside', '12:30', 'm-mark',
      { meet_detail: 'Westbound side, by the fuel station', end_detail: 'Mill Meadows car park', notes: 'Approx 85 miles, mostly A-roads. Coffee stop at Lambourn.' }),
    ride('r-draft', 40, 'Spring opener (draft)', 'Reading Services, M4 eastbound', '09:00', 'Brighton seafront', '12:30', null, { status: 'draft', notes: 'Not announced yet.' }),
    ride('r-p1', -9, 'Autumn leaves to Marlow', 'Reading Services, M4 eastbound', '09:00', 'Marlow', '12:00', 'm-sarah', { closed: true }),
    ride('r-p2', -23, 'Christmas lights run', 'Alexandra Gardens, Windsor', '18:00', 'Windsor Castle', '20:30', 'm-mark', { closed: true }),
  ];

  const su = (ride_id, rider_id, bike_id, pillion_name = '') => ({ ride_id, rider_id, bike_id, pillion_name, created_at: new Date().toISOString() });
  const signups = [
    ...['m-me:b-me1', 'm-mark:b-mark', 'm-sarah:b-sarah', 'm-dave:b-dave', 'm-priya:b-priya', 'm-gaz:b-gaz', 'm-tom:b-tom', 'm-lou:b-lou'].map((x) => {
      const [rid, bid] = x.split(':');
      return su('r-today', rid, bid, { 'm-gaz': 'Kath Hughes', 'm-dave': 'Sue Morris' }[rid] || '');
    }),
    ...['m-me:b-me1', 'm-mark:b-mark', 'm-dave:b-dave', 'm-priya:b-priya', 'm-steve:b-steve'].map((x) => su('r-1', ...x.split(':'))),
    ...['m-sarah:b-sarah', 'm-gaz:b-gaz', 'm-lou:b-lou'].map((x) => su('r-2', ...x.split(':'))),
    ...['m-mark:b-mark', 'm-chris:b-chris'].map((x) => su('r-3', ...x.split(':'))),
  ];

  const bikeById = Object.fromEntries(bikes.map((b) => [b.id, b]));
  const memberById = Object.fromEntries(members.map((m) => [m.id, m]));
  const ci = (ride_id, rider_id, bike_id, at, odo = null, id = uuid()) => ({
    id, ride_id, rider_id, role: 'rider', parent_id: null, display_name: memberById[rider_id].full_name,
    bike_label: bikeLabel(bikeById[bike_id]), odo_start: odo ? odo[0] : null, odo_end: odo ? odo[1] : null,
    checked_in_by: 'm-sarah', checked_in_at: at,
  });
  const pillion = (parent, name) => ({
    id: uuid(), ride_id: parent.ride_id, rider_id: null, role: 'pillion', parent_id: parent.id, display_name: name,
    bike_label: parent.bike_label, odo_start: null, odo_end: null, checked_in_by: 'm-sarah', checked_in_at: parent.checked_in_at,
  });
  const odo = (start, miles) => [start, start + miles];
  const p1 = [
    ci('r-p1', 'm-me', 'b-me2', d(-9), odo(20410, 64)), ci('r-p1', 'm-sarah', 'b-sarah', d(-9), odo(5120, 64)),
    ci('r-p1', 'm-dave', 'b-dave', d(-9), odo(31877, 66)), ci('r-p1', 'm-priya', 'b-priya', d(-9), odo(9033, 64)),
    ci('r-p1', 'm-gaz', 'b-gaz', d(-9), odo(40215, 65)), ci('r-p1', 'm-lou', 'b-lou', d(-9), odo(12768, 64)),
  ];
  const p2 = [
    ci('r-p2', 'm-me', 'b-me1', d(-23), odo(20310, 31)), ci('r-p2', 'm-mark', 'b-mark', d(-23), odo(15002, 30)),
    ci('r-p2', 'm-dave', 'b-dave', d(-23), odo(31800, 31)), ci('r-p2', 'm-tom', 'b-tom', d(-23), odo(2210, 30)),
  ];
  const checkins = [
    ...p1, ...p2,
    pillion(p1[2], 'Sue Morris'), pillion(p1[4], 'Kath Hughes'), pillion(p2[0], 'Emma Walker'), pillion(p2[2], 'Sue Morris'),
  ];

  // The imported Membermojo list: the sample members plus some who have never opened the app.
  const directory = [
    ...members.filter((m) => m.member_number).map((m) => ({
      member_number: m.member_number, full_name: m.full_name, email: m.email || '', mobile: m.phone, hog_number: m.hog_number, hog_expiry: m.hog_expiry,
    })),
    { member_number: 'TV201', full_name: 'Deb Marsh', email: '', mobile: '07700 900611', hog_number: 'H110442', hog_expiry: d(300) },
    { member_number: 'TV202', full_name: 'Ian Cole', email: '', mobile: '07700 900622', hog_number: 'H110518', hog_expiry: d(120) },
    { member_number: 'TV203', full_name: 'Paul Reed', email: '', mobile: '07700 900633', hog_number: 'H110377', hog_expiry: d(-40) },
    { member_number: 'TV204', full_name: 'Anita Shah', email: '', mobile: '07700 900644', hog_number: 'H110901', hog_expiry: d(210) },
    { member_number: 'TV205', full_name: 'Debbie Cross', email: '', mobile: '07700 900655', hog_number: '', hog_expiry: '' },
  ];
  return { v: 2, seededOn: t, members, bikes, rides, signups, checkins, directory };
}

export function createDemoStore() {
  let db;
  const listeners = new Set();

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      // Re-seed after three weeks so the sample rides never look out of date.
      if (saved && saved.v === 2 && saved.seededOn >= addDays(todayStr(), -21)) return saved;
    } catch { /* private mode or corrupt data: start fresh */ }
    return seed();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* keep going in memory */ }
  }
  const member = (id) => db.members.find((m) => m.id === id);
  const me = () => member(ME);
  const nameOf = (id) => member(id)?.full_name || '';

  function decorate(r) {
    const going = db.signups.filter((s) => s.ride_id === r.id);
    const mine = going.find((s) => s.rider_id === ME);
    return {
      ...r,
      captain_name: r.captain_id ? nameOf(r.captain_id) : '',
      going_count: going.length,
      my_signup: mine ? { bike_id: mine.bike_id, pillion_name: mine.pillion_name || '' } : null,
    };
  }

  const store = {
    mode: 'demo',
    async init() { db = load(); save(); return { user: { id: ME, email: 'demo@example.org' } }; },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async sendCode() {}, async verifyCode() {},
    async signOut() {},
    async getSession() { return { user: { id: ME, email: 'demo@example.org' } }; },

    async getMe() {
      const m = me();
      return { ...m, email: 'demo@example.org' };
    },
    async claimMembership() { return true; },
    async updateMe(f) {
      Object.assign(me(), {
        full_name: String(f.full_name || '').trim() || me().full_name,
        road_name: f.road_name || '', phone: f.phone || '',
        passenger_name: f.passenger_name || '', passenger_phone: f.passenger_phone || '',
        emergency_name: f.emergency_name || '', emergency_phone: f.emergency_phone || '',
      });
      save();
    },

    async listRides() {
      const isMgr = me().role === 'manager';
      return db.rides
        .filter((r) => isMgr || r.status !== 'draft')
        .filter((r) => r.ride_date >= addDays(todayStr(), -120))
        .sort((a, b) => (a.ride_date + a.meet_time).localeCompare(b.ride_date + b.meet_time))
        .map(decorate);
    },
    async getRide(id) {
      const r = db.rides.find((x) => x.id === id);
      if (!r || (r.status === 'draft' && me().role !== 'manager')) return null;
      const going = db.signups.filter((s) => s.ride_id === id).map((s) => ({
        rider_id: s.rider_id, name: nameOf(s.rider_id), road_name: member(s.rider_id)?.road_name || '', is_me: s.rider_id === ME,
      })).sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
      return { ride: decorate(r), going };
    },
    async saveRide(f, id) {
      const row = {
        title: f.title, ride_date: f.ride_date, meet_place: f.meet_place, meet_time: f.meet_time,
        meet_detail: f.meet_detail || '', end_place: f.end_place, end_time: f.end_time || '',
        end_detail: f.end_detail || '', notes: f.notes || '', captain_id: f.captain_id || null, status: f.status,
      };
      if (id) {
        Object.assign(db.rides.find((r) => r.id === id), row);
      } else {
        id = uuid();
        db.rides.push({ id, ...row, register_closed: false, created_at: new Date().toISOString() });
      }
      save();
      return decorate(db.rides.find((r) => r.id === id));
    },
    async setRideStatus(id, status) {
      db.rides.find((r) => r.id === id).status = status; save();
    },

    async listBikes() { return db.bikes.filter((b) => b.owner_id === ME).sort((a, b) => a.created_at.localeCompare(b.created_at)); },
    async saveBike(f, id) {
      const row = { make_model: f.make_model, year: f.year ? Number(f.year) : null, colour: f.colour || '', reg: f.reg };
      if (id) Object.assign(db.bikes.find((b) => b.id === id), row);
      else {
        const first = !db.bikes.some((b) => b.owner_id === ME);
        db.bikes.push({ id: uuid(), owner_id: ME, ...row, is_default: first, created_at: new Date().toISOString() });
      }
      save();
    },
    async deleteBike(id) {
      const b = db.bikes.find((x) => x.id === id);
      db.bikes = db.bikes.filter((x) => x.id !== id);
      db.signups.forEach((s) => { if (s.bike_id === id) s.bike_id = null; });
      const next = db.bikes.find((x) => x.owner_id === ME);
      if (b?.is_default && next) next.is_default = true;
      save();
    },
    async setDefaultBike(id) {
      db.bikes.filter((b) => b.owner_id === ME).forEach((b) => { b.is_default = b.id === id; });
      save();
    },

    async signUp(rideId, bikeId, pillionName) {
      if (!db.signups.some((s) => s.ride_id === rideId && s.rider_id === ME)) {
        db.signups.push({ ride_id: rideId, rider_id: ME, bike_id: bikeId || null, pillion_name: pillionName || '', created_at: new Date().toISOString() });
        save();
      }
    },
    async setSignupBike(rideId, bikeId) {
      const s = db.signups.find((x) => x.ride_id === rideId && x.rider_id === ME);
      if (s) { s.bike_id = bikeId || null; save(); }
    },
    async setSignupPillion(rideId, name) {
      const s = db.signups.find((x) => x.ride_id === rideId && x.rider_id === ME);
      if (s) { s.pillion_name = name || ''; save(); }
    },
    async withdraw(rideId) {
      db.signups = db.signups.filter((s) => !(s.ride_id === rideId && s.rider_id === ME)); save();
    },

    /** What a visitor who has not signed in sees: upcoming rides only. */
    async listPublicRides() {
      return db.rides.filter((r) => r.status !== 'draft' && r.ride_date >= todayStr())
        .sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.meet_time.localeCompare(b.meet_time))
        .map(({ id, title, ride_date, meet_place, meet_time, meet_detail, end_place, end_time, end_detail, notes, status }) =>
          ({ id, title, ride_date, meet_place, meet_time, meet_detail, end_place, end_time, end_detail, notes, status }));
    },
    async listMembers() {
      return db.members.map(({ id, full_name, road_name, role, approved }) => ({ id, full_name, road_name, role, approved }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB'));
    },
    async setRole(id, role) { member(id).role = role; save(); },
    async approveMember(id) { member(id).approved = true; save(); },
    async listMemberBikes(id) { return db.bikes.filter((b) => b.owner_id === id); },

    async getRegister(rideId) {
      const ride = db.rides.find((r) => r.id === rideId);
      if (!ride) return null;
      const signups = db.signups.filter((s) => s.ride_id === rideId).map((s) => ({
        rider_id: s.rider_id, bike_label: bikeLabel(db.bikes.find((b) => b.id === s.bike_id)), pillion_name: s.pillion_name || '',
      }));
      const checkins = db.checkins.filter((c) => c.ride_id === rideId);
      // road captains get name, mobile and HOG details only (no emergency contact)
      const people = Object.fromEntries(db.members.map((m) => [m.id, {
        full_name: m.full_name, road_name: m.road_name, phone: m.phone, hog_number: m.hog_number,
        hog_expiry: m.hog_expiry, passenger_name: m.passenger_name,
      }]));
      db.directory.forEach((x) => { people['n:' + x.member_number] = { phone: x.mobile, hog_number: x.hog_number, hog_expiry: x.hog_expiry }; });
      const rows = buildRegister({ signups, checkins, people });
      return { ride: decorate(ride), closed: ride.register_closed, rows, counts: registerCounts(rows) };
    },
    /** Road crew: find people on the imported member list (name, number and HOG details only). */
    async searchDirectory(q) {
      const t = String(q || '').trim().toLowerCase();
      if (t.length < 2) return [];
      return db.directory
        .filter((x) => x.full_name.toLowerCase().includes(t) || x.member_number.toLowerCase().startsWith(t))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB')).slice(0, 15)
        .map((x) => ({ member_number: x.member_number, full_name: x.full_name, hog_number: x.hog_number || null, hog_expiry: x.hog_expiry || null,
          rider_id: db.members.find((m) => m.member_number === x.member_number && m.approved)?.id || null }));
    },
    async checkIn(rideId, { riderId, memberNumber, name, bikeLabel: label, pillion }) {
      if (memberNumber) {
        const dm = db.directory.find((x) => x.member_number === memberNumber);
        if (!dm) throw new Error('That member number is not on the list');
        const acct = db.members.find((m) => m.member_number === memberNumber && m.approved);
        if (db.checkins.some((c) => c.ride_id === rideId && c.role === 'rider' && (c.member_number === memberNumber || (acct && c.rider_id === acct.id)))) return;
        const parent = {
          id: uuid(), ride_id: rideId, rider_id: acct?.id || null, member_number: memberNumber, role: 'rider', parent_id: null,
          display_name: dm.full_name || `Member ${memberNumber}`, bike_label: label || '', odo_start: null, odo_end: null, checked_in_by: ME, checked_in_at: new Date().toISOString(),
        };
        db.checkins.push(parent);
        if (pillion) db.checkins.push({ ...parent, id: uuid(), rider_id: null, member_number: null, role: 'pillion', parent_id: parent.id, display_name: pillion });
        save();
        return;
      }
      if (riderId && db.checkins.some((c) => c.ride_id === rideId && c.rider_id === riderId && c.role === 'rider')) return;
      const parent = {
        id: uuid(), ride_id: rideId, rider_id: riderId || null, role: 'rider', parent_id: null, display_name: name,
        bike_label: label || '', odo_start: null, odo_end: null, checked_in_by: ME, checked_in_at: new Date().toISOString(),
      };
      db.checkins.push(parent);
      if (pillion) db.checkins.push({ ...parent, id: uuid(), rider_id: null, role: 'pillion', parent_id: parent.id, display_name: pillion });
      save();
    },
    async undoCheckIn(id) { db.checkins = db.checkins.filter((c) => c.id !== id && c.parent_id !== id); save(); },
    async setPillion(checkinId, name) {
      const parent = db.checkins.find((c) => c.id === checkinId);
      db.checkins = db.checkins.filter((c) => c.parent_id !== checkinId);
      if (name && parent) db.checkins.push({ ...parent, id: uuid(), rider_id: null, role: 'pillion', parent_id: checkinId, display_name: name, odo_start: null, odo_end: null });
      save();
    },
    async setOdometer(checkinId, start, end) {
      const c = db.checkins.find((x) => x.id === checkinId);
      if (start != null && end != null && end < start) throw new Error('The end reading is lower than the start reading.');
      c.odo_start = start; c.odo_end = end; save();
    },
    async setRegisterClosed(rideId, closed) { db.rides.find((r) => r.id === rideId).register_closed = closed; save(); },

    async myStats() {
      const year = String(new Date().getFullYear());
      const attended = db.checkins.filter((c) => c.rider_id === ME)
        .filter((c) => db.rides.find((r) => r.id === c.ride_id)?.ride_date.startsWith(year)).length;
      return { attended };
    },

    /** Every person on every ride between two dates (inclusive), one row each. */
    async listAttendance(from, to) {
      const rides = db.rides.filter((r) => r.status !== 'draft' && r.ride_date >= from && r.ride_date <= to);
      const out = [];
      for (const r of rides) {
        for (const c of db.checkins.filter((x) => x.ride_id === r.id)) {
          const parent = c.role === 'pillion' ? db.checkins.find((x) => x.id === c.parent_id) : c;
          const m = c.rider_id ? member(c.rider_id) : null;
          out.push({
            ride_id: r.id, ride_date: r.ride_date, ride_title: r.title, name: c.display_name, role: c.role,
            member_id: c.rider_id || null, member_number: c.member_number || m?.member_number || '',
            bike_label: parent?.bike_label || '', odo_start: parent?.odo_start ?? null, odo_end: parent?.odo_end ?? null,
            hog_number: m?.hog_number || db.directory.find((x) => x.member_number === c.member_number)?.hog_number || '', hog_expiry: m?.hog_expiry || db.directory.find((x) => x.member_number === c.member_number)?.hog_expiry || '',
            rides_with: c.role === 'pillion' ? parent?.display_name || '' : '',
          });
        }
      }
      return out.sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.ride_title.localeCompare(b.ride_title) || a.name.localeCompare(b.name));
    },
    async importDirectory(rows) {
      let added = 0; let updated = 0;
      for (const r of rows) {
        const hit = db.directory.find((x) => x.member_number === r.member_number);
        if (hit) { Object.assign(hit, r); updated += 1; } else { db.directory.push({ ...r }); added += 1; }
        // demo: link to a sample member with the same number or email so the cards update
        const m = db.members.find((x) => x.member_number === r.member_number || (r.email && x.email === r.email));
        if (m) { m.hog_number = r.hog_number; m.hog_expiry = r.hog_expiry; }
      }
      save();
      return { added, updated, skipped: 0 };
    },

    // Demo-only controls
    demo: {
      setRole(role) { me().role = role; save(); },
      reset() { db = seed(); save(); },
    },
  };
  return store;
}
