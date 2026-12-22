# ADR 0005 — Stack local de Supabase para desarrollo y pruebas

**Estado:** aceptada

`npx supabase start` levanta Postgres, Auth (GoTrue), Storage, PostgREST y un buzón de correo con las mismas imágenes que usa Supabase. Permite probar invitaciones, inicio de sesión, URLs firmadas, bloqueos y aislamiento de la Data API sin credenciales reales. Las pruebas crean y destruyen bases `inventario_test_*` y se niegan a ejecutarse contra un servidor que no sea local. **No sustituye** la verificación final en el proyecto Supabase remoto.
