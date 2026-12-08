import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Command,
  Database,
  Layers3,
  Plus,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react'

import { api } from '../api/client'
import type { Job, JobMetrics } from '../types/job'
import type { ExecutionHistoryItem } from '../types/history'

const DashboardChart = lazy(
  () => import('../components/DashboardChart'),
)

type HealthState = 'checking' | 'healthy' | 'unhealthy' | 'unknown'

function MetricCard({
  label,
  value,
  caption,
  icon,
  iconClass,
}: {
  label: string
  value: string | number
  caption: string
  icon: React.ReactNode
  iconClass: string
}) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span className="metric-label">{label}</span>
        <div className={`metric-icon ${iconClass}`}>
          {icon}
        </div>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-footer">
        <span className="metric-caption">{caption}</span>
      </div>
    </div>
  )
}

function HealthIndicator({
  label,
  state,
  detail,
}: {
  label: string
  state: HealthState
  detail: string
}) {
  const statusLabel = {
    checking: 'Checking',
    healthy: 'Connected',
    unhealthy: 'Unavailable',
    unknown: 'Unknown',
  }[state]

  return (
    <div className="health-stat">
      <div className="health-stat-label">
        {label === 'Database' ? (
          <Database size={15} />
        ) : (
          <Zap size={15} />
        )}
        {label}
      </div>

      <span className="health-stat-value">
        <span
          className={`health-dot ${
            state === 'healthy'
              ? ''
              : state === 'checking'
                ? 'health-dot-checking'
                : 'health-dot-error'
          }`}
        />
        <span title={detail}>{statusLabel}</span>
      </span>
    </div>
  )
}

function buildExecutionChart(
  executions: ExecutionHistoryItem[],
) {
  const now = new Date()
  const currentHour = new Date(now)
  currentHour.setMinutes(0, 0, 0)

  const buckets = Array.from({ length: 7 }, (_, index) => {
    const hour = new Date(currentHour)
    hour.setHours(hour.getHours() - (6 - index))

    return {
      name: hour.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      start: hour.getTime(),
      value: 0,
    }
  })

  executions.forEach((execution) => {
    const timestamp = new Date(execution.started_at).getTime()

    if (!Number.isFinite(timestamp)) {
      return
    }

    const index = buckets.findIndex(
      (bucket, bucketIndex) => {
        const nextBucket = buckets[bucketIndex + 1]

        return (
          timestamp >= bucket.start &&
          (nextBucket
            ? timestamp < nextBucket.start
            : timestamp <= now.getTime())
        )
      },
    )

    if (index !== -1) {
      buckets[index].value += 1
    }
  })

  return buckets.map(({ name, value }) => ({
    name,
    value,
  }))
}

export default function Overview() {
  const navigate = useNavigate()

  const [jobs, setJobs] = useState<Job[]>([])
  const [metrics, setMetrics] = useState<JobMetrics | null>(null)
  const [executions, setExecutions] = useState<ExecutionHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const [apiHealth, setApiHealth] = useState<HealthState>('checking')
  const [databaseHealth, setDatabaseHealth] =
    useState<HealthState>('checking')
  const [workerHealth, setWorkerHealth] =
    useState<HealthState>('checking')

  const requestSequence = useRef(0)
  const requestInProgress = useRef(false)

  const loadDashboard = useCallback(async (initial = false) => {
    if (requestInProgress.current) {
      return
    }

    requestInProgress.current = true

    const requestId = ++requestSequence.current

    if (initial) {
      setLoading(true)
    } else {
      setRefreshing(true)
    }

    setError(null)

    try {
      const [
        jobsResult,
        metricsResult,
        historyResult,
        apiResult,
        databaseResult,
        workersResult,
      ] = await Promise.allSettled([
        api.getJobs(100),
        api.getMetrics(),
        api.getExecutionHistory(100),
        api.getApiHealth(),
        api.getDatabaseHealth(),
        api.getWorkers(),
      ])

      if (requestId !== requestSequence.current) {
        return
      }

      const failures: string[] = []

      if (jobsResult.status === 'fulfilled') {
        setJobs(jobsResult.value.items)
      } else {
        failures.push('Jobs')
      }

      if (metricsResult.status === 'fulfilled') {
        setMetrics(metricsResult.value)
      } else {
        failures.push('Metrics')
      }

      if (historyResult.status === 'fulfilled') {
        setExecutions(historyResult.value.items)
      } else {
        failures.push('Execution history')
      }

      if (apiResult.status === 'fulfilled') {
        setApiHealth(
          apiResult.value.status === 'healthy'
            ? 'healthy'
            : 'unhealthy',
        )
      } else {
        setApiHealth('unhealthy')
        failures.push('API health')
      }

      if (databaseResult.status === 'fulfilled') {
        setDatabaseHealth(
          databaseResult.value.status === 'healthy' &&
            databaseResult.value.database === 'connected'
            ? 'healthy'
            : 'unhealthy',
        )
      } else {
        setDatabaseHealth('unhealthy')
        failures.push('Database health')
      }

      if (workersResult.status === 'fulfilled') {
        setWorkerHealth(
          workersResult.value.online > 0
            ? 'healthy'
            : 'unhealthy',
        )
      } else {
        setWorkerHealth('unhealthy')
        failures.push('Worker status')
      }

      if (failures.length > 0) {
        setError(
          `Unable to refresh: ${failures.join(', ')}. Previously loaded data has been preserved for failed sections.`,
        )
      }

      setLastUpdated(new Date())
    } finally {
      if (requestId === requestSequence.current) {
        requestInProgress.current = false
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadDashboard(true)
    }, 0)

    const interval = window.setInterval(() => {
      void loadDashboard()
    }, 15000)

    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(interval)

      requestSequence.current += 1
    }
  }, [loadDashboard])

  const totalJobs = metrics?.total_jobs ?? 0
  const pendingJobs = metrics?.jobs_by_status?.pending ?? 0
  const runningJobs = metrics?.running_jobs ?? 0
  const completedJobs = metrics?.completed_jobs ?? 0
  const deadLetterJobs = metrics?.dead_letter_jobs ?? 0
  const retryingJobs = metrics?.retrying_queue_depth ?? 0

  const totalAttempts = metrics?.total_attempts ?? 0
  const successfulAttempts = metrics?.successful_attempts ?? 0

  const successRate =
    totalAttempts > 0
      ? `${((successfulAttempts / totalAttempts) * 100).toFixed(1)}%`
      : '—'

  const chartData = buildExecutionChart(executions)

  const recentJobs = [...jobs]
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() -
        new Date(a.created_at).getTime(),
    )
    .slice(0, 6)

  function formatDate(value: string) {
    const date = new Date(value)

    if (!Number.isFinite(date.getTime())) {
      return 'Invalid date'
    }

    return date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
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
      default:
        return 'status-pending'
    }
  }

  function statusLabel(status: string) {
    return status.replaceAll('_', ' ')
  }

  const overallHealth =
    apiHealth === 'healthy' &&
    databaseHealth === 'healthy' &&
    workerHealth === 'healthy'
      ? 'Operational'
      : apiHealth === 'unhealthy' ||
          databaseHealth === 'unhealthy' ||
          workerHealth === 'unhealthy'
        ? 'Degraded'
        : 'Checking'

  function handleRecentJobKeyDown(
    event: React.KeyboardEvent<HTMLTableRowElement>,
    jobId: string,
  ) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      navigate(`/jobs/${jobId}`)
    }
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            SYSTEM OVERVIEW
          </div>

          <h1>Dashboard</h1>

          <p>
            Monitor your job orchestration platform and execution activity.
          </p>
        </div>

        <div className="heading-actions">
          <button
            className="button button-secondary"
            onClick={() => void loadDashboard()}
            disabled={loading || refreshing}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>

          <button
            className="button button-primary"
            onClick={() => navigate('/jobs/new')}
          >
            <Plus size={16} />
            Create Job
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={17} />
          <span>{error}</span>
          <button
            onClick={() => void loadDashboard()}
            disabled={loading || refreshing}
          >
            Retry
          </button>
        </div>
      )}

      <div className="dashboard-toolbar">
        <div className="toolbar-left">
          <span className="live-indicator">
            <span className="live-dot" />
            LIVE MONITORING
          </span>

          <span className="toolbar-divider" />

          <span className="toolbar-muted">
            Auto-refresh every 15 seconds
          </span>
        </div>

        <div className="toolbar-muted">
          {lastUpdated
            ? `Updated ${lastUpdated.toLocaleTimeString()}`
            : 'Waiting for data'}
        </div>
      </div>

      <div className="metrics-grid">
        <MetricCard
          label="Total Jobs"
          value={loading ? '—' : totalJobs.toLocaleString()}
          caption="All registered jobs"
          icon={<Layers3 size={18} />}
          iconClass="metric-icon-purple"
        />

        <MetricCard
          label="Pending Jobs"
          value={loading ? '—' : pendingJobs.toLocaleString()}
          caption="Waiting for execution"
          icon={<Clock3 size={18} />}
          iconClass="metric-icon-yellow"
        />

        <MetricCard
          label="Running Jobs"
          value={loading ? '—' : runningJobs.toLocaleString()}
          caption="Currently executing"
          icon={<Activity size={18} />}
          iconClass="metric-icon-blue"
        />

        <MetricCard
          label="Completed Jobs"
          value={loading ? '—' : completedJobs.toLocaleString()}
          caption="Successfully executed"
          icon={<CheckCircle2 size={18} />}
          iconClass="metric-icon-green"
        />

        <MetricCard
          label="Dead Letter Jobs"
          value={loading ? '—' : deadLetterJobs.toLocaleString()}
          caption="Jobs moved to dead-letter queue"
          icon={<AlertTriangle size={18} />}
          iconClass="metric-icon-red"
        />

        <MetricCard
          label="Execution Success Rate"
          value={loading ? '—' : successRate}
          caption={`${successfulAttempts} successful / ${totalAttempts} attempts`}
          icon={<ShieldCheck size={18} />}
          iconClass="metric-icon-green"
        />
      </div>

      <div className="dashboard-main-grid">
        <div className="panel chart-panel">
          <div className="panel-header">
            <div>
              <h2>Execution Overview</h2>
              <p>
                Attempts started over the last 7 hours, from the latest 100
                loaded history records
              </p>
            </div>

            <div className="panel-header-icon">
              <BarChart3 size={17} />
            </div>
          </div>

          <div className="chart-container">
            <Suspense
              fallback={
                <div className="table-message">
                  Loading execution chart...
                </div>
              }
            >
              <DashboardChart data={chartData} />
            </Suspense>
          </div>
        </div>

        <div className="panel health-panel">
          <div className="panel-header">
            <div>
              <h2>System Health</h2>
              <p>Platform status at a glance</p>
            </div>

            <div className="panel-header-icon">
              <ShieldCheck size={17} />
            </div>
          </div>

          <div className="health-status">
            <div className="health-status-icon">
              {overallHealth === 'Operational' ? (
                <CheckCircle2 size={22} />
              ) : (
                <AlertTriangle size={22} />
              )}
            </div>

            <div>
              <div className="health-status-title">
                {overallHealth}
              </div>
              <div className="health-status-description">
                Live API, database and worker health checks
              </div>
            </div>

            <span className="health-status-badge">
              {overallHealth}
            </span>
          </div>

          <div className="health-divider" />

          <HealthIndicator
            label="API"
            state={apiHealth}
            detail="API health endpoint"
          />

          <HealthIndicator
            label="Database"
            state={databaseHealth}
            detail="Database connectivity check"
          />

          <HealthIndicator
            label="Job Processing"
            state={workerHealth}
            detail="Based on registered online workers"
          />

          <div className="health-stat">
            <div className="health-stat-label">
              <Activity size={15} />
              Retry Queue
            </div>

            <span className="health-stat-value">
              {retryingJobs}
            </span>
          </div>

          <div className="health-divider" />

          <button
            className="health-link"
            onClick={() => navigate('/workers')}
          >
            View registered workers
            <ArrowUpRight size={15} />
          </button>
        </div>
      </div>

      <div className="panel recent-jobs-panel">
        <div className="panel-header">
          <div>
            <h2>Recent Jobs</h2>
            <p>
              Latest jobs submitted to the orchestration engine
            </p>
          </div>

          <button
            className="button button-secondary button-small"
            onClick={() => navigate('/jobs')}
          >
            View all jobs
            <ArrowUpRight size={14} />
          </button>
        </div>

        {loading ? (
          <div className="table-message">
            Loading recent jobs...
          </div>
        ) : recentJobs.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Command size={24} />
            </div>

            <h3>No jobs yet</h3>

            <p>
              Create your first job to start monitoring execution activity.
            </p>

            <button
              className="button button-primary"
              onClick={() => navigate('/jobs/new')}
            >
              <Plus size={15} />
              Create your first job
            </button>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Task</th>
                  <th>Queue</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>

              <tbody>
                {recentJobs.map((job) => (
                  <tr
                    key={job.id}
                    onClick={() => navigate(`/jobs/${job.id}`)}
                    onKeyDown={(event) =>
                      handleRecentJobKeyDown(event, job.id)
                    }
                    className="clickable-row"
                    role="link"
                    tabIndex={0}
                    aria-label={`Open job ${job.id}`}
                  >
                    <td>
                      <span className="table-id">
                        {job.id.slice(0, 8)}
                      </span>
                    </td>

                    <td>
                      <span className="table-primary">
                        {job.task_name}
                      </span>
                    </td>

                    <td>
                      <span className="table-secondary">
                        {job.queue_name}
                      </span>
                    </td>

                    <td>
                      <span
                        className={`status-badge ${statusClass(job.status)}`}
                      >
                        <span className="status-dot" />
                        {statusLabel(job.status)}
                      </span>
                    </td>

                    <td>
                      <span className="table-secondary">
                        {formatDate(job.created_at)}
                      </span>
                    </td>

                    <td>
                      <ArrowUpRight
                        size={15}
                        className="table-action-icon"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="dashboard-footer">
        <div className="dashboard-footer-left">
          <span className="footer-brand-dot" />
          <span>ForgeFlow Orchestration Engine</span>
        </div>

        <div className="dashboard-footer-right">
          <span>{jobs.length} jobs loaded</span>
          <span className="footer-divider" />
          <span>Auto-refresh enabled</span>
        </div>
      </div>
    </div>
  )
}