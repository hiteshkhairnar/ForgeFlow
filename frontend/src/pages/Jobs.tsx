
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Eye,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react'

import { api } from '../api/client'
import type { Job, JobStatus, JobListFilters, JobMetrics } from '../types/job'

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

function statusClass(status: string) {
  return status.replaceAll('_', '-')
}

function formatDate(value: string) {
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

function priorityLabel(priority: number) {
  if (priority >= 8) return 'High'
  if (priority >= 4) return 'Normal'
  return 'Low'
}

function toApiDate(value: string, endOfDay = false) {
  if (!value) return undefined

  const date = new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`)
  return date.toISOString()
}

export default function Jobs() {
  const navigate = useNavigate()

  const [jobs, setJobs] = useState<Job[]>([])
  const [metrics, setMetrics] = useState<JobMetrics | null>(null)
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all')
  const [queueFilter, setQueueFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [taskFilter, setTaskFilter] = useState('')
  const [createdAfter, setCreatedAfter] = useState('')
  const [createdBefore, setCreatedBefore] = useState('')
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [actionJobId, setActionJobId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const filters = useMemo<JobListFilters>(() => ({
    search: search.trim() || undefined,
    status: statusFilter === 'all' ? undefined : statusFilter,
    queue_name: queueFilter.trim() || undefined,
    priority: priorityFilter ? Number(priorityFilter) : undefined,
    task_name: taskFilter.trim() || undefined,
    created_after: toApiDate(createdAfter),
    created_before: toApiDate(createdBefore, true),
  }), [
    search,
    statusFilter,
    queueFilter,
    priorityFilter,
    taskFilter,
    createdAfter,
    createdBefore,
  ])

  const activeFilterCount = [
    search,
    statusFilter !== 'all' ? statusFilter : '',
    queueFilter,
    priorityFilter,
    taskFilter,
    createdAfter,
    createdBefore,
  ].filter(Boolean).length

  const loadJobs = useCallback(async (showRefresh = false) => {
    if (showRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    try {
      const [response, metricsResponse] = await Promise.all([
        api.getJobs(PAGE_SIZE, offset, filters),
        api.getMetrics(),
      ])

      setJobs(response.items)
      setTotal(response.total)
      setMetrics(metricsResponse)
      setError(null)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load jobs from the API.',
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [offset, filters])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setSearch(searchInput.trim())
      setOffset(0)
    }, 350)

    return () => window.clearTimeout(timeout)
  }, [searchInput])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadJobs()
    }, 0)

    return () => window.clearTimeout(initialLoad)
  }, [loadJobs])

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const firstItem = total === 0 ? 0 : offset + 1
  const lastItem = Math.min(offset + jobs.length, total)

  function updateFilter<T>(
    setter: (value: T) => void,
    value: T,
  ) {
    setter(value)
    setOffset(0)
  }

  function clearFilters() {
    setSearchInput('')
    setSearch('')
    setStatusFilter('all')
    setQueueFilter('')
    setPriorityFilter('')
    setTaskFilter('')
    setCreatedAfter('')
    setCreatedBefore('')
    setOffset(0)
  }

  async function handleCancel(job: Job) {
    if (!window.confirm(`Cancel job "${job.task_name}"?`)) return

    setActionJobId(job.id)
    setNotice(null)

    try {
      await api.cancelJob(job.id)
      setNotice(`Job "${job.task_name}" was cancelled.`)
      await loadJobs(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel job.')
    } finally {
      setActionJobId(null)
    }
  }

  async function handleRetry(job: Job) {
    if (!window.confirm(`Manually retry "${job.task_name}"?`)) return

    setActionJobId(job.id)
    setNotice(null)

    try {
      await api.retryJob(job.id)
      setNotice(`Job "${job.task_name}" was queued for retry.`)
      await loadJobs(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to retry job.')
    } finally {
      setActionJobId(null)
    }
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <Activity size={13} />
            JOB MANAGEMENT
          </div>
          <h1>Jobs</h1>
          <p>Inspect, manage and control jobs in your orchestration system.</p>
        </div>

        <div className="heading-actions">
          <button
            className="secondary-button"
            onClick={() => void loadJobs(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            Refresh
          </button>

          <button
            className="primary-button"
            onClick={() => navigate('/jobs/new')}
          >
            <Plus size={16} />
            Create Job
          </button>
        </div>
      </div>

      <section className="metrics-grid jobs-summary-grid">
        <article className="metric-card">
          <div className="metric-top">
            <span>Total jobs</span>
            <span className="metric-icon blue"><Activity size={18} /></span>
          </div>
          <div className="metric-value">
            {metrics ? metrics.total_jobs.toLocaleString() : '—'}
          </div>
          <div className="metric-description">Across the entire system</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Running jobs</span>
            <span className="metric-icon green"><Activity size={18} /></span>
          </div>
          <div className="metric-value">
            {metrics ? metrics.running_jobs.toLocaleString() : '—'}
          </div>
          <div className="metric-description">System-wide executions</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Completed jobs</span>
            <span className="metric-icon purple"><Activity size={18} /></span>
          </div>
          <div className="metric-value">
            {metrics ? metrics.completed_jobs.toLocaleString() : '—'}
          </div>
          <div className="metric-description">Successfully completed</div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Dead letter jobs</span>
            <span className="metric-icon amber"><ShieldAlert size={18} /></span>
          </div>
          <div className="metric-value">
            {metrics ? metrics.dead_letter_jobs.toLocaleString() : '—'}
          </div>
          <div className="metric-description">Require attention</div>
        </article>
      </section>

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={18} />
          <div>
            <strong>Jobs request failed</strong>
            <p>{error}</p>
          </div>
          <button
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
          <Activity size={17} />
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
          >
            <XCircle size={16} />
          </button>
        </div>
      )}

      <section className="panel jobs-panel">
        <div className="panel-header jobs-panel-header">
          <div>
            <h2>All Jobs</h2>
            <p>Search and filter all recorded jobs across the system.</p>
          </div>

          <span className="panel-period">
            {total.toLocaleString()} MATCHING RECORDS
          </span>
        </div>

        <div className="jobs-toolbar jobs-page-toolbar">
          <div className="search-field jobs-search-field">
            <Search size={15} />
            <input
              aria-label="Search all jobs"
              placeholder="Search task, queue or job ID..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            {searchInput && (
              <button
                type="button"
                className="icon-button"
                aria-label="Clear search"
                onClick={() => setSearchInput('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            className="jobs-status-select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) =>
              updateFilter(
                setStatusFilter,
                event.target.value as JobStatus | 'all',
              )
            }
          >
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>

          <button
            className="secondary-button"
            type="button"
            onClick={() => setAdvancedFiltersOpen((open) => !open)}
          >
            <CalendarDays size={14} />
            More filters
            {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>

          {activeFilterCount > 0 && (
            <button className="text-button" onClick={clearFilters}>
              Clear all
            </button>
          )}
        </div>

        {advancedFiltersOpen && (
          <div className="jobs-page-toolbar jobs-advanced-filters">
            <input
              className="jobs-filter-input"
              aria-label="Filter by queue"
              placeholder="Queue name"
              value={queueFilter}
              onChange={(event) => updateFilter(setQueueFilter, event.target.value)}
            />

            <input
              className="jobs-filter-input"
              aria-label="Filter by task"
              placeholder="Task name"
              value={taskFilter}
              onChange={(event) => updateFilter(setTaskFilter, event.target.value)}
            />

            <select
              className="jobs-status-select"
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(event) => updateFilter(setPriorityFilter, event.target.value)}
            >
              <option value="">All priorities</option>
              {Array.from({ length: 10 }, (_, index) => index + 1).map((priority) => (
                <option key={priority} value={priority}>
                  Priority {priority}
                </option>
              ))}
            </select>

            <label className="jobs-date-filter">
              <span>Created after</span>
              <input
                type="date"
                value={createdAfter}
                onChange={(event) => updateFilter(setCreatedAfter, event.target.value)}
              />
            </label>

            <label className="jobs-date-filter">
              <span>Created before</span>
              <input
                type="date"
                value={createdBefore}
                min={createdAfter || undefined}
                onChange={(event) => updateFilter(setCreatedBefore, event.target.value)}
              />
            </label>
          </div>
        )}

        <div className="table-scroll">
          <table className="jobs-table">
            <thead>
              <tr>
                <th>JOB</th>
                <th>QUEUE</th>
                <th>STATUS</th>
                <th>PRIORITY</th>
                <th>ATTEMPTS</th>
                <th>CREATED</th>
                <th>ACTIONS</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="table-message">
                    Loading jobs from the ForgeFlow API...
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="table-message">
                    {activeFilterCount > 0
                      ? 'No jobs match the selected filters.'
                      : 'No jobs have been recorded yet. Create your first job.'}
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div className="job-name">
                        <span className="job-icon"><Activity size={15} /></span>
                        <div>
                          <strong>{job.task_name}</strong>
                          <small title={job.id}>{job.id.slice(0, 8)}...</small>
                        </div>
                      </div>
                    </td>

                    <td><span className="queue-label">{job.queue_name}</span></td>

                    <td>
                      <span className={`status-badge ${statusClass(job.status)}`}>
                        <span />
                        {job.status.replaceAll('_', ' ')}
                      </span>
                    </td>

                    <td>
                      <span className="priority-value">
                        {priorityLabel(job.priority)}
                        <small>{job.priority}/10</small>
                      </span>
                    </td>

                    <td>{job.attempts}/{job.max_attempts}</td>
                    <td className="date-cell">{formatDate(job.created_at)}</td>

                    <td>
                      <div className="jobs-row-actions">
                        <button
                          className="icon-button"
                          title="View job details"
                          aria-label={`View ${job.task_name}`}
                          onClick={() => navigate(`/jobs/${job.id}`)}
                        >
                          <Eye size={15} />
                        </button>

                        {(job.status === 'pending' || job.status === 'retrying') && (
                          <button
                            className="icon-button"
                            title="Cancel job"
                            aria-label={`Cancel ${job.task_name}`}
                            disabled={actionJobId === job.id}
                            onClick={() => void handleCancel(job)}
                          >
                            <XCircle size={15} />
                          </button>
                        )}

                        {job.status === 'dead_letter' && (
                          <button
                            className="icon-button"
                            title="Manually retry job"
                            aria-label={`Retry ${job.task_name}`}
                            disabled={actionJobId === job.id}
                            onClick={() => void handleRetry(job)}
                          >
                            <RotateCcw size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer jobs-pagination">
          <span>
            Showing {firstItem}–{lastItem} of {total} matching jobs
          </span>

          <div className="pagination-controls">
            <button
              className="secondary-button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
            >
              <ArrowLeft size={14} />
              Previous
            </button>

            <span>Page {currentPage} of {totalPages}</span>

            <button
              className="secondary-button"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => setOffset((current) => current + PAGE_SIZE)}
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
