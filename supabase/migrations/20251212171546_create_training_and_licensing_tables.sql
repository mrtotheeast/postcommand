-- Training Courses table
CREATE TABLE IF NOT EXISTS training_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  category TEXT CHECK (category IN ('safety', 'compliance', 'skills', 'policy', 'other')),
  duration_minutes INTEGER,
  is_required BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  content_url TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Employee Training (enrollment and progress)
CREATE TABLE IF NOT EXISTS employee_training (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id),
  course_id UUID REFERENCES training_courses(id) ON DELETE CASCADE,
  status TEXT DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed', 'expired')),
  enrolled_at TIMESTAMPTZ DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  certificate_url TEXT,
  expiry_date DATE,
  assigned_by UUID REFERENCES auth.users(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(employee_id, course_id)
);

-- State Licensing Information
CREATE TABLE IF NOT EXISTS state_licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_code TEXT NOT NULL UNIQUE CHECK (length(state_code) = 2),
  state_name TEXT NOT NULL,
  license_number TEXT,
  license_type TEXT,
  issuing_authority TEXT,
  license_details TEXT,
  requirements TEXT,
  renewal_info TEXT,
  official_website_url TEXT,
  is_active BOOLEAN DEFAULT true,
  priority INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Incident Report Drafts (for autosave)
CREATE TABLE IF NOT EXISTS incident_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id),
  draft_data JSONB NOT NULL,
  last_saved_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(employee_id)
);

-- Enable RLS
ALTER TABLE training_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_training ENABLE ROW LEVEL SECURITY;
ALTER TABLE state_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_drafts ENABLE ROW LEVEL SECURITY;

-- RLS Policies for training_courses
CREATE POLICY "Anyone can view active training courses"
  ON training_courses FOR SELECT
  USING (is_active = true);

CREATE POLICY "Admins can manage training courses"
  ON training_courses FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

-- RLS Policies for employee_training
CREATE POLICY "Employees can view their own training"
  ON employee_training FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Admins can view all training records"
  ON employee_training FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr', 'supervisor')
    )
  );

CREATE POLICY "Admins can manage training assignments"
  ON employee_training FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'hr')
    )
  );

CREATE POLICY "Employees can update their own training progress"
  ON employee_training FOR UPDATE
  USING (employee_id = auth.uid())
  WITH CHECK (employee_id = auth.uid());

-- RLS Policies for state_licenses
CREATE POLICY "Anyone can view active state licenses"
  ON state_licenses FOR SELECT
  USING (is_active = true);

CREATE POLICY "Admins can manage state licenses"
  ON state_licenses FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin')
    )
  );

-- RLS Policies for incident_drafts
CREATE POLICY "Employees can manage their own drafts"
  ON incident_drafts FOR ALL
  USING (employee_id = auth.uid())
  WITH CHECK (employee_id = auth.uid());

-- Insert default state licenses (prioritizing MD, DC, VA, PA)
INSERT INTO state_licenses (state_code, state_name, priority, official_website_url) VALUES
  ('MD', 'Maryland', 1, 'https://www.dllr.state.md.us/license/psi/'),
  ('DC', 'District of Columbia', 2, 'https://dcra.dc.gov/'),
  ('VA', 'Virginia', 3, 'https://www.dcjs.virginia.gov/'),
  ('PA', 'Pennsylvania', 4, 'https://www.psp.pa.gov/'),
  ('AL', 'Alabama', 0, 'https://www.alabamainteractive.org/'),
  ('AK', 'Alaska', 0, 'https://www.commerce.alaska.gov/'),
  ('AZ', 'Arizona', 0, 'https://dps.az.gov/'),
  ('AR', 'Arkansas', 0, 'https://www.ark.org/'),
  ('CA', 'California', 0, 'https://www.bsis.ca.gov/'),
  ('CO', 'Colorado', 0, 'https://www.colorado.gov/'),
  ('CT', 'Connecticut', 0, 'https://portal.ct.gov/'),
  ('DE', 'Delaware', 0, 'https://dsp.delaware.gov/'),
  ('FL', 'Florida', 0, 'https://www.fldfs.com/'),
  ('GA', 'Georgia', 0, 'https://sos.ga.gov/'),
  ('HI', 'Hawaii', 0, 'https://cca.hawaii.gov/'),
  ('ID', 'Idaho', 0, 'https://isp.idaho.gov/'),
  ('IL', 'Illinois', 0, 'https://www.idfpr.com/'),
  ('IN', 'Indiana', 0, 'https://www.in.gov/'),
  ('IA', 'Iowa', 0, 'https://dps.iowa.gov/'),
  ('KS', 'Kansas', 0, 'https://www.kansas.gov/'),
  ('KY', 'Kentucky', 0, 'https://kentuckystatepolice.org/'),
  ('LA', 'Louisiana', 0, 'https://www.lsp.org/'),
  ('ME', 'Maine', 0, 'https://www.maine.gov/'),
  ('MA', 'Massachusetts', 0, 'https://www.mass.gov/'),
  ('MI', 'Michigan', 0, 'https://www.michigan.gov/'),
  ('MN', 'Minnesota', 0, 'https://mn.gov/'),
  ('MS', 'Mississippi', 0, 'https://www.ms.gov/'),
  ('MO', 'Missouri', 0, 'https://dps.mo.gov/'),
  ('MT', 'Montana', 0, 'https://mt.gov/'),
  ('NE', 'Nebraska', 0, 'https://nebraska.gov/'),
  ('NV', 'Nevada', 0, 'https://nv.gov/'),
  ('NH', 'New Hampshire', 0, 'https://www.nh.gov/'),
  ('NJ', 'New Jersey', 0, 'https://www.nj.gov/'),
  ('NM', 'New Mexico', 0, 'https://www.newmexico.gov/'),
  ('NY', 'New York', 0, 'https://www.dos.ny.gov/'),
  ('NC', 'North Carolina', 0, 'https://www.nc.gov/'),
  ('ND', 'North Dakota', 0, 'https://www.nd.gov/'),
  ('OH', 'Ohio', 0, 'https://ohio.gov/'),
  ('OK', 'Oklahoma', 0, 'https://www.ok.gov/'),
  ('OR', 'Oregon', 0, 'https://www.oregon.gov/'),
  ('RI', 'Rhode Island', 0, 'https://www.ri.gov/'),
  ('SC', 'South Carolina', 0, 'https://sc.gov/'),
  ('SD', 'South Dakota', 0, 'https://sd.gov/'),
  ('TN', 'Tennessee', 0, 'https://www.tn.gov/'),
  ('TX', 'Texas', 0, 'https://www.texas.gov/'),
  ('UT', 'Utah', 0, 'https://www.utah.gov/'),
  ('VT', 'Vermont', 0, 'https://www.vermont.gov/'),
  ('WA', 'Washington', 0, 'https://www.wa.gov/'),
  ('WV', 'West Virginia', 0, 'https://www.wv.gov/'),
  ('WI', 'Wisconsin', 0, 'https://www.wisconsin.gov/'),
  ('WY', 'Wyoming', 0, 'https://www.wyo.gov/')
ON CONFLICT (state_code) DO NOTHING;;
