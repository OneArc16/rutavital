-- CreateTable
CREATE TABLE "cargue_poblacion" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "periodo" CHAR(7) NOT NULL,
    "archivo" TEXT NOT NULL,
    "total_registros" INTEGER NOT NULL,
    "altas" INTEGER NOT NULL,
    "bajas" INTEGER NOT NULL,
    "cargado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cargue_poblacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "poblacion_asignada" (
    "id" BIGSERIAL NOT NULL,
    "cargue_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "periodo" CHAR(7) NOT NULL,
    "tipo_doc" TEXT NOT NULL,
    "num_doc" TEXT NOT NULL,
    "nombres" TEXT,
    "fecha_nacimiento" DATE,
    "sexo" TEXT,
    "municipio" CHAR(5),

    CONSTRAINT "poblacion_asignada_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cargue_poblacion_contrato_id_periodo_key" ON "cargue_poblacion"("contrato_id", "periodo");

-- CreateIndex
CREATE INDEX "poblacion_asignada_tipo_doc_num_doc_periodo_idx" ON "poblacion_asignada"("tipo_doc", "num_doc", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "poblacion_asignada_cargue_id_tipo_doc_num_doc_key" ON "poblacion_asignada"("cargue_id", "tipo_doc", "num_doc");

-- AddForeignKey
ALTER TABLE "cargue_poblacion" ADD CONSTRAINT "cargue_poblacion_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "poblacion_asignada" ADD CONSTRAINT "poblacion_asignada_cargue_id_fkey" FOREIGN KEY ("cargue_id") REFERENCES "cargue_poblacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

