-- CreateEnum
CREATE TYPE "tipo_afiliado" AS ENUM ('cotizante', 'beneficiario');

-- CreateEnum
CREATE TYPE "rango_ingreso" AS ENUM ('A', 'B', 'C');

-- CreateEnum
CREATE TYPE "concepto_cobro" AS ENUM ('cuota_moderadora', 'copago');

-- CreateTable
CREATE TABLE "uvb" (
    "anio" INTEGER NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "norma" TEXT NOT NULL,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "uvb_pkey" PRIMARY KEY ("anio")
);

-- CreateTable
CREATE TABLE "tarifa_moderadora" (
    "id" UUID NOT NULL,
    "anio" INTEGER NOT NULL,
    "vigencia_desde" DATE NOT NULL,
    "vigencia_hasta" DATE NOT NULL,
    "regimen" "regimen" NOT NULL,
    "tipo_afiliado" "tipo_afiliado" NOT NULL,
    "rango" "rango_ingreso" NOT NULL,
    "concepto" "concepto_cobro" NOT NULL,
    "valor_uvb" DECIMAL(10,4),
    "valor_pesos" DECIMAL(14,2),
    "tope_evento" DECIMAL(14,2),
    "tope_anual" DECIMAL(14,2),
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "tarifa_moderadora_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tarifa_moderadora_anio_regimen_tipo_afiliado_rango_concepto_key" ON "tarifa_moderadora"("anio", "regimen", "tipo_afiliado", "rango", "concepto");

