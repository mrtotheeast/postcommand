-- Enhance audit_logs table with before/after values
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS severity TEXT DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical'));

-- Create ai_analysis_logs table for AI-detected anomalies
CREATE TABLE IF NOT EXISTS ai_analysis_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_type TEXT NOT NULL CHECK (analysis_type IN ('audit_anomaly', 'scheduling_suggestion', 'policy_qa', 'incident_rewrite', 'analytics_insight', 'licensing_update')),
  input_data JSONB,
  output_data JSONB,
  confidence_score NUMERIC(3,2),
  flagged_as_suspicious BOOLEAN DEFAULT false,
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Create client_portal_access table
CREATE TABLE IF NOT EXISTS client_portal_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) NOT NULL,
  access_type TEXT NOT NULL CHECK (access_type IN ('incident_reports', 'on_duty_list', 'invoices', 'schedules', 'documents', 'project_overview')),
  is_enabled BOOLEAN DEFAULT true,
  configured_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(client_id, access_type)
);

-- Create on_duty_employees view for clients
CREATE OR REPLACE VIEW on_duty_employees AS
SELECT 
  ts.id,
  ts.employee_id,
  p.first_name,
  p.last_name,
  p.phone,
  s.position,
  js.id as site_id,
  js.name as site_name,
  js.client_id,
  ts.clock_in,
  ts.clock_in_latitude,
  ts.clock_in_longitude
FROM timesheets ts
JOIN profiles p ON p.id = ts.employee_id
JOIN schedules s ON s.id = ts.schedule_id
JOIN job_sites js ON js.id = s.job_site_id
WHERE ts.clock_in IS NOT NULL 
  AND ts.clock_out IS NULL
  AND ts.status = 'pending';

-- Create project_assignments table for client portal
CREATE TABLE IF NOT EXISTS project_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) NOT NULL,
  site_id UUID REFERENCES job_sites(id),
  project_name TEXT NOT NULL,
  project_description TEXT,
  start_date DATE,
  end_date DATE,
  status TEXT DEFAULT 'active' CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  progress_percentage INTEGER DEFAULT 0 CHECK (progress_percentage BETWEEN 0 AND 100),
  assigned_personnel JSONB DEFAULT '[]'::jsonb,
  tasks JSONB DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE ai_analysis_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_portal_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_assignments ENABLE ROW LEVEL SECURITY;

-- RLS Policies for ai_analysis_logs
CREATE POLICY "Admins can view all AI analysis logs" ON ai_analysis_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin')
    )
  );

CREATE POLICY "System can insert AI analysis logs" ON ai_analysis_logs
  FOR INSERT WITH CHECK (true);

-- RLS Policies for client_portal_access
CREATE POLICY "Admins can manage client portal access" ON client_portal_access
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin')
    )
  );

CREATE POLICY "Clients can view their own access settings" ON client_portal_access
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM clients
      WHERE clients.id = client_portal_access.client_id
      AND clients.user_id = auth.uid()
    )
  );

-- RLS Policies for project_assignments
CREATE POLICY "Clients can view their own projects" ON project_assignments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM clients
      WHERE clients.id = project_assignments.client_id
      AND clients.user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage all projects" ON project_assignments
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin')
    )
  );

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_employee_onboarding_employee ON employee_onboarding(employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_onboarding_status ON employee_onboarding(status);
CREATE INDEX IF NOT EXISTS idx_performance_reviews_employee ON performance_reviews(employee_id);
CREATE INDEX IF NOT EXISTS idx_performance_reviews_reviewer ON performance_reviews(reviewer_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_logs_type ON ai_analysis_logs(analysis_type);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_logs_flagged ON ai_analysis_logs(flagged_as_suspicious);
CREATE INDEX IF NOT EXISTS idx_client_portal_access_client ON client_portal_access(client_id);
CREATE INDEX IF NOT EXISTS idx_project_assignments_client ON project_assignments(client_id);;
