-- DropForeignKey
ALTER TABLE "admision" DROP CONSTRAINT "admision_exencion_id_fkey";

-- AddForeignKey
ALTER TABLE "admision" ADD CONSTRAINT "admision_exencion_id_fkey" FOREIGN KEY ("exencion_id") REFERENCES "exencion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

