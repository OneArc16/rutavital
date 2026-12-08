-- CreateEnum
CREATE TYPE "profesion" AS ENUM ('medicina', 'enfermeria', 'odontologia');

-- CreateTable
CREATE TABLE "profesional" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "registro_rethus" TEXT NOT NULL,
    "profesion" "profesion" NOT NULL,
    "especialidad" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "profesional_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "profesional_usuario_id_key" ON "profesional"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "profesional_registro_rethus_key" ON "profesional"("registro_rethus");

-- AddForeignKey
ALTER TABLE "profesional" ADD CONSTRAINT "profesional_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

