interface Props {
  dirty: boolean
  saving: boolean
  error: string | null
  onSave: () => void
  onCancel: () => void
}

export function DraftActions({ dirty, saving, error, onSave, onCancel }: Props) {
  return (
    <div className="env-actions">
      <div className="env-actions-buttons">
        <button type="button" className="primary" disabled={!dirty || saving} onClick={onSave}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="secondary" disabled={!dirty || saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error ? <p className="error">{error}</p> : dirty ? <p className="muted">Unsaved changes</p> : null}
    </div>
  )
}