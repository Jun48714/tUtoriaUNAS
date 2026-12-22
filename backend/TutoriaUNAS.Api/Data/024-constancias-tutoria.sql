-- Configuración institucional y registro oficial de Constancias de Cumplimiento de Actividades de Tutoría.
-- Solo se emiten tras la validación (estado 'aprobado') del informe semestral F02 del docente tutor.

CREATE TABLE "PlantillasConstancia" (
    "Ambito" text NOT NULL,
    "Decenio" text NOT NULL,
    "NombreAnio" text NOT NULL,
    "Resolucion" text NOT NULL,
    "CiudadEmision" text NOT NULL,
    "CargoSuscribe" text NOT NULL,
    "TextoActividadesBase" text NOT NULL,
    "LogoDerechoUrl" text NULL,
    "FirmantesJson" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "Actualizado" timestamp with time zone NOT NULL,
    "ActualizadoPor" text NOT NULL,
    "Version" integer NOT NULL DEFAULT 1,
    CONSTRAINT "PK_PlantillasConstancia" PRIMARY KEY ("Ambito"),
    CONSTRAINT "CK_PlantillasConstancia_Textos" CHECK (
        length(btrim("Decenio")) BETWEEN 3 AND 240
        AND length(btrim("NombreAnio")) BETWEEN 3 AND 240
        AND length(btrim("Resolucion")) BETWEEN 3 AND 160
        AND length(btrim("CiudadEmision")) BETWEEN 2 AND 120
        AND length(btrim("CargoSuscribe")) BETWEEN 5 AND 280
        AND length(btrim("TextoActividadesBase")) BETWEEN 5 AND 320)
);

CREATE TABLE "ConstanciasTutoria" (
    "Id" text NOT NULL,
    "CodigoVerificacion" text NOT NULL,
    "NumeroConstancia" text NOT NULL,
    "Correlativo" integer NOT NULL,
    "Anio" integer NOT NULL,
    "SemestreId" text NOT NULL,
    "EscuelaId" text NOT NULL,
    "FacultadId" text NOT NULL,
    "TutorId" text NOT NULL,
    "InformeId" text NOT NULL,
    "NumeroOficio" text NOT NULL,
    "ActividadesAcreditadas" text NOT NULL,
    "TratamientoDocente" text NOT NULL,
    "Estado" text NOT NULL DEFAULT 'vigente',
    "MotivoAnulacion" text NULL,
    "InstantaneaJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "FechaEmision" text NOT NULL,
    "EmitidoPor" text NOT NULL,
    "EmitidoEn" timestamp with time zone NOT NULL,
    "AnuladoPor" text NULL,
    "AnuladoEn" timestamp with time zone NULL,
    "Version" integer NOT NULL DEFAULT 1,
    CONSTRAINT "PK_ConstanciasTutoria" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_ConstanciasTutoria_Personas_TutorId" FOREIGN KEY ("TutorId") REFERENCES "Personas" ("Id") ON DELETE RESTRICT,
    CONSTRAINT "FK_ConstanciasTutoria_Instrumentos_InformeId" FOREIGN KEY ("InformeId") REFERENCES "Instrumentos" ("Id") ON DELETE RESTRICT,
    CONSTRAINT "CK_ConstanciasTutoria_Estado" CHECK ("Estado" IN ('vigente', 'anulada')),
    CONSTRAINT "CK_ConstanciasTutoria_Correlativo" CHECK ("Correlativo" >= 1 AND "Anio" BETWEEN 2020 AND 2100),
    CONSTRAINT "CK_ConstanciasTutoria_Oficio" CHECK (length(btrim("NumeroOficio")) BETWEEN 3 AND 140),
    CONSTRAINT "CK_ConstanciasTutoria_Anulacion" CHECK (
        ("Estado" = 'vigente' AND "MotivoAnulacion" IS NULL)
        OR ("Estado" = 'anulada' AND "MotivoAnulacion" IS NOT NULL AND length(btrim("MotivoAnulacion")) >= 5))
);

CREATE UNIQUE INDEX "IX_ConstanciasTutoria_CodigoVerificacion" ON "ConstanciasTutoria" ("CodigoVerificacion");
CREATE UNIQUE INDEX "IX_ConstanciasTutoria_NumeroConstancia" ON "ConstanciasTutoria" ("NumeroConstancia");
CREATE UNIQUE INDEX "IX_ConstanciasTutoria_Escuela_Anio_Correlativo" ON "ConstanciasTutoria" ("EscuelaId", "Anio", "Correlativo");
CREATE UNIQUE INDEX "IX_ConstanciasTutoria_Vigente_Tutor_Semestre"
    ON "ConstanciasTutoria" ("TutorId", "SemestreId")
    WHERE "Estado" = 'vigente';
CREATE INDEX "IX_ConstanciasTutoria_Escuela_Semestre" ON "ConstanciasTutoria" ("EscuelaId", "SemestreId");
