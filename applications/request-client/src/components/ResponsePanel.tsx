import type { ProxyResponse, ScriptRunResult } from '../lib/types'

interface Props {
  response: ProxyResponse | null
  error: string | null
  scriptResult: ScriptRunResult | null
}

function formatBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2)
  } catch {
    return body
  }
}

export function ResponsePanel({ response, error, scriptResult }: Props) {
  if (error) {
    return (
      <div className="response-panel error">
        <h3>Error</h3>
        <pre>{error}</pre>
      </div>
    )
  }
  if (!response) {
    return <p className="muted">Response will appear here after you send.</p>
  }

  return (
    <div className="response-panel">
      <div className="response-meta">
        <span
          className={`status ${response.status >= 400 ? 'status-bad' : 'status-ok'}`}
        >
          {response.status} {response.statusText}
        </span>
        <span className="timing">{response.elapsedMs} ms</span>
      </div>
      <section>
        <h3>Body</h3>
        <pre className="code-block response-body">{formatBody(response.body)}</pre>
      </section>
      {scriptResult && scriptResult.tests.length > 0 && (
        <section>
          <h3>Tests</h3>
          <ul className="test-results">
            {scriptResult.tests.map((t) => (
              <li key={t.name} className={t.passed ? 'pass' : 'fail'}>
                {t.passed ? '✓' : '✗'} {t.name}
                {t.error ? ` — ${t.error}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}