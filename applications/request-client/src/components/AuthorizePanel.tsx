import { useState } from 'react'

interface Props {
  open: boolean
  hasOAuth2: boolean
  grantType: 'client_credentials' | 'authorization_code' | null
  tokenPreview: string | null
  authorizing: boolean
  onClose: () => void
  onGetToken: () => void
  onClearCookies: () => Promise<void>
  onClearToken: () => void
  onPasteToken: (token: string) => void
}

export function AuthorizePanel({
  open,
  hasOAuth2,
  grantType,
  tokenPreview,
  authorizing,
  onClose,
  onGetToken,
  onClearCookies,
  onClearToken,
  onPasteToken,
}: Props) {
  const [clearingCookies, setClearingCookies] = useState(false)
  const [cookiesCleared, setCookiesCleared] = useState(false)
  const [cookieError, setCookieError] = useState<string | null>(null)

  if (!open) return null

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal authorize-modal"
        role="dialog"
        aria-labelledby="authorize-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="authorize-title">Authorize</h2>
        {!hasOAuth2 ? (
          <p className="muted">
            This collection has no collection-level OAuth 2.0 config. Use per-request
            bearer tokens or environment variables instead.
          </p>
        ) : (
          <>
            <p>
              {grantType === 'authorization_code'
                ? 'Opens a browser so you can sign in. Clear cookies ends that browser session so the next sign-in can use a different account. The redirect must be a localhost address this app can receive.'
                : 'Fetches an access token using client credentials from the collection OAuth 2.0 settings and active environment.'}
            </p>
            {tokenPreview ? (
              <p className="token-preview">
                Stored token: <code>{tokenPreview.slice(0, 12)}…</code>
              </p>
            ) : (
              <p className="muted">No collection token stored.</p>
            )}
            <div className="authorize-actions">
              <button
                type="button"
                className="primary"
                onClick={onGetToken}
                disabled={authorizing}
              >
                {authorizing
                  ? grantType === 'authorization_code'
                    ? 'Waiting for sign-in…'
                    : 'Requesting…'
                  : grantType === 'authorization_code'
                    ? 'Sign in with browser'
                    : 'Get New Access Token'}
              </button>
              {grantType === 'authorization_code' ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={clearingCookies}
                  onClick={() => {
                    setClearingCookies(true)
                    setCookieError(null)
                    setCookiesCleared(false)
                    void onClearCookies()
                      .then(() => setCookiesCleared(true))
                      .catch((error: unknown) => {
                        setCookieError(error instanceof Error ? error.message : 'Could not clear cookies.')
                      })
                      .finally(() => setClearingCookies(false))
                  }}
                >
                  {clearingCookies ? 'Clearing…' : 'Clear cookies'}
                </button>
              ) : null}
              <button type="button" className="secondary" onClick={onClearToken}>
                Clear token
              </button>
            </div>
            {cookiesCleared ? <p className="muted">Browser session cleared. Sign in again to choose an account.</p> : null}
            {cookieError ? <p className="error">{cookieError}</p> : null}
          </>
        )}
        <label className="paste-token">
          <span>Paste token manually</span>
          <input
            type="password"
            placeholder="Bearer access token"
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v) onPasteToken(v)
            }}
          />
        </label>
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}