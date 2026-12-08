
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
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
    dateStyle: 'medium',
    timeStyle: 'medium',
  })
}

export default function WorkerDetails() {
  const { workerId } = useParams<{ workerId: string }>()

  const [worker, setWorker] = useState<Worker | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const requestInProgress = useRef(false)
  const requestSequence = useRef(0)
  const mounted = useRef(false)
  const hasLoaded = useRef(false)

  const loadWorker = useCallback(async (manual = false) => {
    if (!mounted.current || requestInProgress.current) {
      return
    }

    if (!workerId) {
      setError('Worker ID is missing from the URL.')
      setLoading(false)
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
      const response = await api.getWorker(workerId)

      if (
        !mounted.current ||
        requestId !== requestSequence.current
      ) {
        return
      }

      hasLoaded.current = true
      setWorker(response)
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
          : 'Unable to load worker details.',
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
  }, [workerId])

  useEffect(() => {
    mounted.current = true

    const initialLoad = window.setTimeout(() => {
      void loadWorker()
    }, 0)

    const interval = window.setInterval(() => {
      void loadWorker()
    }, REFRESH_INTERVAL)

    return () => {
      mounted.current = false
      requestSequence.current += 1
      requestInProgress.current = false

      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
    }
  }, [loadWorker])

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <Server size={13} />
            WORKER REGISTRY
          </div>

          <h1>Worker Details</h1>

          <p>
            Inspect worker identity, availability and execution
            information.
          </p>
        </div>

        <div className="heading-actions">
          <Link to="/workers" className="secondary-button">
            <ArrowLeft size={15} />
            All Workers
          </Link>

          <button
            className="secondary-button"
            onClick={() => void loadWorker(true)}
            disabled={loading || refreshing || !workerId}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={18} />

          <div>
            <strong>Worker request failed</strong>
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

      {loading ? (
        <section className="panel worker-detail-panel">
          <div className="table-message" role="status">
            Loading worker details...
          </div>
        </section>
      ) : worker ? (
        <>
          <section className="panel worker-detail-panel">
            <div className="worker-detail-heading">
              <div className="worker-detail-avatar">
                <Server size={23} />
              </div>

              <div className="worker-detail-title">
                <h2>{worker.hostname}</h2>
                <p title={worker.worker_id}>
                  {worker.worker_id}
                </p>
              </div>

              <span
                className={`status-badge ${
                  worker.is_online ? 'completed' : 'dead-letter'
                }`}
              >
                <span />
                {worker.is_online ? 'Online' : 'Offline'}
              </span>
            </div>

            <div className="worker-detail-grid">
              <article className="worker-detail-item">
                <span>
                  <Cpu size={15} />
                  PROCESS ID
                </span>
                <strong>{worker.process_id}</strong>
              </article>

              <article className="worker-detail-item">
                <span>
                  <Activity size={15} />
                  REGISTRY STATUS
                </span>
                <strong>{worker.status}</strong>
              </article>

              <article className="worker-detail-item">
                <span>
                  <Clock3 size={15} />
                  STARTED AT
                </span>
                <strong>{formatDate(worker.started_at)}</strong>
              </article>

              <article className="worker-detail-item">
                <span>
                  <Activity size={15} />
                  LAST HEARTBEAT
                </span>
                <strong>
                  {formatDate(worker.last_heartbeat_at)}
                </strong>
              </article>

              <article className="worker-detail-item">
                <span>
                  <Server size={15} />
                  STOPPED AT
                </span>
                <strong>{formatDate(worker.stopped_at)}</strong>
              </article>

              <article className="worker-detail-item">
                <span>
                  <Activity size={15} />
                  CURRENT EXECUTION
                </span>

                {worker.current_job_id ? (
                  <Link
                    to={`/jobs/${encodeURIComponent(worker.current_job_id)}`}
                    className="worker-job-link"
                  >
                    {worker.current_job_id}
                  </Link>
                ) : (
                  <strong>Idle</strong>
                )}
              </article>
            </div>
          </section>

          <section className="panel worker-detail-note">
            <div>
              <h2>Monitoring information</h2>
              <p>
                Worker availability is determined by its registry
                status and recent heartbeat activity. An offline
                worker may still have a recorded current job if it
                stopped unexpectedly.
              </p>
            </div>
          </section>
        </>
      ) : (
        <section className="panel worker-detail-panel">
          <div className="table-message" role="status">
            Worker details are unavailable. Check the worker ID
            and try refreshing the page.
          </div>
        </section>
      )}
    </div>
  )
}
