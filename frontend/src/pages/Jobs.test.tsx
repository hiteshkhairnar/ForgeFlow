
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import Jobs from './Jobs'
import { api } from '../api/client'
import type { Job, JobMetrics } from '../types/job'

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('react-router-dom')>()

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('../api/client', () => ({
  api: {
    getJobs: vi.fn(),
    getMetrics: vi.fn(),
    cancelJob: vi.fn(),
    retryJob: vi.fn(),
  },
}))

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: '8202bf08-ba71-4f23-bf31-a21eaa518130',
    task_name: 'demo.echo',
    queue_name: 'default',
    payload: { message: 'Hello ForgeFlow' },
    status: 'pending',
    priority: 5,
    run_at: '2026-12-07T10:00:00Z',
    max_attempts: 3,
    attempts: 1,
    idempotency_key: null,
    last_error: null,
    created_at: '2026-12-07T10:00:00Z',
    updated_at: '2026-12-07T10:00:00Z',
    started_at: null,
    completed_at: null,
    ...overrides,
  }
}

function createMetrics(
  overrides: Partial<JobMetrics> = {},
): JobMetrics {
  return {
    total_jobs: 100,
    jobs_by_status: {
      pending: 10,
      running: 5,
      completed: 75,
      dead_letter: 5,
      cancelled: 5,
    },
    pending_queue_depth: 10,
    retrying_queue_depth: 0,
    running_jobs: 5,
    completed_jobs: 75,
    dead_letter_jobs: 5,
    cancelled_jobs: 5,
    total_attempts: 120,
    successful_attempts: 90,
    failed_attempts: 30,
    ...overrides,
  }
}

function createJobResponse(
  items: Job[] = [createJob()],
  total = items.length,
  offset = 0,
) {
  return {
    items,
    total,
    limit: 20,
    offset,
  }
}

async function renderJobs() {
  render(<Jobs />)
  await screen.findByText('demo.echo')
}

describe('Jobs page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    vi.mocked(api.getJobs).mockResolvedValue(createJobResponse())
    vi.mocked(api.getMetrics).mockResolvedValue(createMetrics())
    vi.mocked(api.cancelJob).mockResolvedValue(createJob({
      status: 'cancelled',
    }))
    vi.mocked(api.retryJob).mockResolvedValue(createJob({
      status: 'pending',
    }))
  })

  describe('initial loading and display', () => {
    it('loads jobs and metrics when the page opens', async () => {
      await renderJobs()

      expect(api.getJobs).toHaveBeenCalledWith(20, 0, expect.any(Object))
      expect(api.getMetrics).toHaveBeenCalled()
    })

    it('displays the job task name and queue', async () => {
      await renderJobs()

      expect(screen.getByText('demo.echo')).toBeInTheDocument()
      expect(screen.getByText('default')).toBeInTheDocument()
    })

    it('displays system-wide job metrics', async () => {
  await renderJobs()

  expect(screen.getByText('100')).toBeInTheDocument()
  expect(screen.getByText('75')).toBeInTheDocument()
  expect(screen.getAllByText('5')).toHaveLength(2)
})

    it('displays the job priority label', async () => {
      await renderJobs()

      expect(screen.getByText('Normal')).toBeInTheDocument()
      expect(screen.getByText('5/10')).toBeInTheDocument()
    })

    it('displays the loading message while the request is pending', () => {
      vi.mocked(api.getJobs).mockReturnValue(new Promise(() => {}))

      render(<Jobs />)

      expect(
        screen.getByText('Loading jobs from the ForgeFlow API...'),
      ).toBeInTheDocument()
    })

    it('displays an empty state when no jobs exist', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(createJobResponse([], 0))

      render(<Jobs />)

      expect(
        await screen.findByText(
          'No jobs have been recorded yet. Create your first job.',
        ),
      ).toBeInTheDocument()
    })

    it('displays an error when the jobs request fails', async () => {
      vi.mocked(api.getJobs).mockRejectedValueOnce(
        new Error('Backend unavailable'),
      )

      render(<Jobs />)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Backend unavailable',
      )
    })

    it('allows the user to dismiss an error', async () => {
      vi.mocked(api.getJobs).mockRejectedValueOnce(
        new Error('Backend unavailable'),
      )

      render(<Jobs />)

      await screen.findByRole('alert')

      fireEvent.click(
        screen.getByRole('button', { name: 'Dismiss error' }),
      )

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  describe('search and filters', () => {
    it('debounces search input before requesting filtered jobs', async () => {
      await renderJobs()

      vi.mocked(api.getJobs).mockClear()

      fireEvent.change(
        screen.getByRole('textbox', { name: 'Search all jobs' }),
        { target: { value: 'email' } },
      )

      await waitFor(
        () => {
          expect(api.getJobs).toHaveBeenCalledWith(
            20,
            0,
            expect.objectContaining({ search: 'email' }),
          )
        },
        { timeout: 2000 },
      )
    })

    it('clears the search input', async () => {
      await renderJobs()

      const searchInput = screen.getByRole('textbox', {
        name: 'Search all jobs',
      })

      fireEvent.change(searchInput, {
        target: { value: 'demo' },
      })

      fireEvent.click(
        screen.getByRole('button', { name: 'Clear search' }),
      )

      expect(searchInput).toHaveValue('')
    })

    it('filters jobs by status', async () => {
      await renderJobs()

      fireEvent.change(
        screen.getByRole('combobox', { name: 'Filter by status' }),
        { target: { value: 'completed' } },
      )

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({ status: 'completed' }),
        )
      })
    })

    it('opens and closes advanced filters', async () => {
      await renderJobs()

      const toggle = screen.getByRole('button', { name: /More filters/ })

      fireEvent.click(toggle)

      expect(
        screen.getByRole('textbox', { name: 'Filter by queue' }),
      ).toBeInTheDocument()

      fireEvent.click(toggle)

      expect(
        screen.queryByRole('textbox', { name: 'Filter by queue' }),
      ).not.toBeInTheDocument()
    })

    it('applies queue, task and priority filters', async () => {
      await renderJobs()

      fireEvent.click(screen.getByRole('button', { name: /More filters/ }))

      fireEvent.change(
        screen.getByRole('textbox', { name: 'Filter by queue' }),
        { target: { value: 'critical' } },
      )

      fireEvent.change(
        screen.getByRole('textbox', { name: 'Filter by task' }),
        { target: { value: 'demo.echo' } },
      )

      fireEvent.change(
        screen.getByRole('combobox', { name: 'Filter by priority' }),
        { target: { value: '8' } },
      )

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            queue_name: 'critical',
            task_name: 'demo.echo',
            priority: 8,
          }),
        )
      })
    })

    it('applies date range filters', async () => {
      await renderJobs()

      fireEvent.click(screen.getByRole('button', { name: /More filters/ }))

      fireEvent.change(screen.getByLabelText('Created after'), {
        target: { value: '2026-12-01' },
      })

      fireEvent.change(screen.getByLabelText('Created before'), {
        target: { value: '2026-12-07' },
      })

      await waitFor(() => {
        const filters = vi.mocked(api.getJobs).mock.lastCall?.[2]

        expect(filters?.created_after).toBeDefined()
        expect(filters?.created_before).toBeDefined()
      })
    })

    it('clears all active filters', async () => {
      await renderJobs()

      fireEvent.change(
        screen.getByRole('combobox', { name: 'Filter by status' }),
        { target: { value: 'completed' } },
      )

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({ status: 'completed' }),
        )
      })

      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          0,
          expect.objectContaining({
            status: undefined,
            queue_name: undefined,
            priority: undefined,
            task_name: undefined,
            created_after: undefined,
            created_before: undefined,
          }),
        )
      })
    })

    it('shows a filtered empty state when no results match', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(createJobResponse([], 0))

      render(<Jobs />)

      await screen.findByText(
        'No jobs have been recorded yet. Create your first job.',
      )

      fireEvent.change(
        screen.getByRole('combobox', { name: 'Filter by status' }),
        { target: { value: 'completed' } },
      )

      expect(
        await screen.findByText('No jobs match the selected filters.'),
      ).toBeInTheDocument()
    })
  })

  describe('pagination and refresh', () => {
    it('displays the current pagination information', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([createJob()], 45),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
      expect(
        screen.getByText('Showing 1–1 of 45 matching jobs'),
      ).toBeInTheDocument()
    })

    it('loads the next page', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([createJob()], 45),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          20,
          expect.any(Object),
        )
      })

      expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    })

    it('loads the previous page', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([createJob()], 45),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          20,
          expect.any(Object),
        )
      })

      fireEvent.click(screen.getByRole('button', { name: 'Previous' }))

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenLastCalledWith(
          20,
          0,
          expect.any(Object),
        )
      })
    })

    it('disables Previous on the first page', async () => {
      await renderJobs()

      expect(
        screen.getByRole('button', { name: 'Previous' }),
      ).toBeDisabled()
    })

    it('refreshes the jobs list', async () => {
      await renderJobs()

      vi.mocked(api.getJobs).mockClear()

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

      await waitFor(() => {
        expect(api.getJobs).toHaveBeenCalled()
        expect(api.getMetrics).toHaveBeenCalled()
      })
    })
  })

  describe('job actions and navigation', () => {
    it('navigates to the create job page', async () => {
      await renderJobs()

      fireEvent.click(screen.getByRole('button', { name: 'Create Job' }))

      expect(mockNavigate).toHaveBeenCalledWith('/jobs/new')
    })

    it('navigates to job details', async () => {
      await renderJobs()

      fireEvent.click(
        screen.getByRole('button', { name: 'View demo.echo' }),
      )

      expect(mockNavigate).toHaveBeenCalledWith(
        '/jobs/8202bf08-ba71-4f23-bf31-a21eaa518130',
      )
    })

    it('cancels a pending job after confirmation', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)

      await renderJobs()

      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel demo.echo' }),
      )

      await waitFor(() => {
        expect(api.cancelJob).toHaveBeenCalledWith(
          '8202bf08-ba71-4f23-bf31-a21eaa518130',
        )
      })

      expect(await screen.findByRole('status')).toHaveTextContent(
        'Job "demo.echo" was cancelled.',
      )
    })

    it('does not cancel a job when confirmation is declined', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false)

      await renderJobs()

      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel demo.echo' }),
      )

      expect(api.cancelJob).not.toHaveBeenCalled()
    })

    it('manually retries a dead-letter job after confirmation', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)

      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([
          createJob({ status: 'dead_letter' }),
        ]),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: 'Retry demo.echo' }),
      )

      await waitFor(() => {
        expect(api.retryJob).toHaveBeenCalledWith(
          '8202bf08-ba71-4f23-bf31-a21eaa518130',
        )
      })

      expect(await screen.findByRole('status')).toHaveTextContent(
        'Job "demo.echo" was queued for retry.',
      )
    })

    it('does not retry a job when confirmation is declined', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false)

      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([
          createJob({ status: 'dead_letter' }),
        ]),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: 'Retry demo.echo' }),
      )

      expect(api.retryJob).not.toHaveBeenCalled()
    })

    it('displays an error when cancellation fails', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)

      vi.mocked(api.cancelJob).mockRejectedValueOnce(
        new Error('Cancellation failed'),
      )

      await renderJobs()

      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel demo.echo' }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Cancellation failed',
      )
    })

    it('displays an error when retry fails', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)

      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([
          createJob({ status: 'dead_letter' }),
        ]),
      )

      vi.mocked(api.retryJob).mockRejectedValueOnce(
        new Error('Retry failed'),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: 'Retry demo.echo' }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Retry failed',
      )
    })

    it('allows the user to dismiss a successful action notification', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)

      await renderJobs()

      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel demo.echo' }),
      )

      await screen.findByRole('status')

      fireEvent.click(
        screen.getByRole('button', { name: 'Dismiss notification' }),
      )

      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })

    it('does not show cancel controls for completed jobs', async () => {
      vi.mocked(api.getJobs).mockResolvedValue(
        createJobResponse([
          createJob({ status: 'completed' }),
        ]),
      )

      render(<Jobs />)

      await screen.findByText('demo.echo')

      expect(
        screen.queryByRole('button', { name: 'Cancel demo.echo' }),
      ).not.toBeInTheDocument()
    })

    it('does not show retry controls for non-dead-letter jobs', async () => {
      await renderJobs()

      expect(
        screen.queryByRole('button', { name: 'Retry demo.echo' }),
      ).not.toBeInTheDocument()
    })
  })
})
