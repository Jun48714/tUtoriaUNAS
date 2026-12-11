-- Plan de Acción Tutorial (PAT) anual por escuela. Las listas (tutores, tutorados, cronograma) se calculan
-- con los datos vigentes; aquí solo se guardan los textos que la Comisión ajusta y el aporte de cada tutor.
CREATE TABLE "PlanesAccionTutorial" (
    "EscuelaId" text NOT NULL,
    "Anio" integer NOT NULL,
    "TextosJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "Actualizado" timestamp with time zone NOT NULL,
    "ActualizadoPor" text NOT NULL,
    "Version" integer NOT NULL DEFAULT 1,
    CONSTRAINT "PK_PlanesAccionTutorial" PRIMARY KEY ("EscuelaId", "Anio"),
    CONSTRAINT "CK_PlanesAccionTutorial_Anio" CHECK ("Anio" BETWEEN 2020 AND 2100)
);

-- Datos que solo el tutor conoce y que el PAT exige (cuadro de horario de docentes tutores).
CREATE TABLE "AportesPlanTutor" (
    "TutorId" text NOT NULL,
    "Anio" integer NOT NULL,
    "Dni" text NOT NULL,
    "HorasSemanales" integer NOT NULL,
    "Dia" text NOT NULL,
    "HoraInicio" text NOT NULL,
    "HoraFin" text NOT NULL,
    "Lugar" text NOT NULL,
    "Actualizado" timestamp with time zone NOT NULL,
    "Version" integer NOT NULL DEFAULT 1,
    CONSTRAINT "PK_AportesPlanTutor" PRIMARY KEY ("TutorId", "Anio"),
    CONSTRAINT "FK_AportesPlanTutor_Personas_TutorId" FOREIGN KEY ("TutorId") REFERENCES "Personas" ("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_AportesPlanTutor_Datos" CHECK (
        "Dni" ~ '^[0-9]{8}$'
        AND "HorasSemanales" BETWEEN 1 AND 20
        AND "Dia" IN ('Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado')
        AND hora_minuto_valida("HoraInicio") AND hora_minuto_valida("HoraFin")
        AND ("HoraInicio" COLLATE "C") < "HoraFin"
        AND length(btrim("Lugar")) BETWEEN 3 AND 200)
);
