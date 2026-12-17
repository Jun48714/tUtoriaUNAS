-- Actividades del plan por alcance: "escuela" (toda la escuela: la programa la coordinación o el tutor coordinador
-- de escuela y entra al Plan de Acción Tutorial) o "tutorados" (la programa cada tutor con sus propios tutorados).
ALTER TABLE "ActividadesPlan" ADD COLUMN "Alcance" text NOT NULL DEFAULT 'escuela';
ALTER TABLE "ActividadesPlan" ADD CONSTRAINT "CK_ActividadesPlan_Alcance" CHECK ("Alcance" IN ('escuela', 'tutorados'));

-- El tutor ya veía el plan; ahora programa sus actividades. El servicio limita qué alcance puede tocar cada uno.
UPDATE "Permisos" SET "AccionesJson" = '["ver","crear","editar","eliminar"]'
WHERE "Rol" = 'tutor' AND "Recurso" = 'planes';
