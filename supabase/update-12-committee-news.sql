-- Committee members can post, edit and delete news as well as the club manager.
alter policy news_insert on public.news with check (public.is_manager() or public.is_committee());
alter policy news_update on public.news using (public.is_manager() or public.is_committee()) with check (public.is_manager() or public.is_committee());
alter policy news_delete on public.news using (public.is_manager() or public.is_committee());
