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
      const [profile, priv, emerg, mem] = await Promise.all([
        sb.from('profiles').select('id, full_name, road_name, role, approved').eq('id', id).maybeSingle(),
        sb.from('member_private').select('phone, passenger_name, passenger_phone').eq('id', id).maybeSingle(),
        sb.from('member_emergency').select('emergency_name, emergency_phone').eq('id', id).maybeSingle(),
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
        emergency_name: e.emergency_name || '', emergency_phone: e.emergency_phone || '',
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
        id, emergency_name: orNull(f.emergency_name), emergency_phone: orNull(f.emergency_phone),
      }));
    },
    /** Link this account to the club's member list. Answers true or false and nothing else. */
    async claimMembership(number) {
      return ok(await sb.rpc('claim_membership', { p_number: String(number || '').trim() })) === true;
    },

    // ---------------------------------------------------------------- rides
    /** Upcoming rides for anyone, signed in or not. No member data. */
    async listPublicRides() { return ok(await sb.rpc('public_rides')); },
    async listRides() {
      const id = uid();
      const rides = ok(await sb.from('rides').select('*')
        .gte('ride_date', addDays(todayStr(), -120)).order('ride_date').order('meet_time'));
      if (!rides.length) return [];
      const [signups, captains] = await Promise.all([
        sb.from('signups').select('ride_id, rider_id, bike_id, pillion_name').in('ride_id', rides.map((r) => r.id)).then(ok),
        profilesById(unique(rides.map((r) => r.captain_id))),
      ]);
      return rides.map((r) => {
        const going = signups.filter((s) => s.ride_id === r.id);
        const mine = going.find((s) => s.rider_id === id);
        return {
          ...r,
          captain_name: captains[r.captain_id]?.full_name || '',
          going_count: going.length,
          my_signup: mine ? { bike_id: mine.bike_id, pillion_name: mine.pillion_name || '' } : null,
        };
      });
    },
    async getRide(rideId) {
      const id = uid();
      const ride = ok(await sb.from('rides').select('*').eq('id', rideId).maybeSingle());
      if (!ride) return null;
      const signups = ok(await sb.from('signups').select('rider_id, bike_id, pillion_name').eq('ride_id', rideId));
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
          going_count: signups.length, my_signup: mine ? { bike_id: mine.bike_id, pillion_name: mine.pillion_name || '' } : null,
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
    async signUp(rideId, bikeId, pillionName) {
      const { error } = await sb.from('signups').insert({
        ride_id: rideId, rider_id: uid(), bike_id: bikeId || null, pillion_name: orNull(pillionName),
      });
      if (error && error.code !== '23505') throw friendly(error); // already signed up is fine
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
        sb.from('signups').select('rider_id, bike_id, pillion_name').eq('ride_id', rideId).then(ok),
        sb.from('checkins').select('id, rider_id, member_number, role, parent_id, display_name, bike_label, odo_start, odo_end').eq('ride_id', rideId).then(ok),
      ]);
      const dirInfo = checkins.some((c) => c.member_number) ? ok(await sb.rpc('register_directory_info', { p_ride: rideId })) : [];
      const riderIds = unique([...signups.map((s) => s.rider_id), ...checkins.map((c) => c.rider_id)]);
      const bikeIds = unique(signups.map((s) => s.bike_id));
      const [profiles, privates, memberships, bikes] = await Promise.all([
        riderIds.length ? sb.from('profiles').select('id, full_name, road_name').in('id', riderIds).then(ok) : [],
        riderIds.length ? sb.from('member_private').select('id, phone, passenger_name').in('id', riderIds).then(ok) : [],
        riderIds.length ? sb.from('memberships').select('id, hog_number, hog_expiry').in('id', riderIds).then(ok) : [],
        bikeIds.length ? sb.from('bikes').select('id, make_model, reg').in('id', bikeIds).then(ok) : [],
      ]);
      // road captains get name, mobile and HOG details only. Emergency contacts are not requested here.
      const people = {};
      [...profiles, ...privates, ...memberships].forEach((p) => { people[p.id] = { ...people[p.id], ...p }; });
      dirInfo.forEach((d) => { people['n:' + d.member_number] = { phone: d.mobile, hog_number: d.hog_number, hog_expiry: d.hog_expiry }; });
      const bikeById = Object.fromEntries(bikes.map((b) => [b.id, b]));
      const rows = buildRegister({
        signups: signups.map((s) => ({ rider_id: s.rider_id, bike_label: bikeLabel(bikeById[s.bike_id]), pillion_name: s.pillion_name || '' })),
        checkins, people,
      });
      return { ride, closed: ride.register_closed, rows, counts: registerCounts(rows) };
    },
    /** Road crew: find people on the imported member list (name, number and HOG details only). */
    async searchDirectory(q) {
      const text = String(q || '').trim();
      if (text.length < 2) return [];
      return ok(await sb.rpc('search_directory', { p_q: text }));
    },
    async checkIn(rideId, { riderId, memberNumber, name, bikeLabel: label, pillion }) {
      if (memberNumber) {
        ok(await sb.rpc('checkin_from_directory', { p_ride: rideId, p_number: memberNumber, p_bike: orNull(label), p_pillion: orNull(pillion) }));
        return;
      }
      const { data, error } = await sb.from('checkins').insert({
        ride_id: rideId, rider_id: riderId || null, display_name: name, bike_label: orNull(label),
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
    /** Add, change or (with an empty name) remove the pillion on a rider's check-in. */
    async setPillion(checkinId, name) {
      const parent = ok(await sb.from('checkins').select('ride_id, bike_label').eq('id', checkinId).single());
      ok(await sb.from('checkins').delete().eq('parent_id', checkinId));
      const n = String(name || '').trim();
      if (n) {
        ok(await sb.from('checkins').insert({
          ride_id: parent.ride_id, role: 'pillion', parent_id: checkinId, display_name: n, bike_label: parent.bike_label,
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

    /** Every person on every ride between two dates (inclusive), one row each. Pages through the results. */
    async listAttendance(from, to) {
      const rides = ok(await sb.from('rides').select('id, title, ride_date')
        .gte('ride_date', from).lte('ride_date', to).neq('status', 'draft').order('ride_date'));
      if (!rides.length) return [];
      const rideById = Object.fromEntries(rides.map((r) => [r.id, r]));
      const rows = [];
      for (let i = 0; i < rides.length; i += 40) {
        const ids = rides.slice(i, i + 40).map((r) => r.id);
        for (let from0 = 0; ; from0 += 1000) {
          const page = ok(await sb.from('checkins')
            .select('id, ride_id, rider_id, member_number, role, parent_id, display_name, bike_label, odo_start, odo_end')
            .in('ride_id', ids).order('id').range(from0, from0 + 999));
          rows.push(...page);
          if (page.length < 1000) break;
        }
      }
      const memberIds = unique(rows.map((c) => c.rider_id));
      const ms = memberIds.length
        ? ok(await sb.from('memberships').select('id, member_number, hog_number, hog_expiry').in('id', memberIds))
        : [];
      const memb = Object.fromEntries(ms.map((m) => [m.id, m]));
      // people checked in by member number (no app account): their HOG details come from the member list (manager only)
      const numbers = unique(rows.filter((c) => c.member_number && !(c.rider_id && memb[c.rider_id])).map((c) => c.member_number));
      const dir = numbers.length
        ? Object.fromEntries(ok(await sb.from('member_directory').select('member_number, hog_number, hog_expiry').in('member_number', numbers)).map((d) => [d.member_number, d]))
        : {};
      const byId = Object.fromEntries(rows.map((c) => [c.id, c]));
      return rows.map((c) => {
        const parent = c.role === 'pillion' ? byId[c.parent_id] : c;
        const m = (c.rider_id && memb[c.rider_id]) || dir[c.member_number] || {};
        const r = rideById[c.ride_id];
        return {
          ride_id: c.ride_id, ride_date: r.ride_date, ride_title: r.title, name: c.display_name, role: c.role,
          member_id: c.rider_id || null, member_number: c.member_number || m.member_number || '',
          bike_label: parent?.bike_label || '', odo_start: parent?.odo_start ?? null, odo_end: parent?.odo_end ?? null,
          hog_number: m.hog_number || '', hog_expiry: m.hog_expiry || '',
          rides_with: c.role === 'pillion' ? parent?.display_name || '' : '',
        };
      }).sort((a, b) => a.ride_date.localeCompare(b.ride_date) || a.ride_title.localeCompare(b.ride_title) || a.name.localeCompare(b.name, 'en-GB'));
    },
    async importDirectory(members) {
      const out = ok(await sb.rpc('import_directory', { p_rows: members }));
      return { added: out.added || 0, updated: out.updated || 0, skipped: out.skipped || 0 };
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
