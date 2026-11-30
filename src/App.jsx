import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { LIMITED_ACCESS_PATHS } from './config/roles'
import { useEffect } from 'react'
import { useAuth } from './context/AuthContext'
import { supabase } from './lib/supabase'
import { isNative } from './lib/platform'
import AppLayout from './components/layout/AppLayout'
import PrivacyBanner from './components/ui/PrivacyBanner'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import SetPassword from './pages/auth/SetPassword'
import ResetPassword from './pages/auth/ResetPassword'
import Dashboard from './pages/dashboard/Dashboard'
import Personnel from './pages/personnel/Personnel'
import Scheduling from './pages/scheduling/Scheduling'
import OpenShifts from './pages/scheduling/OpenShifts'
import Timesheets from './pages/timesheets/Timesheets'
import ClockIn from './pages/clockin/clockin'
import Incidents from './pages/incidents/Incidents'
import Messaging from './pages/messaging/Messaging'
import Settings from './pages/settings/Settings'
import LiveMap from './pages/map/LiveMap'
import SOS from './pages/sos/SOS'
import HR from './pages/hr/HR'
import SiteManagement from './pages/sites/SiteManagement'
import ClientPortal from './pages/client/ClientPortal'
import PatrolLogs from './pages/patrol/PatrolLogs'
import InvoicesPage from './pages/invoices/Invoices'
import UniformsPage from './pages/uniforms/Uniforms'
import Reports from './pages/reports/Reports'
import Training from './pages/training/Training'
import CCWMap from './pages/ccw/CCWMap'
import Billing from './pages/billing/Billing'
import DAR from './pages/dar/DAR'
import Inbox from './pages/inbox/Inbox'
import Archived from './pages/archived/Archived'
import SuperAdmin from './pages/admin/SuperAdmin'
import Help from './pages/help/Help'
import MyRecord from './pages/myrecord/MyRecord'
import AuditLog from './pages/audit/AuditLog'
import Payroll from './pages/payroll/Payroll'
import RequirePermission from './components/layout/RequirePermission'
import PerformanceReviews from './pages/reviews/PerformanceReviews'
import ClientManagement from './pages/clients/ClientManagement'
import Contracts from './pages/contracts/Contracts'
import MarketingHome from './pages/marketing/Home'
import MarketingFeatures from './pages/marketing/Features'
import MarketingPricing from './pages/marketing/Pricing'
import MarketingPrivacy from './pages/marketing/Privacy'
import MarketingTerms from './pages/marketing/Terms'
import Support from './pages/marketing/Support'
import TimeOff from './pages/timeoff/TimeOff'
import Availability from './pages/availability/Availability'
import { isOwnDataOnly } from './lib/scoping'

function ComingSoon({ name }) {
  return <div style={{padding:'40px 24px',fontFamily:'var(--font-display)',fontSize:'24px',letterSpacing:'2px',color:'var(--accent)'}}>{name.toUpperCase()} — COMING SOON</div>
}
const Spinner = () => <div style={{minHeight:'100vh',backgroundColor:'var(--bg-base)',display:'flex',alignItems:'center',justifyContent:'center'}}><style>{`@keyframes spinY{0%{transform:rotateY(0deg)}100%{transform:rotateY(360deg)}}`}</style><img src="/app-icon-transparent.png" alt="PostCommand" style={{width:'80px',height:'80px',objectFit:'contain',animation:'spinY 1.4s linear infinite',transformStyle:'preserve-3d'}}/></div>

function ProtectedRoute({ children }) {
  const { isAuthenticated, loading, role, needsPassword, accessState } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  // Redirect invited employees/clients to set a password before accessing any page.
  // Checks password_set === false strictly — null (legacy users) never redirects.
  if (needsPassword) return <Navigate to="/set-password" replace />
  if (role === 'client') return <Navigate to="/portal" replace />
  // employee_access_state: wait for it, then keep limited (view-only) accounts on their pages.
  if (role && accessState === null) return <Spinner />
  if (accessState === 'none') return <Spinner />   // being signed out
  if (accessState === 'limited' && !LIMITED_ACCESS_PATHS.some(p => location.pathname.startsWith(p))) return <Navigate to="/my-record" replace />
  return <AppLayout>{children}</AppLayout>
}
// Platform area (/admin): platform-owner company AND super_admin. Waits for the
// full profile (the cached one has no company data) before deciding.
function PlatformRoute({ children }) {
  const { isPlatformAdmin, profileConfirmed } = useAuth()
  if (!profileConfirmed) return <Spinner />
  if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />
  return children
}
function ClientRoute({ children }) {
  const { isAuthenticated, loading, needsPassword } = useAuth()
  if (loading) return <Spinner />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (needsPassword) return <Navigate to="/set-password" replace />
  return children
}
// Accessible when authenticated but needsPassword === true.
// Redirects away if the user doesn't actually need password setup.
function PasswordSetupRoute({ children }) {
  const { isAuthenticated, loading, needsPassword, role } = useAuth()
  if (loading) return <Spinner />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (!needsPassword) return <Navigate to={role === 'client' ? '/portal' : '/dashboard'} replace />
  return children
}
// Handles the OAuth deep link redirect on native iOS
// When the user completes Apple/Google OAuth in the system browser,
// iOS redirects to postcommand://auth which triggers this listener.
function OAuthCallbackHandler() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!isNative()) return
    let appListener
    async function setup() {
      try {
        const { App } = await import('@capacitor/app')
        const { Browser } = await import('@capacitor/browser')
        appListener = await App.addListener('appUrlOpen', async ({ url }) => {
          if (!url.startsWith('postcommand://auth')) return
          // Close the system browser
          await Browser.close().catch(() => {})
          // Exchange the OAuth token — Supabase reads the hash/params from the URL
          const { data, error } = await supabase.auth.getSessionFromUrl({ url })
          if (data?.session) {
            navigate('/dashboard', { replace: true })
          }
        })
      } catch {}
    }
    setup()
    return () => { appListener?.remove?.() }
  }, [navigate])
  return null
}

// Simple callback page for web OAuth redirect
function AuthCallback() {
  const navigate = useNavigate()
  useEffect(() => {
    // Supabase auth state listener in AuthContext picks up the session automatically.
    // Just redirect to dashboard after a brief moment.
    const t = setTimeout(() => navigate('/dashboard', { replace: true }), 500)
    return () => clearTimeout(t)
  }, [navigate])
  return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'Barlow Condensed, sans-serif', fontSize:'20px', letterSpacing:'2px', color:'#c8a84b', background:'#0d0f14' }}>
      SIGNING IN...
    </div>
  )
}

export default function App() {
  const { isAuthenticated, loading, role } = useAuth()

  if (loading) return <div style={{minHeight:'100vh',backgroundColor:'var(--bg-base)',display:'flex',alignItems:'center',justifyContent:'center'}}><style>{`@keyframes spinY{0%{transform:rotateY(0deg)}100%{transform:rotateY(360deg)}}`}</style><img src="/app-icon-transparent.png" alt="PostCommand" style={{width:'80px',height:'80px',objectFit:'contain',animation:'spinY 1.4s linear infinite',transformStyle:'preserve-3d'}}/></div>
  return (
    <>
    <OAuthCallbackHandler />
    <PrivacyBanner />
    <Routes>
      <Route path="/"            element={<MarketingHome />} />
      <Route path="/features"    element={<MarketingFeatures />} />
      <Route path="/pricing"     element={<MarketingPricing />} />
      <Route path="/privacy"     element={<MarketingPrivacy />} />
      <Route path="/terms"       element={<MarketingTerms />} />
      <Route path="/reciprocity" element={<CCWMap />} />
      <Route path="/support"     element={<Support />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/login"         element={isAuthenticated ? <Navigate to={role === 'client' ? '/portal' : '/dashboard'} replace /> : <Login />} />
      <Route path="/register"      element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <Register />} />
      <Route path="/set-password"  element={<PasswordSetupRoute><SetPassword /></PasswordSetupRoute>} />
      <Route path="/portal" element={<ClientRoute><ClientPortal /></ClientRoute>} />
      <Route path="/dashboard"  element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/personnel"  element={<ProtectedRoute><Personnel /></ProtectedRoute>} />
      <Route path="/scheduling"  element={<ProtectedRoute>{isOwnDataOnly(role) ? <OpenShifts /> : <Scheduling />}</ProtectedRoute>} />
      <Route path="/open-shifts" element={<ProtectedRoute><OpenShifts /></ProtectedRoute>} />
      <Route path="/timesheets" element={<ProtectedRoute><Timesheets /></ProtectedRoute>} />
      <Route path="/incidents" element={<ProtectedRoute><Incidents /></ProtectedRoute>} />
      <Route path="/map"        element={<ProtectedRoute><LiveMap /></ProtectedRoute>} />
      <Route path="/patrol"     element={<ProtectedRoute><PatrolLogs /></ProtectedRoute>} />
      <Route path="/training"   element={<ProtectedRoute><Training /></ProtectedRoute>} />
      <Route path="/clockin" element={<ProtectedRoute><ClockIn /></ProtectedRoute>} />
      <Route path="/sos"     element={<ProtectedRoute><SOS /></ProtectedRoute>} />
      <Route path="/sites"      element={<ProtectedRoute><SiteManagement /></ProtectedRoute>} />
      <Route path="/hr"         element={<ProtectedRoute><HR /></ProtectedRoute>} />
      <Route path="/invoices"   element={<ProtectedRoute><RequirePermission permission="invoices.view"><InvoicesPage /></RequirePermission></ProtectedRoute>} />
      <Route path="/uniforms"   element={<ProtectedRoute><UniformsPage /></ProtectedRoute>} />
      <Route path="/reports"    element={<ProtectedRoute><RequirePermission permission="reports.view"><Reports /></RequirePermission></ProtectedRoute>} />
      <Route path="/messaging" element={<ProtectedRoute><Messaging /></ProtectedRoute>} />
      <Route path="/settings"   element={<ProtectedRoute><Settings /></ProtectedRoute>} />
      <Route path="/billing"    element={<ProtectedRoute><Billing /></ProtectedRoute>} />
      <Route path="/dar"        element={<ProtectedRoute><DAR /></ProtectedRoute>} />
      <Route path="/inbox"      element={<ProtectedRoute><Inbox /></ProtectedRoute>} />
      <Route path="/archived"   element={<ProtectedRoute><Archived /></ProtectedRoute>} />
      <Route path="/admin"      element={<ProtectedRoute><PlatformRoute><SuperAdmin /></PlatformRoute></ProtectedRoute>} />
      <Route path="/reviews"    element={<ProtectedRoute><PerformanceReviews /></ProtectedRoute>} />
      <Route path="/clients"    element={<ProtectedRoute><ClientManagement /></ProtectedRoute>} />
      <Route path="/contracts"  element={<ProtectedRoute><Contracts /></ProtectedRoute>} />
      <Route path="/help"       element={<ProtectedRoute><Help /></ProtectedRoute>} />
      <Route path="/my-record"  element={<ProtectedRoute><MyRecord /></ProtectedRoute>} />
      <Route path="/audit"      element={<ProtectedRoute><AuditLog /></ProtectedRoute>} />
      <Route path="/payroll"    element={<ProtectedRoute><RequirePermission permission="payroll.view"><Payroll /></RequirePermission></ProtectedRoute>} />
      <Route path="/time-off"   element={<ProtectedRoute><TimeOff /></ProtectedRoute>} />
      <Route path="/availability" element={<ProtectedRoute><Availability /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </>
  )
}
