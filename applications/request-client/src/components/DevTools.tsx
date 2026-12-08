import { useEffect, useState } from 'react'
import { decodeSamlRequest, type SamlDecodeResult } from '../lib/samlDecode'

export function DevTools() {
  const [raw, setRaw] = useState('')
  const [decoded, setDecoded] = useState<{
    input: string
    result: SamlDecodeResult | null
    error: string | null
  } | null>(null)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)

  const trimmed = raw.trim()

  useEffect(() => {
    if (!trimmed) return

    let cancelled = false
    const timer = setTimeout(() => {
      void decodeSamlRequest(trimmed).then(
        (result) => {
          if (cancelled) return
          setDecoded({ input: trimmed, result, error: null })
          setCopied(false)
          setCopyError(null)
        },
        (cause: unknown) => {
          if (cancelled) return
          setDecoded({
            input: trimmed,
            result: null,
            error: cause instanceof Error ? cause.message : String(cause),
          })
        },
      )
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmed])

  const active = decoded?.input === trimmed ? decoded : null
  const result = active?.result ?? null
  const error = copyError ?? active?.error ?? null

  const onCopy = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.xml)
      setCopied(true)
    } catch {
      setCopyError('Could not copy the decoded XML.')
    }
  }

  return (
    <section className="saml-decoder">
      <h2>SAML request decoder</h2>
      <p className="muted">
        Paste a SAMLRequest value, a redirect URL, or AuthnRequest XML. Redirect
        bindings are base64-encoded DEFLATE.
      </p>
      <label className="saml-field">
        SAML request
        <textarea
          className="saml-input"
          value={raw}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          placeholder="SAMLRequest=… or the base64 value"
          onChange={(e) => {
            setCopyError(null)
            setRaw(e.target.value)
          }}
        />
      </label>
      {error || result ? (
        <div className="saml-result">
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          {result ? (
            <>
              <div className="saml-summary">
                <div className="saml-summary-row">
                  <span>Binding</span>
                  <span>{result.binding}</span>
                </div>
                {result.fields.map((field) => (
                  <div className="saml-summary-row" key={field.label}>
                    <span>{field.label}</span>
                    <span>{field.value}</span>
                  </div>
                ))}
              </div>
              <div className="saml-output-head">
                <h3>Decoded XML</h3>
                <button type="button" className="secondary" onClick={() => void onCopy()}>
                  {copied ? 'Copied' : 'Copy XML'}
                </button>
              </div>
              <pre className="code-block saml-xml">{result.xml}</pre>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
