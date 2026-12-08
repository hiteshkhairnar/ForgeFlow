
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MemoryRouter,
  useLocation,
} from 'react-router-dom'

import Workers from './Workers'
import { api } from '../api/client'
import type { Worker, WorkerListResponse } from '../types/worker'

vi.mock('../api/client', () => ({
  api: {
    getWorkers: vi.fn(),
  },
}))

const mockGetWorkers = vi.mocked(api.getWorkers)

function createWorker(
  overrides: Partial<Worker> = {},
): Worker {
  return {
    worker_id: 'worker-production-01',
    hostname: 'worker-prod-01',
    process_id: 12345,
    status: 'active',
    is_online: true,
    current_job_id: null,
    started_at: '2026-12-07T08:00:00Z',
    last_heartbeat_at: '2026-12-07T10:00:00Z',
    stopped_at: null,
    ...overrides,
  }
}

function createResponse(
  items: Worker[] = [createWorker()],
  overrides: Partial<WorkerListResponse> = {},
): WorkerListResponse {
  return {
    items,
    total: items.length,
    online: items.filter((worker) => worker.is_online).length,
    offline: items.filter((worker) => !worker.is_online).length,
    ...overrides,
  }
}

function LocationDisplay() {
  const location = useLocation()

  return (
    <div data-testid="current-location">
      {location.pathname}
    </div>
  )
}

function renderWorkers() {
  return render(
    <MemoryRouter initialEntries={['/workers']}>
      <Workers />
      <LocationDisplay />
    </MemoryRouter>,
  )
}

async function renderLoadedPage(
  response = createResponse(),
) {
  mockGetWorkers.mockResolvedValue(response)

  renderWorkers()

  await screen.findByRole('heading', {
    name: 'Registered Workers',
  })

  await waitFor(() => {
    expect(mockGetWorkers).toHaveBeenCalled()
  })

  await waitFor(() => {
    expect(
      screen.queryByText('Loading worker registry...'),
    ).not.toBeInTheDocument()
  })
}

describe('Workers page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()

    mockGetWorkers.mockResolvedValue(createResponse())
  })

  describe('initial loading and display', () => {
    it('loads workers when the page opens', async () => {
      await renderLoadedPage()

      expect(mockGetWorkers).toHaveBeenCalledTimes(1)
    })

    it('displays the page heading', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', { name: 'Workers' }),
      ).toBeInTheDocument()
    })

    it('displays the page description', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText(
          /Monitor worker processes, heartbeat activity and current execution assignments/i,
        ),
      ).toBeInTheDocument()
    })

    it('displays the registered workers section', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', {
          name: 'Registered Workers',
        }),
      ).toBeInTheDocument()
    })

    it('displays the worker hostname', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('worker-prod-01'),
      ).toBeInTheDocument()
    })

    it('displays the worker ID', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('worker-production-01'),
      ).toBeInTheDocument()
    })

    it('displays the process ID', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('PID: 12345'),
      ).toBeInTheDocument()
    })

    it('displays the online status', async () => {
      await renderLoadedPage()

      expect(screen.getByText('Online')).toBeInTheDocument()
    })

    it('displays the offline status', async () => {
      await renderLoadedPage(
        createResponse([
          createWorker({
            worker_id: 'worker-offline-01',
            hostname: 'worker-offline',
            is_online: false,
            status: 'stopped',
          }),
        ]),
      )

      expect(screen.getByText('Offline')).toBeInTheDocument()
    })

    it('displays Idle when a worker has no current job', async () => {
      await renderLoadedPage()

      expect(screen.getByText('Idle')).toBeInTheDocument()
    })

    it('displays a shortened worker ID when it is long', async () => {
      const workerId = 'worker-production-europe-region-01'

      await renderLoadedPage(
        createResponse([
          createWorker({ worker_id: workerId }),
        ]),
      )

      expect(
        screen.getByText(`${workerId.slice(0, 25)}...`),
      ).toBeInTheDocument()
    })

    it('preserves the complete worker ID in its tooltip', async () => {
      const workerId = 'worker-production-europe-region-01'

      await renderLoadedPage(
        createResponse([
          createWorker({ worker_id: workerId }),
        ]),
      )

      expect(
        screen.getByTitle(workerId),
      ).toBeInTheDocument()
    })

    it('displays a current job link when a worker is processing a job', async () => {
      const jobId = '8202bf08-ba71-4f23-bf31-a21eaa518130'

      await renderLoadedPage(
        createResponse([
          createWorker({ current_job_id: jobId }),
        ]),
      )

      const jobLink = screen.getByRole('link', {
        name: `${jobId.slice(0, 8)}...`,
      })

      expect(jobLink).toHaveAttribute(
        'href',
        `/jobs/${jobId}`,
      )

      expect(jobLink).toHaveAttribute('title', jobId)
    })

    it('displays the auto-refresh interval', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText(/AUTO-REFRESH.*10 SEC/),
      ).toBeInTheDocument()
    })

    it('displays the number of registered workers', async () => {
      await renderLoadedPage(
        createResponse(
          [
            createWorker(),
            createWorker({
              worker_id: 'worker-02',
              hostname: 'worker-prod-02',
            }),
          ],
          { total: 5, online: 4, offline: 1 },
        ),
      )

      expect(
        screen.getByText('Showing 2 of 5 registered workers'),
      ).toBeInTheDocument()
    })
  })

  describe('worker metrics', () => {
    it('displays the total worker count', async () => {
      await renderLoadedPage(
        createResponse([], {
          total: 12,
          online: 9,
          offline: 3,
        }),
      )

      expect(
        within(
          screen.getByText('Total workers').closest('article')!,
        ).getByText('12'),
      ).toBeInTheDocument()
    })

    it('displays the online worker count', async () => {
      await renderLoadedPage(
        createResponse([], {
          total: 12,
          online: 9,
          offline: 3,
        }),
      )

      expect(
        within(
          screen.getByText('Online workers').closest('article')!,
        ).getByText('9'),
      ).toBeInTheDocument()
    })

    it('displays the offline worker count', async () => {
      await renderLoadedPage(
        createResponse([], {
          total: 12,
          online: 9,
          offline: 3,
        }),
      )

      expect(
        within(
          screen.getByText('Offline workers').closest('article')!,
        ).getByText('3'),
      ).toBeInTheDocument()
    })

    it('counts only online workers with an assigned job as active executions', async () => {
      await renderLoadedPage(
        createResponse(
          [
            createWorker({
              worker_id: 'worker-01',
              current_job_id: 'job-01',
              is_online: true,
            }),
            createWorker({
              worker_id: 'worker-02',
              current_job_id: null,
              is_online: true,
            }),
            createWorker({
              worker_id: 'worker-03',
              current_job_id: 'job-03',
              is_online: false,
            }),
            createWorker({
              worker_id: 'worker-04',
              current_job_id: 'job-04',
              is_online: true,
            }),
          ],
          { total: 4, online: 3, offline: 1 },
        ),
      )

      expect(
        within(
          screen.getByText('Active executions').closest('article')!,
        ).getByText('2'),
      ).toBeInTheDocument()
    })
  })

  describe('dates and heartbeat', () => {
    it('displays the worker start date', async () => {
      await renderLoadedPage()

      const expectedDate = new Date(
        '2026-12-07T08:00:00Z',
      ).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })

      expect(
        screen.getByText(expectedDate),
      ).toBeInTheDocument()
    })

    it('displays the heartbeat age', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('0s ago'),
      ).toBeInTheDocument()
    })

    it('displays Never when the heartbeat is missing', async () => {
      await renderLoadedPage(
        createResponse([
          createWorker({
            last_heartbeat_at: null as unknown as string,
          }),
        ]),
      )

      expect(screen.getByText('Never')).toBeInTheDocument()
    })

    it('displays Unknown when the heartbeat date is invalid', async () => {
      await renderLoadedPage(
        createResponse([
          createWorker({
            last_heartbeat_at: 'invalid-date',
          }),
        ]),
      )

      expect(screen.getByText('Unknown')).toBeInTheDocument()
    })
  })

  describe('navigation', () => {
    it('navigates to worker details when the details button is clicked', async () => {
      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', {
          name: 'View worker worker-prod-01',
        }),
      )

      expect(
        screen.getByTestId('current-location'),
      ).toHaveTextContent(
        '/workers/worker-production-01',
      )
    })

    it('navigates to the current job when its link is clicked', async () => {
      const jobId = '8202bf08-ba71-4f23-bf31-a21eaa518130'

      await renderLoadedPage(
        createResponse([
          createWorker({ current_job_id: jobId }),
        ]),
      )

      fireEvent.click(
        screen.getByRole('link', {
          name: `${jobId.slice(0, 8)}...`,
        }),
      )

      expect(
        screen.getByTestId('current-location'),
      ).toHaveTextContent(`/jobs/${jobId}`)
    })
  })

  describe('loading and empty states', () => {
    it('displays a loading state while the API request is pending', async () => {
      let resolveRequest!: (value: WorkerListResponse) => void

      mockGetWorkers.mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve
        }),
      )

      renderWorkers()

      await act(async () => {
        await new Promise((resolve) => {
          window.setTimeout(resolve, 10)
        })
      })

      expect(
        screen.getByText('Loading worker registry...'),
      ).toBeInTheDocument()

      await act(async () => {
        resolveRequest(createResponse())
      })

      await waitFor(() => {
        expect(
          screen.queryByText('Loading worker registry...'),
        ).not.toBeInTheDocument()
      })
    })

    it('displays an empty state when no workers are registered', async () => {
      await renderLoadedPage(createResponse([]))

      expect(
        screen.getByText(
          /No workers have registered yet/i,
        ),
      ).toBeInTheDocument()
    })

    it('displays zero active executions when no workers exist', async () => {
      await renderLoadedPage(createResponse([]))

      expect(
        within(
          screen.getByText('Active executions').closest('article')!,
        ).getByText('0'),
      ).toBeInTheDocument()
    })

    it('displays the waiting message before the first update', async () => {
      mockGetWorkers.mockReturnValue(
        new Promise(() => {}),
      )

      renderWorkers()

      expect(
        screen.getByText('Waiting for first update'),
      ).toBeInTheDocument()
    })
  })

  describe('error handling', () => {
    it('displays an API error when loading workers fails', async () => {
      mockGetWorkers.mockRejectedValue(
        new Error('Worker service unavailable'),
      )

      renderWorkers()

      expect(
        await screen.findByText('Worker service unavailable'),
      ).toBeInTheDocument()

      expect(
        screen.getByRole('alert'),
      ).toBeInTheDocument()
    })

    it('displays a fallback when an unexpected non-Error value is thrown', async () => {
      mockGetWorkers.mockRejectedValue('unexpected failure')

      renderWorkers()

      expect(
        await screen.findByText(
          'Unable to load workers from the API.',
        ),
      ).toBeInTheDocument()
    })

    it('allows dismissing the error banner', async () => {
      mockGetWorkers.mockRejectedValue(
        new Error('Worker service unavailable'),
      )

      renderWorkers()

      await screen.findByText('Worker service unavailable')

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Dismiss error',
        }),
      )

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('clears the previous error after a successful refresh', async () => {
      mockGetWorkers
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(createResponse())

      renderWorkers()

      expect(
        await screen.findByText('Temporary failure'),
      ).toBeInTheDocument()

      fireEvent.click(
        screen.getByRole('button', { name: 'Refresh' }),
      )

      await waitFor(() => {
        expect(
          screen.queryByRole('alert'),
        ).not.toBeInTheDocument()
      })
    })
  })

  describe('refresh behavior', () => {
    it('refreshes workers when the Refresh button is clicked', async () => {
      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', { name: 'Refresh' }),
      )

      await waitFor(() => {
        expect(mockGetWorkers).toHaveBeenCalledTimes(2)
      })
    })

    it('updates the worker list after a successful refresh', async () => {
      mockGetWorkers
        .mockResolvedValueOnce(
          createResponse([createWorker()]),
        )
        .mockResolvedValueOnce(
          createResponse([
            createWorker({
              hostname: 'worker-updated',
            }),
          ]),
        )

      renderWorkers()

      await screen.findByText('worker-prod-01')

      fireEvent.click(
        screen.getByRole('button', { name: 'Refresh' }),
      )

      expect(
        await screen.findByText('worker-updated'),
      ).toBeInTheDocument()
    })

    it('disables the Refresh button while a refresh is in progress', async () => {
      let resolveRefresh!: (value: WorkerListResponse) => void

      mockGetWorkers
        .mockResolvedValueOnce(createResponse())
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveRefresh = resolve
          }),
        )

      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', { name: 'Refresh' }),
      )

      expect(
        screen.getByRole('button', {
          name: 'Refreshing...',
        }),
      ).toBeDisabled()

      await act(async () => {
        resolveRefresh(createResponse())
      })

      await waitFor(() => {
        expect(
          screen.getByRole('button', {
            name: 'Refresh',
          }),
        ).toBeEnabled()
      })
    })

    it('does not start another request while one is already in progress', async () => {
      let resolveRefresh!: (value: WorkerListResponse) => void

      mockGetWorkers
        .mockResolvedValueOnce(createResponse())
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveRefresh = resolve
          }),
        )

      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', { name: 'Refresh' }),
      )

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refreshing...',
        }),
      )

      expect(mockGetWorkers).toHaveBeenCalledTimes(2)

      await act(async () => {
        resolveRefresh(createResponse())
      })
    })

    it('automatically refreshes every 10 seconds', async () => {
      vi.useFakeTimers()

      mockGetWorkers.mockResolvedValue(createResponse())

      renderWorkers()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(mockGetWorkers).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })

      expect(mockGetWorkers).toHaveBeenCalledTimes(2)

      vi.useRealTimers()
    })
  })
})
