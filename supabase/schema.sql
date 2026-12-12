-- =============================================================================
-- Thames Valley Chapter ride app: database setup
--
-- Run this ONCE in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- It is safe to read top to bottom; everything is explained as it goes.
--
-- What it creates
--   profiles        one row per member (name, road name, role, approved yes/no)
--   member_private  phone + emergency contact (only the member and captains/manager can see)
--   bikes           each member's bikes and number plates
--   rides           the rides the club manager posts
--   signups         "I'm going" (one per member per ride, with the bike they are bringing)
--   checkins        the attendance record, written by ride captains at the meeting point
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
  role       text not null default 'rider' check (role in ('rider', 'captain', 'manager')),
  approved   boolean not null default false,   -- the manager approves each new sign-up
  created_at timestamptz not null default now()
);

create table public.member_private (
  id              uuid primary key references public.profiles (id) on delete cascade,
  phone           text check (char_length(phone) <= 30),
  emergency_name  text check (char_length(emergency_name) <= 80),
  emergency_phone text check (char_length(emergency_phone) <= 30)
);

create table public.bikes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  make_model text not null check (char_length(make_model) between 1 and 80),
  year       int  check (year between 1900 and 2100),
  colour     text check (char_length(colour) <= 40),
  reg        text not null check (char_length(reg) between 1 and 12),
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
  captain_id      uuid,
  status          text not null default 'published' check (status in ('draft', 'published', 'cancelled')),
  register_closed boolean not null default false,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  constraint rides_captain_id_fkey foreign key (captain_id) references public.profiles (id) on delete set null,
  constraint rides_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null
);
create index rides_date_idx on public.rides (ride_date);

create table public.signups (
  ride_id    uuid not null references public.rides (id) on delete cascade,
  rider_id   uuid not null,
  bike_id    uuid,
  created_at timestamptz not null default now(),
  primary key (ride_id, rider_id),
  constraint signups_rider_id_fkey foreign key (rider_id) references public.profiles (id) on delete cascade,
  constraint signups_bike_id_fkey  foreign key (bike_id)  references public.bikes (id) on delete set null
);
create index signups_rider_idx on public.signups (rider_id);

-- The attendance record. display_name and bike_label are copied in at check-in time,
-- so the record stays correct even if a member later renames or sells a bike.
-- rider_id is empty for a guest who is not a member.
create table public.checkins (
  id            uuid primary key default gen_random_uuid(),
  ride_id       uuid not null references public.rides (id) on delete cascade,
  rider_id      uuid,
  display_name  text not null check (char_length(display_name) between 1 and 80),
  bike_label    text check (char_length(bike_label) <= 120),
  checked_in_by uuid default auth.uid(),
  checked_in_at timestamptz not null default now(),
  constraint checkins_rider_id_fkey         foreign key (rider_id)      references public.profiles (id) on delete set null,
  constraint checkins_checked_in_by_fkey    foreign key (checked_in_by) references public.profiles (id) on delete set null
);
create index checkins_ride_idx on public.checkins (ride_id);
create unique index checkins_one_per_member on public.checkins (ride_id, rider_id) where rider_id is not null;


-- ---------------------------------------------------------------------------
-- Small helper functions used by the access rules below
-- ---------------------------------------------------------------------------

-- "Is the signed-in person an approved member?"
create function public.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Are they a ride captain or the manager?"
create function public.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.role in ('captain', 'manager')
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- "Are they the club manager?"
create function public.is_manager() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.approved and p.role = 'manager'
                   from public.profiles p where p.id = (select auth.uid())), false)
$$;

revoke execute on function public.is_member(), public.is_staff(), public.is_manager() from public, anon;
grant  execute on function public.is_member(), public.is_staff(), public.is_manager() to authenticated;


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
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Members can edit their own name, but only the manager can change roles or approve people.
-- (auth.uid() is empty when you run SQL yourself in the dashboard, which is allowed.)
create function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.approved is distinct from old.approved)
     and (select auth.uid()) is not null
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
    raise exception 'Only ride captains and the club manager can do that';
  end if;
  if not p_closed and not public.is_manager() then
    raise exception 'Only the club manager can reopen a register';
  end if;
  update public.rides set register_closed = p_closed where id = p_ride;
end;
$$;
revoke execute on function public.set_register_closed(uuid, boolean) from public, anon;
grant  execute on function public.set_register_closed(uuid, boolean) to authenticated;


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

revoke all on public.profiles, public.member_private, public.bikes, public.rides, public.signups, public.checkins from anon;
grant select, insert, update, delete
  on public.profiles, public.member_private, public.bikes, public.rides, public.signups, public.checkins
  to authenticated;

-- profiles: you can always see yourself; approved members can see each other's names;
-- people still waiting for approval are visible only to themselves and the manager
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_manager() or (approved and public.is_member()));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_update_manager on public.profiles for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- member_private: phone and emergency contact. Only the member, captains and the manager.
create policy private_select on public.member_private for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());
create policy private_insert on public.member_private for insert to authenticated
  with check (id = (select auth.uid()) and public.is_member());
create policy private_update on public.member_private for update to authenticated
  using (id = (select auth.uid()) and public.is_member())
  with check (id = (select auth.uid()) and public.is_member());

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

-- signups: members see who is going; you can only add, change or remove your own
create policy signups_select on public.signups for select to authenticated
  using (public.is_member());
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

-- checkins: written by captains and the manager (not once the register is closed, except the manager);
-- members can see their own attendance
create policy checkins_select on public.checkins for select to authenticated
  using (public.is_staff() or (public.is_member() and rider_id = (select auth.uid())));
create policy checkins_insert on public.checkins for insert to authenticated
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


-- ---------------------------------------------------------------------------
-- AFTER you have signed up in the app for the first time, make yourself the manager.
-- Replace the email address, remove the two dashes at the start of each line, and run it.
-- ---------------------------------------------------------------------------
-- update public.profiles set role = 'manager', approved = true
--  where id = (select id from auth.users where email = 'you@example.com');
