-- Create PTO requests table (enhanced version of time_off_requests)
CREATE TABLE IF NOT EXISTS pto_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  hours_requested NUMERIC NOT NULL,
  request_type TEXT DEFAULT 'pto' CHECK (request_type IN ('pto', 'sick', 'vacation', 'personal')),
  reason TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'cancelled')),
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS on pto_requests
ALTER TABLE pto_requests ENABLE ROW LEVEL SECURITY;

-- RLS policies for pto_requests
CREATE POLICY "Employees can view their own PTO requests"
  ON pto_requests FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Employees can create their own PTO requests"
  ON pto_requests FOR INSERT
  WITH CHECK (employee_id = auth.uid());

CREATE POLICY "Admins can view all PTO requests"
  ON pto_requests FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "Admins can update PTO requests"
  ON pto_requests FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

-- Create shift templates table
CREATE TABLE IF NOT EXISTS shift_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_hours NUMERIC,
  position TEXT,
  is_active BOOLEAN DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS on shift_templates
ALTER TABLE shift_templates ENABLE ROW LEVEL SECURITY;

-- RLS policies for shift_templates
CREATE POLICY "Admins can manage shift templates"
  ON shift_templates FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "Employees can view shift templates"
  ON shift_templates FOR SELECT
  USING (is_active = true);

-- Create employee_sites table (for site eligibility)
CREATE TABLE IF NOT EXISTS employee_sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  site_id UUID REFERENCES job_sites(id) ON DELETE CASCADE,
  is_eligible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(employee_id, site_id)
);

-- Enable RLS on employee_sites
ALTER TABLE employee_sites ENABLE ROW LEVEL SECURITY;

-- RLS policies for employee_sites
CREATE POLICY "Admins can manage employee sites"
  ON employee_sites FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "Employees can view their own site eligibility"
  ON employee_sites FOR SELECT
  USING (employee_id = auth.uid());

-- Add missing columns to schedules table if they don't exist
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='schedules' AND column_name='position') THEN
    ALTER TABLE schedules ADD COLUMN position TEXT;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='schedules' AND column_name='pay_rate') THEN
    ALTER TABLE schedules ADD COLUMN pay_rate NUMERIC;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='schedules' AND column_name='template_id') THEN
    ALTER TABLE schedules ADD COLUMN template_id UUID REFERENCES shift_templates(id);
  END IF;
END $$;

-- Add indexes for performance
CREATE INDEX IF NOT EXISTS idx_pto_requests_employee_id ON pto_requests(employee_id);
CREATE INDEX IF NOT EXISTS idx_pto_requests_status ON pto_requests(status);
CREATE INDEX IF NOT EXISTS idx_pto_requests_dates ON pto_requests(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_shift_templates_active ON shift_templates(is_active);
CREATE INDEX IF NOT EXISTS idx_employee_sites_employee ON employee_sites(employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_sites_site ON employee_sites(site_id);
CREATE INDEX IF NOT EXISTS idx_schedules_employee_dates ON schedules(employee_id, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_schedules_site_dates ON schedules(job_site_id, start_time, end_time);;
