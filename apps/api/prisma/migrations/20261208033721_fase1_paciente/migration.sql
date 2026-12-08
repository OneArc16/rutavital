-- CreateEnum
CREATE TYPE "sexo_biologico" AS ENUM ('H', 'M', 'I');

-- CreateEnum
CREATE TYPE "identidad_genero" AS ENUM ('masculino', 'femenino', 'transgenero', 'no_binario', 'otro', 'no_reporta');

-- CreateEnum
CREATE TYPE "regimen" AS ENUM ('contributivo', 'subsidiado', 'especial', 'excepcion', 'no_asegurado');

-- CreateEnum
CREATE TYPE "etnia" AS ENUM ('indigena', 'rrom', 'raizal', 'palenquero', 'afrocolombiano', 'ninguna');

-- CreateEnum
CREATE TYPE "discapacidad" AS ENUM ('ninguna', 'fisica', 'auditiva', 'visual', 'sordoceguera', 'intelectual', 'psicosocial', 'multiple');

-- CreateEnum
CREATE TYPE "zona" AS ENUM ('U', 'R');

-- CreateTable
CREATE TABLE "paciente" (
    "id" UUID NOT NULL,
    "tipo_doc" TEXT NOT NULL,
    "num_doc" TEXT NOT NULL,
    "nombres" TEXT NOT NULL,
    "apellidos" TEXT NOT NULL,
    "fecha_nacimiento" DATE NOT NULL,
    "sexo_biologico" "sexo_biologico" NOT NULL,
    "identidad_genero" "identidad_genero",
    "regimen" "regimen" NOT NULL,
    "eps_codigo" TEXT,
    "etnia" "etnia" NOT NULL,
    "discapacidad" "discapacidad" NOT NULL,
    "municipio_divipola" CHAR(5) NOT NULL,
    "zona" "zona" NOT NULL,
    "telefono" TEXT,
    "email" CITEXT,
    "direccion" TEXT,
    "autorizacion_datos_en" TIMESTAMPTZ NOT NULL,
    "creado_por_id" UUID,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "paciente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acompanante" (
    "id" UUID NOT NULL,
    "paciente_id" UUID NOT NULL,
    "nombre" TEXT NOT NULL,
    "parentesco" TEXT NOT NULL,
    "documento" TEXT,
    "telefono" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acompanante_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paciente_apellidos_nombres_idx" ON "paciente"("apellidos", "nombres");

-- CreateIndex
CREATE UNIQUE INDEX "paciente_tipo_doc_num_doc_key" ON "paciente"("tipo_doc", "num_doc");

-- CreateIndex
CREATE INDEX "acompanante_paciente_id_activo_idx" ON "acompanante"("paciente_id", "activo");

-- AddForeignKey
ALTER TABLE "sede" ADD CONSTRAINT "sede_municipio_divipola_fkey" FOREIGN KEY ("municipio_divipola") REFERENCES "catalogo_divipola"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_tipo_doc_fkey" FOREIGN KEY ("tipo_doc") REFERENCES "catalogo_tipo_documento"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_eps_codigo_fkey" FOREIGN KEY ("eps_codigo") REFERENCES "catalogo_eps"("codigo") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_municipio_divipola_fkey" FOREIGN KEY ("municipio_divipola") REFERENCES "catalogo_divipola"("codigo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acompanante" ADD CONSTRAINT "acompanante_paciente_id_fkey" FOREIGN KEY ("paciente_id") REFERENCES "paciente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

