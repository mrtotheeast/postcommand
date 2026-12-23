import { useId, useMemo, useRef, useState } from 'react'
import Icon from './Icon'
import { employeeLabel, employeeDescription, employeeSearchText, siteDescription, siteSearchText } from './pickerText'

// Searchable single-select (ARIA combobox + listbox).
// Typing filters the list (case-insensitive; every word must appear somewhere in
// the item's search text). Arrow keys move, Enter picks, Escape closes, the x
// button clears. value is the selected item's key ('' when nothing is chosen).
export default function Combobox({
  items = [],
  value = '',
  onChange,
  getKey = item => item.id,
  getLabel = item => item.name ?? '',
  getDescription = null,
  getSearchText = null,
  placeholder = 'Type to search...',
  noMatchesText = 'No matches',
  clearable = true,
  disabled = false,
  maxResults = 50,
  id,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  'aria-describedby': ariaDescribedBy,
  style,
  inputStyle,
}) {
  const autoId = useId()
  const inputId = id || `combo-${autoId}`
  const listId = `${inputId}-list`
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)

  const selected = useMemo(() => items.find(i => String(getKey(i)) === String(value)) || null, [items, value, getKey])

  const matches = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    const list = terms.length === 0 ? items : items.filter(item => {
      const hay = (getSearchText ? getSearchText(item) : getLabel(item)).toLowerCase()
      return terms.every(t => hay.includes(t))
    })
    return list.slice(0, maxResults)
  }, [items, query, getSearchText, getLabel, maxResults])

  function choose(item) {
    onChange?.(item ? String(getKey(item)) : '')
    setQuery(''); setOpen(false); setActive(0)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      setActive(a => Math.min(a + 1, Math.max(matches.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(a => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && matches[active]) { e.preventDefault(); choose(matches[active]) }
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); setOpen(false); setQuery('') }
    } else if (e.key === 'Tab') {
      setOpen(false); setQuery('')
    }
  }

  const mobile = typeof window !== 'undefined' && window.innerWidth < 640
  const shown = open ? query : (selected ? getLabel(selected) : '')
  const activeId = open && matches[active] ? `${listId}-${active}` : undefined

  return (
    <div style={{ position:'relative', ...style }}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-required={ariaRequired || undefined}
        aria-describedby={ariaDescribedBy}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        disabled={disabled}
        value={shown}
        placeholder={selected && !open ? '' : placeholder}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0) }}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0) }}
        onBlur={() => { setOpen(false); setQuery('') }}
        onKeyDown={onKeyDown}
        style={{
          width:'100%', boxSizing:'border-box', padding:'10px 36px 10px 12px',
          background:'var(--bg-input)', border:'1px solid var(--border)', borderRadius:'var(--radius-sm)',
          color:'var(--text-primary)', fontSize: mobile ? '16px' : '13px', outline:'none', fontFamily:'var(--font-body)',
          minHeight:'40px', ...inputStyle,
          ...(ariaInvalid ? { borderColor:'var(--color-danger)', boxShadow:'0 0 0 1px var(--color-danger)' } : {}),
        }}
      />
      {clearable && selected && !disabled && (
        <button
          type="button"
          aria-label="Clear selection"
          onMouseDown={e => e.preventDefault()}
          onClick={() => { choose(null); inputRef.current?.focus() }}
          style={{ position:'absolute', right:'4px', top:'50%', transform:'translateY(-50%)', minWidth:'32px', minHeight:'32px', display:'flex', alignItems:'center', justifyContent:'center', background:'transparent', border:'none', color:'var(--text-muted)', cursor:'pointer' }}
        >
          <Icon name="x" size={14} />
        </button>
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          style={{ position:'absolute', zIndex:1000, left:0, right:0, top:'calc(100% + 4px)', maxHeight:'260px', overflowY:'auto', margin:0, padding:'4px 0', listStyle:'none', background:'var(--bg-surface)', border:'1px solid var(--border-subtle)', borderRadius:'var(--radius-sm)', boxShadow:'var(--shadow-modal)' }}
        >
          {matches.length === 0 && (
            <li role="option" aria-disabled="true" aria-selected="false" style={{ padding:'10px 12px', fontSize:'13px', color:'var(--text-muted)' }}>{noMatchesText}</li>
          )}
          {matches.map((item, i) => {
            const key = String(getKey(item))
            const isActive = i === active
            const isSelected = key === String(value)
            const desc = getDescription ? getDescription(item) : null
            return (
              <li
                key={key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={isSelected}
                onMouseDown={e => e.preventDefault()}
                onClick={() => choose(item)}
                onMouseEnter={() => setActive(i)}
                style={{ padding: mobile ? '12px' : '8px 12px', cursor:'pointer', background: isActive ? 'var(--accent-bg)' : 'transparent', color: isSelected ? 'var(--accent)' : 'var(--text-primary)', fontSize:'13px' }}
              >
                <div style={{ fontWeight: isSelected ? 700 : 500 }}>{getLabel(item)}</div>
                {desc && <div style={{ fontSize:'11px', color:'var(--text-muted)', marginTop:'1px' }}>{desc}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// Employee picker: searches first name, last name, employee id, email and position.
export function EmployeeCombobox({ employees, placeholder = 'Search employees...', ...rest }) {
  return (
    <Combobox
      items={employees}
      getLabel={employeeLabel}
      getDescription={employeeDescription}
      getSearchText={employeeSearchText}
      placeholder={placeholder}
      noMatchesText="No matching employees"
      {...rest}
    />
  )
}

// Site picker: searches name and address.
export function SiteCombobox({ sites, placeholder = 'Search sites...', ...rest }) {
  return (
    <Combobox
      items={sites}
      getLabel={s => s?.name || ''}
      getDescription={siteDescription}
      getSearchText={siteSearchText}
      placeholder={placeholder}
      noMatchesText="No matching sites"
      {...rest}
    />
  )
}
