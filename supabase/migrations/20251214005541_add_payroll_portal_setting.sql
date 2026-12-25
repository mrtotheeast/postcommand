-- Insert default payroll portal setting if it doesn't exist
INSERT INTO system_settings (setting_key, setting_value, description)
VALUES (
  'payroll_portal_url',
  '{"url": ""}'::jsonb,
  'External payroll portal URL for employee access'
)
ON CONFLICT (setting_key) DO NOTHING;

-- Ensure documents table has proper RLS policies
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

-- Policy: Anyone can view active documents
DROP POLICY IF EXISTS "Anyone can view active documents" ON documents;
CREATE POLICY "Anyone can view active documents" ON documents
  FOR SELECT
  USING (is_active = true);

-- Policy: Admins can insert documents
DROP POLICY IF EXISTS "Admins can insert documents" ON documents;
CREATE POLICY "Admins can insert documents" ON documents
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- Policy: Admins can update documents
DROP POLICY IF EXISTS "Admins can update documents" ON documents;
CREATE POLICY "Admins can update documents" ON documents
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- Ensure training_courses table has proper RLS policies
ALTER TABLE training_courses ENABLE ROW LEVEL SECURITY;

-- Policy: Anyone can view active training courses
DROP POLICY IF EXISTS "Anyone can view active training courses" ON training_courses;
CREATE POLICY "Anyone can view active training courses" ON training_courses
  FOR SELECT
  USING (is_active = true);

-- Policy: Admins can manage training courses
DROP POLICY IF EXISTS "Admins can manage training courses" ON training_courses;
CREATE POLICY "Admins can manage training courses" ON training_courses
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- Ensure employee_training table has proper RLS policies
ALTER TABLE employee_training ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view their own training
DROP POLICY IF EXISTS "Users can view their own training" ON employee_training;
CREATE POLICY "Users can view their own training" ON employee_training
  FOR SELECT
  USING (employee_id = auth.uid());

-- Policy: Admins can view all training
DROP POLICY IF EXISTS "Admins can view all training" ON employee_training;
CREATE POLICY "Admins can view all training" ON employee_training
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr', 'manager')
    )
  );

-- Policy: Admins can manage training enrollments
DROP POLICY IF EXISTS "Admins can manage training enrollments" ON employee_training;
CREATE POLICY "Admins can manage training enrollments" ON employee_training
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- Policy: Users can update their own training status
DROP POLICY IF EXISTS "Users can update their own training status" ON employee_training;
CREATE POLICY "Users can update their own training status" ON employee_training
  FOR UPDATE
  USING (employee_id = auth.uid())
  WITH CHECK (employee_id = auth.uid());

-- Create storage bucket for documents if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies for documents bucket
DROP POLICY IF EXISTS "Anyone can view documents" ON storage.objects;
CREATE POLICY "Anyone can view documents" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'documents');

DROP POLICY IF EXISTS "Admins can upload documents" ON storage.objects;
CREATE POLICY "Admins can upload documents" ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'documents' AND
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

DROP POLICY IF EXISTS "Admins can update documents" ON storage.objects;
CREATE POLICY "Admins can update documents" ON storage.objects
  FOR UPDATE
  USING (
    bucket_id = 'documents' AND
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

DROP POLICY IF EXISTS "Admins can delete documents" ON storage.objects;
CREATE POLICY "Admins can delete documents" ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'documents' AND
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );;
