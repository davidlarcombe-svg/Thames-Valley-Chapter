-- Committee emails: a queue of emails written in the app by committee members or the club manager.
-- They are sent later by a send function (Resend), once the club's email sender is set up.
-- Until then they sit in the queue with status 'queued'.

create table public.email_outbox (
  id              uuid primary key default gen_random_uuid(),
  audience        text not null check (audience in ('everyone', 'captains', 'committee', 'member')),
  member_number   text check (char_length(member_number) <= 30),
  subject         text not null check (char_length(subject) between 1 and 150),
  body            text not null check (char_length(body) between 1 and 10000),
  recipient_count int not null default 0,
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  error           text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  constraint email_outbox_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null,
  constraint email_outbox_member check ((audience = 'member') = (member_number is not null))
);
create index email_outbox_status_idx on public.email_outbox (status, created_at);

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant select on public.email_outbox to authenticated;
create policy email_outbox_select on public.email_outbox for select to authenticated
  using (public.is_committee() or public.is_manager());

-- Who is in each group (email addresses, one per person). Only the send function and the functions below use it.
create function public.email_recipients(p_audience text, p_member text default null)
returns table (email text, full_name text)
language sql stable security definer set search_path = ''
as $$
  with people as (
    -- everyone: the imported member list, plus anyone approved in the app who is not on it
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
     where p_audience = 'member' and d.member_number = p_member and d.email like '%@%'
  )
  select distinct on (email) email, full_name from people where email is not null and email <> '' order by email
$$;
revoke execute on function public.email_recipients(text, text) from public, anon, authenticated;

create function public.email_audience_counts()
returns table (everyone int, captains int, committee int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_committee() or public.is_manager()) then raise exception 'Only the committee and the club manager can send emails' using errcode = '42501'; end if;
  return query select
    (select count(*)::int from public.email_recipients('everyone')),
    (select count(*)::int from public.email_recipients('captains')),
    (select count(*)::int from public.email_recipients('committee'));
end;
$$;

-- Name and number only: no email addresses are shown in the app.
create function public.email_member_search(p_q text)
returns table (member_number text, full_name text)
language plpgsql stable security definer set search_path = ''
as $$
declare q text := trim(coalesce(p_q, ''));
begin
  if not (public.is_committee() or public.is_manager()) then raise exception 'Only the committee and the club manager can send emails' using errcode = '42501'; end if;
  if char_length(q) < 2 or char_length(q) > 60 then return; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select d.member_number, d.full_name from public.member_directory d
     where d.email like '%@%' and (d.full_name ilike '%' || q || '%' or d.member_number ilike q || '%' or d.hog_number ilike q || '%')
     order by d.full_name limit 12;
end;
$$;

create function public.queue_email(p_audience text, p_member text, p_subject text, p_body text) returns int
language plpgsql security definer set search_path = ''
as $$
declare n int;
begin
  if not (public.is_committee() or public.is_manager()) then raise exception 'Only the committee and the club manager can send emails' using errcode = '42501'; end if;
  if p_audience not in ('everyone', 'captains', 'committee', 'member') then raise exception 'Unknown group'; end if;
  if p_audience <> 'member' then p_member := null; end if;
  select count(*) into n from public.email_recipients(p_audience, p_member);
  if n = 0 then raise exception 'Nobody to send to in that group'; end if;
  if (select count(*) from public.email_outbox where created_by = (select auth.uid()) and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'That is a lot of emails in an hour. Please wait a little.';
  end if;
  insert into public.email_outbox (audience, member_number, subject, body, recipient_count)
  values (p_audience, p_member, left(trim(p_subject), 150), left(trim(p_body), 10000), n);
  return n;
end;
$$;

revoke execute on function public.email_audience_counts(), public.email_member_search(text), public.queue_email(text, text, text, text) from public, anon;
grant  execute on function public.email_audience_counts(), public.email_member_search(text), public.queue_email(text, text, text, text) to authenticated;
