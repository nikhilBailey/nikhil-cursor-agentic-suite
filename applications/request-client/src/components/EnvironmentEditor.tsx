interface Props {
  variables: Record<string, string>
  secretKeys: Set<string>
  disabled?: boolean
  onChange: (key: string, value: string) => void
}

export function EnvironmentEditor({ variables, secretKeys, disabled = false, onChange }: Props) {
  const keys = Object.keys(variables).sort()

  return (
    <div className="env-grid" aria-label="Environment variables">
      <div className="env-row env-grid-head">
        <span>Key</span>
        <span>Value</span>
      </div>
      {keys.map((key) => (
        <label className="env-row" key={key}>
          <span className="env-key">{key}</span>
          <input
            type={secretKeys.has(key) ? 'password' : 'text'}
            value={variables[key] ?? ''}
            spellCheck={false}
            autoComplete="off"
            disabled={disabled}
            onChange={(e) => onChange(key, e.target.value)}
          />
        </label>
      ))}
    </div>
  )
}
