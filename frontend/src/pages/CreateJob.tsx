
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Code2,
  Info,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { api, ApiError } from '../api/client'

const initialPayload = JSON.stringify(
  {
    message: 'Hello from ForgeFlow',
  },
  null,
  2,
)

export default function CreateJob() {
  const navigate = useNavigate()

  const [taskName, setTaskName] = useState('demo.echo')
  const [queueName, setQueueName] = useState('default')
  const [payload, setPayload] = useState(initialPayload)
  const [priority, setPriority] = useState('5')
  const [maxAttempts, setMaxAttempts] = useState('3')
  const [runAt, setRunAt] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState('')

  const [payloadError, setPayloadError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [createdJobId, setCreatedJobId] = useState('')

  const validatePayload = (value: string) => {
    try {
      const parsed: unknown = JSON.parse(value)

      if (
        parsed === null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed)
      ) {
        setPayloadError('Payload must be a valid JSON object.')
        return null
      }

      setPayloadError('')
      return parsed as Record<string, unknown>
    } catch {
      setPayloadError('Invalid JSON. Please check your payload syntax.')
      return null
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError('')
    setCreatedJobId('')

    const parsedPayload = validatePayload(payload)
    if (!parsedPayload) return

    const priorityValue = Number(priority)
    const attemptsValue = Number(maxAttempts)

    if (!Number.isInteger(priorityValue) || priorityValue < 1 || priorityValue > 10) {
      setFormError('Priority must be an integer between 1 and 10.')
      return
    }

    if (!Number.isInteger(attemptsValue) || attemptsValue < 1 || attemptsValue > 20) {
      setFormError('Maximum attempts must be an integer between 1 and 20.')
      return
    }

    if (!taskName.trim() || !queueName.trim()) {
      setFormError('Task name and queue name are required.')
      return
    }

    let scheduledTime: string | undefined

    if (runAt) {
      const selectedDate = new Date(runAt)

      if (Number.isNaN(selectedDate.getTime())) {
        setFormError('Please enter a valid scheduled execution time.')
        return
      }

      if (selectedDate.getTime() < Date.now()) {
        setFormError('Scheduled execution time cannot be in the past.')
        return
      }

      scheduledTime = selectedDate.toISOString()
    }

    setSubmitting(true)

    try {
      const createdJob = await api.createJob({
        task_name: taskName.trim(),
        queue_name: queueName.trim(),
        payload: parsedPayload,
        priority: priorityValue,
        max_attempts: attemptsValue,
        ...(scheduledTime ? { run_at: scheduledTime } : {}),
        ...(idempotencyKey.trim()
          ? { idempotency_key: idempotencyKey.trim() }
          : {}),
      })

      setCreatedJobId(createdJob.id)
    } catch (error) {
      if (error instanceof ApiError) {
        const detail =
          typeof error.details === 'string'
            ? error.details
            : error.message

        setFormError(
          error.status === 409
            ? 'A job with this idempotency key already exists. Use a different key.'
            : detail,
        )
      } else {
        setFormError(
          error instanceof Error
            ? error.message
            : 'Unable to create the job. Please try again.',
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  const resetForm = () => {
    setTaskName('demo.echo')
    setQueueName('default')
    setPayload(initialPayload)
    setPriority('5')
    setMaxAttempts('3')
    setRunAt('')
    setIdempotencyKey('')
    setPayloadError('')
    setFormError('')
    setCreatedJobId('')
  }

  if (createdJobId) {
    return (
      <div className="page-content create-job-page">
        <div className="success-panel">
          <div className="success-icon">
            <CheckCircle2 size={34} />
          </div>
          <span className="eyebrow">JOB CREATED</span>
          <h1>Your job has been created.</h1>
          <p>
            ForgeFlow successfully accepted your job and saved it to the
            database. Its execution will follow the configured schedule and
            worker availability.
          </p>

          <div className="created-job-reference">
            <span>Job ID</span>
            <code>{createdJobId}</code>
          </div>

          <div className="success-actions">
            <button
              className="primary-button"
              onClick={() => navigate(`/jobs/${createdJobId}`)}
            >
              View job details
            </button>
            <button className="secondary-button" onClick={resetForm}>
              <Plus size={15} /> Create another job
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page-content create-job-page">
      <div className="page-heading create-job-heading">
        <div>
          <span className="eyebrow">JOB MANAGEMENT / NEW JOB</span>
          <h1>Create a new job</h1>
          <p>
            Configure a task and submit it to the ForgeFlow execution system.
          </p>
        </div>

        <button className="secondary-button" onClick={() => navigate('/jobs')}>
          <ArrowLeft size={15} /> Back to jobs
        </button>
      </div>

      {formError && (
        <div className="error-banner" role="alert">
          <Info size={17} />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="create-job-layout">
        <div className="create-job-main">
          <section className="panel create-job-section">
            <div className="section-heading">
              <div className="section-icon">
                <Code2 size={18} />
              </div>
              <div>
                <h2>Task configuration</h2>
                <p>Define what the worker should execute.</p>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="task-name">Task name <span>*</span></label>
              <input
                id="task-name"
                value={taskName}
                onChange={(event) => setTaskName(event.target.value)}
                placeholder="e.g. demo.echo"
                maxLength={150}
                required
              />
              <small>Must match a task registered with the worker.</small>
            </div>

            <div className="form-field">
              <label htmlFor="queue-name">Queue name <span>*</span></label>
              <input
                id="queue-name"
                value={queueName}
                onChange={(event) => setQueueName(event.target.value)}
                placeholder="default"
                maxLength={100}
                required
              />
              <small>Jobs are assigned to a named execution queue.</small>
            </div>

            <div className="form-field">
              <label htmlFor="job-payload">JSON payload <span>*</span></label>
              <div className="code-editor-heading">
                <span><Code2 size={13} /> JSON</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    const parsed = validatePayload(payload)
                    if (parsed) setPayload(JSON.stringify(parsed, null, 2))
                  }}
                >
                  Format JSON
                </button>
              </div>
              <textarea
                id="job-payload"
                className="payload-editor"
                value={payload}
                onChange={(event) => {
                  setPayload(event.target.value)
                  setPayloadError('')
                }}
                spellCheck={false}
                rows={12}
                required
              />
              {payloadError && (
                <small className="field-error">{payloadError}</small>
              )}
              {!payloadError && (
                <small>Provide a JSON object containing the task input.</small>
              )}
            </div>
          </section>

          <section className="panel create-job-section">
            <div className="section-heading">
              <div className="section-icon">
                <Clock3 size={18} />
              </div>
              <div>
                <h2>Execution settings</h2>
                <p>Control scheduling and retry behavior.</p>
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="priority">Priority</label>
                <select
                  id="priority"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value)}
                >
                  <option value="1">1 — Lowest</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                  <option value="5">5 — Normal</option>
                  <option value="6">6</option>
                  <option value="7">7</option>
                  <option value="8">8</option>
                  <option value="9">9</option>
                  <option value="10">10 — Highest</option>
                </select>
                <small>Higher-priority jobs are preferred by workers.</small>
              </div>

              <div className="form-field">
                <label htmlFor="max-attempts">Maximum attempts</label>
                <input
                  id="max-attempts"
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  value={maxAttempts}
                  onChange={(event) => setMaxAttempts(event.target.value)}
                />
                <small>Number of execution attempts allowed.</small>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="run-at">Scheduled execution time</label>
              <input
                id="run-at"
                type="datetime-local"
                value={runAt}
                onChange={(event) => setRunAt(event.target.value)}
              />
              <small>Leave empty to make the job eligible immediately.</small>
            </div>
          </section>

          <section className="panel create-job-section">
            <div className="section-heading">
              <div className="section-icon">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h2>Idempotency</h2>
                <p>Protect against accidental duplicate submissions.</p>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="idempotency-key">Idempotency key</label>
              <input
                id="idempotency-key"
                value={idempotencyKey}
                onChange={(event) => setIdempotencyKey(event.target.value)}
                placeholder="e.g. invoice-2026-0001"
                maxLength={255}
              />
              <small>
                Optional. Reusing an existing key will be rejected as a
                duplicate.
              </small>
            </div>
          </section>
        </div>

        <aside className="create-job-sidebar">
          <section className="panel submission-panel">
            <h2>Submission summary</h2>

            <div className="summary-item">
              <span>Task</span>
              <strong>{taskName.trim() || 'Not specified'}</strong>
            </div>
            <div className="summary-item">
              <span>Queue</span>
              <strong>{queueName.trim() || 'Not specified'}</strong>
            </div>
            <div className="summary-item">
              <span>Priority</span>
              <strong>{priority || '—'} / 10</strong>
            </div>
            <div className="summary-item">
              <span>Max attempts</span>
              <strong>{maxAttempts || '—'}</strong>
            </div>
            <div className="summary-item">
              <span>Schedule</span>
              <strong>{runAt ? 'Scheduled' : 'Immediate'}</strong>
            </div>

            <div className="submission-note">
              <Info size={15} />
              <span>
                Submission creates a durable job record. A registered worker
                must support the selected task name to execute it.
              </span>
            </div>

            <button
              type="submit"
              className="primary-button create-submit-button"
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" /> Creating job...
                </>
              ) : (
                <>
                  <Plus size={16} /> Create job
                </>
              )}
            </button>

            <button
              type="button"
              className="secondary-button create-reset-button"
              onClick={resetForm}
              disabled={submitting}
            >
              <RotateCcw size={15} /> Reset form
            </button>
          </section>
        </aside>
      </form>
    </div>
  )
}
