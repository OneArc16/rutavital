-- T8: reverting a patient import batch. The API role has no DELETE on paciente; this owner
-- function is the only path to remove patients, and only those created by a completed batch
-- whose patients (created or updated) have no admission in any sede.
CREATE FUNCTION revertir_lote_pacientes(p_lote uuid)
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
  IF v_estado <> 'completado' THEN
    RAISE EXCEPTION 'lote_no_completado' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM admision a JOIN lote_registro r ON r.paciente_id = a.paciente_id WHERE r.lote_id = p_lote
  ) THEN
    RAISE EXCEPTION 'lote_con_atenciones' USING ERRCODE = 'check_violation';
  END IF;

  DELETE FROM acompanante
    WHERE paciente_id IN (SELECT paciente_id FROM lote_registro WHERE lote_id = p_lote AND accion = 'creado');
  DELETE FROM paciente
    WHERE id IN (SELECT paciente_id FROM lote_registro WHERE lote_id = p_lote AND accion = 'creado');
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

REVOKE ALL ON FUNCTION revertir_lote_pacientes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION revertir_lote_pacientes(uuid) TO rutavital_app;
