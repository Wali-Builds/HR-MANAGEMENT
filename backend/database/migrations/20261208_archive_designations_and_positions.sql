-- The current schema already has deleted_at on both tables.
-- The generated active-code columns depend only on deleted_at and the code,
-- avoiding the cascading foreign-key columns company_id and department_id.

-- Keep linked positions in sync for designations archived before this change.
UPDATE positions p
INNER JOIN designations d
  ON d.designation_id = p.designation_id
SET
  p.deleted_at = d.deleted_at,
  p.position_status = 'INACTIVE',
  p.effective_to = COALESCE(p.effective_to, DATE(d.deleted_at))
WHERE d.deleted_at IS NOT NULL
  AND p.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM position_assignments pa
    WHERE pa.position_id = p.position_id
      AND pa.is_current = 1
      AND (pa.effective_to IS NULL OR pa.effective_to >= CURRENT_DATE)
  );

-- Archived codes become NULL in the unique index and can be reused.
ALTER TABLE designations
  DROP INDEX uq_department_designation_code,
  ADD COLUMN active_designation_code VARCHAR(50) COLLATE utf8mb4_unicode_ci
    GENERATED ALWAYS AS (
      CASE WHEN deleted_at IS NULL THEN designation_code ELSE NULL END
    ) STORED,
  ADD UNIQUE KEY uq_active_department_designation_code
    (company_id, department_id, active_designation_code);

ALTER TABLE positions
  DROP INDEX uq_position_code,
  ADD COLUMN active_position_code VARCHAR(60) COLLATE utf8mb4_unicode_ci
    GENERATED ALWAYS AS (
      CASE WHEN deleted_at IS NULL THEN position_code ELSE NULL END
    ) STORED,
  ADD UNIQUE KEY uq_active_department_position_code
    (company_id, department_id, active_position_code);
