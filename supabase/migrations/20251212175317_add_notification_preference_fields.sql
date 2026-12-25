-- Add additional notification preference fields
ALTER TABLE notification_preferences
ADD COLUMN IF NOT EXISTS credential_expiration boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS training_assignments boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS document_updates boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS handbook_updates boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS late_clock_in boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS invoice_reminders boolean DEFAULT true;;
