-- AlterTable
ALTER TABLE "admision" ADD COLUMN     "cobro_concepto" "concepto_cobro",
ADD COLUMN     "cobro_exonerado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cobro_motivo" TEXT,
ADD COLUMN     "cobro_pendiente" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cobro_valor" DECIMAL(14,2),
ADD COLUMN     "exencion_id" UUID,
ADD COLUMN     "rango_ingreso" "rango_ingreso",
ADD COLUMN     "tipo_afiliado" "tipo_afiliado";

-- AlterTable
ALTER TABLE "paciente" ADD COLUMN     "rango_ingreso" "rango_ingreso",
ADD COLUMN     "tipo_afiliado" "tipo_afiliado";

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_exencion_id_fkey" FOREIGN KEY ("exencion_id") REFERENCES "exencion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

