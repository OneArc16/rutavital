-- AlterTable
ALTER TABLE "sesion" ADD COLUMN     "refresh_hash_anterior" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "sesion_refresh_hash_anterior_key" ON "sesion"("refresh_hash_anterior");

