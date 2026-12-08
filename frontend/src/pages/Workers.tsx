
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock3,
  Cpu,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react'

import { api } from '../api/client'
import type { Worker } from '../types/worker'

const REFRESH_INTERVAL = 10_000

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
    second: '2-digit',
  })
}

function timeAgo(value: string | null, now: number) {
  if (!value) return 'Never'

  const timestamp = new Date(value).getTime()

  if (Number.isNaN(timestamp)) return 'Unknown'

  const seconds = Math.max(
    0,
    Math.floor((now - timestamp) / 1000),
  )

  if (seconds < 60) return `${seconds}s ago`

  const minutes = Math.floor(seconds / 60)

  if (minutes < 60) return `${minutes}m ago`

  const hours = Math.floor(minutes / 60)

  if (hours < 24) return `${hours}h ago`

  return `${Math.floor(hours / 24)}d ago`
}

function shortWorkerId(workerId: string) {
  if (workerId.length <= 28) return workerId

  return `${workerId.slice(0, 25)}...`
}

export default function Workers() {
  const navigate = useNavigate()

  const [workers, setWorkers] = useState<Worker[]>([])
  const [total, setTotal] = useState(0)
  const [online, setOnline] = useState(0)
  const [offline, setOffline] = useState(0)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)

  const requestInProgress = useRef(false)
  const requestSequence = useRef(0)
  const mounted = useRef(false)
  const hasLoaded = useRef(false)

  const loadWorkers = useCallback(async (manual = false) => {
    if (requestInProgress.current || !mounted.current) {
      return
    }

    requestInProgress.current = true

    const requestId = ++requestSequence.current

    if (manual) {
      setRefreshing(true)
    } else if (!hasLoaded.current) {
      setLoading(true)
    }

    try {
      const response = await api.getWorkers()

      if (
        !mounted.current ||
        requestId !== requestSequence.current
      ) {
        return
      }

      hasLoaded.current = true

      setWorkers(response.items)
      setTotal(response.total)
      setOnline(response.online)
      setOffline(response.offline)
      setLastUpdated(new Date().toISOString())
      setError(null)
    } catch (err) {
      if (
        !mounted.current ||
        requestId !== requestSequence.current
      ) {
        return
      }

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load workers from the API.',
      )
    } finally {
      if (
        mounted.current &&
        requestId === requestSequence.current
      ) {
        requestInProgress.current = false
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    mounted.current = true

    const initialLoad = window.setTimeout(() => {
      void loadWorkers()
    }, 0)

    const interval = window.setInterval(() => {
      void loadWorkers()
    }, REFRESH_INTERVAL)

    const clockInterval = window.setInterval(() => {
      setCurrentTime(Date.now())
    }, 1000)

    return () => {
      mounted.current = false
      requestSequence.current += 1

      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
      window.clearInterval(clockInterval)
    }
  }, [loadWorkers])

  const activeExecutions = workers.filter(
    (worker) => worker.is_online && worker.current_job_id,
  ).length

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <Activity size={13} />
            EXECUTION INFRASTRUCTURE
          </div>

          <h1>Workers</h1>

          <p>
            Monitor worker processes, heartbeat activity and
            current execution assignments.
          </p>
        </div>

        <div className="heading-actions">
          <button
            className="secondary-button"
            onClick={() => void loadWorkers(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      <section className="metrics-grid workers-metrics-grid">
        <article className="metric-card">
          <div className="metric-top">
            <span>Total workers</span>
            <span className="metric-icon blue">
              <Server size={18} />
            </span>
          </div>

          <div className="metric-value">
            {loading ? '—' : total.toLocaleString()}
          </div>

          <div className="metric-description">
            Registered worker processes
          </div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Online workers</span>
            <span className="metric-icon green">
              <Activity size={18} />
            </span>
          </div>

          <div className="metric-value">
            {loading ? '—' : online.toLocaleString()}
          </div>

          <div className="metric-description">
            Sending recent heartbeats
          </div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Offline workers</span>
            <span className="metric-icon amber">
              <AlertTriangle size={18} />
            </span>
          </div>

          <div className="metric-value">
            {loading ? '—' : offline.toLocaleString()}
          </div>

          <div className="metric-description">
            Not currently reporting online
          </div>
        </article>

        <article className="metric-card">
          <div className="metric-top">
            <span>Active executions</span>
            <span className="metric-icon purple">
              <Cpu size={18} />
            </span>
          </div>

          <div className="metric-value">
            {loading ? '—' : activeExecutions}
          </div>

          <div className="metric-description">
            Online workers processing jobs
          </div>
        </article>
      </section>

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={18} />

          <div>
            <strong>Workers request failed</strong>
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

      <section className="panel workers-panel">
        <div className="panel-header workers-panel-header">
          <div>
            <h2>Registered Workers</h2>
            <p>
              Worker processes registered with the ForgeFlow
              orchestration system.
            </p>
          </div>

          <div className="workers-live-indicator">
            <span />
            AUTO-REFRESH · 10 SEC
          </div>
        </div>

        <div className="workers-table-scroll">
          <table className="workers-table">
            <thead>
              <tr>
                <th>WORKER</th>
                <th>STATUS</th>
                <th>CURRENT JOB</th>
                <th>LAST HEARTBEAT</th>
                <th>STARTED</th>
                <th />
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    Loading worker registry...
                  </td>
                </tr>
              ) : workers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    No workers have registered yet. Start a
                    ForgeFlow worker process to see it here.
                  </td>
                </tr>
              ) : (
                workers.map((worker) => (
                  <tr key={worker.worker_id}>
                    <td>
                      <div className="worker-identity">
                        <span className="worker-avatar">
                          <Server size={16} />
                        </span>

                        <div>
                          <strong>{worker.hostname}</strong>
                          <small title={worker.worker_id}>
                            {shortWorkerId(worker.worker_id)}
                          </small>
                          <small>PID: {worker.process_id}</small>
                        </div>
                      </div>
                    </td>

                    <td>
                      <span
                        className={`status-badge ${
                          worker.is_online ? 'completed' : 'dead-letter'
                        }`}
                      >
                        <span />
                        {worker.is_online ? 'Online' : 'Offline'}
                      </span>
                    </td>

                    <td>
                      {worker.current_job_id ? (
                        <Link
                          className="worker-job-link"
                          to={`/jobs/${worker.current_job_id}`}
                          title={worker.current_job_id}
                        >
                          {worker.current_job_id.slice(0, 8)}...
                        </Link>
                      ) : (
                        <span className="worker-muted">Idle</span>
                      )}
                    </td>

                    <td>
                      <div className="worker-heartbeat">
                        <Clock3 size={14} />
                        <span>
                          {timeAgo(
                            worker.last_heartbeat_at,
                            currentTime,
                          )}
                        </span>
                      </div>
                    </td>

                    <td className="date-cell">
                      {formatDate(worker.started_at)}
                    </td>

                    <td>
                      <button
                        className="icon-button"
                        title="View worker details"
                        aria-label={`View worker ${worker.hostname}`}
                        onClick={() =>
                          navigate(
                            `/workers/${encodeURIComponent(worker.worker_id)}`,
                          )
                        }
                      >
                        <ArrowRight size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer workers-table-footer">
          <span>
            Showing {workers.length} of {total} registered workers
          </span>

          <span className="workers-updated">
            {lastUpdated
              ? `Last updated ${timeAgo(lastUpdated, currentTime)}`
              : 'Waiting for first update'}
          </span>
        </div>
      </section>
    </div>
  )
}
