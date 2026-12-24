// The real data store, backed by Supabase (Postgres + sign-in + private photo storage).
// Takes an already-created Supabase client so it can be tested without a browser.
import { todayStr, addDays, bikeLabel, buildRegister, registerCounts, latestReadings } from './shared.js';

const unique = (arr) => [...new Set(arr.filter(Boolean))];
const orNull = (v) => {
  const t = String(v ?? '').trim();
  return t === '' ? null : t;
};
const PAGE = 1000; // Supabase returns at most 1000 rows per request, so long lists are read in pages
const CHUNK = 40;  // how many ids go into one "in (...)" filter

function friendly(error) {
  const msg = String(error?.message || error || 'Something went wrong');
  let text = msg;
  if (/row-level security|permission denied/i.test(msg)) text = "You don't have permission to do that.";
  else if (error?.code === '23505') text = 'That already exists.';
  else if (/invalid.*(token|otp)|expired/i.test(msg)) text = 'That code is wrong or has expired. Please request a new one.';
  else if (/rate limit|too many/i.test(msg)) text = 'Too many attempts. Please wait a minute and try again.';
  else if (/Failed to fetch|NetworkError|network/i.test(msg)) text = "Can't reach the server. Check your connection and try again.";
  const err = new Error(text);
  err.code = error?.code;
  err.original = msg;
  return err;
}
/** Unwraps a Supabase { data, error } result or throws a readable error. */
function ok(res) {
  if (res.error) throw friendly(res.error);
  return res.data;
}
/** Reads every row of a query, one page at a time. `make` builds a fresh query each time. */
async function allRows(make) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const page = ok(await make().range(from, from + PAGE - 1));
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}
/** Runs `make(idChunk)` for slices of a long id list and joins the results. */
async function inChunks(ids, make) {
  const out = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await make(ids.slice(i, i + CHUNK))));
  return out;
}

const AUDIENCE_LABEL = { everyone: 'everyone', captains: 'road captains', committee: 'the committee', individuals: 'chosen members', member: 'one member' };
export function createSupabaseStore(sb) {
  let session = null;
  const listeners = new Set();
  const uid = () => {
    if (!session?.user?.id) throw new Error('You are signed out. Please sign in again.');
    return session.user.id;
  };

  async function profilesById(ids) {
    if (!ids.length) return {};
    const rows = await inChunks(ids, async (c) => ok(await sb.from('profiles').select('id, full_name, road_name').in('id', c)));
    return Object.fromEntries(rows.map((p) => [p.id, p]));
  }
  const photoBucket = () => sb.storage.from('bike-photos');

  const store = {
    mode: 'supabase',

    // ---------------------------------------------------------------- sign-in
    async init() {
      const { data } = await sb.auth.getSession();
      session = data.session;
      sb.auth.onAuthStateChange((_event, s) => {
        session = s;
        listeners.forEach((cb) => cb(s));
      });
      return session;
    },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async getSession() { return session; },
    async sendCode(email, fullName) {
      const options = { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname };
      if (fullName) options.data = { full_name: fullName };
      ok(await sb.auth.signInWithOtp({ email, options }));
    },
    async verifyCode(email, token) {
      const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw friendly(error);
      session = data.session;
      listeners.forEach((cb) => cb(session));
    },
    async signOut() { await sb.auth.signOut(); },

    // ---------------------------------------------------------------- me
    async getMe() {
      const id = uid();
      const [profile, priv, emerg, mem] = await Promise.all([
        sb.from('profiles').select('id, full_name, road_name, role, committee, approved').eq('id', id).maybeSingle(),
        sb.from('member_private').select('phone, passenger_name, passenger_phone').eq('id', id).maybeSingle(),
        sb.from('member_emergency').select('emergency_name, emergency_relationship, emergency_phone').eq('id', id).maybeSingle(),
        sb.from('memberships').select('member_number, hog_number, hog_expiry').eq('id', id).maybeSingle(),
      ]);
      const p = ok(profile);
      if (!p) throw new Error("Your profile isn't set up yet. Please sign out and sign in again.");
      // these can't be read until the account is approved, so errors here just mean "empty"
      const x = priv.error ? {} : priv.data || {};
      const e = emerg.error ? {} : emerg.data || {};
      const m = mem.error ? {} : mem.data || {};
      return {
        ...p, email: session.user.email,
        phone: x.phone || '', passenger_name: x.passenger_name || '', passenger_phone: x.passenger_phone || '',
        emergency_name: e.emergency_name || '', emergency_relationship: e.emergency_relationship || '', emergency_phone: e.emergency_phone || '',
        member_number: m.member_number || '', hog_number: m.hog_number || '', hog_expiry: m.hog_expiry || '',
      };
    },
    async updateMe(f) {
      const id = uid();
      ok(await sb.from('profiles').update({ full_name: String(f.full_name || '').trim(), road_name: orNull(f.road_name) }).eq('id', id));
      ok(await sb.from('member_private').upsert({
        id, phone: orNull(f.phone), passenger_name: orNull(f.passenger_name), passenger_phone: orNull(f.passenger_phone),
      }));
      ok(await sb.from('member_emergency').upsert({
        id, emergency_name: orNull(f.emergency_name), emergency_relationship: orNull(f.emergency_relationship), emergency_phone: orNull(f.emergency_phone),
      }));
    },
    /** Link this account to the club's member list (member number or HOG number, plus the email). Answers true or false and nothing else. */
    async claimMembership(number) {
      return ok(await sb.rpc('claim_membership', { p_number: String(number || '').trim() })) === true;
    },

    // ---------------------------------------------------------------- rides
    /** Upcoming rides for anyone, signed in or not. No member data. */
    async listPublicRides() { return ok(await sb.rpc('public_rides')); },
    async listNews() { return ok(await sb.rpc('public_news')); },
    async emailCounts() { return (ok(await sb.rpc('email_audience_counts')) || [])[0] || { everyone: 0, captains: 0, committee: 0 }; },
    async emailMemberList() { return ok(await sb.rpc('email_member_list')); },
    async queueEmail({ audience, members = [], subject, body }) {
      return ok(await sb.rpc('queue_email', { p_audience: audience, p_members: audience === 'individuals' ? members : null, p_subject: subject, p_body: body }));
    },
    async cancelRide(rideId, reason, note) { return ok(await sb.rpc('cancel_ride', { p_ride: rideId, p_reason: reason, p_note: note || null })); },
    async listCommittee() {
      return ok(await sb.from('profiles').select('id, full_name').eq('committee', true).eq('approved', true).order('full_name'));
    },
    async listMeetingReplies() { return ok(await sb.from('committee_meeting_replies').select('meeting_id, member_id, attending')); },
    async setMeetingReply(meetingId, attending) {
      const uid = (await sb.auth.getUser()).data.user?.id;
      if (attending === null) ok(await sb.from('committee_meeting_replies').delete().eq('meeting_id', meetingId).eq('member_id', uid));
      else ok(await sb.from('committee_meeting_replies').upsert({ meeting_id: meetingId, member_id: uid, attending, replied_at: new Date().toISOString() }, { onConflict: 'meeting_id,member_id' }));
    },
    async listEmails() {
      const rows = ok(await sb.from('email_outbox').select('id, audience, member_number, subject, recipient_count, status, created_at, created_by').order('created_at', { ascending: false }).limit(50));
      const names = await profilesById(unique(rows.map((r) => r.created_by)));
      return rows.map((e) => ({ ...e, audience_label: AUDIENCE_LABEL[e.audience], created_by_name: names[e.created_by]?.full_name || '' }));
    },
    async listMeetings() { return ok(await sb.from('committee_meetings').select('*').order('meet_on').order('meet_time').limit(500)); },
    async saveMeeting(row, id) {
      const clean = { title: row.title, meet_on: row.meet_on, meet_time: row.meet_time || null, place: row.place, notes: row.notes || null };
      if (id) ok(await sb.from('committee_meetings').update(clean).eq('id', id));
      else ok(await sb.from('committee_meetings').insert(clean));
    },
    async deleteMeeting(id) { ok(await sb.from('committee_meetings').delete().eq('id', id)); },
    async saveNews(row, id) {
      const clean = { title: row.title, body: row.body, published_on: row.published_on };
      if (id) ok(await sb.from('news').update(clean).eq('id', id));
      else ok(await sb.from('news').insert(clean));
    },
    async deleteNews(id) { ok(await sb.from('news').delete().eq('id', id)); },
    async listRides() {
      const id = uid();
      const rides = await allRows(() => sb.from('rides').select('*')
        .gte('ride_date', addDays(todayStr(), -120)).order('ride_date').order('meet_time'));
      if (!rides.length) return [];
      const [counts, mine, captains] = await Promise.all([
        sb.rpc('ride_going_counts').then(ok),
        sb.from('signups').select('ride_id, bike_id, pillion_name, status').eq('rider_id', id).then(ok),
        profilesById(unique(rides.map((r) => r.captain_id))),
      ]);
      const going = Object.fromEntries(counts.map((c) => [c.ride_id, Number(c.going)]));
      const my = Object.fromEntries(mine.map((s) => [s.ride_id, s]));
      return rides.map((r) => ({
        ...r,
        captain_name: captains[r.captain_id]?.full_name || '',
        going_count: going[r.id] || 0,
        my_signup: my[r.id] ? { status: my[r.id].status, bike_id: my[r.id].bike_id, pillion_name: my[r.id].pillion_name || '' } : null,
      }));
    },
    async getRide(rideId) {
      const id = uid();
      const ride = ok(await sb.from('rides').select('*').eq('id', rideId).maybeSingle());
      if (!ride) return null;
      const signups = ok(await sb.from('signups').select('rider_id, bike_id, pillion_name, status').eq('ride_id', rideId));
      const going = signups.filter((s) => s.status === 'going');
      const people = await profilesById(unique([...going.map((s) => s.rider_id), ride.captain_id]));
      const mine = signups.find((s) => s.rider_id === id);
      return {
        ride: {
          ...ride, captain_name: people[ride.captain_id]?.full_name || '',
          going_count: going.length,
          my_signup: mine ? { status: mine.status, bike_id: mine.bike_id, pillion_name: mine.pillion_name || '' } : null,
        },
        going: going.map((s) => ({
          rider_id: s.rider_id, name: people[s.rider_id]?.full_name || 'Member', road_name: people[s.rider_id]?.road_name || '', is_me: s.rider_id === id,
        })).sort((a, b) => a.name.localeCompare(b.name, 'en-GB')),
      };
    },
    async saveRide(f, rideId) {
      const miles = f.distance_miles === '' || f.distance_miles == null ? null : Math.round(Number(f.distance_miles));
      const row = {
        title: f.title, ride_date: f.ride_date, meet_place: f.meet_place, meet_time: f.meet_time,
        meet_detail: orNull(f.meet_detail), end_place: f.end_place, end_time: orNull(f.end_time),
        end_detail: orNull(f.end_detail), notes: orNull(f.notes), captain_id: orNull(f.captain_id), status: f.status,
        distance_miles: Number.isFinite(miles) ? miles : null,
      };
      const q = rideId ? sb.from('rides').update(row).eq('id', rideId) : sb.from('rides').insert(row);
      return ok(await q.select().single());
    },
    /** Post many planned rides at once (the year-ahead calendar). Rides already on the same date with the same name are skipped. */
    async importRides(list) {
      if (!list.length) return { added: 0, skipped: 0 };
      const dates = list.map((r) => r.ride_date).sort();
      const existing = await allRows(() => sb.from('rides').select('title, ride_date').gte('ride_date', dates[0]).lte('ride_date', dates[dates.length - 1]).order('ride_date'));
      const have = new Set(existing.map((r) => `${r.ride_date}|${r.title.toLowerCase()}`));
      const fresh = list.filter((r) => !have.has(`${r.ride_date}|${r.title.toLowerCase()}`));
      for (let i = 0; i < fresh.length; i += 100) {
        ok(await sb.from('rides').insert(fresh.slice(i, i + 100).map((r) => ({
          title: r.title, ride_date: r.ride_date, meet_place: r.meet_place, meet_time: r.meet_time, meet_detail: orNull(r.meet_detail),
          end_place: r.end_place, end_time: orNull(r.end_time), end_detail: orNull(r.end_detail), notes: orNull(r.notes),
          distance_miles: r.distance_miles ?? null, status: 'published',
        }))));
      }
      return { added: fresh.length, skipped: list.length - fresh.length };
    },
    async setRideStatus(rideId, status) {
      ok(await sb.from('rides').update({ status }).eq('id', rideId));
    },

    // ---------------------------------------------------------------- bikes, photos, odometer
    async listBikes() {
      const id = uid();
      const [bikes, readings] = await Promise.all([
        sb.from('bikes').select('*').eq('owner_id', id).order('created_at').then(ok),
        allRows(() => sb.from('odometer_readings').select('id, bike_id, reading, read_on, created_at').eq('owner_id', id).order('read_on', { ascending: false })),
      ]);
      const latest = latestReadings(readings);
      const paths = bikes.map((b) => b.photo_path).filter(Boolean);
      const urls = {};
      if (paths.length) {
        const { data } = await photoBucket().createSignedUrls(paths, 3600);
        (data || []).forEach((x) => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
      }
      return bikes.map((b) => ({ ...b, photo_url: urls[b.photo_path] || '', last_reading: latest.get(b.id) || null }));
    },
    async saveBike(f, bikeId) {
      const row = { make_model: f.make_model, year: f.year ? Number(f.year) : null, colour: orNull(f.colour), reg: f.reg };
      const q = bikeId ? sb.from('bikes').update(row).eq('id', bikeId) : sb.from('bikes').insert({ ...row, owner_id: uid() });
      return ok(await q.select().single());
    },
    /** Saves a photo (already shrunk to a JPEG blob) into the member's private folder. */
    async setBikePhoto(bikeId, { blob }) {
      const path = `${uid()}/${bikeId}.jpg`;
      const up = await photoBucket().upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
      if (up.error) throw friendly(up.error);
      ok(await sb.from('bikes').update({ photo_path: path }).eq('id', bikeId));
    },
    async removeBikePhoto(bikeId) {
      const b = ok(await sb.from('bikes').select('photo_path').eq('id', bikeId).maybeSingle());
      if (b?.photo_path) await photoBucket().remove([b.photo_path]);
      ok(await sb.from('bikes').update({ photo_path: null }).eq('id', bikeId));
    },
    async deleteBike(bikeId) {
      const b = ok(await sb.from('bikes').select('photo_path').eq('id', bikeId).maybeSingle());
      if (b?.photo_path) await photoBucket().remove([b.photo_path]);
      ok(await sb.from('bikes').delete().eq('id', bikeId));
    },
    async setDefaultBike(bikeId) { ok(await sb.rpc('set_default_bike', { p_bike: bikeId })); },
    async listReadings(bikeId) {
      return ok(await sb.from('odometer_readings').select('id, reading, read_on').eq('bike_id', bikeId)
        .order('read_on', { ascending: false }).order('created_at', { ascending: false }));
    },
    async addReading(bikeId, reading, readOn) {
      ok(await sb.from('odometer_readings').insert({ bike_id: bikeId, owner_id: uid(), reading, read_on: readOn }));
    },
    async deleteReading(readingId) { ok(await sb.from('odometer_readings').delete().eq('id', readingId)); },

    // ---------------------------------------------------------------- attending
    async signUp(rideId, bikeId, pillionName) {
      ok(await sb.from('signups').upsert({
        ride_id: rideId, rider_id: uid(), bike_id: bikeId || null, pillion_name: orNull(pillionName), status: 'going',
      }, { onConflict: 'ride_id,rider_id' }));
    },
    async declineRide(rideId) {
      ok(await sb.from('signups').upsert({
        ride_id: rideId, rider_id: uid(), bike_id: null, pillion_name: null, status: 'not_going',
      }, { onConflict: 'ride_id,rider_id' }));
    },
    async setSignupBike(rideId, bikeId) {
      ok(await sb.from('signups').update({ bike_id: bikeId || null }).eq('ride_id', rideId).eq('rider_id', uid()));
    },
    async setSignupPillion(rideId, name) {
      ok(await sb.from('signups').update({ pillion_name: orNull(name) }).eq('ride_id', rideId).eq('rider_id', uid()));
    },
    async withdraw(rideId) {
      ok(await sb.from('signups').delete().eq('ride_id', rideId).eq('rider_id', uid()));
    },

    // ---------------------------------------------------------------- members and levels
    async listMembers() {
      return allRows(() => sb.from('profiles').select('id, full_name, road_name, role, committee, approved').order('full_name'));
    },
    /** level: member | committee | captain | committee_captain | manager. The database enforces who may set what. */
    async setLevel(memberId, level) { ok(await sb.rpc('set_member_level', { p_member: memberId, p_level: level })); },
    async approveMember(memberId) { ok(await sb.from('profiles').update({ approved: true }).eq('id', memberId)); },
    async listMemberBikes(memberId) {
      return ok(await sb.from('bikes').select('id, make_model, reg').eq('owner_id', memberId).order('created_at'));
    },

    // ---------------------------------------------------------------- check-in
    async getRegister(rideId) {
      const ride = ok(await sb.from('rides').select('*').eq('id', rideId).maybeSingle());
      if (!ride) return null;
      const [signups, checkins, incidents] = await Promise.all([
        allRows(() => sb.from('signups').select('rider_id, bike_id, pillion_name').eq('ride_id', rideId).eq('status', 'going').order('rider_id')),
        allRows(() => sb.from('checkins').select('id, rider_id, member_number, role, parent_id, display_name, bike_label, odo_start, odo_end').eq('ride_id', rideId).order('id')),
        sb.from('ride_incidents').select('id, kind, people, description, reported_by, created_at').eq('ride_id', rideId).order('created_at').then(ok),
      ]);
      // mobile, emergency contact, HOG and qualifications for the people who are actually here (road crew only)
      const contactRows = checkins.length ? ok(await sb.rpc('register_contacts', { p_ride: rideId })) : [];
      const contacts = Object.fromEntries(contactRows.map((c) => [c.checkin_id, c]));
      const riderIds = unique([...signups.map((s) => s.rider_id), ...checkins.map((c) => c.rider_id)]);
      const bikeIds = unique(signups.map((s) => s.bike_id));
      const [profiles, privates, memberships, bikes, reporters] = await Promise.all([
        inChunks(riderIds, async (c) => ok(await sb.from('profiles').select('id, full_name, road_name').in('id', c))),
        inChunks(riderIds, async (c) => ok(await sb.from('member_private').select('id, phone, passenger_name').in('id', c))),
        inChunks(riderIds, async (c) => ok(await sb.from('memberships').select('id, hog_number, hog_expiry').in('id', c))),
        inChunks(bikeIds, async (c) => ok(await sb.from('bikes').select('id, make_model, reg').in('id', c))),
        profilesById(unique(incidents.map((i) => i.reported_by))),
      ]);
      const people = {};
      [...profiles, ...privates, ...memberships].forEach((p) => { people[p.id] = { ...people[p.id], ...p }; });
      const bikeById = Object.fromEntries(bikes.map((b) => [b.id, b]));
      const rows = buildRegister({
        signups: signups.map((s) => ({ rider_id: s.rider_id, bike_label: bikeLabel(bikeById[s.bike_id]), pillion_name: s.pillion_name || '' })),
        checkins, people, contacts,
      });
      return {
        ride, closed: ride.register_closed, rows, counts: registerCounts(rows),
        incidents: incidents.map((i) => ({ ...i, reported_by_name: reporters[i.reported_by]?.full_name || '' })),
      };
    },
    /** Road crew: find people on the imported member list (name, number and HOG details only). */
    async searchDirectory(q) {
      const text = String(q || '').trim();
      if (text.length < 2) return [];
      return ok(await sb.rpc('search_directory', { p_q: text }));
    },
    async checkIn(rideId, { riderId, memberNumber, name, bikeLabel: label, pillion, phone, emergencyName, emergencyPhone }) {
      if (memberNumber) {
        ok(await sb.rpc('checkin_from_directory', { p_ride: rideId, p_number: memberNumber, p_bike: orNull(label), p_pillion: orNull(pillion) }));
        return;
      }
      const { data, error } = await sb.from('checkins').insert({
        ride_id: rideId, rider_id: riderId || null, display_name: name, bike_label: orNull(label),
        phone: orNull(phone), emergency_name: orNull(emergencyName), emergency_phone: orNull(emergencyPhone),
      }).select('id').single();
      if (error) {
        if (error.code === '23505') return; // already checked in is fine
        throw friendly(error);
      }
      if (pillion) {
        ok(await sb.from('checkins').insert({
          ride_id: rideId, role: 'pillion', parent_id: data.id, display_name: pillion, bike_label: orNull(label),
        }));
      }
    },
    async undoCheckIn(checkinId) { ok(await sb.from('checkins').delete().eq('id', checkinId)); }, // a pillion goes with the rider
    /** Add, change or (with an empty name) remove the pillion. `p` is a name, or { name, phone, emergencyName, emergencyPhone }. */
    async setPillion(checkinId, p) {
      const info = typeof p === 'string' ? { name: p } : (p || {});
      const parent = ok(await sb.from('checkins').select('ride_id, bike_label').eq('id', checkinId).single());
      ok(await sb.from('checkins').delete().eq('parent_id', checkinId));
      const n = String(info.name || '').trim();
      if (n) {
        ok(await sb.from('checkins').insert({
          ride_id: parent.ride_id, role: 'pillion', parent_id: checkinId, display_name: n, bike_label: parent.bike_label,
          phone: orNull(info.phone), emergency_name: orNull(info.emergencyName), emergency_phone: orNull(info.emergencyPhone),
        }));
      }
    },
    async setOdometer(checkinId, start, end) {
      if (start != null && end != null && end < start) throw new Error('The end reading is lower than the start reading.');
      ok(await sb.from('checkins').update({ odo_start: start, odo_end: end }).eq('id', checkinId));
    },
    async setRegisterClosed(rideId, closed) {
      ok(await sb.rpc('set_register_closed', { p_ride: rideId, p_closed: closed }));
    },
    /** Lock the register and record the distance actually ridden. */
    async finishRide(rideId, distance) {
      ok(await sb.rpc('finish_ride', { p_ride: rideId, p_distance: distance ?? null }));
    },
    async addIncident(rideId, { kind, people, description }) {
      ok(await sb.from('ride_incidents').insert({ ride_id: rideId, kind: kind || 'other', people: orNull(people), description: String(description || '').trim() }));
    },
    async deleteIncident(incidentId) { ok(await sb.from('ride_incidents').delete().eq('id', incidentId)); },

    async myStats() {
      const mine = await allRows(() => sb.from('checkins').select('id, ride_id').eq('rider_id', uid()).eq('role', 'rider').order('id'));
      if (!mine.length) return { attended: 0 };
      const year = `${new Date().getFullYear()}-01-01`;
      const rides = await inChunks(unique(mine.map((m) => m.ride_id)), async (c) => ok(await sb.from('rides').select('id').in('id', c).gte('ride_date', year)));
      return { attended: rides.length };
    },

    // ---------------------------------------------------------------- manager: reports
    /** Every person on every ride between two dates (inclusive), one row each. Pages through the results. */
    async listAttendance(from, to) {
      const rides = await allRows(() => sb.from('rides').select('id, title, ride_date, distance_miles')
        .gte('ride_date', from).lte('ride_date', to).neq('status', 'draft').order('ride_date').order('id'));
      if (!rides.length) return [];
      const rideById = Object.fromEntries(rides.map((r) => [r.id, r]));
      const ids = rides.map((r) => r.id);
      const rows = [];
      const going = new Set();
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        rows.push(...await allRows(() => sb.from('checkins')
          .select('id, ride_id, rider_id, member_number, role, parent_id, display_name, bike_label, odo_start, odo_end')
          .in('ride_id', chunk).order('id')));
        (await allRows(() => sb.from('signups').select('ride_id, rider_id').in('ride_id', chunk).eq('status', 'going').order('rider_id')))
          .forEach((s) => going.add(`${s.ride_id}|${s.rider_id}`));
      }
      const memberIds = unique(rows.map((c) => c.rider_id));
      const ms = await inChunks(memberIds, async (c) => ok(await sb.from('memberships').select('id, member_number, hog_number, hog_expiry').in('id', c)));
      const memb = Object.fromEntries(ms.map((m) => [m.id, m]));
      // people checked in by member number (no app account): their HOG details come from the member list (manager only)
      const numbers = unique(rows.filter((c) => c.member_number && !(c.rider_id && memb[c.rider_id])).map((c) => c.member_number));
      const dirRows = await inChunks(numbers, async (c) => ok(await sb.rpc('directory_hog', { p_numbers: c })));
      const dir = Object.fromEntries(dirRows.map((d) => [d.member_number, d]));
      const byId = Object.fromEntries(rows.map((c) => [c.id, c]));
      return rows.map((c) => {
        const parent = c.role === 'pillion' ? byId[c.parent_id] : c;
        const m = (c.rider_id && memb[c.rider_id]) || dir[c.member_number] || {};
        const r = rideById[c.ride_id];
        return {
          ride_id: c.ride_id, ride_date: r.ride_date, ride_title: r.title, ride_distance: r.distance_miles ?? null, name: c.display_name, role: c.role,
          member_id: c.rider_id || null, member_number: c.member_number || m.member_number || '',
          bike_label: parent?.bike_label || '', odo_start: parent?.odo_start ?? null, odo_end: parent?.odo_end ?? null,
          hog_number: m.hog_number || '', hog_expiry: m.hog_expiry || '',
          rides_with: c.role === 'pillion' ? parent?.display_name || '' : '',
          pre_registered: c.role === 'rider' && !!c.rider_id && going.has(`${c.ride_id}|${c.rider_id}`),
        };
      }).sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.ride_title.localeCompare(b.ride_title) || a.name.localeCompare(b.name, 'en-GB'));
    },
    async markReviewed(rideId, reviewed = true) {
      ok(await sb.rpc('mark_ride_reviewed', { p_ride: rideId, p_reviewed: reviewed }));
    },
    async rideSummaries(from, to) {
      return ok(await sb.rpc('ride_summaries', { p_from: from, p_to: to })).map((r) => ({ ...r, rider_miles: Number(r.rider_miles) }));
    },
    async listIncidents(from, to) {
      const rides = await allRows(() => sb.from('rides').select('id, title, ride_date').gte('ride_date', from).lte('ride_date', to).neq('status', 'draft').order('ride_date').order('id'));
      if (!rides.length) return [];
      const rideById = Object.fromEntries(rides.map((r) => [r.id, r]));
      const list = await inChunks(rides.map((r) => r.id), async (c) => ok(await sb.from('ride_incidents')
        .select('id, ride_id, kind, people, description, reported_by, created_at').in('ride_id', c)));
      const names = await profilesById(unique(list.map((i) => i.reported_by)));
      return list.map((i) => ({
        id: i.id, ride_id: i.ride_id, ride_date: rideById[i.ride_id].ride_date, ride_title: rideById[i.ride_id].title,
        kind: i.kind, people: i.people || '', description: i.description, reported_by_name: names[i.reported_by]?.full_name || '', created_at: i.created_at,
      })).sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.created_at.localeCompare(b.created_at));
    },
    /** For the 4-monthly round: every bike with its newest reading, and whether it falls inside [from, to]. */
    async odometerReport(from, to) {
      const [profiles, memberships, bikes, readings, directory] = await Promise.all([
        allRows(() => sb.from('profiles').select('id, full_name').eq('approved', true).order('id')),
        allRows(() => sb.from('memberships').select('id, member_number, hog_number').order('id')),
        allRows(() => sb.from('bikes').select('id, owner_id, make_model, reg').order('id')),
        allRows(() => sb.from('odometer_readings').select('id, bike_id, reading, read_on, created_at').order('id')),
        allRows(() => sb.from('member_directory').select('member_number, full_name, claimed_by').order('member_number')),
      ]);
      const memb = Object.fromEntries(memberships.map((m) => [m.id, m]));
      const latest = latestReadings(readings);
      const rows = [];
      const noBike = [];
      for (const p of profiles) {
        const m = memb[p.id];
        const bs = bikes.filter((b) => b.owner_id === p.id);
        if (!m && !bs.length) continue;
        if (!bs.length) noBike.push({ name: p.full_name, member_number: m?.member_number || '' });
        for (const b of bs) {
          const r = latest.get(b.id) || null;
          rows.push({
            member_name: p.full_name, member_number: m?.member_number || '', hog_number: m?.hog_number || '', bike: b.make_model, reg: b.reg,
            reading: r?.reading ?? null, read_on: r?.read_on || '', status: !r ? 'none' : r.read_on >= from && r.read_on <= to ? 'done' : 'due',
          });
        }
      }
      const noLogin = directory.filter((d) => !d.claimed_by).map((d) => ({ name: d.full_name, member_number: d.member_number }));
      rows.sort((a, b) => a.member_name.localeCompare(b.member_name, 'en-GB') || a.reg.localeCompare(b.reg));
      return { rows, noBike, noLogin };
    },
    async importDirectory(members) {
      let added = 0; let updated = 0; let skipped = 0;
      for (let i = 0; i < members.length; i += 500) {
        const out = ok(await sb.rpc('import_directory', { p_rows: members.slice(i, i + 500) }));
        added += out.added || 0; updated += out.updated || 0; skipped += out.skipped || 0;
      }
      return { added, updated, skipped };
    },
  };
  return store;
}
