-- =============================================================================
-- 006 — Imagens no Supabase Storage (capa do evento e foto de perfil)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Como funciona:
--   - o Storage é um "HD na nuvem". A imagem vai pra lá e o banco guarda só o LINK.
--   - cada pessoa tem uma PASTA com o próprio id: imagens/<id-do-usuario>/arquivo.jpg
--   - todo mundo pode VER as imagens (o bucket é público, igual foto de perfil no Instagram)
--   - cada um só SOBE, TROCA ou APAGA arquivos da PRÓPRIA pasta
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) BUCKET "imagens": público, até 2 MB por arquivo, só formatos de imagem
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('imagens', 'imagens', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;


-- -----------------------------------------------------------------------------
-- 2) REGRAS: cada um mexe só na própria pasta
--    (storage.foldername(name))[1] = primeira pasta do caminho = id do dono
-- -----------------------------------------------------------------------------
create policy "imagens: subir na minha pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'imagens' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "imagens: trocar na minha pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'imagens' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'imagens' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "imagens: apagar da minha pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'imagens' and (storage.foldername(name))[1] = auth.uid()::text);


-- -----------------------------------------------------------------------------
-- 3) PROTEÇÃO: o banco não aceita mais imagem "colada" como texto gigante
--    (data:image/...). Só link (do Storage ou das imagens de exemplo do app).
-- -----------------------------------------------------------------------------
alter table eventos
  add constraint capa_e_link check (capa is null or (capa not like 'data:%' and length(capa) <= 500));

alter table perfis
  add constraint foto_e_link check (foto is null or (foto not like 'data:%' and length(foto) <= 500));
