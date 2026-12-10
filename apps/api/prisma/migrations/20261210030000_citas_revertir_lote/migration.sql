-- Citas: reverting a patient import refuses while a patient the batch created has appointments,
-- instead of failing on the cita foreign key.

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
  -- Citas: a patient the batch created may already hold appointments (the FK would reject the delete).
  IF EXISTS (SELECT 1 FROM cita c JOIN paciente p ON p.id = c.paciente_id WHERE p.lote_id = p_lote) THEN
    RAISE EXCEPTION 'lote_con_citas' USING ERRCODE = 'check_violation';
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
