import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  MemoryRouter,
  Route,
  Routes,
} from 'react-router-dom'

import JobDetails from './JobDetails'
import { api } from '../api/client'
import type { Job, JobAttempt } from '../types/job'

vi.mock('../api/client', () => ({
  api: {
    getJob: vi.fn(),
    getJobAttempts: vi.fn(),
    cancelJob: vi.fn(),
    retryJob: vi.fn(),
  },
}))

const mockJob: Job = {
  id: 'job-12345678-abcd-4321-9876-123456789abc',
  task_name: 'demo.echo',
  queue_name: 'default',
  payload: {
    message: 'Hello ForgeFlow',
    count: 3,
  },
  status: 'completed',
  priority: 7,
  run_at: '2026-12-07T10:00:00Z',
  max_attempts: 5,
  attempts: 2,
  idempotency_key: 'idempotency-123',
  last_error: null,
  created_at: '2026-12-07T09:00:00Z',
  updated_at: '2026-12-07T10:05:00Z',
  started_at: '2026-12-07T10:00:00Z',
  completed_at: '2026-12-07T10:05:00Z',
}

const mockAttempt: JobAttempt = {
  id: 'attempt-123',
  job_id: mockJob.id,
  attempt_number: 1,
  worker_id: 'worker-001',
  status: 'completed',
  started_at: '2026-12-07T10:00:00Z',
  finished_at: '2026-12-07T10:00:02Z',
  result: {
    message: 'Hello ForgeFlow',
    success: true,
  },
  error_message: null,
  duration_ms: 2500,
}

const secondAttempt: JobAttempt = {
  ...mockAttempt,
  id: 'attempt-456',
  attempt_number: 2,
  status: 'completed',
  worker_id: 'worker-002',
  result: {
    message: 'Second execution',
  },
  duration_ms: 1500,
}

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    ...mockJob,
    ...overrides,
  }
}

function createAttempt(
  overrides: Partial<JobAttempt> = {},
): JobAttempt {
  return {
    ...mockAttempt,
    ...overrides,
  }
}

function renderJobDetails(jobId: string | null = 'job-123') {
  const initialEntry = jobId
    ? `/jobs/${jobId}`
    : '/jobs'

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/jobs/:jobId"
          element={<JobDetails />}
        />
        <Route
          path="/jobs"
          element={<JobDetails />}
        />
      </Routes>
    </MemoryRouter>,
  )
}

function setupClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })

  return writeText
}

describe('JobDetails page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    vi.mocked(api.getJob).mockResolvedValue(createJob())
    vi.mocked(api.getJobAttempts).mockResolvedValue([
      createAttempt(),
    ])

    vi.mocked(api.cancelJob).mockResolvedValue({} as never)
    vi.mocked(api.retryJob).mockResolvedValue({} as never)

    vi.stubGlobal(
      'confirm',
      vi.fn().mockReturnValue(true),
    )
  })

  describe('initial loading', () => {
    it('shows the loading message before data is retrieved', () => {
      vi.mocked(api.getJob).mockReturnValue(
        new Promise(() => {}),
      )

      vi.mocked(api.getJobAttempts).mockReturnValue(
        new Promise(() => {}),
      )

      renderJobDetails()

      expect(
        screen.getByText('Loading job details...'),
      ).toBeInTheDocument()
    })

    it('loads the job using the URL job ID', async () => {
      renderJobDetails('job-123')

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledWith('job-123')
      })
    })

    it('loads execution attempts using the URL job ID', async () => {
      renderJobDetails('job-123')

      await waitFor(() => {
        expect(api.getJobAttempts).toHaveBeenCalledWith('job-123')
      })
    })

    it('loads job and attempts concurrently', async () => {
      renderJobDetails()

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledTimes(1)
        expect(api.getJobAttempts).toHaveBeenCalledTimes(1)
      })
    })

    it('hides the loading message after successful loading', async () => {
      renderJobDetails()

      expect(
        await screen.findByRole('heading', {
          name: 'Job Details',
        }),
      ).toBeInTheDocument()

      expect(
        screen.queryByText('Loading job details...'),
      ).not.toBeInTheDocument()
    })

    it('displays the complete job ID', async () => {
      renderJobDetails()

      expect(
        await screen.findByText(mockJob.id),
      ).toBeInTheDocument()
    })
  })

  describe('missing job ID and unavailable jobs', () => {
    it('displays an error when the URL has no job ID', async () => {
      renderJobDetails(null)

      expect(
        await screen.findByText('No job ID was provided.'),
      ).toBeInTheDocument()
    })

    it('does not call the API when the job ID is missing', async () => {
      renderJobDetails(null)

      expect(
        await screen.findByText('No job ID was provided.'),
      ).toBeInTheDocument()

      expect(api.getJob).not.toHaveBeenCalled()
      expect(api.getJobAttempts).not.toHaveBeenCalled()
    })

    it('displays an unavailable message when the job cannot be loaded', async () => {
      vi.mocked(api.getJob).mockRejectedValue(
        new Error('Job not found'),
      )

      renderJobDetails()

      expect(
        await screen.findByText('Unable to retrieve this job.'),
      ).toBeInTheDocument()
    })

    it('displays the API error when job loading fails', async () => {
      vi.mocked(api.getJob).mockRejectedValue(
        new Error('Job not found'),
      )

      renderJobDetails()

      expect(
        await screen.findByText('Job not found'),
      ).toBeInTheDocument()
    })

    it('displays a fallback error for non-Error rejections', async () => {
      vi.mocked(api.getJob).mockRejectedValue('unexpected failure')

      renderJobDetails()

      expect(
        await screen.findByText('Unable to load job details.'),
      ).toBeInTheDocument()
    })

    it('provides a link back to the jobs listing', async () => {
      vi.mocked(api.getJob).mockRejectedValue(
        new Error('Job not found'),
      )

      renderJobDetails()

      expect(
        await screen.findByRole('link', {
          name: /back to jobs/i,
        }),
      ).toHaveAttribute('href', '/jobs')
    })
  })

  describe('job summary', () => {
    it('displays the job summary heading', async () => {
      renderJobDetails()

      expect(
        await screen.findByRole('heading', {
          name: 'Job Summary',
        }),
      ).toBeInTheDocument()
    })

    it('displays the task name', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('demo.echo'),
      ).toBeInTheDocument()
    })

    it('displays the queue name', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('default'),
      ).toBeInTheDocument()
    })

    it('displays the priority', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('7/10'),
      ).toBeInTheDocument()
    })

    it('displays the attempt count and maximum attempts', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('2 / 5'),
      ).toBeInTheDocument()
    })

    it('displays the current job status', async () => {
      renderJobDetails()

      expect(
        await screen.findAllByText('completed'),
      ).toHaveLength(2)
    })

    it('displays the idempotency key', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('idempotency-123'),
      ).toBeInTheDocument()
    })

    it('displays an em dash when the idempotency key is missing', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ idempotency_key: null }),
      )

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.getAllByText('—').length,
      ).toBeGreaterThan(0)
    })

    it('displays the last error when present', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({
          status: 'dead_letter',
          last_error: 'Task execution failed permanently',
        }),
      )

      renderJobDetails()

      expect(
        await screen.findByText(
          'Task execution failed permanently',
        ),
      ).toBeInTheDocument()
    })

    it('does not display a last-error banner when there is no error', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.queryByText('Task execution failed permanently'),
      ).not.toBeInTheDocument()
    })

    it('displays the job payload as formatted JSON', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Payload',
      })

      expect(
        screen.getAllByText(/"message": "Hello ForgeFlow"/),
      ).toHaveLength(2)

      expect(
        screen.getByText(/"count": 3/),
      ).toBeInTheDocument()
    })
  })

  describe('execution attempts', () => {
    it('displays the execution attempts heading', async () => {
      renderJobDetails()

      expect(
        await screen.findByRole('heading', {
          name: 'Execution Attempts',
        }),
      ).toBeInTheDocument()
    })

    it('displays the number of recorded attempts', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt(),
        secondAttempt,
      ])

      renderJobDetails()

      expect(
        await screen.findByText('2 attempts recorded'),
      ).toBeInTheDocument()
    })

    it('uses singular wording for one attempt', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('1 attempt recorded'),
      ).toBeInTheDocument()
    })

    it('displays attempt numbers', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt(),
        secondAttempt,
      ])

      renderJobDetails()

      expect(await screen.findByText('#1')).toBeInTheDocument()
      expect(screen.getByText('#2')).toBeInTheDocument()
    })

    it('displays the attempt status', async () => {
      renderJobDetails()

      expect(
        await screen.findAllByText('completed'),
      ).toHaveLength(2)
    })

    it('displays the worker ID', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('worker-001'),
      ).toBeInTheDocument()
    })

    it('displays attempt duration in milliseconds below one second', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt({ duration_ms: 850 }),
      ])

      renderJobDetails()

      expect(
        await screen.findByText('850 ms'),
      ).toBeInTheDocument()
    })

    it('displays attempt duration in seconds above one second', async () => {
      renderJobDetails()

      expect(
        await screen.findByText('2.50 s'),
      ).toBeInTheDocument()
    })

    it('displays an em dash for an unavailable duration', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt({ duration_ms: null }),
      ])

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Execution Attempts',
      })

      expect(
        screen.getAllByText('—').length,
      ).toBeGreaterThan(0)
    })

    it('displays an empty-state message when there are no attempts', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([])

      renderJobDetails()

      expect(
        await screen.findByText(
          'No execution attempts have been recorded for this job.',
        ),
      ).toBeInTheDocument()
    })

    it('displays an em dash when the worker ID is empty', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt({ worker_id: '' }),
      ])

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Execution Attempts',
      })

      expect(
        screen.getAllByText('—').length,
      ).toBeGreaterThan(0)
    })

    it('displays an attempt result as formatted JSON', async () => {
      renderJobDetails()

      expect(
        await screen.findByRole('heading', {
          name: 'Attempt 1 Result',
        }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/"success": true/),
      ).toBeInTheDocument()
    })

    it('does not render a result panel when the result is null', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt({ result: null }),
      ])

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Execution Attempts',
      })

      expect(
        screen.queryByRole('heading', {
          name: 'Attempt 1 Result',
        }),
      ).not.toBeInTheDocument()
    })

    it('displays an attempt error message', async () => {
      vi.mocked(api.getJobAttempts).mockResolvedValue([
        createAttempt({
          error_message: 'Connection timeout',
          result: null,
          status: 'failed',
        }),
      ])

      renderJobDetails()

      expect(
        await screen.findByText(
          'Attempt 1: Connection timeout',
        ),
      ).toBeInTheDocument()
    })

    it('does not display an attempt error when error_message is null', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Execution Attempts',
      })

      expect(
        screen.queryByText(/Attempt 1:/),
      ).not.toBeInTheDocument()
    })

    it('continues displaying the job when attempts cannot be loaded', async () => {
      vi.mocked(api.getJobAttempts).mockRejectedValue(
        new Error('Attempts service unavailable'),
      )

      renderJobDetails()

      expect(
        await screen.findByRole('heading', {
          name: 'Job Summary',
        }),
      ).toBeInTheDocument()
    })

    it('displays a partial failure message when attempts cannot be retrieved', async () => {
      vi.mocked(api.getJobAttempts).mockRejectedValue(
        new Error('Attempts service unavailable'),
      )

      renderJobDetails()

      expect(
        await screen.findByText(
          'Job loaded, but execution attempts could not be retrieved.',
        ),
      ).toBeInTheDocument()
    })

    it('clears attempts when the attempts request fails', async () => {
      vi.mocked(api.getJobAttempts).mockRejectedValue(
        new Error('Attempts unavailable'),
      )

      renderJobDetails()

      await screen.findByText(
        'Job loaded, but execution attempts could not be retrieved.',
      )

      expect(
        screen.getByText(
          'No execution attempts have been recorded for this job.',
        ),
      ).toBeInTheDocument()
    })
  })

  
  describe('JSON copy actions', () => {
    it('copies the job payload as formatted JSON', async () => {
      const user = userEvent.setup()
      const writeText = setupClipboard()

      renderJobDetails()

      const payloadHeading = await screen.findByRole('heading', {
        name: 'Job Payload',
      })

      const payloadPanel = payloadHeading.closest('section')
      expect(payloadPanel).not.toBeNull()

      await user.click(
        within(payloadPanel!).getByRole('button', {
          name: 'Copy',
        }),
      )

      expect(writeText).toHaveBeenCalledWith(
        JSON.stringify(mockJob.payload, null, 2),
      )
    })

    it('copies an attempt result as formatted JSON', async () => {
      const user = userEvent.setup()
      const writeText = setupClipboard()

      renderJobDetails()

      const resultHeading = await screen.findByRole('heading', {
        name: 'Attempt 1 Result',
      })

      const resultPanel = resultHeading.closest('section')
      expect(resultPanel).not.toBeNull()

      await user.click(
        within(resultPanel!).getByRole('button', {
          name: 'Copy',
        }),
      )

      expect(writeText).toHaveBeenCalledWith(
        JSON.stringify(mockAttempt.result, null, 2),
      )
    })

    it('provides a descriptive title for the payload copy button', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Payload',
      })

      expect(
        screen.getByTitle('Copy job payload'),
      ).toBeInTheDocument()
    })
  })


  describe('status-dependent actions', () => {
    it('shows Cancel Job for pending jobs', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      expect(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      ).toBeInTheDocument()
    })

    it('shows Cancel Job for retrying jobs', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'retrying' }),
      )

      renderJobDetails()

      expect(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      ).toBeInTheDocument()
    })

    it('does not show Cancel Job for running jobs', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'running' }),
      )

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.queryByRole('button', {
          name: /cancel job/i,
        }),
      ).not.toBeInTheDocument()
    })

    it('does not show Cancel Job for completed jobs', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.queryByRole('button', {
          name: /cancel job/i,
        }),
      ).not.toBeInTheDocument()
    })

    it('shows Retry Job for dead-letter jobs', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      expect(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      ).toBeInTheDocument()
    })

    it('does not show Retry Job for pending jobs', async () => {
      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.queryByRole('button', {
          name: /retry job/i,
        }),
      ).not.toBeInTheDocument()
    })

    it('does not show Retry Job for completed jobs', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.queryByRole('button', {
          name: /retry job/i,
        }),
      ).not.toBeInTheDocument()
    })
  })

  describe('cancel action', () => {
    it('asks for confirmation before cancelling', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      expect(window.confirm).toHaveBeenCalledWith(
        'Are you sure you want to cancel this job?',
      )
    })

    it('does not cancel when confirmation is declined', async () => {
      const user = userEvent.setup()

      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false))

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      expect(api.cancelJob).not.toHaveBeenCalled()
    })

    it('calls the cancel API with the job ID', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      await waitFor(() => {
        expect(api.cancelJob).toHaveBeenCalledWith(mockJob.id)
      })
    })

    it('displays a successful cancellation notice', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      expect(
        await screen.findByText(
          'Job cancellation request completed.',
        ),
      ).toBeInTheDocument()
    })

    it('reloads job details after cancellation', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledTimes(2)
        expect(api.getJobAttempts).toHaveBeenCalledTimes(2)
      })
    })

    it('displays an error when cancellation fails', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      vi.mocked(api.cancelJob).mockRejectedValue(
        new Error('Cancellation rejected'),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      expect(
        await screen.findByText('Cancellation rejected'),
      ).toBeInTheDocument()
    })

    it('displays a fallback error when cancellation rejects with a non-Error value', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'pending' }),
      )

      vi.mocked(api.cancelJob).mockRejectedValue('unknown error')

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /cancel job/i,
        }),
      )

      expect(
        await screen.findByText('The requested action failed.'),
      ).toBeInTheDocument()
    })
  })

  describe('retry action', () => {
    it('asks for confirmation before retrying', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      expect(window.confirm).toHaveBeenCalledWith(
        'Are you sure you want to retry this job?',
      )
    })

    it('does not retry when confirmation is declined', async () => {
      const user = userEvent.setup()

      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false))

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      expect(api.retryJob).not.toHaveBeenCalled()
    })

    it('calls the retry API with the job ID', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      await waitFor(() => {
        expect(api.retryJob).toHaveBeenCalledWith(mockJob.id)
      })
    })

    it('displays a successful retry notice', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      expect(
        await screen.findByText(
          'Job retry request completed.',
        ),
      ).toBeInTheDocument()
    })

    it('reloads job details after retrying', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledTimes(2)
        expect(api.getJobAttempts).toHaveBeenCalledTimes(2)
      })
    })

    it('displays an error when retry fails', async () => {
      const user = userEvent.setup()

      vi.mocked(api.getJob).mockResolvedValue(
        createJob({ status: 'dead_letter' }),
      )

      vi.mocked(api.retryJob).mockRejectedValue(
        new Error('Retry request rejected'),
      )

      renderJobDetails()

      await user.click(
        await screen.findByRole('button', {
          name: /retry job/i,
        }),
      )

      expect(
        await screen.findByText('Retry request rejected'),
      ).toBeInTheDocument()
    })
  })

  describe('manual refresh', () => {
    it('provides a Refresh button', async () => {
      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      expect(
        screen.getByRole('button', {
          name: /refresh/i,
        }),
      ).toBeInTheDocument()
    })

    it('reloads job details when Refresh is clicked', async () => {
      const user = userEvent.setup()

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      await user.click(
        screen.getByRole('button', {
          name: /refresh/i,
        }),
      )

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledTimes(2)
        expect(api.getJobAttempts).toHaveBeenCalledTimes(2)
      })
    })

    it('disables Refresh while a refresh is in progress', async () => {
      const user = userEvent.setup()

      let resolveJob!: (value: Job) => void

      vi.mocked(api.getJob).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveJob = resolve
          }),
      )

      renderJobDetails()

      await waitFor(() => {
        expect(api.getJob).toHaveBeenCalledTimes(1)
      })

      resolveJob(createJob())

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      let resolveRefresh!: (value: Job) => void

      vi.mocked(api.getJob).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve
          }),
      )

      await user.click(
        screen.getByRole('button', {
          name: /refresh/i,
        }),
      )

      await waitFor(() => {
        expect(
          screen.getByRole('button', {
            name: /refresh/i,
          }),
        ).toBeDisabled()
      })

      resolveRefresh(createJob())
    })

    it('preserves the job display when a manual refresh fails', async () => {
      const user = userEvent.setup()

      renderJobDetails()

      await screen.findByRole('heading', {
        name: 'Job Summary',
      })

      vi.mocked(api.getJob).mockRejectedValueOnce(
        new Error('Refresh failed'),
      )

      await user.click(
        screen.getByRole('button', {
          name: /refresh/i,
        }),
      )

      expect(
        await screen.findByText('Refresh failed'),
      ).toBeInTheDocument()

      expect(
        screen.getByText('demo.echo'),
      ).toBeInTheDocument()
    })
  })

  describe('navigation', () => {
    it('provides a Back to Jobs link', async () => {
      renderJobDetails()

      expect(
        await screen.findByRole('link', {
          name: /back to jobs/i,
        }),
      ).toHaveAttribute('href', '/jobs')
    })
  })
})
