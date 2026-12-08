
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom'

import WorkerDetails from './WorkerDetails'
import { api } from '../api/client'
import type { Worker } from '../types/worker'

vi.mock('../api/client', () => ({
  api: {
    getWorker: vi.fn(),
  },
}))

const mockGetWorker = vi.mocked(api.getWorker)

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

function LocationDisplay() {
  const location = useLocation()

  return (
    <div data-testid="current-location">
      {location.pathname}
    </div>
  )
}

function RouteParamsDisplay() {
  const params = useParams()

  return (
    <div data-testid="route-worker-id">
      {params.workerId ?? 'missing'}
    </div>
  )
}

function renderWorkerDetails(
  workerId = 'worker-production-01',
) {
  const initialEntry = workerId
    ? `/workers/${encodeURIComponent(workerId)}`
    : '/workers'

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/workers/:workerId"
          element={<WorkerDetails />}
        />
        <Route
          path="/workers"
          element={<WorkerDetails />}
        />
        <Route
          path="*"
          element={<WorkerDetails />}
        />
      </Routes>
      <LocationDisplay />
      <RouteParamsDisplay />
    </MemoryRouter>,
  )
}

async function renderLoadedPage(
  worker = createWorker(),
) {
  mockGetWorker.mockResolvedValue(worker)

  renderWorkerDetails()

  await screen.findByRole('heading', {
    name: 'Worker Details',
  })

  await waitFor(() => {
    expect(mockGetWorker).toHaveBeenCalledWith(
      'worker-production-01',
    )
  })

  await screen.findByRole('heading', {
    name: 'worker-prod-01',
  })
}

describe('Worker Details page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()

    mockGetWorker.mockResolvedValue(createWorker())
  })

  describe('initial loading and display', () => {
    it('loads worker details when the page opens', async () => {
      await renderLoadedPage()

      expect(mockGetWorker).toHaveBeenCalledTimes(1)
    })

    it('displays the page heading', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', {
          name: 'Worker Details',
        }),
      ).toBeInTheDocument()
    })

    it('displays the page description', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText(
          /Inspect worker identity, availability and execution information/i,
        ),
      ).toBeInTheDocument()
    })

    it('displays the worker hostname', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', {
          name: 'worker-prod-01',
        }),
      ).toBeInTheDocument()
    })

    it('displays the complete worker ID', async () => {
      await renderLoadedPage()

      expect(
        screen.getByText('worker-production-01'),
      ).toBeInTheDocument()
    })

    it('preserves the worker ID in the title attribute', async () => {
      await renderLoadedPage()

      expect(
        screen.getByTitle('worker-production-01'),
      ).toBeInTheDocument()
    })

    it('displays the online status', async () => {
      await renderLoadedPage()

      expect(screen.getByText('Online')).toBeInTheDocument()
    })

    it('displays the offline status', async () => {
      await renderLoadedPage(
        createWorker({
          is_online: false,
          status: 'stopped',
        }),
      )

      expect(screen.getByText('Offline')).toBeInTheDocument()
    })

    it('displays the process ID', async () => {
      await renderLoadedPage()

      expect(screen.getByText('12345')).toBeInTheDocument()
    })

    it('displays the registry status', async () => {
      await renderLoadedPage()

      expect(screen.getByText('active')).toBeInTheDocument()
    })

    it('displays the stopped registry status', async () => {
      await renderLoadedPage(
        createWorker({ status: 'stopped' }),
      )

      expect(screen.getByText('stopped')).toBeInTheDocument()
    })

    it('displays the start timestamp', async () => {
      await renderLoadedPage()

      const expected = new Date(
        '2026-12-07T08:00:00Z',
      ).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'medium',
      })

      expect(screen.getByText(expected)).toBeInTheDocument()
    })

    it('displays the last heartbeat timestamp', async () => {
      await renderLoadedPage()

      const expected = new Date(
        '2026-12-07T10:00:00Z',
      ).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'medium',
      })

      expect(screen.getByText(expected)).toBeInTheDocument()
    })

    it('displays the stopped timestamp when available', async () => {
      await renderLoadedPage(
        createWorker({
          stopped_at: '2026-12-07T11:00:00Z',
        }),
      )

      const expected = new Date(
        '2026-12-07T11:00:00Z',
      ).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'medium',
      })

      expect(screen.getByText(expected)).toBeInTheDocument()
    })

    it('displays a fallback when the stopped timestamp is missing', async () => {
  await renderLoadedPage()

  const stoppedAtLabel = screen.getByText('STOPPED AT')
  const stoppedAtSection = stoppedAtLabel.closest('article')
  const stoppedAtValue = stoppedAtSection?.querySelector('strong')

  expect(stoppedAtValue).toBeInTheDocument()
  expect(stoppedAtValue?.textContent).toBeTruthy()
})

    it('displays Idle when the worker has no current execution', async () => {
      await renderLoadedPage()

      expect(screen.getByText('Idle')).toBeInTheDocument()
    })

    it('displays the current execution as a job link', async () => {
      const jobId = '8202bf08-ba71-4f23-bf31-a21eaa518130'

      await renderLoadedPage(
        createWorker({ current_job_id: jobId }),
      )

      const link = screen.getByRole('link', {
        name: jobId,
      })

      expect(link).toHaveAttribute(
        'href',
        `/jobs/${jobId}`,
      )
    })

    it('displays the monitoring information section', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('heading', {
          name: 'Monitoring information',
        }),
      ).toBeInTheDocument()
    })

    it('explains why an offline worker may retain a current job', async () => {
      await renderLoadedPage(
        createWorker({
          is_online: false,
          status: 'stopped',
          current_job_id: 'job-offline-01',
        }),
      )

      expect(
        screen.getByText(
          /An offline worker may still have a recorded current job/i,
        ),
      ).toBeInTheDocument()
    })
  })

  describe('navigation', () => {
    it('provides a link back to all workers', async () => {
      await renderLoadedPage()

      expect(
        screen.getByRole('link', {
          name: 'All Workers',
        }),
      ).toHaveAttribute('href', '/workers')
    })

    it('navigates to the job when the current execution link is clicked', async () => {
      const jobId = '8202bf08-ba71-4f23-bf31-a21eaa518130'

      await renderLoadedPage(
        createWorker({ current_job_id: jobId }),
      )

      fireEvent.click(
        screen.getByRole('link', {
          name: jobId,
        }),
      )

      expect(
        screen.getByTestId('current-location'),
      ).toHaveTextContent(`/jobs/${jobId}`)
    })
  })

  describe('loading and unavailable states', () => {
    it('displays a loading state while the request is pending', async () => {
      let resolveRequest!: (worker: Worker) => void

      mockGetWorker.mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve
        }),
      )

      renderWorkerDetails()

      await act(async () => {
        await new Promise((resolve) => {
          window.setTimeout(resolve, 10)
        })
      })

      expect(
        screen.getByRole('status'),
      ).toHaveTextContent('Loading worker details...')

      await act(async () => {
        resolveRequest(createWorker())
      })

      await screen.findByRole('heading', {
        name: 'worker-prod-01',
      })
    })

    it('displays an unavailable state when the API returns an error', async () => {
      mockGetWorker.mockRejectedValue(
        new Error('Worker not found'),
      )

      renderWorkerDetails()

      expect(
        await screen.findByText(
          /Worker details are unavailable/i,
        ),
      ).toBeInTheDocument()
    })

    it('does not display worker details when the worker is unavailable', async () => {
      mockGetWorker.mockRejectedValue(
        new Error('Worker not found'),
      )

      renderWorkerDetails()

      await screen.findByText(
        /Worker details are unavailable/i,
      )

      expect(
        screen.queryByText('worker-prod-01'),
      ).not.toBeInTheDocument()
    })

    it('displays the loading state without worker details', async () => {
      mockGetWorker.mockReturnValue(
        new Promise(() => {}),
      )

      renderWorkerDetails()

      expect(
        await screen.findByRole('status'),
      ).toHaveTextContent('Loading worker details...')
    })
  })

  describe('error handling', () => {
    it('displays an API-specific error', async () => {
      mockGetWorker.mockRejectedValue(
        new Error('Worker service unavailable'),
      )

      renderWorkerDetails()

      expect(
        await screen.findByText(
          'Worker service unavailable',
        ),
      ).toBeInTheDocument()

      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    it('displays a fallback for unexpected non-Error failures', async () => {
      mockGetWorker.mockRejectedValue('unexpected failure')

      renderWorkerDetails()

      expect(
        await screen.findByText(
          'Unable to load worker details.',
        ),
      ).toBeInTheDocument()
    })

    it('allows dismissing the error banner', async () => {
      mockGetWorker.mockRejectedValue(
        new Error('Worker service unavailable'),
      )

      renderWorkerDetails()

      await screen.findByText(
        'Worker service unavailable',
      )

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Dismiss error',
        }),
      )

      expect(
        screen.queryByRole('alert'),
      ).not.toBeInTheDocument()
    })

    it('clears the error after a successful refresh', async () => {
      mockGetWorker
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(createWorker())

      renderWorkerDetails()

      await screen.findByText('Temporary failure')

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      await screen.findByRole('heading', {
        name: 'worker-prod-01',
      })

      await waitFor(() => {
        expect(
          screen.queryByRole('alert'),
        ).not.toBeInTheDocument()
      })
    })
  })

  describe('refresh behavior', () => {
    it('refreshes worker details when Refresh is clicked', async () => {
      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      await waitFor(() => {
        expect(mockGetWorker).toHaveBeenCalledTimes(2)
      })
    })

    it('updates worker details after a successful refresh', async () => {
      mockGetWorker
        .mockResolvedValueOnce(createWorker())
        .mockResolvedValueOnce(
          createWorker({ hostname: 'worker-updated' }),
        )

      renderWorkerDetails()

      await screen.findByRole('heading', {
        name: 'worker-prod-01',
      })

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      expect(
        await screen.findByRole('heading', {
          name: 'worker-updated',
        }),
      ).toBeInTheDocument()
    })

    it('disables Refresh while the request is in progress', async () => {
      let resolveRefresh!: (worker: Worker) => void

      mockGetWorker
        .mockResolvedValueOnce(createWorker())
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveRefresh = resolve
          }),
        )

      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      expect(
        screen.getByRole('button', {
          name: 'Refreshing...',
        }),
      ).toBeDisabled()

      await act(async () => {
        resolveRefresh(createWorker())
      })

      await waitFor(() => {
        expect(
          screen.getByRole('button', {
            name: 'Refresh',
          }),
        ).toBeEnabled()
      })
    })

    it('does not send overlapping requests', async () => {
      let resolveRefresh!: (worker: Worker) => void

      mockGetWorker
        .mockResolvedValueOnce(createWorker())
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveRefresh = resolve
          }),
        )

      await renderLoadedPage()

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      )

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Refreshing...',
        }),
      )

      expect(mockGetWorker).toHaveBeenCalledTimes(2)

      await act(async () => {
        resolveRefresh(createWorker())
      })
    })

    it('automatically refreshes every 10 seconds', async () => {
      vi.useFakeTimers()

      mockGetWorker.mockResolvedValue(createWorker())

      renderWorkerDetails()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(mockGetWorker).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })

      expect(mockGetWorker).toHaveBeenCalledTimes(2)

      vi.useRealTimers()
    })
  })

  describe('worker ID handling', () => {
    it('requests details using the worker ID from the URL', async () => {
      renderWorkerDetails('worker-custom-99')

      await waitFor(() => {
        expect(mockGetWorker).toHaveBeenCalledWith(
          'worker-custom-99',
        )
      })
    })

    it('does not request details when the worker ID is missing', async () => {
      render(
        <MemoryRouter initialEntries={['/workers']}>
          <WorkerDetails />
        </MemoryRouter>,
      )

      expect(
        await screen.findByText(
          'Worker ID is missing from the URL.',
        ),
      ).toBeInTheDocument()

      expect(mockGetWorker).not.toHaveBeenCalled()
    })

    it('disables Refresh when the worker ID is missing', async () => {
      render(
        <MemoryRouter initialEntries={['/workers']}>
          <WorkerDetails />
        </MemoryRouter>,
      )

      expect(
        await screen.findByText(
          'Worker ID is missing from the URL.',
        ),
      ).toBeInTheDocument()

      expect(
        screen.getByRole('button', {
          name: 'Refresh',
        }),
      ).toBeDisabled()
    })
  })
})
