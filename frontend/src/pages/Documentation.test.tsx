
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Documentation from './Documentation'

function renderDocumentation() {
  return render(
    <MemoryRouter initialEntries={['/docs']}>
      <Documentation />
    </MemoryRouter>,
  )
}

function getEndpointPanel() {
  const panel = document.querySelector('.docs-endpoint-panel')
  expect(panel).not.toBeNull()
  return within(panel as HTMLElement)
}

describe('Documentation page', () => {
  describe('page heading and introduction', () => {
    it('displays the Documentation heading', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Documentation' }),
      ).toBeInTheDocument()
    })

    it('displays the developer resources eyebrow', () => {
      renderDocumentation()

      expect(
        screen.getByText('DEVELOPER RESOURCES'),
      ).toBeInTheDocument()
    })

    it('displays the page description', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'Technical reference for the ForgeFlow job orchestration platform.',
        ),
      ).toBeInTheDocument()
    })

    it('provides a link to the interactive API reference', () => {
      renderDocumentation()

      const link = screen.getByRole('link', {
        name: /API reference/,
      })

      expect(link).toHaveAttribute(
        'href',
        'http://127.0.0.1:8000/docs',
      )
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noreferrer')
    })

    it('displays the platform guide introduction', () => {
      renderDocumentation()

      expect(
        screen.getByText('FORGEFLOW PLATFORM GUIDE'),
      ).toBeInTheDocument()

      expect(
        screen.getByRole('heading', {
          name: 'Reliable background job orchestration',
        }),
      ).toBeInTheDocument()
    })

    it('describes the main platform capabilities', () => {
      renderDocumentation()

      expect(
        screen.getByText(/persistent job storage, queue management/),
      ).toBeInTheDocument()
    })
  })

  describe('system architecture', () => {
    it('displays the System architecture section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', {
          name: 'System architecture',
        }),
      ).toBeInTheDocument()
    })

    it('displays all four architecture components', () => {
      renderDocumentation()

      for (const title of [
        'Frontend',
        'API layer',
        'Persistence',
        'Worker runtime',
      ]) {
        expect(
          screen.getByRole('heading', { name: title }),
        ).toBeInTheDocument()
      }
    })

    it('describes the React and TypeScript frontend', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /React and TypeScript dashboard for job operations/,
        ),
      ).toBeInTheDocument()
    })

    it('describes the FastAPI API layer', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /FastAPI application exposes versioned REST endpoints/,
        ),
      ).toBeInTheDocument()
    })

    it('describes PostgreSQL persistence', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /PostgreSQL stores jobs, attempts, queue state/,
        ),
      ).toBeInTheDocument()
    })

    it('describes worker execution responsibilities', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Workers claim eligible jobs, execute registered tasks/,
        ),
      ).toBeInTheDocument()
    })

    it('renders four architecture cards', () => {
      renderDocumentation()

      expect(
        document.querySelectorAll('.docs-architecture-card'),
      ).toHaveLength(4)
    })
  })

  describe('job lifecycle', () => {
    it('displays the Job lifecycle section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Job lifecycle' }),
      ).toBeInTheDocument()
    })

    it('documents all six job statuses', () => {
      renderDocumentation()

      for (const status of [
        'pending',
        'running',
        'retrying',
        'completed',
        'dead_letter',
        'cancelled',
      ]) {
        expect(screen.getByText(status)).toBeInTheDocument()
      }
    })

    it('renders six numbered lifecycle rows', () => {
      renderDocumentation()

      expect(
        document.querySelectorAll('.docs-status-row'),
      ).toHaveLength(6)
    })

    it('describes the pending state', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'Job is waiting to be claimed by an available worker.',
        ),
      ).toBeInTheDocument()
    })

    it('describes the running state', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'A worker has claimed the job and is executing it.',
        ),
      ).toBeInTheDocument()
    })

    it('describes the retrying state', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'A failed retryable job is waiting for its next attempt.',
        ),
      ).toBeInTheDocument()
    })

    it('describes the completed state', () => {
      renderDocumentation()

      expect(
        screen.getByText('The task finished successfully.'),
      ).toBeInTheDocument()
    })

    it('describes the dead-letter state', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'The job exhausted its permitted attempts or failed permanently.',
        ),
      ).toBeInTheDocument()
    })

    it('describes the cancelled state', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          'The job was cancelled before further execution.',
        ),
      ).toBeInTheDocument()
    })

    it('explains execution attempts and exponential backoff', () => {
      renderDocumentation()

      expect(
        screen.getByText(/A job can have multiple execution attempts/),
      ).toBeInTheDocument()
    })

    it('distinguishes permanent failures from retryable failures', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Permanent failures are not treated as ordinary retryable failures/,
        ),
      ).toBeInTheDocument()
    })
  })

  describe('job execution guarantees', () => {
    it('displays the Job execution section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Job execution' }),
      ).toBeInTheDocument()
    })

    it('documents idempotency', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Idempotency' }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/prevent duplicate job creation/),
      ).toBeInTheDocument()
    })

    it('documents retry scheduling', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Retry scheduling' }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/default base delay of 5 seconds/),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/maximum of 300 seconds/),
      ).toBeInTheDocument()
    })

    it('documents execution safety', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Execution safety' }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/database-backed locking and lease information/),
      ).toBeInTheDocument()
    })

    it('documents attempt records', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Attempt records' }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/records its worker, status, timestamps/),
      ).toBeInTheDocument()
    })

    it('renders four execution guarantee cards', () => {
      renderDocumentation()

      expect(
        document.querySelectorAll('.docs-feature-grid article'),
      ).toHaveLength(4)
    })
  })

  describe('queue management', () => {
    it('displays the Queue management section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Queue management' }),
      ).toBeInTheDocument()
    })

    it('explains that jobs are assigned to named queues', () => {
      renderDocumentation()

      expect(
        screen.getByText('Jobs are assigned to a named queue.'),
      ).toBeInTheDocument()
    })

    it('documents queue summary counts', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /pending, running, retrying, completed, dead-letter and cancelled counts/,
        ),
      ).toBeInTheDocument()
    })

    it('documents queue pause and resume', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Queues can be paused and resumed through the dashboard or API/,
        ),
      ).toBeInTheDocument()
    })

    it('explains the effect of pausing a queue', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Pausing a queue prevents new claims; already-running jobs are allowed to continue/,
        ),
      ).toBeInTheDocument()
    })

    it('documents queue pagination and status filtering', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Queue job listings support pagination and status filtering/,
        ),
      ).toBeInTheDocument()
    })

    it('links to queue management', () => {
      renderDocumentation()

      expect(
        screen.getByRole('link', {
          name: /Open queue management/,
        }),
      ).toHaveAttribute('href', '/queues')
    })
  })

  describe('worker monitoring', () => {
    it('displays the Worker monitoring section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Worker monitoring' }),
      ).toBeInTheDocument()
    })

    it('documents worker registration information', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /worker ID, hostname, process ID and lifecycle timestamps/,
        ),
      ).toBeInTheDocument()
    })

    it('documents worker heartbeats', () => {
      renderDocumentation()

      expect(
        screen.getByText(/Workers periodically update their heartbeat/),
      ).toBeInTheDocument()
    })

    it('documents the 45-second heartbeat timeout', () => {
      renderDocumentation()

      expect(
        screen.getByText(/45-second heartbeat timeout/),
      ).toBeInTheDocument()
    })

    it('documents the 60-second worker lease', () => {
      renderDocumentation()

      expect(
        screen.getByText(/60-second job lease/),
      ).toBeInTheDocument()
    })

    it('documents the 15-second idle heartbeat interval', () => {
      renderDocumentation()

      expect(
        screen.getByText(/15-second idle heartbeat interval/),
      ).toBeInTheDocument()
    })

    it('documents worker detail information', () => {
      renderDocumentation()

      expect(
        screen.getByText(/current job, online state and heartbeat information/),
      ).toBeInTheDocument()
    })

    it('links to worker monitoring', () => {
      renderDocumentation()

      expect(
        screen.getByRole('link', {
          name: /Open worker monitoring/,
        }),
      ).toHaveAttribute('href', '/workers')
    })
  })

  describe('REST API reference', () => {
    it('displays the REST API reference section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'REST API reference' }),
      ).toBeInTheDocument()
    })

    it('displays the endpoint table headings', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(panel.getByText('Endpoint')).toBeInTheDocument()
      expect(panel.getByText('Description')).toBeInTheDocument()
    })

    it('documents all sixteen REST endpoints', () => {
      renderDocumentation()

      expect(
        document.querySelectorAll('.docs-endpoint-row'),
      ).toHaveLength(16)
    })

    it('documents job creation', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(panel.getAllByText('/api/v1/jobs')).toHaveLength(2)
      expect(panel.getByText('Create a job.')).toBeInTheDocument()
    })

    it('documents job listing', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(panel.getAllByText('/api/v1/jobs')).toHaveLength(2)
      expect(panel.getByText('List and filter jobs.')).toBeInTheDocument()
    })

    it('documents job metrics', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/metrics'),
      ).toBeInTheDocument()
    })

    it('documents dead-letter job listing', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/dead-letter'),
      ).toBeInTheDocument()
    })

    it('documents job detail retrieval', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/{job_id}'),
      ).toBeInTheDocument()
    })

    it('documents execution attempt retrieval', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/{job_id}/attempts'),
      ).toBeInTheDocument()
    })

    it('documents job cancellation', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/{job_id}/cancel'),
      ).toBeInTheDocument()
    })

    it('documents dead-letter job retry', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/jobs/{job_id}/retry'),
      ).toBeInTheDocument()
    })

    it('documents queue listing', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/queues'),
      ).toBeInTheDocument()
    })

    it('documents queue details', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/queues/{queue_name}'),
      ).toBeInTheDocument()
    })

    it('documents queue job listing', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/queues/{queue_name}/jobs'),
      ).toBeInTheDocument()
    })

    it('documents queue pause', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/queues/{queue_name}/pause'),
      ).toBeInTheDocument()
    })

    it('documents queue resume', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/queues/{queue_name}/resume'),
      ).toBeInTheDocument()
    })

    it('documents worker listing', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/workers'),
      ).toBeInTheDocument()
    })

    it('documents worker detail retrieval', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/workers/{worker_id}'),
      ).toBeInTheDocument()
    })

    it('documents execution history', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(
        panel.getByText('/api/v1/history'),
      ).toBeInTheDocument()
    })

    it('documents GET and POST HTTP methods', () => {
      renderDocumentation()

      const panel = getEndpointPanel()

      expect(panel.getAllByText('GET')).toHaveLength(11)
      expect(panel.getAllByText('POST')).toHaveLength(5)
    })

    it('provides the health endpoint paths', () => {
      renderDocumentation()

      expect(screen.getByText('/health')).toBeInTheDocument()
      expect(
        screen.getByText('/health/database'),
      ).toBeInTheDocument()
    })

    it('mentions the interactive API documentation URL', () => {
      renderDocumentation()

      expect(
        screen.getAllByText('http://127.0.0.1:8000/docs').length,
      ).toBeGreaterThan(0)
    })
  })

  describe('local development and safety', () => {
    it('displays the Local development section', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', { name: 'Local development' }),
      ).toBeInTheDocument()
    })

    it('displays the frontend development server address', () => {
      renderDocumentation()

      expect(
        screen.getByText('http://localhost:5173'),
      ).toBeInTheDocument()
    })

    it('displays the backend API address', () => {
      renderDocumentation()

      expect(
        screen.getByText('http://127.0.0.1:8000'),
      ).toBeInTheDocument()
    })

    it('displays the API base path', () => {
      renderDocumentation()

      expect(screen.getByText('/api/v1')).toBeInTheDocument()
    })

    it('displays the PostgreSQL host port', () => {
      renderDocumentation()

      expect(screen.getByText('5433')).toBeInTheDocument()
    })

    it('identifies the dedicated concurrency test database', () => {
      renderDocumentation()

      expect(
        screen.getByText('forgeflow_test'),
      ).toBeInTheDocument()
    })

    it('warns against destructive tests on the development database', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Never run destructive tests against the development database/,
        ),
      ).toBeInTheDocument()
    })

    it('includes the PostgreSQL concurrency safety guidance', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /Run automated PostgreSQL concurrency tests only against the dedicated/,
        ),
      ).toBeInTheDocument()
    })
  })

  describe('platform navigation and footer', () => {
    it('displays the Explore the platform footer', () => {
      renderDocumentation()

      expect(
        screen.getByRole('heading', {
          name: 'Explore the platform',
        }),
      ).toBeInTheDocument()
    })

    it('describes the dashboard capabilities', () => {
      renderDocumentation()

      expect(
        screen.getByText(
          /inspect jobs, execution history, queues and worker activity/,
        ),
      ).toBeInTheDocument()
    })

    it('links to the dashboard', () => {
      renderDocumentation()

      expect(
        screen.getByRole('link', { name: /Open dashboard/ }),
      ).toHaveAttribute('href', '/')
    })

    it('provides navigation links to queues and workers', () => {
      renderDocumentation()

      expect(
        screen.getByRole('link', {
          name: /Open queue management/,
        }),
      ).toHaveAttribute('href', '/queues')

      expect(
        screen.getByRole('link', {
          name: /Open worker monitoring/,
        }),
      ).toHaveAttribute('href', '/workers')
    })
  })
})
