import { useEffect, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { ASK_KINDS, MAX_QUESTION, kindLabel, parseBlocks, parseInline, questionProblem, shortHash } from '../assistantLogic'
import { formatWhen } from '../auditLogic'
import './assistant.css'

// The task assistant: answers grounded in the project's knowledge documents.
// Every answer is recorded on the ledger (question, sources, model and answer
// fingerprints), so the list below re-checks each one when it loads.

// Renders an answer from parsed blocks; text is always rendered as text, never as HTML.
function Inline({ text, count, onCite }) {
  return parseInline(text, count).map((p, i) => {
    if (p.cite) {
      return <button key={i} type="button" className="as-cite" aria-label={`Source ${p.cite}`} onClick={() => onCite(p.cite)}>S{p.cite}</button>
    }
    if (p.bold) return <strong key={i}>{p.text}</strong>
    if (p.italic) return <em key={i}>{p.text}</em>
    if (p.code) return <code key={i}>{p.text}</code>
    return <span key={i}>{p.text}</span>
  })
}

function AnswerText({ text, count, onCite }) {
  return parseBlocks(text).map((b, i) => {
    if (b.type === 'h') return <p key={i} className="as-p as-h"><Inline text={b.text} count={count} onCite={onCite} /></p>
    if (b.type === 'ul' || b.type === 'ol') {
      const List = b.type
      return (
        <List key={i} className="as-md-list" start={b.type === 'ol' ? b.start : undefined}>
          {b.items.map((it, j) => <li key={j}><Inline text={it} count={count} onCite={onCite} /></li>)}
        </List>
      )
    }
    return <p key={i} className="as-p"><Inline text={b.text} count={count} onCite={onCite} /></p>
  })
}

function Answer({ item, taskId, displayName, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen)
  const [openSource, setOpenSource] = useState(null)
  const { record, bundle, verified, problems } = item
  const sources = bundle ? bundle.sources : []
  return (
    <li className={`as-answer ${open ? 'is-open' : ''}`}>
      <button type="button" className="as-answer-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="as-kind">{kindLabel(record.kind)}</span>
        <span className="as-q">{record.kind === 'ask' && bundle ? bundle.question : ''}</span>
        <span className={`as-badge ${verified ? 'good' : 'bad'}`} title={verified ? 'Matches the fingerprint on the ledger' : problems.join(' ')}>
          {verified ? 'Verified' : 'Mismatch'}
        </span>
      </button>
      {open && (
        <div className="as-body">
          {bundle
            ? <AnswerText text={bundle.answer} count={sources.length} onCite={n => setOpenSource(openSource === n ? null : n)} />
            : <p className="t-muted">The answer text is not available on this server.</p>}

          {openSource && sources[openSource - 1] && (
            <blockquote className="as-source-text">
              <strong>S{openSource} · {sources[openSource - 1].fileName}, passage {sources[openSource - 1].chunk + 1}</strong>
              <span>{sources[openSource - 1].text}</span>
            </blockquote>
          )}

          {sources.length > 0 && (
            <ol className="as-sources" aria-label="Sources">
              {sources.map((s, i) => (
                <li key={i}>
                  <button type="button" className="as-cite" onClick={() => setOpenSource(openSource === i + 1 ? null : i + 1)}>S{i + 1}</button>
                  <span className="as-src-name">{s.fileName}</span>
                  <span className="t-muted">passage {s.chunk + 1}</span>
                  <a className="mono as-cid" href={`http://127.0.0.1:8080/ipfs/${s.cid}`} target="_blank" rel="noreferrer">{shortHash(s.cid, 14)}</a>
                </li>
              ))}
            </ol>
          )}

          {!verified && problems.length > 0 && (
            <ul className="as-problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          )}

          <p className="as-proof">
            Asked by {displayName(record.askedBy)}{record.askedAt ? ` · ${formatWhen(record.askedAt)}` : ''} · {record.model} ·
            answer <span className="mono" title={record.answerSha256}>{shortHash(record.answerSha256)}</span>
            {bundle && <> · <a href={`/api/tasks/${encodeURIComponent(taskId)}/assistant/${record.answerId}?download=1`}>Download answer</a></>}
          </p>
        </div>
      )}
    </li>
  )
}

export default function TaskAssistant({ task, project, isMember, displayName, onRecorded }) {
  const [answers, setAnswers] = useState([])
  const [loading, setLoading] = useState(true)
  const [asking, setAsking] = useState('')
  const [question, setQuestion] = useState('')
  const [error, setError] = useState('')
  const [newest, setNewest] = useState(null)
  const docCount = ((project && project.knowledge) || []).filter(d => !d.retired).length
  const recordedCount = (task.aiAnswers || []).length

  useEffect(() => {
    let alive = true
    setLoading(true)
    api(`/tasks/${encodeURIComponent(task.taskId)}/assistant`)
      .then(d => { if (alive) setAnswers(d.answers) })
      .catch(e => { if (alive) setError(e instanceof ApiError && e.status === 503 ? e.message : '') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [task.taskId, recordedCount])

  async function run(kind) {
    setError('')
    if (kind === 'ask') {
      const problem = questionProblem(question)
      if (problem) { setError(problem); return }
    }
    setAsking(kind)
    try {
      const out = await api(`/tasks/${encodeURIComponent(task.taskId)}/assistant`, {
        method: 'POST', json: kind === 'ask' ? { kind, question: question.trim() } : { kind }
      })
      setNewest(out.record.answerId)
      setAnswers(list => [{ record: { ...out.record, askedBy: out.answer.askedBy, askedAt: out.answer.createdAt }, bundle: out.answer, verified: true, problems: [] }, ...list])
      if (kind === 'ask') setQuestion('')
      if (onRecorded) onRecorded()
    } catch (e) {
      setError(e.message)
    } finally {
      setAsking('')
    }
  }

  return (
    <section className="tm-sec as" aria-label="Assistant">
      <div className="proj-section-head">
        <div>
          <h3 className="tm-h">Assistant <span className="members-count">{answers.length}</span></h3>
          <p className="role-summary">
            {docCount > 0
              ? `Answers from the project's ${docCount} knowledge document${docCount === 1 ? '' : 's'}, with sources. Each answer is fingerprinted on the ledger.`
              : 'No knowledge documents yet: answers will use only the task details. Owners and admins can add documents on the project page.'}
          </p>
        </div>
      </div>

      {isMember ? (
        <>
          <div className="as-actions">
            {ASK_KINDS.map(k => (
              <button key={k.kind} type="button" className="btn btn-secondary sm" title={k.hint}
                disabled={!!asking} onClick={() => run(k.kind)}>
                {asking === k.kind ? 'Thinking…' : k.label}
              </button>
            ))}
          </div>
          <form className="comment-form as-ask" onSubmit={e => { e.preventDefault(); run('ask') }}>
            <input placeholder="Ask about this task, e.g. “Which standard applies here?”" aria-label="Ask the assistant"
              value={question} maxLength={MAX_QUESTION} onChange={e => setQuestion(e.target.value)} disabled={!!asking} />
            <button type="submit" className="btn btn-primary sm" disabled={!!asking || !question.trim()}>
              {asking === 'ask' ? 'Thinking…' : 'Ask'}
            </button>
          </form>
        </>
      ) : <p className="t-muted">Only project members can ask the assistant.</p>}

      {error && <p className="context-line warn" role="alert">{error}</p>}

      {loading ? <p className="t-muted">Loading answers…</p> : answers.length > 0 && (
        <ul className="as-list" aria-label="Answers, newest first">
          {answers.map((a, i) => (
            <Answer key={a.record.answerId} item={a} taskId={task.taskId} displayName={displayName}
              defaultOpen={a.record.answerId === newest || (i === 0 && !newest)} />
          ))}
        </ul>
      )}
    </section>
  )
}
