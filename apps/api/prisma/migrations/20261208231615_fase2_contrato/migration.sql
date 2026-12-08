-- CreateEnum
CREATE TYPE "modalidad_contrato" AS ENUM ('capita', 'evento', 'pgp');

-- AlterTable
ALTER TABLE "admision" ADD COLUMN     "contrato_id" UUID,
ADD COLUMN     "cucon" TEXT,
ADD COLUMN     "modalidad_contrato" "modalidad_contrato";

-- CreateTable
CREATE TABLE "contrato" (
    "id" UUID NOT NULL,
    "eps_codigo" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "cucon" TEXT NOT NULL,
    "modalidad" "modalidad_contrato" NOT NULL,
    "regimen" "regimen" NOT NULL,
    "fecha_inicio" DATE NOT NULL,
    "fecha_fin" DATE NOT NULL,
    "valor_mensual" DECIMAL(16,2),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contrato_sede" (
    "contrato_id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,

    CONSTRAINT "contrato_sede_pkey" PRIMARY KEY ("contrato_id","sede_id")
);

-- CreateTable
CREATE TABLE "contrato_servicio" (
    "contrato_id" UUID NOT NULL,
    "codigo_cups" TEXT NOT NULL,

    CONSTRAINT "contrato_servicio_pkey" PRIMARY KEY ("contrato_id","codigo_cups")
);

-- CreateIndex
CREATE INDEX "contrato_eps_codigo_regimen_fecha_inicio_fecha_fin_idx" ON "contrato"("eps_codigo", "regimen", "fecha_inicio", "fecha_fin");

-- CreateIndex
CREATE UNIQUE INDEX "contrato_eps_codigo_numero_key" ON "contrato"("eps_codigo", "numero");

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato" ADD CONSTRAINT "contrato_eps_codigo_fkey" FOREIGN KEY ("eps_codigo") REFERENCES "catalogo_eps"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_sede" ADD CONSTRAINT "contrato_sede_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_sede" ADD CONSTRAINT "contrato_sede_sede_id_fkey" FOREIGN KEY ("sede_id") REFERENCES "sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_servicio" ADD CONSTRAINT "contrato_servicio_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contrato_servicio" ADD CONSTRAINT "contrato_servicio_codigo_cups_fkey" FOREIGN KEY ("codigo_cups") REFERENCES "catalogo_cups"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Link rows the administrator replaces when editing a contract (default privileges grant no DELETE).
GRANT DELETE ON "contrato_sede", "contrato_servicio" TO rutavital_app;
