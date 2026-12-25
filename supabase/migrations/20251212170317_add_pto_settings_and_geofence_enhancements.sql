-- Create PTO settings table
CREATE TABLE IF NOT EXISTS pto_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accrual_rate NUMERIC DEFAULT 0.04, -- hours per hour worked
  accrual_frequency TEXT DEFAULT 'per_hour' CHECK (accrual_frequency IN ('per_hour', 'per_pay_period', 'annual')),
  annual_reset_date TEXT, -- e.g., '01-01' for January 1st
  minimum_balance NUMERIC DEFAULT 40,
  maximum_balance NUMERIC DEFAULT 200,
  carryover_cap NUMERIC DEFAULT 80,
  allow_negative_balance BOOLEAN DEFAULT false,
  require_advance_notice_days INTEGER DEFAULT 7,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default PTO settings
INSERT INTO pto_settings (id, accrual_rate, annual_reset_date, minimum_balance, maximum_balance, carryover_cap)
VALUES (gen_random_uuid(), 0.04, '01-01', 40, 200, 80)
ON CONFLICT DO NOTHING;

-- Enable RLS on pto_settings
ALTER TABLE pto_settings ENABLE ROW LEVEL SECURITY;

-- RLS policies for pto_settings
CREATE POLICY "Everyone can view PTO settings"
  ON pto_settings FOR SELECT
  USING (true);

CREATE POLICY "Only super admins can modify PTO settings"
  ON pto_settings FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'super_admin'
    )
  );

-- Enhance pto_balances table with additional fields
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='pto_balances' AND column_name='last_reset_date') THEN
    ALTER TABLE pto_balances ADD COLUMN last_reset_date DATE;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='pto_balances' AND column_name='pending_hours') THEN
    ALTER TABLE pto_balances ADD COLUMN pending_hours NUMERIC DEFAULT 0;
  END IF;
END $$;

-- Enable RLS on pto_balances
ALTER TABLE pto_balances ENABLE ROW LEVEL SECURITY;

-- RLS policies for pto_balances
CREATE POLICY "Employees can view their own PTO balance"
  ON pto_balances FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Admins can view all PTO balances"
  ON pto_balances FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "Admins can update PTO balances"
  ON pto_balances FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

-- Add geofence settings to job_sites if not exists
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='job_sites' AND column_name='geofence_enabled') THEN
    ALTER TABLE job_sites ADD COLUMN geofence_enabled BOOLEAN DEFAULT true;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='job_sites' AND column_name='strict_geofence') THEN
    ALTER TABLE job_sites ADD COLUMN strict_geofence BOOLEAN DEFAULT false;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='job_sites' AND column_name='geofence_warning_message') THEN
    ALTER TABLE job_sites ADD COLUMN geofence_warning_message TEXT;
  END IF;
END $$;

-- Enhance location_history table
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='location_history' AND column_name='is_clocked_in') THEN
    ALTER TABLE location_history ADD COLUMN is_clocked_in BOOLEAN DEFAULT false;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='location_history' AND column_name='job_site_id') THEN
    ALTER TABLE location_history ADD COLUMN job_site_id UUID REFERENCES job_sites(id);
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='location_history' AND column_name='distance_from_site') THEN
    ALTER TABLE location_history ADD COLUMN distance_from_site NUMERIC;
  END IF;
END $$;

-- Enable RLS on location_history
ALTER TABLE location_history ENABLE ROW LEVEL SECURITY;

-- RLS policies for location_history
CREATE POLICY "Employees can view their own location history"
  ON location_history FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Admins can view all location history"
  ON location_history FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "System can insert location history"
  ON location_history FOR INSERT
  WITH CHECK (employee_id = auth.uid());

-- Create geofence violations table
CREATE TABLE IF NOT EXISTS geofence_violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  job_site_id UUID REFERENCES job_sites(id) ON DELETE CASCADE,
  timesheet_id UUID REFERENCES timesheets(id),
  violation_type TEXT CHECK (violation_type IN ('clock_in_outside', 'clock_out_outside', 'left_geofence')),
  latitude NUMERIC,
  longitude NUMERIC,
  distance_from_site NUMERIC,
  was_allowed BOOLEAN DEFAULT false,
  admin_override BOOLEAN DEFAULT false,
  override_by UUID REFERENCES auth.users(id),
  override_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS on geofence_violations
ALTER TABLE geofence_violations ENABLE ROW LEVEL SECURITY;

-- RLS policies for geofence_violations
CREATE POLICY "Admins can view all geofence violations"
  ON geofence_violations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "System can insert geofence violations"
  ON geofence_violations FOR INSERT
  WITH CHECK (employee_id = auth.uid());

-- Add late clock-in tracking to timesheets
DO $$ 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='timesheets' AND column_name='is_late') THEN
    ALTER TABLE timesheets ADD COLUMN is_late BOOLEAN DEFAULT false;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='timesheets' AND column_name='late_minutes') THEN
    ALTER TABLE timesheets ADD COLUMN late_minutes INTEGER DEFAULT 0;
  END IF;
  
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='timesheets' AND column_name='late_notification_sent') THEN
    ALTER TABLE timesheets ADD COLUMN late_notification_sent BOOLEAN DEFAULT false;
  END IF;
END $$;

-- Enable RLS on timesheets
ALTER TABLE timesheets ENABLE ROW LEVEL SECURITY;

-- RLS policies for timesheets
CREATE POLICY "Employees can view their own timesheets"
  ON timesheets FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Employees can insert their own timesheets"
  ON timesheets FOR INSERT
  WITH CHECK (employee_id = auth.uid());

CREATE POLICY "Employees can update their own timesheets"
  ON timesheets FOR UPDATE
  USING (employee_id = auth.uid());

CREATE POLICY "Admins can view all timesheets"
  ON timesheets FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

CREATE POLICY "Admins can update all timesheets"
  ON timesheets FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('super_admin', 'admin', 'supervisor')
    )
  );

-- Add indexes for performance
CREATE INDEX IF NOT EXISTS idx_pto_requests_employee_dates ON pto_requests(employee_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_location_history_employee_time ON location_history(employee_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_location_history_timesheet ON location_history(timesheet_id);
CREATE INDEX IF NOT EXISTS idx_geofence_violations_employee ON geofence_violations(employee_id);
CREATE INDEX IF NOT EXISTS idx_geofence_violations_site ON geofence_violations(job_site_id);
CREATE INDEX IF NOT EXISTS idx_timesheets_late ON timesheets(is_late) WHERE is_late = true;;
