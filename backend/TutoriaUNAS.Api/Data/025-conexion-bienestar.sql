-- Conexión configurable con la API de otras áreas (hoy, Bienestar Universitario).
-- La clave se guarda cifrada. "PruebaJson" es la respuesta que se muestra mientras la API no está activa; lo consultado en la API no se almacena.

CREATE TABLE "ConexionesExternas" (
    "Area" text NOT NULL,
    "Activa" boolean NOT NULL DEFAULT false,
    "Url" text NOT NULL DEFAULT '',
    "Encabezado" text NOT NULL DEFAULT 'Authorization',
    "ClaveProtegida" text NULL,
    "CamposJson" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "PruebaJson" jsonb NULL,
    "Actualizado" timestamp with time zone NOT NULL,
    "ActualizadoPor" text NOT NULL,
    "Version" integer NOT NULL DEFAULT 1,
    CONSTRAINT "PK_ConexionesExternas" PRIMARY KEY ("Area"),
    CONSTRAINT "CK_ConexionesExternas_Activa" CHECK (NOT "Activa" OR length("Url") > 0)
);
