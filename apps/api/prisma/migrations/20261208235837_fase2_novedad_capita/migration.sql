-- CreateEnum
CREATE TYPE "accion_capita" AS ENUM ('verificacion_adres', 'atencion_evento', 'reporte_eps');

-- CreateTable
CREATE TABLE "novedad_capita" (
    "id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "admision_id" UUID NOT NULL,
    "accion" "accion_capita" NOT NULL,
    "resultado" TEXT,
    "fecha_verificacion" DATE,
    "observaciones" TEXT,
    "usuario_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "novedad_capita_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "novedad_capita_admision_id_idx" ON "novedad_capita"("admision_id");

-- AddForeignKey
ALTER TABLE "novedad_capita" ADD CONSTRAINT "novedad_capita_admision_id_fkey" FOREIGN KEY ("admision_id") REFERENCES "admision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "novedad_capita" ENABLE ROW LEVEL SECURITY;
CREATE POLICY novedad_capita_sede ON "novedad_capita"
  USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());
REVOKE UPDATE ON "novedad_capita" FROM rutavital_app;
