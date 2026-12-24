-- 1. Emails to several chosen individuals; the head road captain can send emails too.
-- 2. Road captains can cancel a ride, which emails everyone with the reason.
-- 3. Committee members say if they are attending a committee meeting.

-- ---------------------------------------------------------------- emails
alter table public.email_outbox drop constraint email_outbox_member;
alter table public.email_outbox drop constraint email_outbox_audience_check;
alter table public.email_outbox add column member_numbers text[];
update public.email_outbox set audience = 'individuals', member_numbers = array[member_number] where audience = 'member';
alter table public.email_outbox add constraint email_outbox_audience_check check (audience in ('everyone', 'captains', 'committee', 'individuals'));
alter table public.email_outbox add constraint email_outbox_individuals check ((audience = 'individuals') = (coalesce(array_length(member_numbers, 1), 0) > 0));
alter table public.email_outbox add column ride_id uuid references public.rides (id) on delete set null;

-- Who may write emails: committee, head road captain, club manager.
create function public.can_email() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.is_committee() or public.is_reviewer() $$;
revoke execute on function public.can_email() from public, anon;
grant  execute on function public.can_email() to authenticated;

drop policy email_outbox_select on public.email_outbox;
create policy email_outbox_select on public.email_outbox for select to authenticated using (public.can_email());

drop function public.email_member_search(text);
drop function public.queue_email(text, text, text, text);
drop function public.email_audience_counts();
drop function public.email_recipients(text, text);

create function public.email_recipients(p_audience text, p_members text[] default null)
returns table (email text, full_name text)
language sql stable security definer set search_path = ''
as $$
  with people as (
    select lower(trim(d.email)) as email, d.full_name from public.member_directory d
     where p_audience = 'everyone' and d.email like '%@%'
    union
    select lower(u.email), p.full_name from public.profiles p join auth.users u on u.id = p.id
     where p_audience = 'everyone' and p.approved
    union
    select lower(u.email), p.full_name from public.profiles p join auth.users u on u.id = p.id
     where p_audience = 'captains' and p.approved and p.role in ('captain', 'head_captain')
    union
    select lower(u.email), p.full_name from public.profiles p join auth.users u on u.id = p.id
     where p_audience = 'committee' and p.approved and p.committee
    union
    select lower(trim(d.email)), d.full_name from public.member_directory d
     where p_audience = 'individuals' and d.member_number = any (coalesce(p_members, '{}')) and d.email like '%@%'
  )
  select distinct on (email) email, full_name from people where email is not null and email <> '' order by email
$$;
revoke execute on function public.email_recipients(text, text[]) from public, anon, authenticated;

create function public.email_audience_counts()
returns table (everyone int, captains int, committee int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_email() then raise exception 'You do not have permission to send emails' using errcode = '42501'; end if;
  return query select
    (select count(*)::int from public.email_recipients('everyone')),
    (select count(*)::int from public.email_recipients('captains')),
    (select count(*)::int from public.email_recipients('committee'));
end;
$$;

-- Everyone on the member list who has an email address, for the "Individuals" drop-down. Names and numbers only.
create function public.email_member_list()
returns table (member_number text, full_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_email() then raise exception 'You do not have permission to send emails' using errcode = '42501'; end if;
  return query select d.member_number, d.full_name from public.member_directory d
                where d.email like '%@%' order by d.full_name, d.member_number limit 3000;
end;
$$;

create function public.queue_email(p_audience text, p_members text[], p_subject text, p_body text) returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  if not public.can_email() then raise exception 'You do not have permission to send emails' using errcode = '42501'; end if;
  if p_audience not in ('everyone', 'captains', 'committee', 'individuals') then raise exception 'Unknown group'; end if;
  -- the head road captain (not on the committee) writes to road captains or chosen people
  if not (public.is_committee() or public.is_manager()) and p_audience not in ('captains', 'individuals') then
    raise exception 'You can email road captains or chosen members' using errcode = '42501';
  end if;
  if p_audience <> 'individuals' then p_members := null; end if;
  if p_members is not null and array_length(p_members, 1) > 300 then raise exception 'Choose up to 300 people, or send to a group'; end if;
  select count(*) into n from public.email_recipients(p_audience, p_members);
  if n = 0 then raise exception 'Nobody to send to'; end if;
  if (select count(*) from public.email_outbox where created_by = (select auth.uid()) and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'That is a lot of emails in an hour. Please wait a little.';
  end if;
  insert into public.email_outbox (audience, member_numbers, subject, body, recipient_count)
  values (p_audience, p_members, left(trim(p_subject), 150), left(trim(p_body), 10000), n);
  return n;
end;
$$;

revoke execute on function public.email_audience_counts(), public.email_member_list(), public.queue_email(text, text[], text, text) from public, anon;
grant  execute on function public.email_audience_counts(), public.email_member_list(), public.queue_email(text, text[], text, text) to authenticated;

-- ---------------------------------------------------------------- cancel a ride
alter table public.rides add column cancel_reason text check (char_length(cancel_reason) <= 300);

-- Road captains, the head road captain and the club manager. Emails everyone in the club with the reason.
create function public.cancel_ride(p_ride uuid, p_reason text, p_note text default null) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r      public.rides%rowtype;
  why    text;
  n      int;
  body   text;
begin
  if not public.is_staff() then raise exception 'Only road captains and the club manager can cancel a ride' using errcode = '42501'; end if;
  select * into r from public.rides where id = p_ride for update;
  if not found then raise exception 'Ride not found'; end if;
  if r.status = 'cancelled' then raise exception 'That ride is already cancelled'; end if;
  if r.register_closed then raise exception 'That ride has already been finished'; end if;
  why := case p_reason when 'weather' then 'adverse weather'
                       when 'illness' then 'illness'
                       when 'unforeseen' then 'unforeseen circumstances'
                       else nullif(left(trim(coalesce(p_note, '')), 200), '') end;
  if why is null then raise exception 'Choose a reason'; end if;

  update public.rides set status = 'cancelled', cancel_reason = why where id = p_ride;

  body := 'Hello,' || chr(10) || chr(10)
       || 'Due to ' || why || ', the ride "' || r.title || '" on ' || to_char(r.ride_date, 'FMDay FMDD FMMonth YYYY')
       || ' has been cancelled.' || chr(10)
       || case when p_reason <> 'other' and nullif(trim(coalesce(p_note, '')), '') is not null
               then chr(10) || left(trim(p_note), 500) || chr(10) else '' end
       || chr(10) || 'Sorry for any inconvenience. Keep an eye on the app for the next ride.' || chr(10) || chr(10)
       || 'Thames Valley Chapter';
  select count(*) into n from public.email_recipients('everyone');
  if n > 0 then
    insert into public.email_outbox (audience, subject, body, recipient_count, ride_id)
    values ('everyone', left('Ride cancelled: ' || r.title || ' (' || to_char(r.ride_date, 'DD/MM/YYYY') || ')', 150), body, n, p_ride);
  end if;
  return n;
end;
$$;
revoke execute on function public.cancel_ride(uuid, text, text) from public, anon;
grant  execute on function public.cancel_ride(uuid, text, text) to authenticated;

-- The public ride list carries the reason, so visitors see why.
drop function public.public_rides();
create function public.public_rides()
returns table (id uuid, title text, ride_date date, meet_place text, meet_time time, meet_detail text,
               end_place text, end_time time, end_detail text, notes text, status text, distance_miles int, cancel_reason text)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.title, r.ride_date, r.meet_place, r.meet_time, r.meet_detail,
         r.end_place, r.end_time, r.end_detail, r.notes, r.status, r.distance_miles, r.cancel_reason
    from public.rides r
   where r.status in ('published', 'cancelled') and r.ride_date >= current_date
   order by r.ride_date, r.meet_time
   limit 400
$$;
revoke execute on function public.public_rides() from public;
grant  execute on function public.public_rides() to anon, authenticated;

-- ---------------------------------------------------------------- committee meeting replies
create table public.committee_meeting_replies (
  meeting_id uuid not null references public.committee_meetings (id) on delete cascade,
  member_id  uuid not null references public.profiles (id) on delete cascade,
  attending  boolean not null,
  replied_at timestamptz not null default now(),
  primary key (meeting_id, member_id)
);
alter table public.committee_meeting_replies enable row level security;
revoke all on public.committee_meeting_replies from anon;
grant select, insert, update, delete on public.committee_meeting_replies to authenticated;
create policy cmr_select on public.committee_meeting_replies for select to authenticated using (public.is_committee() or public.is_manager());
create policy cmr_insert on public.committee_meeting_replies for insert to authenticated
  with check ((public.is_committee() or public.is_manager()) and member_id = (select auth.uid()));
create policy cmr_update on public.committee_meeting_replies for update to authenticated
  using (member_id = (select auth.uid())) with check (member_id = (select auth.uid()));
create policy cmr_delete on public.committee_meeting_replies for delete to authenticated using (member_id = (select auth.uid()));
