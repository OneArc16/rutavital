-- AlterTable
ALTER TABLE "usuario" ADD COLUMN     "totp_activo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totp_secret_cifrado" TEXT,
ADD COLUMN     "totp_ultimo_paso" INTEGER;

