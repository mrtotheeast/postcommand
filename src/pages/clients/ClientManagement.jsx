import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { withLoadTimeout } from '../../lib/withLoadTimeout'
import { atLeast } from '../../config/roles'
import Icon from '../../components/ui/Icon'
import { useToast } from '../../components/ui/Toast'
import ClientBilling from './ClientBilling'
import ArchiveClientDialog from './ArchiveClientDialog'
import { usePermission } from '../../hooks/usePermission'
import { BUCKETS, buildPath, uploadFile, SignedLink } from '../../lib/storageFiles'
import TaxExemptionFields, { TaxExemptionSummary, useCompanyJurisdictions, loadExemptions, validateExemptions, saveExemptions } from './TaxExemptionFields'
import { dbErrorMessage, readableError } from '../../lib/dbErrors'
import { FormField } from '../../components/ui/FormField'
import { useFieldErrors } from '../../hooks/useFieldErrors'
import { requireText, requireEmail } from '../../lib/formErrors'
import ContractDrawer, { STATUS as SERVICE_STATUS, renewalFlag } from '../contracts/ContractDrawer'
import { fmtDate as fmtContractDate } from '../contracts/ContractDialogs'
import { blanksToNull, numberOrNull } from '../../lib/formValues'
import UploadFormatNote from '../../components/ui/UploadFormatNote'

const CONTRACT_STATUS = { active:{label:'Active',color:'var(--color-success)',bg:'var(--color-success-bg)'}, expired:{label:'Expired',color:'var(--color-danger)',bg:'var(--color-danger-bg)'}, pending:{label:'Pending',color:'var(--color-warning)',bg:'var(--color-warning-bg)'} }
const CLIENT_STATUS = { active:{label:'Active',color:'var(--color-success)',bg:'var(--color-success-bg)'}, inactive:{label:'Inactive',color:'var(--text-muted)',bg:'var(--border)'}, suspended:{label:'Suspended',color:'var(--color-warning)',bg:'var(--color-warning-bg)'} }
const ONBOARDING_STEPS = ['Contract Signed','Site Survey Complete','Post Orders Drafted','Staff Assigned','Go-Live Date Set','First Billing Invoice Sent']

const s = {
  page:    { padding:'24px', maxWidth:'1200px', animation:'fadeIn 200ms ease' },
  heading: { fontFamily:'var(--font-display)', fontSize:'28px', letterSpacing:'2px', color:'var(--text-primary)', lineHeight:1, marginBottom:'4px' },
  sub:     { fontSize:'12px', color:'var(--text-muted)', marginBottom:'24px' },
  card:    { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', overflow:'hidden' },
  th:      { textAlign:'left', fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', padding:'8px 14px', borderBottom:'1px solid var(--border)', whiteSpace:'nowrap' },
  tr:      { borderBottom:'1px solid var(--border)', cursor:'pointer', transition:'background 150ms ease' },
  td:      { padding:'12px 14px', fontSize:'13px', color:'var(--text-secondary)', verticalAlign:'middle' },
  tdName:  { padding:'12px 14px', fontSize:'13px', color:'var(--text-primary)', fontWeight:600, verticalAlign:'middle' },
  pill:    { display:'inline-flex', alignItems:'center', padding:'2px 8px', borderRadius:'10px', fontSize:'11px', fontWeight:700, fontFamily:'var(--font-condensed)', letterSpacing:'0.5px', whiteSpace:'nowrap' },
  panel:   { position:'fixed', top:0, right:0, bottom:0, width:'min(520px,100vw)', background:'var(--bg-surface)', borderLeft:'1px solid var(--border)', zIndex:200, display:'flex', flexDirection:'column', overflow:'hidden', animation:'slideIn 200ms ease' },
  panelHead:{ padding:'18px 20px', borderBottom:'1px solid var(--border)', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 },
  panelBody:{ flex:1, overflowY:'auto' },
  tabRow:  { display:'flex', gap:'2px', padding:'0 20px', borderBottom:'1px solid var(--border)', flexShrink:0 },
  tab:     { padding:'10px 14px', fontSize:'12px', color:'var(--text-secondary)', background:'transparent', border:'none', cursor:'pointer', fontFamily:'var(--font-condensed)', letterSpacing:'0.5px', borderBottom:'2px solid transparent', marginBottom:'-1px', transition:'all 150ms ease' },
  tabAct:  { color:'var(--accent)', borderBottom:'2px solid var(--accent)', fontWeight:700 },
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:400, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'32px 16px', overflowY:'auto' },
  modal:   { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-lg)', padding:'28px', width:'100%', maxWidth:'520px', boxShadow:'var(--shadow-modal)', flexShrink:0 },
  lbl:     { fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'5px' },
  inp:     { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'9px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)', transition:'border-color 150ms ease' },
  btn:     { display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 20px', height:'42px', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px', cursor:'pointer' },
  ghost:   { display:'inline-flex', alignItems:'center', gap:'8px', background:'transparent', color:'var(--text-secondary)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'0 18px', height:'42px', fontFamily:'var(--font-condensed)', fontSize:'13px', letterSpacing:'1px', cursor:'pointer' },
}

export default function ClientManagement() {
  const { profile, effectiveRole, profileConfirmed } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const isMobile = window.innerWidth < 640
  // View As aware. Same roles as the Clients nav item; the route itself has no role guard.
  const canView   = ['chief','super_admin'].includes(effectiveRole)
  const canDelete = atLeast(effectiveRole, 'chief')
  const canEdit   = usePermission('clients.edit')
  const canBill   = ['chief','super_admin'].includes(effectiveRole)
  useEffect(() => {
    if (profileConfirmed && !canView) navigate('/dashboard', { replace: true })
  }, [profileConfirmed, canView, navigate])
  const [clients,    setClients]    = useState([])
  const [sites,      setSites]      = useState([])
  const [loading,    setLoading]    = useState(true)
  const [search,     setSearch]     = useState('')
  const [selected,   setSelected]   = useState(null)
  const [panelTab,   setPanelTab]   = useState('overview')
  const [showModal,  setShowModal]  = useState(false)
  const [editClient, setEditClient] = useState(null)
  const [deleting,   setDeleting]   = useState(null)
  const [archiving,  setArchiving]  = useState(null) // { client, contracts, reason }

  useEffect(() => { if (profile?.company_id && canView) load() }, [profile, canView])

  const load = withLoadTimeout(async function load() {
    setLoading(true)
    try {
      const [{ data:cl }, { data:si }, { data:ct }] = await Promise.all([
        supabase.from('client').select('*').eq('company_id',profile.company_id).is('deletion_date',null).order('name'),
        supabase.from('site').select('id,name,client_id').eq('company_id',profile.company_id),
        supabase.from('client_contact').select('client_id,full_name,phone,email').eq('company_id',profile.company_id).eq('is_main_contact',true),
      ])
      const contactMap = {}
      for (const c of (ct||[])) contactMap[c.client_id] = c
      const merged = (cl||[]).map(c => ({
        ...c,
        contact_name:  contactMap[c.id]?.full_name || null,
        contact_phone: contactMap[c.id]?.phone     || null,
        contact_email: contactMap[c.id]?.email     || null,
      }))
      setClients(merged); setSites(si||[])
    } catch(e) {
    } finally {
      setLoading(false)
    }
  }, { setLoading })

  // Hard delete only when the client has no service contracts (service_contract.client_id
  // is ON DELETE RESTRICT and contracts must be kept 7 years). Otherwise offer archive.
  async function handleDelete(client) {
    setDeleting(client.id)
    try {
      const { data: contracts, error: cErr } = await supabase.from('service_contract')
        .select('id,status,jurisdiction_code').eq('client_id', client.id).eq('company_id', profile.company_id)
      if (cErr) throw cErr
      if (contracts.length > 0) { setArchiving({ client, contracts }); return }

      const linkedSites = sites.filter(s => s.client_id === client.id)
      const siteWarning = linkedSites.length > 0
        ? `\n\nWarning: this client has ${linkedSites.length} site${linkedSites.length !== 1 ? 's' : ''} (${linkedSites.map(s=>s.name).join(', ')}) that will also need to be removed or reassigned before deletion can succeed.`
        : ''
      if (!window.confirm(`Permanently delete "${client.name}"?${siteWarning}\n\nThis cannot be undone.`)) return

      const { error } = await supabase.from('client').delete().eq('id', client.id).eq('company_id', profile.company_id)
      if (error) {
        if (error.code === '23503') setArchiving({ client, contracts: [], reason: 'it still has sites, contacts, or other linked records' })
        else toast(dbErrorMessage(error), 'error')
        return
      }
      if (selected?.id === client.id) setSelected(null)
      toast(`${client.name} deleted`)
      load()
    } catch(e) {
      toast(dbErrorMessage(e), 'error')
    } finally {
      setDeleting(null)
    }
  }

  const filtered = useMemo(() => clients.filter(c => !search || c.name?.toLowerCase().includes(search.toLowerCase())), [clients,search])

  const clientSites = (id) => sites.filter(s=>s.client_id===id)

  if (loading) return <div style={{padding:'24px'}}>{[...Array(5)].map((_,i)=><div key={i} className="skeleton" style={{height:'52px',borderRadius:'8px',marginBottom:'10px'}}/>)}</div>

  return (
    <div style={{...s.page, padding:isMobile?'12px':'24px'}}>
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}} @keyframes slideIn{from{transform:translateX(30px);opacity:0}to{transform:translateX(0);opacity:1}}`}</style>
      <h2 style={s.heading}>CLIENT MANAGEMENT</h2>
      <p style={s.sub}>Manage client accounts, contracts, and onboarding.</p>
      <div style={{display:'flex',gap:'10px',marginBottom:'16px',flexWrap:'wrap'}}>
        <input style={s.inp} placeholder="Search clients..." value={search} onChange={e=>setSearch(e.target.value)} onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border)'}/>
        {canEdit && <button style={s.btn} onClick={()=>{setEditClient(null);setShowModal(true)}}><Icon name="plus" size={15}/>ADD CLIENT</button>}
      </div>
      <div style={{...s.card, overflowX:isMobile?'auto':'visible'}}>
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:isMobile?'600px':'auto'}}>
          <thead><tr>{['Company','Contact','Phone','Email','Sites','Status','Actions'].map(h=><th key={h} style={s.th}>{h}</th>)}</tr></thead>
          <tbody>
            {filtered.map(c => {
              const cnt = clientSites(c.id).length
              const st  = CLIENT_STATUS[c.status] || CLIENT_STATUS.active
              return (
                <tr key={c.id} style={s.tr} onClick={()=>{setSelected(c);setPanelTab('overview')}} onMouseEnter={e=>e.currentTarget.style.background='var(--bg-card-hover)'} onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                  <td style={s.tdName}>{c.name||'—'}</td>
                  <td style={s.td}>{c.contact_name||'—'}</td>
                  <td style={s.td}>{c.contact_phone||'—'}</td>
                  <td style={s.td}>{c.contact_email||'—'}</td>
                  <td style={s.td}>{cnt} site{cnt!==1?'s':''}</td>
                  <td style={s.td}><span style={{...s.pill,background:st.bg,color:st.color}}>{st.label}</span></td>
                  <td style={s.td} onClick={e=>e.stopPropagation()}>
                    <div style={{display:'flex',gap:'6px'}}>
                      {canEdit && <button style={{...s.ghost,height:'32px',padding:'0 10px',fontSize:'11px'}} onClick={e=>{e.stopPropagation();setEditClient(c);setShowModal(true)}}><Icon name="edit-2" size={12}/>EDIT</button>}
                      {canDelete && canEdit && (
                        <button
                          style={{display:'inline-flex',alignItems:'center',gap:'6px',height:'32px',padding:'0 10px',fontSize:'11px',background:'transparent',color:'var(--color-danger)',border:'1px solid rgba(224,85,85,0.3)',borderRadius:'var(--radius-sm)',cursor:'pointer',opacity:deleting===c.id?0.5:1,fontFamily:'var(--font-condensed)',letterSpacing:'0.5px'}}
                          onClick={e=>{e.stopPropagation();handleDelete(c)}}
                          disabled={deleting===c.id}
                        >
                          <Icon name="trash-2" size={12}/>DELETE
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            {filtered.length===0 && <tr><td colSpan={7} style={{...s.td,textAlign:'center',padding:'32px',color:'var(--text-muted)'}}>No clients found.</td></tr>}
          </tbody>
        </table>
      </div>

      {selected && (
        <>
          <div onClick={()=>setSelected(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.4)',zIndex:199}}/>
          <div style={s.panel}>
            <div style={s.panelHead}>
              <div>
                <div style={{fontFamily:'var(--font-display)',fontSize:'18px',letterSpacing:'2px',color:'var(--text-primary)',lineHeight:1}}>{selected.name}</div>
                <div style={{fontSize:'12px',color:'var(--text-muted)',marginTop:'2px'}}>{clientSites(selected.id).length} sites</div>
              </div>
              <button onClick={()=>setSelected(null)} style={{background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',display:'flex',minHeight:'44px',minWidth:'44px',alignItems:'center',justifyContent:'center'}}><Icon name="x" size={18}/></button>
            </div>
            <div style={s.tabRow}>
              {['overview','contacts','onboarding','contracts',...(canBill?['billing']:[])].map(t=>(
                <button key={t} style={{...s.tab,...(panelTab===t?s.tabAct:{})}} onClick={()=>setPanelTab(t)}>{t.charAt(0).toUpperCase()+t.slice(1)}</button>
              ))}
            </div>
            <div style={s.panelBody}>
              {panelTab==='overview' && <ClientOverview client={selected} sites={clientSites(selected.id)} />}
              {panelTab==='contacts' && <ClientContactsTab client={selected} companyId={profile.company_id} canEdit={canEdit} />}
              {panelTab==='onboarding' && <ClientOnboarding client={selected} companyId={profile.company_id} />}
              {panelTab==='contracts' && <ClientContracts client={selected} companyId={profile.company_id} role={effectiveRole} canEdit={canEdit} />}
              {panelTab==='billing' && <ClientBilling client={selected} />}
            </div>
          </div>
        </>
      )}

      {archiving && <ArchiveClientDialog client={archiving.client} contracts={archiving.contracts} reason={archiving.reason} onClose={()=>setArchiving(null)} onArchived={()=>{ if (selected?.id === archiving.client.id) setSelected(null); setArchiving(null); load() }} />}

      {showModal && <ClientFormModal client={editClient} companyId={profile.company_id} onClose={()=>{setShowModal(false);setEditClient(null)}} onSaved={async (newClientId, openBilling)=>{setShowModal(false);setEditClient(null);await load();if(openBilling&&newClientId){const {data}=await supabase.from('client').select('*').eq('id',newClientId).single();if(data){setSelected(data);setPanelTab('billing')}}}} canBill={canBill} />}
    </div>
  )
}

function ClientOverview({ client, sites }) {
  const toast = useToast()
  const [resending, setResending] = useState(false)

  async function resendInvite() {
    setResending(true)
    try {
      const firstName = client.contact_name?.split(' ')[0] || ''
      await supabase.functions.invoke('send-email', {
        body: { type:'welcome', to:client.contact_email, data:{ firstName } }
      })
      toast('Invite sent to ' + client.contact_email)
    } catch(e) {
      toast('Failed to send invite', 'error')
    } finally {
      setResending(false)
    }
  }

  const fields = [
    {l:'Company',    v:client.name},
    {l:'Legal Name', v:client.legal_name},
    {l:'Entity',     v:[client.entity_jurisdiction, client.entity_type].filter(Boolean).join(' ')},
    {l:'Address',    v:client.billing_address},
    {l:'Notice Address', v:client.notice_address},
    {l:'Status',     v:(CLIENT_STATUS[client.status]?.label || client.status)?.toUpperCase()},
    {l:'Notes',      v:client.notes},
  ]
  return (
    <div style={{padding:'16px 20px'}}>
      <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)',marginBottom:'12px'}}>Client Details</div>
      {fields.filter(f=>f.v).map(f=>(
        <div key={f.l} style={{display:'flex',justifyContent:'space-between',padding:'9px 0',borderBottom:'1px solid var(--border)',fontSize:'13px'}}>
          <span style={{color:'var(--text-muted)',fontFamily:'var(--font-condensed)',fontSize:'11px',textTransform:'uppercase',letterSpacing:'0.5px'}}>{f.l}</span>
          <span style={{color:'var(--text-primary)',maxWidth:'60%',textAlign:'right'}}>{f.v}</span>
        </div>
      ))}
      <TaxExemptionSummary client={client} />
      {sites.length > 0 && (
        <>
          <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)',margin:'16px 0 10px'}}>Assigned Sites</div>
          {sites.map(s=><div key={s.id} style={{fontSize:'13px',color:'var(--text-secondary)',padding:'7px 0',borderBottom:'1px solid var(--border)',display:'flex',alignItems:'center',gap:'8px'}}><Icon name="map-pin" size={13} color="var(--accent)"/>{s.name}</div>)}
        </>
      )}
      {client.contact_email && (
        <button
          style={{...s.btn,height:'36px',fontSize:'12px',padding:'0 14px',marginTop:'16px',opacity:resending?0.6:1}}
          onClick={resendInvite}
          disabled={resending}
        ><Icon name="send" size={13}/>{resending?'SENDING...':'RESEND INVITE'}</button>
      )}
    </div>
  )
}

function ClientOnboarding({ client, companyId }) {
  const [steps,    setSteps]    = useState(() => Object.fromEntries(ONBOARDING_STEPS.map(s=>[s,{done:false,notes:''}])))
  const [loading,  setLoading]  = useState(true)
  const [saving,   setSaving]   = useState(false)
  const [saved,    setSaved]    = useState(false)
  useEffect(() => {
    const _timer = setTimeout(() => setLoading(false), 10_000)
    supabase.from('client_onboarding').select('*').eq('client_id',client.id).single()
      .then(({data}) => { if (data?.steps) setSteps(data.steps) })
      .finally(() => { clearTimeout(_timer); setLoading(false) })
    return () => clearTimeout(_timer)
  }, [client.id])
  async function save() {
    setSaving(true)
    try {
      const { error } = await supabase.from('client_onboarding').upsert({ client_id:client.id, company_id:companyId, steps, updated_at:new Date().toISOString() }, { onConflict:'client_id' })
      if (error) throw error
      setSaved(true); setTimeout(()=>setSaved(false),2500)
    } catch(e) {
    } finally {
      setSaving(false)
    }
  }
  const done = Object.values(steps).filter(v=>v.done).length
  const pct  = Math.round((done/ONBOARDING_STEPS.length)*100)
  if (loading) return <div style={{padding:'20px',color:'var(--text-muted)',fontSize:'12px',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>LOADING...</div>
  return (
    <div style={{padding:'16px 20px'}}>
      <div style={{marginBottom:'14px'}}>
        <div style={{display:'flex',justifyContent:'space-between',fontSize:'12px',color:'var(--text-muted)',marginBottom:'6px'}}><span>Progress</span><span>{done}/{ONBOARDING_STEPS.length} steps — {pct}%</span></div>
        <div style={{height:'8px',background:'var(--border)',borderRadius:'4px',overflow:'hidden'}}><div style={{height:'100%',borderRadius:'4px',background:pct===100?'var(--color-success)':'var(--accent)',width:`${pct}%`,transition:'width 400ms ease'}}/></div>
      </div>
      {saved && <div style={{fontSize:'12px',color:'var(--color-success)',marginBottom:'10px',display:'flex',alignItems:'center',gap:'6px'}}><Icon name="check-circle" size={13}/>Saved.</div>}
      {ONBOARDING_STEPS.map(step=>(
        <div key={step} style={{borderBottom:'1px solid var(--border)',padding:'10px 0'}}>
          <label style={{display:'flex',alignItems:'center',gap:'10px',cursor:'pointer',marginBottom:steps[step]?.done?'8px':0}}>
            <input type="checkbox" checked={steps[step]?.done||false} onChange={e=>setSteps(p=>({...p,[step]:{...p[step],done:e.target.checked}}))} style={{width:'16px',height:'16px',accentColor:'var(--accent)',cursor:'pointer'}}/>
            <span style={{fontSize:'13px',color:steps[step]?.done?'var(--color-success)':'var(--text-primary)',fontWeight:500,textDecoration:steps[step]?.done?'line-through':'none'}}>{step}</span>
          </label>
          {steps[step]?.done && <input style={{marginLeft:'26px',background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'6px 10px',fontSize:'12px',color:'var(--text-primary)',outline:'none',width:'calc(100% - 26px)',fontFamily:'var(--font-body)'}} value={steps[step]?.notes||''} onChange={e=>setSteps(p=>({...p,[step]:{...p[step],notes:e.target.value}}))} placeholder="Notes..." onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border)'}/>}
        </div>
      ))}
      <button style={{...s.btn,marginTop:'14px',opacity:saving?0.6:1}} onClick={save} disabled={saving}><Icon name="save" size={14}/>{saving?'SAVING...':'SAVE PROGRESS'}</button>
    </div>
  )
}

// Service contracts (service_contract, generated from templates) — same drawer as /contracts.
function ServiceContractsSection({ client, companyId, role }) {
  const toast = useToast()
  const [rows,     setRows]     = useState([])
  const [loading,  setLoading]  = useState(true)
  const [selected, setSelected] = useState(null)

  async function load() {
    setLoading(true)
    const { data, error } = await supabase.from('service_contract')
      .select('*, client:client_id(name, legal_name), template:template_id(name)')
      .eq('client_id', client.id).eq('company_id', companyId)
      .order('created_at', { ascending:false })
    if (error) toast(dbErrorMessage(error), 'error')
    setRows(data || []); setLoading(false)
  }
  useEffect(() => { load() }, [client.id])

  return (
    <div style={{marginBottom:'22px'}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'10px'}}>
        <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)'}}>Service Contracts ({rows.length})</div>
        <button style={{...s.btn,height:'32px',fontSize:'11px',padding:'0 12px',opacity:0.5,cursor:'not-allowed'}} disabled title="Available once the contract builder is ready"><Icon name="plus" size={12}/>NEW CONTRACT</button>
      </div>
      {loading ? <div style={{fontSize:'12px',color:'var(--text-muted)'}}>Loading…</div>
        : rows.length === 0 ? <div style={{textAlign:'center',padding:'18px',color:'var(--text-muted)',fontSize:'13px',background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)'}}>No service contracts yet.</div>
        : rows.map(c => {
          const st = SERVICE_STATUS[c.status] || SERVICE_STATUS.draft
          const flag = renewalFlag(c)
          return (
            <div key={c.id} onClick={()=>setSelected(c)} style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'12px 14px',marginBottom:'8px',cursor:'pointer'}}
              onMouseEnter={e=>e.currentTarget.style.borderColor='var(--accent-border)'} onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border-subtle)'}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px'}}>
                <div style={{fontSize:'13px',fontWeight:600,color:'var(--text-primary)'}}>{c.template?.name || `${c.jurisdiction_code} service agreement`}</div>
                <span style={{...s.pill,background:st.bg,color:st.color}}>{st.label}</span>
              </div>
              <div style={{fontSize:'11px',color:'var(--text-muted)',marginTop:'4px',display:'flex',gap:'12px',flexWrap:'wrap',alignItems:'center'}}>
                <span>{c.jurisdiction_code}</span>
                <span>{fmtContractDate(c.effective_date)} – {fmtContractDate(c.term_end_date)}</span>
                {flag && <span style={{...s.pill,background:flag.bg,color:flag.color}}>{flag.text}</span>}
              </div>
            </div>
          )
        })}
      {selected && <ContractDrawer contract={selected} role={role} onClose={()=>setSelected(null)} onChanged={()=>{ setSelected(null); load() }} />}
    </div>
  )
}

// Contract files for one client (client_contract rows, files in client-contracts).
// Also rendered by Settings > Contracts with filesOnly (no service-contracts list).
export function ClientContracts({ client, companyId, role, canEdit, filesOnly = false }) {
  const toast = useToast()
  const [contracts,     setContracts]     = useState([])
  const [loading,       setLoading]       = useState(true)
  const [showNew,       setShowNew]       = useState(false)
  const [form,          setForm]          = useState({ title:'', file_url:'', start_date:'', end_date:'', value:'', status:'active' })
  const [saving,        setSaving]        = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [savedMsg,      setSavedMsg]      = useState(null)
  const fileRef = useRef(null)

  // client-contracts at {company}/{client}/{uuid}-{name}; file_url stores the PATH and
  // View creates a signed URL.
  async function uploadContractFile(file) {
    setUploadingFile(true)
    try {
      const path = buildPath(BUCKETS.CLIENT_CONTRACTS, { companyId, clientId: client.id, filename: file.name })
      const { path: storedPath, error } = await uploadFile(BUCKETS.CLIENT_CONTRACTS, path, file)
      if (error) { toast(error, 'error'); return }
      setForm(p => ({ ...p, file_url: storedPath }))
      toast('File uploaded')
    } catch(e) {
      toast(e?.message || 'The file could not be uploaded. Please try again.', 'error')
    } finally {
      setUploadingFile(false)
    }
  }

  useEffect(() => {
    const _timer = setTimeout(() => setLoading(false), 10_000)
    supabase.from('client_contract').select('*').eq('client_id',client.id).eq('company_id',companyId).order('created_at',{ascending:false})
      .then(({data})=>setContracts(data||[])).finally(()=>{ clearTimeout(_timer); setLoading(false) })
    return () => clearTimeout(_timer)
  }, [client.id, companyId])

  async function save() {
    if (!form.title.trim()) return
    setSaving(true)
    try {
      // Empty date, number and file fields must go to the database as null, not ''.
      const row = blanksToNull({ ...form, value:numberOrNull(form.value) }, ['start_date','end_date','file_url'])
      const { data: saved, error } = await supabase.from('client_contract').insert({ client_id:client.id, company_id:companyId, ...row }).select().single()
      if (error) throw error
      setShowNew(false); setForm({title:'',file_url:'',start_date:'',end_date:'',value:'',status:'active'})
      // Show the new contract right away, then refresh the list from the database.
      if (saved) setContracts(prev => [saved, ...prev.filter(c => c.id !== saved.id)])
      toast('Contract saved')
      setSavedMsg(`"${saved?.title || form.title.trim()}" was saved.`)
      setTimeout(() => setSavedMsg(null), 4000)
      const {data} = await supabase.from('client_contract').select('*').eq('client_id',client.id).eq('company_id',companyId).order('created_at',{ascending:false})
      if (data) setContracts(data)
    } catch(e) {
      toast(dbErrorMessage(e, { fallback:'The contract could not be saved.' }), 'error')
    } finally {
      setSaving(false)
    }
  }

  const foc=e=>e.target.style.borderColor='var(--border-focus)'; const blr=e=>e.target.style.borderColor='var(--border)'

  if (loading) return <div style={{padding:'20px',color:'var(--text-muted)',fontSize:'12px',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>LOADING...</div>

  return (
    <div style={{padding:'16px 20px'}}>
      {!filesOnly && <ServiceContractsSection client={client} companyId={companyId} role={role} />}

      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'10px'}}>
        <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)'}}>Uploaded Documents ({contracts.length})</div>
      </div>
      {savedMsg && <div role="status" style={{display:'flex',alignItems:'center',gap:'6px',fontSize:'12px',color:'var(--color-success)',marginBottom:'10px'}}><Icon name="check-circle" size={13}/>{savedMsg}</div>}
      {!canEdit ? null : !showNew ? (
        <button style={{...s.btn,marginBottom:'14px',height:'36px',fontSize:'12px',padding:'0 14px'}} onClick={()=>setShowNew(true)}><Icon name="upload" size={13}/>UPLOAD DOCUMENT</button>
      ) : (
        <div style={{background:'var(--bg-surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',padding:'14px',marginBottom:'14px'}}>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'10px',marginBottom:'10px'}}>
            <div><div style={s.lbl}>Title *</div><input style={s.inp} value={form.title} onChange={e=>setForm(p=>({...p,title:e.target.value}))} onFocus={foc} onBlur={blr} placeholder="Service Agreement 2026"/></div>
            <div><div style={s.lbl}>Status</div><select style={{...s.inp,cursor:'pointer'}} value={form.status} onChange={e=>setForm(p=>({...p,status:e.target.value}))}><option value="active">Active</option><option value="pending">Pending</option><option value="expired">Expired</option></select></div>
            <div><div style={s.lbl}>Start Date</div><input type="date" style={s.inp} value={form.start_date} onChange={e=>setForm(p=>({...p,start_date:e.target.value}))} onFocus={foc} onBlur={blr}/></div>
            <div><div style={s.lbl}>End Date</div><input type="date" style={s.inp} value={form.end_date} onChange={e=>setForm(p=>({...p,end_date:e.target.value}))} onFocus={foc} onBlur={blr}/></div>
            <div><div style={s.lbl}>Contract Value ($)</div><input type="number" style={s.inp} value={form.value} onChange={e=>setForm(p=>({...p,value:e.target.value}))} onFocus={foc} onBlur={blr} placeholder="0"/></div>
            <div style={{gridColumn:'1/-1'}}>
              <div style={s.lbl}>Contract File</div>
              <div style={{display:'flex',gap:'8px',alignItems:'center',marginBottom:'6px',flexWrap:'wrap'}}>
                <button type="button" style={{...s.ghost,height:'34px',fontSize:'11px',padding:'0 12px',opacity:uploadingFile?0.6:1}} onClick={()=>fileRef.current?.click()} disabled={uploadingFile}>
                  <Icon name={uploadingFile?'loader':'upload'} size={13}/>{uploadingFile?'UPLOADING…':'UPLOAD FILE'}
                </button>
                {form.file_url && <SignedLink bucket={BUCKETS.CLIENT_CONTRACTS} path={form.file_url} style={{fontSize:'12px',color:'var(--accent)',display:'inline-flex',alignItems:'center',gap:'4px',background:'transparent',border:'none',padding:0}}><Icon name="external-link" size={11}/>View</SignedLink>}
              </div>
              <input ref={fileRef} type="file" accept="application/pdf,.pdf,.doc,.docx" style={{display:'none'}} onChange={e=>{if(e.target.files[0])uploadContractFile(e.target.files[0]);e.target.value=''}}/>
              <UploadFormatNote />
            </div>
          </div>
          <div style={{display:'flex',gap:'8px'}}>
            <button style={{...s.btn,height:'36px',fontSize:'12px',padding:'0 14px',opacity:(!form.title.trim()||saving)?0.6:1}} onClick={save} disabled={!form.title.trim()||saving}>{saving?'SAVING...':'SAVE'}</button>
            <button style={{...s.ghost,height:'36px',fontSize:'12px',padding:'0 12px'}} onClick={()=>setShowNew(false)}>CANCEL</button>
          </div>
        </div>
      )}
      {contracts.length===0 ? <div style={{textAlign:'center',padding:'24px',color:'var(--text-muted)',fontSize:'13px'}}>No uploaded documents.</div>
        : contracts.map((c,i)=>{
          const st = CONTRACT_STATUS[c.status||'active']
          return (
            <div key={c.id} style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'14px',marginBottom:'10px'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'6px'}}>
                <div style={{fontSize:'13px',fontWeight:600,color:'var(--text-primary)'}}>{c.title}</div>
                <span style={{...s.pill,background:st.bg,color:st.color}}>{st.label}</span>
              </div>
              <div style={{fontSize:'11px',color:'var(--text-muted)',display:'flex',gap:'14px',flexWrap:'wrap'}}>
                {c.start_date && <span>Start: {c.start_date}</span>}
                {c.end_date && <span>End: {c.end_date}</span>}
                {c.value && <span style={{color:'var(--accent)',fontWeight:600}}>$ {Number(c.value).toLocaleString()}</span>}
              </div>
              {c.file_url && <div style={{marginTop:'8px'}}><SignedLink bucket={BUCKETS.CLIENT_CONTRACTS} path={c.file_url} style={{fontSize:'12px',color:'var(--accent)',display:'inline-flex',alignItems:'center',gap:'4px',background:'transparent',border:'none',padding:0}}><Icon name="external-link" size={11}/>View Contract</SignedLink></div>}
            </div>
          )
        })
      }
    </div>
  )
}

function ClientFormModal({ client, companyId, onClose, onSaved, canBill }) {
  const toast = useToast()
  const { user } = useAuth()
  const jurisdictions = useCompanyJurisdictions(companyId)
  const [tax, setTax] = useState({ isTaxExempt: !!client?.is_tax_exempt, rows: [] })
  const [details, setDetails] = useState({ legal_name:client?.legal_name||'', entity_type:client?.entity_type||'', entity_jurisdiction:client?.entity_jurisdiction||'', notice_address:client?.notice_address||'' })
  useEffect(() => {
    if (client?.id) loadExemptions(client.id).then(rows => setTax(p => ({ ...p, rows }))).catch(() => {})
  }, [client?.id])
  function setD(k, v) { setDetails(p => ({ ...p, [k]: v })) }
  const detailFields = {
    legal_name: details.legal_name.trim() || null,
    entity_type: details.entity_type.trim() || null,
    entity_jurisdiction: details.entity_jurisdiction.trim().toUpperCase() || null,
    notice_address: details.notice_address.trim() || null,
    is_tax_exempt: tax.isTaxExempt,
  }
  // step is only used in create mode: 'client' | 'site' | 'done'
  const [step, setStep] = useState('client')
  const [form, setForm] = useState(client
    ? { company_name:client.name||'', contact_name:'', phone:'', email:'', address:client.billing_address||'', contract_status:client.status||'active', notes:client.notes||'' }
    : { company_name:'', contact_name:'', phone:'', email:'', address:'', contract_status:'active', notes:'' })
  const [site, setSite] = useState({ name:'', address:'', city:'', state:'', latitude:'', longitude:'', geofence_feet:'500' })
  const [saving, setSaving] = useState(false)
  const [setupBilling, setSetupBilling] = useState(false)

  const fe = useFieldErrors()
  function setF(k, v) { setForm(p => ({ ...p, [k]: v })) }
  function setS(k, v) { setSite(p => ({ ...p, [k]: v })) }
  function checkClient() {
    return fe.check({
      company_name: requireText(form.company_name, 'Enter the client company name.'),
      email: requireEmail(form.email, { required:false }),
    })
  }
  function checkSite() {
    const lat = site.latitude === '' ? null : Number(site.latitude)
    const lng = site.longitude === '' ? null : Number(site.longitude)
    const feet = site.geofence_feet === '' ? null : Number(site.geofence_feet)
    return fe.check({
      site_name: requireText(site.name, 'Enter a name for the first site.'),
      latitude: lat != null && !(lat >= -90 && lat <= 90) ? 'Latitude must be a number between -90 and 90.' : null,
      longitude: lng != null && !(lng >= -180 && lng <= 180) ? 'Longitude must be a number between -180 and 180.' : null,
      geofence_feet: feet != null && !(feet > 0) ? 'Enter a geofence radius greater than 0 feet.' : null,
    })
  }
  const foc = e => e.target.style.borderColor = 'var(--border-focus)'
  const blr = e => e.target.style.borderColor = 'var(--border)'

  // Edit mode — single-step save
  async function saveEdit() {
    if (!checkClient()) return
    try { validateExemptions(tax.isTaxExempt, tax.rows) } catch (e) { toast(e.message, 'error'); return }
    setSaving(true)
    let ok = false
    try {
      const { error } = await supabase.from('client').update({
        name: form.company_name.trim(),
        billing_address: form.address.trim() || null,
        status: form.contract_status || 'active',
        notes: form.notes.trim() || null,
        ...detailFields,
      }).eq('id', client.id).eq('company_id', companyId)
      if (error) throw error
      await saveExemptions({ clientId: client.id, companyId, userId: user?.id, ...tax })
      toast('Client saved')
      ok = true
    } catch (err) {
      toast(readableError(err, { fallback:'Could not save the client. Please try again.' }), 'error')
    } finally {
      setSaving(false)
      if (ok) onSaved()
    }
  }

  // Create mode — step 2: save client row, contact row, then site row
  async function saveFull() {
    if (!checkSite()) return
    setSaving(true)
    let ok = false
    try {
      const { data: newClient, error: clientErr } = await supabase
        .from('client')
        .insert({
          company_id: companyId,
          name: form.company_name.trim(),
          billing_address: form.address.trim() || null,
          status: 'active',
          ...detailFields,
        })
        .select('id')
        .single()
      if (clientErr) throw clientErr
      await saveExemptions({ clientId: newClient.id, companyId, userId: user?.id, ...tax })

      const { error: contactErr } = await supabase.from('client_contact').insert({
        client_id: newClient.id,
        company_id: companyId,
        full_name: form.contact_name.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        is_main_contact: true,
      })
      if (contactErr) throw contactErr

      // Convert feet → meters for storage
      const geofenceMeters = Math.round((Number(site.geofence_feet) || 500) * 0.3048)

      const { error: siteErr } = await supabase.from('site').insert({
        company_id: companyId,
        client_id: newClient.id,
        name: site.name.trim(),
        address: site.address.trim() || null,
        city: site.city.trim() || null,
        state: site.state.trim() || null,
        latitude: site.latitude ? Number(site.latitude) : null,
        longitude: site.longitude ? Number(site.longitude) : null,
        geofence_radius: geofenceMeters,
        is_active: true,
        requires_dar: false,
      })
      if (siteErr) throw siteErr

      const inviteEmail = form.email.trim()
      if (inviteEmail) {
        const firstName = form.contact_name.trim().split(' ')[0] || ''
        supabase.functions.invoke('send-email', {
          body: { type: 'welcome', to: inviteEmail, data: { firstName } }
        }).catch(() => {})
      }
      toast(inviteEmail ? `Client created — invite sent to ${inviteEmail}` : 'Client created')
      ok = newClient.id
    } catch (err) {
      toast(readableError(err, { fallback:'Could not create the client. Please try again.' }), 'error')
    } finally {
      setSaving(false)
      if (ok) onSaved(ok, setupBilling)
    }
  }

  // ── Edit mode ──────────────────────────────────────────────────────────────
  if (client) {
    return (
      <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        <div style={s.modal}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'20px' }}>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'20px', letterSpacing:'1.5px', color:'var(--text-primary)' }}>EDIT CLIENT</div>
            <button style={{ background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:'4px', display:'flex' }} onClick={onClose}><Icon name="x" size={18}/></button>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'12px' }}>
            <FormField label="Company Name" required labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('company_name')}><input style={s.inp} value={form.company_name} onChange={e=>setF('company_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Acme Corp"/></FormField>
            <div><div style={s.lbl}>Contact Name</div><input style={s.inp} value={form.contact_name} onChange={e=>setF('contact_name',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <FormField label="Contact Email" labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('email')}><input style={s.inp} type="email" value={form.email} onChange={e=>setF('email',e.target.value)} onFocus={foc} onBlur={blr}/></FormField>
            <div><div style={s.lbl}>Contact Phone</div><input style={s.inp} value={form.phone} onChange={e=>setF('phone',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Billing Address</div><input style={s.inp} value={form.address} onChange={e=>setF('address',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <div><div style={s.lbl}>Client Status</div><select style={{ ...s.inp, cursor:'pointer' }} value={form.contract_status} onChange={e=>setF('contract_status',e.target.value)}>{Object.entries(CLIENT_STATUS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></div>
            <div style={{ gridColumn:'1/-1', fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1.5px', fontFamily:'var(--font-condensed)', marginTop:'6px' }}>Contract Details</div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Legal Name</div><input style={s.inp} value={details.legal_name} onChange={e=>setD('legal_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Acme Property Management LLC"/></div>
            <div><div style={s.lbl}>Entity Type</div><input style={s.inp} value={details.entity_type} onChange={e=>setD('entity_type',e.target.value)} onFocus={foc} onBlur={blr} placeholder="limited liability company"/></div>
            <div><div style={s.lbl}>Entity State</div><input style={{ ...s.inp, textTransform:'uppercase' }} maxLength={2} value={details.entity_jurisdiction} onChange={e=>setD('entity_jurisdiction',e.target.value.toUpperCase())} onFocus={foc} onBlur={blr} placeholder="MD"/></div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Notice Address</div><input style={s.inp} value={details.notice_address} onChange={e=>setD('notice_address',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Where legal notices are delivered"/></div>
            <TaxExemptionFields value={tax} onChange={setTax} jurisdictions={jurisdictions} />
          </div>
          <div style={{ marginBottom:'18px' }}><div style={s.lbl}>Notes</div><textarea style={{ ...s.inp, minHeight:'60px', resize:'vertical', lineHeight:1.5 }} value={form.notes} onChange={e=>setF('notes',e.target.value)} onFocus={foc} onBlur={blr}/></div>
          <div style={{ display:'flex', gap:'10px' }}>
            <button style={{ ...s.btn, opacity:saving?0.6:1 }} onClick={saveEdit} disabled={saving}>{saving?'SAVING...':'SAVE CHANGES'}</button>
            <button style={s.ghost} onClick={onClose}>CANCEL</button>
          </div>
        </div>
      </div>
    )
  }

  // ── Create mode — step 1: basic info ──────────────────────────────────────
  if (step === 'client') {
    return (
      <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        <div style={s.modal}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'4px' }}>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'20px', letterSpacing:'1.5px', color:'var(--text-primary)' }}>NEW CLIENT</div>
            <button style={{ background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:'4px', display:'flex' }} onClick={onClose}><Icon name="x" size={18}/></button>
          </div>
          <div style={{ fontSize:'11px', color:'var(--text-muted)', marginBottom:'18px', fontFamily:'var(--font-condensed)', letterSpacing:'1px' }}>STEP 1 OF 2 — BASIC INFO</div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'16px' }}>
            <FormField label="Company Name" required labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('company_name')}><input style={s.inp} value={form.company_name} onChange={e=>setF('company_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Acme Corp"/></FormField>
            <div><div style={s.lbl}>Contact Name</div><input style={s.inp} value={form.contact_name} onChange={e=>setF('contact_name',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <FormField label="Contact Email" labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('email')}><input style={s.inp} type="email" value={form.email} onChange={e=>setF('email',e.target.value)} onFocus={foc} onBlur={blr}/></FormField>
            <div><div style={s.lbl}>Contact Phone</div><input style={s.inp} value={form.phone} onChange={e=>setF('phone',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Billing Address</div><input style={s.inp} value={form.address} onChange={e=>setF('address',e.target.value)} onFocus={foc} onBlur={blr} placeholder="123 Main St, Suite 100"/></div>
            <div style={{ gridColumn:'1/-1', fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1.5px', fontFamily:'var(--font-condensed)', marginTop:'6px' }}>Contract Details</div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Legal Name</div><input style={s.inp} value={details.legal_name} onChange={e=>setD('legal_name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Acme Property Management LLC"/></div>
            <div><div style={s.lbl}>Entity Type</div><input style={s.inp} value={details.entity_type} onChange={e=>setD('entity_type',e.target.value)} onFocus={foc} onBlur={blr} placeholder="limited liability company"/></div>
            <div><div style={s.lbl}>Entity State</div><input style={{ ...s.inp, textTransform:'uppercase' }} maxLength={2} value={details.entity_jurisdiction} onChange={e=>setD('entity_jurisdiction',e.target.value.toUpperCase())} onFocus={foc} onBlur={blr} placeholder="MD"/></div>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Notice Address</div><input style={s.inp} value={details.notice_address} onChange={e=>setD('notice_address',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Where legal notices are delivered"/></div>
            <TaxExemptionFields value={tax} onChange={setTax} jurisdictions={jurisdictions} />
          </div>
          <div style={{ display:'flex', gap:'10px' }}>
            <button style={s.btn} onClick={()=>{ if (!checkClient()) return; try { validateExemptions(tax.isTaxExempt, tax.rows); setStep('site') } catch (e) { toast(e.message, 'error') } }}>NEXT: SITE INFO <Icon name="arrow-right" size={14}/></button>
            <button style={s.ghost} onClick={onClose}>CANCEL</button>
          </div>
        </div>
      </div>
    )
  }

  // ── Create mode — step 2: site info ───────────────────────────────────────
  if (step === 'site') {
    return (
      <div style={s.overlay} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        <div style={s.modal}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'4px' }}>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'20px', letterSpacing:'1.5px', color:'var(--text-primary)' }}>NEW CLIENT</div>
            <button style={{ background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:'4px', display:'flex' }} onClick={onClose}><Icon name="x" size={18}/></button>
          </div>
          <div style={{ fontSize:'11px', color:'var(--text-muted)', marginBottom:'18px', fontFamily:'var(--font-condensed)', letterSpacing:'1px' }}>STEP 2 OF 2 — SITE INFORMATION</div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'16px' }}>
            <FormField label="Site Name" required labelStyle={s.lbl} style={{ gridColumn:'1/-1', marginBottom:0 }} {...fe.field('site_name')}><input style={s.inp} value={site.name} onChange={e=>setS('name',e.target.value)} onFocus={foc} onBlur={blr} placeholder="Main Office"/></FormField>
            <div style={{ gridColumn:'1/-1' }}><div style={s.lbl}>Site Address</div><input style={s.inp} value={site.address} onChange={e=>setS('address',e.target.value)} onFocus={foc} onBlur={blr} placeholder="123 Main St"/></div>
            <div><div style={s.lbl}>City</div><input style={s.inp} value={site.city} onChange={e=>setS('city',e.target.value)} onFocus={foc} onBlur={blr}/></div>
            <div><div style={s.lbl}>State</div><input style={s.inp} value={site.state} onChange={e=>setS('state',e.target.value)} onFocus={foc} onBlur={blr} placeholder="DC"/></div>
            <FormField label="Latitude" labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('latitude')}><input style={s.inp} type="number" step="any" value={site.latitude} onChange={e=>setS('latitude',e.target.value)} onFocus={foc} onBlur={blr} placeholder="38.9072"/></FormField>
            <FormField label="Longitude" labelStyle={s.lbl} style={{ marginBottom:0 }} {...fe.field('longitude')}><input style={s.inp} type="number" step="any" value={site.longitude} onChange={e=>setS('longitude',e.target.value)} onFocus={foc} onBlur={blr} placeholder="-77.0369"/></FormField>
            <FormField label="Geofence Radius (feet)" labelStyle={s.lbl} style={{ gridColumn:'1/-1', marginBottom:0 }} {...fe.field('geofence_feet')}><input style={s.inp} type="number" value={site.geofence_feet} onChange={e=>setS('geofence_feet',e.target.value)} onFocus={foc} onBlur={blr} placeholder="500"/></FormField>
          </div>
          {canBill && (
            <label style={{ display:'flex', alignItems:'center', gap:'8px', fontSize:'13px', color:'var(--text-secondary)', marginBottom:'16px', cursor:'pointer' }}>
              <input type="checkbox" checked={setupBilling} onChange={e=>setSetupBilling(e.target.checked)} style={{ accentColor:'var(--accent)', width:'15px', height:'15px' }}/>
              Set up direct billing (ACH / card auto-pay) after creating
            </label>
          )}
          <div style={{ display:'flex', gap:'10px' }}>
            <button style={{ ...s.btn, opacity:saving?0.6:1 }} onClick={saveFull} disabled={saving}>{saving?'SAVING...':'CREATE CLIENT'}</button>
            <button style={s.ghost} onClick={()=>{ fe.reset(); setStep('client') }}>BACK</button>
          </div>
        </div>
      </div>
    )
  }

}

function ClientContactsTab({ client, companyId, canEdit }) {
  const toast = useToast()
  const [contacts, setContacts] = useState([])
  const [loading,  setLoading]  = useState(true)
  const [showAdd,  setShowAdd]  = useState(false)
  const [saving,   setSaving]   = useState(false)
  const [sending,  setSending]  = useState(null) // contact id being invited
  const [form, setForm] = useState({ full_name:'', email:'', phone:'' })
  const fe = useFieldErrors()
  const clbl = { fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'4px' }
  const foc = e => e.target.style.borderColor = 'var(--border-focus)'
  const blr = e => e.target.style.borderColor = 'var(--border)'

  const load = withLoadTimeout(async function load() {
    setLoading(true)
    try {
      const { data } = await supabase.from('client_contact')
        .select('*').eq('client_id', client.id).order('is_main_contact', { ascending: false })
      setContacts(data || [])
    } finally { setLoading(false) }
  }, { setLoading })

  useEffect(() => { load() }, [client.id])

  async function addContact() {
    if (!fe.check({
      full_name: requireText(form.full_name, "Enter the contact's name."),
      email: requireEmail(form.email, { required:false }),
    })) return
    setSaving(true)
    try {
      const { error } = await supabase.from('client_contact').insert({
        client_id:  client.id,
        company_id: companyId,
        full_name:  form.full_name.trim() || null,
        email:      form.email.trim()     || null,
        phone:      form.phone.trim()     || null,
        is_main_contact: contacts.length === 0,
      })
      if (error) throw error
      if (form.email.trim()) {
        const firstName = form.full_name.trim().split(' ')[0] || ''
        supabase.functions.invoke('send-email', {
          body: { type: 'welcome', to: form.email.trim(), data: { firstName } }
        }).catch(() => {})
        toast(`Contact added — invite sent to ${form.email.trim()}`)
      } else {
        toast('Contact added')
      }
      setForm({ full_name:'', email:'', phone:'' })
      setShowAdd(false)
      load()
    } catch(e) {
      toast(readableError(e, { fallback:'Could not add this contact. Please try again.' }), 'error')
    } finally { setSaving(false) }
  }

  // One site contact and one billing contact per client (Schedule A has one row each).
  async function toggleRole(contact, field) {
    const next = !contact[field]
    try {
      if (next) {
        const { error: clrErr } = await supabase.from('client_contact').update({ [field]: false }).eq('client_id', client.id).neq('id', contact.id)
        if (clrErr) throw clrErr
      }
      const { error } = await supabase.from('client_contact').update({ [field]: next }).eq('id', contact.id)
      if (error) throw error
      load()
    } catch (e) {
      toast(dbErrorMessage(e), 'error')
    }
  }

  async function removeContact(id) {
    if (!window.confirm('Remove this contact?')) return
    await supabase.from('client_contact').delete().eq('id', id)
    load()
  }

  async function sendInvite(contact) {
    if (!contact.email) return
    setSending(contact.id)
    try {
      const firstName = contact.full_name?.split(' ')[0] || ''
      await supabase.functions.invoke('send-email', {
        body: { type: 'welcome', to: contact.email, data: { firstName } }
      })
      toast(`Invite sent to ${contact.email}`)
    } catch { toast('Failed to send invite', 'error') }
    finally { setSending(null) }
  }

  if (loading) return <div style={{padding:'20px',color:'var(--text-muted)',fontSize:'12px',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>LOADING...</div>

  return (
    <div style={{padding:'16px 20px'}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'14px'}}>
        <div style={{fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1.5px',fontFamily:'var(--font-condensed)'}}>Contacts ({contacts.length})</div>
        {canEdit && <button style={{...s.btn,height:'30px',fontSize:'11px',padding:'0 12px'}} onClick={()=>{ fe.reset(); setShowAdd(o=>!o) }}>
          <Icon name="plus" size={12}/>{showAdd ? 'CANCEL' : 'ADD CONTACT'}
        </button>}
      </div>

      {showAdd && (
        <div style={{background:'var(--bg-surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',padding:'14px',marginBottom:'14px'}}>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'10px',marginBottom:'10px'}}>
            <FormField label="Full Name" required labelStyle={clbl} style={{ gridColumn:'1/-1', marginBottom:0 }} {...fe.field('full_name')}><input style={s.inp} value={form.full_name} onChange={e=>setForm(p=>({...p,full_name:e.target.value}))} onFocus={foc} onBlur={blr} placeholder="Jane Smith"/></FormField>
            <FormField label="Email" labelStyle={clbl} style={{ marginBottom:0 }} {...fe.field('email')}><input style={s.inp} type="email" value={form.email} onChange={e=>setForm(p=>({...p,email:e.target.value}))} onFocus={foc} onBlur={blr} placeholder="jane@acme.com"/></FormField>
            <FormField label="Phone" labelStyle={clbl} style={{ marginBottom:0 }} {...fe.field('phone')}><input style={s.inp} value={form.phone} onChange={e=>setForm(p=>({...p,phone:e.target.value}))} onFocus={foc} onBlur={blr} placeholder="(410) 555-0000"/></FormField>
          </div>
          <button style={{...s.btn,height:'34px',fontSize:'12px',padding:'0 14px',opacity:saving?0.6:1}} onClick={addContact} disabled={saving}>
            <Icon name="user-plus" size={13}/>{saving?'SAVING...':'SAVE CONTACT'}
          </button>
        </div>
      )}

      {contacts.length === 0 ? (
        <div style={{textAlign:'center',padding:'32px',color:'var(--text-muted)',fontSize:'13px'}}>No contacts on file.</div>
      ) : contacts.map(c => (
        <div key={c.id} style={{display:'flex',alignItems:'flex-start',gap:'12px',padding:'12px 0',borderBottom:'1px solid var(--border)'}}>
          <div style={{width:'36px',height:'36px',borderRadius:'50%',background:'var(--accent-bg)',border:'1px solid var(--accent-border)',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,fontFamily:'var(--font-display)',fontSize:'14px',color:'var(--accent)'}}>
            {(c.full_name||'?').charAt(0).toUpperCase()}
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{display:'flex',alignItems:'center',gap:'8px',flexWrap:'wrap'}}>
              <span style={{fontSize:'13px',fontWeight:600,color:'var(--text-primary)'}}>{c.full_name||'—'}</span>
              {c.is_main_contact && <span style={{fontSize:'10px',fontWeight:700,padding:'1px 6px',borderRadius:'8px',background:'var(--accent-bg)',color:'var(--accent)',fontFamily:'var(--font-condensed)',letterSpacing:'0.5px'}}>PRIMARY</span>}
            </div>
            <div style={{display:'flex',gap:'6px',marginTop:'6px'}}>
              {[['is_site_contact','SITE'],['is_billing_contact','BILLING']].map(([field,label]) => (
                <button key={field} onClick={()=>canEdit && toggleRole(c, field)} disabled={!canEdit} title={`${c[field]?'Remove as':'Set as'} ${label.toLowerCase()} contact (Schedule A)`}
                  style={{fontSize:'10px',fontWeight:700,padding:'2px 8px',borderRadius:'8px',cursor:'pointer',fontFamily:'var(--font-condensed)',letterSpacing:'0.5px',
                    border:`1px solid ${c[field]?'var(--accent-border)':'var(--border)'}`,background:c[field]?'var(--accent-bg)':'transparent',color:c[field]?'var(--accent)':'var(--text-muted)'}}>
                  {c[field] ? '✓ ' : ''}{label}
                </button>
              ))}
            </div>
            {c.email && <div style={{fontSize:'12px',color:'var(--text-secondary)',marginTop:'2px'}}>{c.email}</div>}
            {c.phone && <div style={{fontSize:'12px',color:'var(--text-muted)',marginTop:'1px'}}>{c.phone}</div>}
          </div>
          <div style={{display:'flex',gap:'6px',flexShrink:0}}>
            {canEdit && c.email && (
              <button onClick={()=>sendInvite(c)} disabled={sending===c.id} title="Send invite" style={{background:'transparent',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',color:'var(--text-muted)',cursor:'pointer',padding:'5px 8px',display:'flex',alignItems:'center',gap:'4px',fontSize:'11px',fontFamily:'var(--font-condensed)',opacity:sending===c.id?0.5:1}}>
                <Icon name="send" size={12}/>{sending===c.id?'...':'INVITE'}
              </button>
            )}
            {canEdit && !c.is_main_contact && (
              <button onClick={()=>removeContact(c.id)} title="Remove contact" style={{background:'transparent',border:'none',color:'var(--text-muted)',cursor:'pointer',padding:'6px',display:'flex',alignItems:'center'}}>
                <Icon name="trash-2" size={13}/>
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
