
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Database,
  Globe,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
} from 'lucide-react'

import { api, API_ROOT_URL, API_BASE_URL } from '../api/client'
import './Settings.css'

type HealthState = 'checking' | 'healthy' | 'unhealthy'

interface HealthCheck {
  state: HealthState
  details: Record<string, unknown> | null
  error: string | null
}

const REFRESH_INTERVAL = 15_000
const APP_VERSION = '0.1.0'
function getEnvironment() {
  return import.meta.env.MODE
}

function getHealthLabel(state: HealthState) {
  if (state === 'healthy') return 'Operational'
  if (state === 'unhealthy') return 'Unavailable'
  return 'Checking'
}

function getDetailValue(
  details: Record<string, unknown> | null,
  keys: string[],
) {
  if (!details) return null

  for (const key of keys) {
    const value = details[key]

    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value)
    }
  }

  return null
}

function HealthCard({
  title,
  description,
  icon,
  health,
}: {
  title: string
  description: string
  icon: React.ReactNode
  health: HealthCheck
}) {
  const statusClass =
    health.state === 'healthy'
      ? 'healthy'
      : health.state === 'unhealthy'
        ? 'unhealthy'
        : 'checking'

  return (
    <article className="settings-health-card">
      <div className="settings-card-top">
        <span className="settings-card-icon">{icon}</span>

        <span className={`settings-health-status ${statusClass}`}>
          <span />
          {getHealthLabel(health.state)}
        </span>
      </div>

      <h3>{title}</h3>
      <p>{description}</p>

      {health.error && (
        <p className="settings-health-error" role="alert">
          {health.error}
        </p>
      )}

      {health.details && (
        <div className="settings-health-details">
          {Object.entries(health.details)
            .filter(
              ([, value]) =>
                typeof value === 'string' ||
                typeof value === 'number' ||
                typeof value === 'boolean',
            )
            .slice(0, 3)
            .map(([key, value]) => (
              <div key={key}>
                <span>{key.replaceAll('_', ' ')}</span>
                <strong>{String(value)}</strong>
              </div>
            ))}
        </div>
      )}
    </article>
  )
}

export default function Settings() {
  const [apiHealth, setApiHealth] = useState<HealthCheck>({
    state: 'checking',
    details: null,
    error: null,
  })

  const [databaseHealth, setDatabaseHealth] = useState<HealthCheck>({
    state: 'checking',
    details: null,
    error: null,
  })

  const [refreshing, setRefreshing] = useState(false)
  const [lastChecked, setLastChecked] = useState<string | null>(null)

  const mounted = useRef(false)
  const requestInProgress = useRef(false)
  const requestSequence = useRef(0)

  const checkHealth = useCallback(async (manual = false) => {
    if (!mounted.current || requestInProgress.current) return

    requestInProgress.current = true
    const requestId = ++requestSequence.current

    if (manual) {
      setRefreshing(true)
    }

    const [apiResult, databaseResult] = await Promise.allSettled([
      api.getApiHealth(),
      api.getDatabaseHealth(),
    ])

    if (
      !mounted.current ||
      requestId !== requestSequence.current
    ) {
      return
    }

    if (apiResult.status === 'fulfilled') {
      setApiHealth({
        state: 'healthy',
        details: apiResult.value,
        error: null,
      })
    } else {
      setApiHealth({
        state: 'unhealthy',
        details: null,
        error:
          apiResult.reason instanceof Error
            ? apiResult.reason.message
            : 'API health check failed.',
      })
    }

    if (databaseResult.status === 'fulfilled') {
      setDatabaseHealth({
        state: 'healthy',
        details: databaseResult.value,
        error: null,
      })
    } else {
      setDatabaseHealth({
        state: 'unhealthy',
        details: null,
        error:
          databaseResult.reason instanceof Error
            ? databaseResult.reason.message
            : 'Database health check failed.',
      })
    }

    setLastChecked(new Date().toISOString())
    requestInProgress.current = false
    setRefreshing(false)
  }, [])

  useEffect(() => {
    mounted.current = true

    const initialLoad = window.setTimeout(() => {
      void checkHealth()
    }, 0)

    const interval = window.setInterval(() => {
      void checkHealth()
    }, REFRESH_INTERVAL)

    return () => {
      mounted.current = false
      requestSequence.current += 1
      requestInProgress.current = false

      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
    }
  }, [checkHealth])

  const overallHealthy =
    apiHealth.state === 'healthy' &&
    databaseHealth.state === 'healthy'

  const environment = getEnvironment()

  const apiDetail = getDetailValue(
    apiHealth.details,
    ['status', 'message', 'service'],
  )

  const databaseDetail = getDetailValue(
    databaseHealth.details,
    ['status', 'message', 'database'],
  )

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <SettingsIcon size={13} />
            PLATFORM CONFIGURATION
          </div>

          <h1>Settings</h1>

          <p>
            Inspect application configuration, backend connectivity
            and infrastructure health.
          </p>
        </div>

        <div className="heading-actions">
          <button
            className="secondary-button"
            onClick={() => void checkHealth(true)}
            disabled={refreshing}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spin' : ''}
            />
            {refreshing ? 'Checking...' : 'Check health'}
          </button>
        </div>
      </div>

      <section className="settings-overview panel">
        <div className="settings-overview-icon">
          {overallHealthy ? (
            <ShieldCheck size={25} />
          ) : (
            <AlertTriangle size={25} />
          )}
        </div>

        <div className="settings-overview-content">
          <span className="settings-overview-label">
            SYSTEM HEALTH
          </span>

          <h2>
            {overallHealthy
              ? 'All systems operational'
              : 'System health requires attention'}
          </h2>

          <p>
            {overallHealthy
              ? 'The API and database health endpoints are responding successfully.'
              : 'One or more health checks are unavailable or still being checked.'}
          </p>
        </div>

        <span
          className={`settings-overall-status ${
            overallHealthy ? 'healthy' : 'unhealthy'
          }`}
        >
          <span />
          {overallHealthy ? 'Healthy' : 'Attention'}
        </span>
      </section>

      <section className="settings-section">
        <div className="settings-section-heading">
          <div>
            <h2>Infrastructure health</h2>
            <p>
              Live status from the ForgeFlow backend health endpoints.
            </p>
          </div>
        </div>

        <div className="settings-health-grid">
          <HealthCard
            title="Backend API"
            description="Application API availability and health."
            icon={<Server size={19} />}
            health={apiHealth}
          />

          <HealthCard
            title="Database"
            description="Database connectivity and health."
            icon={<Database size={19} />}
            health={databaseHealth}
          />
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-heading">
          <div>
            <h2>Application configuration</h2>
            <p>
              Runtime information for this frontend application.
            </p>
          </div>
        </div>

        <div className="panel settings-information-panel">
          <div className="settings-information-row">
            <div className="settings-information-label">
              <Activity size={16} />
              Application
            </div>
            <strong>ForgeFlow</strong>
          </div>

          <div className="settings-information-row">
            <div className="settings-information-label">
              <SettingsIcon size={16} />
              Application version
            </div>
            <strong>v{APP_VERSION}</strong>
          </div>

          <div className="settings-information-row">
            <div className="settings-information-label">
              <Globe size={16} />
              Frontend environment
            </div>
            <strong>{environment}</strong>
          </div>

          <div className="settings-information-row">
            <div className="settings-information-label">
              <Server size={16} />
              API root URL
            </div>
            <code>{API_ROOT_URL}</code>
          </div>

          <div className="settings-information-row">
            <div className="settings-information-label">
              <Activity size={16} />
              API base path
            </div>
            <code>{API_BASE_URL}</code>
          </div>

          <div className="settings-information-row">
            <div className="settings-information-label">
              <Clock3 size={16} />
              Health refresh interval
            </div>
            <strong>15 seconds</strong>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-heading">
          <div>
            <h2>Health check summary</h2>
            <p>
              Most recent results returned by the backend.
            </p>
          </div>
        </div>

        <div className="panel settings-information-panel">
          <div className="settings-information-row">
            <span>API response</span>
            <strong>{apiDetail ?? getHealthLabel(apiHealth.state)}</strong>
          </div>

          <div className="settings-information-row">
            <span>Database response</span>
            <strong>
              {databaseDetail ?? getHealthLabel(databaseHealth.state)}
            </strong>
          </div>

          <div className="settings-information-row">
            <span>Last checked</span>
            <strong>
              {lastChecked
                ? new Date(lastChecked).toLocaleString()
                : 'Not checked yet'}
            </strong>
          </div>

          <div className="settings-information-row">
            <span>Automatic monitoring</span>
            <strong>
              {refreshing ? 'Refreshing' : 'Enabled'}
            </strong>
          </div>
        </div>
      </section>

      <section className="settings-note">
        <CheckCircle2 size={17} />
        <p>
          These settings are informational. Backend configuration,
          database credentials and worker runtime settings are
          managed through the server environment and are not
          modified from this dashboard.
        </p>
      </section>
    </div>
  )
}
