import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

// Landing page for the password recovery email (Login.jsx and Settings.jsx send
// users here). The Supabase client signs the user in from the link automatically
// (detectSessionInUrl). The user then sets a new password with updateUser and is
// signed out and sent to /login.

const EXPIRED = 'This reset link has expired or has already been used. Request a new one from the sign-in page.'

// Error details Supabase puts in the link's query string or hash.
function linkError() {
  const params = new URLSearchParams(`${window.location.search.slice(1)}&${window.location.hash.replace(/^#/, '')}`)
  const code = params.get('error_code') || params.get('error')
  if (!code) return null
  if (code === 'otp_expired' || code === 'access_denied') return EXPIRED
  return params.get('error_description')?.replace(/\+/g, ' ') || EXPIRED
}

export default function ResetPassword() {
  const navigate = useNavigate()
  const [initialError] = useState(() => linkError())
  const [status, setStatus] = useState(initialError ? 'invalid' : 'checking') // checking | ready | invalid
  const [reason, setReason] = useState(initialError)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  // Wait for the recovery session from the link (or an existing session).
  useEffect(() => {
    if (initialError) return
    let settled = false
    const ready = () => { if (!settled) { settled = true; setStatus('ready') } }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) ready()
    })
    supabase.auth.getSession().then(({ data }) => { if (data?.session) ready() })
    const timer = setTimeout(() => {
      if (!settled) { settled = true; setReason(EXPIRED); setStatus('invalid') }
    }, 8000)
    return () => { subscription.unsubscribe(); clearTimeout(timer) }
  }, [initialError])

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return }
    if (password !== confirm) { setError('Passwords do not match.'); return }
    setSaving(true)
    const { error: updErr } = await supabase.auth.updateUser({ password })
    if (updErr) {
      setSaving(false)
      const msg = updErr.message || ''
      if (/session|expired|jwt|token/i.test(msg)) { setReason(EXPIRED); setStatus('invalid'); return }
      setError(/different from the old/i.test(msg) ? 'Choose a password different from your current one.' : msg || 'The password could not be updated. Please try again.')
      return
    }
    sessionStorage.setItem('pc-login-notice', 'Your password was updated. Sign in with your new password.')
    await supabase.auth.signOut()
    navigate('/login', { replace: true })
  }

  const inp = { width:'100%', padding:'12px 16px', background:'#f8f9fa', border:'1px solid #e2e6ea', borderRadius:'8px', color:'#0d0f14', fontSize:'16px', outline:'none', boxSizing:'border-box', fontFamily:"'Barlow', sans-serif" }
  const lbl = { display:'block', color:'#495057', fontSize:'11px', letterSpacing:'1px', textTransform:'uppercase', marginBottom:'7px', fontFamily:"'Barlow Condensed', sans-serif" }
  const btn = { width:'100%', height:'48px', background:'#0d0f14', color:'#ffffff', border:'none', borderRadius:'8px', fontFamily:"'Barlow Condensed', sans-serif", fontSize:'15px', fontWeight:700, letterSpacing:'1.5px', cursor:'pointer' }

  return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'#ffffff', padding:'32px 20px', fontFamily:"'Barlow', sans-serif" }}>
      <div style={{ width:'100%', maxWidth:'400px' }}>
        <div style={{ textAlign:'center', marginBottom:'28px' }}>
          <img src="/app-icon-transparent.png" alt="PostCommand" style={{ width:'72px', height:'72px', objectFit:'contain' }}/>
        </div>
        <h2 style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:'28px', letterSpacing:'2px', color:'#0d0f14', margin:'0 0 6px' }}>RESET YOUR PASSWORD</h2>

        {status === 'checking' && (
          <p style={{ fontSize:'14px', color:'#8899aa', lineHeight:1.5 }} role="status">Checking your reset link...</p>
        )}

        {status === 'invalid' && (
          <>
            <div role="alert" style={{ background:'#fff3f3', border:'1px solid #ffcccc', borderRadius:'8px', padding:'12px 14px', color:'#c0392b', fontSize:'14px', lineHeight:1.5, margin:'16px 0 20px' }}>
              {reason || EXPIRED}
            </div>
            <button type="button" style={btn} onClick={() => navigate('/login', { replace:true })}>BACK TO SIGN IN</button>
          </>
        )}

        {status === 'ready' && (
          <form onSubmit={handleSubmit}>
            <p style={{ fontSize:'13px', color:'#8899aa', margin:'0 0 24px', lineHeight:1.5 }}>Choose a new password for your account.</p>
            <div style={{ marginBottom:'18px' }}>
              <label htmlFor="rp-new" style={lbl}>New Password</label>
              <input id="rp-new" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimum 8 characters" required style={inp}/>
            </div>
            <div style={{ marginBottom:'24px' }}>
              <label htmlFor="rp-confirm" style={lbl}>Confirm Password</label>
              <input id="rp-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Re-enter your password" required style={inp}/>
            </div>
            {error && (
              <div role="alert" style={{ background:'#fff3f3', border:'1px solid #ffcccc', borderRadius:'8px', padding:'11px 14px', color:'#c0392b', fontSize:'13px', marginBottom:'16px' }}>{error}</div>
            )}
            <button type="submit" disabled={saving} style={{ ...btn, opacity: saving ? 0.6 : 1 }}>{saving ? 'SAVING...' : 'SET NEW PASSWORD'}</button>
          </form>
        )}
      </div>
    </div>
  )
}
