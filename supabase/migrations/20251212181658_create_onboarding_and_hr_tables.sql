-- Create onboarding_tasks table
CREATE TABLE IF NOT EXISTS onboarding_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_name TEXT NOT NULL,
  task_description TEXT,
  task_type TEXT CHECK (task_type IN ('profile_completion', 'document_signing', 'training_module', 'custom')),
  is_required BOOLEAN DEFAULT true,
  order_index INTEGER DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Create employee_onboarding table
CREATE TABLE IF NOT EXISTS employee_onboarding (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) NOT NULL,
  task_id UUID REFERENCES onboarding_tasks(id) NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped')),
  assigned_at TIMESTAMPTZ DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(employee_id, task_id)
);

-- Create employee_separations table
CREATE TABLE IF NOT EXISTS employee_separations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) NOT NULL,
  separation_type TEXT NOT NULL CHECK (separation_type IN ('voluntary', 'involuntary', 'leave_of_absence', 'other')),
  separation_reason TEXT,
  separation_date DATE NOT NULL,
  last_day_worked DATE,
  exit_interview_completed BOOLEAN DEFAULT false,
  exit_interview_notes TEXT,
  processed_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Create performance_reviews table
CREATE TABLE IF NOT EXISTS performance_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) NOT NULL,
  reviewer_id UUID REFERENCES auth.users(id) NOT NULL,
  review_period_start DATE NOT NULL,
  review_period_end DATE NOT NULL,
  overall_rating INTEGER CHECK (overall_rating BETWEEN 1 AND 5),
  strengths TEXT,
  areas_for_improvement TEXT,
  goals TEXT,
  feedback TEXT,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'acknowledged')),
  submitted_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Create review_templates table
CREATE TABLE IF NOT EXISTS review_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_name TEXT NOT NULL,
  template_description TEXT,
  template_fields JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Create employee_documents table
CREATE TABLE IF NOT EXISTS employee_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) NOT NULL,
  document_type TEXT NOT NULL CHECK (document_type IN ('id_copy', 'agreement', 'certificate', 'personal', 'other')),
  document_name TEXT NOT NULL,
  document_url TEXT NOT NULL,
  file_size INTEGER,
  uploaded_by UUID REFERENCES auth.users(id),
  is_verified BOOLEAN DEFAULT false,
  verified_by UUID REFERENCES auth.users(id),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Create client_documents table
CREATE TABLE IF NOT EXISTS client_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) NOT NULL,
  site_id UUID REFERENCES job_sites(id),
  document_name TEXT NOT NULL,
  document_url TEXT NOT NULL,
  document_type TEXT,
  file_size INTEGER,
  uploaded_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE onboarding_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_separations ENABLE ROW LEVEL SECURITY;
ALTER TABLE performance_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_documents ENABLE ROW LEVEL SECURITY;

-- RLS Policies for onboarding_tasks
CREATE POLICY "Admins can manage onboarding tasks" ON onboarding_tasks
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

CREATE POLICY "Employees can view onboarding tasks" ON onboarding_tasks
  FOR SELECT USING (true);

-- RLS Policies for employee_onboarding
CREATE POLICY "Employees can view their own onboarding" ON employee_onboarding
  FOR SELECT USING (employee_id = auth.uid());

CREATE POLICY "Admins can manage all onboarding" ON employee_onboarding
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

CREATE POLICY "Employees can update their own onboarding" ON employee_onboarding
  FOR UPDATE USING (employee_id = auth.uid());

-- RLS Policies for employee_separations
CREATE POLICY "Admins can manage separations" ON employee_separations
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- RLS Policies for performance_reviews
CREATE POLICY "Employees can view their own reviews" ON performance_reviews
  FOR SELECT USING (employee_id = auth.uid());

CREATE POLICY "Reviewers can manage reviews they created" ON performance_reviews
  FOR ALL USING (
    reviewer_id = auth.uid() OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor', 'manager')
    )
  );

-- RLS Policies for review_templates
CREATE POLICY "Admins can manage review templates" ON review_templates
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

CREATE POLICY "All can view active templates" ON review_templates
  FOR SELECT USING (is_active = true);

-- RLS Policies for employee_documents
CREATE POLICY "Employees can view their own documents" ON employee_documents
  FOR SELECT USING (employee_id = auth.uid());

CREATE POLICY "Employees can upload their own documents" ON employee_documents
  FOR INSERT WITH CHECK (employee_id = auth.uid());

CREATE POLICY "Admins can manage all employee documents" ON employee_documents
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- RLS Policies for client_documents
CREATE POLICY "Clients can view their own documents" ON client_documents
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM clients
      WHERE clients.id = client_documents.client_id
      AND clients.user_id = auth.uid()
    )
  );

CREATE POLICY "Clients can upload their own documents" ON client_documents
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM clients
      WHERE clients.id = client_documents.client_id
      AND clients.user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage all client documents" ON client_documents
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin')
    )
  );;
