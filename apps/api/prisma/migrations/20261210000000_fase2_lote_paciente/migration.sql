-- T8 fix: the batch that created a patient is recorded on the patient itself and can never change,
-- so reverting a batch cannot be steered to other patients through rows the API role can write
-- (lote_registro, lote_importacion). A batch that failed partway can be reverted too.

ALTER TABLE "paciente" ADD COLUMN "lote_id" UUID;
CREATE INDEX "paciente_lote_id_idx" ON "paciente"("lote_id");
ALTER TABLE "paciente" ADD CONSTRAINT "paciente_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lote_importacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Patients imported before this migration: the first record that claims their creation.
UPDATE paciente p SET lote_id = r.lote_id
  FROM (SELECT DISTINCT ON (paciente_id) paciente_id, lote_id FROM lote_registro WHERE accion = 'creado' ORDER BY paciente_id, id) r
 WHERE r.paciente_id = p.id;

CREATE FUNCTION paciente_lote_inmutable() RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  RAISE EXCEPTION 'lote_inmutable' USING ERRCODE = 'check_violation';
END;
$fn$;

CREATE TRIGGER paciente_lote_inmutable
  BEFORE UPDATE OF lote_id ON paciente
  FOR EACH ROW WHEN (OLD.lote_id IS DISTINCT FROM NEW.lote_id)
  EXECUTE FUNCTION paciente_lote_inmutable();

CREATE OR REPLACE FUNCTION revertir_lote_pacientes(p_lote uuid)
RETURNS TABLE (eliminados integer, restaurados integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_estado estado_lote;
  v_eliminados integer;
  v_restaurados integer;
BEGIN
  SELECT estado INTO v_estado FROM lote_importacion WHERE id = p_lote AND tipo = 'pacientes' FOR UPDATE;
  IF v_estado IS NULL THEN
    RAISE EXCEPTION 'lote_no_encontrado' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_estado NOT IN ('completado', 'fallido') THEN
    RAISE EXCEPTION 'lote_no_completado' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM admision a JOIN paciente p ON p.id = a.paciente_id WHERE p.lote_id = p_lote)
     OR EXISTS (
       SELECT 1 FROM admision a JOIN lote_registro r ON r.paciente_id = a.paciente_id
        WHERE r.lote_id = p_lote AND r.accion = 'actualizado'
     ) THEN
    RAISE EXCEPTION 'lote_con_atenciones' USING ERRCODE = 'check_violation';
  END IF;

  -- Only patients whose immutable lote_id is this batch; lote_registro is never trusted for deletion.
  DELETE FROM acompanante WHERE paciente_id IN (SELECT id FROM paciente WHERE lote_id = p_lote);
  DELETE FROM paciente WHERE lote_id = p_lote;
  GET DIAGNOSTICS v_eliminados = ROW_COUNT;

  UPDATE paciente p
     SET telefono = r.antes->>'telefono',
         email = (r.antes->>'email')::citext,
         direccion = r.antes->>'direccion',
         actualizado_en = now()
    FROM lote_registro r
   WHERE r.lote_id = p_lote AND r.accion = 'actualizado' AND r.paciente_id = p.id;
  GET DIAGNOSTICS v_restaurados = ROW_COUNT;

  UPDATE lote_importacion SET estado = 'revertido', revertido_en = now() WHERE id = p_lote;
  RETURN QUERY SELECT v_eliminados, v_restaurados;
END;
$fn$;
