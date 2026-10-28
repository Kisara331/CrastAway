-- Additive and repeatable. Run only when CLASSES_ENABLED=true on an isolated test database.
CREATE TABLE IF NOT EXISTS academic_semesters (
 id UUID PRIMARY KEY, user_id UUID NOT NULL, data JSONB NOT NULL,
 UNIQUE(id,user_id)
);
CREATE TABLE IF NOT EXISTS academic_classes (
 id UUID PRIMARY KEY, user_id UUID NOT NULL, semester_id UUID NOT NULL, data JSONB NOT NULL,
 UNIQUE(id,user_id), FOREIGN KEY(semester_id,user_id) REFERENCES academic_semesters(id,user_id)
);
CREATE TABLE IF NOT EXISTS academic_accounts (
 user_id UUID PRIMARY KEY, active_semester_id UUID,
 FOREIGN KEY(active_semester_id,user_id) REFERENCES academic_semesters(id,user_id)
);
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS class_id UUID;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='assignments_owned_class_fk' AND conrelid='assignments'::regclass) THEN
  ALTER TABLE assignments ADD CONSTRAINT assignments_owned_class_fk FOREIGN KEY(class_id,user_id) REFERENCES academic_classes(id,user_id);
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS academic_semesters_owner ON academic_semesters(user_id);
CREATE INDEX IF NOT EXISTS academic_classes_owner ON academic_classes(user_id,semester_id);
CREATE INDEX IF NOT EXISTS assignments_class_owner ON assignments(user_id,class_id);
