export type ExecutionStatus = 'running' | 'completed' | 'failed'

export interface ExecutionHistoryItem {
  id: string
  job_id: string
  task_name: string
  queue_name: string
  attempt_number: number
  worker_id: string
  status: ExecutionStatus
  started_at: string
  finished_at: string | null
  result: Record<string, unknown> | null
  error_message: string | null
  duration_ms: number | null
}

export interface ExecutionHistoryResponse {
  items: ExecutionHistoryItem[]
  total: number
  limit: number
  offset: number
}

export interface ExecutionHistoryFilters {
  status?: ExecutionStatus | ''
  worker_id?: string
  task_name?: string
  queue_name?: string
  started_after?: string
  started_before?: string
}