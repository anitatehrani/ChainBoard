import { useState } from 'react'
import { apiFetch } from '../lib/api'
import { ACCEPTED_FILES, fileProblem, formatBytes, sortDocuments, shortHash } from '../assistantLogic'
import { formatWhen } from '../auditLogic'
import './assistant.css'

// Project knowledge: the documents the task assistant answers from. Each file is
// stored on IPFS and its CID and SHA-256 are written to the ledger, so everyone in
// the project can see exactly which documents the assistant uses.

export default function KnowledgePanel({ project, canManage, isArchived, displayName, onProjectChange }) {
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)   // { kind: 'good' | 'bad', text }
  const docs = sortDocuments(project.knowledge)
  const active = docs.filter(d => !d.retired).length

  async function send(path, init) {
    const res = await apiFetch(path, init)
    let data = null
    try { data = await res.json() } catch { data = null }
    if (!res.ok) throw new Error((data && data.error) || 'Something went wrong. Please try again.')
    return data
  }

  async function upload(e) {
    e.preventDefault()
    const problem = fileProblem(file)
    if (problem) { setMessage({ kind: 'bad', text: problem }); return }
    setBusy(true)
    setMessage(null)
    try {
      const out = await send(`/projects/${encodeURIComponent(project.projectId)}/knowledge`, {
        method: 'POST',
        body: file,
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name),
          'X-File-Type': file.type || ''
        }
      })
      onProjectChange(out.project)
      setFile(null)
      setMessage({ kind: 'good', text: `${out.document.fileName} added: ${out.document.passages} passage${out.document.passages === 1 ? '' : 's'} indexed.` })
    } catch (err) {
      setMessage({ kind: 'bad', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function retire(doc) {
    setBusy(true)
    setMessage(null)
    try {
      onProjectChange(await send(`/projects/${encodeURIComponent(project.projectId)}/knowledge/${doc.docId}`, { method: 'DELETE' }))
      setMessage({ kind: 'good', text: `${doc.fileName} retired. Earlier answers that used it stay verifiable.` })
    } catch (err) {
      setMessage({ kind: 'bad', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card" aria-label="Knowledge">
      <div className="proj-section-head">
        <div>
          <h3 className="proj-h3">Knowledge <span className="members-count">{active}</span></h3>
          <p className="role-summary">
            Briefs, specs and procedures the task assistant answers from. Each file is stored on IPFS and fingerprinted on the ledger.
          </p>
        </div>
      </div>

      {canManage && !isArchived && (
        <form className="file-upload" onSubmit={upload}>
          <input type="file" id="knowledgeInput" className="file-input" accept={ACCEPTED_FILES}
            onChange={e => { setFile(e.target.files[0] || null); setMessage(null) }} />
          <label htmlFor="knowledgeInput" className="dropzone">
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 11V3M5 6l3-3 3 3M3 13h10" /></svg>
            {file ? `${file.name} (${formatBytes(file.size)})` : 'Choose a PDF, Markdown or text file'}
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            {busy ? 'Adding…' : 'Add to knowledge'}
          </button>
        </form>
      )}
      {!canManage && <p className="t-muted">Owners and admins can add documents.</p>}

      {message && <p className={`context-line ${message.kind === 'bad' ? 'warn' : ''}`} role="status">{message.text}</p>}

      {docs.length > 0 ? (
        <ul className="kn-list">
          {docs.map(d => (
            <li key={d.docId} className={`kn-item ${d.retired ? 'is-retired' : ''}`}>
              <div className="kn-main">
                <span className="kn-name">{d.fileName}</span>
                <span className="t-muted">
                  {formatBytes(d.size)} · added by {displayName(d.addedBy)}{d.addedAt ? ` · ${formatWhen(d.addedAt)}` : ''}{d.retired ? ' · retired' : ''}
                </span>
                <span className="kn-hashes">
                  <a className="mono" href={`http://127.0.0.1:8080/ipfs/${d.cid}`} target="_blank" rel="noreferrer" title={d.cid}>CID {shortHash(d.cid, 14)}</a>
                  <span className="mono" title={d.sha256}>SHA-256 {shortHash(d.sha256)}</span>
                </span>
              </div>
              {canManage && !d.retired && !isArchived && (
                <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={() => retire(d)}>Retire</button>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="t-muted">No documents yet.</p>}
    </section>
  )
}
