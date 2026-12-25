
-- Add missing fields to clients table
ALTER TABLE clients 
ADD COLUMN IF NOT EXISTS primary_contact_name TEXT,
ADD COLUMN IF NOT EXISTS contact_email TEXT,
ADD COLUMN IF NOT EXISTS contact_phone TEXT,
ADD COLUMN IF NOT EXISTS billing_address TEXT,
ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';

-- Update existing records
UPDATE clients 
SET primary_contact_name = contact_person 
WHERE primary_contact_name IS NULL AND contact_person IS NOT NULL;

UPDATE clients 
SET contact_phone = phone 
WHERE contact_phone IS NULL AND phone IS NOT NULL;

UPDATE clients 
SET billing_address = address 
WHERE billing_address IS NULL AND address IS NOT NULL;

UPDATE clients 
SET status = 'active' 
WHERE status IS NULL;

-- Add check constraint for status
DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint 
    WHERE conname = 'clients_status_check'
  ) THEN
    ALTER TABLE clients 
    ADD CONSTRAINT clients_status_check 
    CHECK (status IN ('active', 'inactive', 'suspended'));
  END IF;
END $$;
;
