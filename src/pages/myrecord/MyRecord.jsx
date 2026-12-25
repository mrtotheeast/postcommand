import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { loadEmployeeDetail } from '../../lib/employeeData'
import { documentTypeLabel, isMedicalType } from '../../config/documentTypes'
import { BUCKETS, SignedLink } from '../../lib/storageFiles'
import { usePermission } from '../../hooks/usePermission'
import { ROLE_LABELS } from '../../config/roles'
import { dbErrorMessage } from '../../lib/dbErrors'
import Icon from '../../components/ui/Icon'
import { useToast } from '../../components/ui/Toast'

// Read-only view of the signed-in employee's own record: profile, trainings,
// write-ups (with acknowledgment) and documents. Available to every employee and
// the only place besides Training that limited (view-only) accounts can open.

const s = {
  page:    { padding:'24px', maxWidth:'860px', animation:'fadeIn 200ms ease' },
  heading: { fontFamily:'var(--font-display)', fontSize:'28px', letterSpacing:'2px', color:'var(--text-primary)', lineHeight:1, marginBottom:'4px' },
  sub:     { fontSize:'12px', color:'var(--text-muted)', marginBottom:'24px' },
  card:    { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'18px 20px', marginBottom:'16px' },
  title:   { fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1.5px', fontFamily:'var(--font-condensed)', marginBottom:'12px' },
  row:     { display:'flex', justifyContent:'space-between', gap:'12px', fontSize:'13px', padding:'6px 0', borderBottom:'1px solid var(--border)' },
  label:   { color:'var(--text-muted)', flexShrink:0 },
  value:   { color:'var(--text-primary)', fontWeight:500, textAlign:'right', wordBreak:'break-word' },
  muted:   { fontSize:'13px', color:'var(--text-muted)' },
  btn:     { display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 16px', height:'38px', fontFamily:'var(--font-condensed)', fontSize:'12px', fontWeight:700, letterSpacing:'1px', cursor:'pointer' },
  ghost:   { display:'inline-flex', alignItems:'center', gap:'8px', background:'transparent', color:'var(--text-secondary)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'0 14px', height:'38px', fontFamily:'var(--font-condensed)', fontSize:'12px', letterSpacing:'1px', cursor:'pointer', textDecoration:'none' },
  input:   { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'9px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)', resize:'vertical', lineHeight:1.5, boxSizing:'border-box' },
}

// Date-only values (YYYY-MM-DD) are read at local noon so they do not shift a day.
const fmtDate = d => d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) : null
const titleCase = v => (v || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

function Row({ label, value }) {
  if (value === null || value === undefined || value === '') return null
  return <div style={s.row}><span style={s.label}>{label}</span><span style={s.value}>{value}</span></div>
}

export default function MyRecord() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const canMedical = usePermission('employees.view_medical')
  const [state, setState] = useState({ loading:true, error:null, emp:null, writeups:[], docs:[] })

  const load = useCallback(async () => {
    if (!profile?.id) return
    try {
      const { data: me, error: meErr } = await supabase.from('employee').select('id').eq('user_id', profile.id).maybeSingle()
      if (meErr) throw meErr
      if (!me) { setState({ loading:false, error:null, emp:null, writeups:[], docs:[] }); return }
      const [emp, wu, docs] = await Promise.all([
        loadEmployeeDetail(me.id),
        supabase.from('employee_writeup')
          .select('id,type,severity,description,incident_date,created_at,employee_acknowledged,employee_acknowledged_at,employee_response')
          .eq('employee_id', me.id).order('created_at', { ascending:false }),
        supabase.from('employee_document').select('id,doc_type,doc_name,file_name,file_url,expiry_date,created_at,uploaded_at')
          .eq('employee_id', me.id).order('created_at', { ascending:false }),
      ])
      setState({ loading:false, error:null, emp, writeups: wu.data || [], docs: docs.data || [] })
    } catch (e) {
      setState(prev => ({ ...prev, loading:false, error: dbErrorMessage(e, { fallback:'Could not load your record.' }) }))
    }
  }, [profile?.id])

  useEffect(() => { load() }, [load])

  const { loading, error, emp, writeups, docs } = state

  return (
    <div style={s.page}>
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}`}</style>
      <h2 style={s.heading}>MY RECORD</h2>
      <p style={s.sub}>Your profile, trainings, write-ups and documents.</p>

      {loading && <div style={s.muted}>Loading...</div>}
      {!loading && error && <div style={{ ...s.card, color:'var(--color-danger)', fontSize:'13px' }}>{error}</div>}
      {!loading && !error && !emp && <div style={{ ...s.card, ...s.muted }}>No employee record is linked to your login.</div>}

      {!loading && !error && emp && (
        <>
          <div style={s.card}>
            <div style={s.title}>Profile</div>
            <Row label="Name" value={[emp.first_name, emp.middle_name, emp.last_name].filter(Boolean).join(' ')} />
            <Row label="Position" value={emp.position_title} />
            <Row label="Role" value={ROLE_LABELS[emp.role] ?? emp.role} />
            <Row label="Status" value={titleCase(emp.status)} />
            <Row label="Employee ID" value={emp.employee_id_number} />
            <Row label="Hire date" value={fmtDate(emp.hire_date)} />
            <Row label="Email" value={emp.email} />
            {emp.hasPrivate ? (
              <>
                <Row label="Phone" value={emp.phone_number} />
                <Row label="Emergency contact" value={emp.emergency_contact_name && [emp.emergency_contact_name, emp.emergency_contact_relation, emp.emergency_contact_phone].filter(Boolean).join(' · ')} />
              </>
            ) : (
              <Row label="Contact details" value="Restricted" />
            )}
          </div>

          <div style={s.card}>
            <div style={s.title}>Trainings</div>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'12px', flexWrap:'wrap' }}>
              <span style={s.muted}>Your assigned courses and progress are on the Training page.</span>
              <button style={s.ghost} onClick={() => navigate('/training')}><Icon name="book-open" size={13}/>OPEN TRAINING</button>
            </div>
          </div>

          <div style={s.card}>
            <div style={s.title}>Write-ups ({writeups.length})</div>
            {writeups.length === 0
              ? <div style={s.muted}>You have no write-ups on file.</div>
              : writeups.map(w => <WriteupItem key={w.id} writeup={w} onAcknowledged={load} />)}
          </div>

          <div style={s.card}>
            <div style={s.title}>Documents ({docs.length})</div>
            {docs.length === 0
              ? <div style={s.muted}>No documents on file.</div>
              : docs.map(d => (
                <div key={d.id} style={{ display:'flex', alignItems:'center', gap:'12px', padding:'10px 0', borderBottom:'1px solid var(--border)' }}>
                  <Icon name="file-text" size={16} color="var(--text-muted)" />
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:'13px', fontWeight:600, color:'var(--text-primary)' }}>{d.doc_name || d.file_name || documentTypeLabel(d.doc_type)}</div>
                    <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>
                      {documentTypeLabel(d.doc_type)}
                      {fmtDate(d.uploaded_at || d.created_at) ? ` · Added ${fmtDate(d.uploaded_at || d.created_at)}` : ''}
                      {d.expiry_date ? ` · Expires ${fmtDate(d.expiry_date)}` : ''}
                    </div>
                  </div>
                  {d.file_url && (isMedicalType(d.doc_type) && !canMedical
                    ? <span style={{ fontSize:'11px', color:'var(--text-muted)', fontStyle:'italic' }}>Restricted</span>
                    : <SignedLink bucket={BUCKETS.EMPLOYEE_DOCUMENTS} path={d.file_url} style={{ ...s.ghost, height:'30px', fontSize:'11px' }}><Icon name="eye" size={11}/>VIEW</SignedLink>)}
                </div>
              ))}
          </div>
        </>
      )}
    </div>
  )
}

function WriteupItem({ writeup: w, onAcknowledged }) {
  const toast = useToast()
  const [response, setResponse] = useState('')
  const [saving, setSaving] = useState(false)

  async function acknowledge() {
    setSaving(true)
    const { error } = await supabase.rpc('acknowledge_writeup', { p_id: w.id, p_response: response.trim() || null })
    setSaving(false)
    if (error) { toast(dbErrorMessage(error, { fallback:'Could not record your acknowledgment.' }), 'error'); return }
    toast('Acknowledgment recorded')
    onAcknowledged()
  }

  return (
    <div style={{ padding:'12px 0', borderBottom:'1px solid var(--border)' }}>
      <div style={{ display:'flex', justifyContent:'space-between', gap:'12px', flexWrap:'wrap' }}>
        <div style={{ fontSize:'13px', fontWeight:600, color:'var(--text-primary)' }}>
          {titleCase(w.type) || 'Write-up'}{w.severity ? ` · ${titleCase(w.severity)} severity` : ''}
        </div>
        <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>{fmtDate(w.incident_date || w.created_at)}</div>
      </div>
      {w.description && <div style={{ fontSize:'13px', color:'var(--text-secondary)', lineHeight:1.6, marginTop:'6px', whiteSpace:'pre-wrap' }}>{w.description}</div>}

      {w.employee_acknowledged ? (
        <div style={{ marginTop:'10px', fontSize:'12px', color:'var(--color-success)' }}>
          Acknowledged {fmtDate(w.employee_acknowledged_at) || ''}
          {w.employee_response && <div style={{ color:'var(--text-secondary)', marginTop:'4px' }}>Your response: {w.employee_response}</div>}
        </div>
      ) : (
        <div style={{ marginTop:'10px' }}>
          <div style={{ fontSize:'12px', color:'var(--text-muted)', marginBottom:'6px', lineHeight:1.5 }}>
            Acknowledging confirms you have received and read this write-up. It does not mean you agree with it. You may add a response.
          </div>
          <textarea style={s.input} rows={2} value={response} onChange={e => setResponse(e.target.value)} placeholder="Your response (optional)" />
          <button style={{ ...s.btn, marginTop:'8px', opacity: saving ? 0.6 : 1 }} onClick={acknowledge} disabled={saving}>
            <Icon name="check" size={13}/>{saving ? 'SAVING...' : 'I ACKNOWLEDGE'}
          </button>
        </div>
      )}
    </div>
  )
}
