-- DropForeignKey
ALTER TABLE "paciente" DROP CONSTRAINT "paciente_creado_por_id_fkey";

-- DropForeignKey
ALTER TABLE "paciente" DROP CONSTRAINT "paciente_eps_codigo_fkey";

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_eps_codigo_fkey" FOREIGN KEY ("eps_codigo") REFERENCES "catalogo_eps"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

