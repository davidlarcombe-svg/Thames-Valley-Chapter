// The real data store, backed by Supabase (Postgres + sign-in).
// Takes an already-created Supabase client so it can be tested without a browser.
import { todayStr, addDays, bikeLabel, buildRegister, registerCounts, orNull } from './shared.js';

const unique = (arr) => [...new Set(arr.filter(Boolean))];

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

export function createSupabaseStore(sb) {
  let session = null;
  const listeners = new Set();
  const uid = () => {
    if (!session?.user?.id) throw new Error('You are signed out. Please sign in again.');
    return session.user.id;
  };

  async function profilesById(ids) {
    if (!ids.length) return {};
    const rows = ok(await sb.from('profiles').select('id, full_name, road_name').in('id', ids));
    return Object.fromEntries(rows.map((p) => [p.id, p]));
  }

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
      const [profile, priv] = await Promise.all([
        sb.from('profiles').select('id, full_name, road_name, role, approved').eq('id', id).maybeSingle(),
        sb.from('member_private').select('phone, emergency_name, emergency_phone').eq('id', id).maybeSingle(),
      ]);
      const p = ok(profile);
      if (!p) throw new Error("Your profile isn't set up yet. Please sign out and sign in again.");
      const x = priv.error ? {} : priv.data || {}; // not readable until approved
      return {
        ...p, email: session.user.email,
        phone: x.phone || '', emergency_name: x.emergency_name || '', emergency_phone: x.emergency_phone || '',
      };
    },
    async updateMe(f) {
      const id = uid();
      ok(await sb.from('profiles').update({ full_name: String(f.full_name || '').trim(), road_name: orNull(f.road_name) }).eq('id', id));
      ok(await sb.from('member_private').upsert({
        id, phone: orNull(f.phone), emergency_name: orNull(f.emergency_name), emergency_phone: orNull(f.emergency_phone),
      }));
    },

    // ---------------------------------------------------------------- rides
    async listRides() {
      const id = uid();
      const rides = ok(await sb.from('rides').select('*')
        .gte('ride_date', addDays(todayStr(), -120)).order('ride_date').order('meet_time'));
      if (!rides.length) return [];
      const [signups, captains] = await Promise.all([
        sb.from('signups').select('ride_id, rider_id, bike_id').in('ride_id', rides.map((r) => r.id)).then(ok),
        profilesById(unique(rides.map((r) => r.captain_id))),
      ]);
      return rides.map((r) => {
        const going = signups.filter((s) => s.ride_id === r.id);
        const mine = going.find((s) => s.rider_id === id);
        return {
          ...r,
          captain_name: captains[r.captain_id]?.full_name || '',
          going_count: going.length,
          my_signup: mine ? { bike_id: mine.bike_id } : null,
        };
      });
    },
    async getRide(rideId) {
      const id = uid();
      const ride = ok(await sb.from('rides').select('*').eq('id', rideId).maybeSingle());
      if (!ride) return null;
      const signups = ok(await sb.from('signups').select('rider_id, bike_id').eq('ride_id', rideId));
      const people = await profilesById(unique([...signups.map((s) => s.rider_id), ride.captain_id]));
      const mine = signups.find((s) => s.rider_id === id);
      const going = signups.map((s) => ({
        rider_id: s.rider_id,
        name: people[s.rider_id]?.full_name || 'Member',
        road_name: people[s.rider_id]?.road_name || '',
        is_me: s.rider_id === id,
      })).sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
      return {
        ride: {
          ...ride, captain_name: people[ride.captain_id]?.full_name || '',
          going_count: signups.length, my_signup: mine ? { bike_id: mine.bike_id } : null,
        },
        going,
      };
    },
    async saveRide(f, rideId) {
      const row = {
        title: f.title, ride_date: f.ride_date, meet_place: f.meet_place, meet_time: f.meet_time,
        meet_detail: orNull(f.meet_detail), end_place: f.end_place, end_time: orNull(f.end_time),
        end_detail: orNull(f.end_detail), notes: orNull(f.notes), captain_id: orNull(f.captain_id), status: f.status,
      };
      const q = rideId ? sb.from('rides').update(row).eq('id', rideId) : sb.from('rides').insert(row);
      return ok(await q.select().single());
    },
    async setRideStatus(rideId, status) {
      ok(await sb.from('rides').update({ status }).eq('id', rideId));
    },

    // ---------------------------------------------------------------- bikes
    async listBikes() {
      return ok(await sb.from('bikes').select('*').eq('owner_id', uid()).order('created_at'));
    },
    async saveBike(f, bikeId) {
      const row = { make_model: f.make_model, year: f.year ? Number(f.year) : null, colour: orNull(f.colour), reg: f.reg };
      if (bikeId) ok(await sb.from('bikes').update(row).eq('id', bikeId));
      else ok(await sb.from('bikes').insert({ ...row, owner_id: uid() }));
    },
    async deleteBike(bikeId) { ok(await sb.from('bikes').delete().eq('id', bikeId)); },
    async setDefaultBike(bikeId) { ok(await sb.rpc('set_default_bike', { p_bike: bikeId })); },

    // ---------------------------------------------------------------- sign-ups
    async signUp(rideId, bikeId) {
      const { error } = await sb.from('signups').insert({ ride_id: rideId, rider_id: uid(), bike_id: bikeId || null });
      if (error && error.code !== '23505') throw friendly(error); // already signed up is fine
    },
    async setSignupBike(rideId, bikeId) {
      ok(await sb.from('signups').update({ bike_id: bikeId || null }).eq('ride_id', rideId).eq('rider_id', uid()));
    },
    async withdraw(rideId) {
      ok(await sb.from('signups').delete().eq('ride_id', rideId).eq('rider_id', uid()));
    },

    // ---------------------------------------------------------------- members
    async listMembers() {
      return ok(await sb.from('profiles').select('id, full_name, road_name, role, approved').order('full_name'));
    },
    async setRole(memberId, role) { ok(await sb.from('profiles').update({ role }).eq('id', memberId)); },
    async approveMember(memberId) { ok(await sb.from('profiles').update({ approved: true }).eq('id', memberId)); },
    async listMemberBikes(memberId) {
      return ok(await sb.from('bikes').select('id, make_model, reg').eq('owner_id', memberId).order('created_at'));
    },

    // ---------------------------------------------------------------- check-in
    async getRegister(rideId) {
      const ride = ok(await sb.from('rides').select('*').eq('id', rideId).maybeSingle());
      if (!ride) return null;
      const [signups, checkins] = await Promise.all([
        sb.from('signups').select('rider_id, bike_id').eq('ride_id', rideId).then(ok),
        sb.from('checkins').select('id, rider_id, display_name, bike_label').eq('ride_id', rideId).then(ok),
      ]);
      const riderIds = unique([...signups.map((s) => s.rider_id), ...checkins.map((c) => c.rider_id)]);
      const bikeIds = unique(signups.map((s) => s.bike_id));
      const [profiles, privates, bikes] = await Promise.all([
        riderIds.length ? sb.from('profiles').select('id, full_name, road_name').in('id', riderIds).then(ok) : [],
        riderIds.length ? sb.from('member_private').select('id, phone, emergency_name, emergency_phone').in('id', riderIds).then(ok) : [],
        bikeIds.length ? sb.from('bikes').select('id, make_model, reg').in('id', bikeIds).then(ok) : [],
      ]);
      const people = {};
      profiles.forEach((p) => { people[p.id] = { ...p }; });
      privates.forEach((p) => { people[p.id] = { ...people[p.id], ...p }; });
      const bikeById = Object.fromEntries(bikes.map((b) => [b.id, b]));
      const rows = buildRegister({
        signups: signups.map((s) => ({ rider_id: s.rider_id, bike_label: bikeLabel(bikeById[s.bike_id]) })),
        checkins, people,
      });
      return { ride, closed: ride.register_closed, rows, counts: registerCounts(rows) };
    },
    async checkIn(rideId, { riderId, name, bikeLabel: label }) {
      const { error } = await sb.from('checkins').insert({
        ride_id: rideId, rider_id: riderId || null, display_name: name, bike_label: orNull(label),
      });
      if (error && error.code !== '23505') throw friendly(error); // already checked in is fine
    },
    async undoCheckIn(checkinId) { ok(await sb.from('checkins').delete().eq('id', checkinId)); },
    async setRegisterClosed(rideId, closed) {
      ok(await sb.rpc('set_register_closed', { p_ride: rideId, p_closed: closed }));
    },

    async myStats() {
      const mine = ok(await sb.from('checkins').select('ride_id').eq('rider_id', uid()));
      if (!mine.length) return { attended: 0 };
      const year = `${new Date().getFullYear()}-01-01`;
      const rides = ok(await sb.from('rides').select('id').in('id', mine.map((m) => m.ride_id)).gte('ride_date', year));
      return { attended: rides.length };
    },
  };
  return store;
}
