-- =============================================================================
-- Thames Valley Chapter ride app: database setup
--
-- Run this ONCE in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- It is safe to read top to bottom; everything is explained as it goes.
--
-- What it creates
--   profiles        one row per member (name, road name, role, approved yes/no)
--   member_private  mobile number + regular passenger (the member, road captains and the manager can see)
--   member_emergency  emergency contact (only the member and the manager can see)
--   member_directory  the club's member list, imported from Membermojo (manager only)
--   memberships     links a signed-up person to their directory record: member number, HOG number + expiry
--   bikes           each member's bikes and number plates (and a photo)
--   odometer_readings  dated odometer readings, per bike, entered by the member (the club's 4-monthly round)
--   ride_incidents  incidents reported by road captains on a ride
--   rides           the rides the club manager posts
--   signups         "I'm going" (one per member per ride, with the bike they are bringing)
--   checkins        the attendance record (riders AND pillions, with odometer readings), written by road captains
--
-- Who can do what is enforced HERE, in the database (row level security), so it
-- holds even if someone pokes at the website code.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '' check (char_length(full_name) <= 80),
  road_name  text check (char_length(road_name) <= 40),
  role       text not null default 'rider' check (role in ('rider', 'captain', 'head_captain', 'manager')),
  committee  boolean not null default false,   -- committee member (can be a road captain as well)
  approved   boolean not null default false,   -- the manager approves each new sign-up
  created_at timestamptz not null default now()
);

create table public.member_private (
  id              uuid primary key references public.profiles (id) on delete cascade,
  phone           text check (char_length(phone) <= 30),
  passenger_name  text check (char_length(passenger_name) <= 80),   -- regular pillion, if any
  passenger_phone text check (char_length(passenger_phone) <= 30)
);

-- Emergency contact: kept apart from the rest. Road captains only ever see it for people checked in to a ride
-- (see register_contacts below), never by browsing.
create table public.member_emergency (
  id              uuid primary key references public.profiles (id) on delete cascade,
  emergency_name  text check (char_length(emergency_name) <= 80),
  emergency_relationship text check (char_length(emergency_relationship) <= 40),
  emergency_phone text check (char_length(emergency_phone) <= 30)
);

-- The club's member list, imported from Membermojo by the manager. Nobody else can read it,
-- so nobody can look up who is a member. Signing up never searches this table: a person
-- proves who they are by entering their member number AND the email on their record.
create table public.member_directory (
  member_number text primary key check (char_length(member_number) between 1 and 30),
  full_name     text not null default '' check (char_length(full_name) <= 80),
  email         text not null default '' check (char_length(email) <= 200),
  mobile        text check (char_length(mobile) <= 30),
  hog_number    text check (char_length(hog_number) <= 30),
  hog_expiry    date,
  membership_type text check (char_length(membership_type) <= 60),
  member_status text check (char_length(member_status) <= 40),
  joined_on     date,
  expires_on    date,
  emergency_name         text check (char_length(emergency_name) <= 80),
  emergency_relationship text check (char_length(emergency_relationship) <= 40),
  emergency_phone        text check (char_length(emergency_phone) <= 30),
  advanced_rider text check (char_length(advanced_rider) <= 120),
  first_aid     text check (char_length(first_aid) <= 120),
  membermojo_id text check (char_length(membermojo_id) <= 30),
  claimed_by    uuid unique,
  imported_at   timestamptz not null default now(),
  constraint member_directory_claimed_by_fkey foreign key (claimed_by) references public.profiles (id) on delete set null
);
create index member_directory_email_idx on public.member_directory (lower(email));
create index member_directory_hog_idx on public.member_directory (upper(hog_number));

-- What the app shows on a rider's card. Filled in automatically; nobody edits it by hand.
create table public.memberships (
  id            uuid primary key references public.profiles (id) on delete cascade,
  member_number text not null,
  hog_number    text,
  hog_expiry    date
);

-- Records attempts to link a membership, so numbers cannot be guessed.
create table public.claim_attempts (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index claim_attempts_user_idx on public.claim_attempts (user_id, at);

create table public.bikes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  make_model text not null check (char_length(make_model) between 1 and 80),
  year       int  check (year between 1900 and 2100),
  colour     text check (char_length(colour) <= 40),
  reg        text not null check (char_length(reg) between 1 and 12),
  photo_path text check (char_length(photo_path) <= 200),   -- file in the private 'bike-photos' storage bucket
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index bikes_owner_idx on public.bikes (owner_id);
create unique index bikes_one_default_per_owner on public.bikes (owner_id) where is_default;

create table public.rides (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (char_length(title) between 1 and 120),
  ride_date       date not null,
  meet_place      text not null check (char_length(meet_place) between 1 and 200),
  meet_time       time not null,
  meet_detail     text check (char_length(meet_detail) <= 200),
  end_place       text not null check (char_length(end_place) between 1 and 200),
  end_time        time,
  end_detail      text check (char_length(end_detail) <= 200),
  notes           text check (char_length(notes) <= 2000),
  distance_miles  int check (distance_miles between 0 and 2000),   -- planned ride distance (road captains can correct it when they finish the ride)
  captain_id      uuid,
  status          text not null default 'published' check (status in ('draft', 'published', 'cancelled')),
  register_closed boolean not null default false,
  finished_at     timestamptz,                    -- when the road captain tapped "Finish ride"
  reviewed_at     timestamptz,                    -- when the head road captain or club manager marked the summary as looked at
  reviewed_by     uuid,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint rides_captain_id_fkey foreign key (captain_id) references public.profiles (id) on delete set null,
  constraint rides_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null,
  constraint rides_reviewed_by_fkey foreign key (reviewed_by) references public.profiles (id) on delete set null
);
create index rides_date_idx on public.rides (ride_date);

create table public.signups (
  ride_id    uuid not null references public.rides (id) on delete cascade,
  rider_id   uuid not null,
  bike_id    uuid,
  pillion_name text check (char_length(pillion_name) <= 80),
  status     text not null default 'going' check (status in ('going', 'not_going')),
  created_at timestamptz not null default now(),
  primary key (ride_id, rider_id),
  constraint signups_rider_id_fkey foreign key (rider_id) references public.profiles (id) on delete cascade,
  constraint signups_bike_id_fkey  foreign key (bike_id)  references public.bikes (id) on delete set null
);
create index signups_rider_idx on public.signups (rider_id);

-- The attendance record. display_name and bike_label are copied in at check-in time,
-- so the record stays correct even if a member later renames or sells a bike.
-- rider_id is empty for a guest who is not a member.
-- A pillion is their own row (role 'pillion') pointing at the rider they travelled with, so
-- every person on every ride is one row. Odometer readings are in miles, on the rider's row.
create table public.checkins (
  id            uuid primary key default gen_random_uuid(),
  ride_id       uuid not null references public.rides (id) on delete cascade,
  rider_id      uuid,
  role          text not null default 'rider' check (role in ('rider', 'pillion')),
  member_number text check (char_length(member_number) <= 30),  -- set when checked in from the member list (no app account needed)
  parent_id     uuid references public.checkins (id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 80),
  bike_label    text check (char_length(bike_label) <= 120),
  phone           text check (char_length(phone) <= 30),             -- guests and pillions: typed in by the road captain
  emergency_name  text check (char_length(emergency_name) <= 80),
  emergency_phone text check (char_length(emergency_phone) <= 30),
  odo_start     int check (odo_start between 0 and 9999999),
  odo_end       int check (odo_end between 0 and 9999999),
  checked_in_by uuid default auth.uid(),
  checked_in_at timestamptz not null default now(),
  constraint checkins_role_parent check ((role = 'pillion') = (parent_id is not null)),
  constraint checkins_pillion_not_member check (role = 'rider' or (rider_id is null and member_number is null)),
  constraint checkins_odo_order check (odo_start is null or odo_end is null or odo_end >= odo_start),
  constraint checkins_rider_id_fkey         foreign key (rider_id)      references public.profiles (id) on delete set null,
  constraint checkins_checked_in_by_fkey    foreign key (checked_in_by) references public.profiles (id) on delete set null
);
create index checkins_ride_idx on public.checkins (ride_id);
create unique index checkins_one_per_member on public.checkins (ride_id, rider_id) where rider_id is not null;
create unique index checkins_one_per_number on public.checkins (ride_id, member_number) where member_number is not null;
create unique index checkins_one_pillion_per_rider on public.checkins (parent_id) where parent_id is not null;

-- Odometer readings, one row per reading, so the club can see the history and run its 4-monthly round.
create table public.odometer_readings (
  id         uuid primary key default gen_random_uuid(),
  bike_id    uuid not null references public.bikes (id) on delete cascade,
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  reading    int  not null check (reading between 0 and 9999999),
  read_on    date not null default current_date check (read_on <= current_date + 1),
  created_at timestamptz not null default now()
);
create index odometer_bike_idx  on public.odometer_readings (bike_id, read_on desc);
create index odometer_owner_idx on public.odometer_readings (owner_id);

-- Incidents on a ride (accident, breakdown, near miss...), reported by road captains.
create table public.ride_incidents (
  id          uuid primary key default gen_random_uuid(),
  ride_id     uuid not null references public.rides (id) on delete cascade,
  kind        text not null default 'other' check (kind in ('accident', 'medical', 'breakdown', 'near_miss', 'other')),
  people      text check (char_length(people) <= 200),
  description text not null check (char_length(description) between 1 and 2000),
  reported_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint ride_incidents_reported_by_fkey foreign key (reported_by) references public.profiles (id) on delete set null
);
create index ride_incidents_ride_idx on public.ride_incidents (ride_id);


-- ---------------------------------------------------------------------------
-- Small helper functions used by the access rules below
-- ---------------------------------------------------------------------------

-- "Is the signed-in person an approved member?"
create function public.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Are they a road captain or the manager?"
create function public.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.role in ('captain', 'head_captain', 'manager')
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Can they see ride summaries and download ride data?" (the head road captain and the club manager)
create function public.is_reviewer() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.role in ('head_captain', 'manager')
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Are they the club manager?"
create function public.is_manager() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.role = 'manager'
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Are they on the committee?"
create function public.is_committee() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.committee
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

revoke execute on function public.is_member(), public.is_staff(), public.is_manager(), public.is_committee(), public.is_reviewer() from public, anon;
grant  execute on function public.is_member(), public.is_staff(), public.is_manager(), public.is_committee(), public.is_reviewer() to authenticated;


-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- When someone signs up, create their (unapproved) profile automatically.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1), ''), 80)
  );
  insert into public.member_private (id) values (new.id);
  insert into public.member_emergency (id) values (new.id);
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Members can edit their own name, but only the manager can change roles or approve people
-- (the one exception is claim_membership below, which approves someone whose number AND email match).
-- (auth.uid() is empty when you run SQL yourself in the dashboard, which is allowed.)
create function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.approved is distinct from old.approved or new.committee is distinct from old.committee)
     and (select auth.uid()) is not null
     and coalesce(current_setting('app.claiming', true), '') <> 'on'
     and coalesce(current_setting('app.leveling', true), '') <> 'on'
     and not public.is_manager() then
    raise exception 'Only the club manager can change roles or approve members';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- A member's first bike becomes their default.
create function public.bikes_first_default() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from public.bikes b where b.owner_id = new.owner_id) then
    new.is_default := true;
  end if;
  return new;
end;
$$;
create trigger bikes_first_default
  before insert on public.bikes
  for each row execute function public.bikes_first_default();

-- If the default bike is deleted, promote another one.
create function public.bikes_after_delete() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.is_default then
    update public.bikes set is_default = true
    where id = (select b.id from public.bikes b where b.owner_id = old.owner_id order by b.created_at limit 1);
  end if;
  return null;
end;
$$;
create trigger bikes_after_delete
  after delete on public.bikes
  for each row execute function public.bikes_after_delete();


-- ---------------------------------------------------------------------------
-- Functions the website calls
-- ---------------------------------------------------------------------------

-- Make one of my bikes my default.
create function public.set_default_bike(p_bike uuid) returns void
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from public.bikes where id = p_bike and owner_id = (select auth.uid())) then
    raise exception 'That is not one of your bikes';
  end if;
  update public.bikes set is_default = false
   where owner_id = (select auth.uid()) and is_default and id <> p_bike;
  update public.bikes set is_default = true
   where id = p_bike and owner_id = (select auth.uid());
end;
$$;
revoke execute on function public.set_default_bike(uuid) from public, anon;
grant  execute on function public.set_default_bike(uuid) to authenticated;

-- Close (lock) a ride's register. Captains and the manager can close it; only the manager can reopen it.
create function public.set_register_closed(p_ride uuid, p_closed boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Only road captains and the club manager can do that';
  end if;
  if not p_closed and not public.is_manager() then
    raise exception 'Only the club manager can reopen a register';
  end if;
  update public.rides set register_closed = p_closed where id = p_ride;
end;
$$;
revoke execute on function public.set_register_closed(uuid, boolean) from public, anon;
grant  execute on function public.set_register_closed(uuid, boolean) to authenticated;


-- Link my account to my record in the club's member list.
-- The member number (or HOG number) AND the email I signed in with must both match an unclaimed record.
-- It only ever answers yes or no: it never reveals anything about anyone.
create function public.claim_membership(p_number text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  me      uuid := (select auth.uid());
  my_mail text;
  num     text := upper(trim(coalesce(p_number, '')));
  d       public.member_directory%rowtype;
begin
  if me is null then raise exception 'Please sign in first'; end if;
  if (select count(*) from public.claim_attempts a where a.user_id = me and a.at > now() - interval '1 hour') >= 8 then
    raise exception 'Too many attempts. Please wait an hour or ask the club manager to approve you.';
  end if;
  insert into public.claim_attempts (user_id) values (me);
  if num = '' then return false; end if;

  select u.email into my_mail from auth.users u where u.id = me;
  select * into d from public.member_directory m
   where (upper(trim(m.member_number)) = num or upper(trim(coalesce(m.hog_number, ''))) = num)
     and lower(trim(m.email)) = lower(trim(my_mail))
     and m.claimed_by is null
   order by (upper(trim(m.member_number)) = num) desc
   limit 1
   for update;
  if not found then return false; end if;

  perform set_config('app.claiming', 'on', true);
  update public.profiles
     set approved = true, full_name = coalesce(nullif(d.full_name, ''), full_name)
   where id = me;
  perform set_config('app.claiming', 'off', true);

  update public.member_directory set claimed_by = me where member_number = d.member_number;
  insert into public.memberships (id, member_number, hog_number, hog_expiry)
  values (me, d.member_number, d.hog_number, d.hog_expiry)
  on conflict (id) do update
    set member_number = excluded.member_number, hog_number = excluded.hog_number, hog_expiry = excluded.hog_expiry;
  -- start their own details off from what the club already holds (they can change them afterwards)
  update public.member_private set phone = coalesce(phone, d.mobile) where id = me;
  update public.member_emergency
     set emergency_name = coalesce(emergency_name, d.emergency_name),
         emergency_relationship = coalesce(emergency_relationship, d.emergency_relationship),
         emergency_phone = coalesce(emergency_phone, d.emergency_phone)
   where id = me;
  -- rides they were ticked off on before they had a log-in now count towards their own history
  update public.checkins set rider_id = me
   where member_number = d.member_number and rider_id is null and role = 'rider';
  return true;
end;
$$;
revoke execute on function public.claim_membership(text) from public, anon;
grant  execute on function public.claim_membership(text) to authenticated;

-- Import (or refresh) the member list. Manager only. p_rows is a list of objects with these keys (all optional except member_number):
-- member_number, full_name, email, mobile, hog_number, hog_expiry, membership_type, member_status, joined_on, expires_on
-- (all dates yyyy-mm-dd), emergency_name, emergency_relationship, emergency_phone, advanced_rider, first_aid, membermojo_id.
-- Existing records are updated in place (so linked accounts stay linked) and cards are refreshed.
-- Date of birth, address and photo are deliberately NOT stored: the app does not need them.
create function public.import_directory(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r       jsonb;
  added   int := 0;
  updated int := 0;
  skipped int := 0;
  n       text;
  existed boolean;
  t       text;
begin
  if not public.is_manager() then raise exception 'Only the club manager can import members'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Send a list of up to 5000 members';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    n := trim(coalesce(r ->> 'member_number', ''));
    if n = '' or char_length(n) > 30 then skipped := skipped + 1; continue; end if;
    select exists (select 1 from public.member_directory where member_number = n) into existed;
    insert into public.member_directory (member_number, full_name, email, mobile, hog_number, hog_expiry,
        membership_type, member_status, joined_on, expires_on,
        emergency_name, emergency_relationship, emergency_phone, advanced_rider, first_aid, membermojo_id)
    values (n,
            left(trim(coalesce(r ->> 'full_name', '')), 80),
            left(trim(coalesce(r ->> 'email', '')), 200),
            nullif(left(trim(coalesce(r ->> 'mobile', '')), 30), ''),
            nullif(left(trim(coalesce(r ->> 'hog_number', '')), 30), ''),
            nullif(r ->> 'hog_expiry', '')::date,
            nullif(left(trim(coalesce(r ->> 'membership_type', '')), 60), ''),
            nullif(left(trim(coalesce(r ->> 'member_status', '')), 40), ''),
            nullif(r ->> 'joined_on', '')::date,
            nullif(r ->> 'expires_on', '')::date,
            nullif(left(trim(coalesce(r ->> 'emergency_name', '')), 80), ''),
            nullif(left(trim(coalesce(r ->> 'emergency_relationship', '')), 40), ''),
            nullif(left(trim(coalesce(r ->> 'emergency_phone', '')), 30), ''),
            nullif(left(trim(coalesce(r ->> 'advanced_rider', '')), 120), ''),
            nullif(left(trim(coalesce(r ->> 'first_aid', '')), 120), ''),
            nullif(left(trim(coalesce(r ->> 'membermojo_id', '')), 30), ''))
    on conflict (member_number) do update
      set full_name = excluded.full_name, email = excluded.email, mobile = excluded.mobile,
          hog_number = excluded.hog_number, hog_expiry = excluded.hog_expiry,
          membership_type = excluded.membership_type, member_status = excluded.member_status,
          joined_on = excluded.joined_on, expires_on = excluded.expires_on,
          emergency_name = excluded.emergency_name, emergency_relationship = excluded.emergency_relationship,
          emergency_phone = excluded.emergency_phone, advanced_rider = excluded.advanced_rider,
          first_aid = excluded.first_aid, membermojo_id = excluded.membermojo_id, imported_at = now();
    if existed then updated := updated + 1; else added := added + 1; end if;
  end loop;

  -- keep the cards of already-linked members up to date
  update public.memberships ms
     set hog_number = d.hog_number, hog_expiry = d.hog_expiry
    from public.member_directory d
   where d.claimed_by = ms.id;

  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped);
end;
$$;
revoke execute on function public.import_directory(jsonb) from public, anon;
grant  execute on function public.import_directory(jsonb) to authenticated;


-- ---------------------------------------------------------------------------
-- Road captain tools: find a member on the imported list and check them in.
-- Riders do not need an account. Road crew (and only road crew) can search; they see the
-- minimum: name, member number and HOG number/expiry. Mobile numbers appear only on the
-- rider card of someone who is actually checked in to that ride.
-- ---------------------------------------------------------------------------
create function public.search_directory(p_q text)
returns table (member_number text, full_name text, hog_number text, hog_expiry date, rider_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare q text := trim(coalesce(p_q, ''));
begin
  if not public.is_staff() then raise exception 'Only road captains and the club manager can search the member list' using errcode = '42501'; end if;
  if char_length(q) < 2 or char_length(q) > 60 then return; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select d.member_number, d.full_name, d.hog_number, d.hog_expiry, d.claimed_by
      from public.member_directory d
     where d.full_name ilike '%' || q || '%' or d.member_number ilike q || '%' or d.hog_number ilike q || '%'
     order by d.full_name, d.member_number
     limit 15;
end;
$$;

create function public.checkin_from_directory(p_ride uuid, p_number text, p_bike text default null, p_pillion text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d   public.member_directory%rowtype;
  r   public.rides%rowtype;
  cid uuid;
  pn  text := nullif(left(trim(coalesce(p_pillion, '')), 80), '');
  bk  text := nullif(left(trim(coalesce(p_bike, '')), 120), '');
begin
  if not public.is_staff() then raise exception 'Only road captains and the club manager can check people in' using errcode = '42501'; end if;
  select * into r from public.rides where id = p_ride;
  if not found then raise exception 'Ride not found'; end if;
  if r.register_closed and not public.is_manager() then raise exception 'This register is closed'; end if;
  select * into d from public.member_directory where member_number = trim(coalesce(p_number, ''));
  if not found then raise exception 'That member number is not on the list'; end if;

  -- already here (checked in by number, or via their own app account)? then do nothing
  select c.id into cid from public.checkins c
   where c.ride_id = p_ride and c.role = 'rider'
     and (c.member_number = d.member_number or (d.claimed_by is not null and c.rider_id = d.claimed_by))
   limit 1;
  if cid is not null then return cid; end if;

  insert into public.checkins (ride_id, rider_id, member_number, display_name, bike_label)
  values (p_ride, d.claimed_by, d.member_number, coalesce(nullif(d.full_name, ''), 'Member ' || d.member_number), bk)
  returning id into cid;
  if pn is not null then
    insert into public.checkins (ride_id, role, parent_id, display_name, bike_label) values (p_ride, 'pillion', cid, pn, bk);
  end if;
  return cid;
end;
$$;

-- What a road captain needs on the day, for the people checked in to ONE ride: mobile, emergency contact,
-- HOG details and qualifications. A member's own details (if they have a log-in) win over the Membermojo copy;
-- guests and pillions use what the road captain typed in. Nothing here can be used to browse the member list.
create function public.register_contacts(p_ride uuid)
returns table (checkin_id uuid, mobile text, emergency_name text, emergency_relationship text, emergency_phone text,
               hog_number text, hog_expiry date, first_aid text, advanced_rider text, member_status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'Only road captains and the club manager can do that' using errcode = '42501'; end if;
  return query
    select distinct on (c.id)
           c.id,
           coalesce(nullif(mp.phone, ''), d.mobile, c.phone),
           x.en, x.er, x.ep,
           d.hog_number, d.hog_expiry, d.first_aid, d.advanced_rider, d.member_status
      from public.checkins c
      left join public.member_directory d
             on c.role = 'rider' and (d.member_number = c.member_number or (c.rider_id is not null and d.claimed_by = c.rider_id))
      left join public.member_private   mp on mp.id = coalesce(c.rider_id, d.claimed_by)
      left join public.member_emergency me on me.id = coalesce(c.rider_id, d.claimed_by)
      cross join lateral (
        select case when me.emergency_name is not null or me.emergency_phone is not null
                    then me.emergency_name else coalesce(d.emergency_name, c.emergency_name) end as en,
               case when me.emergency_name is not null or me.emergency_phone is not null
                    then me.emergency_relationship else d.emergency_relationship end as er,
               case when me.emergency_name is not null or me.emergency_phone is not null
                    then me.emergency_phone else coalesce(d.emergency_phone, c.emergency_phone) end as ep
      ) x
     where c.ride_id = p_ride
     order by c.id;
end;
$$;

-- Finish a ride: lock the register and record the distance actually ridden. Road captains and the manager.
create function public.finish_ride(p_ride uuid, p_distance int default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'Only road captains and the club manager can do that' using errcode = '42501'; end if;
  if p_distance is not null and (p_distance < 0 or p_distance > 2000) then raise exception 'Distance must be between 0 and 2000 miles'; end if;
  if (select ride_date from public.rides where id = p_ride) > (now() at time zone 'Europe/London')::date then
    raise exception 'A ride can only be finished on the day or afterwards';
  end if;
  update public.rides
     set register_closed = true, distance_miles = coalesce(p_distance, distance_miles),
         finished_at = now(), reviewed_at = null, reviewed_by = null   -- a newly finished ride is new to review
   where id = p_ride;
  if not found then raise exception 'Ride not found'; end if;
end;
$$;

-- The head road captain or club manager marks a finished ride's summary as looked at (or as new again).
create function public.mark_ride_reviewed(p_ride uuid, p_reviewed boolean default true) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_reviewer() then
    raise exception 'Only the head road captain and the club manager can do that' using errcode = '42501';
  end if;
  update public.rides
     set reviewed_at = case when p_reviewed then now() end,
         reviewed_by = case when p_reviewed then (select auth.uid()) end
   where id = p_ride;
  if not found then raise exception 'Ride not found'; end if;
end;
$$;

-- HOG numbers for people checked in by member number, for the ride download (head road captain and manager).
-- Only the numbers: nothing else from the member list.
create function public.directory_hog(p_numbers text[])
returns table (member_number text, hog_number text, hog_expiry date)
language sql stable security definer set search_path = ''
as $$
  select d.member_number, d.hog_number, d.hog_expiry
    from public.member_directory d
   where public.is_reviewer() and d.member_number = any (p_numbers[1:2000])
$$;

revoke execute on function public.search_directory(text), public.checkin_from_directory(uuid, text, text, text),
                           public.register_contacts(uuid), public.finish_ride(uuid, int),
                           public.mark_ride_reviewed(uuid, boolean), public.directory_hog(text[]) from public, anon;
grant  execute on function public.search_directory(text), public.checkin_from_directory(uuid, text, text, text),
                           public.register_contacts(uuid), public.finish_ride(uuid, int),
                           public.mark_ride_reviewed(uuid, boolean), public.directory_hog(text[]) to authenticated;


-- ---------------------------------------------------------------------------
-- Access rules (row level security)
-- Nobody who is signed out can read or write anything.
-- ---------------------------------------------------------------------------

alter table public.profiles       enable row level security;
alter table public.member_private enable row level security;
alter table public.bikes          enable row level security;
alter table public.rides          enable row level security;
alter table public.signups        enable row level security;
alter table public.checkins       enable row level security;
alter table public.member_emergency enable row level security;
alter table public.member_directory enable row level security;
alter table public.memberships    enable row level security;
alter table public.claim_attempts enable row level security;
alter table public.odometer_readings enable row level security;
alter table public.ride_incidents enable row level security;

revoke all on public.profiles, public.member_private, public.bikes, public.rides, public.signups, public.checkins,
              public.member_emergency, public.member_directory, public.memberships, public.claim_attempts,
              public.odometer_readings, public.ride_incidents from anon;
grant select, insert, update, delete
  on public.profiles, public.member_private, public.bikes, public.rides, public.signups, public.checkins,
     public.member_emergency, public.ride_incidents
  to authenticated;
grant select, insert, delete on public.odometer_readings to authenticated;
-- the member list and memberships can only be read (never written directly); changes go through the functions above
grant select on public.member_directory, public.memberships to authenticated;
revoke all on public.claim_attempts from authenticated;

-- profiles: you can always see yourself; approved members can see each other's names;
-- people still waiting for approval are visible only to themselves and the manager
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_manager() or (approved and public.is_member()));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_update_manager on public.profiles for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- member_private: mobile number and regular passenger. Only the member, road captains and the manager.
create policy private_select on public.member_private for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());
create policy private_insert on public.member_private for insert to authenticated
  with check (id = (select auth.uid()) and public.is_member());
create policy private_update on public.member_private for update to authenticated
  using (id = (select auth.uid()) and public.is_member())
  with check (id = (select auth.uid()) and public.is_member());

-- member_emergency: only the member and the manager (road captains do not get it)
create policy emergency_select on public.member_emergency for select to authenticated
  using (id = (select auth.uid()) or public.is_manager());
create policy emergency_insert on public.member_emergency for insert to authenticated
  with check (id = (select auth.uid()) and public.is_member());
create policy emergency_update on public.member_emergency for update to authenticated
  using (id = (select auth.uid()) and public.is_member())
  with check (id = (select auth.uid()) and public.is_member());

-- member_directory: the manager only
create policy directory_select on public.member_directory for select to authenticated
  using (public.is_manager());

-- memberships: you can see your own; road captains and the manager see everyone's (member + HOG number)
create policy memberships_select on public.memberships for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());

-- bikes: yours to manage; captains and the manager can see them at check-in
create policy bikes_select on public.bikes for select to authenticated
  using (public.is_member() and (owner_id = (select auth.uid()) or public.is_staff()));
create policy bikes_insert on public.bikes for insert to authenticated
  with check (public.is_member() and owner_id = (select auth.uid()));
create policy bikes_update on public.bikes for update to authenticated
  using (public.is_member() and owner_id = (select auth.uid()))
  with check (public.is_member() and owner_id = (select auth.uid()));
create policy bikes_delete on public.bikes for delete to authenticated
  using (public.is_member() and owner_id = (select auth.uid()));

-- rides: members see published and cancelled rides; only the manager sees drafts and changes rides
create policy rides_select on public.rides for select to authenticated
  using (public.is_member() and (status <> 'draft' or public.is_manager()));
create policy rides_insert on public.rides for insert to authenticated
  with check (public.is_manager());
create policy rides_update on public.rides for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
create policy rides_delete on public.rides for delete to authenticated
  using (public.is_manager());

-- signups: members see who is going (not who said no); you can only add, change or remove your own
create policy signups_select on public.signups for select to authenticated
  using (public.is_member() and (status = 'going' or rider_id = (select auth.uid()) or public.is_staff()));
create policy signups_insert on public.signups for insert to authenticated
  with check (
    public.is_member()
    and rider_id = (select auth.uid())
    and exists (select 1 from public.rides r
                where r.id = ride_id and r.status = 'published'
                  and r.ride_date >= current_date and not r.register_closed)
    and (bike_id is null or exists (select 1 from public.bikes b
                                    where b.id = bike_id and b.owner_id = (select auth.uid())))
  );
create policy signups_update on public.signups for update to authenticated
  using (public.is_member() and rider_id = (select auth.uid()))
  with check (
    public.is_member()
    and rider_id = (select auth.uid())
    and (bike_id is null or exists (select 1 from public.bikes b
                                    where b.id = bike_id and b.owner_id = (select auth.uid())))
  );
create policy signups_delete on public.signups for delete to authenticated
  using (public.is_member() and (rider_id = (select auth.uid()) or public.is_manager()));

-- checkins: written by road captains and the manager (not once the register is closed, except the manager);
-- members can see their own attendance
create policy checkins_select on public.checkins for select to authenticated
  using (public.is_staff() or (public.is_member() and rider_id = (select auth.uid())));
create policy checkins_insert on public.checkins for insert to authenticated
  with check (
    public.is_staff()
    and (public.is_manager()
         or not exists (select 1 from public.rides r where r.id = ride_id and r.register_closed))
  );
create policy checkins_update on public.checkins for update to authenticated
  using (
    public.is_staff()
    and (public.is_manager()
         or not exists (select 1 from public.rides r where r.id = ride_id and r.register_closed))
  )
  with check (
    public.is_staff()
    and (public.is_manager()
         or not exists (select 1 from public.rides r where r.id = ride_id and r.register_closed))
  );
create policy checkins_delete on public.checkins for delete to authenticated
  using (
    public.is_staff()
    and (public.is_manager()
         or not exists (select 1 from public.rides r where r.id = ride_id and r.register_closed))
  );


-- odometer readings: the owner enters and sees their own; the manager sees everyone's (for the club's round)
create policy odometer_select on public.odometer_readings for select to authenticated
  using (public.is_member() and (owner_id = (select auth.uid()) or public.is_manager()));
create policy odometer_insert on public.odometer_readings for insert to authenticated
  with check (
    public.is_member()
    and owner_id = (select auth.uid())
    and exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = (select auth.uid()))
  );
create policy odometer_delete on public.odometer_readings for delete to authenticated
  using (public.is_member() and (owner_id = (select auth.uid()) or public.is_manager()));

-- incidents: road captains and the manager report and read them; only the manager can change or remove them
create policy incidents_select on public.ride_incidents for select to authenticated using (public.is_staff());
create policy incidents_insert on public.ride_incidents for insert to authenticated
  with check (public.is_staff() and reported_by = (select auth.uid()));
create policy incidents_update on public.ride_incidents for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
create policy incidents_delete on public.ride_incidents for delete to authenticated
  using (public.is_manager()
         or (public.is_staff() and not exists (select 1 from public.rides r where r.id = ride_id and r.register_closed)));


-- ---------------------------------------------------------------------------
-- Bike photos live in a PRIVATE storage bucket. Each member can only write to their own folder
-- (<member id>/<bike id>.jpg); they and road crew can read them. Skipped quietly on a database with no storage.
-- ---------------------------------------------------------------------------
do $storage$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('bike-photos', 'bike-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    create policy bike_photos_select on storage.objects for select to authenticated
      using (bucket_id = 'bike-photos' and public.is_member()
             and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_staff()));
    create policy bike_photos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'bike-photos' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
    create policy bike_photos_update on storage.objects for update to authenticated
      using (bucket_id = 'bike-photos' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'bike-photos' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
    create policy bike_photos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'bike-photos' and public.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end
$storage$;


-- ---------------------------------------------------------------------------
-- AFTER you have signed up in the app for the first time, make yourself the manager.
-- Replace the email address, remove the two dashes at the start of each line, and run it.
-- ---------------------------------------------------------------------------
-- update public.profiles set role = 'manager', approved = true
--  where id = (select id from auth.users where email = 'you@example.com');


-- ---------------------------------------------------------------------------
-- Public ride list: anyone can see upcoming rides (date, meeting place, finish and notes)
-- without signing in. It contains no member data at all. Nothing else is readable signed out.
-- ---------------------------------------------------------------------------
create function public.public_rides()
returns table (id uuid, title text, ride_date date, meet_place text, meet_time time, meet_detail text,
               end_place text, end_time time, end_detail text, notes text, status text, distance_miles int)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.title, r.ride_date, r.meet_place, r.meet_time, r.meet_detail,
         r.end_place, r.end_time, r.end_detail, r.notes, r.status, r.distance_miles
    from public.rides r
   where r.status in ('published', 'cancelled') and r.ride_date >= current_date
   order by r.ride_date, r.meet_time
   limit 400
$$;
revoke execute on function public.public_rides() from public;
grant  execute on function public.public_rides() to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Member levels. Member / Committee / Road captain / Committee + Road captain, plus the club manager (admin).
--   * the club manager can set any level (including making another manager)
--   * a committee member can make someone a road captain, or take it away (nothing else)
-- ---------------------------------------------------------------------------
create function public.set_member_level(p_member uuid, p_level text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me        uuid := (select auth.uid());
  target    public.profiles%rowtype;
  new_role  text;
  new_comm  boolean;
begin
  if not (public.is_manager() or public.is_committee()) then
    raise exception 'Only the club manager or a committee member can change levels' using errcode = '42501';
  end if;
  if p_level not in ('member', 'committee', 'captain', 'committee_captain', 'head_captain', 'committee_head_captain', 'manager') then
    raise exception 'Unknown level';
  end if;
  select * into target from public.profiles where id = p_member;
  if not found or not target.approved then raise exception 'That member is not available'; end if;

  new_role := case p_level when 'captain' then 'captain' when 'committee_captain' then 'captain'
                            when 'head_captain' then 'head_captain' when 'committee_head_captain' then 'head_captain'
                            when 'manager' then 'manager' else 'rider' end;
  new_comm := p_level in ('committee', 'committee_captain', 'committee_head_captain');

  if not public.is_manager() then
    if target.role = 'manager' then raise exception 'Only the club manager can change the manager'; end if;
    if target.role = 'head_captain' or new_role = 'head_captain' then
      raise exception 'Only the club manager can change the head road captain';
    end if;
    if p_level = 'manager' or new_comm is distinct from target.committee then
      raise exception 'Committee members can only make someone a road captain, or take it away';
    end if;
  end if;
  if p_member = me and public.is_manager() and p_level <> 'manager' then
    raise exception 'You cannot remove your own manager access';
  end if;

  perform set_config('app.leveling', 'on', true);
  update public.profiles set role = new_role, committee = new_comm where id = p_member;
  perform set_config('app.leveling', 'off', true);
end;
$$;

-- How many people are going to each ride (any member can see the counts).
create function public.ride_going_counts()
returns table (ride_id uuid, going bigint, not_going bigint)
language sql stable security definer set search_path = ''
as $$
  select s.ride_id, count(*) filter (where s.status = 'going'), count(*) filter (where s.status = 'not_going')
    from public.signups s
    join public.rides r on r.id = s.ride_id
   where public.is_member() and r.ride_date >= current_date - 120 and (r.status <> 'draft' or public.is_manager())
   group by s.ride_id
$$;

-- One row per ride with the numbers the club wants to see. Head road captain and club manager only.
--   pre_registered           said "I'm going"           pre_registered_attended  of those, how many turned up
--   no_shows                 said going, did not come    walk_ins                 members who came without saying
--   guests                   not on the member list      rider_miles              riders x ride distance
create function public.ride_summaries(p_from date, p_to date)
returns table (ride_id uuid, title text, ride_date date, status text, register_closed boolean, distance_miles int,
               captain_name text, pre_registered int, declined int, pre_registered_attended int, no_shows int,
               riders int, pillions int, members int, walk_ins int, guests int, total_people int,
               rider_miles bigint, incidents int, finished_at timestamptz, reviewed_at timestamptz, reviewed_by_name text)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.title, r.ride_date, r.status, r.register_closed, r.distance_miles, cp.full_name,
         s.going::int, s.declined::int, pa.n::int, (s.going - pa.n)::int,
         k.riders::int, k.pillions::int, k.members::int, (k.members - pa.n)::int, (k.riders - k.members)::int,
         (k.riders + k.pillions)::int, coalesce(r.distance_miles, 0)::bigint * k.riders, i.n::int,
         r.finished_at, r.reviewed_at, rv.full_name
    from public.rides r
    left join public.profiles cp on cp.id = r.captain_id
    left join public.profiles rv on rv.id = r.reviewed_by
    cross join lateral (select count(*) filter (where g.status = 'going') as going,
                               count(*) filter (where g.status = 'not_going') as declined
                          from public.signups g where g.ride_id = r.id) s
    cross join lateral (select count(*) filter (where c.role = 'rider') as riders,
                               count(*) filter (where c.role = 'pillion') as pillions,
                               count(*) filter (where c.role = 'rider' and (c.rider_id is not null or c.member_number is not null)) as members
                          from public.checkins c where c.ride_id = r.id) k
    cross join lateral (select count(*) as n from public.signups su
                         where su.ride_id = r.id and su.status = 'going'
                           and exists (select 1 from public.checkins c
                                         left join public.memberships ms on ms.id = su.rider_id
                                        where c.ride_id = r.id and c.role = 'rider'
                                          and (c.rider_id = su.rider_id or (ms.member_number is not null and c.member_number = ms.member_number)))) pa
    cross join lateral (select count(*) as n from public.ride_incidents x where x.ride_id = r.id) i
   where public.is_reviewer() and r.status <> 'draft' and r.ride_date between p_from and p_to
   order by r.ride_date, r.title
$$;

revoke execute on function public.set_member_level(uuid, text), public.ride_going_counts(), public.ride_summaries(date, date) from public, anon;
grant  execute on function public.set_member_level(uuid, text), public.ride_going_counts(), public.ride_summaries(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Club news (home screen "News" button). Public to read, club manager to write.
-- ---------------------------------------------------------------------------
create table public.news (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 120),
  body         text not null check (char_length(body) between 1 and 4000),
  published_on date not null default current_date,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint news_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null
);
create index news_published_idx on public.news (published_on desc, created_at desc);
alter table public.news enable row level security;
revoke all on public.news from anon;
grant select, insert, update, delete on public.news to authenticated;
create policy news_select on public.news for select to authenticated using (true);
create policy news_insert on public.news for insert to authenticated with check (public.is_manager());
create policy news_update on public.news for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy news_delete on public.news for delete to authenticated using (public.is_manager());
create function public.public_news()
returns table (id uuid, title text, body text, published_on date, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.title, n.body, n.published_on, n.created_at from public.news n
   order by n.published_on desc, n.created_at desc limit 100
$$;
revoke execute on function public.public_news() from public;
grant  execute on function public.public_news() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Committee calendar: committee members and the club manager only.
-- ---------------------------------------------------------------------------
create table public.committee_meetings (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 120),
  meet_on    date not null,
  meet_time  time,
  place      text not null check (char_length(place) between 1 and 200),
  notes      text check (char_length(notes) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint committee_meetings_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null
);
create index committee_meetings_date_idx on public.committee_meetings (meet_on);
alter table public.committee_meetings enable row level security;
revoke all on public.committee_meetings from anon;
grant select, insert, update, delete on public.committee_meetings to authenticated;
create policy committee_meetings_select on public.committee_meetings for select to authenticated using (public.is_committee() or public.is_manager());
create policy committee_meetings_insert on public.committee_meetings for insert to authenticated with check (public.is_committee() or public.is_manager());
create policy committee_meetings_update on public.committee_meetings for update to authenticated
  using (public.is_committee() or public.is_manager()) with check (public.is_committee() or public.is_manager());
create policy committee_meetings_delete on public.committee_meetings for delete to authenticated using (public.is_committee() or public.is_manager());
