import { useState, useEffect, useMemo, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useNotifications } from '../../context/NotificationContext'
import { supabase } from '../../lib/supabase'
import { atLeast, ROLE_LABELS } from '../../config/roles'
import { scopeToOwnEmployee } from '../../lib/scoping'
import Icon from '../../components/ui/Icon'
import { emailTrainingAssigned } from '../../lib/email'
import { EmployeeCombobox } from '../../components/ui/Combobox'
import { usePermissions } from '../../hooks/usePermission'
import { emptySlide, moveSlide, removeSlide, slidesForSave, slidesForRpc, slidesFromLegacy, slidesFromAi, progressPercent, resumeIndex, needsReview } from '../../lib/trainingSlides'
import { ASSIGNMENT_STATUSES, ASSIGNMENT_STATUS_META, assignmentStatusMeta as assignStatusMeta, isOpenAssignment } from '../../lib/trainingStatus'
import { loadSlides, saveCourseWithSlides, assignTraining, startAssignment, saveProgress, finishAssignment, markSlidesDone, loadQuiz, submitQuiz, loadQuizForEdit, generateQuizDraft, saveCourseThenDraftQuiz } from '../../lib/trainingData'
import { quizGenerateState, generationNotice, emptyQuizItem, quizItemsFromEdit, quizItemsFromAi, setOption, addOption, removeOption, validateQuizItems, parsePassScore, allAnswered, buildSubmitAnswers, gradeQuizLocally, explanationsToShow, assignBlockReason, opensAtQuiz, DEFAULT_PASS_SCORE, MAX_QUIZ_ITEMS, MAX_OPTIONS, MIN_OPTIONS } from '../../lib/trainingQuiz'

const COURSE_STATUS  = { draft:'Draft', active:'Active', archived:'Archived' }
const ASSIGN_STATUS  = Object.fromEntries(ASSIGNMENT_STATUSES.map(k => [k, ASSIGNMENT_STATUS_META[k].label]))

const s = {
  page:     { padding:'24px', maxWidth:'1100px', animation:'fadeIn 200ms ease' },
  heading:  { fontFamily:'var(--font-display)', fontSize:'28px', letterSpacing:'2px', color:'var(--text-primary)', lineHeight:1, marginBottom:'4px' },
  sub:      { fontSize:'12px', color:'var(--text-muted)', marginBottom:'24px' },
  tabs:     { display:'flex', gap:'2px', marginBottom:'22px', borderBottom:'1px solid var(--border)', paddingBottom:0 },
  tab:      { padding:'10px 18px', fontSize:'13px', color:'var(--text-secondary)', background:'transparent', border:'none', cursor:'pointer', fontFamily:'var(--font-condensed)', letterSpacing:'0.5px', borderBottom:'2px solid transparent', marginBottom:'-1px', transition:'all 150ms ease' },
  tabAct:   { color:'var(--accent)', borderBottom:'2px solid var(--accent)', fontWeight:700 },
  stats:    { display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))', gap:'10px', marginBottom:'20px' },
  statCard: { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'14px 16px' },
  statLbl:  { fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'4px' },
  statVal:  { fontFamily:'var(--font-display)', fontSize:'26px', letterSpacing:'1px', lineHeight:1 },
  toolbar:  { display:'flex', gap:'10px', marginBottom:'16px', flexWrap:'wrap', alignItems:'center' },
  search:   { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--text-primary)', outline:'none', flex:1, minWidth:'160px', fontFamily:'var(--font-body)', transition:'border-color 150ms ease' },
  sel:      { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 12px', fontSize:'13px', color:'var(--text-secondary)', outline:'none', cursor:'pointer', fontFamily:'var(--font-body)' },
  addBtn:   { display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 18px', height:'42px', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px', cursor:'pointer', flexShrink:0 },
  pill:     { display:'inline-flex', alignItems:'center', gap:'4px', padding:'2px 8px', borderRadius:'10px', fontSize:'11px', fontWeight:700, fontFamily:'var(--font-condensed)', letterSpacing:'0.5px', whiteSpace:'nowrap' },
  // Course cards
  grid:     { display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(300px,1fr))', gap:'14px' },
  courseCard:{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'20px', display:'flex', flexDirection:'column', gap:'10px', transition:'all 150ms ease', cursor:'pointer' },
  courseTitle:{ fontFamily:'var(--font-display)', fontSize:'18px', letterSpacing:'1.5px', color:'var(--text-primary)', lineHeight:1.2 },
  courseDesc:{ fontSize:'12px', color:'var(--text-muted)', lineHeight:1.5, flex:1 },
  courseMeta:{ display:'flex', gap:'8px', flexWrap:'wrap', alignItems:'center' },
  // Assignment rows
  aRow:     { display:'flex', alignItems:'center', gap:'14px', padding:'14px 18px', borderBottom:'1px solid var(--border)', transition:'background 150ms ease' },
  aName:    { fontSize:'13px', fontWeight:600, color:'var(--text-primary)' },
  aMeta:    { fontSize:'11px', color:'var(--text-muted)', marginTop:'2px' },
  // Modals
  overlay:  { position:'fixed', inset:0, background:'rgba(0,0,0,0.65)', zIndex:400, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'32px 16px', overflowY:'auto' },
  modal:    { background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-lg)', padding:'28px', width:'100%', maxWidth:'640px', boxShadow:'var(--shadow-modal)', flexShrink:0 },
  mHead:    { display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:'22px' },
  mTitle:   { fontFamily:'var(--font-display)', fontSize:'22px', letterSpacing:'1.5px', color:'var(--text-primary)' },
  closeBtn: { background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer', padding:'4px', display:'flex', borderRadius:'var(--radius-sm)' },
  lbl:      { fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'5px' },
  inp:      { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)', transition:'border-color 150ms ease' },
  ta:       { background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 12px', fontSize:'13px', color:'var(--text-primary)', outline:'none', width:'100%', fontFamily:'var(--font-body)', resize:'vertical', lineHeight:1.6, minHeight:'80px' },
  field:    { marginBottom:'14px' },
  saveBtn:  { display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 22px', height:'44px', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px', cursor:'pointer', transition:'opacity 150ms ease' },
  ghostBtn: { display:'inline-flex', alignItems:'center', gap:'8px', background:'transparent', color:'var(--text-secondary)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'0 18px', height:'44px', fontFamily:'var(--font-condensed)', fontSize:'13px', letterSpacing:'1px', cursor:'pointer' },
  dangerBtn:{ display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--color-danger-bg)', color:'var(--color-danger)', border:'1px solid rgba(192,57,43,0.3)', borderRadius:'var(--radius-sm)', padding:'0 16px', height:'44px', fontFamily:'var(--font-condensed)', fontSize:'13px', letterSpacing:'1px', cursor:'pointer' },
  sectionLbl:{ fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1.5px', fontFamily:'var(--font-condensed)', margin:'18px 0 10px', borderBottom:'1px solid var(--border)', paddingBottom:'6px' },
  progressBar:{ height:'6px', borderRadius:'3px', background:'var(--border)', overflow:'hidden', marginTop:'4px' },
  progressFill:{ height:'100%', borderRadius:'3px', background:'var(--color-success)', transition:'width 400ms ease' },
}

export default function Training() {
  const { profile }          = useAuth()
  const isMobile = window.innerWidth < 640
  const { incrementBadge, clearBadge } = useNotifications()
  const isAdmin = atLeast(profile?.role, 'sergeant')
  // New Course, Edit and Assign all need training.manage (the training_course
  // policies and the training_assignment can_act_on policy). The database enforces it.
  const { can } = usePermissions(['training.manage'])
  const canManage = can['training.manage']
  const canAssign = canManage
  // Library, assignments and stats: sergeant and up, or anyone granted training.manage.
  const showManager = isAdmin || canManage
  const [tab, setTab]               = useState(isAdmin ? 'library' : 'my')
  const [employee, setEmployee]     = useState(null)
  const [courses, setCourses]       = useState([])
  const [assignments, setAssignments] = useState([])
  const [employees, setEmployees]   = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState(null)
  const loadTimeoutRef              = useRef(null)
  const [editing, setEditing]       = useState(null)
  const [viewing, setViewing]       = useState(null)
  const [assigning, setAssigning]   = useState(null)
  const [taking, setTaking]         = useState(null)   // assignment open in the course viewer
  const [search, setSearch]         = useState('')

  useEffect(() => {
    if (profile?.company_id) load()
    return () => clearTimeout(loadTimeoutRef.current)
  }, [profile])

  async function load() {
    setLoading(true)
    setError(null)

    clearTimeout(loadTimeoutRef.current)
    loadTimeoutRef.current = setTimeout(() => {
      setLoading(false)
      setError('Failed to load data. Please refresh.')
    }, 10000)

    console.log('[Training] load() — company_id:', profile?.company_id, 'user_id (profile.id):', profile?.id)

    try {
      console.log('[Training] querying employee, employees, training_course, training_assignment')
      const [
        { data: empData,    error: empErr    },
        { data: allEmp,     error: allEmpErr },
        { data: courseData, error: courseErr },
        { data: assignData, error: assignErr },
      ] = await Promise.all([
        supabase.from('employee').select('id,first_name,last_name,role').eq('user_id', profile.id).single(),
        supabase.from('employee').select('id,first_name,last_name,role,status').eq('company_id', profile.company_id).eq('status','active').order('last_name'),
        supabase.from('training_course').select('*').eq('company_id', profile.company_id).order('created_at', { ascending:false }),
        scopeToOwnEmployee(supabase.from('training_assignment').select('*').eq('company_id', profile.company_id).order('created_at', { ascending:false }), profile),
      ])

      console.log('[Training] employee row:', JSON.stringify(empData), '| error:', empErr)
      console.log('[Training] employees count:', allEmp?.length, '| error:', allEmpErr)
      console.log('[Training] courses count:', courseData?.length, '| error:', courseErr)
      console.log('[Training] assignments count:', assignData?.length, '| error:', assignErr)

      const firstErr = empErr || allEmpErr || courseErr || assignErr
      if (firstErr) {
        console.error('[Training] Supabase query error:', firstErr)
        setError(`Failed to load training data: ${firstErr.message}`)
        return
      }

      setEmployee(empData)
      setEmployees(allEmp || [])
      setCourses(courseData || [])
      setAssignments(assignData || [])

      // Badge: pending assignments for this employee
      const pending = (assignData||[]).filter(a => empData && a.employee_id === empData.id && isOpenAssignment(a))
      if (pending.length > 0) incrementBadge('pending_training')
      else clearBadge('pending_training')

      console.log('[Training] load() complete — courses:', courseData?.length, 'assignments:', assignData?.length)
    } catch (err) {
      console.error('[Training] load() threw:', err)
      setError(`Failed to load data: ${err.message}`)
    } finally {
      clearTimeout(loadTimeoutRef.current)
      setLoading(false)
    }
  }

  async function deleteCourse(id) {
    await supabase.from('training_course').delete().eq('id', id).eq('company_id', profile.company_id)
    setViewing(null); load()
  }

  const empMap = Object.fromEntries(employees.map(e => [e.id, e]))

  // My assignments (for officer view)
  const myAssignments = useMemo(() => {
    if (!employee) return []
    return assignments.filter(a => a.employee_id === employee.id)
      .map(a => ({ ...a, course: courses.find(c => c.id === a.training_id) }))
      .filter(a => a.course)
  }, [assignments, employee, courses])

  // Completion stats per course
  const courseStats = useMemo(() => {
    const m = {}
    for (const c of courses) {
      const ca = assignments.filter(a => a.training_id === c.id)
      m[c.id] = { total: ca.length, completed: ca.filter(a => a.status === 'completed').length, pending: ca.filter(isOpenAssignment).length }
    }
    return m
  }, [courses, assignments])

  const filteredCourses = courses.filter(c => {
    if (search && !c.title?.toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  const totalAssigned    = assignments.length
  const totalCompleted   = assignments.filter(a => a.status === 'completed').length
  const completionRate   = totalAssigned > 0 ? Math.round((totalCompleted/totalAssigned)*100) : 0
  const myPending        = myAssignments.filter(isOpenAssignment).length

  if (loading) return <div style={{ padding:'24px' }}>{[...Array(4)].map((_,i) => <div key={i} className="skeleton" style={{ height:'120px', borderRadius:'10px', marginBottom:'12px' }} />)}</div>
  if (error) return (
    <div style={{ padding:'40px', textAlign:'center' }}>
      <div style={{ color:'var(--color-danger)', marginBottom:'16px', fontSize:'14px' }}>{error}</div>
      <button onClick={load} style={{ padding:'10px 20px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', cursor:'pointer', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px' }}>RETRY</button>
    </div>
  )

  const TABS = [
    ...(showManager ? [{ id:'library', label:'Course Library' }, { id:'assignments', label:`Assignments (${totalAssigned})` }, { id:'leaderboard', label:'Leaderboard' }, { id:'badges', label:'Badges' }, { id:'certificates', label:'Certificates' }, { id:'ai', label:'AI Suggestions' }] : []),
    { id:'my', label:`My Training${myPending > 0 ? ` (${myPending})` : ''}` },
  ]

  return (
    <div style={{...s.page, padding:isMobile?'12px':'24px'}}>
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}} .course-card:hover{border-color:var(--accent-border)!important;background:var(--bg-card-hover)!important;}`}</style>
      <h2 style={s.heading}>TRAINING</h2>
      <p style={s.sub}>Build courses, assign training, and track completion.</p>

      {showManager && (
        <div style={s.stats}>
          {[
            { label:'Courses',         value:courses.filter(c=>c.status==='active').length, color:'var(--text-primary)' },
            { label:'Total Assigned',  value:totalAssigned,   color:'var(--color-info)' },
            { label:'Completed',       value:totalCompleted,  color:'var(--color-success)' },
            { label:'Completion Rate', value:`${completionRate}%`, color: completionRate >= 80 ? 'var(--color-success)' : completionRate >= 50 ? 'var(--color-warning)' : 'var(--color-danger)' },
          ].map(c => (
            <div key={c.label} style={s.statCard}>
              <div style={s.statLbl}>{c.label}</div>
              <div style={{ ...s.statVal, color:c.color }}>{c.value}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{...s.tabs, overflowX:'auto'}}>
        {TABS.map(t => <button key={t.id} style={{ ...s.tab, ...(tab===t.id?s.tabAct:{}) }} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>

      {/* ── Course Library ── */}
      {tab === 'library' && (
        <>
          <div style={s.toolbar}>
            <input style={s.search} placeholder="Search courses..." value={search} onChange={e => setSearch(e.target.value)}
              onFocus={e => e.target.style.borderColor='var(--border-focus)'}
              onBlur={e => e.target.style.borderColor='var(--border)'}
            />
            {canManage && <button style={s.addBtn} onClick={() => setEditing('new')}><Icon name="plus" size={15} />NEW COURSE</button>}
          </div>
          <div style={s.grid}>
            {filteredCourses.map(course => {
              const st = courseStats[course.id] || { total:0, completed:0, pending:0 }
              const pct = st.total > 0 ? Math.round((st.completed/st.total)*100) : 0
              return (
                <div key={course.id} className="course-card" style={s.courseCard} onClick={() => setViewing(course)}>
                  <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:'8px' }}>
                    <div style={{ width:'38px', height:'38px', borderRadius:'var(--radius-sm)', background:'var(--accent-bg)', border:'1px solid var(--accent-border)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                      <Icon name="book-open" size={18} color="var(--accent)" />
                    </div>
                    <span style={{ ...s.pill, background: course.status==='active'?'var(--color-success-bg)':course.status==='draft'?'var(--border)':'rgba(130,130,130,0.12)', color: course.status==='active'?'var(--color-success)':course.status==='draft'?'var(--text-muted)':'#8899aa' }}>
                      {COURSE_STATUS[course.status]?.toUpperCase()}
                    </span>
                  </div>
                  <div style={s.courseTitle}>{course.title}</div>
                  {course.description && <div style={s.courseDesc}>{course.description.slice(0,100)}{course.description.length>100?'...':''}</div>}
                  <div style={s.courseMeta}>
                    {course.duration_minutes && <span style={{ fontSize:'11px', color:'var(--text-muted)', display:'flex', alignItems:'center', gap:'4px' }}><Icon name="clock" size={11} />{course.duration_minutes} min</span>}
                    {st.total > 0 && <span style={{ fontSize:'11px', color:'var(--text-muted)' }}>{st.completed}/{st.total} completed</span>}
                  </div>
                  {st.total > 0 && (
                    <div style={s.progressBar}>
                      <div style={{ ...s.progressFill, width:`${pct}%` }} />
                    </div>
                  )}
                  {needsReview(course) && <div style={{ fontSize:'11px', fontWeight:700, color:'var(--color-warning)' }}>AI-drafted, review before use</div>}
                  {course.requires_quiz && <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>Quiz required · pass mark {course.quiz_pass_score ?? DEFAULT_PASS_SCORE}%</div>}
                  {canAssign && <button style={{ ...s.addBtn, background:'transparent', color:'var(--accent)', border:'1px dashed var(--accent-border)', height:'34px', fontSize:'11px', padding:'0 12px', marginTop:'4px', alignSelf:'flex-start' }}
                    onClick={e => { e.stopPropagation(); setAssigning(course) }}>
                    <Icon name="user-plus" size={12} />ASSIGN
                  </button>}
                </div>
              )
            })}
            {filteredCourses.length === 0 && (
              <div style={{ gridColumn:'1/-1', padding:'40px', textAlign:'center', color:'var(--text-muted)' }}>No courses found. Create your first course.</div>
            )}
          </div>
        </>
      )}

      {/* ── Assignments ── */}
      {tab === 'assignments' && (
        <AssignmentsTab assignments={assignments} courses={courses} empMap={empMap} employee={employee} onOpen={setTaking} />
      )}

      {tab === 'badges' && <BadgesTab companyId={profile?.company_id} employees={employees} employee={employee} />}
      {tab === 'certificates' && <CertificatesTab companyId={profile?.company_id} courses={courses} employees={employees} assignments={assignments} />}
      {tab === 'ai' && <AISuggestionsTab companyId={profile?.company_id} assignments={assignments} courses={courses} />}

      {tab === 'leaderboard' && (
        <Leaderboard assignments={assignments} employees={Object.values(empMap).length > 0 ? null : null} empMap={empMap} courses={courses} />
      )}

      {/* ── My Training ── */}
      {tab === 'my' && (
        <MyTrainingTab assignments={myAssignments} onOpen={setTaking} />
      )}

      {editing && <CourseFormModal course={editing==='new'?null:editing} companyId={profile.company_id} employeeId={employee?.id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {viewing && <CourseDetailPanel course={viewing} stats={courseStats[viewing.id]} assignments={assignments.filter(a=>a.training_id===viewing.id)} empMap={empMap} canManage={canManage} canAssign={canAssign} onClose={() => setViewing(null)} onEdit={() => { setEditing(viewing); setViewing(null) }} onDelete={deleteCourse} onAssign={() => { setAssigning(viewing); setViewing(null) }} />}
      {assigning && <AssignModal course={assigning} employees={employees} assignments={assignments} companyId={profile.company_id} assignedBy={employee?.id} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); load() }} />}
      {taking && <CourseViewer assignment={taking} onClose={() => { setTaking(null); load() }} />}
    </div>
  )
}

// ── Assignments Tab ───────────────────────────────────────────────────────────

function AssignmentsTab({ assignments, courses, empMap, employee, onOpen }) {
  const [filterStatus, setFilterStatus] = useState('all')
  const courseMap = Object.fromEntries(courses.map(c=>[c.id,c]))
  const visible = assignments.filter(a => filterStatus==='all'||a.status===filterStatus)

  return (
    <>
      <div style={{ display:'flex', gap:'10px', marginBottom:'16px' }}>
        <select style={{ background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 12px', fontSize:'13px', color:'var(--text-secondary)', outline:'none', cursor:'pointer', fontFamily:'var(--font-body)' }} value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="all">All Status</option>
          {Object.entries(ASSIGN_STATUS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div style={{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', overflow:'hidden' }}>
        {visible.length === 0 ? (
          <div style={{ padding:'40px', textAlign:'center', color:'var(--text-muted)' }}>No assignments found.</div>
        ) : visible.map((a,i) => {
          const emp    = empMap[a.employee_id]
          const course = courseMap[a.training_id]
          const meta   = assignStatusMeta(a.status)
          const mine   = employee && a.employee_id === employee.id
          const pct    = a.status === 'completed' ? 100 : (a.progress_percentage || 0)
          return (
            <div key={a.id} style={{ ...s.aRow, borderBottom: i<visible.length-1?'1px solid var(--border)':'none' }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={s.aName}>{course?.title ?? 'Unknown Course'}</div>
                <div style={s.aMeta}>{emp ? `${emp.first_name} ${emp.last_name}` : '—'} · {ROLE_LABELS[emp?.role]??'—'}{a.due_date ? ` · Due ${new Date(a.due_date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})}` : ''}{a.status !== 'completed' && pct > 0 ? ` · ${pct}%` : ''}</div>
              </div>
              <span style={{ ...s.pill, background:meta.bg, color:meta.color }}>{meta.label}</span>
              {mine && course && a.status !== 'completed' && (
                <button style={{ ...s.addBtn, height:'34px', fontSize:'11px', padding:'0 12px' }} onClick={() => onOpen({ ...a, course })}>
                  <Icon name="book-open" size={12} />{opensAtQuiz(a, course) ? 'TAKE QUIZ' : a.status === 'in_progress' ? 'CONTINUE' : 'START'}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

// ── My Training Tab ───────────────────────────────────────────────────────────

function MyTrainingTab({ assignments, onOpen }) {
  if (assignments.length === 0) {
    return (
      <div style={{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'48px', textAlign:'center' }}>
        <Icon name="check-circle" size={32} color="var(--color-success)" />
        <div style={{ marginTop:'12px', fontFamily:'var(--font-condensed)', fontSize:'14px', color:'var(--color-success)', letterSpacing:'1px' }}>ALL CAUGHT UP</div>
        <div style={{ fontSize:'13px', color:'var(--text-muted)', marginTop:'6px' }}>No training assignments.</div>
      </div>
    )
  }

  return (
    <div style={s.grid}>
      {assignments.map(a => {
        const meta = assignStatusMeta(a.status)
        const isDone = a.status === 'completed'
        const pct = isDone ? 100 : (a.progress_percentage || 0)
        return (
          <div key={a.id} className="course-card" style={{ ...s.courseCard, opacity: isDone ? 0.75 : 1 }} onClick={() => onOpen(a)}>
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between' }}>
              <div style={{ width:'38px', height:'38px', borderRadius:'var(--radius-sm)', background: isDone ? 'var(--color-success-bg)' : 'var(--accent-bg)', border:`1px solid ${isDone?'rgba(58,170,106,0.3)':'var(--accent-border)'}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                <Icon name={isDone?'check-circle':'book-open'} size={18} color={isDone?'var(--color-success)':'var(--accent)'} />
              </div>
              <span style={{ ...s.pill, background:meta.bg, color:meta.color }}>{meta.label}</span>
            </div>
            <div style={s.courseTitle}>{a.course?.title}</div>
            {a.course?.description && <div style={s.courseDesc}>{a.course.description.slice(0,100)}</div>}
            <div style={{ fontSize:'11px', color:'var(--text-muted)', display:'flex', gap:'12px' }}>
              {a.course?.duration_minutes && <span><Icon name="clock" size={11} /> {a.course.duration_minutes} min</span>}
              {a.due_date && <span>Due {new Date(a.due_date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})}</span>}
            </div>
            {!isDone && pct > 0 && <div style={s.progressBar} aria-label={`${pct}% complete`}><div style={{ ...s.progressFill, width:`${pct}%` }} /></div>}
            {isDone
              ? <div style={{ fontSize:'12px', color:'var(--color-success)' }}>Completed{a.completion_date ? ` ${new Date(a.completion_date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}` : ''} · Review</div>
              : <div style={{ ...s.addBtn, justifyContent:'center', height:'36px', fontSize:'12px', padding:'0 14px', background: a.status==='in_progress'?'var(--color-info)':'var(--accent)' }}>
                  {opensAtQuiz(a, a.course) ? 'TAKE QUIZ' : a.status==='in_progress' ? 'CONTINUE' : 'START'}
                </div>
            }
          </div>
        )
      })}
    </div>
  )
}

// ── Course Viewer (full screen) ───────────────────────────────────────────────

// Slide body: plain text; lines starting with "- " are bullet points.
function SlideBody({ text }) {
  const blocks = []
  let list = null
  for (const line of String(text || '').split('\n')) {
    if (line.startsWith('- ')) { if (!list) { list = []; blocks.push({ list }) } list.push(line.slice(2)) }
    else { list = null; if (line.trim()) blocks.push({ p: line }) }
  }
  return (
    <div style={{ fontSize:'17px', lineHeight:1.7, color:'var(--text-primary)' }}>
      {blocks.map((b, i) => b.list
        ? <ul key={i} style={{ margin:'0 0 14px', paddingLeft:'22px' }}>{b.list.map((li, j) => <li key={j} style={{ marginBottom:'6px' }}>{li}</li>)}</ul>
        : <p key={i} style={{ margin:'0 0 14px' }}>{b.p}</p>)}
    </div>
  )
}

// Full-screen slide viewer. With `assignment` it records start, progress and
// completion for the trainee. With `preview` ({ title, slides, quiz }) it shows the
// designer's unsaved slides and quiz and never writes to the database.
function CourseViewer({ assignment, preview, onClose }) {
  const isPreview = !!preview
  const course = isPreview ? { title: preview.title } : assignment.course
  // Quiz-required course: finishing the slides opens the quiz; the quiz result completes it.
  const hasQuiz = isPreview ? (preview.quiz?.items?.length || 0) > 0 : !!course?.requires_quiz
  const [quizOpen, setQuizOpen] = useState(() => !isPreview && opensAtQuiz(assignment, assignment.course))
  const [slides, setSlides] = useState(() => isPreview ? preview.slides : null)   // null while loading
  const [index, setIndex] = useState(0)
  const [status, setStatus] = useState(isPreview ? null : assignment.status)
  const [error, setError] = useState(null)
  const [finishing, setFinishing] = useState(false)
  const [showNotes, setShowNotes] = useState(false)   // preview only
  const savedPct = useRef(assignment?.progress_percentage || 0)
  const isDone = status === 'completed'

  useEffect(() => {
    if (isPreview) return undefined   // preview: no loading, no start date, no progress
    const course = assignment.course
    let cancelled = false
    loadSlides(course.id)
      .then(rows => {
        if (cancelled) return
        // Legacy course with content but no slides: one scrollable page.
        const list = rows.length ? rows : slidesFromLegacy(course)
        setSlides(list)
        setIndex(assignment.status === 'completed' ? 0 : resumeIndex(assignment.progress_percentage, list.length))
      })
      .catch(e => { if (!cancelled) { setError(e.message); setSlides([]) } })
    if (assignment.status !== 'completed') {
      startAssignment(assignment)
        .then(() => { if (!cancelled) setStatus('in_progress') })
        .catch(e => { if (!cancelled) setError(e.message) })
    }
    return () => { cancelled = true }
  }, [assignment, isPreview])

  const total = slides?.length || 0
  const slide = slides?.[index]
  const isLast = total > 0 && index === total - 1

  function goTo(i) {
    if (!total) return
    const next = Math.min(Math.max(i, 0), total - 1)
    setIndex(next)
    if (isDone || isPreview) return
    const pct = progressPercent(next, total)
    if (pct > savedPct.current && pct < 100) {
      savedPct.current = pct
      saveProgress(assignment.id, pct).catch(e => setError(e.message))
    }
  }

  async function finish() {
    if (isPreview) { if (hasQuiz) setQuizOpen(true); else onClose(); return }
    setFinishing(true); setError(null)
    try {
      if (hasQuiz) {
        // Slides done (progress 100); only submit_training_quiz can complete it.
        await markSlidesDone(assignment.id)
        savedPct.current = 100
        setQuizOpen(true)
      } else {
        await finishAssignment(assignment.id)
        setStatus('completed')
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setFinishing(false)
    }
  }

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose()
      else if (quizOpen) return
      else if (e.key === 'ArrowRight') goTo(index + 1)
      else if (e.key === 'ArrowLeft') goTo(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const pct = isDone ? 100 : progressPercent(index, total)
  const navBtn = { ...s.ghostBtn, height:'46px', minWidth:'110px', justifyContent:'center' }

  return (
    <div role="dialog" aria-modal="true" aria-label={course?.title || 'Course'} style={{ position:'fixed', inset:0, zIndex:600, background:'var(--bg-base, #0b0d12)', display:'flex', flexDirection:'column' }}>
      <div style={{ display:'flex', alignItems:'center', gap:'12px', padding:'14px 20px', borderBottom:'1px solid var(--border)', background:'var(--bg-card)' }}>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontFamily:'var(--font-display)', fontSize:'18px', letterSpacing:'1.5px', color:'var(--text-primary)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{course?.title}</div>
          <div style={{ fontSize:'12px', color:'var(--text-muted)' }}>{quizOpen ? 'Quiz' : total > 0 ? `Slide ${index + 1} of ${total}` : isPreview ? 'No slides' : 'Loading...'}{isDone ? ' · Completed' : ''}</div>
        </div>
        {isPreview ? (
          <>
            <span style={{ ...s.pill, background:'var(--accent-bg)', color:'var(--accent)', border:'1px solid var(--accent-border)' }}>PREVIEW</span>
            <label style={{ display:'inline-flex', alignItems:'center', gap:'6px', fontSize:'12px', color:'var(--text-secondary)', cursor:'pointer', whiteSpace:'nowrap' }}>
              <input type="checkbox" checked={showNotes} onChange={e => setShowNotes(e.target.checked)} />Show speaker notes
            </label>
            <button style={{ ...s.ghostBtn, height:'36px', fontSize:'12px', padding:'0 14px' }} onClick={onClose}><Icon name="x" size={14} />EXIT</button>
          </>
        ) : (
          <button style={s.closeBtn} onClick={onClose} aria-label="Close course"><Icon name="x" size={20} /></button>
        )}
      </div>
      <div style={{ height:'6px', background:'var(--border)' }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div style={{ height:'100%', width:`${pct}%`, background: isDone ? 'var(--color-success)' : 'var(--accent)', transition:'width 200ms ease' }} />
      </div>

      {quizOpen ? (
        <QuizScreen
          assignmentId={isPreview ? null : assignment.id}
          previewQuiz={isPreview ? preview.quiz : null}
          onPassed={() => setStatus('completed')}
          onBackToSlides={() => setQuizOpen(false)}
          onClose={onClose}
        />
      ) : (<>
      <div style={{ flex:1, overflowY:'auto', padding:'32px 20px' }}>
        <div style={{ maxWidth:'760px', margin:'0 auto' }}>
          {error && <div role="alert" style={{ background:'var(--color-danger-bg)', border:'1px solid rgba(224,85,85,0.3)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--color-danger)', marginBottom:'18px' }}>{error}</div>}
          {slides === null && <div style={{ color:'var(--text-muted)' }}>Loading course...</div>}
          {slides && total === 0 && !error && <div style={{ color:'var(--text-muted)' }}>{isPreview && hasQuiz ? 'No slides yet. You can still preview the quiz.' : 'This course has no content yet.'}</div>}
          {slide && (
            <>
              <h2 style={{ fontFamily:'var(--font-display)', fontSize:'30px', letterSpacing:'1.5px', color:'var(--text-primary)', margin:'0 0 20px', lineHeight:1.15 }}>{slide.title}</h2>
              <SlideBody text={slide.body} />
              {/* Speaker notes are for presenters only and are never shown to trainees; the designer can show them in preview. */}
              {isPreview && showNotes && (
                <div style={{ marginTop:'28px', padding:'14px 16px', border:'1px dashed var(--border)', borderRadius:'var(--radius-sm)', background:'var(--bg-surface)' }}>
                  <div style={{ fontSize:'11px', fontFamily:'var(--font-condensed)', letterSpacing:'1px', color:'var(--text-muted)', marginBottom:'6px' }}>SPEAKER NOTES (NOT SHOWN TO TRAINEES)</div>
                  {slide.speaker_notes ? <SlideBody text={slide.speaker_notes} /> : <div style={{ fontSize:'13px', color:'var(--text-muted)' }}>No speaker notes for this slide.</div>}
                </div>
              )}
            </>
          )}
          {isDone && isLast && <div style={{ marginTop:'24px', padding:'14px 16px', borderRadius:'var(--radius-sm)', background:'var(--color-success-bg)', color:'var(--color-success)', fontSize:'14px' }}>Training completed. You can review the slides any time.</div>}
        </div>
      </div>

      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'12px', padding:'14px 20px', borderTop:'1px solid var(--border)', background:'var(--bg-card)' }}>
        <button style={{ ...navBtn, opacity: index === 0 ? 0.5 : 1 }} onClick={() => goTo(index - 1)} disabled={index === 0}><Icon name="chevron-left" size={16} />BACK</button>
        <div style={{ fontSize:'12px', color:'var(--text-muted)' }}>{total > 0 ? `${index + 1} / ${total}` : ''}</div>
        {(isLast || (isPreview && total === 0 && hasQuiz)) && isPreview
          ? <button style={{ ...s.saveBtn, height:'46px', minWidth:'110px', justifyContent:'center' }} onClick={finish}>{hasQuiz ? <><Icon name="check-square" size={16} />TAKE QUIZ</> : 'EXIT PREVIEW'}</button>
          : isLast && !isDone
          ? <button style={{ ...s.saveBtn, height:'46px', minWidth:'110px', justifyContent:'center', opacity: finishing ? 0.6 : 1 }} onClick={finish} disabled={finishing}><Icon name={hasQuiz ? 'check-square' : 'check-circle'} size={16} />{finishing ? 'SAVING...' : hasQuiz ? 'TAKE QUIZ' : 'FINISH'}</button>
          : isLast && isDone
            ? <button style={{ ...s.saveBtn, height:'46px', minWidth:'110px', justifyContent:'center' }} onClick={onClose}>CLOSE</button>
            : <button style={{ ...s.saveBtn, height:'46px', minWidth:'110px', justifyContent:'center', opacity: total === 0 ? 0.5 : 1 }} onClick={() => goTo(index + 1)} disabled={total === 0}>NEXT<Icon name="chevron-right" size={16} /></button>}
      </div>
      </>)}
    </div>
  )
}

// ── Quiz screen (inside the full-screen viewer) ──────────────────────────────
// Real mode (assignmentId): questions come from get_training_quiz WITHOUT answers
// and submit_training_quiz grades on the server. Preview mode (previewQuiz =
// { items, passScore } from the editor): graded in the browser, nothing recorded.
function QuizScreen({ assignmentId, previewQuiz, onPassed, onBackToSlides, onClose }) {
  const isPreview = !!previewQuiz
  // Quiz shape (same as get_training_quiz): { pass_score, items: [{ id, question, options }] }
  const previewData = useMemo(() => isPreview
    ? { pass_score: previewQuiz.passScore, items: previewQuiz.items.map(it => ({ id: it.key, question: it.question, options: it.options })) }
    : null, [isPreview, previewQuiz])
  const [loaded, setLoaded] = useState(null)      // real mode, from get_training_quiz
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [attempt, setAttempt] = useState(0)       // bump to reload for a retake
  const quiz = previewData || loaded

  useEffect(() => {
    if (isPreview) return undefined
    let cancelled = false
    loadQuiz(assignmentId)
      .then(q => { if (!cancelled) setLoaded(q) })
      .catch(e => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [assignmentId, isPreview, attempt])

  function retake() {
    setAnswers({}); setResult(null); setError(null)
    if (!isPreview) { setLoaded(null); setAttempt(n => n + 1) }
  }

  const items = quiz?.items || []
  const ready = allAnswered(items, answers)

  async function submit() {
    if (!ready || submitting) return
    setError(null)
    if (isPreview) { setResult(gradeQuizLocally(previewQuiz.items, answers, previewQuiz.passScore)); return }
    setSubmitting(true)
    try {
      const r = await submitQuiz(assignmentId, buildSubmitAnswers(items, answers))
      setResult(r)
      if (r?.passed) onPassed?.(r)
    } catch (e) {
      setError(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const missedIds = new Set((result?.missed || []).map(m => m.id))
  // Fail: explanations for missed questions only. Pass: every question's explanation.
  const shown = explanationsToShow(result)
  const box = { background:'var(--bg-card)', border:'1px solid var(--border)', borderRadius:'var(--radius-md)', padding:'16px 18px', marginBottom:'14px' }
  const footBtn = { height:'46px', minWidth:'130px', justifyContent:'center' }

  return (
    <>
      <div style={{ flex:1, overflowY:'auto', padding:'28px 20px' }}>
        <div style={{ maxWidth:'760px', margin:'0 auto' }}>
          {isPreview && <div role="note" style={{ display:'inline-block', marginBottom:'16px', padding:'6px 12px', borderRadius:'var(--radius-sm)', background:'var(--accent-bg)', border:'1px solid var(--accent-border)', color:'var(--accent)', fontSize:'12px', fontWeight:700, letterSpacing:'0.5px' }}>Preview, not recorded</div>}
          <h2 style={{ fontFamily:'var(--font-display)', fontSize:'28px', letterSpacing:'1.5px', color:'var(--text-primary)', margin:'0 0 6px' }}>QUIZ</h2>
          {quiz && <div style={{ fontSize:'13px', color:'var(--text-muted)', marginBottom:'20px' }}>{items.length} question{items.length === 1 ? '' : 's'} · Pass mark {quiz.pass_score ?? '—'}%</div>}
          {error && <div role="alert" style={{ background:'var(--color-danger-bg)', border:'1px solid rgba(224,85,85,0.3)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--color-danger)', marginBottom:'18px' }}>{error}</div>}
          {!quiz && !error && <div style={{ color:'var(--text-muted)' }}>Loading quiz...</div>}
          {quiz && items.length === 0 && <div style={{ color:'var(--text-muted)' }}>This quiz has no questions yet. Ask your supervisor to add them.</div>}

          {result && (
            <div role="status" style={{ ...box, background: result.passed ? 'var(--color-success-bg)' : 'var(--color-danger-bg)', borderColor: result.passed ? 'rgba(58,170,106,0.35)' : 'rgba(224,85,85,0.35)' }}>
              <div style={{ fontFamily:'var(--font-display)', fontSize:'26px', letterSpacing:'1px', color: result.passed ? 'var(--color-success)' : 'var(--color-danger)' }}>{result.score}%</div>
              <div style={{ fontSize:'14px', color:'var(--text-primary)', marginTop:'4px' }}>
                {result.passed
                  ? `Passed. ${result.correct_count} of ${result.total} correct.${isPreview ? '' : ' This training is now complete.'}`
                  : `Not passed. ${result.correct_count} of ${result.total} correct; the pass mark is ${result.pass_score}%. Review the missed questions and try again.`}
              </div>
            </div>
          )}

          {items.map((it, qi) => {
            const wasMissed = !!result && missedIds.has(it.id)
            const explanation = shown.get(it.id) || null
            return (
              <fieldset key={it.id} style={{ ...box, margin:'0 0 14px', borderColor: wasMissed ? 'rgba(224,85,85,0.5)' : 'var(--border)' }} disabled={!!result || submitting}>
                <legend style={{ padding:0, float:'left', width:'100%', fontSize:'15px', fontWeight:600, color:'var(--text-primary)', lineHeight:1.5, marginBottom:'10px' }}>
                  {qi + 1}. {it.question}
                  {wasMissed && <span style={{ ...s.pill, marginLeft:'8px', background:'var(--color-danger-bg)', color:'var(--color-danger)' }}>MISSED</span>}
                </legend>
                {(it.options || []).map((opt, oi) => (
                  <label key={oi} style={{ display:'flex', alignItems:'flex-start', gap:'10px', padding:'8px 10px', borderRadius:'var(--radius-sm)', cursor: result ? 'default' : 'pointer', background: answers[it.id] === oi ? 'var(--accent-bg)' : 'transparent', fontSize:'14px', color:'var(--text-primary)', clear:'both' }}>
                    <input type="radio" name={`q-${it.id}`} checked={answers[it.id] === oi} onChange={() => setAnswers(a => ({ ...a, [it.id]: oi }))} style={{ marginTop:'3px', accentColor:'var(--accent)' }} />
                    <span>{opt}</span>
                  </label>
                ))}
                {explanation && <div style={{ marginTop:'8px', fontSize:'13px', color:'var(--text-secondary)', lineHeight:1.5 }}>{explanation}</div>}
              </fieldset>
            )
          })}
        </div>
      </div>

      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'12px', padding:'14px 20px', borderTop:'1px solid var(--border)', background:'var(--bg-card)' }}>
        <button style={{ ...s.ghostBtn, ...footBtn }} onClick={onBackToSlides}><Icon name="chevron-left" size={16} />SLIDES</button>
        {result && !result.passed
          ? <button style={{ ...s.saveBtn, ...footBtn }} onClick={retake}><Icon name="refresh-cw" size={15} />RETAKE</button>
          : result
            ? <button style={{ ...s.saveBtn, ...footBtn }} onClick={onClose}>{isPreview ? 'EXIT PREVIEW' : 'CLOSE'}</button>
            : <button style={{ ...s.saveBtn, ...footBtn, opacity: ready && !submitting ? 1 : 0.5 }} onClick={submit} disabled={!ready || submitting}>{submitting ? 'SUBMITTING...' : 'SUBMIT'}</button>}
      </div>
    </>
  )
}

// ── Course Form Modal ─────────────────────────────────────────────────────────

const IN_HOUSE_WARNING = 'This app is for in-house company training only. Certified or legally required training, such as use of force, firearms or licensing courses, must be delivered and recorded outside PostCommand.'

function CourseFormModal({ course, companyId, employeeId, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    title: course?.title || '',
    description: course?.description || '',
    duration_minutes: course?.duration_minutes || '',
    status: course?.status || 'active',
    source: course?.source || 'manual',
    ai_drafted: !!course?.ai_drafted,
    ai_reviewed_at: course?.ai_reviewed_at || null,
    requires_quiz: !!course?.requires_quiz,
    quiz_pass_score: String(course?.quiz_pass_score ?? DEFAULT_PASS_SCORE),
  }))
  const [slides, setSlides]       = useState(() => course ? null : [emptySlide()])   // null while loading
  // Quiz items in the editor. null while loading; stays null if loading failed,
  // and then the saved quiz is left untouched on save.
  const [quiz, setQuiz]           = useState(() => course ? null : [])
  const [quizLoadError, setQuizLoadError] = useState(null)
  const [quizAiDrafted, setQuizAiDrafted] = useState(false)   // until the designer edits or saves
  const [quizGenerating, setQuizGenerating] = useState(false)
  const [quizGenError, setQuizGenError] = useState(null)
  const [saving, setSaving]       = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [previewing, setPreviewing] = useState(null)   // snapshot { title, slides, quiz } shown full screen
  // "Draft a quiz with AI when I save" (not stored; runs once, then unticks).
  const [autoQuiz, setAutoQuiz]   = useState(false)
  const [quizNotice, setQuizNotice] = useState(null)    // "Generated N questions..."
  const [saveNotice, setSaveNotice] = useState(null)
  // Id of the saved course: the prop's, or the new one after a save that keeps the form open.
  const [savedId, setSavedId]     = useState(course?.id || null)
  const [savedOnce, setSavedOnce] = useState(false)     // reload the list when the form closes
  // Whether the SAVED course has text the quiz generator can use (null while loading).
  const [savedHasText, setSavedHasText] = useState(() => course ? null : false)
  const [savedSlidesKey, setSavedSlidesKey] = useState(null)   // to spot unsaved slide edits
  // Status the designer chose, while the course is held as Draft for quiz review.
  const [heldStatus, setHeldStatus] = useState(null)
  const [aiTopic, setAiTopic]     = useState('')
  const [aiDuration, setAiDuration] = useState(() => String(course?.duration_minutes || 30))
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiError, setAiError]     = useState(null)
  const [showAiPanel, setShowAiPanel] = useState(false)
  function setF(k,v) { setForm(prev=>({...prev,[k]:v})) }
  const inputF = e => { e.target.style.borderColor='var(--border-focus)' }
  const inputB = e => { e.target.style.borderColor='var(--border)' }

  // Existing course: load its slides; a legacy course with only content opens as one slide.
  useEffect(() => {
    if (!course?.id) return
    let cancelled = false
    loadSlides(course.id)
      .then(rows => {
        if (cancelled) return
        const list = rows.length ? rows.map(r => ({ ...r, key: r.id, speaker_notes: r.speaker_notes || '' })) : slidesFromLegacy(course)
        const shown = list.length ? list : [emptySlide()]
        setSlides(shown)
        setSavedSlidesKey(JSON.stringify(slidesForRpc(shown)))
        setSavedHasText(rows.length > 0 || !!String(course.content || '').trim() || !!String(course.notes || '').trim())
      })
      // Unknown: let the server decide (it answers "Add slides or notes first").
      .catch(e => { if (!cancelled) { setSaveError(e.message); setSlides([emptySlide()]); setSavedHasText(true) } })
    loadQuizForEdit(course.id)
      .then(rows => { if (!cancelled) setQuiz(quizItemsFromEdit(rows)) })
      .catch(e => { if (!cancelled) setQuizLoadError(e.message) })
    return () => { cancelled = true }
  }, [course])

  // The generator accepts 5 to 240 minutes; check here instead of sending a value it refuses.
  const aiMinutes = Number(aiDuration)
  const aiDurationValid = String(aiDuration).trim() !== '' && Number.isFinite(aiMinutes) && aiMinutes >= 5 && aiMinutes <= 240

  async function generateWithAI() {
    if (!aiTopic.trim()) return
    if (!aiDurationValid) { setAiError(null); return }
    setAiGenerating(true); setAiError(null)
    try {
      const { data, error } = await supabase.functions.invoke('generate-training', {
        body: { topic: aiTopic.trim(), duration_minutes: Math.round(aiMinutes) }
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)
      const aiSlides = slidesFromAi(data.slides)
      if (aiSlides.length === 0) throw new Error('no slides')
      setSlides(aiSlides)
      setForm(prev => ({ ...prev, title: data.title || prev.title, description: data.description || prev.description, duration_minutes: String(Math.round(aiMinutes)), source:'ai', ai_drafted:true, ai_reviewed_at:null }))
      setShowAiPanel(false); setAiTopic('')
    } catch (e) {
      // supabase-js puts the HTTP response on error.context for non-2xx replies.
      const status = e?.context?.status
      setAiError(status === 429 ? 'Too many requests, try again in an hour' : 'Could not generate course, try again.')
    }
    setAiGenerating(false)
  }

  function updateSlide(i, field, value) { setSlides(prev => prev.map((sl, j) => j === i ? { ...sl, [field]: value } : sl)) }

  // Any edit to the quiz counts as the designer's review of an AI draft.
  function editQuiz(fn) { setQuiz(prev => fn(prev || [])); setQuizAiDrafted(false) }
  function updateQuizItem(i, fn) { editQuiz(list => list.map((it, j) => j === i ? fn(it) : it)) }

  // Load an AI draft into the editor (not saved) with its "Generated N" line.
  function showQuizDraft(draft) {
    const items = quizItemsFromAi(draft.items)
    if (items.length === 0) { setQuizGenError('Could not generate quiz, try again.'); return }
    setQuiz(items); setQuizAiDrafted(true)
    setQuizNotice(generationNotice({ ...draft, items }))
  }

  async function generateQuiz() {
    if (!genState.enabled) return
    if (quiz?.length && !window.confirm('Replace the current quiz questions with an AI draft?')) return
    setQuizGenerating(true); setQuizGenError(null); setQuizNotice(null)
    try {
      showQuizDraft(await generateQuizDraft(savedId))
    } catch (e) {
      setQuizGenError(e.message)
    } finally {
      setQuizGenerating(false)
    }
  }

  const passScoreValid = parsePassScore(form.quiz_pass_score) !== null
  const quizProblems = form.requires_quiz && quiz ? validateQuizItems(quiz) : []
  const slidesDirty = savedId && slides && savedSlidesKey !== null && JSON.stringify(slidesForRpc(slides)) !== savedSlidesKey
  const genState = quizGenerateState({
    saving, generating: quizGenerating, requiresQuiz: form.requires_quiz, courseId: savedId, hasSavedText: savedHasText,
    quizState: quizLoadError ? 'error' : quiz === null ? 'loading' : 'loaded',
  })
  // Closing after a save that kept the form open still refreshes the list.
  const close = () => (savedOnce ? onSaved() : onClose())
  const savedCourse = savedId ? { ...(course || {}), id: savedId } : null

  async function save() {
    if (!form.title.trim() || !slides) return
    if (slidesForSave(slides).length === 0) { setSaveError('Add at least one slide with a title or text.'); return }
    if (form.requires_quiz && !passScoreValid) { setSaveError('The pass mark must be a whole number from 1 to 100.'); return }
    if (!autoQuiz && quizProblems.length) { setSaveError(quizProblems[0].message); return }
    setSaving(true); setSaveError(null); setSaveNotice(null)
    try {
      if (autoQuiz) {
        // Save course (as Draft) and slides first, then draft a quiz; stay in the form to review it.
        setQuizGenError(null); setQuizNotice(null)
        const { courseId, draft, error } = await saveCourseThenDraftQuiz({ course: savedCourse, companyId, employeeId, fields: form, slides })
        setSavedId(courseId); setSavedOnce(true); setSavedHasText(true); setAutoQuiz(false)
        setSavedSlidesKey(JSON.stringify(slidesForRpc(slides)))
        if (form.status !== 'draft') setHeldStatus(form.status)
        setForm(prev => ({ ...prev, status: 'draft', requires_quiz: true }))
        if (quiz === null) setQuiz([])
        if (draft) showQuizDraft(draft)
        else setQuizGenError(error)
        setSaveNotice(`Course saved as Draft. Review the quiz below, then click Save Course to store the questions${form.status !== 'draft' ? ` and set the course to ${COURSE_STATUS[form.status]}` : ''}. It cannot be assigned until then.`)
        return
      }
      // Quiz reviewed and saved with at least one question: restore the status chosen before the hold.
      const status = heldStatus && form.status === 'draft' && quiz?.length ? heldStatus : form.status
      // quiz null (still loading or failed to load): the saved quiz is not touched.
      await saveCourseWithSlides({ course: savedCourse, companyId, employeeId, fields: { ...form, status }, slides, quiz })
      setQuizAiDrafted(false)
      onSaved()
    } catch (e) {
      setSaveError(e.message || 'Could not save the course.')
    } finally {
      setSaving(false)
    }
  }

  const unreviewed = form.ai_drafted && !form.ai_reviewed_at
  const smallBtn = { background:'transparent', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', color:'var(--text-secondary)', cursor:'pointer', minWidth:'32px', height:'32px', display:'inline-flex', alignItems:'center', justifyContent:'center' }

  return (
    <>
    <div style={s.overlay} onClick={e => { if(e.target===e.currentTarget) close() }}>
      <div style={{ ...s.modal, maxWidth:'760px' }}>
        <div style={s.mHead}>
          <div style={s.mTitle}>{course ? 'EDIT COURSE' : 'NEW COURSE'}</div>
          <div style={{ display:'flex', gap:'8px', alignItems:'center' }}>
            <button style={{ display:'inline-flex', alignItems:'center', gap:'6px', background:'var(--accent-bg)', color:'var(--accent)', border:'1px solid var(--accent-border)', borderRadius:'var(--radius-sm)', padding:'0 12px', height:'36px', fontFamily:'var(--font-condensed)', fontSize:'11px', fontWeight:700, letterSpacing:'1px', cursor:'pointer' }} onClick={()=>setShowAiPanel(p=>!p)}>
              <Icon name="zap" size={12}/>AI GENERATE
            </button>
            <button style={s.closeBtn} onClick={close} aria-label="Close"><Icon name="x" size={18} /></button>
          </div>
        </div>

        {!course && (
          <div role="note" style={{ background:'var(--color-warning-bg)', border:'1px solid rgba(232,148,58,0.35)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'12px', color:'var(--text-primary)', lineHeight:1.5, marginBottom:'14px' }}>
            {IN_HOUSE_WARNING}
          </div>
        )}

        {showAiPanel && (
          <div style={{ background:'var(--accent-bg)', border:'1px solid var(--accent-border)', borderRadius:'var(--radius-sm)', padding:'14px', marginBottom:'16px' }}>
            <div style={{ fontSize:'11px', color:'var(--accent)', fontFamily:'var(--font-condensed)', textTransform:'uppercase', letterSpacing:'1px', marginBottom:'10px', display:'flex', alignItems:'center', gap:'6px' }}>
              <Icon name="zap" size={12}/>Generate with AI
            </div>
            <div style={{ display:'flex', gap:'8px', marginBottom:'8px' }}>
              <input style={{ ...s.inp, flex:1 }} value={aiTopic} maxLength={199} aria-label="Course topic" onChange={e=>setAiTopic(e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="e.g. Radio etiquette on patrol" onKeyDown={e=>e.key==='Enter'&&generateWithAI()}/>
              <input style={{ ...s.inp, width:'96px', flexShrink:0 }} type="number" min="5" max="240" step="1" inputMode="numeric" aria-label="Duration in minutes" title="Duration (minutes)" value={aiDuration} onChange={e=>setAiDuration(e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="min"/>
              <button style={{ ...s.saveBtn, height:'44px', padding:'0 18px', opacity:(!aiTopic.trim()||!aiDurationValid||aiGenerating)?0.6:1 }} onClick={generateWithAI} disabled={!aiTopic.trim()||!aiDurationValid||aiGenerating}>
                {aiGenerating ? <><Icon name="loader" size={14}/>WRITING...</> : <><Icon name="arrow-right" size={14}/>GENERATE</>}
              </button>
            </div>
            {!aiDurationValid && <div role="alert" style={{ fontSize:'12px', color:'var(--color-danger)', marginBottom:'4px' }}>Duration must be between 5 and 240 minutes</div>}
            {aiError && <div role="alert" style={{ fontSize:'12px', color:'var(--color-danger)' }}>{aiError}</div>}
            <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>Claude drafts the title, description and slides. Generating replaces the slides below. Review and edit before saving.</div>
          </div>
        )}

        {unreviewed && (
          <div role="status" style={{ display:'flex', alignItems:'center', gap:'12px', flexWrap:'wrap', background:'var(--color-warning-bg)', border:'1px solid rgba(232,148,58,0.45)', borderRadius:'var(--radius-sm)', padding:'10px 14px', marginBottom:'14px' }}>
            <Icon name="alert-triangle" size={16} color="var(--color-warning)" />
            <div style={{ flex:1, fontSize:'13px', fontWeight:700, color:'var(--text-primary)' }}>AI-drafted, review before use</div>
            <button style={{ ...s.ghostBtn, height:'34px', fontSize:'11px', padding:'0 12px' }} onClick={() => setF('ai_reviewed_at', new Date().toISOString())}><Icon name="check" size={12}/>MARK REVIEWED</button>
          </div>
        )}
        {form.ai_drafted && form.ai_reviewed_at && (
          <div style={{ fontSize:'12px', color:'var(--color-success)', marginBottom:'12px' }}>AI-drafted, reviewed {new Date(form.ai_reviewed_at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}{course?.ai_reviewed_at === form.ai_reviewed_at ? '' : ' (saved when you save the course)'}</div>
        )}

        <div style={s.field}>
          <div style={s.lbl}>Title *</div>
          <input style={s.inp} value={form.title} onChange={e=>setF('title',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="e.g. Radio Etiquette" />
        </div>
        <div style={s.field}>
          <div style={s.lbl}>Description</div>
          <input style={s.inp} value={form.description} onChange={e=>setF('description',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="Brief summary shown on the card..." />
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'14px' }}>
          <div>
            <div style={s.lbl}>Duration (minutes)</div>
            <input style={s.inp} type="number" min="1" value={form.duration_minutes} onChange={e=>setF('duration_minutes',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="30" />
          </div>
          <div>
            <div style={s.lbl}>Status</div>
            <select style={{ ...s.inp, cursor:'pointer' }} value={form.status} onChange={e=>setF('status',e.target.value)}>
              {Object.entries(COURSE_STATUS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>

        <div style={s.sectionLbl}>Slides</div>
        {slides === null ? <div style={{ fontSize:'13px', color:'var(--text-muted)', marginBottom:'14px' }}>Loading slides...</div> : (
          <>
            {slides.map((sl, i) => (
              <div key={sl.key || sl.id || i} style={{ background:'var(--bg-surface)', borderRadius:'var(--radius-sm)', border:'1px solid var(--border)', padding:'12px', marginBottom:'10px' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'6px', marginBottom:'8px' }}>
                  <div style={{ flex:1, fontSize:'11px', fontFamily:'var(--font-condensed)', letterSpacing:'1px', color:'var(--text-muted)', textTransform:'uppercase' }}>Slide {i + 1}</div>
                  <button style={{ ...smallBtn, opacity: i === 0 ? 0.4 : 1 }} disabled={i === 0} onClick={() => setSlides(p => moveSlide(p, i, -1))} aria-label={`Move slide ${i + 1} up`}><Icon name="chevron-up" size={14}/></button>
                  <button style={{ ...smallBtn, opacity: i === slides.length - 1 ? 0.4 : 1 }} disabled={i === slides.length - 1} onClick={() => setSlides(p => moveSlide(p, i, 1))} aria-label={`Move slide ${i + 1} down`}><Icon name="chevron-down" size={14}/></button>
                  <button style={{ ...smallBtn, color:'var(--color-danger)', opacity: slides.length === 1 ? 0.4 : 1 }} disabled={slides.length === 1} onClick={() => setSlides(p => removeSlide(p, i))} aria-label={`Delete slide ${i + 1}`}><Icon name="trash-2" size={13}/></button>
                </div>
                <input style={{ ...s.inp, marginBottom:'8px' }} value={sl.title} onChange={e=>updateSlide(i,'title',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="Slide title" aria-label={`Slide ${i + 1} title`} />
                <textarea style={{ ...s.ta, minHeight:'110px', marginBottom:'8px' }} value={sl.body} onChange={e=>updateSlide(i,'body',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder={'Slide text. Start a line with "- " for a bullet point.'} aria-label={`Slide ${i + 1} text`} />
                <textarea style={{ ...s.ta, minHeight:'56px', fontSize:'12px' }} value={sl.speaker_notes || ''} onChange={e=>updateSlide(i,'speaker_notes',e.target.value)} onFocus={inputF} onBlur={inputB} placeholder="Speaker notes (only shown here, never to trainees)" aria-label={`Slide ${i + 1} speaker notes`} />
              </div>
            ))}
            <button style={{...s.ghostBtn,height:'34px',fontSize:'11px',padding:'0 14px',marginBottom:'16px',borderStyle:'dashed'}} onClick={() => setSlides(p => [...p, emptySlide()])}><Icon name="plus" size={12}/>ADD SLIDE</button>
          </>
        )}

        <div style={s.sectionLbl}>Quiz</div>
        <div style={{ display:'flex', alignItems:'center', gap:'18px', flexWrap:'wrap', marginBottom:'12px' }}>
          <label style={{ display:'inline-flex', alignItems:'center', gap:'8px', fontSize:'13px', color:'var(--text-primary)', cursor:'pointer' }}>
            <input type="checkbox" checked={form.requires_quiz} onChange={e => { setF('requires_quiz', e.target.checked); if (!e.target.checked) setAutoQuiz(false) }} style={{ accentColor:'var(--accent)' }} />
            Require a quiz to finish
          </label>
          <label style={{ display:'inline-flex', alignItems:'center', gap:'8px', fontSize:'13px', color:'var(--text-primary)', cursor:'pointer' }}>
            <input type="checkbox" checked={autoQuiz} onChange={e => { setAutoQuiz(e.target.checked); if (e.target.checked) setF('requires_quiz', true) }} style={{ accentColor:'var(--accent)' }} />
            Draft a quiz with AI when I save
          </label>
          {form.requires_quiz && (
            <label style={{ display:'inline-flex', alignItems:'center', gap:'8px', fontSize:'13px', color:'var(--text-secondary)' }}>
              Pass mark
              <input style={{ ...s.inp, width:'80px', padding:'7px 10px' }} type="number" min="1" max="100" step="1" inputMode="numeric" value={form.quiz_pass_score} onChange={e => setF('quiz_pass_score', e.target.value)} onFocus={inputF} onBlur={inputB} aria-label="Pass mark (percent)" />
              %
            </label>
          )}
        </div>
        {form.requires_quiz && !passScoreValid && <div role="alert" style={{ fontSize:'12px', color:'var(--color-danger)', marginBottom:'8px' }}>The pass mark must be a whole number from 1 to 100.</div>}
        {form.requires_quiz && (
          <QuizEditor
            items={quiz}
            loadError={quizLoadError}
            genState={genState}
            slidesDirty={!!slidesDirty}
            notice={quizNotice}
            generating={quizGenerating}
            genError={quizGenError}
            aiDrafted={quizAiDrafted}
            problems={quizProblems}
            onGenerate={generateQuiz}
            onAdd={() => editQuiz(list => [...list, emptyQuizItem()])}
            onRemove={i => editQuiz(list => list.filter((_, j) => j !== i))}
            onMove={(i, d) => editQuiz(list => moveSlide(list, i, d))}
            onChange={(i, fn) => updateQuizItem(i, fn)}
            inputF={inputF} inputB={inputB} smallBtn={smallBtn}
          />
        )}
        {!form.requires_quiz && (
          <div style={{ marginBottom:'16px' }}>
            <GenerateQuizBar genState={genState} generating={quizGenerating} slidesDirty={false} onGenerate={generateQuiz} />
            <div style={{ fontSize:'12px', color:'var(--text-muted)' }}>Without a quiz, Finish on the last slide completes the course. Tick "Require a quiz to finish" to add one.</div>
          </div>
        )}

        {saveNotice && <div role="status" style={{ background:'var(--color-info-bg)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--text-primary)', marginBottom:'12px' }}>{saveNotice}</div>}
        {saveError && <div role="alert" style={{ background:'var(--color-danger-bg)', border:'1px solid rgba(224,85,85,0.3)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--color-danger)', marginBottom:'12px' }}>{saveError}</div>}
        <div style={{ display:'flex', gap:'10px' }}>
          <button style={{ ...s.saveBtn, opacity:(!form.title.trim()||saving||!slides)?0.6:1 }} onClick={save} disabled={!form.title.trim()||saving||!slides}>
            <Icon name="save" size={14} />{saving ? (autoQuiz ? 'SAVING AND DRAFTING QUIZ...' : 'SAVING...') : autoQuiz ? 'SAVE AND DRAFT QUIZ' : 'SAVE COURSE'}
          </button>
          <button style={{ ...s.ghostBtn, opacity: slides ? 1 : 0.6 }} disabled={!slides} onClick={() => setPreviewing({
            title: form.title.trim() || 'Untitled course',
            slides: slidesForSave(slides || []),
            // Only complete questions can be answered in preview.
            quiz: form.requires_quiz && quiz?.length ? { items: quiz.filter((_, i) => !quizProblems.some(p => p.index === i)), passScore: parsePassScore(form.quiz_pass_score) ?? DEFAULT_PASS_SCORE } : null,
          })}><Icon name="eye" size={14} />PREVIEW</button>
          <button style={s.ghostBtn} onClick={close}>{savedOnce ? 'CLOSE' : 'CANCEL'}</button>
        </div>
      </div>
    </div>
    {/* Rendered outside the modal so the full-screen viewer is not clipped by it. Nothing is saved in preview. */}
    {previewing && <CourseViewer preview={previewing} onClose={() => setPreviewing(null)} />}
    </>
  )
}

// "Generate quiz with AI" button. When it is disabled the reason is always shown next to it.
function GenerateQuizBar({ genState, generating, slidesDirty, onGenerate }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:'10px', flexWrap:'wrap', marginBottom:'10px' }}>
      <button style={{ display:'inline-flex', alignItems:'center', gap:'6px', background:'var(--accent-bg)', color:'var(--accent)', border:'1px solid var(--accent-border)', borderRadius:'var(--radius-sm)', padding:'0 12px', height:'34px', fontFamily:'var(--font-condensed)', fontSize:'11px', fontWeight:700, letterSpacing:'1px', cursor: genState.enabled ? 'pointer' : 'default', opacity: genState.enabled ? 1 : 0.6 }}
        onClick={onGenerate} disabled={!genState.enabled} aria-describedby="quiz-gen-reason">
        {generating ? <><Icon name="loader" size={12}/>WRITING QUIZ...</> : <><Icon name="zap" size={12}/>GENERATE QUIZ WITH AI</>}
      </button>
      <span id="quiz-gen-reason" role="status" style={{ fontSize:'12px', color: genState.enabled ? 'var(--text-muted)' : 'var(--color-warning)' }}>
        {genState.enabled ? (slidesDirty ? 'Uses the saved slides. Save your slide changes first to include them.' : 'Writes from the saved slides.') : genState.reason}
      </span>
    </div>
  )
}

// ── Quiz editor (inside the course form) ──────────────────────────────────────

function QuizEditor({ items, loadError, genState, slidesDirty, notice, generating, genError, aiDrafted, problems, onGenerate, onAdd, onRemove, onMove, onChange, inputF, inputB, smallBtn }) {
  const problemsFor = i => problems.filter(p => p.index === i)
  const quizWide = problems.filter(p => p.index === -1)
  const generateBar = <GenerateQuizBar genState={genState} generating={generating} slidesDirty={slidesDirty} onGenerate={onGenerate} />
  if (loadError) {
    return <div style={{ marginBottom:'16px' }}>{generateBar}<div role="alert" style={{ fontSize:'13px', color:'var(--color-danger)' }}>Could not load the quiz: {loadError} The saved quiz will not be changed when you save.</div></div>
  }
  if (items === null) return <div style={{ marginBottom:'14px' }}>{generateBar}<div style={{ fontSize:'13px', color:'var(--text-muted)' }}>Loading quiz...</div></div>

  return (
    <div style={{ marginBottom:'16px' }}>
      {generateBar}
      {genError && <div role="alert" style={{ fontSize:'12px', color:'var(--color-danger)', marginBottom:'8px' }}>{genError} You can try again with Generate quiz with AI.</div>}
      {notice && <div role="status" style={{ fontSize:'12px', fontWeight:700, color: /Only \d/.test(notice) ? 'var(--color-warning)' : 'var(--color-success)', marginBottom:'8px' }}>{notice}</div>}
      {aiDrafted && (
        <div role="status" style={{ display:'flex', alignItems:'center', gap:'8px', background:'var(--color-warning-bg)', border:'1px solid rgba(232,148,58,0.45)', borderRadius:'var(--radius-sm)', padding:'8px 12px', marginBottom:'10px', fontSize:'13px', fontWeight:700, color:'var(--text-primary)' }}>
          <Icon name="alert-triangle" size={14} color="var(--color-warning)" />AI-drafted, review before use
        </div>
      )}
      {items.length === 0 && <div style={{ fontSize:'12px', color:'var(--color-warning)', marginBottom:'10px' }}>No questions yet. This course cannot be assigned until the quiz has at least one question.</div>}
      {quizWide.map(p => <div key={p.message} role="alert" style={{ fontSize:'12px', color:'var(--color-danger)', marginBottom:'8px' }}>{p.message}</div>)}

      {items.map((it, i) => (
        <div key={it.key} style={{ background:'var(--bg-surface)', borderRadius:'var(--radius-sm)', border:`1px solid ${problemsFor(i).length ? 'rgba(224,85,85,0.45)' : 'var(--border)'}`, padding:'12px', marginBottom:'10px' }}>
          <div style={{ display:'flex', alignItems:'center', gap:'6px', marginBottom:'8px' }}>
            <div style={{ flex:1, fontSize:'11px', fontFamily:'var(--font-condensed)', letterSpacing:'1px', color:'var(--text-muted)', textTransform:'uppercase' }}>Question {i + 1}</div>
            <button style={{ ...smallBtn, opacity: i === 0 ? 0.4 : 1 }} disabled={i === 0} onClick={() => onMove(i, -1)} aria-label={`Move question ${i + 1} up`}><Icon name="chevron-up" size={14}/></button>
            <button style={{ ...smallBtn, opacity: i === items.length - 1 ? 0.4 : 1 }} disabled={i === items.length - 1} onClick={() => onMove(i, 1)} aria-label={`Move question ${i + 1} down`}><Icon name="chevron-down" size={14}/></button>
            <button style={{ ...smallBtn, color:'var(--color-danger)' }} onClick={() => onRemove(i)} aria-label={`Delete question ${i + 1}`}><Icon name="trash-2" size={13}/></button>
          </div>
          <textarea style={{ ...s.ta, minHeight:'52px', marginBottom:'8px' }} value={it.question} onChange={e => onChange(i, q => ({ ...q, question: e.target.value }))} onFocus={inputF} onBlur={inputB} placeholder="Question" aria-label={`Question ${i + 1} text`} />
          <div role="radiogroup" aria-label={`Question ${i + 1} correct option`}>
            {it.options.map((opt, oi) => (
              <div key={oi} style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'6px' }}>
                <input type="radio" name={`correct-${it.key}`} checked={it.correct_index === oi} onChange={() => onChange(i, q => ({ ...q, correct_index: oi }))} style={{ accentColor:'var(--color-success)', cursor:'pointer', flexShrink:0 }} aria-label={`Option ${oi + 1} is correct`} title="Mark as the correct option" />
                <input style={{ ...s.inp, fontSize:'13px', padding:'7px 10px', borderColor: it.correct_index === oi ? 'rgba(58,170,106,0.6)' : undefined }} value={opt} onChange={e => onChange(i, q => setOption(q, oi, e.target.value))} onFocus={inputF} onBlur={inputB} placeholder={`Option ${oi + 1}${it.correct_index === oi ? ' (correct)' : ''}`} aria-label={`Question ${i + 1} option ${oi + 1}`} />
                <button style={{ ...smallBtn, opacity: it.options.length <= MIN_OPTIONS ? 0.4 : 1 }} disabled={it.options.length <= MIN_OPTIONS} onClick={() => onChange(i, q => removeOption(q, oi))} aria-label={`Remove option ${oi + 1}`}><Icon name="x" size={13}/></button>
              </div>
            ))}
          </div>
          {it.options.length < MAX_OPTIONS && <button style={{ background:'transparent', border:'none', color:'var(--accent)', fontSize:'12px', cursor:'pointer', padding:'2px 0', marginBottom:'6px' }} onClick={() => onChange(i, addOption)}>+ Add option</button>}
          <textarea style={{ ...s.ta, minHeight:'44px', fontSize:'12px' }} value={it.explanation} onChange={e => onChange(i, q => ({ ...q, explanation: e.target.value }))} onFocus={inputF} onBlur={inputB} placeholder="Explanation (shown to the trainee if they miss this question)" aria-label={`Question ${i + 1} explanation`} />
          {problemsFor(i).map(p => <div key={p.message} style={{ fontSize:'12px', color:'var(--color-danger)', marginTop:'6px' }}>{p.message}</div>)}
        </div>
      ))}
      <button style={{ ...s.ghostBtn, height:'34px', fontSize:'11px', padding:'0 14px', borderStyle:'dashed', opacity: items.length >= MAX_QUIZ_ITEMS ? 0.5 : 1 }} onClick={onAdd} disabled={items.length >= MAX_QUIZ_ITEMS}><Icon name="plus" size={12}/>ADD QUESTION</button>
      <div style={{ fontSize:'11px', color:'var(--text-muted)', marginTop:'6px' }}>Pick the correct option with the circle. 2 to 6 options per question, up to {MAX_QUIZ_ITEMS} questions. Trainees never see which option is correct.</div>
    </div>
  )
}

// ── Course Detail Panel ───────────────────────────────────────────────────────

function CourseDetailPanel({ course, stats, assignments, empMap, onClose, onEdit, onDelete, onAssign, canManage, canAssign }) {
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.55)', zIndex:400, display:'flex', alignItems:'stretch', justifyContent:'flex-end' }} onClick={onClose}>
      <div style={{ width:'420px', maxWidth:'100vw', background:'var(--bg-card)', borderLeft:'1px solid var(--border)', display:'flex', flexDirection:'column', animation:'slideIn 200ms ease' }} onClick={e=>e.stopPropagation()}>
        <style>{`@keyframes slideIn{from{transform:translateX(30px);opacity:0}to{transform:translateX(0);opacity:1}}`}</style>
        <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', padding:'20px 22px 16px', borderBottom:'1px solid var(--border)', flexShrink:0 }}>
          <div>
            <div style={{ fontFamily:'var(--font-display)', fontSize:'18px', letterSpacing:'1.5px', color:'var(--text-primary)', lineHeight:1.1 }}>{course.title}</div>
            <div style={{ fontSize:'12px', color:'var(--text-muted)', marginTop:'3px' }}>{COURSE_STATUS[course.status]} · {stats?.total??0} assigned</div>
          </div>
          <button style={s.closeBtn} onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <div style={{ flex:1, overflowY:'auto', padding:'18px 22px' }}>
          {needsReview(course) && <div style={{ fontSize:'12px', fontWeight:700, color:'var(--color-warning)', marginBottom:'12px' }}>AI-drafted, review before use. Edit the course and click Mark reviewed before assigning it.</div>}
          {course.description && <p style={{ fontSize:'13px', color:'var(--text-secondary)', lineHeight:1.6, marginBottom:'16px' }}>{course.description}</p>}
          {stats && stats.total > 0 && (
            <div style={{ marginBottom:'18px' }}>
              <div style={{ fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'8px' }}>Completion</div>
              <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                <div style={{ flex:1, ...s.progressBar }}><div style={{ ...s.progressFill, width:`${stats.total?Math.round(stats.completed/stats.total*100):0}%` }} /></div>
                <span style={{ fontSize:'13px', color:'var(--color-success)', fontFamily:'var(--font-condensed)', fontWeight:700 }}>{stats.completed}/{stats.total}</span>
              </div>
            </div>
          )}
          <div style={{ fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'10px' }}>Assigned Employees</div>
          {assignments.length === 0 ? (
            <div style={{ fontSize:'13px', color:'var(--text-muted)' }}>No one assigned yet.</div>
          ) : assignments.map((a,i) => {
            const emp = empMap[a.employee_id]
            const m = assignStatusMeta(a.status)
            return (
              <div key={a.id} style={{ display:'flex', alignItems:'center', gap:'10px', padding:'9px 0', borderBottom: i<assignments.length-1?'1px solid var(--border)':'none' }}>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:'13px', color:'var(--text-primary)' }}>{emp?`${emp.first_name} ${emp.last_name}`:'—'}</div>
                  {a.due_date && <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>Due {new Date(a.due_date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})}</div>}
                </div>
                <span style={{ ...s.pill, background:m.bg, color:m.color }}>{m.label}</span>
              </div>
            )
          })}
        </div>
        <div style={{ padding:'16px 22px', borderTop:'1px solid var(--border)', display:'flex', gap:'8px', flexWrap:'wrap', flexShrink:0 }}>
          {canAssign && <button style={{ ...s.saveBtn, height:'38px', fontSize:'12px', padding:'0 16px' }} onClick={onAssign}><Icon name="user-plus" size={13} />ASSIGN</button>}
          {canManage && <button style={{ ...s.ghostBtn, height:'38px', fontSize:'12px', padding:'0 14px' }} onClick={onEdit}><Icon name="edit-2" size={13} />EDIT</button>}
          {canManage && <button style={{ ...s.dangerBtn, height:'38px', fontSize:'12px', padding:'0 12px' }} onClick={() => { if(window.confirm('Delete this course?')) onDelete(course.id) }}><Icon name="trash-2" size={13} /></button>}
        </div>
      </div>
    </div>
  )
}

// ── Assign Modal ──────────────────────────────────────────────────────────────

function AssignModal({ course, employees, assignments, companyId, assignedBy, onClose, onSaved }) {
  const [selected, setSelected] = useState([])
  const [dueDate, setDueDate]   = useState('')
  const [saving, setSaving]     = useState(false)
  const [error, setError]       = useState(null)
  const alreadyAssigned = new Set(assignments.filter(a=>a.training_id===course.id).map(a=>a.employee_id))
  // Quiz-required course: count the saved questions (assigners hold training.manage).
  const [quizCount, setQuizCount] = useState(null)
  const [quizCheckError, setQuizCheckError] = useState(null)
  useEffect(() => {
    if (!course.requires_quiz) return undefined
    let cancelled = false
    loadQuizForEdit(course.id)
      .then(rows => { if (!cancelled) setQuizCount(rows.length) })
      .catch(e => { if (!cancelled) setQuizCheckError(e.message) })
    return () => { cancelled = true }
  }, [course])
  const blockReason = quizCheckError ? `Could not check the quiz: ${quizCheckError}` : assignBlockReason(course, quizCount)
  const blocked = !!blockReason

  function toggle(id) { setSelected(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]) }
  function selectAll() { setSelected(employees.filter(e=>!alreadyAssigned.has(e.id)).map(e=>e.id)) }

  async function save() {
    if (selected.length === 0 || blocked) return
    setSaving(true); setError(null)
    const { error: assignErr } = await assignTraining({ companyId, courseId:course.id, employeeIds:selected, assignedBy, dueDate })
    setSaving(false)
    if (assignErr) { setError(assignErr); return }
    // Email each assigned employee (best effort; the assignment is already saved).
    for (const eid of selected) {
      const emp = employees.find(e=>e.id===eid)
      if (emp?.email) {
        const dueFmt = dueDate ? new Date(dueDate+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}) : null
        emailTrainingAssigned({ to:emp.email, firstName:emp.first_name, courseTitle:course.title, dueDate:dueFmt, duration:course.duration_minutes })
      }
    }
    onSaved()
  }

  const eligible = employees.filter(e=>!alreadyAssigned.has(e.id))

  return (
    <div style={s.overlay} onClick={e=>{ if(e.target===e.currentTarget) onClose() }}>
      <div style={{ ...s.modal, maxWidth:'480px' }}>
        <div style={s.mHead}>
          <div>
            <div style={s.mTitle}>ASSIGN COURSE</div>
            <div style={{ fontSize:'12px', color:'var(--text-muted)', marginTop:'3px' }}>{course.title}</div>
          </div>
          <button style={s.closeBtn} onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        {blocked ? (
          <>
            <div role="alert" style={{ background:'var(--color-warning-bg)', border:'1px solid rgba(232,148,58,0.45)', borderRadius:'var(--radius-sm)', padding:'12px 14px', fontSize:'13px', color:'var(--text-primary)', lineHeight:1.5, marginBottom:'16px' }}>
              {blockReason}
            </div>
            <button style={s.ghostBtn} onClick={onClose}>CLOSE</button>
          </>
        ) : (
          <>
            <div style={s.field}>
              <div style={s.lbl}>Due Date (optional)</div>
              <input style={s.inp} type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}
                onFocus={e=>e.target.style.borderColor='var(--border-focus)'}
                onBlur={e=>e.target.style.borderColor='var(--border)'}
              />
            </div>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'10px' }}>
              <div style={s.lbl}>Select Employees</div>
              <button style={{ background:'transparent', border:'none', fontSize:'12px', color:'var(--accent)', cursor:'pointer', padding:'0' }} onClick={selectAll}>Select All</button>
            </div>
            <div style={{ maxHeight:'260px', overflowY:'auto', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)', marginBottom:'14px' }}>
              {eligible.length === 0 ? (
                <div style={{ padding:'20px', textAlign:'center', fontSize:'13px', color:'var(--text-muted)' }}>All employees are already assigned.</div>
              ) : eligible.map((emp,i) => (
                <label key={emp.id} style={{ display:'flex', alignItems:'center', gap:'12px', padding:'11px 14px', borderBottom: i<eligible.length-1?'1px solid var(--border)':'none', cursor:'pointer', background: selected.includes(emp.id)?'var(--accent-bg)':'transparent', transition:'background 150ms ease' }}>
                  <input type="checkbox" checked={selected.includes(emp.id)} onChange={() => toggle(emp.id)} style={{ accentColor:'var(--accent)', width:'16px', height:'16px', cursor:'pointer' }} />
                  <div>
                    <div style={{ fontSize:'13px', color:'var(--text-primary)', fontWeight:500 }}>{emp.first_name} {emp.last_name}{emp.id === assignedBy ? ' (you)' : ''}</div>
                    <div style={{ fontSize:'11px', color:'var(--text-muted)' }}>{ROLE_LABELS[emp.role]??emp.role}</div>
                  </div>
                </label>
              ))}
            </div>
            {error && <div role="alert" style={{ background:'var(--color-danger-bg)', border:'1px solid rgba(224,85,85,0.3)', borderRadius:'var(--radius-sm)', padding:'10px 14px', fontSize:'13px', color:'var(--color-danger)', marginBottom:'12px' }}>{error}</div>}
            <div style={{ display:'flex', gap:'10px' }}>
              <button style={{ ...s.saveBtn, opacity:(selected.length===0||saving)?0.6:1 }} onClick={save} disabled={selected.length===0||saving}>
                <Icon name="user-plus" size={14} />{saving?'ASSIGNING...': `ASSIGN TO ${selected.length || ''} EMPLOYEE${selected.length!==1?'S':''}`}
              </button>
              <button style={s.ghostBtn} onClick={onClose}>CANCEL</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ── Leaderboard ───────────────────────────────────────────────────────────────

function Leaderboard({ assignments, empMap, courses }) {
  const isMobile = window.innerWidth < 640
  const empStats = {}
  for (const a of assignments) {
    if (!empStats[a.employee_id]) empStats[a.employee_id] = { total:0, completed:0, overdue:0, inProgress:0 }
    empStats[a.employee_id].total++
    if (a.status==='completed')   empStats[a.employee_id].completed++
    if (a.status==='overdue')     empStats[a.employee_id].overdue++
    if (a.status==='in_progress') empStats[a.employee_id].inProgress++
  }
  const ranked = Object.entries(empStats)
    .map(([empId, stats]) => ({ empId, name:empMap[empId]||'Unknown', ...stats, pct:stats.total>0?Math.round((stats.completed/stats.total)*100):0 }))
    .sort((a,b) => b.pct-a.pct || b.completed-a.completed)

  const medal = (i) => `#${i+1}`

  return (
    <div style={{ overflowX:isMobile?'auto':'visible' }}>
    <div style={{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', overflow:'hidden', minWidth:isMobile?'420px':'auto' }}>
      {ranked.length===0 ? (
        <div style={{ padding:'40px', textAlign:'center', color:'var(--text-muted)', fontSize:'14px' }}>No training data yet. Assign courses to get started.</div>
      ) : (
        <>
          <div style={{ display:'grid', gridTemplateColumns:'44px 1fr 70px 70px 70px 110px', padding:'10px 18px', fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', borderBottom:'1px solid var(--border)', gap:'10px' }}>
            <div>Rank</div><div>Employee</div><div>Done</div><div>Total</div><div>Overdue</div><div>Completion</div>
          </div>
          {ranked.map((r, i) => (
            <div key={r.empId} style={{ display:'grid', gridTemplateColumns:'44px 1fr 70px 70px 70px 110px', padding:'13px 18px', borderBottom:i<ranked.length-1?'1px solid var(--border)':'none', alignItems:'center', gap:'10px', background:i===0?'rgba(200,168,75,0.05)':'transparent' }}
              onMouseEnter={e=>e.currentTarget.style.background='var(--bg-card-hover)'}
              onMouseLeave={e=>e.currentTarget.style.background=i===0?'rgba(200,168,75,0.05)':'transparent'}
            >
              <div style={{ fontSize:'18px', textAlign:'center' }}>{medal(i)}</div>
              <div>
                <div style={{ fontSize:'13px', fontWeight:600, color:'var(--text-primary)' }}>{r.name}</div>
                {r.inProgress>0 && <div style={{ fontSize:'11px', color:'var(--color-info)', marginTop:'1px' }}>{r.inProgress} in progress</div>}
              </div>
              <div style={{ fontFamily:'var(--font-display)', fontSize:'20px', color:'var(--color-success)', letterSpacing:'1px' }}>{r.completed}</div>
              <div style={{ fontSize:'13px', color:'var(--text-secondary)' }}>{r.total}</div>
              <div style={{ fontSize:'13px', color:r.overdue>0?'var(--color-danger)':'var(--text-muted)' }}>{r.overdue||'—'}</div>
              <div style={{ display:'flex', alignItems:'center', gap:'8px' }}>
                <div style={{ flex:1, height:'6px', background:'var(--border)', borderRadius:'3px', overflow:'hidden' }}>
                  <div style={{ height:'100%', borderRadius:'3px', background:r.pct===100?'var(--color-success)':r.pct>=50?'var(--accent)':'var(--color-warning)', width:`${r.pct}%`, transition:'width 400ms ease' }}/>
                </div>
                <span style={{ fontSize:'12px', fontFamily:'var(--font-condensed)', color:'var(--text-muted)', minWidth:'34px' }}>{r.pct}%</span>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
    </div>
  )
}

// ── Badges Tab ────────────────────────────────────────────────────────────────

function BadgesTab({ companyId, employees, employee }) {
  const [badges, setBadges]   = useState([])
  const [empBadges, setEmpBadges] = useState([])
  const [showNew, setShowNew] = useState(false)
  const [loading, setLoading] = useState(true)
  const [form, setForm]       = useState({ name:'', emoji:'🏆', description:'', color:'#c8a84b' })
  const [saving, setSaving]   = useState(false)
  const [assignMode, setAssignMode] = useState(null)
  const [assignEmp, setAssignEmp]   = useState('')
  const empMap = Object.fromEntries(employees.map(e=>[e.id,`${e.first_name} ${e.last_name}`]))
  useEffect(() => { if (companyId) load() }, [companyId])
  async function load() {
    setLoading(true)
    try {
      const [{ data:bd },{ data:eb }] = await Promise.all([
        supabase.from('badge').select('*').eq('company_id',companyId).order('created_at',{ascending:false}),
        supabase.from('employee_badge').select('*').eq('company_id',companyId),
      ])
      setBadges(bd||[]); setEmpBadges(eb||[])
    } catch(e) {
    } finally {
      setLoading(false)
    }
  }
  async function create() {
    if (!form.name.trim()) return
    setSaving(true); await supabase.from('badge').insert({company_id:companyId,...form}); setSaving(false); setShowNew(false); setForm({name:'',emoji:'🏆',description:'',color:'#c8a84b'}); load()
  }
  async function assign(badgeId) {
    if (!assignEmp) return
    await supabase.from('employee_badge').insert({company_id:companyId,badge_id:badgeId,employee_id:assignEmp,awarded_by:employee?.id}); setAssignMode(null); setAssignEmp(''); load()
  }
  const EMOJIS=['🏆','⭐','🥇','🎯','🛡️','💼','🤝','👑','🌟','🔥','💡','✅']
  const inp={background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'8px 11px',fontSize:'13px',color:'var(--text-primary)',outline:'none',width:'100%',fontFamily:'var(--font-body)',transition:'border-color 150ms ease'}
  const lbl={fontSize:'10px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'4px'}
  if (loading) return <div style={{color:'var(--text-muted)',fontSize:'12px',fontFamily:'var(--font-condensed)',letterSpacing:'1px'}}>LOADING...</div>
  return (
    <div>
      <div style={{display:'flex',gap:'10px',marginBottom:'16px',alignItems:'center'}}>
        <button style={{...s.addBtn,height:'38px',fontSize:'12px',padding:'0 14px'}} onClick={()=>setShowNew(p=>!p)}>+ NEW BADGE</button>
      </div>
      {showNew && (
        <div style={{background:'var(--bg-surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-md)',padding:'14px',marginBottom:'14px'}}>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'10px',marginBottom:'10px'}}>
            <div><div style={lbl}>Name *</div><input style={inp} value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))} onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border)'} placeholder="Excellence Award"/></div>
            <div><div style={lbl}>Color</div><div style={{display:'flex',gap:'8px',alignItems:'center'}}><input type="color" value={form.color} onChange={e=>setForm(p=>({...p,color:e.target.value}))} style={{width:'40px',height:'40px',padding:'2px',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',cursor:'pointer',background:'var(--bg-input)'}}/><span style={{fontSize:'12px',color:'var(--text-muted)'}}>{form.color}</span></div></div>
          </div>
          <div style={{marginBottom:'8px'}}><div style={lbl}>Emoji</div><div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>{EMOJIS.map(e=><button key={e} onClick={()=>setForm(p=>({...p,emoji:e}))} style={{width:'32px',height:'32px',fontSize:'16px',border:`2px solid ${form.emoji===e?'var(--accent)':'var(--border)'}`,borderRadius:'var(--radius-sm)',cursor:'pointer',background:form.emoji===e?'var(--accent-bg)':'transparent'}}>{e}</button>)}</div></div>
          <div style={{marginBottom:'10px'}}><div style={lbl}>Description</div><input style={inp} value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))} onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border)'} placeholder="Awarded for exceptional performance..."/></div>
          <div style={{display:'flex',gap:'8px'}}>
            <button style={{...s.saveBtn,height:'36px',fontSize:'11px',padding:'0 14px',opacity:(!form.name.trim()||saving)?0.6:1}} onClick={create} disabled={!form.name.trim()||saving}>{saving?'SAVING...':'CREATE'}</button>
            <button style={{...s.ghostBtn,height:'36px',fontSize:'11px',padding:'0 12px'}} onClick={()=>setShowNew(false)}>CANCEL</button>
          </div>
        </div>
      )}
      {badges.length===0 ? <div style={{textAlign:'center',padding:'32px',color:'var(--text-muted)',fontSize:'13px'}}>No badges created yet.</div>
        : <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(220px,1fr))',gap:'10px'}}>
          {badges.map(b=>{
            const holders = empBadges.filter(eb=>eb.badge_id===b.id)
            return (
              <div key={b.id} style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'14px'}}>
                <div style={{display:'flex',alignItems:'center',gap:'10px',marginBottom:'8px'}}>
                  <span style={{fontSize:'24px'}}>{b.emoji}</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:'13px',fontWeight:600,color:b.color||'var(--accent)'}}>{b.name}</div>
                    {b.description && <div style={{fontSize:'11px',color:'var(--text-muted)',marginTop:'1px'}}>{b.description}</div>}
                  </div>
                </div>
                <div style={{fontSize:'11px',color:'var(--text-muted)',marginBottom:'8px'}}>{holders.length} award{holders.length!==1?'s':''}</div>
                {assignMode===b.id ? (
                  <div style={{display:'flex',gap:'6px'}}>
                    <EmployeeCombobox employees={employees} value={assignEmp} onChange={v=>setAssignEmp(v)} placeholder="Select employee..." aria-label="Employee to assign" style={{flex:1}} inputStyle={{padding:'5px 30px 5px 8px',minHeight:'32px',fontSize:'11px'}}/>
                    <button style={{height:'32px',padding:'0 10px',background:'var(--accent)',color:'var(--text-inverse)',border:'none',borderRadius:'var(--radius-sm)',fontFamily:'var(--font-condensed)',fontSize:'11px',fontWeight:700,cursor:'pointer'}} onClick={()=>assign(b.id)}>AWARD</button>
                    <button style={{height:'32px',padding:'0 8px',background:'transparent',color:'var(--text-muted)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',cursor:'pointer',fontFamily:'var(--font-condensed)',fontSize:'11px'}} onClick={()=>setAssignMode(null)}>✕</button>
                  </div>
                ) : (
                  <button style={{width:'100%',height:'30px',background:'var(--accent-bg)',color:'var(--accent)',border:'1px solid var(--accent-border)',borderRadius:'var(--radius-sm)',fontFamily:'var(--font-condensed)',fontSize:'11px',fontWeight:700,cursor:'pointer'}} onClick={()=>setAssignMode(b.id)}>ASSIGN BADGE</button>
                )}
              </div>
            )
          })}
        </div>
      }
    </div>
  )
}

// ── Certificates Tab ──────────────────────────────────────────────────────────

function CertificatesTab({ companyId, courses, employees, assignments }) {
  const [templateUrl, setTemplateUrl] = useState(() => localStorage.getItem(`pc-cert-template-${companyId}`)||'')
  const [selectedAssignment, setSelectedAssignment] = useState(null)
  const [generating, setGenerating] = useState(false)
  const empMap    = Object.fromEntries(employees.map(e=>[e.id,`${e.first_name} ${e.last_name}`]))
  const courseMap = Object.fromEntries(courses.map(c=>[c.id,c]))
  const completed = assignments.filter(a=>a.status==='completed')

  function saveTemplate() { localStorage.setItem(`pc-cert-template-${companyId}`,templateUrl) }

  async function generateCert(assignment) {
    setGenerating(true)
    const empName  = empMap[assignment.employee_id]||'Officer'
    const course   = courseMap[assignment.training_id]
    const certNum  = `PC-${Date.now().toString(36).toUpperCase()}`
    const date     = new Date(assignment.completion_date||new Date()).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})
    const canvas   = document.createElement('canvas')
    canvas.width = 900; canvas.height = 636
    const ctx    = canvas.getContext('2d')
    if (templateUrl) {
      try {
        const img = new Image(); img.crossOrigin='anonymous'
        await new Promise((res,rej)=>{ img.onload=res; img.onerror=rej; img.src=templateUrl })
        ctx.drawImage(img,0,0,900,636)
      } catch { ctx.fillStyle='#fff'; ctx.fillRect(0,0,900,636) }
    } else { ctx.fillStyle='#fff'; ctx.fillRect(0,0,900,636) }
    ctx.fillStyle='#0d1f35'; ctx.textAlign='center'
    ctx.font='bold 32px Georgia,serif';  ctx.fillText('CERTIFICATE OF COMPLETION',450,180)
    ctx.font='22px Georgia,serif'; ctx.fillStyle='#888'; ctx.fillText('This certifies that',450,240)
    ctx.font='bold 42px Georgia,serif'; ctx.fillStyle='#c8a84b'; ctx.fillText(empName,450,300)
    ctx.font='20px Georgia,serif'; ctx.fillStyle='#888'; ctx.fillText('has successfully completed',450,350)
    ctx.font='bold 26px Georgia,serif'; ctx.fillStyle='#0d1f35'; ctx.fillText(course?.title||'Training Course',450,400)
    ctx.font='16px Georgia,serif'; ctx.fillStyle='#888'; ctx.fillText(date,450,445)
    ctx.font='12px sans-serif'; ctx.fillStyle='#aaa'; ctx.fillText(`Certificate No: ${certNum}`,450,520)
    const link = document.createElement('a'); link.href=canvas.toDataURL('image/png'); link.download=`cert-${empName.replace(/\s+/g,'-')}-${certNum}.png`; link.click()
    await supabase.from('training_certificate').upsert({ company_id:companyId, employee_id:assignment.employee_id, course_id:assignment.training_id, cert_number:certNum, issued_at:new Date().toISOString(), template_url:templateUrl||null },{ onConflict:'employee_id,course_id' })
    setGenerating(false)
  }

  const inp={background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',padding:'9px 12px',fontSize:'13px',color:'var(--text-primary)',outline:'none',width:'100%',fontFamily:'var(--font-body)',transition:'border-color 150ms ease'}

  return (
    <div>
      <div style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',padding:'18px',marginBottom:'16px'}}>
        <div style={{fontSize:'11px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'10px'}}>Certificate Template (optional)</div>
        <div style={{display:'flex',gap:'8px',marginBottom:'8px'}}>
          <input style={inp} value={templateUrl} onChange={e=>setTemplateUrl(e.target.value)} onFocus={e=>e.target.style.borderColor='var(--border-focus)'} onBlur={e=>e.target.style.borderColor='var(--border)'} placeholder="https://example.com/template.png (900×636 recommended)"/>
          <button style={{...s.ghostBtn,height:'44px',padding:'0 14px',fontSize:'12px',whiteSpace:'nowrap'}} onClick={saveTemplate}>SAVE URL</button>
        </div>
        <div style={{fontSize:'11px',color:'var(--text-muted)'}}>Without a template, a clean white certificate is generated. Employee name, course, date, and certificate number are overlaid automatically.</div>
      </div>
      <div style={{fontSize:'11px',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'1px',fontFamily:'var(--font-condensed)',marginBottom:'10px'}}>{completed.length} completed training{completed.length!==1?'s':''}</div>
      {completed.length===0 ? <div style={{textAlign:'center',padding:'32px',color:'var(--text-muted)',fontSize:'13px'}}>No completed assignments yet.</div>
        : <div style={{background:'var(--bg-card)',border:'1px solid var(--border-subtle)',borderRadius:'var(--radius-md)',overflow:'hidden'}}>
          {completed.map((a,i)=>{
            const course = courseMap[a.training_id]
            return (
              <div key={a.id} style={{display:'flex',alignItems:'center',gap:'14px',padding:'12px 18px',borderBottom:i<completed.length-1?'1px solid var(--border)':'none'}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:'13px',fontWeight:600,color:'var(--text-primary)'}}>{empMap[a.employee_id]||'—'}</div>
                  <div style={{fontSize:'11px',color:'var(--text-muted)',marginTop:'1px'}}>{course?.title||'—'} · Completed {a.completion_date?new Date(a.completion_date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—'}</div>
                </div>
                <button style={{display:'inline-flex',alignItems:'center',gap:'6px',background:'var(--color-success-bg)',color:'var(--color-success)',border:'1px solid rgba(58,170,106,0.3)',borderRadius:'var(--radius-sm)',padding:'0 12px',height:'32px',fontFamily:'var(--font-condensed)',fontSize:'11px',fontWeight:700,cursor:'pointer',opacity:generating?0.6:1}} onClick={()=>generateCert(a)} disabled={generating}>
                  <Icon name="award" size={12}/>{generating?'GENERATING...':'DOWNLOAD CERT'}
                </button>
              </div>
            )
          })}
        </div>
      }
    </div>
  )
}


// ── AI Suggestions Tab ────────────────────────────────────────────────────────

function AISuggestionsTab({ companyId, assignments, courses }) {
  const [suggestions, setSuggestions] = useState([])
  const [loading, setLoading]         = useState(false)
  const [error, setError]             = useState(null)
  const [generated, setGenerated]     = useState(false)

  const completedPct = assignments.length
    ? Math.round((assignments.filter(a=>a.status==='completed').length / assignments.length) * 100)
    : 0
  const overdue = assignments.filter(a=>a.status==='overdue').length

  async function generate() {
    setLoading(true); setError(null); setSuggestions([])
    try {
      const prompt = `You are a security workforce training advisor. Suggest 4 training courses for a security company with: ${assignments.length} total assignments, ${completedPct}% completion rate, ${overdue} overdue, active courses: ${courses.filter(c=>c.status==='active').map(c=>c.title).join(', ')||'none'}. Return ONLY a JSON array: [{"title":"...","reason":"...","priority":"High|Medium|Low"}]`
      const { data, error: fnErr } = await supabase.functions.invoke('ai-assistant', {
        body: { messages: [{ role:'user', content: prompt }], model:'claude-sonnet-4-6' }
      })
      if (fnErr) throw new Error(fnErr.message || 'Edge function error')
      const text = data?.content?.[0]?.text || data?.text || ''
      const match = text.match(/\[[\s\S]*?\]/)
      if (!match) throw new Error('Unexpected response format')
      setSuggestions(JSON.parse(match[0]))
      setGenerated(true)
    } catch(e) {
      setError(`${e.message} — deploy the ai-assistant Supabase edge function to enable this.`)
    }
    setLoading(false)
  }

  const pColors = { High:'var(--color-danger)', Medium:'var(--color-warning)', Low:'var(--color-info)' }

  return (
    <div style={{ padding:'0 0 24px' }}>
      <div style={{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'20px', marginBottom:'16px' }}>
        <div style={{ fontFamily:'var(--font-condensed)', fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1.5px', marginBottom:'12px' }}>Training Data Summary</div>
        <div style={{ display:'flex', gap:'20px', flexWrap:'wrap', marginBottom:'16px' }}>
          {[
            { label:'Total Assigned', value:assignments.length },
            { label:'Completion Rate', value:`${completedPct}%`, color:completedPct>=70?'var(--color-success)':'var(--color-warning)' },
            { label:'Overdue', value:overdue, color:overdue>0?'var(--color-danger)':'var(--text-secondary)' },
            { label:'Active Courses', value:courses.filter(c=>c.status==='active').length },
          ].map(c => (
            <div key={c.label}>
              <div style={{ fontSize:'10px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'4px' }}>{c.label}</div>
              <div style={{ fontFamily:'var(--font-display)', fontSize:'22px', color:c.color||'var(--text-primary)' }}>{c.value}</div>
            </div>
          ))}
        </div>
        <button onClick={generate} disabled={loading}
          style={{ display:'inline-flex', alignItems:'center', gap:'8px', background:'var(--accent)', color:'var(--text-inverse)', border:'none', borderRadius:'var(--radius-sm)', padding:'0 20px', height:'42px', fontFamily:'var(--font-condensed)', fontSize:'13px', fontWeight:700, letterSpacing:'1px', cursor:'pointer', opacity:loading?0.6:1 }}>
          <Icon name="zap" size={15}/>{loading?'GENERATING...':'GENERATE AI SUGGESTIONS'}
        </button>
        {error && <div style={{ marginTop:'10px', fontSize:'12px', color:'var(--color-danger)', padding:'8px 12px', background:'var(--color-danger-bg)', borderRadius:'var(--radius-sm)', border:'1px solid rgba(192,57,43,0.3)' }}>{error}</div>}
      </div>
      {generated && suggestions.length > 0 && (
        <div style={{ display:'flex', flexDirection:'column', gap:'10px' }}>
          {suggestions.map((sg, i) => (
            <div key={i} style={{ background:'var(--bg-card)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-md)', padding:'18px 20px' }}>
              <div style={{ display:'flex', alignItems:'flex-start', gap:'12px', flexWrap:'wrap' }}>
                <div style={{ flex:1 }}>
                  <div style={{ fontFamily:'var(--font-display)', fontSize:'16px', letterSpacing:'1px', color:'var(--text-primary)', marginBottom:'6px' }}>{sg.title}</div>
                  <div style={{ fontSize:'13px', color:'var(--text-secondary)', lineHeight:1.6 }}>{sg.reason}</div>
                </div>
                <span style={{ fontSize:'11px', fontWeight:700, padding:'3px 10px', borderRadius:'10px', background:`${pColors[sg.priority]||'var(--color-info)'}22`, color:pColors[sg.priority]||'var(--color-info)', fontFamily:'var(--font-condensed)', flexShrink:0 }}>
                  {(sg.priority||'Medium').toUpperCase()} PRIORITY
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
