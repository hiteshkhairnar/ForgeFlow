
export type WorkerStatus = 'active' | 'stopped'

export interface Worker {
  worker_id: string
  hostname: string
  process_id: number
  status: WorkerStatus | string
  is_online: boolean
  current_job_id: string | null
  started_at: string
  last_heartbeat_at: string
  stopped_at: string | null
}

export interface WorkerListResponse {
  items: Worker[]
  total: number
  online: number
  offline: number
}
