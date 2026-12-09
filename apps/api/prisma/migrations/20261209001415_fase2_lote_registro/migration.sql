-- CreateEnum
CREATE TYPE "accion_lote" AS ENUM ('creado', 'actualizado');

-- CreateTable
CREATE TABLE "lote_registro" (
    "id" BIGSERIAL NOT NULL,
    "lote_id" UUID NOT NULL,
    "paciente_id" UUID NOT NULL,
    "accion" "accion_lote" NOT NULL,
    "antes" JSONB,

    CONSTRAINT "lote_registro_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lote_registro_lote_id_idx" ON "lote_registro"("lote_id");

-- AddForeignKey
ALTER TABLE "lote_registro" ADD CONSTRAINT "lote_registro_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lote_importacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

