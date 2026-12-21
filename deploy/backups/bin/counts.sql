-- counts.sql — conteos y metadatos de la base para manifest.json (Tutoría UNAS).
-- Se ejecuta dentro del contenedor db, sin datos personales:
--   docker compose exec -T db psql -X -q -A -t -v ON_ERROR_STOP=1 -U tutoria_app -d tutoria_unas < counts.sql
-- Devuelve UNA línea JSON: {name, server_version, database_size_bytes, counts{...}}.
-- Definiciones:
--   tables       = tablas base de public (information_schema.tables, BASE TABLE)
--   rows         = suma de count(*) de esas mismas tablas (query_to_xml)
--   foreign_keys = pg_constraint contype='f' con conrelid en public
--   indexes      = pg_indexes con schemaname='public'
--   views        = pg_class relkind IN ('v','m') en public (incluye materializadas)
--   functions    = pg_proc en public
--   triggers     = pg_trigger no internos (NOT tgisinternal) sobre tablas de public
--   sequences    = pg_class relkind='S' en public

WITH public_tables AS (
  SELECT table_schema, table_name
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_type = 'BASE TABLE'
),
row_counts AS (
  SELECT COALESCE(sum((
    (xpath('/row/cnt/text()',
      query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')
    ))[1]::text::bigint
  )), 0) AS total_rows
  FROM public_tables
),
counts AS (
  SELECT
    (SELECT count(*) FROM public_tables) AS tables,
    (SELECT total_rows FROM row_counts) AS rows,
    (SELECT count(*)
       FROM pg_constraint con
       JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND con.contype = 'f') AS foreign_keys,
    (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') AS indexes,
    (SELECT count(*)
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')) AS views,
    (SELECT count(*)
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public') AS functions,
    (SELECT count(*)
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND NOT t.tgisinternal) AS triggers,
    (SELECT count(*)
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'S') AS sequences
)
SELECT json_build_object(
  'name', current_database(),
  'server_version', current_setting('server_version'),
  'database_size_bytes', pg_database_size(current_database()),
  'counts', json_build_object(
    'tables', c.tables,
    'rows', c.rows,
    'foreign_keys', c.foreign_keys,
    'indexes', c.indexes,
    'views', c.views,
    'functions', c.functions,
    'triggers', c.triggers,
    'sequences', c.sequences
  )
)
FROM counts c;
