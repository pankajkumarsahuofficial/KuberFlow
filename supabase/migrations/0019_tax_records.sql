-- Tax records: a private file store for ITRs, Form 16, AIS and so on, one folder per financial year.
-- Files live at <user id>/<financial year>/<file name>, for example <uuid>/2024-25/Form16.pdf.
-- Each person can reach only the files under their own user id. Admins get no access to other people's files.
-- Adding files is limited to admin logins for now; reading and deleting one's own files always works.

insert into storage.buckets (id, name, public, file_size_limit)
values ('tax-records', 'tax-records', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "tax records: owner can read" on storage.objects;
create policy "tax records: owner can read" on storage.objects for select to authenticated
  using (bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "tax records: owner can add" on storage.objects;
create policy "tax records: owner can add" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin())
  );

drop policy if exists "tax records: owner can replace" on storage.objects;
create policy "tax records: owner can replace" on storage.objects for update to authenticated
  using (bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (
    bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin())
  );

drop policy if exists "tax records: owner can delete" on storage.objects;
create policy "tax records: owner can delete" on storage.objects for delete to authenticated
  using (bucket_id = 'tax-records' and (storage.foldername(name))[1] = (select auth.uid())::text);
