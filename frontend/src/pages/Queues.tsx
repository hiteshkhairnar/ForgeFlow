
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Pause,
  Play,
  RefreshCw,
  XCircle,
} from 'lucide-react'

import { api } from '../api/client'
import type { QueueSummary } from '../types/queue'
import type { Job, JobStatus } from '../types/job'

const PAGE_SIZE = 20

const statuses: Array<{ label: string; value: JobStatus | 'all' }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Running', value: 'running' },
  { label: 'Retrying', value: 'retrying' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dead letter', value: 'dead_letter' },
  { label: 'Cancelled', value: 'cancelled' },
]

function formatDate(value: string | null) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function statusClass(status: string) {
  return status.replaceAll('_', '-')
}

export default function Queues() {
  const navigate = useNavigate()

  const [queues, setQueues] = useState<QueueSummary[]>([])
  const [selectedQueue, setSelectedQueue] = useState<string | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [jobTotal, setJobTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all')

  const [loading, setLoading] = useState(true)
  const [jobsLoading, setJobsLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const queueRequestSequence = useRef(0)
  const jobsRequestSequence = useRef(0)

  const loadQueues = useCallback(async (showRefresh = false) => {
    const requestId = ++queueRequestSequence.current

    if (showRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    try {
      const response = await api.getQueues()

      if (requestId !== queueRequestSequence.current) return

      setQueues(response.items)

      setSelectedQueue((current) => {
        if (
          current &&
          response.items.some((queue) => queue.queue_name === current)
        ) {
          return current
        }

        return response.items[0]?.queue_name ?? null
      })

      setError(null)
    } catch (err) {
      if (requestId !== queueRequestSequence.current) return

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load queues from the API.',
      )
    } finally {
      if (requestId === queueRequestSequence.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  const loadQueueJobs = useCallback(async () => {
    const requestId = ++jobsRequestSequence.current

    if (!selectedQueue) {
      setJobs([])
      setJobTotal(0)
      setJobsLoading(false)
      return
    }

    setJobsLoading(true)

    try {
      const response = await api.getQueueJobs(
        selectedQueue,
        PAGE_SIZE,
        offset,
        statusFilter === 'all' ? undefined : statusFilter,
      )

      if (requestId !== jobsRequestSequence.current) return

      setJobs(response.items)
      setJobTotal(response.total)
    } catch (err) {
      if (requestId !== jobsRequestSequence.current) return

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load jobs for this queue.',
      )
    } finally {
      if (requestId === jobsRequestSequence.current) {
        setJobsLoading(false)
      }
    }
  }, [selectedQueue, offset, statusFilter])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadQueues()
    }, 0)

    return () => {
      window.clearTimeout(initialLoad)
      queueRequestSequence.current += 1
    }
  }, [loadQueues])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadQueueJobs()
    }, 0)

    return () => {
      window.clearTimeout(initialLoad)
      jobsRequestSequence.current += 1
    }
  }, [loadQueueJobs])

  const selected = queues.find(
    (queue) => queue.queue_name === selectedQueue,
  ) ?? null

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(jobTotal / PAGE_SIZE))
  const firstItem = jobTotal === 0 ? 0 : offset + 1
  const lastItem = Math.min(offset + jobs.length, jobTotal)

  async function handleRefresh() {
    setError(null)
    setNotice(null)

    await Promise.all([
      loadQueues(true),
      loadQueueJobs(),
    ])
  }

  async function handleQueueAction(queue: QueueSummary) {
    const action = queue.is_paused ? 'resume' : 'pause'

    const confirmed = window.confirm(
      `${action === 'pause' ? 'Pause' : 'Resume'} queue "${queue.queue_name}"?`,
    )

    if (!confirmed) return

    setActionLoading(true)
    setNotice(null)
    setError(null)

    try {
      const response =
        action === 'pause'
          ? await api.pauseQueue(queue.queue_name)
          : await api.resumeQueue(queue.queue_name)

      setNotice(response.message)
      await loadQueues(true)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Unable to ${action} this queue.`,
      )
    } finally {
      setActionLoading(false)
    }
  }

  function selectQueue(queueName: string) {
    if (queueName === selectedQueue) return

    setSelectedQueue(queueName)
    setOffset(0)
    setStatusFilter('all')
    setNotice(null)
    setError(null)
  }

  function changePage(nextOffset: number) {
    setOffset(Math.max(0, nextOffset))
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <Activity size={13} />
            QUEUE MANAGEMENT
          </div>
          <h1>Queues</h1>
          <p>
            Monitor workload distribution and control job processing queues.
          </p>
        </div>

        <div className="heading-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => void handleRefresh()}
            disabled={refreshing || loading}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            Refresh
          </button>
        </div>
      </div>

      <section className="metrics-grid jobs-summary-grid">
        <article className="metric-card">
          <div className="metric-top">
            <span>Total queues</span>
            <span className="metric-icon blue">
              <Activity size={18} />
            </span>
          </div>
          <div className="metric-value">
            {loading ? '—' : queues.length}
          </div>
          <div className="metric-description">Registered queues</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Active queues</span>
            <span className="metric-icon green">
              <Play size={18} />
            </span>
          </div>
          <div className="metric-value">
            {queues.filter((queue) => !queue.is_paused).length}
          </div>
          <div className="metric-description">Not paused</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Paused queues</span>
            <span className="metric-icon amber">
              <Pause size={18} />
            </span>
          </div>
          <div className="metric-value">
            {queues.filter((queue) => queue.is_paused).length}
          </div>
          <div className="metric-description">Processing paused</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Total queue depth</span>
            <span className="metric-icon purple">
              <Clock3 size={18} />
            </span>
          </div>
          <div className="metric-value">
            {queues.reduce((sum, queue) => sum + queue.queue_depth, 0).toLocaleString()}
          </div>
          <div className="metric-description">Reported queue depth</div>
        </article>
      </section>

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={18} />
          <div>
            <strong>Queue request failed</strong>
            <p>{error}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            <XCircle size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="jobs-notice" role="status">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
          >
            <XCircle size={16} />
          </button>
        </div>
      )}

      <section className="panel jobs-panel">
        <div className="panel-header">
          <div>
            <h2>Registered Queues</h2>
            <p>
              Select a queue to inspect its workload and processing state.
            </p>
          </div>
          <span className="panel-period">
            {queues.length} QUEUES
          </span>
        </div>

        <div className="table-scroll">
          <table className="jobs-table">
            <thead>
              <tr>
                <th>QUEUE</th>
                <th>TOTAL JOBS</th>
                <th>PENDING</th>
                <th>RUNNING</th>
                <th>RETRYING</th>
                <th>COMPLETED</th>
                <th>DEAD LETTER</th>
                <th>CANCELLED</th>
                <th>STATE</th>
                <th>ACTION</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} className="table-message">
                    Loading queues...
                  </td>
                </tr>
              ) : queues.length === 0 ? (
                <tr>
                  <td colSpan={10} className="table-message">
                    No queues have been registered yet. Create a job to
                    initialize a queue.
                  </td>
                </tr>
              ) : (
                queues.map((queue) => (
                  <tr
                    key={queue.queue_name}
                    className={
                      selectedQueue === queue.queue_name
                        ? 'queue-selected-row'
                        : ''
                    }
                  >
                    <td>
                      <button
                        type="button"
                        className="text-button queue-select-button"
                        aria-pressed={selectedQueue === queue.queue_name}
                        onClick={() => selectQueue(queue.queue_name)}
                      >
                        <Activity size={15} />
                        {queue.queue_name}
                      </button>
                    </td>
                    <td>{queue.total_jobs.toLocaleString()}</td>
                    <td>{queue.pending_jobs.toLocaleString()}</td>
                    <td>{queue.running_jobs.toLocaleString()}</td>
                    <td>{queue.retrying_jobs.toLocaleString()}</td>
                    <td>{queue.completed_jobs.toLocaleString()}</td>
                    <td>{queue.dead_letter_jobs.toLocaleString()}</td>
                    <td>{queue.cancelled_jobs.toLocaleString()}</td>
                    <td>
                      <span
                        className={`status-badge ${
                          queue.is_paused ? 'dead-letter' : 'completed'
                        }`}
                      >
                        <span />
                        {queue.is_paused ? 'Paused' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button queue-action-button"
                        disabled={actionLoading}
                        onClick={() => void handleQueueAction(queue)}
                      >
                        {queue.is_paused ? (
                          <>
                            <Play size={13} />
                            Resume
                          </>
                        ) : (
                          <>
                            <Pause size={13} />
                            Pause
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel jobs-panel queue-jobs-panel">
        <div className="panel-header">
          <div>
            <h2>
              {selectedQueue
                ? `Jobs in ${selectedQueue}`
                : 'Queue Jobs'}
            </h2>
            <p>
              Inspect individual jobs belonging to the selected queue.
            </p>
          </div>
          {selected && (
            <span className="panel-period">
              {selected.queue_depth.toLocaleString()} QUEUE DEPTH
            </span>
          )}
        </div>

        <div className="jobs-toolbar jobs-page-toolbar">
          <select
            className="jobs-status-select"
            aria-label="Filter queue jobs by status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as JobStatus | 'all')
              setOffset(0)
            }}
            disabled={!selectedQueue}
          >
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>

          {statusFilter !== 'all' && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setStatusFilter('all')
                setOffset(0)
              }}
            >
              Clear filter
            </button>
          )}
        </div>

        <div className="table-scroll">
          <table className="jobs-table">
            <thead>
              <tr>
                <th>JOB</th>
                <th>STATUS</th>
                <th>PRIORITY</th>
                <th>ATTEMPTS</th>
                <th>CREATED</th>
                <th>ACTIONS</th>
              </tr>
            </thead>

            <tbody>
              {jobsLoading ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    Loading jobs for this queue...
                  </td>
                </tr>
              ) : !selectedQueue ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    Select a queue above to inspect its jobs.
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    No jobs match this queue and status filter.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div className="job-name">
                        <span className="job-icon">
                          <Activity size={15} />
                        </span>
                        <div>
                          <strong>{job.task_name}</strong>
                          <small title={job.id}>
                            {job.id.slice(0, 8)}...
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`status-badge ${statusClass(job.status)}`}
                      >
                        <span />
                        {job.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td>{job.priority}/10</td>
                    <td>
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td className="date-cell">
                      {formatDate(job.created_at)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        title="View job details"
                        aria-label={`View ${job.task_name}`}
                        onClick={() => navigate(`/jobs/${job.id}`)}
                      >
                        <Activity size={15} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer jobs-pagination">
          <span>
            Showing {firstItem}–{lastItem} of {jobTotal} jobs
          </span>

          <div className="pagination-controls">
            <button
              type="button"
              className="secondary-button"
              disabled={offset === 0 || jobsLoading}
              onClick={() => changePage(offset - PAGE_SIZE)}
            >
              <ArrowLeft size={14} />
              Previous
            </button>

            <span>
              Page {currentPage} of {totalPages}
            </span>

            <button
              type="button"
              className="secondary-button"
              disabled={offset + PAGE_SIZE >= jobTotal || jobsLoading}
              onClick={() => changePage(offset + PAGE_SIZE)}
            >
              Next
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
