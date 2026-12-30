-- Read-only. One candidate per school, learner and period, even for multiple exam types.
WITH candidates AS (
  SELECT s.school_id, s.id AS student_id, s.level, s.class_section,
         e.academic_year, e.term,
         bool_and(e.class_level IS NOT DISTINCT FROM s.level AND
           (nullif(trim(e.class_section),'') IS NULL OR e.class_section = s.class_section)) AS consistent
  FROM students s JOIN exam_registrations e ON e.student_id = s.id
  WHERE e.academic_year = '2026/2027' AND e.term = 'Term 1'
    AND s.status = 'Active' AND e.status = 'Registered - Hall Pass Valid'
  GROUP BY s.school_id,s.id,s.level,s.class_section,e.academic_year,e.term
), review AS (
  SELECT x.*, CASE
    WHEN EXISTS (SELECT 1 FROM class_registrations c WHERE c.student_id=x.student_id
      AND c.academic_year=x.academic_year AND c.term=x.term
      AND c.school_id=x.school_id AND c.status IN ('Active','Enrolled')
      AND c.report_scope_verified AND c.period_id IS NOT NULL AND c.class_catalog_id IS NOT NULL
      AND c.class_level=x.level AND c.class_section=x.class_section
      AND c.subclass_catalog_id IS NOT NULL) THEN 'linked'
    WHEN EXISTS (SELECT 1 FROM class_registrations c WHERE c.student_id=x.student_id
      AND c.academic_year=x.academic_year AND c.term=x.term) THEN 'existing_review'
    WHEN x.consistent AND nullif(trim(x.class_section),'') IS NOT NULL
      AND EXISTS (SELECT 1 FROM academic_settings a WHERE a.id=1 AND a.academic_year=x.academic_year AND a.academic_term=x.term)
      AND 1 = (SELECT count(*) FROM academic_catalog l
        JOIN academic_catalog b ON b.school_id=l.school_id AND b.kind='subclass' AND b.is_active
          AND b.parent_name=l.name AND b.name=x.class_section
        WHERE l.school_id=x.school_id AND l.kind='class' AND l.is_active AND l.name=x.level)
      AND 1 = (SELECT count(*) FROM academic_report_periods p
        JOIN academic_catalog y ON p.year_catalog_id=y.id AND y.school_id=p.school_id AND y.is_active
        JOIN academic_catalog t ON p.term_catalog_id=t.id AND t.school_id=p.school_id AND t.is_active
        WHERE p.school_id=x.school_id AND y.kind='year' AND y.name=x.academic_year
          AND t.kind='term' AND t.name=x.term AND t.parent_name=y.name)
      THEN 'missing_ready'
    ELSE 'missing_review' END AS finding
  FROM candidates x
)
SELECT school_id, finding, count(*) AS learners FROM review GROUP BY school_id, finding;
