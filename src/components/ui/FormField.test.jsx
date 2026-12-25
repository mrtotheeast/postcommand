import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { FormField, RequiredMark } from './FormField'
import Combobox from './Combobox'

const html = el => renderToStaticMarkup(el)

describe('FormField', () => {
  it('shows the label with a red asterisk when required', () => {
    const out = html(<FormField label="Name" required name="name"><input id="n" /></FormField>)
    expect(out).toContain('<label for="n"')
    expect(out).toContain('Name<span aria-hidden="true" style="color:var(--color-danger);margin-left:3px">*</span>')
    expect(out).toContain('aria-required="true"')
    expect(out).not.toContain('role="alert"')
  })

  it('has no asterisk when not required', () => {
    const out = html(<FormField label="Notes" name="notes"><input /></FormField>)
    expect(out).not.toContain('*</span>')
    expect(out).not.toContain('aria-required')
  })

  it('with an error: red border, message under the field, linked by aria-describedby', () => {
    const out = html(<FormField label="Name" required name="name" error="Enter a name."><input id="n" style={{ border: '1px solid gray' }} /></FormField>)
    expect(out).toContain('aria-invalid="true"')
    expect(out).toContain('aria-describedby="n-error"')
    expect(out).toContain('<div id="n-error" role="alert"')
    expect(out).toContain('>Enter a name.</div>')
    expect(out).toMatch(/<input[^>]*border-color:var\(--color-danger\)/)
    expect(out).toMatch(/<input[^>]*box-shadow:0 0 0 1px var\(--color-danger\)/)
  })

  it('shows the hint only when there is no error', () => {
    expect(html(<FormField name="e" hint="We send an invite."><input /></FormField>)).toContain('We send an invite.')
    expect(html(<FormField name="e" hint="We send an invite." error="Bad."><input /></FormField>)).not.toContain('We send an invite.')
  })

  it('marks its wrapper with the scoped field key used for scrolling and focus', () => {
    expect(html(<FormField name="email" scope="s1"><input /></FormField>)).toContain('data-field-wrap="s1:email"')
    expect(html(<FormField name="email"><input /></FormField>)).toContain('data-field-wrap="email"')
  })

  it('gives the control an id for the label when it has none', () => {
    const out = html(<FormField label="City" name="city"><input /></FormField>)
    const id = out.match(/<input[^>]*id="([^"]+)"/)[1]
    expect(out).toContain(`for="${id}"`)
  })

  it('typing clears the error, then runs the control\'s own onChange', () => {
    const onClear = vi.fn(), onChange = vi.fn()
    const input = probe({ name: 'name', error: 'Enter a name.', onClear }, { onChange })
    input.props.onChange({ target: { value: 'A' } })
    expect(onClear).toHaveBeenCalledWith('name')
    expect(onChange).toHaveBeenCalledWith({ target: { value: 'A' } })
  })

  it('does not call onClear when there is no error', () => {
    const onClear = vi.fn()
    const input = probe({ name: 'name', onClear }, { onChange: () => {} })
    input.props.onChange({})
    expect(onClear).not.toHaveBeenCalled()
  })

  it('keeps the border red after a hand-written focus or blur handler resets it', () => {
    const blur = e => { e.target.style.borderColor = 'var(--border)' }
    const input = probe({ name: 'n', error: 'Bad.' }, { onBlur: blur })
    const target = { style: {} }
    input.props.onBlur({ target })
    expect(target.style.borderColor).toBe('var(--color-danger)')
  })

  it('passes the error to components (Combobox draws its own red border)', () => {
    const out = html(<FormField label="Site" required name="site" error="Choose a site."><Combobox items={[]} value="" onChange={() => {}} /></FormField>)
    expect(out).toMatch(/<input[^>]*aria-invalid="true"/)
    expect(out).toMatch(/<input[^>]*border-color:var\(--color-danger\)/)
    expect(out).toContain('Choose a site.')
  })

  it('leaves a layout wrapper alone but still shows the message', () => {
    const out = html(<FormField label="End" name="end" error="Bad time."><div style={{ display: 'flex' }}><select /><select /></div></FormField>)
    expect(out).not.toMatch(/<div[^>]*aria-invalid/)
    expect(out).toContain('Bad time.')
  })

  it('RequiredMark renders the same asterisk', () => {
    expect(html(createElement(RequiredMark))).toBe('<span aria-hidden="true" style="color:var(--color-danger);margin-left:3px">*</span>')
  })
})

// Render FormField around a probe component and return the props it was given.
function probe(fieldProps, childProps) {
  let got = null
  const Probe = props => { got = props; return null }
  html(<FormField {...fieldProps}><Probe {...childProps} /></FormField>)
  return { props: got }
}
