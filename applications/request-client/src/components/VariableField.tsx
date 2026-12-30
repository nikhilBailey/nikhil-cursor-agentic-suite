import { useRef, useState, type ChangeEvent, type MouseEvent, type Ref } from 'react'
import { createPortal } from 'react-dom'
import {
  lookupVariable,
  splitTemplate,
  variableTokenClass,
  type VariableLookup,
} from '../lib/variables'

interface Props {
  value: string
  onChange: (value: string) => void
  env: Record<string, string>
  collectionVars: Record<string, string>
  multiline?: boolean
  disabled?: boolean
  className?: string
  ariaLabel: string
  placeholder?: string
  /** Mask input like a password field; variable highlighting still applies. */
  masked?: boolean
  /** When masked, show a control to toggle visibility (single-line fields only). */
  maskToggleable?: boolean
}

interface Tip {
  name: string
  info: VariableLookup
  top: number
  left: number
}

function tipValue(info: VariableLookup): { text: string; muted: boolean } {
  if (info.kind === 'dynamic') {
    return { text: 'Generated when the request is sent', muted: true }
  }
  if (info.kind === 'missing') return { text: 'Unresolved', muted: true }
  if (info.value.length === 0) return { text: '(empty)', muted: true }
  return { text: info.value, muted: false }
}

function tipSource(info: VariableLookup): string | null {
  if (info.kind !== 'value') return null
  return info.source === 'environment' ? 'Environment' : 'Collection'
}

function tipPosition(anchor: HTMLElement): { top: number; left: number } {
  const rect = anchor.getBoundingClientRect()
  const width = 360
  const margin = 8
  let left = rect.left
  if (left + width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - width - margin)
  }
  let top = rect.bottom + 6
  if (top + 72 > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - 72 - 6)
  }
  return { top, left }
}

const MASK_CHAR = '•'

function maskLiteralDisplay(text: string): string {
  return Array.from(text, (ch) => (ch === '\n' ? '\n' : MASK_CHAR)).join('')
}

function EyeShowIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 3C4.8 3 2.1 4.7 1 7c1.1 2.3 3.8 4 7 4s5.9-1.7 7-4c-1.1-2.3-3.8-4-7-4zm0 6.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
    </svg>
  )
}

function EyeHideIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M2.3 1.3 1 2.6l2.4 2.4C2.3 6.3 1.4 7.6 1 9c1.1 2.3 3.8 4 7 4 1.2 0 2.3-.3 3.3-.8l2.7 2.7 1.3-1.3L2.3 1.3zM8 11c-2.2 0-4.1-1.2-5.2-3 .5-.8 1.2-1.5 2.1-2l1.1 1.1a2.5 2.5 0 0 0 3.4 3.4l1 1C9.5 10.9 8.8 11 8 11zm5.8-2.2-1.5-1.5c.5-.9.8-1.9.8-3 0-.3 0-.7-.1-1l1.7-1.7c.7.9 1.2 2 1.3 3.1-1.1 2.3-3.8 4-7 4-.5 0-1-.1-1.5-.2l1.6-1.6c.5.2 1 .3 1.6.3 2.2 0 4.1-1.2 5.2-3-.2-.4-.5-.8-.8-1.1z" />
    </svg>
  )
}

export function VariableField({
  value,
  onChange,
  env,
  collectionVars,
  multiline = false,
  disabled = false,
  className,
  ariaLabel,
  placeholder,
  masked = false,
  maskToggleable = false,
}: Props) {
  const controlRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const highlightRef = useRef<HTMLPreElement>(null)
  const probing = useRef(false)
  const [tip, setTip] = useState<Tip | null>(null)
  const [secretVisible, setSecretVisible] = useState(false)
  const hideValue = masked && !(maskToggleable && secretVisible)

  const syncScroll = () => {
    const control = controlRef.current
    const highlight = highlightRef.current
    if (!control || !highlight) return
    highlight.scrollTop = control.scrollTop
    highlight.scrollLeft = control.scrollLeft
  }

  const onMouseMove = (event: MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const control = event.currentTarget
    probing.current = true
    control.style.pointerEvents = 'none'
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    control.style.pointerEvents = ''
    probing.current = false

    const token = hit instanceof Element ? hit.closest('.var-token') : null
    if (!(token instanceof HTMLElement)) {
      setTip(null)
      return
    }
    const name = token.dataset.variable ?? ''
    setTip((current) => {
      if (current?.name === name) return current
      const info = lookupVariable(name, env, collectionVars)
      return { name, info, ...tipPosition(token) }
    })
  }

  const shared = {
    ref: controlRef as Ref<HTMLInputElement & HTMLTextAreaElement>,
    className: className ? `var-field-control ${className}` : 'var-field-control',
    'aria-label': ariaLabel,
    spellCheck: false as const,
    disabled,
    value,
    placeholder,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setTip(null)
      onChange(event.target.value)
    },
    onScroll: () => {
      setTip(null)
      syncScroll()
    },
    onMouseMove,
    onMouseLeave: () => {
      if (probing.current) return
      setTip(null)
    },
  }

  const shown = tip ? tipValue(tip.info) : null
  const source = tip ? tipSource(tip.info) : null

  const maskToggleActive = !multiline && masked && maskToggleable
  const rootClass = [
    multiline ? 'var-field' : 'var-field var-field-line',
    maskToggleActive ? 'var-field-mask-toggle' : '',
    hideValue ? 'var-field-value-masked' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const renderPartText = (part: { kind: 'text' | 'variable'; text: string }) =>
    hideValue ? maskLiteralDisplay(part.text) : part.text

  return (
    <div className={rootClass}>
      <pre ref={highlightRef} className="var-field-highlight" aria-hidden="true">
        {splitTemplate(value).map((part) =>
          part.kind === 'text' ? (
            <span key={part.start}>{renderPartText(part)}</span>
          ) : (
            <span
              key={part.start}
              className={variableTokenClass(part.name ?? '', env, collectionVars)}
              data-variable={part.name}
            >
              {renderPartText(part)}
            </span>
          ),
        )}
        {multiline && value.endsWith('\n') ? '\n' : null}
      </pre>
      {multiline ? (
        <textarea {...shared} />
      ) : (
        <input type="text" {...shared} autoComplete="off" />
      )}
      {!multiline && masked && maskToggleable ? (
        <button
          type="button"
          className="var-field-mask-toggle-btn"
          disabled={disabled}
          aria-label={secretVisible ? `Hide ${ariaLabel}` : `Show ${ariaLabel}`}
          aria-pressed={secretVisible}
          onClick={() => setSecretVisible((visible) => !visible)}
        >
          {secretVisible ? <EyeHideIcon /> : <EyeShowIcon />}
        </button>
      ) : null}
      {tip && shown
        ? createPortal(
            <div
              className="var-tooltip"
              role="tooltip"
              style={{ top: tip.top, left: tip.left }}
            >
              <div className="var-tooltip-name">{`{{${tip.name}}}`}</div>
              <div className={shown.muted ? 'var-tooltip-value muted' : 'var-tooltip-value'}>
                {shown.text}
              </div>
              {source ? <div className="var-tooltip-source">{source}</div> : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
