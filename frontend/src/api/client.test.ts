
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from './client'

function mockResponse(
  data: unknown,
  status = 200,
  contentType = 'application/json',
): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? contentType : null,
    },
    json: vi.fn().mockResolvedValue(data),
    text: vi.fn().mockResolvedValue(String(data)),
  } as unknown as Response
}

describe('ForgeFlow API client', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  describe('shared request handling', () => {
    it('sends requests to the versioned API with JSON headers', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [] }))

      await api.getJobs()

      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:8000/api/v1/jobs?limit=20&offset=0',
        {
          headers: { 'Content-Type': 'application/json' },
        },
      )
    })

    it('returns parsed JSON responses', async () => {
      const payload = { items: [], total: 0 }
      fetchMock.mockResolvedValue(mockResponse(payload))

      await expect(api.getJobs()).resolves.toEqual(payload)
    })

    it('returns undefined for HTTP 204 responses', async () => {
      fetchMock.mockResolvedValue(mockResponse(null, 204))

      await expect(api.cancelJob('job-123')).resolves.toBeUndefined()
    })

    it('converts JSON detail errors into ApiError', async () => {
      fetchMock.mockResolvedValue(
        mockResponse({ detail: 'Job not found' }, 404),
      )

      await expect(api.getJob('missing')).rejects.toMatchObject({
        name: 'ApiError',
        message: 'Job not found',
        status: 404,
        detail: 'Job not found',
      })
    })

    it('preserves structured API error details', async () => {
      const detail = { code: 'invalid_job', reason: 'Invalid payload' }
      fetchMock.mockResolvedValue(mockResponse({ detail }, 422))

      try {
        await api.getJobs()
        throw new Error('Expected the request to fail')
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError)
        expect((error as ApiError).status).toBe(422)
        expect((error as ApiError).detail).toEqual(detail)
        expect((error as ApiError).details).toEqual(detail)
      }
    })

    it('handles non-JSON error responses', async () => {
      fetchMock.mockResolvedValue(
        mockResponse('Internal server error', 500, 'text/plain'),
      )

      await expect(api.getJobs()).rejects.toMatchObject({
        name: 'ApiError',
        message: 'Internal server error',
        status: 500,
      })
    })

    it('uses a fallback message when an error has no detail', async () => {
  fetchMock.mockResolvedValue(mockResponse({}, 503))

  try {
    await api.getJobs()
    throw new Error('Expected the request to fail')
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).message).toBe(
      'API request failed with status 503',
    )
    expect((error as ApiError).status).toBe(503)
  }
})

    it('converts network failures into a connection error', async () => {
      fetchMock.mockRejectedValue(new TypeError('Network failure'))

      await expect(api.getJobs()).rejects.toThrow(
        'Unable to connect to ForgeFlow API. Check that the backend is running.',
      )
    })
  })

  describe('job endpoints', () => {
    it('builds job filters and pagination parameters', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [], total: 0 }))

      await api.getJobs(10, 20, {
        search: 'email task',
        status: 'pending',
        queue_name: 'default',
        priority: 5,
        task_name: 'demo.echo',
        created_after: '2026-01-01T00:00:00Z',
        created_before: '2026-01-31T23:59:59Z',
      })

      const url = fetchMock.mock.calls[0][0] as string
      const parsed = new URL(url)

      expect(parsed.pathname).toBe('/api/v1/jobs')
      expect(parsed.searchParams.get('limit')).toBe('10')
      expect(parsed.searchParams.get('offset')).toBe('20')
      expect(parsed.searchParams.get('search')).toBe('email task')
      expect(parsed.searchParams.get('status')).toBe('pending')
      expect(parsed.searchParams.get('queue_name')).toBe('default')
      expect(parsed.searchParams.get('priority')).toBe('5')
      expect(parsed.searchParams.get('task_name')).toBe('demo.echo')
      expect(parsed.searchParams.get('created_after')).toBe(
        '2026-01-01T00:00:00Z',
      )
      expect(parsed.searchParams.get('created_before')).toBe(
        '2026-01-31T23:59:59Z',
      )
    })

    it('omits empty and undefined job filters', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [], total: 0 }))

      await api.getJobs(20, 0, {
        search: '',
        status: undefined,
      })

      const url = new URL(fetchMock.mock.calls[0][0] as string)

      expect(url.searchParams.has('search')).toBe(false)
      expect(url.searchParams.has('status')).toBe(false)
    })

    it('encodes job IDs in endpoint paths', async () => {
      fetchMock.mockResolvedValue(mockResponse({ id: 'job/123' }))

      await api.getJob('job/123')

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/jobs/job%2F123',
      )
    })

    it('creates jobs using POST and a JSON body', async () => {
  const input = {
    task_name: 'demo.echo',
    queue_name: 'default',
    payload: { message: 'Hello ForgeFlow' },
    priority: 5,
    max_attempts: 3,
  }

  fetchMock.mockResolvedValue(mockResponse({ id: 'job-123' }))

  await api.createJob(input)

  expect(fetchMock).toHaveBeenCalledWith(
    'http://127.0.0.1:8000/api/v1/jobs',
    {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'Content-Type': 'application/json' },
    },
  )
})

    it.each([
      ['cancel', api.cancelJob],
      ['retry', api.retryJob],
    ])('sends POST when requesting job %s', async (_name, action) => {
      fetchMock.mockResolvedValue(mockResponse({ id: 'job-123' }))

      await action('job-123')

      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: 'POST',
      })
    })

    it('requests job attempts', async () => {
      fetchMock.mockResolvedValue(mockResponse([]))

      await api.getJobAttempts('job-123')

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/jobs/job-123/attempts',
      )
    })

    it('requests dead-letter jobs with pagination', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [], total: 0 }))

      await api.getDeadLetterJobs(10, 30)

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/jobs/dead-letter?limit=10&offset=30',
      )
    })
  })

  describe('queue endpoints', () => {
    it('encodes queue names when fetching queue details', async () => {
      fetchMock.mockResolvedValue(mockResponse({ name: 'priority queue' }))

      await api.getQueue('priority queue')

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/queues/priority%20queue',
      )
    })

    it('includes queue job filters and pagination', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [], total: 0 }))

      await api.getQueueJobs('default', 15, 5, 'pending')

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/queues/default/jobs?limit=15&offset=5&status=pending',
      )
    })

    it.each([
      ['pause', api.pauseQueue],
      ['resume', api.resumeQueue],
    ])('sends POST to %s a queue', async (_name, action) => {
      fetchMock.mockResolvedValue(mockResponse({ name: 'default' }))

      await action('default')

      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: 'POST',
      })
    })
  })

  describe('history and worker endpoints', () => {
    it('builds execution history filters', async () => {
      fetchMock.mockResolvedValue(mockResponse({ items: [], total: 0 }))

      await api.getExecutionHistory(25, 10, {
        status: 'completed',
        worker_id: 'worker-1',
        task_name: 'demo.echo',
        queue_name: 'default',
        started_after: '2026-01-01T00:00:00Z',
        started_before: '2026-01-31T23:59:59Z',
      })

      const url = new URL(fetchMock.mock.calls[0][0] as string)

      expect(url.pathname).toBe('/api/v1/history')
      expect(url.searchParams.get('limit')).toBe('25')
      expect(url.searchParams.get('offset')).toBe('10')
      expect(url.searchParams.get('status')).toBe('completed')
      expect(url.searchParams.get('worker_id')).toBe('worker-1')
      expect(url.searchParams.get('task_name')).toBe('demo.echo')
      expect(url.searchParams.get('queue_name')).toBe('default')
      expect(url.searchParams.get('started_after')).toBe(
        '2026-01-01T00:00:00Z',
      )
      expect(url.searchParams.get('started_before')).toBe(
        '2026-01-31T23:59:59Z',
      )
    })

    it('requests worker details with an encoded worker ID', async () => {
      fetchMock.mockResolvedValue(mockResponse({ id: 'worker/1' }))

      await api.getWorker('worker/1')

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/api/v1/workers/worker%2F1',
      )
    })
  })

  describe('health endpoints', () => {
    it('requests API health directly from the root endpoint', async () => {
      fetchMock.mockResolvedValue(mockResponse({ status: 'healthy' }))

      await expect(api.getApiHealth()).resolves.toEqual({
        status: 'healthy',
      })

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/health',
      )
    })

    it('requests database health directly', async () => {
      fetchMock.mockResolvedValue(mockResponse({ status: 'healthy' }))

      await api.getDatabaseHealth()

      expect(fetchMock.mock.calls[0][0]).toBe(
        'http://127.0.0.1:8000/health/database',
      )
    })

    it('throws when the API health endpoint is unsuccessful', async () => {
      fetchMock.mockResolvedValue(mockResponse({}, 503))

      await expect(api.getApiHealth()).rejects.toThrow(
        'API health check failed',
      )
    })

    it('throws when the database health endpoint is unsuccessful', async () => {
      fetchMock.mockResolvedValue(mockResponse({}, 503))

      await expect(api.getDatabaseHealth()).rejects.toThrow(
        'Database health check failed',
      )
    })
  })
})
