
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import Settings from './Settings'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getApiHealth: vi.fn(),
    getDatabaseHealth: vi.fn(),
  },
}))

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>(
    '../api/client',
  )

  return {
    ...actual,
    api: mockApi,
  }
})

const healthyApiResponse = {
  status: 'healthy',
  service: 'ForgeFlow API',
  version: '1.0',
}

const healthyDatabaseResponse = {
  status: 'healthy',
  database: 'connected',
  pool_size: 5,
}

function setSuccessfulResponses() {
  mockApi.getApiHealth.mockResolvedValue(healthyApiResponse)
  mockApi.getDatabaseHealth.mockResolvedValue(
    healthyDatabaseResponse,
  )
}

function renderSettings() {
  return render(<Settings />)
}

async function renderLoadedSettings() {
  renderSettings()

  await screen.findByText('All systems operational')

  await waitFor(() => {
    expect(mockApi.getApiHealth).toHaveBeenCalled()
    expect(mockApi.getDatabaseHealth).toHaveBeenCalled()
  })
}

function getHealthCard(title: string) {
  const heading = screen.getByRole('heading', { name: title })
  const card = heading.closest('article')

  expect(card).not.toBeNull()

  return within(card!)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void

  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.clearAllMocks()
  setSuccessfulResponses()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Settings page', () => {
  describe('initial loading and display', () => {
    it('displays the page heading', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', { name: 'Settings' }),
      ).toBeInTheDocument()
    })

    it('displays the page description', () => {
      renderSettings()

      expect(
        screen.getByText(
          'Inspect application configuration, backend connectivity and infrastructure health.',
        ),
      ).toBeInTheDocument()
    })

    it('displays the platform configuration eyebrow', () => {
      renderSettings()

      expect(
        screen.getByText('PLATFORM CONFIGURATION'),
      ).toBeInTheDocument()
    })

    it('displays the infrastructure health section', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', { name: 'Infrastructure health' }),
      ).toBeInTheDocument()
    })

    it('displays the backend API health card', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', { name: 'Backend API' }),
      ).toBeInTheDocument()
    })

    it('displays the database health card', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', { name: 'Database' }),
      ).toBeInTheDocument()
    })

    it('displays the application configuration section', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', {
          name: 'Application configuration',
        }),
      ).toBeInTheDocument()
    })

    it('displays the health check summary section', () => {
      renderSettings()

      expect(
        screen.getByRole('heading', {
          name: 'Health check summary',
        }),
      ).toBeInTheDocument()
    })

    it('starts with checking statuses while requests are pending', () => {
      mockApi.getApiHealth.mockReturnValue(new Promise(() => {}))
      mockApi.getDatabaseHealth.mockReturnValue(new Promise(() => {}))

      renderSettings()

      expect(screen.getAllByText('Checking').length).toBeGreaterThan(0)
      expect(
        screen.getByText('System health requires attention'),
      ).toBeInTheDocument()
    })

    it('requests API and database health on initial load', async () => {
      renderSettings()

      await waitFor(() => {
        expect(mockApi.getApiHealth).toHaveBeenCalledTimes(1)
        expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(1)
      })
    })

    it('displays operational status when both checks succeed', async () => {
      await renderLoadedSettings()

      expect(
        screen.getByText('All systems operational'),
      ).toBeInTheDocument()
      expect(screen.getByText('Healthy')).toBeInTheDocument()
    })

    it('displays the API operational status', async () => {
      await renderLoadedSettings()

      expect(getHealthCard('Backend API').getByText('Operational'))
        .toBeInTheDocument()
    })

    it('displays the database operational status', async () => {
      await renderLoadedSettings()

      expect(getHealthCard('Database').getByText('Operational'))
        .toBeInTheDocument()
    })

    it('displays the API health description', () => {
      renderSettings()

      expect(
        screen.getByText(
          'Application API availability and health.',
        ),
      ).toBeInTheDocument()
    })

    it('displays the database health description', () => {
      renderSettings()

      expect(
        screen.getByText(
          'Database connectivity and health.',
        ),
      ).toBeInTheDocument()
    })
  })

  describe('health details', () => {
    it('displays API response details', async () => {
      await renderLoadedSettings()

      const card = getHealthCard('Backend API')

      expect(card.getByText('status')).toBeInTheDocument()
      expect(card.getByText('healthy')).toBeInTheDocument()
      expect(card.getByText('service')).toBeInTheDocument()
      expect(card.getByText('ForgeFlow API')).toBeInTheDocument()
    })

    it('displays database response details', async () => {
      await renderLoadedSettings()

      const card = getHealthCard('Database')

      expect(card.getByText('database')).toBeInTheDocument()
      expect(card.getByText('connected')).toBeInTheDocument()
      expect(card.getByText('pool size')).toBeInTheDocument()
      expect(card.getByText('5')).toBeInTheDocument()
    })

    it('limits displayed health card details to three scalar values', async () => {
      mockApi.getApiHealth.mockResolvedValue({
        first: 'one',
        second: 'two',
        third: 'three',
        fourth: 'four',
        nested: { value: 'hidden' },
        list: ['hidden'],
      })

      await renderLoadedSettings()

      const card = getHealthCard('Backend API')

      expect(card.getByText('one')).toBeInTheDocument()
      expect(card.getByText('two')).toBeInTheDocument()
      expect(card.getByText('three')).toBeInTheDocument()
      expect(card.queryByText('four')).not.toBeInTheDocument()
      expect(card.queryByText('hidden')).not.toBeInTheDocument()
    })

    it('displays the API response summary using the status field', async () => {
      await renderLoadedSettings()

      expect(
        screen.getByText('API response').parentElement,
      ).toHaveTextContent('healthy')
    })

    it('displays the database response summary using the status field', async () => {
      await renderLoadedSettings()

      expect(
        screen.getByText('Database response').parentElement,
      ).toHaveTextContent('healthy')
    })

    it('uses the message field when API status is unavailable', async () => {
      mockApi.getApiHealth.mockResolvedValue({
        message: 'API responding',
      })

      await renderLoadedSettings()

      expect(
        screen.getByText('API response').parentElement,
      ).toHaveTextContent('API responding')
    })

    it('uses the service field when API status and message are unavailable', async () => {
      mockApi.getApiHealth.mockResolvedValue({
        service: 'ForgeFlow service',
      })

      await renderLoadedSettings()

      expect(
        screen.getByText('API response').parentElement,
      ).toHaveTextContent('ForgeFlow service')
    })

    it('uses the database field when database status and message are unavailable', async () => {
      mockApi.getDatabaseHealth.mockResolvedValue({
        database: 'PostgreSQL',
      })

      await renderLoadedSettings()

      expect(
        screen.getByText('Database response').parentElement,
      ).toHaveTextContent('PostgreSQL')
    })

    it('falls back to Operational when no recognized API detail exists', async () => {
      mockApi.getApiHealth.mockResolvedValue({
        custom: 'value',
      })

      await renderLoadedSettings()

      expect(
        screen.getByText('API response').parentElement,
      ).toHaveTextContent('Operational')
    })

    it('falls back to Operational when no recognized database detail exists', async () => {
      mockApi.getDatabaseHealth.mockResolvedValue({
        custom: 'value',
      })

      await renderLoadedSettings()

      expect(
        screen.getByText('Database response').parentElement,
      ).toHaveTextContent('Operational')
    })
  })

  describe('health failure handling', () => {
    it('shows attention status when the API health check fails', async () => {
      mockApi.getApiHealth.mockRejectedValue(
        new Error('API unavailable'),
      )

      renderSettings()

      expect(
        await screen.findByText('System health requires attention'),
      ).toBeInTheDocument()

      expect(screen.getByText('Attention')).toBeInTheDocument()
    })

    it('shows unavailable status for a failed API check', async () => {
      mockApi.getApiHealth.mockRejectedValue(
        new Error('API unavailable'),
      )

      renderSettings()

      await waitFor(() => {
        expect(getHealthCard('Backend API').getByText('Unavailable'))
          .toBeInTheDocument()
      })
    })

    it('shows unavailable status for a failed database check', async () => {
      mockApi.getDatabaseHealth.mockRejectedValue(
        new Error('Database unavailable'),
      )

      renderSettings()

      await waitFor(() => {
        expect(getHealthCard('Database').getByText('Unavailable'))
          .toBeInTheDocument()
      })
    })

    it('displays the API error message', async () => {
      mockApi.getApiHealth.mockRejectedValue(
        new Error('API connection refused'),
      )

      renderSettings()

      expect(
        await screen.findByText('API connection refused'),
      ).toBeInTheDocument()
    })

    it('displays the database error message', async () => {
      mockApi.getDatabaseHealth.mockRejectedValue(
        new Error('Database connection refused'),
      )

      renderSettings()

      expect(
        await screen.findByText('Database connection refused'),
      ).toBeInTheDocument()
    })

    it('uses a fallback message for an unexpected API failure', async () => {
      mockApi.getApiHealth.mockRejectedValue('unexpected failure')

      renderSettings()

      expect(
        await screen.findByText('API health check failed.'),
      ).toBeInTheDocument()
    })

    it('uses a fallback message for an unexpected database failure', async () => {
      mockApi.getDatabaseHealth.mockRejectedValue('unexpected failure')

      renderSettings()

      expect(
        await screen.findByText('Database health check failed.'),
      ).toBeInTheDocument()
    })

    it('keeps database health operational when only the API fails', async () => {
      mockApi.getApiHealth.mockRejectedValue(
        new Error('API unavailable'),
      )

      renderSettings()

      await waitFor(() => {
        expect(getHealthCard('Database').getByText('Operational'))
          .toBeInTheDocument()
      })
    })

    it('keeps API health operational when only the database fails', async () => {
      mockApi.getDatabaseHealth.mockRejectedValue(
        new Error('Database unavailable'),
      )

      renderSettings()

      await waitFor(() => {
        expect(getHealthCard('Backend API').getByText('Operational'))
          .toBeInTheDocument()
      })
    })

    it('displays attention status when both health checks fail', async () => {
      mockApi.getApiHealth.mockRejectedValue(new Error('API failed'))
      mockApi.getDatabaseHealth.mockRejectedValue(
        new Error('Database failed'),
      )

      renderSettings()

      expect(
        await screen.findByText('API failed'),
      ).toBeInTheDocument()
      expect(screen.getByText('Database failed')).toBeInTheDocument()
      expect(screen.getByText('Attention')).toBeInTheDocument()
    })

    it('does not display stale health details after a failed check', async () => {
      mockApi.getApiHealth.mockRejectedValue(
        new Error('API unavailable'),
      )

      renderSettings()

      const card = getHealthCard('Backend API')

      await waitFor(() => {
        expect(card.getByText('Unavailable')).toBeInTheDocument()
      })

      expect(
        card.queryByText('ForgeFlow API'),
      ).not.toBeInTheDocument()
    })
  })

  describe('application configuration', () => {
    it('displays the application name', () => {
      renderSettings()

      expect(screen.getByText('ForgeFlow')).toBeInTheDocument()
    })

    it('displays the application version', () => {
      renderSettings()

      expect(screen.getByText('v0.1.0')).toBeInTheDocument()
    })

    it('displays the frontend environment', () => {
      renderSettings()

      expect(screen.getByText(import.meta.env.MODE)).toBeInTheDocument()
    })

    it('displays the API root URL', () => {
      renderSettings()

      expect(
        screen.getByText('http://127.0.0.1:8000'),
      ).toBeInTheDocument()
    })

    it('displays the API base path', () => {
      renderSettings()

      expect(
        screen.getByText('http://127.0.0.1:8000/api/v1'),
      ).toBeInTheDocument()
    })

    it('displays the health refresh interval', () => {
      renderSettings()

      expect(screen.getByText('15 seconds')).toBeInTheDocument()
    })

    it('displays the informational configuration note', () => {
      renderSettings()

      expect(
        screen.getByText(/These settings are informational/),
      ).toBeInTheDocument()
    })

    it('explains that backend configuration is managed on the server', () => {
      renderSettings()

      expect(
        screen.getByText(/managed through the server environment/),
      ).toBeInTheDocument()
    })
  })

  describe('manual refresh', () => {
    it('displays the Check health button', () => {
      renderSettings()

      expect(
        screen.getByRole('button', { name: 'Check health' }),
      ).toBeInTheDocument()
    })

    it('checks both health endpoints when manually refreshed', async () => {
      await renderLoadedSettings()

      mockApi.getApiHealth.mockClear()
      mockApi.getDatabaseHealth.mockClear()

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      await waitFor(() => {
        expect(mockApi.getApiHealth).toHaveBeenCalledTimes(1)
        expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(1)
      })
    })

    it('shows Checking while a manual refresh is in progress', async () => {
      await renderLoadedSettings()

      const apiRequest = deferred<typeof healthyApiResponse>()
      const databaseRequest = deferred<typeof healthyDatabaseResponse>()

      mockApi.getApiHealth.mockReturnValue(apiRequest.promise)
      mockApi.getDatabaseHealth.mockReturnValue(databaseRequest.promise)

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      expect(
        screen.getByRole('button', { name: 'Checking...' }),
      ).toBeDisabled()

      expect(screen.getByText('Refreshing')).toBeInTheDocument()

      apiRequest.resolve(healthyApiResponse)
      databaseRequest.resolve(healthyDatabaseResponse)

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: 'Check health' }),
        ).toBeEnabled()
      })
    })

    it('disables the refresh button while a request is pending', async () => {
      await renderLoadedSettings()

      const apiRequest = deferred<typeof healthyApiResponse>()
      const databaseRequest = deferred<typeof healthyDatabaseResponse>()

      mockApi.getApiHealth.mockReturnValue(apiRequest.promise)
      mockApi.getDatabaseHealth.mockReturnValue(databaseRequest.promise)

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      expect(
        screen.getByRole('button', { name: 'Checking...' }),
      ).toBeDisabled()

      apiRequest.resolve(healthyApiResponse)
      databaseRequest.resolve(healthyDatabaseResponse)
    })

    it('restores the refresh button after the request completes', async () => {
      await renderLoadedSettings()

      const apiRequest = deferred<typeof healthyApiResponse>()
      const databaseRequest = deferred<typeof healthyDatabaseResponse>()

      mockApi.getApiHealth.mockReturnValue(apiRequest.promise)
      mockApi.getDatabaseHealth.mockReturnValue(databaseRequest.promise)

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      apiRequest.resolve(healthyApiResponse)
      databaseRequest.resolve(healthyDatabaseResponse)

      expect(
        await screen.findByRole('button', { name: 'Check health' }),
      ).toBeEnabled()
    })

    it('does not issue overlapping requests during manual refresh', async () => {
      await renderLoadedSettings()

      const apiRequest = deferred<typeof healthyApiResponse>()
      const databaseRequest = deferred<typeof healthyDatabaseResponse>()

      mockApi.getApiHealth.mockReturnValue(apiRequest.promise)
      mockApi.getDatabaseHealth.mockReturnValue(databaseRequest.promise)

      mockApi.getApiHealth.mockClear()
      mockApi.getDatabaseHealth.mockClear()

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      fireEvent.click(
        screen.getByRole('button', { name: 'Checking...' }),
      )

      expect(mockApi.getApiHealth).toHaveBeenCalledTimes(1)
      expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(1)

      apiRequest.resolve(healthyApiResponse)
      databaseRequest.resolve(healthyDatabaseResponse)
    })

    it('clears a previous error after a successful refresh', async () => {
      mockApi.getApiHealth.mockRejectedValueOnce(
        new Error('Temporary API failure'),
      )

      renderSettings()

      expect(
        await screen.findByText('Temporary API failure'),
      ).toBeInTheDocument()

      mockApi.getApiHealth.mockResolvedValue(healthyApiResponse)

      fireEvent.click(
        screen.getByRole('button', { name: 'Check health' }),
      )

      await waitFor(() => {
        expect(
          screen.queryByText('Temporary API failure'),
        ).not.toBeInTheDocument()
        expect(
          screen.getByText('All systems operational'),
        ).toBeInTheDocument()
      })
    })
  })

  describe('last checked information', () => {
    it('initially displays Not checked yet', () => {
      renderSettings()

      expect(screen.getByText('Not checked yet')).toBeInTheDocument()
    })

    it('displays a timestamp after health checks complete', async () => {
      await renderLoadedSettings()

      expect(
        screen.queryByText('Not checked yet'),
      ).not.toBeInTheDocument()

      const lastCheckedRow = screen.getByText('Last checked').parentElement

      expect(lastCheckedRow).toBeInTheDocument()
      expect(lastCheckedRow).not.toHaveTextContent('Not checked yet')
    })

    it('displays automatic monitoring as enabled after loading', async () => {
      await renderLoadedSettings()

      expect(screen.getByText('Enabled')).toBeInTheDocument()
    })
  })

  describe('automatic refresh', () => {
    it('automatically checks health every 15 seconds', async () => {
      vi.useFakeTimers()

      renderSettings()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(mockApi.getApiHealth).toHaveBeenCalledTimes(1)
      expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000)
      })

      expect(mockApi.getApiHealth).toHaveBeenCalledTimes(2)
      expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(2)
    })

    it('does not issue overlapping automatic health requests', async () => {
      vi.useFakeTimers()

      const apiRequest = deferred<typeof healthyApiResponse>()
      const databaseRequest = deferred<typeof healthyDatabaseResponse>()

      mockApi.getApiHealth.mockReturnValue(apiRequest.promise)
      mockApi.getDatabaseHealth.mockReturnValue(databaseRequest.promise)

      renderSettings()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000)
      })

      expect(mockApi.getApiHealth).toHaveBeenCalledTimes(1)
      expect(mockApi.getDatabaseHealth).toHaveBeenCalledTimes(1)

      apiRequest.resolve(healthyApiResponse)
      databaseRequest.resolve(healthyDatabaseResponse)
    })
  })
})
