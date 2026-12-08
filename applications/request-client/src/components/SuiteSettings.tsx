interface Props {
  suitePath: string | null
  suiteError: string | null
  saving: boolean
  open: boolean
  onClose: () => void
  onSave: (path: string) => Promise<void>
  onClear: () => Promise<void>
}

export function SuiteSettings({
  suitePath,
  suiteError,
  saving,
  open,
  onClose,
  onSave,
  onClear,
}: Props) {
  if (!open) return null

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal suite-modal"
        role="dialog"
        aria-labelledby="suite-settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="suite-settings-title">Postman suite folder</h2>
        <p className="muted">
          Collections and environments load from this folder. Save writes environment
          YAML back to disk. Cursor and the app share the same files.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const path = String(data.get('suitePath') ?? '').trim()
            void onSave(path)
          }}
        >
          <label className="suite-path-field">
            <span>Folder path</span>
            <input
              name="suitePath"
              type="text"
              defaultValue={suitePath ?? ''}
              placeholder="/path/to/postman/json"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          {suiteError && <p className="error">{suiteError}</p>}
          <div className="authorize-actions">
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save and watch folder'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={saving || !suitePath}
              onClick={() => void onClear()}
            >
              Clear
            </button>
            <button type="button" className="secondary" onClick={onClose}>
              Close
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}