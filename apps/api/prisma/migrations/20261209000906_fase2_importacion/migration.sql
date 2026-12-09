-- CreateEnum
CREATE TYPE "tipo_importacion" AS ENUM ('pacientes');

-- CreateEnum
CREATE TYPE "estado_lote" AS ENUM ('borrador', 'en_proceso', 'completado', 'fallido', 'revertido');

-- CreateEnum
CREATE TYPE "opcion_duplicados" AS ENUM ('omitir', 'actualizar');

-- CreateTable
CREATE TABLE "lote_importacion" (
    "id" UUID NOT NULL,
    "tipo" "tipo_importacion" NOT NULL,
    "archivo" TEXT NOT NULL,
    "clave_objeto" TEXT NOT NULL,
    "estado" "estado_lote" NOT NULL DEFAULT 'borrador',
    "total_filas" INTEGER NOT NULL,
    "validas" INTEGER NOT NULL,
    "existentes" INTEGER NOT NULL,
    "rechazadas" INTEGER NOT NULL,
    "opcion_duplicados" "opcion_duplicados",
    "creados" INTEGER NOT NULL DEFAULT 0,
    "actualizados" INTEGER NOT NULL DEFAULT 0,
    "omitidos" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "usuario_id" UUID NOT NULL,
    "sede_id" UUID,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesado_en" TIMESTAMPTZ,
    "revertido_en" TIMESTAMPTZ,

    CONSTRAINT "lote_importacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lote_error" (
    "id" BIGSERIAL NOT NULL,
    "lote_id" UUID NOT NULL,
    "fila" INTEGER NOT NULL,
    "campo" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,

    CONSTRAINT "lote_error_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lote_importacion_tipo_creado_en_idx" ON "lote_importacion"("tipo", "creado_en");

-- CreateIndex
CREATE INDEX "lote_error_lote_id_fila_idx" ON "lote_error"("lote_id", "fila");

-- AddForeignKey
ALTER TABLE "lote_error" ADD CONSTRAINT "lote_error_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lote_importacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

