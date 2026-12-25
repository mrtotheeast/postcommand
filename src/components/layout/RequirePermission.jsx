import { Navigate } from 'react-router-dom'
import { usePermissions } from '../../hooks/usePermission'

// Route guard on the database has_permission(key). Renders nothing while the
// answer loads, then the page or a redirect to the dashboard. The nav already
// hides these links; this stops a typed URL from showing an empty money screen.
export default function RequirePermission({ permission, children }) {
  const { can, loading } = usePermissions([permission])
  if (loading) return null
  if (!can[permission]) return <Navigate to="/dashboard" replace />
  return children
}
