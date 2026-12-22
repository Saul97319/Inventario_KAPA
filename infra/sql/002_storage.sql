-- Bucket privado para imágenes de catálogo. Sin políticas: anon y authenticated no tienen acceso;
-- solo la API, con la clave secreta, sube archivos y firma URLs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('catalog-images', 'catalog-images', false, 5242880, ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
