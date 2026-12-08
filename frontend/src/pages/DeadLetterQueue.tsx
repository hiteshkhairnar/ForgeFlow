
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { Job } from '../types/job'

const PAGE_SIZE = 20

function formatDate(value: string | null | undefined) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export default function DeadLetterQueue() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const requestSequence = useRef(0)

  const loadJobs = useCallback(async (showRefresh = false) => {
    const requestId = ++requestSequence.current

    if (showRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    setError('')

    try {
      const response = await api.getDeadLetterJobs(
        PAGE_SIZE,
        page * PAGE_SIZE,
      )

      if (requestId !== requestSequence.current) return

      const lastValidPage = Math.max(
        0,
        Math.ceil(response.total / PAGE_SIZE) - 1,
      )

      if (page > lastValidPage) {
        setTotal(response.total)
        setPage(lastValidPage)
        return
      }

      setJobs(response.items)
      setTotal(response.total)
    } catch (err) {
      if (requestId !== requestSequence.current) return

      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load dead-letter jobs. Check the API connection and try again.',
      )
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [page])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadJobs()
    }, 0)

    return () => {
      window.clearTimeout(initialLoad)
      requestSequence.current += 1
    }
  }, [loadJobs])

  async function handleRetry(job: Job) {
    const confirmed = window.confirm(
      `Retry job ${job.id} (${job.task_name})? It will be returned to the queue for execution.`,
    )

    if (!confirmed) return

    setRetryingJobId(job.id)
    setError('')
    setNotice('')

    try {
      await api.retryJob(job.id)

      setNotice(
        `Job ${job.id.slice(0, 8)} was successfully scheduled for retry.`,
      )

      await loadJobs(true)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to retry this job. Please try again.',
      )
    } finally {
      setRetryingJobId(null)
    }
  }

  async function handleRefresh() {
    setNotice('')
    await loadJobs(true)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const firstItem = total === 0 ? 0 : page * PAGE_SIZE + 1
  const lastItem = Math.min(page * PAGE_SIZE + jobs.length, total)

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <h1>Dead Letter Queue</h1>
          <p>
            Investigate jobs that exhausted their retry attempts and decide
            when they are safe to retry.
          </p>
        </div>

        <button
          type="button"
          className="secondary-button"
          onClick={() => void handleRefresh()}
          disabled={refreshing || loading}
        >
          <RefreshCw
            size={16}
            className={refreshing ? 'spin' : ''}
          />
          Refresh
        </button>
      </div>

      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-icon">
            <ShieldAlert size={18} />
          </div>
          <div className="metric-label">Dead-letter jobs</div>
          <div className="metric-value">
            {loading ? '—' : total.toLocaleString()}
          </div>
          <div className="metric-description">
            Total jobs currently in this queue
          </div>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
          >
            Retry loading
          </button>
        </div>
      )}

      {notice && (
        <div className="success-banner" role="status">
          {notice}
          <button
            type="button"
            className="text-button"
            onClick={() => setNotice('')}
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Failed jobs requiring attention</h2>
            <p>
              Review the failure reason and attempt history before retrying.
            </p>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="data-table jobs-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Task</th>
                <th>Queue</th>
                <th>Priority</th>
                <th>Attempts</th>
                <th>Last error</th>
                <th>Last updated</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8}>
                    <div className="table-message">
                      Loading dead-letter jobs...
                    </div>
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="table-message">
                      {error
                        ? 'Dead-letter jobs could not be loaded.'
                        : 'No jobs are currently in the dead-letter queue.'}
                    </div>
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link
                        to={`/jobs/${encodeURIComponent(job.id)}`}
                        className="table-primary"
                      >
                        {job.id.slice(0, 8)}...
                      </Link>
                      <span className="table-secondary">
                        Created: {formatDate(job.created_at)}
                      </span>
                    </td>

                    <td>{job.task_name}</td>
                    <td>{job.queue_name}</td>
                    <td>{job.priority}/10</td>
                    <td>
                      {job.attempts} / {job.max_attempts}
                    </td>
                    <td>
                      <span
                        className="error-preview"
                        title={job.last_error || 'No error message recorded'}
                      >
                        {job.last_error || 'No error recorded'}
                      </span>
                    </td>
                    <td>{formatDate(job.updated_at)}</td>
                    <td>
                      <div className="table-actions">
                        <Link
                          to={`/jobs/${encodeURIComponent(job.id)}`}
                          className="secondary-button"
                        >
                          Details
                        </Link>

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => void handleRetry(job)}
                          disabled={retryingJobId !== null || loading}
                        >
                          <RotateCcw size={14} />
                          {retryingJobId === job.id
                            ? 'Retrying...'
                            : 'Retry'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination">
          <span>
            Showing {firstItem}–{lastItem} of {total.toLocaleString()}
          </span>

          <div className="pagination-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={page === 0 || loading}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
            >
              <ChevronLeft size={16} />
              Previous
            </button>

            <span>
              Page {page + 1} of {totalPages}
            </span>

            <button
              type="button"
              className="secondary-button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
