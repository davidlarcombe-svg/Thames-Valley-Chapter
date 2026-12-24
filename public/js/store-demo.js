// Demo data store: everything lives in this browser (localStorage), nothing is sent anywhere.
// It lets the site be shown to people before the real database is connected.
import {
  RIDER_FEATURES, todayStr, addDays, bikeLabel, buildRegister, registerCounts, latestReadings, levelToRole,
} from './shared.js';

const KEY = RIDER_FEATURES ? 'tvc-demo-v5-full' : 'tvc-demo-v5';
const ME = 'm-me';
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `id-${Math.random().toString(36).slice(2)}${Date.now()}`);

function seed() {
  const t = todayStr();
  const d = (n) => addDays(t, n);
  let n = 0;
  const person = (id, full_name, road_name, role = 'rider', extra = {}) => {
    n += 1;
    return {
      id, full_name, road_name, role, committee: !!extra.committee, approved: true,
      member_number: `TV${String(100 + n)}`,
      hog_number: `H${String(48210 + n * 37)}`,
      hog_expiry: extra.exp || d(200 + n * 11),
      passenger_name: extra.pas || '', passenger_phone: extra.pas ? `07700 900${200 + n}` : '',
      phone: `07700 900${300 + n * 7}`,
      emergency_name: extra.en || 'Next of kin', emergency_relationship: extra.er || 'Partner', emergency_phone: `07700 900${500 + n * 3}`,
      first_aid: extra.fa || '', advanced_rider: extra.ar || '',
    };
  };
  const members = [
    person(ME, 'Jamie Walker', 'Wolfie', RIDER_FEATURES ? 'rider' : 'captain', { en: 'Emma Walker', er: 'Wife', pas: 'Emma Walker' }),
    person('m-mark', 'Mark Taylor', 'Tails', 'captain', { en: 'Julie Taylor', er: 'Wife', fa: 'Yes, St John Ambulance' }),
    person('m-sarah', 'Sarah Khan', 'Sparks', 'captain', { en: 'Imran Khan', er: 'Husband', committee: true, ar: 'IAM RoadSmart' }),
    person('m-chris', 'Chris Palmer', 'Boss', 'manager', { en: 'Helen Palmer', er: 'Wife', committee: true }),
    person('m-dave', 'Dave Morris', 'Moz', 'rider', { pas: 'Sue Morris', committee: true, en: 'Sue Morris', er: 'Wife' }),
    person('m-priya', 'Priya Shah', 'Pri'),
    person('m-gaz', 'Gary Hughes', 'Gaz', 'rider', { pas: 'Kath Hughes', en: 'Kath Hughes', er: 'Wife' }),
    person('m-tom', 'Tom Reid', '', 'rider', { exp: d(-20) }),
    person('m-lou', 'Lou Bennett', 'Lulu'),
    person('m-steve', 'Steve Park', 'Parky'),
  ];
  members.push({ id: 'm-new', full_name: 'Rachel Green', road_name: '', role: 'rider', committee: false, approved: false, member_number: '', hog_number: '', hog_expiry: '', passenger_name: '', passenger_phone: '', phone: '', emergency_name: '', emergency_relationship: '', emergency_phone: '', first_aid: '', advanced_rider: '' });

  const bike = (id, owner_id, make_model, reg, is_default = true, year = null, colour = '') =>
    ({ id, owner_id, make_model, reg, is_default, year, colour, photo: '', created_at: id });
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
    end_place, end_time, end_detail: extra.end_detail || '', notes: extra.notes || '', distance_miles: extra.miles ?? null,
    captain_id, status: extra.status || 'published', register_closed: !!extra.closed, created_at: id,
    finished_at: extra.closed ? `${d(n)}T13:00:00Z` : null, reviewed_at: extra.reviewed ? `${d(n + 1)}T09:00:00Z` : null, reviewed_by: extra.reviewed ? 'm-chris' : null,
  });
  const rides = [
    ride('r-today', 0, 'Chapter meet-up: Windsor', 'Alexandra Gardens, Windsor', '10:00', 'Windsor Great Park', '12:30', 'm-mark',
      { miles: 45, meet_detail: 'By the river, next to the pay and display', end_detail: 'Cafe by the Savill Garden', notes: 'Short and easy social ride. All bikes welcome. Hi-vis for the marshals please.' }),
    ride('r-1', 5, 'Breakfast run: Ace Cafe', 'Reading Services, M4 eastbound', '08:00', 'Ace Cafe, London', '10:00', 'm-mark',
      { miles: 70, meet_detail: 'Fuel station end of the car park', end_detail: 'Park on the forecourt', notes: 'Arrive fuelled. Motorway for the first 30 miles, then A-roads. If it is icy we will post a cancellation here by 07:00.' }),
    ride('r-2', 12, 'Cotswolds loop', 'Alexandra Gardens, Windsor', '09:00', 'Bourton-on-the-Water', '13:00', 'm-sarah',
      { miles: 95, notes: 'One coffee stop at Burford. Bring cash for parking.' }),
    ride('r-3', 26, 'Henley riverside run', 'Membury Services, M4 westbound', '09:30', 'Henley riverside', '12:30', 'm-mark',
      { miles: 85, meet_detail: 'Westbound side, by the fuel station', end_detail: 'Mill Meadows car park', notes: 'Mostly A-roads. Coffee stop at Lambourn.' }),
    ride('r-draft', 40, 'Spring opener (draft)', 'Reading Services, M4 eastbound', '09:00', 'Brighton seafront', '12:30', null, { miles: 118, status: 'draft', notes: 'Not announced yet.' }),
    ride('r-p1', -9, 'Autumn leaves to Marlow', 'Reading Services, M4 eastbound', '09:00', 'Marlow', '12:00', 'm-sarah', { miles: 64, closed: true }),
    ride('r-p2', -23, 'Christmas lights run', 'Alexandra Gardens, Windsor', '18:00', 'Windsor Castle', '20:30', 'm-mark', { miles: 31, closed: true, reviewed: true }),
  ];
  // The rest of the year ahead, as the manager would have planned it
  [
    [47, 'Spring opener: Brighton', 'Reading Services, M4 eastbound', '09:00', 'Brighton seafront', 118],
    [61, 'Chilterns breakfast run', 'Alexandra Gardens, Windsor', '08:30', 'Tring', 62],
    [82, 'Bank holiday: Cheddar Gorge', 'Membury Services, M4 westbound', '08:00', 'Cheddar', 124],
    [96, 'Evening ride: Box Hill', 'Reading Services, M4 eastbound', '17:30', 'Box Hill', 58],
    [124, 'Peak District weekend', 'Reading Services, M4 eastbound', '07:30', 'Buxton', 165],
    [152, 'Isle of Wight day trip', 'Lymington ferry terminal', '08:45', 'Ryde', 92],
    [180, 'Summer social: Goodwood', 'Alexandra Gardens, Windsor', '09:30', 'Goodwood', 88],
    [208, 'Wales: Elan Valley', 'Membury Services, M4 westbound', '07:45', 'Rhayader', 148],
    [236, 'Charity ride: Poppy run', 'Reading Services, M4 eastbound', '10:00', 'Windsor Castle', 52],
    [264, 'Autumn colours: New Forest', 'Alexandra Gardens, Windsor', '09:00', 'Lyndhurst', 96],
    [292, 'Bonfire night run', 'Reading Services, M4 eastbound', '16:30', 'Marlow', 40],
    [320, 'Christmas lights run', 'Alexandra Gardens, Windsor', '18:00', 'Windsor Castle', 31],
  ].forEach(([n2, title, place, time, end, miles], i) => {
    rides.push(ride(`r-f${i}`, n2, title, place, time, end, '', ['m-mark', 'm-sarah', null][i % 3], { miles }));
  });

  const su = (ride_id, rider_id, bike_id, pillion_name = '', status = 'going') => ({ ride_id, rider_id, bike_id, pillion_name, status, created_at: new Date().toISOString() });
  const signups = [
    ...['m-me:b-me1', 'm-mark:b-mark', 'm-sarah:b-sarah', 'm-dave:b-dave', 'm-priya:b-priya', 'm-gaz:b-gaz', 'm-tom:b-tom', 'm-lou:b-lou'].map((x) => {
      const [rid, bid] = x.split(':');
      return su('r-today', rid, bid, { 'm-gaz': 'Kath Hughes', 'm-dave': 'Sue Morris' }[rid] || '');
    }),
    su('r-today', 'm-steve', null, '', 'not_going'),
    ...['m-me:b-me1', 'm-mark:b-mark', 'm-dave:b-dave', 'm-priya:b-priya', 'm-steve:b-steve'].map((x) => su('r-1', ...x.split(':'))),
    ...['m-sarah:b-sarah', 'm-gaz:b-gaz', 'm-lou:b-lou'].map((x) => su('r-2', ...x.split(':'))),
    ...['m-mark:b-mark', 'm-chris:b-chris'].map((x) => su('r-3', ...x.split(':'))),
    // earlier rides: who said they were going (so the summaries can show no-shows and walk-ups)
    ...['m-sarah:b-sarah', 'm-dave:b-dave', 'm-priya:b-priya', 'm-gaz:b-gaz', 'm-steve:b-steve'].map((x) => su('r-p1', ...x.split(':'))),
    su('r-p1', 'm-tom', null, '', 'not_going'),
  ];

  const bikeById = Object.fromEntries(bikes.map((b) => [b.id, b]));
  const memberById = Object.fromEntries(members.map((m) => [m.id, m]));
  const ci = (ride_id, rider_id, bike_id, at, odo = null, id = uuid()) => ({
    id, ride_id, rider_id, member_number: null, role: 'rider', parent_id: null, display_name: memberById[rider_id].full_name,
    bike_label: bikeLabel(bikeById[bike_id]), phone: '', emergency_name: '', emergency_phone: '',
    odo_start: odo ? odo[0] : null, odo_end: odo ? odo[1] : null, checked_in_by: 'm-sarah', checked_in_at: at,
  });
  const pillion = (parent, name) => ({
    id: uuid(), ride_id: parent.ride_id, rider_id: null, member_number: null, role: 'pillion', parent_id: parent.id, display_name: name,
    bike_label: parent.bike_label, phone: '', emergency_name: '', emergency_phone: '', odo_start: null, odo_end: null, checked_in_by: 'm-sarah', checked_in_at: parent.checked_in_at,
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
  const guest = { ...ci('r-p1', 'm-me', 'b-me1', d(-9)), id: uuid(), rider_id: null, display_name: 'Tony Briggs (guest)', bike_label: 'Triumph Rocket 3 · TB19 RKT', phone: '07700 900881', emergency_name: 'Linda Briggs', emergency_phone: '07700 900882' };
  const checkins = [
    ...p1, ...p2, guest,
    pillion(p1[2], 'Sue Morris'), pillion(p1[4], 'Kath Hughes'), pillion(p2[0], 'Emma Walker'), pillion(p2[2], 'Sue Morris'),
  ];

  const incidents = [
    { id: uuid(), ride_id: 'r-p1', kind: 'near_miss', people: 'Priya Shah', description: 'Car pulled out at the Henley roundabout. Braked in time, no contact. Rider shaken but fine to continue.', reported_by: 'm-sarah', created_at: `${d(-9)}T11:40:00.000Z` },
  ];

  // Odometer readings. Some are inside the current 4-month round, some are old, some riders have none.
  const rd = (bike_id, owner_id, reading, daysAgo) => ({ id: uuid(), bike_id, owner_id, reading, read_on: d(-daysAgo), created_at: `${d(-daysAgo)}T09:00:00.000Z` });
  const readings = [
    rd('b-me1', ME, 20150, 140), rd('b-me1', ME, 20341, 23), rd('b-me2', ME, 20474, 9),
    rd('b-mark', 'm-mark', 15032, 30), rd('b-sarah', 'm-sarah', 5120, 150), rd('b-dave', 'm-dave', 31943, 8),
    rd('b-gaz', 'm-gaz', 40280, 70), rd('b-tom', 'm-tom', 2240, 200), rd('b-chris', 'm-chris', 8800, 12),
  ];

  // The imported Membermojo list: the sample members plus some who have never opened the app.
  const directory = [
    ...members.filter((m) => m.member_number).map((m) => ({
      member_number: m.member_number, full_name: m.full_name, email: '', mobile: m.phone, hog_number: m.hog_number, hog_expiry: m.hog_expiry,
      member_status: 'Active', emergency_name: m.emergency_name, emergency_relationship: m.emergency_relationship, emergency_phone: m.emergency_phone,
      first_aid: m.first_aid, advanced_rider: m.advanced_rider,
    })),
    { member_number: 'TV201', full_name: 'Deb Marsh', email: '', mobile: '07700 900611', hog_number: 'H110442', hog_expiry: d(300), member_status: 'Active', emergency_name: 'Pat Marsh', emergency_relationship: 'Husband', emergency_phone: '07700 900612', first_aid: 'Yes, workplace first aider', advanced_rider: '' },
    { member_number: 'TV202', full_name: 'Ian Cole', email: '', mobile: '07700 900622', hog_number: 'H110518', hog_expiry: d(120), member_status: 'Active', emergency_name: 'Mary Cole', emergency_relationship: 'Mother', emergency_phone: '07700 900623', first_aid: '', advanced_rider: 'RoSPA Gold' },
    { member_number: 'TV203', full_name: 'Paul Reed', email: '', mobile: '07700 900633', hog_number: 'H110377', hog_expiry: d(-40), member_status: 'Active', emergency_name: 'Jan Reed', emergency_relationship: 'Wife', emergency_phone: '07700 900634', first_aid: '', advanced_rider: '' },
    { member_number: 'TV204', full_name: 'Anita Shah', email: '', mobile: '07700 900644', hog_number: 'H110901', hog_expiry: d(210), member_status: 'Active', emergency_name: 'Raj Shah', emergency_relationship: 'Brother', emergency_phone: '07700 900645', first_aid: '', advanced_rider: '' },
    { member_number: 'TV205', full_name: 'Debbie Cross', email: '', mobile: '07700 900655', hog_number: '', hog_expiry: '', member_status: 'Active', emergency_name: '', emergency_relationship: '', emergency_phone: '', first_aid: '', advanced_rider: '' },
  ];
  const news = [
    { id: 'n1', title: 'Ride calendar for next year is up', body: 'All of next year\'s rides are now in the app. Tap "Going" on the ones you fancy so the road captains know who to expect.', published_on: d(-2), created_at: d(-2) },
    { id: 'n2', title: 'Christmas lights run: thank you', body: 'Thanks to everyone who came out for the Christmas lights run, and to the road captains for keeping us together.', published_on: d(-9), created_at: d(-9) },
  ];
  const meetings = [
    { id: 'cm1', title: 'Committee meeting', meet_on: d(13), meet_time: '19:30', place: 'The Swan, Pangbourne', notes: 'Agenda: next year\'s ride calendar, road captain rota.' },
    { id: 'cm2', title: 'AGM planning', meet_on: d(41), meet_time: '19:00', place: 'Zoom', notes: '' },
    { id: 'cm3', title: 'Committee meeting', meet_on: d(-20), meet_time: '19:30', place: 'Reading Harley-Davidson', notes: '' },
  ];
  return { v: 4, seededOn: t, members, bikes, rides, signups, checkins, directory, readings, incidents, news, meetings };
}

const AUDIENCE_LABEL = { everyone: 'everyone', captains: 'road captains', committee: 'the committee', individuals: 'chosen members', member: 'one member' };
export function createDemoStore() {
  let db;
  const listeners = new Set();

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      // Re-seed after three weeks so the sample rides never look out of date.
      if (saved && saved.v === 4 && saved.seededOn >= addDays(todayStr(), -21)) return saved;
    } catch { /* private mode or corrupt data: start fresh */ }
    return seed();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* keep going in memory */ }
  }
  const member = (id) => db.members.find((m) => m.id === id);
  const me = () => member(ME);
  const nameOf = (id) => member(id)?.full_name || '';
  const isMgr = () => me().role === 'manager';
  const isRev = () => me().role === 'manager' || me().role === 'head_captain';
  const canEmail = () => isRev() || !!me().committee;
  const staffNow = () => ['captain', 'head_captain', 'manager'].includes(me().role);
  const goingOf = (rideId) => db.signups.filter((s) => s.ride_id === rideId && s.status !== 'not_going');

  function decorate(r) {
    const going = goingOf(r.id);
    const mine = db.signups.find((s) => s.ride_id === r.id && s.rider_id === ME);
    return {
      ...r,
      captain_name: r.captain_id ? nameOf(r.captain_id) : '',
      going_count: going.length,
      my_signup: mine ? { status: mine.status || 'going', bike_id: mine.bike_id, pillion_name: mine.pillion_name || '' } : null,
    };
  }
  const dirOf = (c) => (c.member_number ? db.directory.find((x) => x.member_number === c.member_number) : null)
    || (c.rider_id ? db.directory.find((x) => x.member_number === member(c.rider_id)?.member_number) : null);

  /** What a road captain sees for one checked-in person (mirrors the database function register_contacts). */
  function contactFor(c) {
    const dm = c.role === 'rider' ? dirOf(c) : null;
    const acct = c.role === 'rider' ? member(c.rider_id) || (dm ? db.members.find((m) => m.member_number === dm.member_number && m.approved) : null) : null;
    const own = acct && (acct.emergency_name || acct.emergency_phone);
    return {
      mobile: acct?.phone || dm?.mobile || c.phone || '',
      emergency_name: own ? acct.emergency_name : (dm?.emergency_name || c.emergency_name || ''),
      emergency_relationship: own ? acct.emergency_relationship : (dm?.emergency_relationship || ''),
      emergency_phone: own ? acct.emergency_phone : (dm?.emergency_phone || c.emergency_phone || ''),
      hog_number: dm?.hog_number || acct?.hog_number || '', hog_expiry: dm?.hog_expiry || acct?.hog_expiry || '',
      first_aid: dm?.first_aid || '', advanced_rider: dm?.advanced_rider || '', member_status: dm?.member_status || '',
    };
  }

  /** One row of numbers for a ride (mirrors the database function ride_summaries). */
  function summarise(r) {
    const sig = db.signups.filter((s) => s.ride_id === r.id);
    const cis = db.checkins.filter((c) => c.ride_id === r.id);
    const riders = cis.filter((c) => c.role === 'rider');
    const members = riders.filter((c) => c.rider_id || c.member_number);
    const going = sig.filter((s) => s.status !== 'not_going');
    const attended = going.filter((s) => riders.some((c) => c.rider_id === s.rider_id || (c.member_number && c.member_number === member(s.rider_id)?.member_number)));
    return {
      ride_id: r.id, title: r.title, ride_date: r.ride_date, status: r.status, register_closed: r.register_closed,
      distance_miles: r.distance_miles ?? null, captain_name: r.captain_id ? nameOf(r.captain_id) : '',
      pre_registered: going.length, declined: sig.length - going.length, pre_registered_attended: attended.length, no_shows: going.length - attended.length,
      riders: riders.length, pillions: cis.length - riders.length, members: members.length, walk_ins: members.length - attended.length,
      guests: riders.length - members.length, total_people: cis.length, rider_miles: (r.distance_miles || 0) * riders.length,
      incidents: db.incidents.filter((i) => i.ride_id === r.id).length,
      finished_at: r.finished_at || null, reviewed_at: r.reviewed_at || null, reviewed_by_name: r.reviewed_by ? nameOf(r.reviewed_by) : '',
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
        emergency_name: f.emergency_name || '', emergency_relationship: f.emergency_relationship || '', emergency_phone: f.emergency_phone || '',
      });
      save();
    },

    // ------------------------------------------------------------ rides
    async listRides() {
      return db.rides
        .filter((r) => isMgr() || r.status !== 'draft')
        .filter((r) => r.ride_date >= addDays(todayStr(), -120))
        .sort((a, b) => (a.ride_date + a.meet_time).localeCompare(b.ride_date + b.meet_time))
        .map(decorate);
    },
    async getRide(id) {
      const r = db.rides.find((x) => x.id === id);
      if (!r || (r.status === 'draft' && !isMgr())) return null;
      const going = goingOf(id).map((s) => ({
        rider_id: s.rider_id, name: nameOf(s.rider_id), road_name: member(s.rider_id)?.road_name || '', is_me: s.rider_id === ME,
      })).sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
      return { ride: decorate(r), going };
    },
    async saveRide(f, id) {
      const row = {
        title: f.title, ride_date: f.ride_date, meet_place: f.meet_place, meet_time: f.meet_time,
        meet_detail: f.meet_detail || '', end_place: f.end_place, end_time: f.end_time || '',
        end_detail: f.end_detail || '', notes: f.notes || '', captain_id: f.captain_id || null, status: f.status,
        distance_miles: f.distance_miles === '' || f.distance_miles == null ? null : Number(f.distance_miles),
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
    /** Post many planned rides at once (the year-ahead calendar). Rides already on the same date with the same name are skipped. */
    async importRides(list) {
      let added = 0; let skipped = 0;
      for (const r of list) {
        if (db.rides.some((x) => x.ride_date === r.ride_date && x.title.toLowerCase() === r.title.toLowerCase())) { skipped += 1; continue; }
        db.rides.push({ id: uuid(), ...r, captain_id: null, register_closed: false, created_at: new Date().toISOString() });
        added += 1;
      }
      save();
      return { added, skipped };
    },
    async setRideStatus(id, status) {
      db.rides.find((r) => r.id === id).status = status; save();
    },

    // ------------------------------------------------------------ bikes, photos, odometer
    async listBikes() {
      const latest = latestReadings(db.readings.filter((r) => r.owner_id === ME));
      return db.bikes.filter((b) => b.owner_id === ME).sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((b) => ({ ...b, photo_url: b.photo || '', last_reading: latest.get(b.id) || null }));
    },
    async saveBike(f, id) {
      const row = { make_model: f.make_model, year: f.year ? Number(f.year) : null, colour: f.colour || '', reg: f.reg };
      let b;
      if (id) { b = db.bikes.find((x) => x.id === id); Object.assign(b, row); } else {
        const first = !db.bikes.some((x) => x.owner_id === ME);
        b = { id: uuid(), owner_id: ME, ...row, photo: '', is_default: first, created_at: new Date().toISOString() };
        db.bikes.push(b);
      }
      save();
      return b;
    },
    async setBikePhoto(id, { dataUrl }) { db.bikes.find((b) => b.id === id).photo = dataUrl; save(); },
    async removeBikePhoto(id) { db.bikes.find((b) => b.id === id).photo = ''; save(); },
    async deleteBike(id) {
      const b = db.bikes.find((x) => x.id === id);
      db.bikes = db.bikes.filter((x) => x.id !== id);
      db.readings = db.readings.filter((r) => r.bike_id !== id);
      db.signups.forEach((s) => { if (s.bike_id === id) s.bike_id = null; });
      const next = db.bikes.find((x) => x.owner_id === ME);
      if (b?.is_default && next) next.is_default = true;
      save();
    },
    async setDefaultBike(id) {
      db.bikes.filter((b) => b.owner_id === ME).forEach((b) => { b.is_default = b.id === id; });
      save();
    },
    async listReadings(bikeId) {
      return db.readings.filter((r) => r.bike_id === bikeId && r.owner_id === ME)
        .sort((a, b) => b.read_on.localeCompare(a.read_on) || String(b.created_at).localeCompare(String(a.created_at)))
        .map(({ id, reading, read_on }) => ({ id, reading, read_on }));
    },
    async addReading(bikeId, reading, readOn) {
      if (!db.bikes.some((b) => b.id === bikeId && b.owner_id === ME)) throw new Error("That isn't one of your bikes");
      if (readOn > addDays(todayStr(), 1)) throw new Error("That date is in the future");
      db.readings.push({ id: uuid(), bike_id: bikeId, owner_id: ME, reading, read_on: readOn, created_at: new Date().toISOString() });
      save();
    },
    async deleteReading(id) { db.readings = db.readings.filter((r) => !(r.id === id && r.owner_id === ME)); save(); },

    // ------------------------------------------------------------ attending
    async signUp(rideId, bikeId, pillionName) {
      const cur = db.signups.find((s) => s.ride_id === rideId && s.rider_id === ME);
      if (cur) Object.assign(cur, { status: 'going', bike_id: bikeId || cur.bike_id || null, pillion_name: pillionName ?? cur.pillion_name ?? '' });
      else db.signups.push({ ride_id: rideId, rider_id: ME, bike_id: bikeId || null, pillion_name: pillionName || '', status: 'going', created_at: new Date().toISOString() });
      save();
    },
    async declineRide(rideId) {
      const cur = db.signups.find((s) => s.ride_id === rideId && s.rider_id === ME);
      if (cur) Object.assign(cur, { status: 'not_going', bike_id: null, pillion_name: '' });
      else db.signups.push({ ride_id: rideId, rider_id: ME, bike_id: null, pillion_name: '', status: 'not_going', created_at: new Date().toISOString() });
      save();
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
    // ------------------------------------------------------------ committee emails (queued until the email sender is set up)
    async emailCounts() {
      if (!canEmail()) throw new Error("You don't have permission to do that.");
      return {
        everyone: db.directory.length,
        captains: db.members.filter((m) => m.approved && (m.role === 'captain' || m.role === 'head_captain')).length,
        committee: db.members.filter((m) => m.approved && m.committee).length,
      };
    },
    async searchEmailMembers(q) {
      const t = String(q || '').trim().toLowerCase();
      if (t.length < 2) return [];
      return db.directory.filter((x) => x.full_name.toLowerCase().includes(t) || x.member_number.toLowerCase().startsWith(t))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB')).slice(0, 12)
        .map((x) => ({ member_number: x.member_number, full_name: x.full_name }));
    },
    async emailMemberList() {
      if (!canEmail()) throw new Error("You don't have permission to do that.");
      return db.directory.slice().sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB')).map((x) => ({ member_number: x.member_number, full_name: x.full_name }));
    },
    async queueEmail({ audience, members = [], subject, body }) {
      const counts = await this.emailCounts();
      if (!(isMgr() || me().committee) && !['captains', 'individuals'].includes(audience)) throw new Error('You can email road captains or chosen members');
      const n = audience === 'individuals' ? members.length : counts[audience] || 0;
      if (!n) throw new Error('Nobody to send to');
      db.emails ||= [];
      db.emails.unshift({ id: `em-${Date.now()}`, audience, member_numbers: audience === 'individuals' ? members : null, subject, body, recipient_count: n, status: 'queued', created_at: new Date().toISOString(), created_by: ME });
      save();
      return n;
    },
    async cancelRide(rideId, reason, note) {
      if (!staffNow()) throw new Error('Only road captains and the club manager can cancel a ride');
      const r = db.rides.find((x) => x.id === rideId);
      if (r.status === 'cancelled') throw new Error('That ride is already cancelled');
      const why = { weather: 'adverse weather', illness: 'illness', unforeseen: 'unforeseen circumstances' }[reason] || String(note || '').trim();
      if (!why) throw new Error('Choose a reason');
      r.status = 'cancelled'; r.cancel_reason = why;
      const n = db.directory.length;
      db.emails ||= [];
      db.emails.unshift({ id: `em-${Date.now()}`, audience: 'everyone', subject: `Ride cancelled: ${r.title}`, body: `Due to ${why}, the ride "${r.title}" has been cancelled.`, recipient_count: n, status: 'queued', created_at: new Date().toISOString(), created_by: ME, ride_id: r.id });
      save();
      return n;
    },
    async listCommittee() {
      return db.members.filter((m) => m.approved && m.committee).sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB')).map((m) => ({ id: m.id, full_name: m.full_name }));
    },
    async listMeetingReplies() {
      if (!(isMgr() || me().committee)) return [];
      return db.meetingReplies || [];
    },
    async setMeetingReply(meetingId, attending) {
      if (!(isMgr() || me().committee)) throw new Error("You don't have permission to do that.");
      db.meetingReplies = (db.meetingReplies || []).filter((r) => !(r.meeting_id === meetingId && r.member_id === ME));
      if (attending !== null) db.meetingReplies.push({ meeting_id: meetingId, member_id: ME, attending });
      save();
    },
    async listEmails() {
      return (db.emails || []).map((e) => ({ ...e, audience_label: AUDIENCE_LABEL[e.audience], created_by_name: nameOf(e.created_by) }));
    },
    async listMeetings() {
      if (!(isMgr() || me().committee)) throw new Error("You don't have permission to do that.");
      return (db.meetings || []).slice().sort((a, b) => a.meet_on.localeCompare(b.meet_on) || String(a.meet_time).localeCompare(String(b.meet_time)));
    },
    async saveMeeting(row, id) {
      if (!(isMgr() || me().committee)) throw new Error("You don't have permission to do that.");
      db.meetings ||= [];
      if (id) Object.assign(db.meetings.find((m) => m.id === id), row);
      else db.meetings.push({ id: `cm-${Date.now()}`, ...row });
      save();
    },
    async deleteMeeting(id) {
      if (!(isMgr() || me().committee)) throw new Error("You don't have permission to do that.");
      db.meetings = (db.meetings || []).filter((m) => m.id !== id); save();
    },
    async listNews() {
      return (db.news || []).slice().sort((a, b) => b.published_on.localeCompare(a.published_on) || b.created_at.localeCompare(a.created_at));
    },
    async saveNews(row, id) {
      if (!isMgr()) throw new Error("You don't have permission to do that.");
      db.news ||= [];
      if (id) Object.assign(db.news.find((n) => n.id === id), row);
      else db.news.push({ id: `n-${Date.now()}`, created_at: new Date().toISOString(), ...row });
      save();
    },
    async deleteNews(id) {
      if (!isMgr()) throw new Error("You don't have permission to do that.");
      db.news = (db.news || []).filter((n) => n.id !== id); save();
    },
    async listPublicRides() {
      return db.rides.filter((r) => r.status !== 'draft' && r.ride_date >= todayStr())
        .sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.meet_time.localeCompare(b.meet_time))
        .map(({ id, title, ride_date, meet_place, meet_time, meet_detail, end_place, end_time, end_detail, notes, status, distance_miles }) =>
          ({ id, title, ride_date, meet_place, meet_time, meet_detail, end_place, end_time, end_detail, notes, status, distance_miles }));
    },

    // ------------------------------------------------------------ members and levels
    async listMembers() {
      return db.members.map(({ id, full_name, road_name, role, committee, approved }) => ({ id, full_name, road_name, role, committee: !!committee, approved }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB'));
    },
    /** level: member | committee | captain | committee_captain | manager (same rules as the database). */
    async setLevel(id, level) {
      const target = member(id);
      const mgr = isMgr();
      if (!mgr && !me().committee) throw new Error('Only the club manager or a committee member can change levels');
      const { role, committee } = levelToRole(level);
      if (!mgr) {
        if (target.role === 'manager') throw new Error('Only the club manager can change the manager');
        if (target.role === 'head_captain' || role === 'head_captain') throw new Error('Only the club manager can change the head road captain');
        if (level === 'manager' || committee !== !!target.committee) throw new Error('Committee members can only make someone a road captain, or take it away');
      }
      if (id === ME && mgr && level !== 'manager') throw new Error('You cannot remove your own manager access');
      target.role = role; target.committee = committee; save();
    },
    async approveMember(id) { member(id).approved = true; save(); },
    async listMemberBikes(id) { return db.bikes.filter((b) => b.owner_id === id); },

    // ------------------------------------------------------------ check-in
    async getRegister(rideId) {
      const ride = db.rides.find((r) => r.id === rideId);
      if (!ride) return null;
      const signups = goingOf(rideId).map((s) => ({
        rider_id: s.rider_id, bike_label: bikeLabel(db.bikes.find((b) => b.id === s.bike_id)), pillion_name: s.pillion_name || '',
      }));
      const checkins = db.checkins.filter((c) => c.ride_id === rideId);
      const people = Object.fromEntries(db.members.map((m) => [m.id, {
        full_name: m.full_name, road_name: m.road_name, phone: m.phone, hog_number: m.hog_number,
        hog_expiry: m.hog_expiry, passenger_name: m.passenger_name,
      }]));
      const contacts = Object.fromEntries(checkins.map((c) => [c.id, contactFor(c)]));
      const rows = buildRegister({ signups, checkins, people, contacts });
      const incidents = db.incidents.filter((i) => i.ride_id === rideId).sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((i) => ({ ...i, reported_by_name: nameOf(i.reported_by) }));
      return { ride: decorate(ride), closed: ride.register_closed, rows, counts: registerCounts(rows), incidents };
    },
    /** Road crew: find people on the imported member list (name, number and HOG details only). */
    async searchDirectory(q) {
      const t = String(q || '').trim().toLowerCase();
      if (t.length < 2) return [];
      return db.directory
        .filter((x) => x.full_name.toLowerCase().includes(t) || x.member_number.toLowerCase().startsWith(t) || (x.hog_number || '').toLowerCase().startsWith(t))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'en-GB')).slice(0, 15)
        .map((x) => ({ member_number: x.member_number, full_name: x.full_name, hog_number: x.hog_number || null, hog_expiry: x.hog_expiry || null,
          rider_id: db.members.find((m) => m.member_number === x.member_number && m.approved)?.id || null }));
    },
    async checkIn(rideId, { riderId, memberNumber, name, bikeLabel: label, pillion, phone, emergencyName, emergencyPhone }) {
      const now = new Date().toISOString();
      if (memberNumber) {
        const dm = db.directory.find((x) => x.member_number === memberNumber);
        if (!dm) throw new Error('That member number is not on the list');
        const acct = db.members.find((m) => m.member_number === memberNumber && m.approved);
        if (db.checkins.some((c) => c.ride_id === rideId && c.role === 'rider' && (c.member_number === memberNumber || (acct && c.rider_id === acct.id)))) return;
        const parent = {
          id: uuid(), ride_id: rideId, rider_id: acct?.id || null, member_number: memberNumber, role: 'rider', parent_id: null,
          display_name: dm.full_name || `Member ${memberNumber}`, bike_label: label || '', phone: '', emergency_name: '', emergency_phone: '',
          odo_start: null, odo_end: null, checked_in_by: ME, checked_in_at: now,
        };
        db.checkins.push(parent);
        if (pillion) db.checkins.push({ ...parent, id: uuid(), rider_id: null, member_number: null, role: 'pillion', parent_id: parent.id, display_name: pillion });
        save();
        return;
      }
      if (riderId && db.checkins.some((c) => c.ride_id === rideId && c.rider_id === riderId && c.role === 'rider')) return;
      const parent = {
        id: uuid(), ride_id: rideId, rider_id: riderId || null, member_number: null, role: 'rider', parent_id: null, display_name: name,
        bike_label: label || '', phone: phone || '', emergency_name: emergencyName || '', emergency_phone: emergencyPhone || '',
        odo_start: null, odo_end: null, checked_in_by: ME, checked_in_at: now,
      };
      db.checkins.push(parent);
      if (pillion) db.checkins.push({ ...parent, id: uuid(), rider_id: null, role: 'pillion', parent_id: parent.id, display_name: pillion, phone: '', emergency_name: '', emergency_phone: '' });
      save();
    },
    async undoCheckIn(id) { db.checkins = db.checkins.filter((c) => c.id !== id && c.parent_id !== id); save(); },
    /** Add, change or (with an empty name) remove the pillion. `p` is a name, or { name, phone, emergencyName, emergencyPhone }. */
    async setPillion(checkinId, p) {
      const info = typeof p === 'string' ? { name: p } : (p || {});
      const parent = db.checkins.find((c) => c.id === checkinId);
      db.checkins = db.checkins.filter((c) => c.parent_id !== checkinId);
      if (info.name && parent) {
        db.checkins.push({
          ...parent, id: uuid(), rider_id: null, member_number: null, role: 'pillion', parent_id: checkinId, display_name: info.name,
          phone: info.phone || '', emergency_name: info.emergencyName || '', emergency_phone: info.emergencyPhone || '', odo_start: null, odo_end: null,
        });
      }
      save();
    },
    async setOdometer(checkinId, start, end) {
      const c = db.checkins.find((x) => x.id === checkinId);
      if (start != null && end != null && end < start) throw new Error('The end reading is lower than the start reading.');
      c.odo_start = start; c.odo_end = end; save();
    },
    async setRegisterClosed(rideId, closed) { db.rides.find((r) => r.id === rideId).register_closed = closed; save(); },
    /** Lock the register and record the distance actually ridden. */
    async finishRide(rideId, distance) {
      const r = db.rides.find((x) => x.id === rideId);
      if (distance != null && (distance < 0 || distance > 2000)) throw new Error('Distance must be between 0 and 2000 miles');
      if (r.ride_date > todayStr()) throw new Error('A ride can only be finished on the day or afterwards');
      r.register_closed = true;
      if (distance != null) r.distance_miles = distance;
      r.finished_at = new Date().toISOString(); r.reviewed_at = null; r.reviewed_by = null;
      save();
    },
    /** Head road captain or manager: mark a finished ride as looked at (or new again). */
    async markReviewed(rideId, reviewed = true) {
      if (!isRev()) throw new Error("You don't have permission to do that.");
      const r = db.rides.find((x) => x.id === rideId);
      r.reviewed_at = reviewed ? new Date().toISOString() : null; r.reviewed_by = reviewed ? ME : null; save();
    },
    async addIncident(rideId, { kind, people, description }) {
      if (!String(description || '').trim()) throw new Error('Say what happened');
      db.incidents.push({ id: uuid(), ride_id: rideId, kind: kind || 'other', people: people || '', description: String(description).trim(), reported_by: ME, created_at: new Date().toISOString() });
      save();
    },
    async deleteIncident(id) {
      const inc = db.incidents.find((i) => i.id === id);
      const closed = db.rides.find((r) => r.id === inc?.ride_id)?.register_closed;
      if (!(isMgr() || (staffNow() && !closed))) throw new Error("You don't have permission to do that.");
      db.incidents = db.incidents.filter((i) => i.id !== id); save();
    },

    async myStats() {
      const year = String(new Date().getFullYear());
      const attended = db.checkins.filter((c) => c.rider_id === ME && c.role === 'rider')
        .filter((c) => db.rides.find((r) => r.id === c.ride_id)?.ride_date.startsWith(year)).length;
      return { attended };
    },

    // ------------------------------------------------------------ manager: reports
    /** Every person on every ride between two dates (inclusive), one row each. */
    async listAttendance(from, to) {
      const rides = db.rides.filter((r) => r.status !== 'draft' && r.ride_date >= from && r.ride_date <= to);
      const out = [];
      for (const r of rides) {
        const going = new Set(goingOf(r.id).map((s) => s.rider_id));
        for (const c of db.checkins.filter((x) => x.ride_id === r.id)) {
          const parent = c.role === 'pillion' ? db.checkins.find((x) => x.id === c.parent_id) : c;
          const m = c.rider_id ? member(c.rider_id) : null;
          const dm = c.member_number ? db.directory.find((x) => x.member_number === c.member_number) : null;
          out.push({
            ride_id: r.id, ride_date: r.ride_date, ride_title: r.title, ride_distance: r.distance_miles ?? null, name: c.display_name, role: c.role,
            member_id: c.rider_id || null, member_number: c.member_number || m?.member_number || '',
            bike_label: parent?.bike_label || '', odo_start: parent?.odo_start ?? null, odo_end: parent?.odo_end ?? null,
            hog_number: m?.hog_number || dm?.hog_number || '', hog_expiry: m?.hog_expiry || dm?.hog_expiry || '',
            rides_with: c.role === 'pillion' ? parent?.display_name || '' : '',
            pre_registered: c.role === 'rider' && !!c.rider_id && going.has(c.rider_id),
          });
        }
      }
      return out.sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.ride_title.localeCompare(b.ride_title) || a.name.localeCompare(b.name));
    },
    async rideSummaries(from, to) {
      if (!isRev()) throw new Error("You don't have permission to do that.");
      return db.rides.filter((r) => r.status !== 'draft' && r.ride_date >= from && r.ride_date <= to)
        .sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.title.localeCompare(b.title)).map(summarise);
    },
    async listIncidents(from, to) {
      if (!isRev()) throw new Error("You don't have permission to do that.");
      return db.incidents.map((i) => ({ ...i, ride: db.rides.find((r) => r.id === i.ride_id), reported_by_name: nameOf(i.reported_by) }))
        .filter((i) => i.ride && i.ride.ride_date >= from && i.ride.ride_date <= to)
        .map((i) => ({ id: i.id, ride_id: i.ride_id, ride_date: i.ride.ride_date, ride_title: i.ride.title, kind: i.kind, people: i.people, description: i.description, reported_by_name: i.reported_by_name, created_at: i.created_at }))
        .sort((a, b) => a.ride_date.localeCompare(b.ride_date));
    },
    /** For the 4-monthly round: every bike with its newest reading, and whether it falls inside [from, to]. */
    async odometerReport(from, to) {
      if (!isMgr()) throw new Error("You don't have permission to do that.");
      const latest = latestReadings(db.readings);
      const rows = [];
      const noBike = [];
      for (const m of db.members.filter((x) => x.approved && x.member_number)) {
        const bs = db.bikes.filter((b) => b.owner_id === m.id);
        if (!bs.length) noBike.push({ name: m.full_name, member_number: m.member_number });
        for (const b of bs) {
          const r = latest.get(b.id) || null;
          rows.push({
            member_name: m.full_name, member_number: m.member_number, hog_number: m.hog_number, bike: b.make_model, reg: b.reg,
            reading: r?.reading ?? null, read_on: r?.read_on || '', status: !r ? 'none' : r.read_on >= from && r.read_on <= to ? 'done' : 'due',
          });
        }
      }
      const noLogin = db.directory.filter((x) => !db.members.some((m) => m.member_number === x.member_number && m.approved))
        .map((x) => ({ name: x.full_name, member_number: x.member_number }));
      rows.sort((a, b) => a.member_name.localeCompare(b.member_name, 'en-GB') || a.reg.localeCompare(b.reg));
      return { rows, noBike, noLogin };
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
      setLevel(level) {
        const m = me();
        Object.assign(m, levelToRole(level));
        save();
      },
      reset() { db = seed(); save(); },
    },
  };
  return store;
}
