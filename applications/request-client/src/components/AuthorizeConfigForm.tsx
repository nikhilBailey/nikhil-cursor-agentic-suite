import type { AuthorizationFields, ClientAuthentication } from '../lib/authorization'
import { VariableField } from './VariableField'

interface Props {
  fields: AuthorizationFields
  env: Record<string, string>
  collectionVars: Record<string, string>
  disabled?: boolean
  nameError?: string | null
  onOpenExisting?: () => void
  onChange: (fields: AuthorizationFields) => void
}

export function AuthorizeConfigForm({
  fields,
  env,
  collectionVars,
  disabled = false,
  nameError = null,
  onOpenExisting,
  onChange,
}: Props) {
  const set = <K extends keyof AuthorizationFields>(key: K, value: AuthorizationFields[K]) => {
    onChange({ ...fields, [key]: value })
  }

  const varProps = { env, collectionVars, disabled }

  return (
    <div className="auth-form">
      <p className="muted">
        Paste literal values or {'{{variables}}'} from the active environment. The client secret
        is saved under sensitive/authorizations and is not written into the authorization file.
      </p>
      <label>
        Name
        <input
          type="text"
          value={fields.name}
          spellCheck={false}
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => set('name', event.target.value)}
        />
      </label>
      {nameError ? (
        <p className="error auth-name-conflict">
          {nameError}{' '}
          {onOpenExisting ? (
            <button type="button" className="link-button" disabled={disabled} onClick={onOpenExisting}>
              Open existing
            </button>
          ) : null}
        </p>
      ) : null}
      <label>
        Grant
        <select
          value={fields.grant}
          disabled={disabled}
          onChange={(event) =>
            set(
              'grant',
              event.target.value === 'authorization_code'
                ? 'authorization_code'
                : 'client_credentials',
            )
          }
        >
          <option value="client_credentials">Client credentials</option>
          <option value="authorization_code">Authorization code</option>
        </select>
      </label>
      <label>
        Token URL
        <VariableField
          {...varProps}
          ariaLabel="Token URL"
          value={fields.tokenUrl}
          onChange={(tokenUrl) => set('tokenUrl', tokenUrl)}
        />
      </label>
      <label>
        Client ID
        <VariableField
          {...varProps}
          ariaLabel="Client ID"
          value={fields.clientId}
          onChange={(clientId) => set('clientId', clientId)}
        />
      </label>
      <label>
        Client secret
        <VariableField
          {...varProps}
          masked
          maskToggleable
          ariaLabel="Client secret"
          value={fields.clientSecret}
          onChange={(clientSecret) => set('clientSecret', clientSecret)}
        />
      </label>
      <label>
        Token environment key
        <input
          type="text"
          value={fields.tokenEnvKey}
          spellCheck={false}
          autoComplete="off"
          disabled={disabled}
          placeholder="access-token"
          onChange={(event) => set('tokenEnvKey', event.target.value)}
        />
      </label>
      <p className="muted">
        Optional. When set, Authorize stores the access token in this environment variable.
        Leave blank to use the default for the grant.
      </p>
      <label>
        Scope
        <VariableField
          {...varProps}
          ariaLabel="Scope"
          value={fields.scope}
          onChange={(scope) => set('scope', scope)}
        />
      </label>
      {fields.grant === 'client_credentials' ? (
        <label>
          Client authentication
          <select
            value={fields.clientAuthentication}
            disabled={disabled}
            onChange={(event) =>
              set('clientAuthentication', event.target.value as ClientAuthentication)
            }
          >
            <option value="header">Basic auth header</option>
            <option value="body">Client id and secret in body</option>
          </select>
        </label>
      ) : (
        <>
          <label>
            Authorize URL
            <VariableField
              {...varProps}
              ariaLabel="Authorize URL"
              value={fields.authorizeUrl}
              onChange={(authorizeUrl) => set('authorizeUrl', authorizeUrl)}
            />
          </label>
          <label>
            Redirect URI
            <VariableField
              {...varProps}
              ariaLabel="Redirect URI"
              value={fields.redirectUri}
              onChange={(redirectUri) => set('redirectUri', redirectUri)}
            />
          </label>
        </>
      )}
    </div>
  )
}