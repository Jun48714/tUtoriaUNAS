-- Quién programó cada actividad del plan (persona). Con esto se limita cuántas programa cada uno por año del plan:
-- 3 el docente tutor (con sus tutorados) y 5 el tutor coordinador (de la escuela); la administración no tiene límite.
-- Las actividades anteriores quedan sin creador y no cuentan para el límite.
ALTER TABLE "ActividadesPlan" ADD COLUMN "CreadoPor" text NULL;
