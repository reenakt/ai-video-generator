CREATE UNIQUE INDEX IF NOT EXISTS instagram_publications_media_id_unique
  ON studio.instagram_publications (media_id) WHERE media_id IS NOT NULL;
