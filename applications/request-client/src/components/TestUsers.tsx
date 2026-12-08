import { useState } from 'react'
import type { NewTestUserInput, SuiteTestUserFolder } from '../lib/suiteClient'

const DISCLAIMER =
  'These are throwaway credentials for lower environments. Never store or use a real password here.'

interface Props {
  folders: SuiteTestUserFolder[]
  onCreate: (input: NewTestUserInput) => Promise<void>
  onUpdateNotes: (sourceFile: string, notes: string) => Promise<void>
}

export function TestUsers({ folders, onCreate, onUpdateNotes }: Props) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)

  const copyValue = (id: string, value: string) => {
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopiedId(id)
        setCopyError(null)
      },
      () => {
        setCopiedId(null)
        setCopyError('Could not copy.')
      },
    )
  }

  return (
    <div className="test-users-panel">
      <h2>Test users</h2>
      <p className="test-users-disclaimer" role="note">
        {DISCLAIMER}
      </p>
      {copyError && <p className="error">{copyError}</p>}
      <AddTestUser folders={folders.map((folder) => folder.name)} onCreate={onCreate} />
      {folders.length === 0 ? (
        <p className="muted">No test users yet.</p>
      ) : (
        folders.map((folder) => (
          <section key={folder.name} className="test-user-folder" aria-label={folder.name}>
            <h3>{folder.name}</h3>
            <ul>
              {folder.users.map((user) => (
                <li key={user.sourceFile} className="test-user-card">
                  <h4>{user.name}</h4>
                  <NotesField
                    notes={user.notes}
                    onSave={(notes) => onUpdateNotes(user.sourceFile, notes)}
                  />
                  <CopyField
                    label="Username"
                    value={user.username}
                    copied={copiedId === `${user.sourceFile}:username`}
                    onCopy={() => copyValue(`${user.sourceFile}:username`, user.username)}
                  />
                  <CopyField
                    label="Password"
                    value={user.password}
                    copied={copiedId === `${user.sourceFile}:password`}
                    onCopy={() => copyValue(`${user.sourceFile}:password`, user.password)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}

function AddTestUser({
  folders,
  onCreate,
}: {
  folders: string[]
  onCreate: (input: NewTestUserInput) => Promise<void>
}) {
  const [folder, setFolder] = useState('')
  const [folderTouched, setFolderTouched] = useState(false)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const folderValue = folderTouched ? folder : (folders[0] ?? '')

  return (
    <form
      className="test-user-form"
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setError(null)
        void onCreate({
          folder: folderValue,
          name: name.trim() || undefined,
          username,
          password,
          notes: notes.trim() || undefined,
        })
          .then(() => {
            setName('')
            setUsername('')
            setPassword('')
            setNotes('')
          })
          .catch((cause: unknown) => {
            setError(cause instanceof Error ? cause.message : 'Could not add test user.')
          })
          .finally(() => setSaving(false))
      }}
    >
      <h3>Add test user</h3>
      <label>
        Folder
        <input
          type="text"
          value={folderValue}
          list="test-user-folders"
          spellCheck={false}
          autoComplete="off"
          required
          onChange={(event) => {
            setFolderTouched(true)
            setFolder(event.target.value)
          }}
        />
        <datalist id="test-user-folders">
          {folders.map((existing) => (
            <option key={existing} value={existing} />
          ))}
        </datalist>
      </label>
      <label>
        Name
        <input
          type="text"
          value={name}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        Username
        <input
          type="text"
          value={username}
          spellCheck={false}
          autoComplete="off"
          required
          onChange={(event) => setUsername(event.target.value)}
        />
      </label>
      <label>
        Password
        <input
          type="text"
          value={password}
          spellCheck={false}
          autoComplete="off"
          required
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <label>
        Notes
        <input
          type="text"
          value={notes}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="primary" disabled={saving}>
        {saving ? 'Adding…' : 'Add test user'}
      </button>
    </form>
  )
}

function NotesField({
  notes,
  onSave,
}: {
  notes: string | null
  onSave: (notes: string) => Promise<void>
}) {
  const saved = notes ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const value = draft ?? saved

  return (
    <label className="test-user-notes">
      <span>Notes</span>
      <textarea
        value={value}
        spellCheck={false}
        disabled={saving}
        onChange={(event) => {
          setError(null)
          setDraft(event.target.value)
        }}
        onBlur={(event) => {
          const next = event.currentTarget.value.trim()
          if (next === saved.trim()) {
            setDraft(null)
            return
          }
          setSaving(true)
          void onSave(next)
            .then(() => setDraft(null))
            .catch((cause: unknown) => {
              setError(cause instanceof Error ? cause.message : 'Could not save notes.')
            })
            .finally(() => setSaving(false))
        }}
      />
      {error && <p className="error">{error}</p>}
    </label>
  )
}

function CopyField({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string
  value: string
  copied: boolean
  onCopy: () => void
}) {
  return (
    <label className="test-user-field">
      <span>{label}</span>
      <input type="text" readOnly value={value} spellCheck={false} autoComplete="off" />
      <button type="button" className="secondary" onClick={onCopy}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </label>
  )
}
