
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type {
  ExecutionHistoryFilters,
  ExecutionHistoryItem,
  ExecutionStatus,
} from '../types/history'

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

function formatDuration(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  if (value < 1000) return `${Math.round(value)} ms`

  return `${(value / 1000).toFixed(2)} s`
}

function toApiDate(value: string) {
  if (!value) return undefined

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function statusClass(status: string) {
  switch (status) {
    case 'completed':
      return 'completed'
    case 'running':
      return 'running'
    case 'failed':
      return 'dead-letter'
    default:
      return 'pending'
  }
}

function StatusIcon({ status }: { status: string }) {
  if (status === 'completed') return <CheckCircle2 size={15} />
  if (status === 'running') return <Activity size={15} />
  if (status === 'failed') return <XCircle size={15} />

  return <Clock3 size={15} />
}

export default function History() {
  const [items, setItems] = useState<ExecutionHistoryItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [selectedItem, setSelectedItem] =
    useState<ExecutionHistoryItem | null>(null)

  const [status, setStatus] = useState<ExecutionStatus | ''>('')
  const [workerId, setWorkerId] = useState('')
  const [taskName, setTaskName] = useState('')
  const [queueName, setQueueName] = useState('')
  const [startedAfter, setStartedAfter] = useState('')
  const [startedBefore, setStartedBefore] = useState('')
  const [page, setPage] = useState(0)

  const requestSequence = useRef(0)

  const invalidDateRange = Boolean(
    startedAfter &&
      startedBefore &&
      new Date(startedAfter).getTime() > new Date(startedBefore).getTime(),
  )

  const loadHistory = useCallback(async (showRefresh = false) => {
    const requestId = ++requestSequence.current

    if (invalidDateRange) {
      setError('The start date must be earlier than or equal to the end date.')
      setItems([])
      setTotal(0)
      setLoading(false)
      setRefreshing(false)
      return
    }

    if (showRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    setError('')

    const filters: ExecutionHistoryFilters = {
      status,
      worker_id: workerId.trim() || undefined,
      task_name: taskName.trim() || undefined,
      queue_name: queueName.trim() || undefined,
      started_after: toApiDate(startedAfter),
      started_before: toApiDate(startedBefore),
    }

    try {
      const response = await api.getExecutionHistory(
        PAGE_SIZE,
        page * PAGE_SIZE,
        filters,
      )

      if (requestId !== requestSequence.current) return

      setItems(response.items)
      setTotal(response.total)
    } catch (err) {
      if (requestId !== requestSequence.current) return

      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to load execution history. Check the API connection and try again.',
      )
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [
    invalidDateRange,
    page,
    queueName,
    startedAfter,
    startedBefore,
    status,
    taskName,
    workerId,
  ])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadHistory()
    }, 0)

    return () => {
      window.clearTimeout(initialLoad)
      requestSequence.current += 1
    }
  }, [loadHistory])

  const clearFilters = () => {
    setStatus('')
    setWorkerId('')
    setTaskName('')
    setQueueName('')
    setStartedAfter('')
    setStartedBefore('')
    setPage(0)
  }

  const hasFilters = Boolean(
    status ||
      workerId ||
      taskName ||
      queueName ||
      startedAfter ||
      startedBefore,
  )

  const completedOnPage = items.filter(
    (item) => item.status === 'completed',
  ).length

  const failedOnPage = items.filter(
    (item) => item.status === 'failed',
  ).length

  const runningOnPage = items.filter(
    (item) => item.status === 'running',
  ).length

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const firstItem = total === 0 ? 0 : page * PAGE_SIZE + 1
  const lastItem = Math.min(page * PAGE_SIZE + items.length, total)

  function updateFilter<T>(setter: (value: T) => void, value: T) {
    setter(value)
    setPage(0)
  }

  function handleRowKeyDown(
    event: React.KeyboardEvent<HTMLTableRowElement>,
    item: ExecutionHistoryItem,
  ) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setSelectedItem(item)
    }
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <h1>Execution History</h1>
          <p>
            Inspect job execution attempts, outcomes, workers, and timing.
          </p>
        </div>

        <button
          type="button"
          className="secondary-button"
          onClick={() => void loadHistory(true)}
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
            <Activity size={18} />
          </div>
          <div className="metric-label">Total matching executions</div>
          <div className="metric-value">{total.toLocaleString()}</div>
          <div className="metric-description">Across all matching pages</div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <CheckCircle2 size={18} />
          </div>
          <div className="metric-label">Completed on this page</div>
          <div className="metric-value">{completedOnPage}</div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <XCircle size={18} />
          </div>
          <div className="metric-label">Failed on this page</div>
          <div className="metric-value">{failedOnPage}</div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <Clock3 size={18} />
          </div>
          <div className="metric-label">Running on this page</div>
          <div className="metric-value">{runningOnPage}</div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Execution records</h2>
            <p>
              Filter and inspect individual job attempts. All filters are
              applied by the API.
            </p>
          </div>
        </div>

        <div className="filters-bar">
          <select
            value={status}
            onChange={(event) =>
              updateFilter(
                setStatus,
                event.target.value as ExecutionStatus | '',
              )
            }
            aria-label="Filter by execution status"
          >
            <option value="">All statuses</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>

          <input
            type="text"
            placeholder="Worker ID"
            aria-label="Filter by worker ID"
            value={workerId}
            onChange={(event) =>
              updateFilter(setWorkerId, event.target.value)
            }
          />

          <input
            type="text"
            placeholder="Task name"
            aria-label="Filter by task name"
            value={taskName}
            onChange={(event) =>
              updateFilter(setTaskName, event.target.value)
            }
          />

          <input
            type="text"
            placeholder="Queue name"
            aria-label="Filter by queue name"
            value={queueName}
            onChange={(event) =>
              updateFilter(setQueueName, event.target.value)
            }
          />

          {hasFilters && (
            <button
              type="button"
              className="text-button"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="filters-bar history-date-filters">
          <label className="filter-date">
            <span>Started after</span>
            <input
              type="datetime-local"
              value={startedAfter}
              onChange={(event) =>
                updateFilter(setStartedAfter, event.target.value)
              }
            />
          </label>

          <label className="filter-date">
            <span>Started before</span>
            <input
              type="datetime-local"
              value={startedBefore}
              min={startedAfter || undefined}
              onChange={(event) =>
                updateFilter(setStartedBefore, event.target.value)
              }
            />
          </label>
        </div>

        {invalidDateRange && (
          <div className="error-banner" role="alert">
            <AlertCircle size={16} />
            The start date must be earlier than or equal to the end date.
          </div>
        )}

        {error && !invalidDateRange && (
          <div className="error-banner" role="alert">
            <AlertCircle size={16} />
            {error}
            <button
              type="button"
              className="text-button"
              onClick={() => void loadHistory(true)}
              disabled={refreshing}
            >
              Retry
            </button>
          </div>
        )}

        <div className="table-wrapper">
          <table className="data-table jobs-table">
            <thead>
              <tr>
                <th>Execution</th>
                <th>Task</th>
                <th>Queue</th>
                <th>Attempt</th>
                <th>Worker</th>
                <th>Status</th>
                <th>Duration</th>
                <th>Started</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8}>
                    <div className="table-message">
                      Loading execution history...
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="table-message">
                      {error && !invalidDateRange
  ? 'Execution history could not be loaded.'
  : 'No execution records match these filters.'}
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className="clickable-row"
                    tabIndex={0}
                    aria-label={`View execution details for ${item.task_name}, attempt ${item.attempt_number}`}
                    onClick={() => setSelectedItem(item)}
                    onKeyDown={(event) => handleRowKeyDown(event, item)}
                  >
                    <td>
                      <span className="table-primary">
                        #{item.attempt_number}
                      </span>
                      <span className="table-secondary">
                        {item.job_id.slice(0, 8)}...
                      </span>
                    </td>

                    <td>{item.task_name}</td>
                    <td>{item.queue_name}</td>
                    <td>{item.attempt_number}</td>

                    <td>
                      {item.worker_id ? (
                        <Link
                          to={`/workers/${encodeURIComponent(item.worker_id)}`}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          {item.worker_id}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td>
                      <span className={`status-badge ${statusClass(item.status)}`}>
                        <StatusIcon status={item.status} />
                        {item.status.replaceAll('_', ' ')}
                      </span>
                    </td>

                    <td>{formatDuration(item.duration_ms)}</td>
                    <td>{formatDate(item.started_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination">
          <span>
            Showing {firstItem}–{lastItem} of {total}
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

      {selectedItem && (
        <div
          className="modal-overlay"
          role="presentation"
          onClick={() => setSelectedItem(null)}
        >
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="execution-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <div>
                <h2 id="execution-detail-title">Execution details</h2>
                <p>Attempt #{selectedItem.attempt_number}</p>
              </div>

              <button
                type="button"
                className="icon-button"
                aria-label="Close execution details"
                onClick={() => setSelectedItem(null)}
              >
                <XCircle size={19} />
              </button>
            </div>

            <div className="detail-grid">
              <div>
                <span>Job ID</span>
                <strong>{selectedItem.job_id}</strong>
              </div>
              <div>
                <span>Task</span>
                <strong>{selectedItem.task_name}</strong>
              </div>
              <div>
                <span>Queue</span>
                <strong>{selectedItem.queue_name}</strong>
              </div>
              <div>
                <span>Worker</span>
                <strong>{selectedItem.worker_id || '—'}</strong>
              </div>
              <div>
                <span>Status</span>
                <strong>{selectedItem.status}</strong>
              </div>
              <div>
                <span>Duration</span>
                <strong>{formatDuration(selectedItem.duration_ms)}</strong>
              </div>
              <div>
                <span>Started</span>
                <strong>{formatDate(selectedItem.started_at)}</strong>
              </div>
              <div>
                <span>Finished</span>
                <strong>{formatDate(selectedItem.finished_at)}</strong>
              </div>
            </div>

            {selectedItem.error_message && (
              <div className="detail-section">
                <h3>Error message</h3>
                <pre className="code-block error-text">
                  {selectedItem.error_message}
                </pre>
              </div>
            )}

            {selectedItem.result !== null &&
              selectedItem.result !== undefined && (
                <div className="detail-section">
                  <h3>Execution result</h3>
                  <pre className="code-block">
                    {JSON.stringify(selectedItem.result, null, 2)}
                  </pre>
                </div>
              )}

            <div className="modal-footer">
              <Link
                className="secondary-button"
                to={`/jobs/${encodeURIComponent(selectedItem.job_id)}`}
              >
                View job details
              </Link>

              <button
                type="button"
                className="primary-button"
                onClick={() => setSelectedItem(null)}
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
