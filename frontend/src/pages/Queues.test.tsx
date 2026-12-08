
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import Queues from './Queues'
import { api } from '../api/client'
import type { QueueSummary } from '../types/queue'
import type { Job } from '../types/job'

const { mockNavigate, mockConfirm } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockConfirm: vi.fn(),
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
    getQueues: vi.fn(),
    getQueueJobs: vi.fn(),
    pauseQueue: vi.fn(),
    resumeQueue: vi.fn(),
  },
}))

function createQueue(
  overrides: Partial<QueueSummary> = {},
): QueueSummary {
  return {
    queue_name: 'default',
    total_jobs: 12,
    pending_jobs: 3,
    running_jobs: 2,
    retrying_jobs: 1,
    completed_jobs: 4,
    dead_letter_jobs: 1,
    cancelled_jobs: 1,
    queue_depth: 4,
    is_paused: false,
    ...overrides,
  }
}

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

const defaultQueue = createQueue()

async function renderQueues() {
  render(<Queues />)
  await screen.findByText('demo.echo')
}

describe('Queues page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mockConfirm.mockReturnValue(true)
    vi.stubGlobal('confirm', mockConfirm)

    vi.mocked(api.getQueues).mockResolvedValue({
      items: [defaultQueue],
      total: 1,
    })

    vi.mocked(api.getQueueJobs).mockResolvedValue(
      createJobResponse(),
    )

    vi.mocked(api.pauseQueue).mockResolvedValue({
      queue_name: 'default',
      is_paused: true,
      message: 'Queue paused successfully',
    })

    vi.mocked(api.resumeQueue).mockResolvedValue({
      queue_name: 'default',
      is_paused: false,
      message: 'Queue resumed successfully',
    })
  })

  describe('initial loading and display', () => {
    it('loads queues when the page opens', async () => {
      await renderQueues()

      expect(api.getQueues).toHaveBeenCalled()
    })

    it('loads jobs for the initially selected queue', async () => {
      await renderQueues()

      expect(api.getQueueJobs).toHaveBeenCalledWith(
        'default',
        20,
        0,
        undefined,
      )
    })

    it('displays the registered queue name', async () => {
      await renderQueues()

      expect(screen.getByText('default')).toBeInTheDocument()
    })

    it('displays the queue job counts', async () => {
      await renderQueues()

      expect(screen.getByText('12')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
      expect(screen.getByText('2')).toBeInTheDocument()
      expect(screen.getAllByText('4')).toHaveLength(2)
    })

    it('displays the selected queue jobs', async () => {
  await renderQueues()

  expect(screen.getByText('demo.echo')).toBeInTheDocument()
  expect(screen.getByText('8202bf08...')).toBeInTheDocument()
  expect(screen.getByText('pending')).toBeInTheDocument()
}) 

    it('displays the job priority and attempt information', async () => {
      await renderQueues()

      expect(screen.getByText('5/10')).toBeInTheDocument()
      expect(screen.getByText('1/3')).toBeInTheDocument()
    })

    it('shows a loading state while queues are being fetched', () => {
      vi.mocked(api.getQueues).mockReturnValue(
        new Promise(() => {}),
      )

      render(<Queues />)

      expect(
        screen.getByText(/loading/i),
      ).toBeInTheDocument()
    })

    it('shows a loading state while queue jobs are being fetched', () => {
      vi.mocked(api.getQueueJobs).mockReturnValue(
        new Promise(() => {}),
      )

      render(<Queues />)

      expect(
        screen.getByText(/loading/i),
      ).toBeInTheDocument()
    })

    it('displays an empty state when no queues exist', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [],
        total: 0,
      })

      render(<Queues />)

      await waitFor(() => {
        expect(api.getQueues).toHaveBeenCalled()
      })

      expect(
        screen.queryByText('demo.echo'),
      ).not.toBeInTheDocument()
    })

    it('handles a queue-list API error', async () => {
      vi.mocked(api.getQueues).mockRejectedValueOnce(
        new Error('Unable to load queues'),
      )

      render(<Queues />)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to load queues',
      )
    })

    it('handles a queue-jobs API error', async () => {
      vi.mocked(api.getQueueJobs).mockRejectedValueOnce(
        new Error('Unable to load queue jobs'),
      )

      render(<Queues />)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to load queue jobs',
      )
    })

    it('allows the user to dismiss an error', async () => {
      vi.mocked(api.getQueues).mockRejectedValueOnce(
        new Error('Unable to load queues'),
      )

      render(<Queues />)

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Unable to load queues')

      const dismissButton = alert.querySelector('button')
      expect(dismissButton).not.toBeNull()

      fireEvent.click(dismissButton!)

      await waitFor(() => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      })
    })
  })

  describe('queue selection and filtering', () => {
    it('selects the first available queue by default', async () => {
      await renderQueues()

      expect(api.getQueueJobs).toHaveBeenCalledWith(
        'default',
        20,
        0,
        undefined,
      )
    })

    it('loads jobs for another selected queue', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          defaultQueue,
          createQueue({
            queue_name: 'emails',
            total_jobs: 5,
            queue_depth: 2,
          }),
        ],
        total: 2,
      })

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: 'emails' }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenCalledWith(
          'emails',
          20,
          0,
          undefined,
        )
      })
    })

    it('does not reload jobs when the selected queue is clicked again', async () => {
      await renderQueues()

      const initialCalls = vi.mocked(api.getQueueJobs).mock.calls.length

      fireEvent.click(
        screen.getByRole('button', { name: 'default' }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenCalledTimes(initialCalls)
      })
    })

    it('passes the selected status filter to the API', async () => {
      await renderQueues()

      fireEvent.change(
        screen.getByRole('combobox', {
          name: /filter queue jobs by status/i,
        }),
        { target: { value: 'completed' } },
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          0,
          'completed',
        )
      })
    })

    it('supports filtering by dead-letter status', async () => {
      await renderQueues()

      fireEvent.change(
        screen.getByRole('combobox', {
          name: /filter queue jobs by status/i,
        }),
        { target: { value: 'dead_letter' } },
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          0,
          'dead_letter',
        )
      })
    })

    it('passes undefined to the API when all statuses are selected', async () => {
      await renderQueues()

      const filter = screen.getByRole('combobox', {
        name: /filter queue jobs by status/i,
      })

      fireEvent.change(filter, {
        target: { value: 'completed' },
      })

      fireEvent.change(filter, {
        target: { value: 'all' },
      })

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          0,
          undefined,
        )
      })
    })
  })

  describe('pagination', () => {
    it('displays the current page range', async () => {
      vi.mocked(api.getQueueJobs).mockResolvedValue(
        createJobResponse(
          [createJob()],
          45,
          0,
        ),
      )

      await renderQueues()

      expect(screen.getByText(/showing/i)).toBeInTheDocument()
      expect(screen.getByText(/45/)).toBeInTheDocument()
    })

    it('loads the next page when the next button is clicked', async () => {
      vi.mocked(api.getQueueJobs).mockResolvedValue(
        createJobResponse([createJob()], 45, 0),
      )

      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /next/i }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          20,
          undefined,
        )
      })
    })

    it('loads the previous page when the previous button is clicked', async () => {
      vi.mocked(api.getQueueJobs).mockResolvedValue(
        createJobResponse([createJob()], 45, 0),
      )

      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /next/i }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          20,
          undefined,
        )
      })

      fireEvent.click(
        screen.getByRole('button', { name: /previous/i }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenLastCalledWith(
          'default',
          20,
          0,
          undefined,
        )
      })
    })
  })

  describe('queue controls', () => {
    it('asks for confirmation before pausing a queue', async () => {
      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /pause/i }),
      )

      expect(mockConfirm).toHaveBeenCalled()
    })

    it('does not pause a queue when confirmation is declined', async () => {
      mockConfirm.mockReturnValue(false)

      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /pause/i }),
      )

      expect(api.pauseQueue).not.toHaveBeenCalled()
    })

    it('pauses a queue after confirmation', async () => {
      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /pause/i }),
      )

      await waitFor(() => {
        expect(api.pauseQueue).toHaveBeenCalledWith('default')
      })
    })

    it('displays the successful pause response', async () => {
      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /pause/i }),
      )

      expect(
        await screen.findByRole('status'),
      ).toHaveTextContent('Queue paused successfully')
    })

    it('asks for confirmation before resuming a paused queue', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          createQueue({ is_paused: true }),
        ],
        total: 1,
      })

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: /resume/i }),
      )

      expect(mockConfirm).toHaveBeenCalled()
    })

    it('does not resume a queue when confirmation is declined', async () => {
      mockConfirm.mockReturnValue(false)

      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          createQueue({ is_paused: true }),
        ],
        total: 1,
      })

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: /resume/i }),
      )

      expect(api.resumeQueue).not.toHaveBeenCalled()
    })

    it('resumes a paused queue after confirmation', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          createQueue({ is_paused: true }),
        ],
        total: 1,
      })

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: /resume/i }),
      )

      await waitFor(() => {
        expect(api.resumeQueue).toHaveBeenCalledWith('default')
      })
    })

    it('displays the successful resume response', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          createQueue({ is_paused: true }),
        ],
        total: 1,
      })

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: /resume/i }),
      )

      expect(
        await screen.findByRole('status'),
      ).toHaveTextContent('Queue resumed successfully')
    })

    it('handles a pause API error', async () => {
      vi.mocked(api.pauseQueue).mockRejectedValueOnce(
        new Error('Pause failed'),
      )

      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: /pause/i }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Pause failed',
      )
    })

    it('handles a resume API error', async () => {
      vi.mocked(api.getQueues).mockResolvedValue({
        items: [
          createQueue({ is_paused: true }),
        ],
        total: 1,
      })

      vi.mocked(api.resumeQueue).mockRejectedValueOnce(
        new Error('Resume failed'),
      )

      render(<Queues />)

      await screen.findByText('demo.echo')

      fireEvent.click(
        screen.getByRole('button', { name: /resume/i }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Resume failed',
      )
    })
  })

  describe('refresh and navigation', () => {
    it('refreshes queue data when the refresh button is clicked', async () => {
      await renderQueues()

      const initialCalls = vi.mocked(api.getQueues).mock.calls.length

      fireEvent.click(
        screen.getByRole('button', { name: /refresh/i }),
      )

      await waitFor(() => {
        expect(api.getQueues).toHaveBeenCalledTimes(initialCalls + 1)
      })
    })

    it('refreshes jobs for the selected queue', async () => {
      await renderQueues()

      const initialCalls = vi.mocked(api.getQueueJobs).mock.calls.length

      fireEvent.click(
        screen.getByRole('button', { name: /refresh/i }),
      )

      await waitFor(() => {
        expect(api.getQueueJobs).toHaveBeenCalledTimes(initialCalls + 1)
      })
    })

    it('navigates to the selected job details page', async () => {
      await renderQueues()

      fireEvent.click(
        screen.getByRole('button', { name: 'View demo.echo' }),
      )

      expect(mockNavigate).toHaveBeenCalledWith(
        '/jobs/8202bf08-ba71-4f23-bf31-a21eaa518130',
      )
    })
  })
})
