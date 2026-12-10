# ForgeFlow — Local API Load Test Report

## 1. Executive Summary

ForgeFlow's job-submission API was benchmarked across three independent runs using four concurrency levels.

- **Measured requests:** 1,200
- **Successful requests:** 1,200
- **Failed requests:** 0
- **Overall success rate:** 100%
- **Endpoint:** `POST /api/v1/jobs`
- **Task:** `demo.echo`
- **Database:** Isolated local PostgreSQL database
- **API server:** One Uvicorn worker

The highest average throughput observed was **81.13 requests/second at concurrency 10**.

Concurrency 5 provided the best observed balance between throughput and request latency, averaging 79.66 requests/second with an average p95 latency of 85.45 ms.

These measurements describe the tested local environment. They are not production capacity guarantees.

## 2. Test Environment

| Property | Configuration |
|---|---|
| Operating system | Windows 11 |
| Python | 3.12.1 |
| CPU | AMD64 Family 25 Model 80, AuthenticAMD |
| Logical processors | 12 |
| Database | PostgreSQL 17, local Docker container |
| API server | Uvicorn, one worker |
| API address | `http://127.0.0.1:8010` |
| Database name | `forgeflow_loadtest` |
| Benchmark client | Python + HTTPX |
| Worker execution | Excluded from benchmark |

## 3. Methodology

Three independent benchmark runs were performed.

Each run tested four concurrency levels:

- 1 concurrent request
- 5 concurrent requests
- 10 concurrent requests
- 25 concurrent requests

At each level, 100 requests were submitted.

Each run also performed one warm-up submission before measured requests.

This produced:

- 400 measured requests per run.
- 1,200 measured requests across three runs.
- 3 additional warm-up submissions.

Each measured request used a unique idempotency key and submitted a `demo.echo` job to the `load-test` queue.

The benchmark measured:

- Request success and failure counts.
- Overall success rate.
- Throughput in requests per second.
- Mean request latency.
- p50 latency.
- p95 latency.
- p99 latency.

Percentiles use the nearest-rank method in the individual benchmark reports.

## 4. Consolidated Results

The following values are arithmetic averages across the three benchmark runs.

| Concurrency | Requests per run | Avg. throughput (req/s) | Avg. mean latency (ms) | Avg. p50 (ms) | Avg. p95 (ms) | Avg. p99 (ms) | Success rate |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 28.31 | 35.28 | 35.04 | 39.38 | 43.19 | 100% |
| 5 | 100 | 79.66 | 61.55 | 57.59 | 85.45 | 134.31 | 100% |
| 10 | 100 | 81.13 | 119.22 | 111.29 | 178.59 | 215.20 | 100% |
| 25 | 100 | 58.80 | 378.90 | 321.94 | 827.45 | 1,125.61 | 100% |

### Individual Run Reports

The raw reports are preserved for reproducibility:

1. `local-load-test-20261209-171040.md`
2. `local-load-test-20261209-171202.md`
3. `local-load-test-20261209-171257.md`

## 5. Analysis

### Concurrency 1

The API averaged 28.31 requests per second, with an average p95 latency of 39.38 ms.

This provides a low-concurrency baseline.

### Concurrency 5

Throughput increased to 79.66 requests per second, while average p95 latency remained at 85.45 ms.

This configuration demonstrated a strong balance between throughput and latency.

### Concurrency 10

The highest average throughput was recorded at 81.13 requests per second.

However, average p95 latency increased to 178.59 ms compared with concurrency 5.

This indicates that the additional concurrency provided only a modest throughput improvement while increasing request latency.

### Concurrency 25

Average throughput declined to 58.80 requests per second.

Average p95 latency increased to 827.45 ms, and average p99 latency exceeded one second.

Under this configuration, the system showed signs of saturation.

## 6. Reliability Observations

Across all three runs:

- All 1,200 measured requests received successful responses.
- No failed requests were recorded.
- Database health checks passed before each run.
- All measured submissions were accepted by the API.

This demonstrates successful job-submission and database-persistence behavior under the tested local workload.

It does not establish successful background execution of all submitted jobs.

## 7. Scope and Limitations

This benchmark measures API job submission and database persistence only.

It does not measure:

- Background worker execution throughput.
- Job completion time.
- Multiple Uvicorn worker configurations.
- Distributed deployment behavior.
- Cloud database performance.
- Long-duration sustained traffic.
- Production-scale capacity.

The benchmark used one local API server process and an isolated local PostgreSQL database.

Results depend on the tested hardware, operating system, database configuration, and workload.

Average percentile values are averages of the three individual run percentiles, not percentiles calculated from a combined request-level dataset.

No production performance or capacity guarantee is implied.

## 8. Reproduction

From the project root, start the API server against the isolated load-test database:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://forgeflow:forgeflow_dev@127.0.0.1:5433/forgeflow_loadtest"

.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

In a separate PowerShell terminal:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://forgeflow:forgeflow_dev@127.0.0.1:5433/forgeflow_loadtest"

.\.venv\Scripts\python.exe scripts\load_test.py
```

Default benchmark settings:

- 100 requests per concurrency level.
- Concurrency levels: 1, 5, 10, and 25.
- API base URL: `http://127.0.0.1:8010`.
- Output directory: `docs/benchmarks/`.

Each execution generates a separate timestamped Markdown report.

---

**Conclusion:** ForgeFlow successfully accepted all 1,200 measured job-submission requests across three local benchmark runs. The results show increasing throughput up to concurrency 10, followed by declining throughput and significantly higher latency at concurrency 25. Further production capacity claims would require testing under a representative deployed environment.