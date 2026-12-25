import { useState, useEffect, useMemo, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { sendEmployeeInvite } from '../../lib/invites'
import { setEmployeeStatus, setUserRole, REACTIVATE_FROM, REASON_REQUIRED, permissionForStatus, permissionForActivation } from '../../lib/employeeStatus'
import { usePermissions } from '../../hooks/usePermission'
import { dbErrorMessage } from '../../lib/dbErrors'
import { ROLE_LABELS, ROLE_LEVELS, buildRoleOptions, atLeast } from '../../config/roles'
import Icon from '../../components/ui/Icon'
import EmployeeProfile from './EmployeeProfile'
import { useToast } from '../../components/ui/Toast'
import { canAddOfficer, NPS_COMPANY_ID } from '../../lib/plans'
import { createEmployeeSideRows } from '../../lib/employeeData'
import UpgradeModal from '../../components/ui/UpgradeModal'
import { FormField } from '../../components/ui/FormField'
import { useFieldErrors } from '../../hooks/useFieldErrors'
import { requireText, requireEmail } from '../../lib/formErrors'
import { readableError } from '../../lib/dbErrors'

const ROLE_COLORS = {
  super_admin:{bg:'rgba(201,162,39,0.15)',color:'#c9a227'},chief:{bg:'rgba(201,162,39,0.15)',color:'#c9a227'},
  lieutenant:{bg:'rgba(91,159,224,0.15)',color:'#5b9fe0'},sergeant:{bg:'rgba(91,159,224,0.12)',color:'#4a8ec0'},
  corporal:{bg:'rgba(58,170,106,0.12)',color:'#3aaa6a'},officer:{bg:'rgba(58,170,106,0.12)',color:'#3aaa6a'},
  hr:{bg:'rgba(160,122,224,0.15)',color:'#a07ae0'},accounting:{bg:'rgba(160,122,224,0.15)',color:'#a07ae0'},
  office_staff:{bg:'rgba(130,130,130,0.15)',color:'#8899aa'},client:{bg:'rgba(232,148,58,0.15)',color:'#e8943a'},
}
const STATUS_COLORS = {
  active:{bg:'rgba(58,170,106,0.12)',color:'#3aaa6a'},inactive:{bg:'rgba(130,130,130,0.12)',color:'#8899aa'},
  terminated:{bg:'rgba(224,85,85,0.12)',color:'#e05555'},probation:{bg:'rgba(232,148,58,0.12)',color:'#e8943a'},
  suspended:{bg:'rgba(224,85,85,0.12)',color:'#e05555'},on_leave:{bg:'rgba(91,159,224,0.12)',color:'#5b9fe0'},
  archived:{bg:'rgba(130,130,130,0.12)',color:'#8899aa'},
}
const STATUS_LABELS = { active:'Active', inactive:'Inactive', probation:'Probation', suspended:'Suspended', on_leave:'On Leave', terminated:'Terminated', archived:'Archived' }
// Single status filter (tabs). 'all' = everyone except archived; 'active' includes probation.
const STATUS_FILTERS = [['all','All'],['active','Active'],['suspended','Suspended'],['on_leave','On Leave'],['inactive','Inactive'],['terminated','Terminated'],['archived','Archived']]
const matchesStatusFilter = (status, f) => f === 'all' ? status !== 'archived' : f === 'active' ? (status === 'active' || status === 'probation') : status === f

// Database errors in plain English (shared rules in lib/dbErrors).
function friendlyError(err) {
  const msg = err?.message || ''
  if (/duplicate key|unique constraint|already exists/i.test(msg) && /email/i.test(msg)) return 'An employee with this email already exists.'
  if (/duplicate key|unique constraint|already exists/i.test(msg) && /employee_id_number/i.test(msg)) return 'An employee with this ID number already exists.'
  return readableError(err)
}

export default function Personnel() {
  const { profile } = useAuth()
  const isMobile = window.innerWidth < 640
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [filterRole, setFilterRole] = useState('all')
  const [selected, setSelected]     = useState(null)
  const [view, setView]             = useState('grid')
  const [showImport, setShowImport] = useState(false)
  const [bulkSelected, setBulkSelected] = useState(new Set())
  const [bulkMode, setBulkMode]     = useState(false)
  const [bulkActing, setBulkActing] = useState(false)
  const [mainView, setMainView]     = useState('directory') // 'directory' | 'photo_approvals'
  const [showAdd, setShowAdd]       = useState(false)
  const [tileFilter, setTileFilter] = useState(null)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [companyPlan, setCompanyPlan] = useState('trial')
  const loadTimeoutRef = useRef(null)
  const [profileTab, setProfileTab] = useState('overview')
  const [statusModal, setStatusModal] = useState(null)   // emp object or null
  const [statusTab, setStatusTab]     = useState('active') // see STATUS_FILTERS
  const canViewSensitive = atLeast(profile?.role, 'lieutenant')
  const canEdit = atLeast(profile?.role, 'lieutenant')

  useEffect(() => {
    console.log('[Personnel] useEffect fired, company_id:', profile?.company_id)
    loadEmployees()
  }, [profile])

  // Keep an open profile in sync after the list reloads (for example after a status change).
  useEffect(() => { setSelected(s => s ? (employees.find(e => e.id === s.id) || s) : s) }, [employees])

  async function loadEmployees() {
    if (!profile?.company_id) {
      console.log('[Personnel] loadEmployees skipped — no company_id. profile:', JSON.stringify(profile))
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    clearTimeout(loadTimeoutRef.current)
    loadTimeoutRef.current = setTimeout(() => {
      setLoading(false)
      setError('Failed to load data. Please refresh.')
    }, 10000)

    console.log('[Personnel] loadEmployees — company_id:', profile.company_id)

    try {
      console.log('[Personnel] querying employee and company')
      const [{ data, error }, { data: compData, error: compErr }] = await Promise.all([
        supabase
          .from('employee')
          .select('id,company_id,first_name,middle_name,last_name,email,role,status,employment_type,employment_classification,position_title,hire_date,is_armed,has_app_access,profile_photo_url,employee_id_number,invitation_status,terminated_date,probation_end_date')
          .eq('company_id', profile.company_id)
          .order('last_name', { ascending: true }),
        supabase.from('company').select('plan').eq('id', profile.company_id).single(),
      ])

      console.log('[Personnel] employees count:', data?.length, '| error:', error)
      console.log('[Personnel] company data:', JSON.stringify(compData), '| error:', compErr)

      if (error) setError(friendlyError(error))
      else setEmployees(data || [])
      setCompanyPlan(compData?.plan || 'trial')
    } catch (err) {
      console.error('[Personnel] loadEmployees threw:', err)
      setError('Failed to load data. Please refresh.')
    } finally {
      clearTimeout(loadTimeoutRef.current)
      setLoading(false)
    }
  }

  const filtered = useMemo(() => employees.filter(e => {
    const name = `${e.first_name} ${e.last_name}`.toLowerCase()
    const matchSearch = !search || name.includes(search.toLowerCase()) || e.email?.toLowerCase().includes(search.toLowerCase()) || e.employee_id_number?.toLowerCase().includes(search.toLowerCase()) || e.position_title?.toLowerCase().includes(search.toLowerCase())
    const matchTile = !tileFilter || tileFilter === 'total' ||
      (tileFilter === 'unarmed' && !e.is_armed) ||
      (tileFilter === 'armed' && e.is_armed) ||
      (tileFilter === 'appAccess' && e.has_app_access) ||
      (tileFilter === 'pendingInvite' && e.invitation_status === 'sent' && !e.has_app_access)
    const matchStatusTab = matchesStatusFilter(e.status, statusTab)
    return matchSearch && matchTile && matchStatusTab && (filterRole==='all'||e.role===filterRole)
  }), [employees, search, filterRole, tileFilter, statusTab])

  const stats = useMemo(() => ({
    total: employees.length,
    unarmed: employees.filter(e => !e.is_armed).length,
    armed: employees.filter(e => e.is_armed).length,
    appAccess: employees.filter(e => e.has_app_access).length,
    pendingInvite: employees.filter(e => e.invitation_status === 'sent' && !e.has_app_access).length,
  }), [employees])

  function initials(e) { return `${e.first_name?.[0]??''}${e.last_name?.[0]??''}`.toUpperCase() }

  if (loading) return <div style={{padding:'24px'}}>{[...Array(6)].map((_,i)=><div key={i} style={{height:'130px',borderRadius:'10px',marginBottom:'12px'}} className="skeleton"/>)}</div>
  if (error) return <div style={{padding:'40px',textAlign:'center',color:'var(--color-danger)'}}>{error} <button onClick={loadEmployees}>Retry</button></div>

  return (
    <div style={{padding:isMobile?'12px':'24px',animation:'fadeIn 200ms ease'}}>
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}`}</style>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'24px',flexWrap:'wrap',gap:'12px'}}>
        <div>
          <h2 style={{fontFamily:'var(--font-display)',fontSize:'28px',letterSpacing:'2px',color:'var(--text-primary)',lineHeight:1}}>PERSONNEL</h2>
          <p style={{fontSize:'12px',color:'var(--text-muted)',marginTop:'4px'}}>{employees.length} total employees</p>
          {canEdit && (
            <div style={{display:'flex',gap:'2px',marginTop:'10px'}}>
              {[['directory','Directory'],['photo_approvals','Photo Approvals']].map(([v,l])=>(
                <button key={v} onClick={()=>setMainView(v)} style={{padding:'6px 14px',fontSize:'12px',background:'transparent',border:'none',cursor:'pointer',fontFamily:'var(--font-condensed)',letterSpacing:'0.5px',borderBottom:`2px solid ${mainView===v?'var(--accent)':'transparent'}`,color:mainView===v?'var(--accent)':'var(--text-muted)',transition:'all 150ms ease',fontWeight:mainView===v?700:400}}>{l}</button>
              ))}
            </div>
          )}
        </div>
        {canEdit && (
          <div style={{display:'flex',gap:'8px',flexWrap:'wrap'}}>
            {bulkMode && bulkSelected.size > 0 && (
              <BulkActionBar
                count={bulkSelected.size}
                companyId={profile.company_id}
                selectedIds={[...bulkSelected]}
                employees={employees}
                filtered={filtered}
                setBulkSelected={setBulkSelected}
                onDone={() => { setBulkSelected(new Set()); setBulkMode(false); loadEmployees() }}
                onCancel={() => { setBulkSelected(new Set()); setBulkMode(false) }}
              />
            )}
            <button style={{display:'flex',alignItems:'center',gap:'8px',background:bulkMode?'var(--accent-bg)':'var(--bg-card)',color:bulkMode?'var(--accent)':'var(--text-secondary)',border:`1px solid ${bulkMode?'var(--accent-border)':'var(--border-subtle)'}`,borderRadius:'var(--radius-md)',padding:'0 16px',height:'44px',fontFamily:'var(--font-condensed)',fontSize:'13px',letterSpacing:'1px',cursor:'pointer'}} onClick={() => { setBulkMode(m=>!m); setBulkSelected(new Set()) }}>
              <Icon name="check-square" size={15}/>{bulkMode ? 'EXIT BULK' : 'BULK SELECT'}
            </button>
            <button style={{display:'flex',alignItems:'center',gap:'8px',background:'var(--bg-card)',color:'var(--text-secondary)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'0 16px',height:'44px',fontFamily:'var(--font-condensed)',fontSize:'13px',letterSpacing:'1px',cursor:'pointer'}} onClick={() => setShowImport(true)}><Icon name="upload" size={15}/>IMPORT CSV</button>
            <button onClick={() => {
              const billableCount = employees.filter(e => e.status === 'active' || e.status === 'on_leave').length
              if (!canAddOfficer(companyPlan, billableCount) && profile?.company_id !== NPS_COMPANY_ID) {
                setShowUpgrade(true)
                return
              }
              setShowAdd(true)
            }} style={{display:'flex',alignItems:'center',gap:'8px',background:'var(--accent)',color:'var(--text-inverse)',border:'none',borderRadius:'var(--radius-md)',padding:'0 20px',height:'44px',fontFamily:'var(--font-condensed)',fontSize:'14px',fontWeight:700,letterSpacing:'1px',cursor:'pointer'}}><Icon name="plus" size={16}/>ADD EMPLOYEE</button>
          </div>
        )}
      </div>

      {/* Status filter tabs */}
      <div style={{display:'flex',gap:'2px',marginBottom:'16px',borderBottom:'1px solid var(--border)',paddingBottom:0,overflowX:'auto'}}>
        {STATUS_FILTERS.map(([v,l])=>(
          <button key={v} onClick={()=>setStatusTab(v)} style={{padding:'8px 16px',fontSize:'12px',background:'transparent',border:'none',cursor:'pointer',fontFamily:'var(--font-condensed)',letterSpacing:'0.5px',borderBottom:`2px solid ${statusTab===v?'var(--accent)':'transparent'}`,color:statusTab===v?'var(--accent)':'var(--text-muted)',transition:'all 150ms ease',fontWeight:statusTab===v?700:400,marginBottom:'-1px'}}>
            {l}
            <span style={{marginLeft:'6px',fontSize:'11px',background:statusTab===v?'var(--accent-bg)':'var(--border)',color:statusTab===v?'var(--accent)':'var(--text-muted)',padding:'1px 6px',borderRadius:'10px'}}>
              {employees.filter(e=>matchesStatusFilter(e.status, v)).length}
            </span>
          </button>
        ))}
      </div>

      <div style={{display:'grid',gridTemplateColumns:isMobile?'repeat(2,1fr)':'repeat(5,1fr)',gap:'10px',marginBottom:'20px'}}>
        {[
          {key:'total',label:'Total Employees',value:stats.total},
          {key:'unarmed',label:'Unarmed',value:stats.unarmed},
          {key:'armed',label:'Armed',value:stats.armed},
          {key:'appAccess',label:'App Access',value:stats.appAccess},
          {key:'pendingInvite',label:'Pending Invite',value:stats.pendingInvite},
        ].map(t=>(
          <button key={t.key} onClick={()=>setTileFilter(tileFilter===t.key?null:t.key)}
            style={{background:'var(--bg-card)',border:`1px solid ${tileFilter===t.key?'var(--accent)':'var(--border-subtle)'}`,borderRadius:'var(--radius-md)',padding:'14px 16px',textAlign:'left',cursor:'pointer',transition:'all 150ms ease',outline:'none',width:'100%'}}>
            <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'4px'}}>{t.label}</div>
            <div style={{fontFamily:'var(--font-display)',fontSize:'26px',letterSpacing:'1px',color:tileFilter===t.key?'var(--accent)':'var(--text-primary)',lineHeight:1}}>{t.value}</div>
          </button>
        ))}
      </div>

      <div style={{display:'flex',gap:'10px',marginBottom:'16px',flexWrap:'wrap',alignItems:'center'}}>
        <div style={{position:'relative',flex:1,minWidth:'200px'}}>
          <Icon name="search" size={16} color="var(--text-muted)" style={{position:'absolute',left:'12px',top:'50%',transform:'translateY(-50%)',pointerEvents:'none'}}/>
          <input type="search" placeholder="Search name, email, ID, position..." value={search} onChange={e=>setSearch(e.target.value)}
            style={{width:'100%',padding:'10px 12px 10px 38px',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',color:'var(--text-primary)',fontSize:'13px',outline:'none',boxSizing:'border-box',height:'44px'}}
            onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border-subtle)'}/>
        </div>
        <select value={filterRole} onChange={e=>setFilterRole(e.target.value)} style={{padding:'0 12px',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',color:'var(--text-primary)',fontSize:'13px',height:'44px',cursor:'pointer',minWidth:'140px'}}>
          <option value="all">All Roles</option>
          {buildRoleOptions(profile?.company).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <div style={{display:'flex',gap:'4px',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'4px'}}>
          {['grid','list'].map(v=>(
            <button key={v} onClick={()=>setView(v)} style={{width:'36px',height:'36px',border:'none',borderRadius:'6px',background:view===v?'var(--accent-bg)':'transparent',color:view===v?'var(--accent)':'var(--text-muted)',cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
              <Icon name={v==='grid'?'grid':'menu'} size={15}/>
            </button>
          ))}
        </div>
      </div>

      {mainView==='photo_approvals' && <PhotoApprovalsTab companyId={profile.company_id} />}
      {mainView==='directory' && (
      <>
      {(search||filterRole!=='all') && <div style={{fontSize:'12px',color:'var(--text-muted)',marginBottom:'12px'}}>Showing {filtered.length} of {employees.length}</div>}

      {filtered.length===0 && (
        <div style={{textAlign:'center',padding:'60px 24px',color:'var(--text-muted)'}}>
          <Icon name="users" size={40} color="var(--border-subtle)"/>
          <div style={{marginTop:'16px',fontSize:'15px'}}>No employees found</div>
        </div>
      )}

      {view==='grid' && filtered.length>0 && (
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))',gap:'12px'}}>
          {filtered.map(emp=>(
            <div key={emp.id} style={{position:'relative'}}>
              {bulkMode && (
                <div style={{position:'absolute',top:'10px',left:'10px',zIndex:2}} onClick={e=>e.stopPropagation()}>
                  <input type="checkbox" checked={bulkSelected.has(emp.id)} onChange={()=>{ setBulkSelected(prev=>{ const n=new Set(prev); n.has(emp.id)?n.delete(emp.id):n.add(emp.id); return n }) }} style={{width:'18px',height:'18px',accentColor:'var(--accent)',cursor:'pointer'}}/>
                </div>
              )}
              <EmpCard emp={emp} ini={initials(emp)} canViewSensitive={canViewSensitive} onStatusAction={canEdit?(emp)=>setStatusModal(emp):null} onClick={()=>bulkMode ? setBulkSelected(prev=>{ const n=new Set(prev); n.has(emp.id)?n.delete(emp.id):n.add(emp.id); return n }) : setSelected(emp)} selected={bulkMode && bulkSelected.has(emp.id)}/>
            </div>
          ))}
        </div>
      )}

      {view==='list' && filtered.length>0 && (
        <div style={{overflowX:isMobile?'auto':'visible'}}>
        <div style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',overflow:'hidden',minWidth:isMobile?'580px':'auto'}}>
          <div style={{display:'grid',gridTemplateColumns:bulkMode?'32px 2fr 1.5fr 1fr 1fr 80px':'2fr 1.5fr 1fr 1fr 80px',padding:'10px 16px',borderBottom:'1px solid var(--border)',fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)'}}>
            {bulkMode && <span></span>}<span>Name</span><span>Position</span><span>Role</span><span>Status</span><span></span>
          </div>
          {filtered.map((emp,i)=><EmpRow key={emp.id} emp={emp} ini={initials(emp)} isLast={i===filtered.length-1} bulkMode={bulkMode} bulkSelected={bulkSelected} setBulkSelected={setBulkSelected} onClick={()=>setSelected(emp)}/>)}
        </div>
        </div>
      )}

      {selected && <EmployeeProfile emp={selected} allEmployees={filtered} activeTab={profileTab} onTabChange={setProfileTab} onNavigate={setSelected} canViewSensitive={canViewSensitive} canEdit={canEdit} onClose={()=>setSelected(null)} onRefresh={loadEmployees} profile={profile}/>}
      {showAdd && <AddEmployeeModal companyId={profile.company_id} onClose={()=>setShowAdd(false)} onSaved={()=>{setShowAdd(false);loadEmployees()}}/>}
      {showImport && <CSVImportModal companyId={profile.company_id} onClose={() => setShowImport(false)} onImported={() => { setShowImport(false); loadEmployees() }} />}
      {statusModal && <EmployeeStatusModal emp={statusModal} onClose={()=>setStatusModal(null)} onDone={()=>{setStatusModal(null);loadEmployees()}}/>}
      {showUpgrade && <UpgradeModal planId={companyPlan} resource="officer" onClose={() => setShowUpgrade(false)} />}
      </>
      )}
    </div>
  )
}

// ── CSV Import Modal ──────────────────────────────────────────────────────────

const CSV_FIELDS = ['first_name','last_name','email','phone_number','role','position_title','status','employment_type']
// VALID_ROLES is computed dynamically inside CSVImportModal from company.custom_ranks

function parseCSV(text) {
  const lines = text.trim().split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length < 2) return { error:'File must have a header row and at least one data row.' }
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/\s+/g,'_').replace(/[^a-z_]/g,''))
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g,''))
    const row = {}
    headers.forEach((h,j) => { row[h] = vals[j] || '' })
    rows.push(row)
  }
  return { headers, rows }
}

function CSVImportModal({ companyId, onClose, onImported }) {
  const toast = useToast()
  const { profile } = useAuth()
  const validRoles = useMemo(() => buildRoleOptions(profile?.company).map(o => o.value), [profile?.company])
  const fileRef   = useRef(null)
  const [preview, setPreview] = useState(null)
  const [error, setError]     = useState(null)
  const [importing, setImporting] = useState(false)
  const [result, setResult]   = useState(null)

  function handleFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      const parsed = parseCSV(ev.target.result)
      if (parsed.error) { setError(parsed.error); setPreview(null); return }
      setError(null)
      setPreview(parsed)
    }
    reader.readAsText(file)
  }

  async function doImport() {
    if (!preview?.rows?.length) return
    setImporting(true)
    let success = 0, failed = 0, sideFailed = 0
    for (const row of preview.rows) {
      if (!row.first_name || !row.last_name) { failed++; continue }
      const role = validRoles.includes(row.role) ? row.role : 'officer'
      const { data: newEmp, error } = await supabase.from('employee').insert({
        company_id: companyId,
        first_name: row.first_name,
        last_name:  row.last_name,
        email:      row.email || null,
        role,
        position_title: row.position_title || null,
        status:     ['active','inactive','terminated','probation'].includes(row.status) ? row.status : 'active',
        employment_type: ['full_time','part_time','contract'].includes(row.employment_type) ? row.employment_type : 'full_time',
        has_app_access: false,
        invitation_status: 'pending',
      }).select('id').single()
      if (!error && newEmp?.id) {
        try {
          await createEmployeeSideRows(newEmp.id, companyId, { private: row.phone_number ? { phone_number: row.phone_number } : undefined })
        } catch (e) {
          console.error('[CSVImport] side rows failed for', newEmp.id, e)
          sideFailed++
        }
      }
      if (error) failed++; else success++
      if (!error && newEmp?.id) {
        supabase.from('channel').select('id').eq('company_id', companyId).eq('is_general', true).maybeSingle()
          .then(({ data: ch }) => { if (ch?.id) supabase.from('channel_member').insert({ channel_id: ch.id, employee_id: newEmp.id }).then(() => {}, () => {}) })
          .catch(() => {})
      }
    }
    setImporting(false)
    if (sideFailed) toast(`${sideFailed} imported employee${sideFailed!==1?'s':''} saved without phone/private details`, 'error')
    setResult({ success, failed })
  }

  const ov  = { position:'fixed', inset:0, background:'rgba(0,0,0,0.65)', zIndex:400, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'32px 16px', overflowY:'auto' }
  const mod = { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-lg)', padding:'28px', width:'100%', maxWidth:'700px', boxShadow:'var(--shadow-modal)', flexShrink:0 }
  const inp = { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)' }
  const btn = { display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 22px', height:'44px', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px', cursor:'pointer', transition:'opacity 150ms ease' }
  const gho = { display:'inline-flex', alignItems:'center', gap:'8px', background:'transparent', color:'var(--text-secondary)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'0 18px', height:'44px', fontFamily:'var(--font-condensed)', fontSize:'13px', letterSpacing:'1px', cursor:'pointer' }

  return (
    <div style={ov} onClick={e => { if (e.target===e.currentTarget) onClose() }}>
      <div style={mod}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'20px' }}>
          <div style={{ fontFamily:'var(--font-display)', fontSize:'22px', letterSpacing:'1.5px', color:'var(--text-primary)' }}>IMPORT EMPLOYEES</div>
          <button style={{ background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:'4px', display:'flex' }} onClick={onClose}><Icon name="x" size={18}/></button>
        </div>

        {result ? (
          <div style={{ textAlign:'center', padding:'20px 0' }}>
            <Icon name="check-circle" size={40} color="var(--color-success)" />
            <div style={{ fontFamily:'var(--font-display)', fontSize:'24px', letterSpacing:'2px', color:'var(--text-primary)', margin:'12px 0 6px' }}>IMPORT COMPLETE</div>
            <div style={{ fontSize:'14px', color:'var(--text-secondary)' }}>{result.success} employees imported{result.failed > 0 ? `, ${result.failed} skipped (missing name)` : ''}.</div>
            <button style={{ ...btn, marginTop:'24px' }} onClick={onImported}>DONE</button>
          </div>
        ) : (
          <>
            <div style={{ background:'var(--bg-surface)', borderRadius:'var(--radius-sm)', padding:'14px 16px', marginBottom:'18px', fontSize:'12px', color:'var(--text-muted)', lineHeight:1.6 }}>
              CSV must have a header row. Recognized columns: <strong style={{ color:'var(--text-secondary)' }}>{CSV_FIELDS.join(', ')}</strong>. First/last name required. Role must be one of: {validRoles.join(', ')}.
            </div>

            <div style={{ marginBottom:'16px' }}>
              <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFile} style={{ display:'none' }} />
              <button style={{ ...gho, width:'100%', justifyContent:'center', borderStyle:'dashed' }} onClick={() => fileRef.current?.click()}>
                <Icon name="upload" size={15} />CHOOSE CSV FILE
              </button>
            </div>

            {error && <div style={{ fontSize:'13px', color:'var(--color-danger)', marginBottom:'14px', padding:'10px 12px', background:'var(--color-danger-bg)', borderRadius:'var(--radius-sm)' }}>{error}</div>}

            {preview && (
              <>
                <div style={{ fontSize:'12px', color:'var(--color-success)', marginBottom:'12px' }}>
                  {preview.rows.length} rows parsed · Columns: {preview.headers.join(', ')}
                </div>
                <div style={{ border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', overflow:'auto', maxHeight:'260px', marginBottom:'18px' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'12px' }}>
                    <thead>
                      <tr>{preview.headers.slice(0,7).map(h => <th key={h} style={{ padding:'7px 10px', textAlign:'left', fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'0.5px', fontFamily:'var(--font-condensed)', borderBottom:'1px solid var(--border)', background:'var(--bg-surface)' }}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {preview.rows.slice(0,10).map((row,i) => (
                        <tr key={i} style={{ borderBottom:'1px solid var(--border)' }}>
                          {preview.headers.slice(0,7).map(h => <td key={h} style={{ padding:'7px 10px', color: (h==='first_name'||h==='last_name')&&!row[h] ? 'var(--color-danger)' : 'var(--text-secondary)' }}>{row[h]||<span style={{color:'var(--text-muted)'}}>—</span>}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.rows.length > 10 && <div style={{ padding:'8px 12px', fontSize:'11px', color:'var(--text-muted)', borderTop:'1px solid var(--border)' }}>+{preview.rows.length-10} more rows</div>}
                </div>
                <div style={{ display:'flex', gap:'10px' }}>
                  <button style={{ ...btn, opacity:importing?0.6:1 }} onClick={doImport} disabled={importing}>
                    <Icon name="upload" size={14} />{importing ? `IMPORTING...` : `IMPORT ${preview.rows.length} EMPLOYEES`}
                  </button>
                  <button style={gho} onClick={onClose}>CANCEL</button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function EmpCard({emp,ini,canViewSensitive,onClick,onStatusAction}) {
  const rc=ROLE_COLORS[emp.role]||ROLE_COLORS.officer
  const sc=STATUS_COLORS[emp.status]||STATUS_COLORS.inactive
  const [hover,setHover]=useState(false)
  return (
    <div style={{position:'relative',background:'var(--bg-card)',border:`1px solid ${hover?'var(--accent-border)':'var(--border-subtle)'}`,borderRadius:'var(--radius-md)',padding:'18px',transition:'all 150ms ease',display:'flex',flexDirection:'column',gap:'10px',minHeight:'160px',cursor:'pointer'}}
      onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onClick={onClick}>
      {onStatusAction && (
        <button onClick={e=>{e.stopPropagation();onStatusAction(emp)}} style={{position:'absolute',top:'12px',right:'12px',background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px',borderRadius:'var(--radius-sm)',fontSize:'16px',lineHeight:1,display:'flex',alignItems:'center',justifyContent:'center',width:'28px',height:'28px'}} title="Status actions">
          ⋯
        </button>
      )}
      <div style={{display:'flex',alignItems:'center',gap:'12px',paddingRight:onStatusAction?'24px':0}}>
        <div style={{width:'44px',height:'44px',borderRadius:'50%',background:'var(--accent)',display:'flex',alignItems:'center',justifyContent:'center',fontFamily:'var(--font-condensed)',fontSize:'15px',fontWeight:700,color:'var(--text-inverse)',flexShrink:0,overflow:'hidden'}}>
          {emp.profile_photo_url?<img src={emp.profile_photo_url} alt="" style={{width:'100%',height:'100%',objectFit:'cover'}}/>:ini}
        </div>
        <div style={{minWidth:0}}>
          <div style={{fontSize:'14px',fontWeight:600,color:'var(--text-primary)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{emp.first_name} {emp.last_name}</div>
          <div style={{fontSize:'12px',color:'var(--text-muted)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{emp.position_title||'—'}</div>
        </div>
      </div>
      <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
        <span style={{fontSize:'11px',fontWeight:600,padding:'2px 8px',borderRadius:'10px',background:rc.bg,color:rc.color}}>{ROLE_LABELS[emp.role]??emp.role}</span>
        <span style={{fontSize:'11px',fontWeight:600,padding:'2px 8px',borderRadius:'10px',background:sc.bg,color:sc.color}}>{STATUS_LABELS[emp.status]??emp.status??'Unknown'}</span>
        {emp.is_armed&&<span style={{fontSize:'11px',fontWeight:600,padding:'2px 8px',borderRadius:'10px',background:'rgba(201,162,39,0.12)',color:'var(--accent)'}}>Armed</span>}
        {emp.has_app_access || emp.invitation_status==='accepted'
          ? <span style={{fontSize:'10px',fontWeight:700,padding:'2px 7px',borderRadius:'10px',background:'var(--color-success-bg)',color:'var(--color-success)'}}>APP ACCESS</span>
          : emp.invitation_status==='sent'
            ? <span style={{fontSize:'10px',fontWeight:700,padding:'2px 7px',borderRadius:'10px',background:'var(--color-warning-bg)',color:'var(--color-warning)'}}>INVITED</span>
            : emp.invitation_status==='expired'
              ? <span style={{fontSize:'10px',fontWeight:700,padding:'2px 7px',borderRadius:'10px',background:'var(--color-danger-bg)',color:'var(--color-danger)'}}>EXPIRED</span>
              : <span style={{fontSize:'10px',fontWeight:700,padding:'2px 7px',borderRadius:'10px',background:'var(--border)',color:'var(--text-muted)'}}>NOT INVITED</span>
        }
      </div>
      {canViewSensitive&&emp.email&&<div style={{fontSize:'12px',color:'var(--text-muted)',marginTop:'auto'}}>{emp.email}</div>}
    </div>
  )
}

function EmpRow({emp,ini,isLast,onClick,bulkMode,bulkSelected,setBulkSelected}) {
  const rc=ROLE_COLORS[emp.role]||ROLE_COLORS.officer
  const sc=STATUS_COLORS[emp.status]||STATUS_COLORS.inactive
  const [hover,setHover]=useState(false)
  const isChecked = !!(bulkMode && bulkSelected?.has(emp.id))

  function handleRowClick() {
    if (bulkMode) {
      setBulkSelected(prev=>{ const n=new Set(prev); n.has(emp.id)?n.delete(emp.id):n.add(emp.id); return n })
    } else {
      onClick()
    }
  }

  return (
    <button onClick={handleRowClick} onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}
      style={{display:'grid',gridTemplateColumns:bulkMode?'32px 2fr 1.5fr 1fr 1fr 80px':'2fr 1.5fr 1fr 1fr 80px',padding:'12px 16px',borderBottom:isLast?'none':'1px solid var(--border)',background:hover||isChecked?'var(--bg-card-hover)':'transparent',border:'none',width:'100%',cursor:'pointer',textAlign:'left',alignItems:'center',gap:'8px'}}>
      {bulkMode && (
        <div onClick={e=>e.stopPropagation()}>
          <input type="checkbox" checked={isChecked} onChange={()=>{ setBulkSelected(prev=>{ const n=new Set(prev); n.has(emp.id)?n.delete(emp.id):n.add(emp.id); return n }) }}
            style={{width:'16px',height:'16px',accentColor:'var(--accent)',cursor:'pointer'}}/>
        </div>
      )}
      <div style={{display:'flex',alignItems:'center',gap:'10px',minWidth:0}}>
        <div style={{width:'32px',height:'32px',borderRadius:'50%',background:'var(--accent)',display:'flex',alignItems:'center',justifyContent:'center',fontFamily:'var(--font-condensed)',fontSize:'12px',fontWeight:700,color:'var(--text-inverse)',flexShrink:0}}>{ini}</div>
        <div style={{minWidth:0}}>
          <div style={{fontSize:'13px',fontWeight:600,color:'var(--text-primary)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{emp.first_name} {emp.last_name}</div>
          {emp.employee_id_number&&<div style={{fontSize:'11px',color:'var(--text-muted)'}}>#{emp.employee_id_number}</div>}
        </div>
      </div>
      <div style={{fontSize:'13px',color:'var(--text-secondary)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{emp.position_title||'—'}</div>
      <span style={{fontSize:'11px',fontWeight:600,padding:'2px 8px',borderRadius:'10px',background:rc.bg,color:rc.color,display:'inline-block'}}>{ROLE_LABELS[emp.role]??emp.role}</span>
      <span style={{fontSize:'11px',fontWeight:600,padding:'2px 8px',borderRadius:'10px',background:sc.bg,color:sc.color,display:'inline-block'}}>{STATUS_LABELS[emp.status]??emp.status??'Unknown'}</span>
      <div style={{display:'flex',alignItems:'center',gap:'6px',justifyContent:'flex-end'}}>
        {emp.is_armed&&<Icon name="shield" size={14} color="var(--accent)"/>}
        {emp.has_app_access&&<Icon name="phone" size={14} color="var(--color-info)"/>}
        {!bulkMode&&<Icon name="chevron-right" size={14} color="var(--text-muted)"/>}
      </div>
    </button>
  )
}

// ── Bulk Action Bar ───────────────────────────────────────────────────────────

function BulkConfirmModal({ action, count, companyId, selectedIds, employees, onDone, onClose }) {
  const toast = useToast()
  const { profile } = useAuth()
  const roleOptions = buildRoleOptions(profile?.company)
  const [acting, setActing] = useState(false)
  const [reason, setReason] = useState('')
  const [role, setRole] = useState('officer')
  const [channels, setChannels] = useState([])
  const [channelId, setChannelId] = useState(null)
  const [loadingChannels, setLoadingChannels] = useState(false)

  const empMap = useMemo(() => {
    const m = {}
    ;(employees||[]).forEach(e => { m[e.id] = e })
    return m
  }, [employees])
  const withEmail = useMemo(() => selectedIds.filter(id => empMap[id]?.email), [selectedIds, empMap])

  useEffect(() => {
    if (action?.type !== 'add_to_channel') return
    setLoadingChannels(true)
    supabase.from('channel').select('id,name').eq('company_id', companyId).order('name')
      .then(({ data }) => { setChannels(data||[]); if (data?.[0]?.id) setChannelId(data[0].id) })
      .finally(() => setLoadingChannels(false))
  }, [action?.type, companyId])

  async function handleConfirm() {
    setActing(true)
    try {
      let results
      if (action.type === 'set_status') {
        // set_employee_status sets timestamps, stores the reason and logs the change.
        results = await Promise.allSettled(selectedIds.map(async id => {
          const { error } = await setEmployeeStatus(id, action.value, REASON_REQUIRED.includes(action.value) ? reason : null)
          if (error) throw error
        }))
      } else if (action.type === 'set_armed') {
        results = await Promise.allSettled(selectedIds.map(id => supabase.from('employee').update({ is_armed: action.value }).eq('id', id).eq('company_id', companyId)))
      } else if (action.type === 'set_role') {
        // set_user_role updates employee.role and user_profile.role together.
        results = await Promise.allSettled(selectedIds.map(async id => {
          const { error } = await setUserRole(id, role, reason)
          if (error) throw error
        }))
      } else if (action.type === 'revoke_access') {
        results = await Promise.allSettled(selectedIds.map(id => supabase.from('employee').update({ has_app_access: false }).eq('id', id).eq('company_id', companyId)))
      } else if (action.type === 'invite') {
        results = await Promise.allSettled(withEmail.map(async id => {
          const emp = empMap[id]
          // Shared helper: sends the invite and sets invitation_status to 'sent' on success.
          const { error } = await sendEmployeeInvite({ ...emp, company_id: companyId }, profile?.company?.name)
          if (error) throw error
        }))
      } else if (action.type === 'add_to_channel') {
        if (!channelId) { toast('Select a channel first', 'error'); setActing(false); return }
        results = await Promise.allSettled(selectedIds.map(id => supabase.from('channel_member').upsert({ channel_id: channelId, employee_id: id }, { ignoreDuplicates: true })))
      }
      const ok = results.filter(r => r.status === 'fulfilled').length
      const fail = results.filter(r => r.status === 'rejected').length
      const total = results.length
      const firstErr = results.find(r => r.status === 'rejected')?.reason
      const why = firstErr ? ` ${dbErrorMessage(firstErr)}` : ''
      if (fail === 0) toast(`Updated ${ok} employee${ok!==1?'s':''}`, 'success')
      else if (ok === 0) toast(`Update failed. No employees were changed.${why}`, 'error')
      else toast(`Updated ${ok} of ${total} employees (${fail} failed).${why}`, 'error')
      onDone()
    } catch(e) {
      toast(e.message||'Something went wrong', 'error')
    } finally {
      setActing(false)
    }
  }

  const inpStyle = {width:'100%',padding:'10px 12px',background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'13px',outline:'none',cursor:'pointer',boxSizing:'border-box'}
  const lbl = {fontSize:'11px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'6px'}

  let title = '', body = null, canConfirm = true
  if (action.type === 'set_status') {
    const labels = {active:'Active',inactive:'Inactive',on_leave:'On Leave',suspended:'Suspended',terminated:'Terminated',archived:'Archived'}
    title = `Set ${count} employee${count!==1?'s':''} to ${labels[action.value]||action.value}`
    if (REASON_REQUIRED.includes(action.value)) {
      body = (
        <div>
          <div style={lbl}>{{suspended:'Reason for suspension',terminated:'Reason for termination',archived:'Reason for archiving'}[action.value]}</div>
          <textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Required..." rows={3}
            style={{...inpStyle,cursor:'text',resize:'vertical',lineHeight:1.5,fontFamily:'var(--font-body)'}}/>
        </div>
      )
      canConfirm = reason.trim().length > 0
    }
  } else if (action.type === 'set_armed') {
    title = `Set ${count} employee${count!==1?'s':''} to ${action.value?'Armed':'Unarmed'}`
  } else if (action.type === 'set_role') {
    title = `Change role for ${count} employee${count!==1?'s':''}`
    body = (
      <div>
        <div style={lbl}>New Role</div>
        <select value={role} onChange={e=>setRole(e.target.value)} style={inpStyle}>
          {roleOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <div style={{...lbl,marginTop:'12px'}}>Reason (optional)</div>
        <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={2}
          style={{...inpStyle,cursor:'text',resize:'vertical',lineHeight:1.5,fontFamily:'var(--font-body)'}}/>
        <div style={{fontSize:'11px',color:'var(--text-muted)',marginTop:'8px',lineHeight:1.5}}>Permission changes take effect at each employee's next login.</div>
      </div>
    )
  } else if (action.type === 'revoke_access') {
    title = `Revoke app access for ${count} employee${count!==1?'s':''}`
    body = <div style={{fontSize:'13px',color:'var(--text-secondary)',lineHeight:1.6}}>These employees will no longer be able to log in to the app. Their records will remain intact and access can be re-granted at any time.</div>
  } else if (action.type === 'invite') {
    const noEmail = count - withEmail.length
    title = `Invite ${withEmail.length} employee${withEmail.length!==1?'s':''} to app`
    body = (
      <div style={{fontSize:'13px',color:'var(--text-secondary)',lineHeight:1.7}}>
        {withEmail.length} employee{withEmail.length!==1?'s':''} have email addresses and will receive an invite.
        {noEmail > 0 && <> <strong style={{color:'var(--color-warning)'}}>{noEmail} employee{noEmail!==1?'s have':' has'} no email address</strong> and will be skipped.</>}
      </div>
    )
    canConfirm = withEmail.length > 0
  } else if (action.type === 'add_to_channel') {
    title = `Add ${count} employee${count!==1?'s':''} to channel`
    body = loadingChannels
      ? <div style={{fontSize:'12px',color:'var(--text-muted)'}}>Loading channels…</div>
      : channels.length === 0
        ? <div style={{fontSize:'13px',color:'var(--text-muted)'}}>No channels found for this company.</div>
        : <div>
            <div style={lbl}>Channel</div>
            <select value={channelId||''} onChange={e=>setChannelId(e.target.value)} style={inpStyle}>
              {channels.map(ch=><option key={ch.id} value={ch.id}>{ch.name}</option>)}
            </select>
          </div>
    canConfirm = !!channelId && !loadingChannels
  }

  return (
    <>
      <div onClick={onClose} style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',zIndex:600}}/>
      <div style={{position:'fixed',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:'min(480px,95vw)',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-lg)',padding:'28px',zIndex:601,boxShadow:'var(--shadow-modal)',maxHeight:'90vh',overflowY:'auto'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'20px'}}>
          <div style={{fontFamily:'var(--font-display)',fontSize:'17px',letterSpacing:'2px',color:'var(--text-primary)'}}>{title.toUpperCase()}</div>
          <button onClick={onClose} style={{background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px',display:'flex'}}><Icon name="x" size={18}/></button>
        </div>
        {body && <div style={{marginBottom:'20px'}}>{body}</div>}
        <div style={{display:'flex',gap:'10px'}}>
          <button onClick={handleConfirm} disabled={!canConfirm||acting}
            style={{flex:1,height:'44px',background:'var(--accent)',border:'none',borderRadius:'var(--radius-md)',color:'var(--text-inverse)',fontFamily:'var(--font-condensed)',fontSize:'13px',fontWeight:700,letterSpacing:'1px',cursor:'pointer',opacity:(!canConfirm||acting)?0.5:1}}>
            {acting?'WORKING…':'CONFIRM'}
          </button>
          <button onClick={onClose} style={{height:'44px',background:'transparent',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',color:'var(--text-secondary)',fontFamily:'var(--font-condensed)',fontSize:'13px',cursor:'pointer',padding:'0 20px'}}>CANCEL</button>
        </div>
      </div>
    </>
  )
}

function BulkActionBar({ count, companyId, selectedIds, employees, filtered, setBulkSelected, onDone, onCancel }) {
  const [open, setOpen] = useState(false)
  const [modal, setModal] = useState(null)
  const dropRef = useRef(null)
  const { can: statusCan } = usePermissions(STATUS_PERMISSION_KEYS)

  useEffect(() => {
    if (!open) return
    function handle(e) { if (dropRef.current && !dropRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [open])

  const filteredIdSet = useMemo(() => new Set(filtered.map(e => e.id)), [filtered])
  const selectedVisibleCount = selectedIds.filter(id => filteredIdSet.has(id)).length
  const allVisible = filtered.length > 0 && selectedVisibleCount === filtered.length
  const someVisible = selectedVisibleCount > 0 && !allVisible
  const selectAllRef = useRef(null)
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = someVisible }, [someVisible])

  function toggleSelectAll() {
    if (allVisible) setBulkSelected(new Set())
    else setBulkSelected(new Set(filtered.map(e => e.id)))
  }

  function pick(type, value) { setOpen(false); setModal({ type, value }) }

  // 'probation' is not a status set_employee_status accepts, so it is not offered in bulk.
  const SECTIONS = [
    { label:'Status', items:[
      { label:'Set Active',        action:()=>pick('set_status','active') },
      { label:'Set Inactive',      action:()=>pick('set_status','inactive') },
      { label:'Place on Leave',    action:()=>pick('set_status','on_leave') },
      ...(statusCan['employees.suspend']   ? [{ label:'Suspend…',   action:()=>pick('set_status','suspended') }] : []),
      ...(statusCan['employees.terminate'] ? [{ label:'Terminate…', action:()=>pick('set_status','terminated') }] : []),
    ]},
    { label:'Permissions', items:[
      { label:'Change Role…',      action:()=>pick('set_role') },
      { label:'Invite to App',     action:()=>pick('invite') },
      { label:'Revoke App Access', action:()=>pick('revoke_access') },
    ]},
    { label:'Classification', items:[
      { label:'Set Armed',         action:()=>pick('set_armed', true) },
      { label:'Set Unarmed',       action:()=>pick('set_armed', false) },
    ]},
    { label:'Messaging', items:[
      { label:'Add to Channel…',   action:()=>pick('add_to_channel') },
    ]},
  ]

  return (
    <>
      <div style={{display:'flex',alignItems:'center',gap:'8px',padding:'8px 14px',background:'var(--accent-bg)',border:'1px solid var(--accent-border)',borderRadius:'var(--radius-md)',flexWrap:'wrap'}}>
        <input type="checkbox" ref={selectAllRef} checked={allVisible} onChange={toggleSelectAll}
          style={{width:'16px',height:'16px',accentColor:'var(--accent)',cursor:'pointer',flexShrink:0}}/>
        <span style={{fontSize:'13px',color:'var(--accent)',fontFamily:'var(--font-condensed)',fontWeight:700,letterSpacing:'0.5px'}}>{count} selected</span>
        <div style={{position:'relative'}} ref={dropRef}>
          <button onClick={()=>setOpen(o=>!o)}
            style={{display:'inline-flex',alignItems:'center',gap:'6px',background:'var(--accent)',color:'var(--text-inverse)',border:'none',borderRadius:'var(--radius-sm)',padding:'0 14px',height:'36px',fontFamily:'var(--font-condensed)',fontSize:'12px',fontWeight:700,letterSpacing:'1px',cursor:'pointer'}}>
            ACTIONS <Icon name="chevron-down" size={12}/>
          </button>
          {open && (
            <div style={{position:'absolute',top:'calc(100% + 4px)',left:0,background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',zIndex:300,minWidth:'200px',boxShadow:'var(--shadow-modal)',padding:'6px 0',overflowY:'auto',maxHeight:'420px'}}>
              {SECTIONS.map((sec,si)=>(
                <div key={si}>
                  <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)',padding:'8px 14px 4px',borderTop:si>0?'1px solid var(--border-subtle)':undefined,marginTop:si>0?'4px':undefined}}>
                    {sec.label}
                  </div>
                  {sec.items.map((item,ii)=>(
                    <button key={ii} onClick={item.action}
                      style={{display:'block',width:'100%',textAlign:'left',padding:'8px 14px',background:'transparent',border:'none',fontSize:'13px',color:'var(--text-primary)',cursor:'pointer',fontFamily:'var(--font-body)'}}
                      onMouseEnter={e=>e.currentTarget.style.background='var(--bg-card-hover)'}
                      onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                      {item.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <button onClick={onCancel}
          style={{display:'inline-flex',alignItems:'center',gap:'6px',background:'transparent',color:'var(--text-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'0 14px',height:'36px',fontFamily:'var(--font-condensed)',fontSize:'12px',letterSpacing:'1px',cursor:'pointer'}}>
          CANCEL
        </button>
      </div>
      {modal && (
        <BulkConfirmModal
          action={modal}
          count={count}
          companyId={companyId}
          selectedIds={selectedIds}
          employees={employees}
          onDone={() => { setModal(null); onDone() }}
          onClose={() => setModal(null)}
        />
      )}
    </>
  )
}

// ── Photo Approvals Tab ───────────────────────────────────────────────────────

function PhotoApprovalsTab({ companyId }) {
  const [emps, setEmps]   = useState([])
  const [loading, setLoading] = useState(true)
  const [acting, setActing]   = useState(null)

  useEffect(() => { load() }, [companyId])
  async function load() {
    setLoading(true)
    const { data } = await supabase.from('employee')
      .select('id,first_name,last_name,role,profile_photo_url,profile_photo_status')
      .eq('company_id', companyId)
      .eq('profile_photo_status','pending')
    setEmps(data||[])
    setLoading(false)
  }
  async function decide(id, approve) {
    setActing(id)
    try {
      if (approve) {
        await supabase.from('employee').update({ profile_photo_status:'approved' }).eq('id',id).eq('company_id',companyId)
      } else {
        await supabase.from('employee').update({ profile_photo_status:'rejected', profile_photo_url:null }).eq('id',id).eq('company_id',companyId)
      }
      load()
    } catch(e) {
      // swallow
    } finally {
      setActing(null)
    }
  }

  if (loading) return <div style={{padding:'20px',color:'var(--text-muted)',fontSize:'12px',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>LOADING...</div>

  return (
    <div>
      <div style={{fontSize:'12px',color:'var(--text-muted)',marginBottom:'14px'}}>{emps.length} photo{emps.length!==1?'s':''} pending approval</div>
      {emps.length===0 ? (
        <div style={{textAlign:'center',padding:'48px',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)'}}>
          <Icon name="check-circle" size={28} color="var(--color-success)"/>
          <div style={{marginTop:'10px',fontSize:'14px',color:'var(--color-success)',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>ALL CLEAR — No photos pending</div>
        </div>
      ) : (
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(260px,1fr))',gap:'12px'}}>
          {emps.map(emp=>(
            <div key={emp.id} style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'16px',display:'flex',flexDirection:'column',gap:'12px'}}>
              <div style={{display:'flex',alignItems:'center',gap:'12px'}}>
                <img src={emp.profile_photo_url} alt="" style={{width:'56px',height:'56px',borderRadius:'50%',objectFit:'cover',border:'2px solid var(--border)',flexShrink:0}} onError={e=>e.target.style.opacity='0.3'}/>
                <div>
                  <div style={{fontSize:'14px',fontWeight:600,color:'var(--text-primary)'}}>{emp.first_name} {emp.last_name}</div>
                  <div style={{fontSize:'11px',color:'var(--text-muted)',marginTop:'2px'}}>{ROLE_LABELS[emp.role]||emp.role}</div>
                  <span style={{fontSize:'10px',color:'var(--color-warning)',background:'var(--color-warning-bg)',padding:'1px 6px',borderRadius:'10px',fontFamily:'var(--font-condensed)',fontWeight:700,letterSpacing:'0.5px',marginTop:'4px',display:'inline-block'}}>PENDING</span>
                </div>
              </div>
              <div style={{display:'flex',gap:'8px'}}>
                <button style={{flex:1,height:'36px',background:'var(--color-success-bg)',border:'1px solid rgba(58,170,106,0.3)',borderRadius:'var(--radius-sm)',color:'var(--color-success)',fontFamily:'var(--font-condensed)',fontSize:'12px',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:'6px',opacity:acting===emp.id?0.6:1}} onClick={()=>decide(emp.id,true)} disabled={acting===emp.id}><Icon name="check" size={13}/>APPROVE</button>
                <button style={{flex:1,height:'36px',background:'var(--color-danger-bg)',border:'1px solid rgba(192,57,43,0.3)',borderRadius:'var(--radius-sm)',color:'var(--color-danger)',fontFamily:'var(--font-condensed)',fontSize:'12px',fontWeight:700,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',gap:'6px',opacity:acting===emp.id?0.6:1}} onClick={()=>decide(emp.id,false)} disabled={acting===emp.id}><Icon name="x" size={13}/>REJECT</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Add Employee Modal ────────────────────────────────────────────────────────

function AddEmployeeModal({ companyId, onClose, onSaved }) {
  const toast = useToast()
  const { profile } = useAuth()
  const roleOptions = buildRoleOptions(profile?.company)
  const [form, setForm] = useState({
    first_name:'', last_name:'', email:'', phone_number:'',
    role:'officer', position_title:'', status:'active',
    employment_type:'full_time', is_armed:false,
  })
  const [saving, setSaving]   = useState(false)
  const [error,  setError]    = useState(null)
  const [success,setSuccess]  = useState(false)
  const [sendingInvite, setSendingInvite] = useState(false)
  const [savedEmp, setSavedEmp] = useState(null)
  const [inviteNow, setInviteNow] = useState(true)
  const [inviteResult, setInviteResult] = useState(null)   // { ok, text } after an invite attempt
  const fe = useFieldErrors()

  function setF(k,v) { setForm(p=>({...p,[k]:v})) }
  const foc = e => { e.target.style.borderColor='var(--border-focus)' }
  const blr = e => { e.target.style.borderColor='var(--border)' }
  const inp = { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'9px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)', transition:'border-color 150ms ease' }
  const lbl = { fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'5px' }

  async function save() {
    setError(null)
    if (!fe.check({
      first_name: requireText(form.first_name, 'Enter a first name.'),
      last_name:  requireText(form.last_name, 'Enter a last name.'),
      email:      requireEmail(form.email),
      role:       requireText(form.role, 'Choose a role.'),
    })) return
    if (!companyId) { setError('Your company could not be found. Refresh the page and try again.'); return }

    setSaving(true); setError(null)
    try {
      const { data, error: err } = await supabase.from('employee').insert({
        company_id:       companyId,
        first_name:       form.first_name.trim(),
        last_name:        form.last_name.trim(),
        email:            form.email.trim(),
        role:             form.role,
        position_title:   form.position_title.trim() || null,
        status:           form.status,
        employment_type:  form.employment_type,
        is_armed:         form.is_armed,
        has_app_access:   false,
        invitation_status:'pending',
      }).select().single()
      if (err) throw err
      try {
        const phone = form.phone_number.trim()
        await createEmployeeSideRows(data.id, companyId, { private: phone ? { phone_number: phone } : undefined })
      } catch (sideErr) {
        console.error('[AddEmployee] side rows failed:', sideErr)
        toast('Employee added, but phone could not be saved. Edit the employee to add it.', 'error')
      }
      supabase.from('channel').select('id').eq('company_id', companyId).eq('is_general', true).maybeSingle()
        .then(({ data: ch }) => { if (ch?.id) supabase.from('channel_member').insert({ channel_id: ch.id, employee_id: data.id }).then(() => {}, () => {}) })
        .catch(() => {})
      setSavedEmp(data)
      setSuccess(true)
      // Invite only after the employee row has saved.
      if (inviteNow) {
        const ok = await sendInvite(data)
        if (!ok) return   // keep the modal open so the failure message is read
      } else {
        toast('Employee added successfully')
      }
      setTimeout(() => { onSaved() }, 2500)
    } catch(e) {
      const msg = friendlyError(e)
      if (msg === 'An employee with this email already exists.') fe.setError('email', msg)
      else setError(msg)
    } finally {
      setSaving(false)
    }
  }

  // Same invite as the employee profile's Invite button. On failure the employee
  // is kept and invitation_status is set back to 'pending' so it can be retried.
  async function sendInvite(emp = savedEmp) {
    if (!emp?.email) return false
    setSendingInvite(true)
    const { error } = await sendEmployeeInvite({ ...emp, company_id: companyId }, profile?.company?.name)
    setSendingInvite(false)
    if (error) {
      await supabase.from('employee').update({ invitation_status: 'pending' }).eq('id', emp.id).eq('company_id', companyId)
      setInviteResult({ ok:false, text:`Employee added, but the invite email could not be sent: ${friendlyError(error).replace(/\.?$/, '.')} Invitation status is Pending. Use Invite to App to try again.` })
      toast('Employee added. Invite email failed.', 'error')
      return false
    }
    setInviteResult({ ok:true, text:`Invite sent to ${emp.email}.` })
    toast(`Employee added. Invite sent to ${emp.email}`)
    return true
  }

  const ov  = { position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',zIndex:400,display:'flex',alignItems:'flex-start',justifyContent:'center',padding:'32px 16px',overflowY:'auto' }
  const mod = { background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-lg)',padding:'28px',width:'100%',maxWidth:'540px',boxShadow:'var(--shadow-modal)',flexShrink:0 }

  return (
    <div style={ov} onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
      <div style={mod}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'22px'}}>
          <div style={{fontFamily:'var(--font-display)',fontSize:'22px',letterSpacing:'1.5px',color:'var(--text-primary)'}}>ADD EMPLOYEE</div>
          <button style={{background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px',display:'flex'}} onClick={onClose}><Icon name="x" size={18}/></button>
        </div>

        {success ? (
          <div style={{textAlign:'center',padding:'20px 0'}}>
            <Icon name="check-circle" size={40} color="var(--color-success)"/>
            <div style={{fontFamily:'var(--font-display)',fontSize:'20px',letterSpacing:'2px',color:'var(--text-primary)',margin:'12px 0 6px'}}>EMPLOYEE ADDED</div>
            <div style={{fontSize:'13px',color:'var(--text-secondary)',marginBottom:'20px'}}>{savedEmp?.first_name} {savedEmp?.last_name} has been added successfully.</div>
            {inviteResult && <div style={{fontSize:'13px',lineHeight:1.5,padding:'10px 14px',borderRadius:'var(--radius-sm)',marginBottom:'16px',textAlign:'left',background:inviteResult.ok?'var(--color-success-bg)':'var(--color-danger-bg)',color:inviteResult.ok?'var(--color-success)':'var(--color-danger)',border:`1px solid ${inviteResult.ok?'rgba(58,170,106,0.3)':'rgba(192,57,43,0.3)'}`}}>{inviteResult.text}</div>}
            {!inviteResult?.ok && <button onClick={() => sendInvite()} disabled={sendingInvite} style={{display:'inline-flex',alignItems:'center',gap:'8px',background:'var(--color-info-bg)',color:'var(--color-info)',border:'1px solid rgba(91,159,224,0.3)',borderRadius:'var(--radius-sm)',padding:'0 20px',height:'42px',fontFamily:'var(--font-condensed)',fontSize:'13px',fontWeight:700,letterSpacing:'1px',cursor:'pointer',opacity:sendingInvite?0.6:1}}>
              <Icon name="mail" size={14}/>{sendingInvite?'SENDING...':'INVITE TO APP'}
            </button>}
            {inviteResult && !inviteResult.ok && <div style={{marginTop:'12px'}}><button onClick={onSaved} style={{background:'transparent',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-secondary)',fontFamily:'var(--font-condensed)',fontSize:'12px',letterSpacing:'1px',cursor:'pointer',padding:'0 16px',height:'36px'}}>CLOSE</button></div>}
          </div>
        ) : (
          <>
            {error && <div style={{background:'var(--color-danger-bg)',border:'1px solid rgba(192,57,43,0.3)',borderRadius:'var(--radius-sm)',padding:'10px 14px',fontSize:'13px',color:'var(--color-danger)',marginBottom:'16px'}}>{error}</div>}
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'12px',marginBottom:'12px'}}>
              <FormField label="First Name" required labelStyle={lbl} style={{marginBottom:0}} {...fe.field('first_name')}><input style={inp} value={form.first_name} onChange={e=>setF('first_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Jane"/></FormField>
              <FormField label="Last Name" required labelStyle={lbl} style={{marginBottom:0}} {...fe.field('last_name')}><input style={inp} value={form.last_name} onChange={e=>setF('last_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Smith"/></FormField>
              <FormField label="Email" required labelStyle={lbl} style={{marginBottom:0}} hint={inviteNow && form.email.trim() ? `Invite will be sent to ${form.email.trim()}` : null} {...fe.field('email')}><input style={inp} type="email" value={form.email} onChange={e=>setF('email',e.target.value)} onFocus={foc} onBlur={blr} placeholder="jane@company.com"/></FormField>
              <div><div style={lbl}>Phone</div><input style={inp} value={form.phone_number} onChange={e=>setF('phone_number',e.target.value)} onFocus={foc} onBlur={blr} placeholder="(555) 000-0000"/></div>
              <FormField label="Role" required labelStyle={lbl} style={{marginBottom:0}} {...fe.field('role')}><select style={{...inp,cursor:'pointer'}} value={form.role} onChange={e=>setF('role',e.target.value)} onFocus={foc} onBlur={blr}>{roleOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></FormField>
              <div><div style={lbl}>Position Title</div><input style={inp} value={form.position_title} onChange={e=>setF('position_title',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Security Officer"/></div>
              <div><div style={lbl}>Status</div><select style={{...inp,cursor:'pointer'}} value={form.status} onChange={e=>setF('status',e.target.value)}><option value="active">Active</option><option value="probation">Probation</option><option value="inactive">Inactive</option></select></div>
              <div><div style={lbl}>Employment Type</div><select style={{...inp,cursor:'pointer'}} value={form.employment_type} onChange={e=>setF('employment_type',e.target.value)}><option value="full_time">Full Time</option><option value="part_time">Part Time</option><option value="contract">Contract</option></select></div>
            </div>
            <label style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'13px',color:'var(--text-primary)',cursor:'pointer',marginBottom:'20px'}}>
              <input type="checkbox" checked={form.is_armed} onChange={e=>setF('is_armed',e.target.checked)} style={{accentColor:'var(--accent)',width:'16px',height:'16px',cursor:'pointer'}}/>Armed Officer
            </label>
            <label style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'13px',color:'var(--text-primary)',cursor:'pointer',marginTop:'-12px',marginBottom:'20px'}}>
              <input type="checkbox" checked={inviteNow} onChange={e=>setInviteNow(e.target.checked)} style={{accentColor:'var(--accent)',width:'16px',height:'16px',cursor:'pointer'}}/>Send invite email now
            </label>
            <div style={{display:'flex',gap:'10px'}}>
              <button onClick={save} disabled={saving} style={{display:'inline-flex',alignItems:'center',gap:'8px',background:'var(--accent)',color:'var(--text-inverse)',border:'none',borderRadius:'var(--radius-sm)',padding:'0 22px',height:'44px',fontFamily:'var(--font-condensed)',fontSize:'13px',fontWeight:700,letterSpacing:'1px',cursor:'pointer',opacity:saving?0.6:1}}>
                <Icon name="user-plus" size={14}/>{saving?'SAVING...':'ADD EMPLOYEE'}
              </button>
              <button onClick={onClose} style={{display:'inline-flex',alignItems:'center',gap:'8px',background:'transparent',color:'var(--text-secondary)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'0 18px',height:'44px',fontFamily:'var(--font-condensed)',fontSize:'13px',letterSpacing:'1px',cursor:'pointer'}}>CANCEL</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ── Employee Status / Delete Modal ────────────────────────────────────────────

// showFor: only offered for these current statuses. Options without it are hidden
// when they equal the current status (so Archive is hidden for archived employees).
// Reactivate / Rehire / Restore come first.
const STATUS_OPTIONS = [
  { id:'reactivate', label:'Reactivate Employee', description:'Returns the employee to active status. Their record and history are kept.', color:'#3aaa6a', icon:'refresh-cw', requiresNote:false, reversible:true, showFor:REACTIVATE_FROM },
  { id:'rehire',     label:'Rehire Employee',     description:'Returns the employee to active status. Their record and history are kept.', color:'#3aaa6a', icon:'user-plus',  requiresNote:false, reversible:true, showFor:['terminated'] },
  { id:'restore',    label:'Restore Employee',    description:'Returns the employee to active status. Their record and history are kept.', color:'#3aaa6a', icon:'archive',    requiresNote:false, reversible:true, showFor:['archived'] },
  { id:'on_leave',   label:'Place on Leave',           description:'Employee is on approved leave. Status can be reversed when they return.',                               color:'var(--color-info,#5b9fe0)',icon:'calendar', requiresNote:true,  noteLabel:'Leave reason (type, notes)', reversible:true },
  { id:'suspended',  label:'Suspend Employee',          description:'Temporarily suspends access. Employee remains in the system and can be reinstated.',                   color:'var(--color-warning)',  icon:'minus-circle', requiresNote:true,  noteLabel:'Reason for suspension', reversible:true },
  { id:'terminated', label:'Terminate Employment',      description:'Ends employment. The record is retained for legal and payroll compliance. Can be reversed by a rehire.',                       color:'var(--color-danger)',   icon:'x',  requiresNote:true,  noteLabel:'Reason for termination', reversible:true },
  { id:'archived',   label:'Archive Employee',          description:'Hides from active lists. Record is preserved and can be restored at any time.',                        color:'var(--text-muted)',     icon:'archive', requiresNote:true,  noteLabel:'Reason for archiving', reversible:true },
  { id:'deleted',    label:'Permanently Delete',        description:'IRREVERSIBLE. All data will be permanently deleted and cannot be recovered. This cannot be undone.',   color:'#dc2626',               icon:'trash-2', requiresNote:true,  noteLabel:'This cannot be undone. Type DELETE to confirm', reversible:false, requiresConfirmText:'DELETE' },
]

const ACTIVATE_OPTION_STATUS = { reactivate:'active', rehire:'active', restore:'active' }
const STATUS_PERMISSION_KEYS = ['employees.suspend','employees.terminate','employees.archive','employees.rehire']

// Permission key that must be granted for an option to be offered (null = no extra key).
function optionPermission(optId, currentStatus) {
  if (optId === 'reactivate') return permissionForActivation(currentStatus)
  if (optId === 'rehire')     return 'employees.rehire'
  if (optId === 'restore')    return 'employees.archive'
  return permissionForStatus(optId)
}

function EmployeeStatusModal({ emp, onClose, onDone }) {
  const toast = useToast()
  const [selected, setSelected] = useState(null)
  const [note, setNote]         = useState('')
  const [saving, setSaving]     = useState(false)
  const [error, setError]       = useState(null)
  const { can } = usePermissions(STATUS_PERMISSION_KEYS)
  const options = STATUS_OPTIONS
    .filter(o => o.showFor ? o.showFor.includes(emp.status) : o.id !== emp.status)
    .filter(o => { const key = optionPermission(o.id, emp.status); return !key || can[key] })
  const opt = options.find(o => o.id === selected)

  const canConfirm = opt && (
    !opt.requiresNote || note.trim().length > 0
  ) && (
    !opt.requiresConfirmText || note.trim() === opt.requiresConfirmText
  )

  async function confirm() {
    if (!opt) return
    setSaving(true); setError(null)
    try {
      if (opt.id === 'deleted') {
        // Direct delete; the database may refuse (e.g. records under the 7-year retention hold).
        const { data: deleted, error: delErr } = await supabase.from('employee').delete().eq('id', emp.id).eq('company_id', emp.company_id).select('id')
        if (delErr) throw delErr
        if (!deleted?.length) throw { message: 'The employee was not deleted. Their records may be under the retention hold, or you may not have permission.' }   // blocked by RLS: no error, 0 rows
        toast('Employee permanently deleted', 'info')
      } else {
        // set_employee_status sets timestamps, writes the reason to employee_hr and logs the change.
        const status = ACTIVATE_OPTION_STATUS[opt.id] || opt.id
        const { error: stErr } = await setEmployeeStatus(emp.id, status, status === 'active' ? null : note)
        if (stErr) throw stErr
        toast({ reactivate:'Employee reactivated', rehire:'Employee rehired', restore:'Employee restored' }[opt.id] || 'Employee status updated', 'info')
      }
      onDone()
    } catch(e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div onClick={onClose} style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',zIndex:500,backdropFilter:'blur(2px)'}}/>
      <div style={{position:'fixed',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:'min(520px,95vw)',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-lg)',padding:'28px',zIndex:501,boxShadow:'var(--shadow-modal)',maxHeight:'90vh',overflowY:'auto'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'20px'}}>
          <div style={{fontFamily:'var(--font-display)',fontSize:'18px',letterSpacing:'2px',color:'var(--text-primary)'}}>CHANGE STATUS</div>
          <button onClick={onClose} style={{background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'4px',display:'flex'}}><Icon name="x" size={18}/></button>
        </div>
        <div style={{fontSize:'13px',color:'var(--text-secondary)',marginBottom:'18px'}}>
          <strong style={{color:'var(--text-primary)'}}>{emp.first_name} {emp.last_name}</strong> · {emp.position_title||emp.role} · Current status: <strong>{emp.status}</strong>
        </div>

        <div style={{display:'flex',flexDirection:'column',gap:'8px',marginBottom:'18px'}}>
          {options.map(opt => (
            <button key={opt.id} onClick={()=>{setSelected(opt.id);setNote('')}}
              style={{textAlign:'left',padding:'14px 16px',borderRadius:'var(--radius-md)',border:`2px solid ${selected===opt.id?opt.color:'var(--border-subtle)'}`,background:selected===opt.id?`${opt.color}11`:'var(--bg-surface)',cursor:'pointer',transition:'all 150ms ease',display:'flex',alignItems:'flex-start',gap:'12px'}}>
              <span style={{lineHeight:1,flexShrink:0,marginTop:'1px',display:'flex'}}><Icon name={opt.icon} size={18} color={opt.color} /></span>
              <div>
                <div style={{fontSize:'13px',fontWeight:700,color:selected===opt.id?opt.color:'var(--text-primary)',marginBottom:'3px'}}>{opt.label}</div>
                <div style={{fontSize:'12px',color:'var(--text-muted)',lineHeight:1.5}}>{opt.description}</div>
                {!opt.reversible && <div style={{fontSize:'11px',color:'var(--color-danger)',marginTop:'4px',fontWeight:600}}>NOT REVERSIBLE</div>}
              </div>
            </button>
          ))}
        </div>

        {opt?.requiresNote && (
          <div style={{marginBottom:'16px'}}>
            <div style={{fontSize:'11px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'6px'}}>{opt.noteLabel}</div>
            {opt.requiresConfirmText
              ? <input value={note} onChange={e=>setNote(e.target.value)} placeholder={`Type ${opt.requiresConfirmText} to confirm`}
                  style={{width:'100%',padding:'10px 12px',background:'var(--bg-input)',border:`1px solid ${note===opt.requiresConfirmText?'var(--color-danger)':'var(--border)'}`,borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'13px',outline:'none',boxSizing:'border-box',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}/>
              : <textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Required..." rows={2}
                  style={{width:'100%',padding:'10px 12px',background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-primary)',fontSize:'13px',outline:'none',resize:'vertical',lineHeight:1.5,boxSizing:'border-box',fontFamily:'var(--font-body)'}}/>
            }
          </div>
        )}

        {error && <div style={{padding:'8px 12px',borderRadius:'var(--radius-sm)',marginBottom:'12px',fontSize:'12px',background:'var(--color-danger-bg)',color:'var(--color-danger)',border:'1px solid rgba(192,57,43,0.3)'}}>{error}</div>}

        <div style={{display:'flex',gap:'10px'}}>
          <button onClick={confirm} disabled={!canConfirm||saving}
            style={{flex:1,height:'44px',background:opt?.color||'var(--accent)',color:'#fff',border:'none',borderRadius:'var(--radius-md)',fontFamily:'var(--font-condensed)',fontSize:'13px',fontWeight:700,letterSpacing:'1px',cursor:'pointer',opacity:(!canConfirm||saving)?0.5:1}}>
            {saving?'SAVING...':opt?`CONFIRM: ${opt.label.toUpperCase()}`:'SELECT AN ACTION'}
          </button>
          <button onClick={onClose} style={{height:'44px',background:'transparent',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',color:'var(--text-secondary)',fontFamily:'var(--font-condensed)',fontSize:'13px',cursor:'pointer',padding:'0 20px'}}>CANCEL</button>
        </div>
      </div>
    </>
  )
}
