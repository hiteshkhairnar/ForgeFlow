
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Overview from './Overview'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getJobs: vi.fn(),
    getMetrics: vi.fn(),
    getExecutionHistory: vi.fn(),
    getApiHealth: vi.fn(),
    getDatabaseHealth: vi.fn(),
    getWorkers: vi.fn(),
  },
}))

vi.mock('../api/client', () => ({
  api: mockApi,
}))

vi.mock('../components/DashboardChart', () => ({
  default: ({ data }: { data: { name: string; value: number }[] }) => (
    <div data-testid="dashboard-chart">
      {data.map((item) => (
        <span key={item.name}>{item.value}</span>
      ))}
    </div>
  ),
}))

const sampleJob = {
  id: 'job-12345678',
  task_name: 'demo.echo',
  queue_name: 'default',
  payload: { message: 'Hello' },
  status: 'completed' as const,
  priority: 5,
  run_at: '2026-12-07T10:00:00Z',
  max_attempts: 3,
  attempts: 1,
  idempotency_key: null,
  last_error: null,
  created_at: '2026-12-07T12:00:00Z',
  updated_at: '2026-12-07T12:01:00Z',
  started_at: '2026-12-07T12:00:00Z',
  completed_at: '2026-12-07T12:01:00Z',
}

const sampleMetrics = {
  total_jobs: 42,
  jobs_by_status: {
    pending: 5,
    running: 2,
    completed: 30,
    dead_letter: 3,
  },
  pending_queue_depth: 5,
  retrying_queue_depth: 2,
  running_jobs: 2,
  completed_jobs: 30,
  dead_letter_jobs: 3,
  cancelled_jobs: 2,
  total_attempts: 50,
  successful_attempts: 45,
  failed_attempts: 5,
}

const sampleHistory = {
  items: [
    {
      id: 'attempt-1',
      job_id: 'job-12345678',
      task_name: 'demo.echo',
      queue_name: 'default',
      attempt_number: 1,
      worker_id: 'worker-1',
      status: 'completed' as const,
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      result: { message: 'Hello' },
      error_message: null,
      duration_ms: 100,
    },
  ],
  total: 1,
  limit: 100,
  offset: 0,
}

function setSuccessfulApiResponses() {
  mockApi.getJobs.mockResolvedValue({
    items: [sampleJob],
    total: 1,
    limit: 100,
    offset: 0,
  })

  mockApi.getMetrics.mockResolvedValue(sampleMetrics)
  mockApi.getExecutionHistory.mockResolvedValue(sampleHistory)
  mockApi.getApiHealth.mockResolvedValue({ status: 'healthy' })
  mockApi.getDatabaseHealth.mockResolvedValue({
    status: 'healthy',
    database: 'connected',
  })
  mockApi.getWorkers.mockResolvedValue({ online: 2, total: 2 })
}

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route
          path="/jobs/new"
          element={<div>Create Job destination</div>}
        />
        <Route
          path="/jobs"
          element={<div>All Jobs destination</div>}
        />
        <Route
          path="/workers"
          element={<div>Workers destination</div>}
        />
        <Route
          path="/jobs/:jobId"
          element={<div>Job Details destination</div>}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Overview dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setSuccessfulApiResponses()
  })

  it('renders the dashboard heading and monitoring information', async () => {
    renderOverview()

    expect(
      screen.getByRole('heading', { name: 'Dashboard' }),
    ).toBeInTheDocument()

    expect(screen.getByText('LIVE MONITORING')).toBeInTheDocument()
    expect(
      screen.getByText('Auto-refresh every 15 seconds'),
    ).toBeInTheDocument()

    expect(await screen.findByText('42')).toBeInTheDocument()
  })

  it('loads and displays all dashboard metrics', async () => {
    renderOverview()

    await screen.findByText('42')

    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getAllByText('2')).toHaveLength(2)
    expect(screen.getByText('30')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('90.0%')).toBeInTheDocument()

    expect(
      screen.getByText('45 successful / 50 attempts'),
    ).toBeInTheDocument()
  })

  it('requests all six dashboard data sources', async () => {
    renderOverview()

    await screen.findByText('42')

    expect(mockApi.getJobs).toHaveBeenCalledWith(100)
    expect(mockApi.getMetrics).toHaveBeenCalledOnce()
    expect(mockApi.getExecutionHistory).toHaveBeenCalledWith(100)
    expect(mockApi.getApiHealth).toHaveBeenCalledOnce()
    expect(mockApi.getDatabaseHealth).toHaveBeenCalledOnce()
    expect(mockApi.getWorkers).toHaveBeenCalledOnce()
  })

  it('displays operational health when all systems are healthy', async () => {
    renderOverview()

    expect(await screen.findAllByText('Operational')).toHaveLength(2)

    expect(screen.getAllByText('Connected')).toHaveLength(3)
    expect(screen.getByText('Retry Queue')).toBeInTheDocument()
  })

  it('displays degraded health when no workers are online', async () => {
    mockApi.getWorkers.mockResolvedValue({
      online: 0,
      total: 2,
    })

    renderOverview()

    expect(await screen.findAllByText('Degraded')).toHaveLength(2)
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
  })

  it('shows an empty state when no jobs exist', async () => {
    mockApi.getJobs.mockResolvedValue({
      items: [],
      total: 0,
      limit: 100,
      offset: 0,
    })

    renderOverview()

    expect(
      await screen.findByRole('heading', { name: 'No jobs yet' }),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        'Create your first job to start monitoring execution activity.',
      ),
    ).toBeInTheDocument()
  })

  it('navigates to the create-job page', async () => {
    renderOverview()

    fireEvent.click(
      screen.getByRole('button', { name: 'Create Job' }),
    )

    expect(
      screen.getByText('Create Job destination'),
    ).toBeInTheDocument()
  })

  it('navigates to the jobs page from View all jobs', async () => {
    renderOverview()

    await screen.findByText('42')

    fireEvent.click(
      screen.getByRole('button', { name: /View all jobs/ }),
    )

    expect(
      screen.getByText('All Jobs destination'),
    ).toBeInTheDocument()
  })

  it('navigates to workers from the health panel', async () => {
    renderOverview()

    await screen.findAllByText('Operational')

    fireEvent.click(
      screen.getByRole('button', { name: /View registered workers/ }),
    )

    expect(
      screen.getByText('Workers destination'),
    ).toBeInTheDocument()
  })

  it('navigates to a job when its recent-job row is clicked', async () => {
    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    fireEvent.click(row)

    expect(
      screen.getByText('Job Details destination'),
    ).toBeInTheDocument()
  })

  it('supports Enter keyboard navigation on recent-job rows', async () => {
    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    fireEvent.keyDown(row, { key: 'Enter' })

    expect(
      screen.getByText('Job Details destination'),
    ).toBeInTheDocument()
  })

  it('supports Space keyboard navigation on recent-job rows', async () => {
    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    fireEvent.keyDown(row, { key: ' ' })

    expect(
      screen.getByText('Job Details destination'),
    ).toBeInTheDocument()
  })

  it('refreshes dashboard data when Refresh is clicked', async () => {
    renderOverview()

    await screen.findByText('42')

    fireEvent.click(
      screen.getByRole('button', { name: 'Refresh' }),
    )

    await waitFor(() => {
      expect(mockApi.getJobs).toHaveBeenCalledTimes(2)
    })

    expect(mockApi.getMetrics).toHaveBeenCalledTimes(2)
  })

  it('shows an error when a dashboard request fails', async () => {
    mockApi.getMetrics.mockRejectedValueOnce(
      new Error('Metrics service unavailable'),
    )

    renderOverview()

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Unable to refresh: Metrics')
  })

  it('preserves previously loaded metrics when a refresh fails', async () => {
    renderOverview()

    expect(await screen.findByText('42')).toBeInTheDocument()

    mockApi.getMetrics.mockRejectedValueOnce(
      new Error('Metrics service unavailable'),
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Refresh' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Previously loaded data has been preserved',
    )

    expect(screen.getByText('42')).toBeInTheDocument()
  })

  it('retries failed dashboard requests using the Retry button', async () => {
    mockApi.getMetrics.mockRejectedValueOnce(
      new Error('Metrics service unavailable'),
    )

    renderOverview()

    expect(await screen.findByRole('alert')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(mockApi.getMetrics).toHaveBeenCalledTimes(2)
    })

    expect(await screen.findByText('42')).toBeInTheDocument()
  })

  it('renders the execution chart after loading', async () => {
    renderOverview()

    expect(
      await screen.findByTestId('dashboard-chart'),
    ).toBeInTheDocument()
  })

  it('shows the recent jobs table with job details', async () => {
    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    expect(within(row).getByText('demo.echo')).toBeInTheDocument()
    expect(within(row).getByText('default')).toBeInTheDocument()
    expect(within(row).getByText('completed')).toBeInTheDocument()
  })


  it('reports failures from all six dashboard data sources', async () => {
    mockApi.getJobs.mockRejectedValueOnce(new Error('Jobs unavailable'))
    mockApi.getMetrics.mockRejectedValueOnce(new Error('Metrics unavailable'))
    mockApi.getExecutionHistory.mockRejectedValueOnce(new Error('History unavailable'))
    mockApi.getApiHealth.mockRejectedValueOnce(new Error('API unavailable'))
    mockApi.getDatabaseHealth.mockRejectedValueOnce(new Error('Database unavailable'))
    mockApi.getWorkers.mockRejectedValueOnce(new Error('Workers unavailable'))

    renderOverview()

    const alert = await screen.findByRole('alert')

    expect(alert).toHaveTextContent(
      'Unable to refresh: Jobs, Metrics, Execution history, API health, Database health, Worker status',
    )
    expect(await screen.findAllByText('Degraded')).toHaveLength(2)
  })

  it('marks the API unhealthy when its health response is not healthy', async () => {
    mockApi.getApiHealth.mockResolvedValueOnce({ status: 'unhealthy' })

    renderOverview()

    expect(await screen.findAllByText('Degraded')).toHaveLength(2)
    expect(screen.getAllByText('Unavailable')).toHaveLength(1)
  })

  it('marks the database unhealthy when it is not connected', async () => {
    mockApi.getDatabaseHealth.mockResolvedValueOnce({
      status: 'healthy',
      database: 'disconnected',
    })

    renderOverview()

    expect(await screen.findAllByText('Degraded')).toHaveLength(2)
    expect(screen.getAllByText('Unavailable')).toHaveLength(1)
  })

  it('marks the database unhealthy when its status is unhealthy', async () => {
    mockApi.getDatabaseHealth.mockResolvedValueOnce({
      status: 'unhealthy',
      database: 'connected',
    })

    renderOverview()

    expect(await screen.findAllByText('Degraded')).toHaveLength(2)
    expect(screen.getAllByText('Unavailable')).toHaveLength(1)
  })

  it('ignores invalid, old and future execution timestamps', async () => {
    mockApi.getExecutionHistory.mockResolvedValueOnce({
      ...sampleHistory,
      items: [
        {
          ...sampleHistory.items[0],
          id: 'invalid',
          started_at: 'not-a-date',
        },
        {
          ...sampleHistory.items[0],
          id: 'old',
          started_at: new Date(Date.now() - 9 * 60 * 60 * 1000).toISOString(),
        },
        {
          ...sampleHistory.items[0],
          id: 'future',
          started_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        },
      ],
    })

    renderOverview()

    const chart = await screen.findByTestId('dashboard-chart')

    await waitFor(() => {
      expect(within(chart).getAllByText('0')).toHaveLength(7)
    })
  })

  it('counts executions started during the current chart window', async () => {
    mockApi.getExecutionHistory.mockResolvedValueOnce({
      ...sampleHistory,
      items: [
        {
          ...sampleHistory.items[0],
          started_at: new Date().toISOString(),
        },
      ],
    })

    renderOverview()

    const chart = await screen.findByTestId('dashboard-chart')

    await waitFor(() => {
      expect(within(chart).getAllByText('0')).toHaveLength(6)
      expect(within(chart).getByText('1')).toBeInTheDocument()
    })
  })

  it('sorts recent jobs newest first and limits the table to six rows', async () => {
    const jobs = Array.from({ length: 7 }, (_, index) => ({
      ...sampleJob,
      id: `job-${index}`,
      task_name: `task-${index}`,
      created_at: new Date(
        Date.now() - index * 60 * 1000,
      ).toISOString(),
    }))

    mockApi.getJobs.mockResolvedValueOnce({
      items: jobs,
      total: 7,
      limit: 100,
      offset: 0,
    })

    renderOverview()

    const rows = await screen.findAllByRole('link', {
      name: /^Open job /,
    })

    expect(rows).toHaveLength(6)
    expect(rows[0]).toHaveAttribute('aria-label', 'Open job job-0')
    expect(rows[5]).toHaveAttribute('aria-label', 'Open job job-5')
    expect(screen.queryByText('task-6')).not.toBeInTheDocument()
  })

  it('shows an invalid date for a recent job with an invalid creation date', async () => {
    mockApi.getJobs.mockResolvedValueOnce({
      items: [
        {
          ...sampleJob,
          created_at: 'not-a-date',
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    })

    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    expect(within(row).getByText('Invalid date')).toBeInTheDocument()
  })

  it('uses the fallback status style for an unknown job status', async () => {
    mockApi.getJobs.mockResolvedValueOnce({
      items: [
        {
          ...sampleJob,
          status: 'unknown_status' as typeof sampleJob.status,
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    })

    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    expect(within(row).getByText('unknown status')).toHaveClass(
      'status-badge',
      'status-pending',
    )
  })

  it('does not navigate when a recent-job row receives an unrelated key', async () => {
    renderOverview()

    const row = await screen.findByRole('link', {
      name: 'Open job job-12345678',
    })

    fireEvent.keyDown(row, { key: 'Escape' })

    expect(
      screen.queryByText('Job Details destination'),
    ).not.toBeInTheDocument()
  })

})
