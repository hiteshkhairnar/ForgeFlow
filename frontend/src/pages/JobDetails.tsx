
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Copy,
  RefreshCw,
  RotateCcw,
  XCircle,
  XOctagon,
} from 'lucide-react'

import { api } from '../api/client'
import type { Job, JobAttempt } from '../types/job'

function formatDate(value: string | null | undefined) {
  if (!value) return '—'

  const date = new Date(value)

  if (!Number.isFinite(date.getTime())) return 'Invalid date'

  return date.toLocaleString()
}

function formatDuration(value: number | null) {
  if (value === null) return '—'
  if (value < 1000) return `${value} ms`
  return `${(value / 1000).toFixed(2)} s`
}

function statusClass(status: string) {
  switch (status) {
    case 'completed':
      return 'status-completed'
    case 'running':
      return 'status-running'
    case 'pending':
      return 'status-pending'
    case 'retrying':
      return 'status-retrying'
    case 'dead_letter':
      return 'status-dead-letter'
    case 'cancelled':
      return 'status-cancelled'
    case 'failed':
      return 'status-dead-letter'
    default:
      return 'status-pending'
  }
}

function JsonPanel({
  title,
  value,
}: {
  title: string
  value: unknown
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
        </div>
        <button
          className="button button-secondary button-small"
          onClick={() => {
            void navigator.clipboard.writeText(
              JSON.stringify(value, null, 2),
            )
          }}
          title={`Copy ${title.toLowerCase()}`}
        >
          <Copy size={14} />
          Copy
        </button>
      </div>
      <pre className="code-block">
        {JSON.stringify(value, null, 2)}
      </pre>
    </section>
  )
}

export default function JobDetails() {
  const { jobId } = useParams<{ jobId: string }>()

  const [job, setJob] = useState<Job | null>(null)
  const [attempts, setAttempts] = useState<JobAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadDetails = useCallback(async (initial = false) => {
    if (!jobId) {
      setError('No job ID was provided.')
      setLoading(false)
      return
    }

    if (initial) {
      setLoading(true)
    } else {
      setRefreshing(true)
    }

    setError(null)

    const [jobResult, attemptsResult] = await Promise.allSettled([
      api.getJob(jobId),
      api.getJobAttempts(jobId),
    ])

    if (jobResult.status === 'fulfilled') {
      setJob(jobResult.value)
    } else {
      setError(
        jobResult.reason instanceof Error
          ? jobResult.reason.message
          : 'Unable to load job details.',
      )
    }

    if (attemptsResult.status === 'fulfilled') {
      setAttempts(attemptsResult.value)
    } else {
      setAttempts([])
      if (jobResult.status === 'fulfilled') {
        setError('Job loaded, but execution attempts could not be retrieved.')
      }
    }

    setLoading(false)
    setRefreshing(false)
  }, [jobId])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadDetails(true)
    }, 0)

    return () => window.clearTimeout(initialLoad)
  }, [loadDetails])

  async function handleAction(action: 'cancel' | 'retry') {
    if (!job) return

    const confirmed = window.confirm(
      action === 'cancel'
        ? 'Are you sure you want to cancel this job?'
        : 'Are you sure you want to retry this job?',
    )

    if (!confirmed) return

    setActionLoading(true)
    setError(null)
    setNotice(null)

    try {
      if (action === 'cancel') {
        await api.cancelJob(job.id)
        setNotice('Job cancellation request completed.')
      } else {
        await api.retryJob(job.id)
        setNotice('Job retry request completed.')
      }

      await loadDetails()
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : 'The requested action failed.',
      )
    } finally {
      setActionLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="page-content">
        <div className="table-message">Loading job details...</div>
      </div>
    )
  }

  if (!job) {
    return (
      <div className="page-content">
        <div className="page-heading">
          <div>
            <h1>Job Details</h1>
            <p>Unable to retrieve this job.</p>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <Link to="/jobs" className="button button-secondary">
          <ArrowLeft size={15} />
          Back to Jobs
        </Link>
      </div>
    )
  }

  const canCancel = job.status === 'pending' || job.status === 'retrying'
  const canRetry = job.status === 'dead_letter'

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            JOB INSPECTION
          </div>
          <h1>Job Details</h1>
          <p className="table-secondary">{job.id}</p>
        </div>

        <div className="heading-actions">
          <Link to="/jobs" className="button button-secondary">
            <ArrowLeft size={15} />
            Back to Jobs
          </Link>

          <button
            className="button button-secondary"
            onClick={() => void loadDetails()}
            disabled={refreshing || actionLoading}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            Refresh
          </button>

          {canCancel && (
            <button
              className="button button-secondary"
              onClick={() => void handleAction('cancel')}
              disabled={actionLoading}
            >
              <XCircle size={15} />
              Cancel Job
            </button>
          )}

          {canRetry && (
            <button
              className="button button-primary"
              onClick={() => void handleAction('retry')}
              disabled={actionLoading}
            >
              <RotateCcw size={15} />
              Retry Job
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <XOctagon size={17} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="alert alert-success">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
        </div>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Job Summary</h2>
            <p>Current state and execution configuration</p>
          </div>
          <span className={`status-badge ${statusClass(job.status)}`}>
            <span className="status-dot" />
            {job.status.replaceAll('_', ' ')}
          </span>
        </div>

        <div className="metrics-grid">
          <div className="metric-card">
            <span className="metric-label">Task</span>
            <div className="metric-value">{job.task_name}</div>
          </div>
          <div className="metric-card">
            <span className="metric-label">Queue</span>
            <div className="metric-value">{job.queue_name}</div>
          </div>
          <div className="metric-card">
            <span className="metric-label">Priority</span>
            <div className="metric-value">{job.priority}/10</div>
          </div>
          <div className="metric-card">
            <span className="metric-label">Attempts</span>
            <div className="metric-value">
              {job.attempts} / {job.max_attempts}
            </div>
          </div>
        </div>

        <div className="details-grid">
          <div>
            <span className="metric-label">Created</span>
            <p>{formatDate(job.created_at)}</p>
          </div>
          <div>
            <span className="metric-label">Last Updated</span>
            <p>{formatDate(job.updated_at)}</p>
          </div>
          <div>
            <span className="metric-label">Scheduled Run</span>
            <p>{formatDate(job.run_at)}</p>
          </div>
          <div>
            <span className="metric-label">Started</span>
            <p>{formatDate(job.started_at)}</p>
          </div>
          <div>
            <span className="metric-label">Completed</span>
            <p>{formatDate(job.completed_at)}</p>
          </div>
          <div>
            <span className="metric-label">Idempotency Key</span>
            <p>{job.idempotency_key || '—'}</p>
          </div>
        </div>

        {job.last_error && (
          <div className="alert alert-error">
            <XOctagon size={17} />
            <span>{job.last_error}</span>
          </div>
        )}
      </section>

      <JsonPanel title="Job Payload" value={job.payload} />

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Execution Attempts</h2>
            <p>
              {attempts.length} attempt{attempts.length === 1 ? '' : 's'} recorded
            </p>
          </div>
          <Clock3 size={18} />
        </div>

        {attempts.length === 0 ? (
          <div className="table-message">
            No execution attempts have been recorded for this job.
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Attempt</th>
                  <th>Status</th>
                  <th>Worker</th>
                  <th>Started</th>
                  <th>Finished</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => (
                  <tr key={attempt.id}>
                    <td>#{attempt.attempt_number}</td>
                    <td>
                      <span className={`status-badge ${statusClass(attempt.status)}`}>
                        <span className="status-dot" />
                        {attempt.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td>{attempt.worker_id || '—'}</td>
                    <td>{formatDate(attempt.started_at)}</td>
                    <td>{formatDate(attempt.finished_at)}</td>
                    <td>{formatDuration(attempt.duration_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {attempts.map((attempt) => (
        <div key={`${attempt.id}-result`} className="details-grid">
          {attempt.result !== null && (
            <JsonPanel
              title={`Attempt ${attempt.attempt_number} Result`}
              value={attempt.result}
            />
          )}
          {attempt.error_message && (
            <div className="alert alert-error">
              <XOctagon size={17} />
              <span>
                Attempt {attempt.attempt_number}: {attempt.error_message}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
