-- Create MFA codes table for storing temporary verification codes
CREATE TABLE IF NOT EXISTS mfa_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('sms', 'email')),
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE mfa_codes ENABLE ROW LEVEL SECURITY;

-- Create RLS policies
CREATE POLICY "Users can view their own MFA codes"
  ON mfa_codes FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Service role can manage MFA codes"
  ON mfa_codes FOR ALL
  USING (auth.jwt()->>'role' = 'service_role');

-- Create index for faster lookups
CREATE INDEX idx_mfa_codes_user_id ON mfa_codes(user_id);
CREATE INDEX idx_mfa_codes_expires_at ON mfa_codes(expires_at);
CREATE INDEX idx_mfa_codes_code ON mfa_codes(code) WHERE used = false;

-- Add cleanup function to delete expired codes
CREATE OR REPLACE FUNCTION cleanup_expired_mfa_codes()
RETURNS void AS $$
BEGIN
  DELETE FROM mfa_codes
  WHERE expires_at < now() - INTERVAL '1 hour';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;;
