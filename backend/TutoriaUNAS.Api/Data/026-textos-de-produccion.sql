-- Retira la mención a la demostración del propósito del formato 06, en el catálogo y en los registros ya enviados.
UPDATE "Catalogos" SET "DatosJson" = replace("DatosJson"::text, 'fuera de esta demostración', 'fuera del sistema')::jsonb
WHERE "Tipo" = 'formatos' AND "DatosJson"::text LIKE '%fuera de esta demostración%';

UPDATE "Instrumentos" SET "DefinicionJson" = replace("DefinicionJson"::text, 'fuera de esta demostración', 'fuera del sistema')::jsonb
WHERE "DefinicionJson"::text LIKE '%fuera de esta demostración%';
