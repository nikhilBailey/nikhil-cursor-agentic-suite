import { useEffect, useState } from 'react'
import {
  environmentVariableKeyError,
  isSecretEnvironmentKey,
} from '../lib/environmentDraft'
import { VariableField } from './VariableField'

interface Props {
  environmentId: string
  variables: Record<string, string>
  secretKeys: Set<string>
  collectionVars: Record<string, string>
  disabled?: boolean
  onChange: (key: string, value: string) => void
  onAdd: (key: string, value: string) => void
}

export function EnvironmentEditor({
  environmentId,
  variables,
  secretKeys,
  collectionVars,
  disabled = false,
  onChange,
  onAdd,
}: Props) {
  const keys = Object.keys(variables).sort()
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  const [addError, setAddError] = useState<string | null>(null)

  useEffect(() => {
    setNewKey('')
    setNewValue('')
    setAddError(null)
  }, [environmentId])

  const tryAdd = () => {
    const error = environmentVariableKeyError(newKey, keys)
    if (error) {
      setAddError(error)
      return
    }
    const trimmedKey = newKey.trim()
    onAdd(trimmedKey, newValue)
    setNewKey('')
    setNewValue('')
    setAddError(null)
  }

  const newKeyLooksSecret = isSecretEnvironmentKey(newKey.trim())
  const draftVars =
    newKey.trim() && !keys.includes(newKey.trim())
      ? { ...variables, [newKey.trim()]: newValue }
      : variables

  return (
    <div className="env-grid" aria-label="Environment variables">
      <div className="env-row env-grid-head">
        <span>Key</span>
        <span>Value</span>
      </div>
      <div className="env-row env-add-row">
        <input
          type="text"
          className="env-key-input"
          value={newKey}
          placeholder="new-variable"
          spellCheck={false}
          autoComplete="off"
          disabled={disabled}
          aria-label="New variable name"
          onChange={(event) => {
            setAddError(null)
            setNewKey(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              tryAdd()
            }
          }}
        />
        <div className="env-add-value">
          <VariableField
            ariaLabel="New variable value"
            value={newValue}
            env={draftVars}
            collectionVars={collectionVars}
            masked={newKeyLooksSecret}
            maskToggleable={newKeyLooksSecret}
            disabled={disabled}
            onChange={setNewValue}
          />
          <button type="button" className="secondary" disabled={disabled} onClick={tryAdd}>
            Add
          </button>
        </div>
      </div>
      {addError ? (
        <p className="error env-add-error" role="alert">
          {addError}
        </p>
      ) : null}
      {keys.map((key) => {
        const isSecret = secretKeys.has(key)
        return (
          <label className="env-row" key={key}>
            <span className="env-key">{key}</span>
            <VariableField
              ariaLabel={`Environment value for ${key}`}
              value={variables[key] ?? ''}
              env={variables}
              collectionVars={collectionVars}
              masked={isSecret}
              maskToggleable={isSecret}
              disabled={disabled}
              onChange={(value) => onChange(key, value)}
            />
          </label>
        )
      })}
    </div>
  )
}