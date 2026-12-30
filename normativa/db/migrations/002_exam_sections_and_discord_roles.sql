ALTER TABLE modalities
  ADD COLUMN IF NOT EXISTS required_discord_role_id TEXT,
  ADD COLUMN IF NOT EXISTS granted_discord_role_id TEXT,
  ADD COLUMN IF NOT EXISTS exam_kind TEXT NOT NULL DEFAULT 'general';

UPDATE modalities SET exam_kind='general' WHERE slug IN ('fundamentos','general','practica','criterio');

INSERT INTO modalities (slug,name,description,exam_kind,question_count,time_limit_seconds,min_score)
VALUES
  ('policia','Facción Policía','Evaluación por secciones de normativa general y Policía.','faction',25,1800,80),
  ('ems','Facción EMS','Evaluación por secciones de normativa general y EMS.','faction',25,1800,80),
  ('mecanicos','Facción Mecánicos','Evaluación por secciones de normativa general y Mecánicos.','faction',25,1800,80)
ON CONFLICT (slug) DO UPDATE SET
  name=EXCLUDED.name,description=EXCLUDED.description,exam_kind='faction';

UPDATE modalities SET name='Examen de whitelist',description='Examen general de 25 preguntas organizado por secciones.',question_count=25,time_limit_seconds=1800
WHERE slug='fundamentos';
UPDATE modalities SET enabled=false WHERE slug IN ('general','practica','criterio');
