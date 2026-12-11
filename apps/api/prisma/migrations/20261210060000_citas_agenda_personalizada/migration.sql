-- Citas S10-S12: agenda modality (presencial / teleconsulta) and minutes per consultation from 5 to 240 in steps of 5.

-- CreateEnum
CREATE TYPE "modalidad_agenda" AS ENUM ('presencial', 'teleconsulta');

-- AlterTable
ALTER TABLE "agenda_generacion" ADD COLUMN     "modalidad" "modalidad_agenda" NOT NULL DEFAULT 'presencial';

-- AlterTable
ALTER TABLE "cupo" ADD COLUMN     "modalidad" "modalidad_agenda" NOT NULL DEFAULT 'presencial';


ALTER TABLE "agenda_generacion" DROP CONSTRAINT "agenda_generacion_duracion";
ALTER TABLE "agenda_generacion" ADD CONSTRAINT "agenda_generacion_duracion" CHECK (duracion_minutos BETWEEN 5 AND 240 AND duracion_minutos % 5 = 0);
