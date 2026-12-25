-- Drop existing policy
DROP POLICY IF EXISTS "Clients can view their own data" ON clients;

-- Create comprehensive RLS policies for clients table

-- 1. Allow clients to view their own data
CREATE POLICY "Clients can view own data"
ON clients
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

-- 2. Allow admins to view all clients
CREATE POLICY "Admins can view all clients"
ON clients
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'manager')
  )
);

-- 3. Allow clients to update their own data
CREATE POLICY "Clients can update own data"
ON clients
FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- 4. Allow admins to update all clients
CREATE POLICY "Admins can update all clients"
ON clients
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin')
  )
);

-- 5. Allow admins to insert new clients
CREATE POLICY "Admins can insert clients"
ON clients
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin')
  )
);

-- 6. Allow super_admin to delete clients
CREATE POLICY "Super admin can delete clients"
ON clients
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role = 'super_admin'
  )
);;
