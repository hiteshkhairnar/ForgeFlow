export interface QueueSummary {
  queue_name: string
  total_jobs: number
  pending_jobs: number
  running_jobs: number
  retrying_jobs: number
  completed_jobs: number
  dead_letter_jobs: number
  cancelled_jobs: number
  queue_depth: number
  is_paused: boolean
}

export interface QueueListResponse {
  items: QueueSummary[]
  total: number
}

export interface QueueControlResponse {
  queue_name: string
  is_paused: boolean
  message: string
}