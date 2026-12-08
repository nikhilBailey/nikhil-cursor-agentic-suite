import type { RequestDraftFields } from '../lib/requestDraft'
import { headersForSend, parseHeaderText } from '../lib/requestEdit'
import type { OutgoingRequest } from '../lib/types'

interface Props {
  fields: RequestDraftFields | null
  resolved: OutgoingRequest | null
  sending: boolean
  disabled?: boolean
  headerError: string | null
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
        <input
          type="text"
          className="request-url-input"
          aria-label="Request URL"
          spellCheck={false}
          value={fields.url}
          disabled={disabled}
          onChange={(event) => edit({ url: event.target.value })}
        />
        {resolved?.clientCert ? <span className="muted">mTLS</span> : null}
        <button
          type="button"
          className="primary"
          disabled={sending || disabled || !resolved}
          onClick={() => {
            if (!resolved) return
            try {
              onSend({
                ...resolved,
                headers: headersForSend(
                  resolved.headers,
                  parseHeaderText(fields.headersText),
                ),
                body: fields.body.length > 0 ? fields.body : null,
              })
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
        <textarea
          className="request-editor"
          aria-label="Request headers"
          spellCheck={false}
          disabled={disabled}
          value={fields.headersText}
          placeholder="Name: value"
          onChange={(event) => edit({ headersText: event.target.value })}
        />
        {headerError && <p className="error">{headerError}</p>}
      </section>
      <section>
        <h3>Body</h3>
        <textarea
          className="request-editor request-body-editor"
          aria-label="Request body"
          spellCheck={false}
          disabled={disabled}
          value={fields.body}
          placeholder="(empty)"
          onChange={(event) => edit({ body: event.target.value })}
        />
      </section>
    </div>
  )
}