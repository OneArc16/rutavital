-- CreateEnum
CREATE TYPE "tipo_soporte" AS ENUM ('autorizacion', 'orden', 'carne', 'otro');

-- CreateTable
CREATE TABLE "soporte_admision" (
    "id" UUID NOT NULL,
    "admision_id" UUID NOT NULL,
    "sede_id" UUID NOT NULL,
    "tipo" "tipo_soporte" NOT NULL,
    "nombre_original" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "tamano_bytes" INTEGER NOT NULL,
    "hash_sha256" CHAR(64) NOT NULL,
    "clave_objeto" TEXT NOT NULL,
    "subido_por_id" UUID NOT NULL,
    "subido_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "soporte_admision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "soporte_admision_clave_objeto_key" ON "soporte_admision"("clave_objeto");

-- CreateIndex
CREATE INDEX "soporte_admision_admision_id_idx" ON "soporte_admision"("admision_id");

-- AddForeignKey
ALTER TABLE "soporte_admision" ADD CONSTRAINT "soporte_admision_admision_id_fkey" FOREIGN KEY ("admision_id") REFERENCES "admision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Per-sede isolation, like admision.
ALTER TABLE "soporte_admision" ENABLE ROW LEVEL SECURITY;
CREATE POLICY soporte_admision_sede ON "soporte_admision"
  USING (sede_id = app_sede_actual())
  WITH CHECK (sede_id = app_sede_actual());

-- Supports are evidence: the API inserts and reads, never rewrites (default privileges grant UPDATE).
REVOKE UPDATE ON "soporte_admision" FROM rutavital_app;
