-- CreateEnum
CREATE TYPE "tipo_exencion" AS ENUM ('decreto', 'programa', 'otro');

-- CreateTable
CREATE TABLE "exencion" (
    "id" UUID NOT NULL,
    "tipo" "tipo_exencion" NOT NULL,
    "motivo" TEXT NOT NULL,
    "norma" TEXT NOT NULL,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE NOT NULL,
    "regimen" "regimen",
    "tipo_atencion" "tipo_atencion",
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exencion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exencion_vigencia_desde_vigencia_hasta_idx" ON "exencion"("vigencia_desde", "vigencia_hasta");

