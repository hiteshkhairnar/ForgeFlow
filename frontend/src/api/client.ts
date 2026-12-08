
import type {
  Job,
  JobAttempt,
  JobCreateInput,
  JobListFilters,
  JobListResponse,
  JobMetrics,
} from '../types/job'

import type {
  ExecutionHistoryFilters,
  ExecutionHistoryResponse,
} from '../types/history'

import type {
  Worker,
  WorkerListResponse,
} from '../types/worker'

import type {
  QueueControlResponse,
  QueueListResponse,
  QueueSummary,
} from '../types/queue'

export const API_ROOT_URL = (
  import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'
).replace(/\/+$/, '')

export const API_BASE_URL = `${API_ROOT_URL}/api/v1`

export class ApiError extends Error {
  status: number
  detail: unknown
  details: unknown

  constructor(message: string, status: number, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.details = detail
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })
  } catch {
    throw new Error(
      'Unable to connect to ForgeFlow API. Check that the backend is running.',
    )
  }

  if (response.status === 204) {
    return undefined as T
  }

  const contentType = response.headers.get('content-type')
  const isJson = contentType?.includes('application/json')

  let data: unknown

  try {
    data = isJson ? await response.json() : await response.text()
  } catch {
    data = null
  }

  if (!response.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'detail' in data
        ? data.detail
        : data

    const hasUsefulDetail =
      detail !== null &&
      detail !== undefined &&
      detail !== '' &&
      (typeof detail !== 'object' || Object.keys(detail).length > 0)

    const message =
      typeof detail === 'string'
        ? detail
        : hasUsefulDetail
          ? JSON.stringify(detail)
          : `API request failed with status ${response.status}`

    throw new ApiError(message, response.status, detail)
  }

  return data as T
}

function buildQuery(
  values: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams()

  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      params.set(key, String(value))
    }
  })

  const query = params.toString()
  return query ? `?${query}` : ''
}

export const api = {
  // Jobs

  getMetrics(): Promise<JobMetrics> {
    return request<JobMetrics>('/jobs/metrics')
  },

  getJobs(
    limit = 20,
    offset = 0,
    filters: JobListFilters = {},
  ): Promise<JobListResponse> {
    return request<JobListResponse>(
      `/jobs${buildQuery({
        limit,
        offset,
        search: filters.search,
        status: filters.status,
        queue_name: filters.queue_name,
        priority: filters.priority,
        task_name: filters.task_name,
        created_after: filters.created_after,
        created_before: filters.created_before,
      })}`,
    )
  },

  getJob(jobId: string): Promise<Job> {
    return request<Job>(`/jobs/${encodeURIComponent(jobId)}`)
  },

  createJob(input: JobCreateInput): Promise<Job> {
    return request<Job>('/jobs', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },

  cancelJob(jobId: string): Promise<Job> {
    return request<Job>(`/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    })
  },

  retryJob(jobId: string): Promise<Job> {
    return request<Job>(`/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
    })
  },

  getJobAttempts(jobId: string): Promise<JobAttempt[]> {
    return request<JobAttempt[]>(
      `/jobs/${encodeURIComponent(jobId)}/attempts`,
    )
  },

  getDeadLetterJobs(
    limit = 20,
    offset = 0,
  ): Promise<JobListResponse> {
    return request<JobListResponse>(
      `/jobs/dead-letter${buildQuery({ limit, offset })}`,
    )
  },

  // Queues

  getQueues(): Promise<QueueListResponse> {
    return request<QueueListResponse>('/queues')
  },

  getQueue(queueName: string): Promise<QueueSummary> {
    return request<QueueSummary>(
      `/queues/${encodeURIComponent(queueName)}`,
    )
  },

  getQueueJobs(
    queueName: string,
    limit = 20,
    offset = 0,
    status?: string,
  ): Promise<JobListResponse> {
    return request<JobListResponse>(
      `/queues/${encodeURIComponent(queueName)}/jobs${buildQuery({
        limit,
        offset,
        status,
      })}`,
    )
  },

  pauseQueue(queueName: string): Promise<QueueControlResponse> {
    return request<QueueControlResponse>(
      `/queues/${encodeURIComponent(queueName)}/pause`,
      { method: 'POST' },
    )
  },

  resumeQueue(queueName: string): Promise<QueueControlResponse> {
    return request<QueueControlResponse>(
      `/queues/${encodeURIComponent(queueName)}/resume`,
      { method: 'POST' },
    )
  },

  // Execution history

  getExecutionHistory(
    limit = 100,
    offset = 0,
    filters: ExecutionHistoryFilters = {},
  ): Promise<ExecutionHistoryResponse> {
    return request<ExecutionHistoryResponse>(
      `/history${buildQuery({
        limit,
        offset,
        status: filters.status,
        worker_id: filters.worker_id,
        task_name: filters.task_name,
        queue_name: filters.queue_name,
        started_after: filters.started_after,
        started_before: filters.started_before,
      })}`,
    )
  },

  // Workers

  getWorkers(): Promise<WorkerListResponse> {
    return request<WorkerListResponse>('/workers')
  },

  getWorker(workerId: string): Promise<Worker> {
    return request<Worker>(
      `/workers/${encodeURIComponent(workerId)}`,
    )
  },

  // Health

  getApiHealth(): Promise<Record<string, unknown>> {
    return fetch(`${API_ROOT_URL}/health`).then(async (response) => {
      if (!response.ok) {
        throw new Error('API health check failed')
      }
      return response.json() as Promise<Record<string, unknown>>
    })
  },

  getDatabaseHealth(): Promise<Record<string, unknown>> {
    return fetch(`${API_ROOT_URL}/health/database`).then(async (response) => {
      if (!response.ok) {
        throw new Error('Database health check failed')
      }
      return response.json() as Promise<Record<string, unknown>>
    })
  },
}
