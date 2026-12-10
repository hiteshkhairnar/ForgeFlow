# ForgeFlow Worker Execution Benchmark

- Date: 2026-12-10T09:57:45.406816+00:00
- Python: 3.12.1
- Platform: Windows-11-10.0.26300-SP0
- Logical CPU count: 12
- Database: PostgreSQL `forgeflow_workerbench`
- Jobs per run: 60
- Task: `demo.slow` (0.25s)
- Repetitions per worker count: 3
- Timing starts immediately before worker launch and ends when all jobs reach terminal states.
- Timing includes worker startup, registration, and job execution.
- Job creation is excluded from the timed interval.
- Every run requires all seeded jobs to complete successfully.
- This is a local worker execution benchmark, not a production capacity claim.

## Results

| Workers | Run | Completed | Attempts | Time (s) | Throughput (jobs/s) | Success (%) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 60/60 | 60 | 19.156 | 3.132 | 100.00 |
| 1 | 2 | 60/60 | 60 | 19.157 | 3.132 | 100.00 |
| 1 | 3 | 60/60 | 60 | 18.953 | 3.166 | 100.00 |
| 2 | 1 | 60/60 | 60 | 9.890 | 6.067 | 100.00 |
| 2 | 2 | 60/60 | 60 | 9.906 | 6.057 | 100.00 |
| 2 | 3 | 60/60 | 60 | 10.109 | 5.935 | 100.00 |
| 4 | 1 | 60/60 | 60 | 5.813 | 10.322 | 100.00 |
| 4 | 2 | 60/60 | 60 | 5.797 | 10.350 | 100.00 |
| 4 | 3 | 60/60 | 60 | 5.609 | 10.697 | 100.00 |
| 8 | 1 | 60/60 | 60 | 3.875 | 15.484 | 100.00 |
| 8 | 2 | 60/60 | 60 | 3.828 | 15.674 | 100.00 |
| 8 | 3 | 60/60 | 60 | 3.859 | 15.548 | 100.00 |

## Average throughput by worker count

| Workers | Average throughput (jobs/s) | Average elapsed time (s) |
|---:|---:|---:|
| 1 | 3.143 | 19.089 |
| 2 | 6.020 | 9.968 |
| 4 | 10.456 | 5.740 |
| 8 | 15.569 | 3.854 |

## Interpretation

Compare throughput and elapsed time across worker counts. Higher worker counts do not necessarily produce higher throughput; database contention, process overhead and available CPU can affect scaling. Use the measured results rather than assuming linear scaling.

## Measurement scope

This benchmark measures execution of `demo.slow` jobs by independent worker processes sharing one PostgreSQL database. It does not measure external network traffic, distributed machines, or production deployment conditions.

Worker logs: `docs/benchmarks/logs/`
Raw CSV: `worker-execution-20261210-152505.csv`
