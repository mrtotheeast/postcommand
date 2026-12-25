// Shared form field: label (red * when required), the control, and a short
// error message under it. With an error the control gets a red border and
// aria-invalid. Typing in the control clears its error.
//
// Usage:
//   const fe = useFieldErrors()            // from hooks/useFieldErrors
//   <FormField label="Title" required {...fe.field('title')}><input .../></FormField>
//   function save() { if (!fe.check({ title: requireText(form.title, 'Enter a title.') })) return ... }
import { Children, cloneElement, isValidElement, useId } from 'react'
import { fieldKey } from '../../lib/formErrors'

const DEFAULT_LABEL = { display:'block', fontSize:'11px', color:'var(--text-muted)', textTransform:'uppercase', letterSpacing:'1px', fontFamily:'var(--font-condensed)', marginBottom:'4px' }
const ERROR_BORDER = 'var(--color-danger)'
const NATIVE = new Set(['input', 'select', 'textarea'])

// The red asterisk, for labels that cannot go through FormField.
export function RequiredMark() {
  return <span aria-hidden="true" style={{ color:'var(--color-danger)', marginLeft:'3px' }}>*</span>
}

export function FormField({ label, required = false, error = null, hint = null, name, scope = '', onClear, children, style, labelStyle }) {
  const autoId = useId()
  const child = Children.only(children)
  const id = (isValidElement(child) && child.props.id) || `f${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const errId = `${id}-error`
  // Native inputs get the red border here. Components (e.g. Combobox) get the
  // aria props and draw their own. Layout elements (a div holding several
  // controls) are left as they are; only the label and message are added.
  const native = isValidElement(child) && NATIVE.has(child.type)
  const component = isValidElement(child) && typeof child.type !== 'string'
  const linked = native || component

  const control = linked ? cloneElement(child, {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-required': required ? true : undefined,
    'aria-describedby': error ? errId : child.props['aria-describedby'],
    ...(native ? { style: error ? { ...(child.props.style || {}), borderColor: ERROR_BORDER, boxShadow: '0 0 0 1px var(--color-danger)' } : child.props.style } : {}),
    onChange: (...args) => {
      if (error && onClear) onClear(name)
      return child.props.onChange?.(...args)
    },
    // Many forms recolor the border by hand on focus and blur. Keep it red
    // while the field still has an error.
    onFocus: (e, ...rest) => {
      const r = child.props.onFocus?.(e, ...rest)
      if (error && e?.target?.style) e.target.style.borderColor = ERROR_BORDER
      return r
    },
    onBlur: (e, ...rest) => {
      const r = child.props.onBlur?.(e, ...rest)
      if (error && e?.target?.style) e.target.style.borderColor = ERROR_BORDER
      return r
    },
  }) : child

  return (
    <div data-field-wrap={fieldKey(scope, name)} style={{ marginBottom:'12px', ...style }}>
      {label != null && (
        <label htmlFor={linked ? id : undefined} style={labelStyle ? { display:'block', ...labelStyle } : DEFAULT_LABEL}>
          {label}
          {required && <RequiredMark />}
        </label>
      )}
      {control}
      {error
        ? <div id={errId} role="alert" style={{ marginTop:'4px', fontSize:'12px', color:'var(--color-danger)', lineHeight:1.4 }}>{error}</div>
        : hint && <div style={{ marginTop:'4px', fontSize:'11px', color:'var(--text-muted)' }}>{hint}</div>}
    </div>
  )
}

export default FormField
