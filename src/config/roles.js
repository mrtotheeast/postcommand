// ── Core role constants ────────────────────────────────────────────────────────

export const ROLES = { SUPER_ADMIN:'super_admin', CHIEF:'chief', LIEUTENANT:'lieutenant', SERGEANT:'sergeant', CORPORAL:'corporal', OFFICER:'officer', HR:'hr', ACCOUNTING:'accounting', OFFICE_STAFF:'office_staff', CLIENT:'client' }

// Numeric access levels — drives all permission gates (keep existing scale for compatibility)
export const ROLE_LEVELS = { super_admin:6, chief:5, lieutenant:4, sergeant:3, corporal:2, officer:1, hr:1, accounting:1, office_staff:1, client:0 }

// Human-readable role labels
export const ROLE_LABELS = { super_admin:'Chief App Admin', chief:'Chief', lieutenant:'Lieutenant', sergeant:'Sergeant', corporal:'Corporal', officer:'Officer', hr:'HR', accounting:'Accounting', office_staff:'Office Staff', client:'Client' }

// Display title styles — read from company.role_style
export const ROLE_TITLES = {
  military: {
    6: 'Super Admin',
    5: 'Chief',
    4: 'Lieutenant',
    3: 'Sergeant',
    2: 'Corporal',
    1: 'Officer',
    0: 'Client',
  },
  standard: {
    6: 'Admin',
    5: 'CEO',
    4: 'Manager',
    3: 'Supervisor',
    2: 'OIC',
    1: 'Officer',
    0: 'Client',
  },
}

// Per-style labels for roles that are not on the rank ladder.
export const ROLE_STYLE_LABELS = {
  standard: { accounting: 'Accountant' },
}

// Custom ranks seeded when a company has none set. Levels stay below super_admin (6).
export const MAX_CUSTOM_RANK_LEVEL = 5.9
export const DEFAULT_CUSTOM_RANKS = {
  military: [ { title:'Captain', level:4.4, slug:'captain' }, { title:'Major', level:4.7, slug:'major' } ],
  standard: [ { title:'Lead',    level:2.5, slug:'lead' },    { title:'CFO',   level:5,   slug:'cfo' } ],
}

const RANK_LADDER = new Set(['officer','corporal','sergeant','lieutenant','chief','super_admin'])

// Display label for a built-in role under a company's role style.
export function roleDisplayLabel(role, style = 'military') {
  const override = ROLE_STYLE_LABELS[style]?.[role]
  if (override) return override
  if (RANK_LADDER.has(role)) return ROLE_TITLES[style]?.[ROLE_LEVELS[role]] ?? ROLE_LABELS[role] ?? role
  return ROLE_LABELS[role] ?? role
}

// ── Helper functions ───────────────────────────────────────────────────────────

export function getRoleLevel(role) { return ROLE_LEVELS[role] ?? 1 }

// meetsLevel: accepts both string role names and numeric minLevel
export function meetsLevel(role, minLevel) {
  if (typeof minLevel === 'string') minLevel = ROLE_LEVELS[minLevel] ?? 1
  return getRoleLevel(role) >= minLevel
}

// True when `myRole` strictly outranks `theirRole`. The database only allows shift
// writes for an assignee the writer outranks; the UI uses this to filter pickers.
export function outranks(myRole, theirRole) {
  return (ROLE_LEVELS[myRole] ?? 0) > (ROLE_LEVELS[theirRole] ?? 0)
}

// Backward-compatible alias — all existing atLeast(role, 'role') calls keep working
export function atLeast(role, minRole) {
  const min = typeof minRole === 'string' ? (ROLE_LEVELS[minRole] ?? 1) : minRole
  return (ROLE_LEVELS[role] ?? 0) >= min
}

// Returns every role string (built-in + custom) whose level is >= the given minRole's level.
// Used to build target_roles arrays for push notifications so custom ranks at qualifying
// levels receive the same notifications as their built-in equivalents.
// Edge cases: minRole not in ROLE_LEVELS → Infinity (nobody qualifies, returns []).
// Custom rank level above all built-ins (e.g. level 8) → included whenever 8 >= minLevel.
export function rolesAtOrAbove(minRole, customRanks = []) {
  const minLevel = ROLE_LEVELS[minRole] ?? Infinity
  const builtins = Object.entries(ROLE_LEVELS)
    .filter(([, v]) => v >= minLevel)
    .map(([k]) => k)
  const customs = (customRanks || [])
    .filter(r => r.slug && typeof r.level === 'number' && r.level >= minLevel)
    .map(r => r.slug)
  return [...new Set([...builtins, ...customs])]
}

// Chief and super_admin are always pinned as the last entries regardless of numeric level,
// so custom ranks above chief (e.g. level 8) still appear before chief in the list.
const ROLE_PIN = { super_admin: 1e10, chief: 1e9 }

// Builds sorted role option list for assignment dropdowns.
// Military built-ins respect role_style; non-military built-ins keep their fixed label;
// custom ranks use rank.title. Chief always last among built-ins; super_admin after that.
export function buildRoleOptions(company) {
  const roleStyle = company?.role_style || 'military'
  const customRanks = company?.custom_ranks || []
  const MILITARY = new Set(['officer','corporal','sergeant','lieutenant','chief'])
  const builtins = ['officer','corporal','sergeant','lieutenant','chief','hr','accounting','office_staff']
  const builtinOpts = builtins.map(r => ({
    value: r,
    label: MILITARY.has(r) ? (ROLE_TITLES[roleStyle]?.[ROLE_LEVELS[r]] ?? ROLE_LABELS[r] ?? r) : roleDisplayLabel(r, roleStyle),
    level: ROLE_LEVELS[r] ?? 1,
  }))
  const customOpts = (customRanks || [])
    .filter(r => r.slug && r.title)
    .map(r => ({ value: r.slug, label: r.title, level: r.level }))
  return [...builtinOpts, ...customOpts].sort((a, b) => (ROLE_PIN[a.value] ?? a.level) - (ROLE_PIN[b.value] ?? b.level))
}

// Get display title for a role given company style and optional overrides
export function getRoleTitle(role, style = 'military', customTitles = {}) {
  const level = getRoleLevel(role)
  return customTitles[role] || customTitles[level] || ROLE_TITLES[style]?.[level] || ROLE_LABELS[role] || role
}

// Check if user has a specific named permission (falls back to role level)
export function hasPermission(profile, permissionKey) {
  if (!profile) return false
  if (getRoleLevel(profile.role) >= 5) return true  // super_admin has everything
  if (getRoleLevel(profile.role) >= 4 && profile.role !== 'client') return true  // chief has everything
  return profile.custom_permissions?.[permissionKey] === true
}

// ── Permission keys for per-person overrides ──────────────────────────────────

export const PERMISSION_KEYS = {
  'can_view_reports':       { label:'View Reports',        minGrantLevel:4 },
  'can_approve_timesheets': { label:'Approve Timesheets',  minGrantLevel:4 },
  'can_manage_schedules':   { label:'Manage Schedules',    minGrantLevel:3 },
  'can_view_personnel':     { label:'View Personnel',      minGrantLevel:3 },
  'can_edit_personnel':     { label:'Edit Personnel',      minGrantLevel:4 },
  'can_view_incidents':     { label:'View All Incidents',  minGrantLevel:3 },
  'can_manage_billing':     { label:'Manage Billing',      minGrantLevel:4 },
  'can_manage_sites':       { label:'Manage Sites',        minGrantLevel:3 },
  'can_export_data':        { label:'Export Data',         minGrantLevel:3 },
  'can_send_invites':       { label:'Send Invites',        minGrantLevel:3 },
  'can_view_audit_log':     { label:'View Audit Log',      minGrantLevel:4 },
  'can_run_payroll':        { label:'Run Payroll',         minGrantLevel:4 },
}

// ── Feature access map ────────────────────────────────────────────────────────

export const FEATURE_ACCESS = {
  dashboard:        { minLevel:1, description:'View your personal dashboard' },
  schedule_view:    { minLevel:1, description:'View your assigned schedule' },
  clock_in:         { minLevel:1, description:'Clock in and out of shifts' },
  incidents_file:   { minLevel:1, description:'File incident reports' },
  sos:              { minLevel:1, description:'Trigger SOS emergency alert' },
  patrol:           { minLevel:1, description:'Log patrol checkpoints' },
  messaging:        { minLevel:1, description:'Send and receive messages' },
  pto_request:      { minLevel:1, description:'Submit PTO requests' },
  uniforms_request: { minLevel:1, description:'Submit uniform requests' },
  training_view:    { minLevel:1, description:'View and complete training courses' },
  incidents_review: { minLevel:2, description:'Review and approve incident reports' },
  timesheet_view:   { minLevel:2, description:'View team timesheets' },
  schedule_manage:  { minLevel:3, description:'Create and manage schedules' },
  timesheets:       { minLevel:3, description:'Approve timesheets and close pay periods' },
  personnel_view:   { minLevel:3, description:'View employee profiles and credentials' },
  reports:          { minLevel:3, description:'Access reports and analytics' },
  live_map:         { minLevel:1, description:'View on-duty officer locations' },
  personnel_edit:   { minLevel:4, description:'Edit employee records and status' },
  personnel_invite: { minLevel:4, description:'Invite employees to the app' },
  hr_management:    { minLevel:4, description:'Manage HR documents and onboarding' },
  billing:          { minLevel:4, description:'Manage billing and subscription' },
  settings:         { minLevel:4, description:'Manage company settings' },
  audit_log:        { minLevel:4, description:'View system audit log' },
  payroll:          { minLevel:4, description:'Run payroll via ADP Workforce Now' },
  super_admin:      { minLevel:6, description:'Platform-wide administration' },
}

// ── Service contracts ──────────────────────────────────────────────────────────
// Mirror the database helpers can_manage_contracts() / is_contract_admin().
// RLS is the real boundary; these only decide what the UI shows.
export const CONTRACT_ROLES       = ['super_admin','chief','accounting']
export const CONTRACT_ADMIN_ROLES = ['super_admin','chief']   // may permanently delete

// ── Navigation ─────────────────────────────────────────────────────────────────

// Limited accounts (employee_access_state = 'limited', e.g. suspended or archived)
// may only open these pages; the database returns nothing else to them.
export const LIMITED_ACCESS_PATHS = ['/my-record', '/training']

export const NAV_ITEMS = [
  { section:'Operations', items:[
    { id:'dashboard', label:'Dashboard', path:'/dashboard', icon:'grid', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff','client'] },
    { id:'my-record', label:'My Record', path:'/my-record', icon:'user', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
    { id:'training', label:'Training', path:'/training', icon:'book-open', badge:true, roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','office_staff'] },
    { id:'personnel', label:'Personnel', path:'/personnel', icon:'user', roles:['super_admin','chief','lieutenant','sergeant','hr','office_staff'] },
    { id:'scheduling', label:'Schedule', path:'/scheduling', icon:'calendar', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','office_staff'] },
    { id:'open-shifts', label:'Open Shifts', path:'/open-shifts', icon:'briefcase', roles:['super_admin','chief','lieutenant','sergeant','corporal'] },
    { id:'timesheets', label:'Timesheets', path:'/timesheets', icon:'clock', badge:true, roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting'] },
    { id:'time-off', label:'Time Off', path:'/time-off', icon:'umbrella', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
    { id:'availability', label:'Availability', path:'/availability', icon:'calendar-check', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
    { id:'incidents', label:'Incident Reports', path:'/incidents', icon:'alert-triangle', badge:true, roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr'] },
    { id:'dar',       label:'Activity Reports', path:'/dar',       icon:'file-text', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','client'] },
    { id:'inbox',     label:'Inbox',            path:'/inbox',     icon:'mail',      roles:['client'] },
  ]},
  { section:'Field', items:[
    { id:'map', label:'Live Map', path:'/map', icon:'map-pin', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
    { id:'patrol', label:'Patrol Logs', path:'/patrol', icon:'shield', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer'] },
    { id:'clockin', label:'Clock In / Out', path:'/clockin', icon:'log-in', roles:['sergeant','corporal','officer','office_staff'] },
    { id:'sos', label:'SOS', path:'/sos', icon:'alert-triangle', badge:true, roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','office_staff'] },
  ]},
  { section:'Admin', items:[
    { id:'sites', label:'Site Management', path:'/sites', icon:'map', roles:['super_admin','chief','lieutenant','office_staff'] },
    { id:'hr', label:'HR & Documents', path:'/hr', icon:'folder', roles:['super_admin','chief','lieutenant','hr','office_staff'] },
    { id:'invoices', label:'Invoices', path:'/invoices', permission:'invoices.view', icon:'file-text', roles:['super_admin','chief','accounting'] },
    { id:'contracts', label:'Contracts', path:'/contracts', permission:'contracts.view', icon:'file-check', roles:['super_admin','chief','accounting'] },
    { id:'payroll', label:'Payroll',  path:'/payroll', permission:'payroll.view',  icon:'dollar-sign', roles:['super_admin','chief','lieutenant','accounting'] },
    { id:'uniforms', label:'Uniforms', path:'/uniforms', icon:'tag', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','office_staff'] },
    { id:'reports',  label:'Reports',  path:'/reports', permission:'reports.view',  icon:'bar-chart-2', roles:['super_admin','chief','lieutenant','hr','accounting'] },
    { id:'messaging', label:'Messaging', path:'/messaging', icon:'message-circle', badge:true, roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
    { id:'archived', label:'Archived',  path:'/archived', icon:'archive',     roles:['super_admin','chief'] },
    { id:'billing',  label:'Billing',  path:'/billing',  icon:'credit-card', roles:['super_admin'], hideOnNative:true },
    { id:'admin',    label:'Platform',  path:'/admin',    icon:'globe',       roles:['super_admin'] },
    { id:'audit',    label:'Audit Log', path:'/audit',    icon:'list',        roles:['super_admin','chief'] },
    { id:'reviews',  label:'Reviews',  path:'/reviews',  icon:'star',    roles:['super_admin','chief','lieutenant'] },
    { id:'clients',  label:'Clients',  path:'/clients', permission:'clients.view',  icon:'users',   roles:['super_admin','chief'] },
    { id:'settings', label:'Settings', path:'/settings', icon:'settings', roles:['super_admin','chief'] },
    { id:'help',     label:'Help',     path:'/help',     icon:'help-circle', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
  ]},
]

// Optional `permission` on a nav item or tile: also hidden unless has_permission(key)
// returns true for the signed-in user (see usePermission). `roles` still applies first.
export const NAV_PERMISSION_KEYS = ['invoices.view','contracts.view','payroll.view','reports.view','clients.view']

export const DASHBOARD_TILES = [
  { id:'personnel', label:'Personnel Directory', desc:'Staff, roles, and site assignments', path:'/personnel', icon:'users', color:'blue', roles:['super_admin','chief','lieutenant','sergeant','hr','office_staff'] },
  { id:'scheduling', label:'Schedule', desc:'View, draft, and approve schedules', path:'/scheduling', icon:'calendar', color:'gold', badgeKey:'pending_schedules', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','office_staff'] },
  { id:'incidents', label:'Incident Reports', desc:'Submit and review field reports', path:'/incidents', icon:'file-check', color:'red', badgeKey:'open_incidents', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr'] },
  { id:'map', label:'Live Map', desc:'Officers on duty across all sites', path:'/map', icon:'map-pin', color:'green', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
  { id:'timesheets', label:'Timesheets', desc:'Review, approve, and export', path:'/timesheets', icon:'clock', color:'teal', badgeKey:'pending_timesheets', roles:['super_admin','chief','lieutenant','sergeant','hr','accounting'] },
  { id:'messaging', label:'Messaging', desc:'Internal chat and client messages', path:'/messaging', icon:'message-circle', color:'purple', badgeKey:'unread_messages', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','hr','accounting','office_staff'] },
  { id:'clockin', label:'Clock In / Out', desc:'Start or end your shift', path:'/clockin', icon:'log-in', color:'green', roles:['sergeant','corporal','officer','office_staff'] },
  { id:'patrol', label:'Patrol Logs', desc:'Checkpoints and patrol activity', path:'/patrol', icon:'activity', color:'blue', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer'] },
  { id:'hr', label:'HR & Documents', desc:'Employee lifecycle and documents', path:'/hr', icon:'star', color:'gold', roles:['super_admin','chief','lieutenant','hr','office_staff'] },
  { id:'invoices', label:'Invoices', desc:'Generate, send, and manage billing', path:'/invoices', permission:'invoices.view', icon:'credit-card', color:'teal', badgeKey:'pending_invoices', roles:['super_admin','chief','accounting'] },
  { id:'uniforms', label:'Uniform Requests', desc:'Request and track uniform orders', path:'/uniforms', icon:'shield', color:'blue', badgeKey:'pending_uniforms', roles:['super_admin','chief','lieutenant','sergeant','corporal','officer','office_staff'] },
  { id:'settings', label:'Role Management', desc:'Permissions, elevations, overrides', path:'/settings?tab=team', icon:'settings', color:'purple', roles:['super_admin','chief'] },
]
