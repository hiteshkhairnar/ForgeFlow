import { API_ROOT_URL } from '../api/client'
import {
  Activity,
  ArrowRight,
  BookOpen,
  Boxes,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  Code2,
  Database,
  GitBranch,
  Layers3,
  Server,
  ShieldAlert,
  Workflow,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import './Documentation.css'

const jobStatuses = [
  {
    name: 'pending',
    description: 'Job is waiting to be claimed by an available worker.',
  },
  {
    name: 'running',
    description: 'A worker has claimed the job and is executing it.',
  },
  {
    name: 'retrying',
    description: 'A failed retryable job is waiting for its next attempt.',
  },
  {
    name: 'completed',
    description: 'The task finished successfully.',
  },
  {
    name: 'dead_letter',
    description: 'The job exhausted its permitted attempts or failed permanently.',
  },
  {
    name: 'cancelled',
    description: 'The job was cancelled before further execution.',
  },
]

const endpoints = [
  { method: 'POST', path: '/api/v1/jobs', description: 'Create a job.' },
  { method: 'GET', path: '/api/v1/jobs', description: 'List and filter jobs.' },
  { method: 'GET', path: '/api/v1/jobs/metrics', description: 'Retrieve job metrics.' },
  { method: 'GET', path: '/api/v1/jobs/dead-letter', description: 'List dead-letter jobs.' },
  { method: 'GET', path: '/api/v1/jobs/{job_id}', description: 'Retrieve job details.' },
  { method: 'GET', path: '/api/v1/jobs/{job_id}/attempts', description: 'Retrieve execution attempts.' },
  { method: 'POST', path: '/api/v1/jobs/{job_id}/cancel', description: 'Cancel a job.' },
  { method: 'POST', path: '/api/v1/jobs/{job_id}/retry', description: 'Retry a dead-letter job.' },
  { method: 'GET', path: '/api/v1/queues', description: 'List queues and their summaries.' },
  { method: 'GET', path: '/api/v1/queues/{queue_name}', description: 'Retrieve queue details.' },
  { method: 'GET', path: '/api/v1/queues/{queue_name}/jobs', description: 'List jobs in a queue.' },
  { method: 'POST', path: '/api/v1/queues/{queue_name}/pause', description: 'Pause queue claiming.' },
  { method: 'POST', path: '/api/v1/queues/{queue_name}/resume', description: 'Resume queue claiming.' },
  { method: 'GET', path: '/api/v1/workers', description: 'List registered workers.' },
  { method: 'GET', path: '/api/v1/workers/{worker_id}', description: 'Retrieve worker details.' },
  { method: 'GET', path: '/api/v1/history', description: 'Browse execution history.' },
]

const architecture = [
  {
    icon: Layers3,
    title: 'Frontend',
    description: 'React and TypeScript dashboard for job operations, queues, execution history and worker monitoring.',
  },
  {
    icon: Server,
    title: 'API layer',
    description: 'FastAPI application exposes versioned REST endpoints and validates incoming requests.',
  },
  {
    icon: Database,
    title: 'Persistence',
    description: 'PostgreSQL stores jobs, attempts, queue state and worker registry information.',
  },
  {
    icon: Workflow,
    title: 'Worker runtime',
    description: 'Workers claim eligible jobs, execute registered tasks, report heartbeats and persist outcomes.',
  },
]

function SectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof BookOpen
  title: string
  description: string
}) {
  return (
    <div className="docs-section-heading">
      <span className="docs-section-icon">
        <Icon size={19} />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  )
}

export default function Documentation() {
  return (
    <div className="page-content docs-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <BookOpen size={13} />
            DEVELOPER RESOURCES
          </div>
          <h1>Documentation</h1>
          <p>
            Technical reference for the ForgeFlow job orchestration platform.
          </p>
        </div>
        <div className="heading-actions">
          <a
            className="secondary-button docs-api-link"
            href={`${API_ROOT_URL}/docs`}
            target="_blank"
            rel="noreferrer"
          >
            <Code2 size={15} />
            API reference
            <ArrowRight size={14} />
          </a>
        </div>
      </div>

      <section className="docs-hero panel">
        <div className="docs-hero-icon">
          <Workflow size={30} />
        </div>
        <div>
          <span className="docs-kicker">FORGEFLOW PLATFORM GUIDE</span>
          <h2>Reliable background job orchestration</h2>
          <p>
            ForgeFlow is a backend-focused job orchestration platform built
            around persistent job storage, queue management, worker execution,
            retries and execution observability.
          </p>
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={Boxes}
          title="System architecture"
          description="The main components and their responsibilities."
        />
        <div className="docs-architecture-grid">
          {architecture.map((item) => {
            const Icon = item.icon
            return (
              <article className="docs-architecture-card" key={item.title}>
                <span className="docs-card-icon">
                  <Icon size={19} />
                </span>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            )
          })}
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={GitBranch}
          title="Job lifecycle"
          description="A job moves through these states as it is processed."
        />
        <div className="docs-status-list">
          {jobStatuses.map((status, index) => (
            <div className="docs-status-row" key={status.name}>
              <span className="docs-status-index">{index + 1}</span>
              <div>
                <strong>{status.name}</strong>
                <p>{status.description}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="docs-callout">
          <Activity size={17} />
          <p>
            A job can have multiple execution attempts. Retryable failures
            may be scheduled again using exponential backoff. Permanent
            failures are not treated as ordinary retryable failures.
          </p>
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={BriefcaseBusiness}
          title="Job execution"
          description="Important execution controls and guarantees."
        />
        <div className="docs-feature-grid">
          <article>
            <CheckCircle2 size={18} />
            <div>
              <h3>Idempotency</h3>
              <p>
                Idempotency keys help prevent duplicate job creation for
                requests that represent the same operation.
              </p>
            </div>
          </article>
          <article>
            <Clock3 size={18} />
            <div>
              <h3>Retry scheduling</h3>
              <p>
                Retryable failures use configurable exponential backoff,
                with a default base delay of 5 seconds and maximum of
                300 seconds.
              </p>
            </div>
          </article>
          <article>
            <ShieldAlert size={18} />
            <div>
              <h3>Execution safety</h3>
              <p>
                Job claiming uses database-backed locking and lease
                information to coordinate competing workers.
              </p>
            </div>
          </article>
          <article>
            <Database size={18} />
            <div>
              <h3>Attempt records</h3>
              <p>
                Each execution attempt records its worker, status,
                timestamps, result and error information.
              </p>
            </div>
          </article>
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={Layers3}
          title="Queue management"
          description="Queues organize work and control job claiming."
        />
        <div className="panel docs-prose-panel">
          <ul>
            <li>Jobs are assigned to a named queue.</li>
            <li>Queue summaries expose pending, running, retrying, completed, dead-letter and cancelled counts.</li>
            <li>Queues can be paused and resumed through the dashboard or API.</li>
            <li>Pausing a queue prevents new claims; already-running jobs are allowed to continue.</li>
            <li>Queue job listings support pagination and status filtering.</li>
          </ul>
          <Link to="/queues" className="docs-inline-link">
            Open queue management <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={Activity}
          title="Worker monitoring"
          description="Workers register with the platform and report their health."
        />
        <div className="panel docs-prose-panel">
          <ul>
            <li>Worker records include worker ID, hostname, process ID and lifecycle timestamps.</li>
            <li>Workers periodically update their heartbeat.</li>
            <li>The registry uses a 45-second heartbeat timeout when determining online status.</li>
            <li>The worker runner uses a 60-second job lease and a 15-second idle heartbeat interval.</li>
            <li>Worker details expose the current job, online state and heartbeat information.</li>
          </ul>
          <Link to="/workers" className="docs-inline-link">
            Open worker monitoring <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={Code2}
          title="REST API reference"
          description="Versioned endpoints exposed by the backend."
        />
        <div className="panel docs-endpoint-panel">
          <div className="docs-endpoint-header">
            <strong>Endpoint</strong>
            <strong>Description</strong>
          </div>
          {endpoints.map((endpoint) => (
            <div className="docs-endpoint-row" key={`${endpoint.method}-${endpoint.path}`}>
              <div>
                <span className={`docs-method ${endpoint.method.toLowerCase()}`}>
                  {endpoint.method}
                </span>
                <code>{endpoint.path}</code>
              </div>
              <p>{endpoint.description}</p>
            </div>
          ))}
        </div>
        <p className="docs-footnote">
          Health endpoints are also available at <code>/health</code> and
          <code> /health/database</code>. Interactive API documentation is
          available at <code>{`${API_ROOT_URL}/docs`}</code> when the
          backend is running.
        </p>
      </section>

      <section className="docs-section">
        <SectionHeading
          icon={Server}
          title="Local development"
          description="Local service addresses and important safety guidance."
        />
        <div className="panel docs-prose-panel">
          <div className="docs-runtime-row">
            <span>Frontend development server</span>
            <code>http://localhost:5173</code>
          </div>
          <div className="docs-runtime-row">
            <span>Backend API</span>
            <code>http://127.0.0.1:8000</code>
          </div>
          <div className="docs-runtime-row">
            <span>API base path</span>
            <code>/api/v1</code>
          </div>
          <div className="docs-runtime-row">
            <span>PostgreSQL host port</span>
            <code>5433</code>
          </div>
          <div className="docs-callout docs-warning">
            <ShieldAlert size={17} />
            <p>
              Run automated PostgreSQL concurrency tests only against the
              dedicated <code>forgeflow_test</code> database. Never run
              destructive tests against the development database.
            </p>
          </div>
        </div>
      </section>

      <section className="docs-footer panel">
        <div>
          <h2>Explore the platform</h2>
          <p>
            Use the dashboard to inspect jobs, execution history, queues
            and worker activity.
          </p>
        </div>
        <Link to="/" className="primary-button">
          Open dashboard <ArrowRight size={15} />
        </Link>
      </section>
    </div>
  )
}
