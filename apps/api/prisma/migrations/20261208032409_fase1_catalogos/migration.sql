-- AlterEnum
ALTER TYPE "accion_auditoria" ADD VALUE 'importar';

-- CreateTable
CREATE TABLE "catalogo_tipo_documento" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalogo_tipo_documento_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "catalogo_divipola" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,
    "departamento_codigo" CHAR(2) NOT NULL,
    "departamento_nombre" TEXT NOT NULL,

    CONSTRAINT "catalogo_divipola_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "catalogo_cie10" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalogo_cie10_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "catalogo_cups" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalogo_cups_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "catalogo_eps" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,
    "nit" TEXT,
    "regimenes" TEXT,

    CONSTRAINT "catalogo_eps_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "catalogo_ocupacion" (
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalogo_ocupacion_pkey" PRIMARY KEY ("codigo")
);

-- CreateIndex
CREATE INDEX "catalogo_tipo_documento_activo_idx" ON "catalogo_tipo_documento"("activo");

-- CreateIndex
CREATE INDEX "catalogo_divipola_activo_idx" ON "catalogo_divipola"("activo");

-- CreateIndex
CREATE INDEX "catalogo_cie10_activo_idx" ON "catalogo_cie10"("activo");

-- CreateIndex
CREATE INDEX "catalogo_cups_activo_idx" ON "catalogo_cups"("activo");

-- CreateIndex
CREATE INDEX "catalogo_eps_activo_idx" ON "catalogo_eps"("activo");

-- CreateIndex
CREATE INDEX "catalogo_ocupacion_activo_idx" ON "catalogo_ocupacion"("activo");

