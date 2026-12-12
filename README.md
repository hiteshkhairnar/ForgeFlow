# ForgeFlow

[![CI](https://github.com/hiteshkhairnar/ForgeFlow/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hiteshkhairnar/ForgeFlow/actions/workflows/ci.yml)

**Distributed Job Orchestration & Worker Execution Platform**

ForgeFlow is a PostgreSQL-backed job orchestration platform built with **Python, FastAPI, React, and TypeScript**. It coordinates asynchronous job submission, persistent queues, independent worker processes, retry scheduling, and execution monitoring.

The project focuses on practical distributed-systems engineering: concurrent job claiming, idempotency, lease-based ownership, worker heartbeats, failure recovery, and observable job lifecycles.

**Local benchmark highlights**

- **15.57 jobs/sec** with 8 independent workers.
- **4.95×** throughput compared with a single worker.
- **720/720** benchmark jobs completed successfully.
- **81.13 API submissions/sec** peak average throughput.
- **1,200/1,200** measured API submissions accepted successfully.

## Live Deployment

| Component | URL |
|---|---|
| Frontend | https://forgeflow-33a.pages.dev |
| Backend API | https://forgeflow-api-ce4t.onrender.com |
| Interactive API documentation | https://forgeflow-api-ce4t.onrender.com/docs |

**Demo availability:** The frontend and API are publicly deployed. The worker is not continuously hosted, so background execution depends on worker availability. Jobs submitted while no worker is online remain persisted until a worker becomes available. The free-tier API may also experience cold-start delays.

## Product Walkthrough

A short walkthrough of the ForgeFlow dashboard and job orchestration interface.

<p align="center">
  <img src="docs/screenshots/forgeflow-demo.gif" alt="ForgeFlow dashboard walkthrough" width="900">
</p>

<details>
<summary>View dashboard screenshots</summary>

### Overview
<img src="docs/screenshots/overview.png" alt="ForgeFlow overview dashboard" width="900">

### Jobs
<img src="docs/screenshots/jobs.png" alt="ForgeFlow jobs dashboard" width="900">

### Workers
<img src="docs/screenshots/workers.png" alt="ForgeFlow worker dashboard" width="900">

### Queue
<img src="docs/screenshots/queue.png" alt="ForgeFlow queue dashboard" width="900">

### Execution History
<img src="docs/screenshots/execution-history.png" alt="ForgeFlow execution history" width="900">

### Dead Letter Queue
<img src="docs/screenshots/dead-letter-queue.png" alt="ForgeFlow dead letter queue" width="900">

</details>
## Features

- **Job management:** Create, retrieve, filter, paginate, cancel, and retry jobs.
- **Persistent queues:** Priority-based processing, queue inspection, and pause/resume controls.
- **Worker coordination:** Independent worker processes, registration, heartbeat tracking, and lease-based job ownership.
- **Fault tolerance:** Retry scheduling with exponential backoff, retryable and permanent failures, and dead-letter handling.
- **Idempotency:** Idempotency-key-based duplicate submission protection.
- **Execution history:** Persistent attempt records, status transitions, and execution duration tracking.
- **Monitoring:** Job metrics, worker status, API health, and database health.
- **Dashboard:** React and TypeScript interface for jobs, queues, workers, history, and failed jobs.

## Architecture

ForgeFlow separates job submission and orchestration from background execution. Workers operate independently of the API process and coordinate through shared PostgreSQL storage.

```mermaid
flowchart TB
    U[User] --> F[React + TypeScript Dashboard]
    F -->|REST API| A[FastAPI Backend]
    A --> S[Application Services]
    S --> D[(PostgreSQL)]
    D --> W1[Worker Process 1]
    D --> W2[Worker Process 2]
    D --> WN[Worker Process N]
    W1 --> T[Task Execution]
    W2 --> T
    WN --> T
    T --> D
    D --> S
    S --> A
    A --> F
```

### Job execution lifecycle

1. **Submission:** The client sends a job request to the FastAPI application.
2. **Persistence:** The application validates and stores the job in PostgreSQL.
3. **Claiming:** An available worker claims an eligible job using database-backed coordination and lease ownership.
4. **Execution:** The worker executes the registered task and records its attempt.
5. **Failure handling:** Retryable failures are rescheduled using exponential backoff. Permanent failures or exhausted retries enter the dead-letter state.
6. **Completion:** Job and attempt states are persisted and exposed through the API and dashboard.

| Component | Responsibility |
|---|---|
| React frontend | Job management and operational dashboard |
| FastAPI backend | Request validation, orchestration, and API services |
| PostgreSQL | Persistent jobs, attempts, queues, and worker records |
| Independent workers | Job claiming, execution, heartbeats, and lifecycle reporting |
| Alembic | Database schema migrations |

## Performance Benchmarks

Two separate local benchmarks measure API submission behavior and background worker execution. They measure different parts of the system and must not be interpreted as one combined throughput figure.

### 1. Worker execution benchmark

The benchmark ran independent Python worker processes against a shared local PostgreSQL database.

| Workers | Average throughput | Average elapsed time |
|---:|---:|---:|
| 1 | 3.143 jobs/sec | 19.089 sec |
| 2 | 6.020 jobs/sec | 9.968 sec |
| 4 | 10.456 jobs/sec | 5.740 sec |
| 8 | **15.569 jobs/sec** | **3.854 sec** |

Results:
- 60 jobs per run, with 3 repetitions for each worker count.
- **12 successful runs and 720/720 completed jobs.**
- 100% completion across measured jobs.
- All 12 runs completed worker shutdown and registry cleanup.
- Approximately **4.95× throughput** with 8 workers compared with one worker.

**Measurement scope:** The workload used `demo.slow` with a configured 0.25-second delay. Timing included worker startup, registration, and execution, but excluded job creation. The environment was Windows 11, Python 3.12.1, 12 logical processors, and PostgreSQL 17 running locally in Docker.

This is a controlled local benchmark, not a production capacity guarantee. It does not establish performance on multiple physical machines or for arbitrary CPU-bound workloads.

- [Detailed worker benchmark report](docs/benchmarks/worker-execution-20261210-152505.md)
- [Raw worker benchmark CSV](docs/benchmarks/worker-execution-20261210-152505.csv)
- [Worker benchmark script](scripts/worker_benchmark.py)

### 2. API submission load benchmark

Measured `POST /api/v1/jobs` using an asynchronous HTTPX client against one Uvicorn process and an isolated local PostgreSQL database.

| Concurrency | Average throughput | Average p95 latency |
|---:|---:|---:|
| 1 | 28.31 req/sec | 39.38 ms |
| 5 | 79.66 req/sec | 85.45 ms |
| 10 | **81.13 req/sec** | 178.59 ms |
| 25 | 58.80 req/sec | 827.45 ms |

Results:
- Three independent runs.
- 100 measured submissions per concurrency level per run.
- **1,200/1,200 successful submissions.**
- Zero failed measured requests.
- 100% successful API response and job-persistence rate.

Concurrency 10 produced the highest average throughput. At concurrency 25, throughput declined and latency increased substantially, indicating saturation under the tested configuration.

**Measurement scope:** This benchmark measures API acceptance and database persistence, not background job completion.

- [Detailed API load-test summary](docs/benchmarks/forgeflow-load-test-summary.md)
- [API load-test script](scripts/load_test.py)
- [Individual run 1](docs/benchmarks/local-load-test-20261209-171040.md)
- [Individual run 2](docs/benchmarks/local-load-test-20261209-171202.md)
- [Individual run 3](docs/benchmarks/local-load-test-20261209-171257.md)

## Technology Stack

**Backend**
- Python 3.12, FastAPI, SQLAlchemy 2
- Pydantic, PostgreSQL 17, Alembic
- Pytest, Ruff

**Frontend**
- React, TypeScript, Vite
- React Router, Recharts, Lucide React
- Vitest, React Testing Library

**Infrastructure and tooling**
- Docker and Docker Compose
- Independent Python worker processes
- HTTPX benchmark client
- GitHub Actions

## Repository Structure

```text
ForgeFlow/
├── .github/
│   └── workflows/
│       └── ci.yml
├── app/
│   ├── api/
│   │   └── v1/
│   │       └── endpoints/
│   ├── core/
│   ├── db/
│   ├── models/
│   ├── schemas/
│   ├── services/
│   └── workers/
├── frontend/
│   └── src/
│       ├── api/
│       ├── components/
│       └── pages/
├── migrations/
├── tests/
├── scripts/
│   ├── load_test.py
│   └── worker_benchmark.py
├── docs/
│   └── benchmarks/
├── docker-compose.yml
├── requirements.txt
├── alembic.ini
└── README.md
```

## Local Development

### Prerequisites

- Python 3.12
- Node.js and npm
- Docker Desktop or Docker Engine with Compose

### 1. Clone the repository

**PowerShell**

```powershell
git clone https://github.com/hiteshkhairnar/ForgeFlow.git
cd ForgeFlow
```

**Bash**

```bash
git clone https://github.com/hiteshkhairnar/ForgeFlow.git
cd ForgeFlow
```

### 2. Set up the backend

**PowerShell**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

**Bash**

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

Configure the database connection and other required settings in `.env`. Never commit credentials or production secrets.

### 3. Start PostgreSQL

**PowerShell and Bash**

```bash
docker compose up -d
```

### 4. Apply database migrations

**PowerShell and Bash**

```bash
alembic upgrade head
```

### 5. Start the API server

**PowerShell and Bash**

```bash
python -m uvicorn app.main:app --reload
```

The API is available at:

- API root: `http://127.0.0.1:8000`
- Interactive documentation: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`
- Database health: `http://127.0.0.1:8000/health/database`

### 6. Start a worker

In a separate terminal with the backend environment activated:

```bash
python -m app.workers
```

Keep the worker running while testing job execution.

### 7. Start the frontend

**PowerShell**

```powershell
cd frontend
npm ci
npm run dev
```

**Bash**

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`.

To use a different backend address, configure `VITE_API_URL` in the frontend environment. Set it to the API origin without the `/api/v1` suffix.

## Testing

### Backend

Run from the repository root:

```bash
ruff check app tests
pytest -v
```

### Frontend

Run from the `frontend` directory:

```bash
npm run lint
npm test
npm run build
```

The latest recorded frontend verification completed with **592 passing tests**, a clean ESLint run, and a successful TypeScript/Vite production build. The latest recorded backend full test run completed with **287 passing tests**.

## Continuous Integration

GitHub Actions runs on pushes and pull requests targeting `main`.

The workflow is defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

**Backend job**
- Starts PostgreSQL 17.
- Installs pinned Python dependencies.
- Applies Alembic migrations.
- Runs Ruff.
- Runs the pytest suite.

**Frontend job**
- Sets up Node.js 22.
- Installs dependencies with `npm ci`.
- Runs ESLint.
- Runs Vitest.
- Builds the production frontend.

## Engineering Scope and Limitations

ForgeFlow demonstrates persistent job orchestration, independent worker coordination, retry and recovery behavior, and operational monitoring.

The published performance results come from a single local machine and controlled workloads. They should not be interpreted as cloud deployment capacity, multi-machine scaling, or sustained production traffic performance.

The public demo's worker is not continuously hosted. Continuous background execution in a production deployment would require a separately managed worker service.

---

**ForgeFlow — Reliable execution. Observable workflows. Resilient workers.**