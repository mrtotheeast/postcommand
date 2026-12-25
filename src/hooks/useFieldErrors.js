// Field-level errors for one form (pairs with components/ui/FormField).
//
//   const fe = useFieldErrors()
//   <FormField label="Title" required {...fe.field('title')}>...</FormField>
//   if (!fe.check({ title: requireText(form.title, 'Enter a title.') })) return
//
// check(map): map is { field: message-or-null } in the order the fields appear
// on screen. Shows the messages, scrolls to and focuses the first bad field,
// and returns true only when every field passed. Each form gets its own scope
// id, so two open forms with the same field names never clash.
import { useCallback, useId, useState } from 'react'
import { collectErrors, focusFirstError, fieldKey } from '../lib/formErrors'

// Focus now if the field is on screen; otherwise try again once the form has
// re-rendered (e.g. after switching a multi-step form back to the right step).
function focusSoon(key) {
  if (focusFirstError(null, key)) return
  if (typeof setTimeout === 'function') setTimeout(() => focusFirstError(null, key), 60)
}

export function useFieldErrors() {
  const scope = useId()
  const [errors, setErrors] = useState({})

  const clear = useCallback(name => {
    setErrors(prev => {
      if (!prev[name]) return prev
      const next = { ...prev }
      delete next[name]
      return next
    })
  }, [])

  const check = useCallback(map => {
    const found = collectErrors(map)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) focusSoon(fieldKey(scope, first))
    return !first
  }, [scope])

  // A server-side problem that belongs to one field (e.g. a duplicate email).
  const setError = useCallback((name, message) => {
    setErrors(prev => ({ ...prev, [name]: message }))
    focusSoon(fieldKey(scope, name))
  }, [scope])

  const reset = useCallback(() => setErrors({}), [])
  const field = name => ({ name, scope, error: errors[name] || null, onClear: clear })

  // First field with an error, in the order they were checked.
  const first = Object.keys(errors)[0] || null

  return { errors, first, check, field, clear, setError, reset, hasErrors: first != null }
}
