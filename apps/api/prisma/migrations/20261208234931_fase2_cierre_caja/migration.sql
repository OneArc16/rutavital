-- CreateTable
CREATE TABLE "cierre_caja" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "total_efectivo" DECIMAL(14,2) NOT NULL,
    "total_transferencia_qr" DECIMAL(14,2) NOT NULL,
    "total_datafono" DECIMAL(14,2) NOT NULL,
    "total_electronico" DECIMAL(14,2) NOT NULL,
    "total_anulado" DECIMAL(14,2) NOT NULL,
    "cantidad_recibos" INTEGER NOT NULL,
    "cantidad_anulados" INTEGER NOT NULL,
    "efectivo_contado" DECIMAL(14,2) NOT NULL,
    "diferencia" DECIMAL(14,2) NOT NULL,
    "observaciones" TEXT,
    "creado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cierre_caja_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cierre_caja_sede_id_fecha_idx" ON "cierre_caja"("sede_id", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "cierre_caja_usuario_id_sede_id_fecha_key" ON "cierre_caja"("usuario_id", "sede_id", "fecha");


ALTER TABLE "cierre_caja" ENABLE ROW LEVEL SECURITY;
CREATE POLICY cierre_caja_sede ON "cierre_caja"
  USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual());

-- A closing is a fixed record.
REVOKE UPDATE ON "cierre_caja" FROM rutavital_app;
