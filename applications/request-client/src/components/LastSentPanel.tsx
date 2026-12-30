import { formatBody } from '../lib/formatBody'
import { headersToText } from '../lib/requestEdit'
import type { SentRequestRecord } from '../lib/types'
import { ResponsePanel } from './ResponsePanel'

interface Props {
  record: SentRequestRecord | null
}

function formatSentAt(ms: number): string {
  return new Date(ms).toLocaleString()
}

export function LastSentPanel({ record }: Props) {
  if (!record) {
    return (
      <p className="muted last-sent-empty">
        Nothing sent yet. Use Send on the Requests tab; the outgoing request and
        response will appear here.
      </p>
    )
  }

  const { outgoing } = record
  const showOutcome = record.response !== null || record.sendError !== null

  return (
    <div className="last-sent-panel">
      <header className="last-sent-header">
        <h2>{record.requestName}</h2>
        <p className="last-sent-meta muted">
          {record.collectionName} · {record.environmentName} ·{' '}
          {formatSentAt(record.sentAt)}
        </p>
      </header>
      <section className="last-sent-section">
        <h3>Request</h3>
        <p className="last-sent-line">
          <span className="request-method-pill">{outgoing.method}</span>{' '}
          <code className="last-sent-url">{outgoing.url}</code>
        </p>
        {outgoing.clientCert ? (
          <p className="muted">Client certificate (mTLS)</p>
        ) : null}
      </section>
      <section className="last-sent-section">
        <h3>Headers</h3>
        <pre className="code-block">
          {headersToText(outgoing.headers) || '(none)'}
        </pre>
      </section>
      <section className="last-sent-section">
        <h3>Body</h3>
        <pre className="code-block">
          {outgoing.body ? formatBody(outgoing.body) : '(empty)'}
        </pre>
      </section>
      {showOutcome ? (
        <div className="last-sent-outcome">
          <ResponsePanel
            response={record.response}
            outgoing={record.outgoing}
            error={record.sendError}
            scriptResult={record.scriptResult}
          />
        </div>
      ) : null}
    </div>
  )
}