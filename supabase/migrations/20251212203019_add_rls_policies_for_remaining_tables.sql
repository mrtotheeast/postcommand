-- Invoices policies
CREATE POLICY "Admins can manage all invoices"
ON invoices
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'finance')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'finance')
  )
);

CREATE POLICY "Clients can view their invoices"
ON invoices
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles p
    JOIN clients c ON c.user_id = p.id
    WHERE p.id = auth.uid()
    AND c.id = invoices.client_id
    AND p.role = 'client'
  )
);

-- Documents policies
CREATE POLICY "Admins can manage all documents"
ON documents
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'hr')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'hr')
  )
);

CREATE POLICY "Users can view documents for their role"
ON documents
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role = ANY(visible_to_roles)
  )
);

-- Job sites policies
CREATE POLICY "Admins can manage all job sites"
ON job_sites
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'manager')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'manager')
  )
);

CREATE POLICY "Clients can view their job sites"
ON job_sites
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles p
    JOIN clients c ON c.user_id = p.id
    WHERE p.id = auth.uid()
    AND c.id = job_sites.client_id
    AND p.role = 'client'
  )
);

CREATE POLICY "Employees can view assigned job sites"
ON job_sites
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM employee_sites
    WHERE employee_id = auth.uid()
    AND site_id = job_sites.id
  )
);

-- PTO requests policies
CREATE POLICY "Employees can manage own PTO requests"
ON pto_requests
FOR ALL
TO authenticated
USING (employee_id = auth.uid())
WITH CHECK (employee_id = auth.uid());

CREATE POLICY "Admins can manage all PTO requests"
ON pto_requests
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'manager', 'hr')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin', 'manager', 'hr')
  )
);

-- Chat rooms policies
CREATE POLICY "Admins can manage all chat rooms"
ON chat_rooms
FOR ALL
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

CREATE POLICY "Members can view their chat rooms"
ON chat_rooms
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM chat_room_members
    WHERE chat_room_id = chat_rooms.id
    AND user_id = auth.uid()
  )
);

-- Chat messages policies
CREATE POLICY "Members can view messages in their rooms"
ON chat_messages
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM chat_room_members
    WHERE chat_room_id = chat_messages.chat_room_id
    AND user_id = auth.uid()
  )
);

CREATE POLICY "Members can send messages to their rooms"
ON chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM chat_room_members
    WHERE chat_room_id = chat_messages.chat_room_id
    AND user_id = auth.uid()
  )
);

-- Audit logs policies
CREATE POLICY "Admins can view all audit logs"
ON audit_logs
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role IN ('super_admin', 'admin')
  )
);

CREATE POLICY "System can insert audit logs"
ON audit_logs
FOR INSERT
TO authenticated
WITH CHECK (true);;
