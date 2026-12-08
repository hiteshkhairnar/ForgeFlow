
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

import DeadLetterQueue from './DeadLetterQueue'
import { api, ApiError } from '../api/client'
import type { Job } from '../types/job'

vi.mock('../api/client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/client')>()

  return {
    ...actual,
    api: {
      ...actual.api,
      getDeadLetterJobs: vi.fn(),
      retryJob: vi.fn(),
    },
  }
})

const mockConfirm = vi.fn()

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: '8202bf08-ba71-4f23-bf31-a21eaa518130',
    task_name: 'demo.echo',
    queue_name: 'default',
    payload: { message: 'Hello ForgeFlow' },
    status: 'dead_letter',
    priority: 5,
    run_at: '2026-12-07T10:00:00Z',
    max_attempts: 3,
    attempts: 3,
    idempotency_key: null,
    last_error: 'Task execution failed',
    created_at: '2026-12-07T10:00:00Z',
    updated_at: '2026-12-07T12:00:00Z',
    started_at: '2026-12-07T10:00:00Z',
    completed_at: null,
    ...overrides,
  }
}

function createResponse(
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

function renderDeadLetterQueue() {
  return render(
    <MemoryRouter>
      <DeadLetterQueue />
    </MemoryRouter>,
  )
}

async function renderLoadedPage() {
  renderDeadLetterQueue()
  await screen.findByText('demo.echo')
}

describe('Dead Letter Queue page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mockConfirm.mockReturnValue(true)
    vi.stubGlobal('confirm', mockConfirm)

    vi.mocked(api.getDeadLetterJobs).mockResolvedValue(
      createResponse(),
    )

    vi.mocked(api.retryJob).mockResolvedValue(
      createJob({ status: 'pending' }),
    )
  })

  describe('initial loading and display', () => {
    it('loads dead-letter jobs when the page opens', async () => {
      await renderLoadedPage()

      expect(api.getDeadLetterJobs).toHaveBeenCalledWith(20, 0)
    })

    it('displays the page heading and description', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', { name: 'Dead Letter Queue' }),
      ).toBeInTheDocument()

      expect(
        screen.getByText(/Investigate jobs that exhausted their retry attempts/),
      ).toBeInTheDocument()
    })

    it('displays the failed jobs section', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', {
          name: 'Failed jobs requiring attention',
        }),
      ).toBeInTheDocument()
    })

    it('displays the total dead-letter job count', async () => {
      vi.mocked(api.getDeadLetterJobs).mockResolvedValue(
        createResponse([createJob()], 42),
      )

      await renderLoadedPage()

      expect(screen.getByText('42')).toBeInTheDocument()
    })

    it('displays the task and queue names', async () => {
      await renderLoadedPage()

      expect(screen.getByText('demo.echo')).toBeInTheDocument()
      expect(screen.getByText('default')).toBeInTheDocument()
    })

    it('displays the shortened job ID', async () => {
      await renderLoadedPage()

      expect(screen.getByText('8202bf08...')).toBeInTheDocument()
    })

    it('displays priority and attempt counts', async () => {
      await renderLoadedPage()

      expect(screen.getByText('5/10')).toBeInTheDocument()
      expect(screen.getByText('3 / 3')).toBeInTheDocument()
    })

    it('displays the last recorded error', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('Task execution failed'),
      ).toBeInTheDocument()
    })

    it('provides the full error message as a tooltip', async () => {
      await renderLoadedPage()

      expect(
        screen.getByTitle('Task execution failed'),
      ).toBeInTheDocument()
    })

    it('displays a fallback when no error message was recorded', async () => {
      vi.mocked(api.getDeadLetterJobs).mockResolvedValue(
        createResponse([
          createJob({ last_error: null }),
        ]),
      )

      await renderDeadLetterQueue()

      expect(
        await screen.findByText('No error recorded'),
      ).toBeInTheDocument()

      expect(
        screen.getByTitle('No error message recorded'),
      ).toBeInTheDocument()
    })

    
it('displays job creation and update dates', async () => {
  await renderLoadedPage()

  const createdDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date('2026-12-07T10:00:00Z'))

  const updatedDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date('2026-12-07T12:00:00Z'))

  expect(
    screen.getByText(`Created: ${createdDate}`),
  ).toBeInTheDocument()

  expect(
    screen.getByText(updatedDate),
  ).toBeInTheDocument()
})


    it('links job IDs to their details page', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('link', { name: '8202bf08...' }),
      ).toHaveAttribute(
        'href',
        '/jobs/8202bf08-ba71-4f23-bf31-a21eaa518130',
      )
    })

    it('provides a Details link for each job', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('link', { name: 'Details' }),
      ).toHaveAttribute(
        'href',
        '/jobs/8202bf08-ba71-4f23-bf31-a21eaa518130',
      )
    })

    it('shows a loading state while the API request is pending', async () => {
      let resolveRequest!: (value: ReturnType<typeof createResponse>) => void

      vi.mocked(api.getDeadLetterJobs).mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve
        }),
      )

      renderDeadLetterQueue()

      expect(
        await screen.findByText('Loading dead-letter jobs...'),
      ).toBeInTheDocument()

      resolveRequest(createResponse())

      expect(await screen.findByText('demo.echo')).toBeInTheDocument()
    })

    it('displays an empty state when no dead-letter jobs exist', async () => {
      vi.mocked(api.getDeadLetterJobs).mockResolvedValue(
        createResponse([], 0),
      )

      renderDeadLetterQueue()

      expect(
        await screen.findByText(
          'No jobs are currently in the dead-letter queue.',
        ),
      ).toBeInTheDocument()

      expect(screen.getByText('0')).toBeInTheDocument()
    })
  })

  describe('error handling', () => {
    it('displays an API-specific error', async () => {
      vi.mocked(api.getDeadLetterJobs).mockRejectedValue(
        new ApiError('Database unavailable', 503),
      )

      renderDeadLetterQueue()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Database unavailable',
      )
    })

    it('displays a fallback for unexpected API failures', async () => {
      vi.mocked(api.getDeadLetterJobs).mockRejectedValue(
        new Error('Unexpected failure'),
      )

      renderDeadLetterQueue()

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to load dead-letter jobs. Check the API connection and try again.',
      )
    })

    it('displays an empty-result message after a loading failure', async () => {
      vi.mocked(api.getDeadLetterJobs).mockRejectedValue(
        new Error('Network error'),
      )

      renderDeadLetterQueue()

      expect(
        await screen.findByText(
          'Dead-letter jobs could not be loaded.',
        ),
      ).toBeInTheDocument()
    })

    it('allows retrying the loading request after an error', async () => {
      vi.mocked(api.getDeadLetterJobs)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce(createResponse())

      renderDeadLetterQueue()

      await screen.findByRole('alert')

      fireEvent.click(
        screen.getByRole('button', { name: 'Retry loading' }),
      )

      expect(await screen.findByText('demo.echo')).toBeInTheDocument()
      expect(api.getDeadLetterJobs).toHaveBeenCalledTimes(2)
    })
  })

  describe('retry workflow', () => {
    it('asks for confirmation before retrying a job', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(mockConfirm).toHaveBeenCalledWith(
        'Retry job 8202bf08-ba71-4f23-bf31-a21eaa518130 (demo.echo)? It will be returned to the queue for execution.',
      )
    })

    it('does not retry when confirmation is declined', async () => {
      mockConfirm.mockReturnValue(false)

      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(api.retryJob).not.toHaveBeenCalled()
      expect(api.getDeadLetterJobs).toHaveBeenCalledTimes(1)
    })

    it('retries the selected job after confirmation', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      await waitFor(() => {
        expect(api.retryJob).toHaveBeenCalledWith(
          '8202bf08-ba71-4f23-bf31-a21eaa518130',
        )
      })
    })

    it('displays a success notification after retrying', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(
        await screen.findByRole('status'),
      ).toHaveTextContent(
        'Job 8202bf08 was successfully scheduled for retry.',
      )
    })

    it('refreshes the dead-letter list after a successful retry', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      await waitFor(() => {
        expect(api.getDeadLetterJobs).toHaveBeenCalledTimes(2)
      })
    })

    it('dismisses the success notification', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      const notification = await screen.findByRole('status')

      fireEvent.click(
        screen.getByRole('button', { name: 'Dismiss notification' }),
      )

      await waitFor(() => {
        expect(notification).not.toBeInTheDocument()
      })
    })

    it('displays an API-specific retry error', async () => {
      vi.mocked(api.retryJob).mockRejectedValue(
        new ApiError('Retry is not allowed', 409),
      )

      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Retry is not allowed',
      )
    })

    it('displays a fallback for unexpected retry failures', async () => {
      vi.mocked(api.retryJob).mockRejectedValue(
        new Error('Unexpected failure'),
      )

      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Unable to retry this job. Please try again.',
      )
    })

    it('does not show a success notification when retry fails', async () => {
      vi.mocked(api.retryJob).mockRejectedValue(
        new Error('Retry failed'),
      )

      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      await screen.findByRole('alert')

      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })

  describe('refresh behavior', () => {
    it('refreshes the dead-letter jobs when Refresh is clicked', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

      await waitFor(() => {
        expect(api.getDeadLetterJobs).toHaveBeenCalledTimes(2)
      })
    })

    it('clears an existing success notification when refreshing', async () => {
      await renderLoadedPage()

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

      await screen.findByRole('status')

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

      await waitFor(() => {
        expect(screen.queryByRole('status')).not.toBeInTheDocument()
      })
    })
  })

  describe('pagination', () => {
    it('requests the first page with offset zero', async () => {
      await renderLoadedPage()

      expect(api.getDeadLetterJobs).toHaveBeenCalledWith(20, 0)
    })

    it('displays the first page and item range', async () => {
      vi.mocked(api.getDeadLetterJobs).mockResolvedValue(
        createResponse([createJob()], 45),
      )

      await renderLoadedPage()

      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
      expect(screen.getByText(/Showing 1/)).toBeInTheDocument()
    })

    it('loads the next page', async () => {
      vi.mocked(api.getDeadLetterJobs)
        .mockResolvedValueOnce(
          createResponse(
            Array.from({ length: 20 }, (_, index) =>
              createJob({
                id: `job-${index}`,
                task_name: `task.${index}`,
              }),
            ),
            25,
          ),
        )
        .mockResolvedValueOnce(
          createResponse(
            [createJob({ id: 'job-next', task_name: 'demo.next' })],
            25,
            20,
          ),
        )

      renderDeadLetterQueue()

      expect(
        await screen.findByText('task.0'),
      ).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))

      expect(await screen.findByText('demo.next')).toBeInTheDocument()

      expect(api.getDeadLetterJobs).toHaveBeenLastCalledWith(20, 20)
      expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    })

    it('loads the previous page', async () => {
      vi.mocked(api.getDeadLetterJobs)
        .mockResolvedValueOnce(
          createResponse(
            Array.from({ length: 20 }, (_, index) =>
              createJob({
                id: `job-${index}`,
                task_name: `task.${index}`,
              }),
            ),
            25,
          ),
        )
        .mockResolvedValueOnce(
          createResponse(
            [createJob({ id: 'job-next', task_name: 'demo.next' })],
            25,
            20,
          ),
        )
        .mockResolvedValueOnce(
          createResponse(
            Array.from({ length: 20 }, (_, index) =>
              createJob({
                id: `job-${index}`,
                task_name: `task.${index}`,
              }),
            ),
            25,
          ),
        )

      renderDeadLetterQueue()

      await screen.findByText('task.0')

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))
      await screen.findByText('demo.next')

      fireEvent.click(screen.getByRole('button', { name: 'Previous' }))

      expect(await screen.findByText('task.0')).toBeInTheDocument()
      expect(api.getDeadLetterJobs).toHaveBeenLastCalledWith(20, 0)
      expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    })

    it('disables Previous on the first page', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('button', { name: 'Previous' }),
      ).toBeDisabled()
    })

    it('disables Next when there is only one page', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('button', { name: 'Next' }),
      ).toBeDisabled()
    })

    it('recovers when the current page becomes invalid', async () => {
      vi.mocked(api.getDeadLetterJobs)
        .mockResolvedValueOnce(
          createResponse(
            Array.from({ length: 20 }, (_, index) =>
              createJob({
                id: `job-${index}`,
                task_name: `task.${index}`,
              }),
            ),
            21,
          ),
        )
        .mockResolvedValueOnce(
          createResponse(
            [createJob({ id: 'job-last', task_name: 'demo.last' })],
            21,
            20,
          ),
        )
        .mockResolvedValueOnce(
          createResponse([], 20, 0),
        )
        .mockResolvedValueOnce(
          createResponse([createJob()], 20, 0),
        )

      renderDeadLetterQueue()

      await screen.findByText('task.0')

      fireEvent.click(screen.getByRole('button', { name: 'Next' }))
      await screen.findByText('demo.last')

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

      await waitFor(() => {
        expect(api.getDeadLetterJobs).toHaveBeenLastCalledWith(20, 0)
      })

      expect(await screen.findByText('demo.echo')).toBeInTheDocument()
      expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    })
  })
})
