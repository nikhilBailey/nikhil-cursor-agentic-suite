interface Props {
  open: boolean
  title: string
  message: string
  saving: boolean
  error: string | null
  onSave: () => void
  onDiscard: () => void
  onCancel: () => void
}

export function UnsavedChangesModal({
  open,
  title,
  message,
  saving,
  error,
  onSave,
  onDiscard,
  onCancel,
}: Props) {
  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!saving) onCancel()
      }}
    >
      <div
        className="modal unsaved-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-changes-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="unsaved-changes-title">{title}</h2>
        <p>{message}</p>
        {error && <p className="error">{error}</p>}
        <div className="authorize-actions">
          <button type="button" className="primary" disabled={saving} onClick={onSave}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="secondary" disabled={saving} onClick={onDiscard}>
            Discard
          </button>
          <button type="button" className="secondary" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}