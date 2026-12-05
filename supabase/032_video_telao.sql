-- =============================================================================
-- 032 — Vídeo do artista no telão
-- Rode DEPOIS do 031. Pode rodar de novo.
--
-- Cada artista sobe UM vídeo curto (loop, sem som) que vira o fundo do telão
-- em todos os eventos dele.
--   - bucket "videos" público, até 30 MB, só MP4/WebM/MOV
--   - pasta por pessoa: videos/<id-do-usuario>/telao-xxxx.mp4
--   - cada um só sobe/troca/apaga na própria pasta
--   - o perfil guarda só o LINK (coluna perfis.video_telao)
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 31457280, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "videos: subir na minha pasta" on storage.objects;
create policy "videos: subir na minha pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "videos: trocar na minha pasta" on storage.objects;
create policy "videos: trocar na minha pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "videos: apagar da minha pasta" on storage.objects;
create policy "videos: apagar da minha pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

-- link do vídeo no perfil (só link do nosso Storage)
alter table perfis add column if not exists video_telao text;

alter table perfis drop constraint if exists video_telao_e_link;
alter table perfis add constraint video_telao_e_link
  check (video_telao is null or (video_telao like 'https://%' and length(video_telao) <= 500));
