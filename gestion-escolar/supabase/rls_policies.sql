-- ============================================================================
-- GESTIÓN ESCOLAR INTEGRAL — E.E.S. N° 45 (PBA)
-- Políticas de Seguridad (RLS) y Trigger de Inmutabilidad de Auditoría
-- Compatible con PostgreSQL 15+ / Supabase
-- ============================================================================

-- 1. Inmutabilidad estricta de audit_log (impide UPDATE y DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log es de solo inserción (inmutable por Ley 25.326 y trazabilidad institucional)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_log;
CREATE TRIGGER trg_audit_no_update
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();

-- 2. Row Level Security (para despliegue en Supabase con auth.uid() / JWT)
-- Helper: obtener rol del usuario autenticado
CREATE OR REPLACE FUNCTION current_app_role() RETURNS text AS $$
  SELECT role FROM users WHERE id = auth.uid() AND status = 'activo' LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_institutional ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_subject ENABLE ROW LEVEL SECURITY;
ALTER TABLE interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- Estudiantes: Conducción, EOE, Preceptores (sus secciones), Docentes (sus materias), Familias (sólo vínculos aprobados)
DROP POLICY IF EXISTS students_read_policy ON students;
CREATE POLICY students_read_policy ON students FOR SELECT USING (
  current_app_role() IN ('conduccion', 'eoe')
  OR (current_app_role() = 'preceptor' AND EXISTS (
    SELECT 1 FROM enrollments e JOIN user_sections us ON us.section_id = e.section_id
    WHERE e.student_id = students.id AND us.user_id = auth.uid()
  ))
  OR (current_app_role() = 'docente' AND EXISTS (
    SELECT 1 FROM enrollments e
    JOIN course_subjects cs ON cs.section_id = e.section_id
    JOIN teaching_assignments ta ON ta.course_subject_id = cs.id AND ta.active = true
    JOIN users u ON u.staff_id = ta.staff_id
    WHERE e.student_id = students.id AND u.id = auth.uid()
  ))
  OR (current_app_role() = 'familia' AND EXISTS (
    SELECT 1 FROM family_links fl
    WHERE fl.student_id = students.id AND fl.user_id = auth.uid() AND fl.status = 'aprobado'
  ))
);

-- Intervenciones EOE: EXCLUSIVAMENTE EOE y Conducción (confidencialidad estricta)
DROP POLICY IF EXISTS interventions_strict_policy ON interventions;
CREATE POLICY interventions_strict_policy ON interventions FOR ALL USING (
  current_app_role() IN ('eoe', 'conduccion')
);

-- Documentos: Normativa sólo Conducción, Docentes y Preceptores; Biblioteca todos los activos
DROP POLICY IF EXISTS documents_read_policy ON documents;
CREATE POLICY documents_read_policy ON documents FOR SELECT USING (
  deleted_at IS NULL AND (
    (area = 'biblioteca' AND current_app_role() IS NOT NULL)
    OR (area = 'normativa' AND current_app_role() IN ('conduccion', 'docente', 'preceptor'))
  )
);

-- Auditoría: sólo Conducción puede leer; el servidor inserta
DROP POLICY IF EXISTS audit_read_policy ON audit_log;
CREATE POLICY audit_read_policy ON audit_log FOR SELECT USING (
  current_app_role() = 'conduccion'
);
