import { VariableField } from './VariableField'
import type { RequestDraftFields } from '../lib/requestDraft'
import { outgoingFromEditor } from '../lib/requestEdit'
import type { OutgoingRequest } from '../lib/types'

interface Props {
  fields: RequestDraftFields | null
  resolved: OutgoingRequest | null
  sending: boolean
  disabled?: boolean
  headerError: string | null
  env: Record<string, string>
  collectionVars: Record<string, string>
  /** Fill `{{var}}` from the active environment before the request leaves the client. */
  substituteTemplate: (value: string) => string
  onChange: (fields: RequestDraftFields) => void
  onSend: (request: OutgoingRequest) => void
  onHeaderError: (message: string | null) => void
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

export function RequestPanel({
  fields,
  resolved,
  sending,
  disabled = false,
  headerError,
  env,
  collectionVars,
  substituteTemplate,
  onChange,
  onSend,
  onHeaderError,
}: Props) {
  if (!fields) {
    return <p className="muted">Select a request from the collection.</p>
  }

  const edit = (patch: Partial<RequestDraftFields>) => {
    onHeaderError(null)
    onChange({ ...fields, ...patch })
  }

  return (
    <div className="request-panel">
      <div className="request-row">
        <select
          className="request-method"
          aria-label="Request method"
          value={fields.method}
          disabled={disabled}
          onChange={(event) => edit({ method: event.target.value.toUpperCase() })}
        >
          {METHODS.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
        <VariableField
          ariaLabel="Request URL"
          value={fields.url}
          disabled={disabled}
          env={env}
          collectionVars={collectionVars}
          onChange={(url) => edit({ url })}
        />
        {resolved?.clientCert ? <span className="muted">mTLS</span> : null}
        <button
          type="button"
          className="primary"
          disabled={sending || disabled || !resolved}
          onClick={() => {
            if (!resolved) return
            try {
              onSend(outgoingFromEditor(resolved, fields, substituteTemplate))
            } catch (error) {
              onHeaderError(error instanceof Error ? error.message : 'Could not read headers.')
            }
          }}
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
      <section>
        <h3>Headers</h3>
        <VariableField
          multiline
          className="request-editor"
          ariaLabel="Request headers"
          placeholder="Name: value"
          disabled={disabled}
          value={fields.headersText}
          env={env}
          collectionVars={collectionVars}
          onChange={(headersText) => edit({ headersText })}
        />
        {headerError && <p className="error">{headerError}</p>}
      </section>
      <section>
        <h3>Body</h3>
        <VariableField
          multiline
          className="request-editor request-body-editor"
          ariaLabel="Request body"
          placeholder="(empty)"
          disabled={disabled}
          value={fields.body}
          env={env}
          collectionVars={collectionVars}
          onChange={(body) => edit({ body })}
        />
      </section>
    </div>
  )
}