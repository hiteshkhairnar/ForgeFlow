# ForgeFlow

**Reliable Distributed Job Orchestration Platform**

ForgeFlow is a full-stack job orchestration platform built to reliably enqueue, execute, monitor, and recover background jobs. It provides persistent job management, independent workers, retry handling, queue controls, execution history, and operational monitoring.

The project focuses on backend engineering principles including concurrency control, fault tolerance, idempotency, worker coordination, database consistency, and API reliability.

## Live Demo

**Deployed Application:** https://forgeflow-33a.pages.dev

**Backend API:** https://forgeflow-api-ce4t.onrender.com

ForgeFlow is publicly deployed and supports live job submission, monitoring, and execution.

### Demo Availability Notice

The demo uses a worker process that is not hosted continuously. Job execution therefore depends on worker availability.

- You can access the dashboard and submit jobs.
- When the demo worker is online, submitted jobs are processed normally.
- When the worker is offline, submitted jobs remain persisted in the queue until a worker becomes available.
- The backend API runs on Render's free tier and may experience delays when waking from inactivity.

For the best live demonstration, job execution should be tested while the worker is online.

## Features

### Job Management
- Create, retrieve, list, and filter jobs
- UUID-based job identification
- Priority-based job processing
- Configurable maximum attempts
- Idempotency-key-based duplicate protection
- Job lifecycle and status management
- Job cancellation and retry handling
- Pagination and search

### Distributed Worker Execution
- Independent worker processes
- Worker registration and heartbeat tracking
- Worker availability and status monitoring
- Lease-based job ownership
- Safe job claiming and execution
- Worker shutdown handling
- Recovery support for interrupted work

### Retry and Fault Tolerance
- Automatic retry scheduling
- Exponential backoff
- Configurable retry limits
- Retryable and permanent task failures
- Dead-letter job handling
- Attempt-level execution tracking

### Queue Management
- Queue-level job organization
- Queue inspection and monitoring
- Pause and resume controls
- Protection against job claiming while a queue is paused

### Execution History and Monitoring
- Persistent execution-attempt history
- Execution status and duration tracking
- Worker and task information
- Job and attempt details
- Operational metrics
- API health checks
- Database connectivity health checks

### Frontend Dashboard
- Overview dashboard and system metrics
- Job listing, filtering, and details
- Job creation interface
- Queue management
- Execution history and filtering
- Dead-letter queue inspection
- Worker monitoring and worker details
- Settings and API documentation

## Architecture

ForgeFlow consists of three independently operated application components:

| Component | Responsibility | Technology |
|---|---|---|
| Frontend | Dashboard and user interface | React, TypeScript, Vite |
| Backend API | Job management and orchestration | FastAPI, Python |
| Worker | Background job execution | Python |

PostgreSQL provides persistent storage. SQLAlchemy handles database operations, and Alembic manages schema migrations.

The worker runs independently from the API process and communicates through the shared database.

## Technology Stack

**Backend**
- Python 3.12
- FastAPI
- SQLAlchemy 2
- Pydantic
- PostgreSQL
- Alembic
- Pytest
- Ruff

**Frontend**
- React
- TypeScript
- Vite
- React Router
- Recharts
- Lucide React
- Vitest
- React Testing Library

**Infrastructure**
- Docker
- Docker Compose
- PostgreSQL 17

## Project Structure

```text
01-ForgeFlow/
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
├── docs/
├── docker-compose.yml
├── requirements.txt
├── alembic.ini
└── README.md
```

## Local Development

### Prerequisites

- Python 3.12
- Node.js and npm
- Docker Desktop
- PostgreSQL (provided through Docker Compose)

### 1. Set up the backend

Create and activate a virtual environment:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

Install dependencies:

```powershell
pip install -r requirements.txt
```

### 2. Configure environment variables

Create a `.env` file from the example:

```powershell
Copy-Item .env.example .env
```

Configure the database connection and other required application settings in `.env`.

Do not commit `.env` or production secrets to version control.

### 3. Start PostgreSQL

```powershell
docker compose up -d
```

### 4. Apply database migrations

```powershell
alembic upgrade head
```

### 5. Start the API server

```powershell
python -m uvicorn app.main:app --reload
```

The API will be available at:

- API root: `http://127.0.0.1:8000`
- Interactive API documentation: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`
- Database health: `http://127.0.0.1:8000/health/database`

### 6. Start the worker

Open a separate terminal, activate the virtual environment, and run:

```powershell
python -m app.workers
```

Keep the worker running independently while testing job execution.

### 7. Start the frontend

Open another terminal:

```powershell
cd frontend
npm install
npm run dev
```

The frontend will be available at:

`http://localhost:5173`

For a different API address, configure `VITE_API_URL` in the frontend environment. It should contain the API origin, without the `/api/v1` suffix.

## API Overview

The API uses the `/api/v1` prefix.

| Endpoint group | Purpose |
|---|---|
| `/api/v1/jobs` | Job creation, retrieval, filtering, and management |
| `/api/v1/queues` | Queue inspection and controls |
| `/api/v1/workers` | Worker registration and monitoring |
| `/api/v1/history` | Execution history and metrics |

Refer to `/docs` for the interactive API reference and available request and response schemas.

## Testing and Quality Checks

### Backend

Run the test suite:

```powershell
pytest -v
```

Run static checks:

```powershell
ruff check app tests
```

### Frontend

Run all tests:

```powershell
npm run test
```

Run linting:

```powershell
npm run lint
```

Create a production build:

```powershell
npm run build
```

## Reliability and Engineering Considerations

ForgeFlow incorporates several production-oriented engineering concepts:

- Database-backed job persistence
- Idempotent job submission
- Controlled job claiming and ownership
- Lease and heartbeat management
- Retry scheduling with exponential backoff
- Separate execution-attempt records
- Queue pause and resume coordination
- Worker lifecycle management
- Graceful shutdown handling
- Database statement and lock timeouts
- Automated backend and frontend testing

## Project Status

ForgeFlow's core backend and frontend implementation is complete.

- Backend and frontend test suites are passing.
- Production frontend is deployed on Cloudflare Pages.
- Backend API is deployed on Render.
- Production PostgreSQL database is hosted on Neon.
- Live job submission and end-to-end execution have been verified.
- Independent, continuously hosted worker deployment remains outside the current free-tier setup.

ForgeFlow is fully implemented and deployed. Its live demo supports job submission and monitoring, with execution dependent on worker availability.

**ForgeFlow — Reliable execution. Observable workflows. Resilient workers.**