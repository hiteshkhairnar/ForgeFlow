export type JobStatus =
  | 'pending'
  | 'running'
  | 'retrying'
  | 'completed'
  | 'dead_letter'
  | 'cancelled'

export interface Job {
  id: string
  task_name: string
  queue_name: string
  payload: Record<string, unknown>
  status: JobStatus
  priority: number
  run_at: string
  max_attempts: number
  attempts: number
  idempotency_key: string | null
  last_error: string | null
  created_at: string
  updated_at: string
  started_at: string | null
  completed_at: string | null
}

export interface JobAttempt {
  id: string
  job_id: string
  attempt_number: number
  worker_id: string
  status: string
  started_at: string
  finished_at: string | null
  result: Record<string, unknown> | null
  error_message: string | null
  duration_ms: number | null
}

export interface JobMetrics {
  total_jobs: number
  jobs_by_status: Record<string, number>
  pending_queue_depth: number
  retrying_queue_depth: number
  running_jobs: number
  completed_jobs: number
  dead_letter_jobs: number
  cancelled_jobs: number
  total_attempts: number
  successful_attempts: number
  failed_attempts: number
}

export interface JobListResponse {
  items: Job[]
  total: number
  limit: number
  offset: number
}

export interface JobCreateInput {
  task_name: string
  queue_name: string
  payload: Record<string, unknown>
  priority: number
  run_at?: string | null
  max_attempts: number
  idempotency_key?: string | null
}

export interface JobListFilters {
  search?: string
  status?: JobStatus | ''
  queue_name?: string
  priority?: number
  task_name?: string
  created_after?: string
  created_before?: string
}