
from __future__ import annotations

import csv
import os
import platform
import signal
import statistics
import subprocess
import sys
import time
import uuid
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.engine import make_url

from app.db.session import SessionLocal
from app.models.job import Job
from app.models.job_attempt import JobAttempt
from app.models.worker import Worker
from app.schemas.job import JobCreate
from app.services.job_service import create_job
from app.services.worker_registry_service import stop_worker

PROJECT_ROOT = Path(__file__).resolve().parents[1]

WORKER_COUNTS = [1, 2, 4, 8]
REPETITIONS = 3
JOBS_PER_RUN = 60
TASK_DURATION_SECONDS = 0.25
BENCHMARK_TIMEOUT_SECONDS = 120
WORKER_REGISTRATION_TIMEOUT_SECONDS = 30

BENCHMARK_DIR = PROJECT_ROOT / "docs" / "benchmarks"
LOG_DIR = BENCHMARK_DIR / "logs"


def validate_database() -> str:
    database_url = os.environ.get("DATABASE_URL")

    if not database_url:
        raise RuntimeError(
            "DATABASE_URL is not set. Set it to the isolated "
            "forgeflow_workerbench database before running this script."
        )

    parsed_url = make_url(database_url)

    if parsed_url.database != "forgeflow_workerbench":
        raise RuntimeError(
            "Safety check failed: this benchmark must run against "
            "forgeflow_workerbench. No jobs or workers were created."
        )

    return database_url


def get_existing_worker_ids() -> set[str]:
    with SessionLocal() as db:
        return set(db.scalars(select(Worker.worker_id)).all())


def create_benchmark_jobs(queue_name: str, run_id: str) -> None:
    with SessionLocal() as db:
        for index in range(JOBS_PER_RUN):
            job_data = JobCreate(
                task_name="demo.slow",
                queue_name=queue_name,
                payload={"duration": TASK_DURATION_SECONDS},
                priority=5,
                max_attempts=1,
                idempotency_key=f"workerbench:{run_id}:{index}",
            )
            create_job(db, job_data)


def get_job_status_counts(queue_name: str) -> dict[str, int]:
    with SessionLocal() as db:
        rows = db.execute(
            select(Job.status, func.count(Job.id))
            .where(Job.queue_name == queue_name)
            .group_by(Job.status)
        ).all()

    return {
        str(status.value if hasattr(status, "value") else status): count
        for status, count in rows
    }


def get_attempt_count(queue_name: str) -> int:
    with SessionLocal() as db:
        return db.scalar(
            select(func.count(JobAttempt.id))
            .join(Job, Job.id == JobAttempt.job_id)
            .where(Job.queue_name == queue_name)
        ) or 0


def wait_for_workers(
    existing_worker_ids: set[str],
    expected_count: int,
    processes: list[subprocess.Popen],
    timeout: float = WORKER_REGISTRATION_TIMEOUT_SECONDS,
) -> list[tuple[str, int]]:
    """Discover actual worker IDs and PIDs from PostgreSQL."""

    deadline = time.monotonic() + timeout

    while time.monotonic() < deadline:
        for process in processes:
            exit_code = process.poll()

            if exit_code is not None:
                raise RuntimeError(
                    f"Worker launcher process {process.pid} exited "
                    f"unexpectedly with code {exit_code}. "
                    "Check its benchmark log."
                )

        with SessionLocal() as db:
            rows = db.execute(
                select(Worker.worker_id, Worker.process_id).where(
                    Worker.worker_id.not_in(existing_worker_ids)
                )
            ).all()

        registered_workers = [
            (worker_id, process_id)
            for worker_id, process_id in rows
            if process_id is not None
        ]

        if len(registered_workers) == expected_count:
            print(
                "Registered workers:",
                ", ".join(
                    f"{worker_id} (PID {process_id})"
                    for worker_id, process_id in registered_workers
                ),
                flush=True,
            )
            return registered_workers

        if len(registered_workers) > expected_count:
            raise RuntimeError(
                f"Expected {expected_count} new workers, but found "
                f"{len(registered_workers)}. Check for other workers "
                "running against forgeflow_workerbench."
            )

        time.sleep(0.2)

    raise TimeoutError(
        f"Expected {expected_count} workers to register within "
        f"{timeout} seconds. Found {len(registered_workers)}."
    )


def wait_for_jobs(
    queue_name: str,
    processes: list[subprocess.Popen],
    benchmark_start: float,
) -> tuple[dict[str, int], float]:
    """Wait for terminal job states; elapsed time includes worker startup."""

    deadline = time.monotonic() + BENCHMARK_TIMEOUT_SECONDS

    while time.monotonic() < deadline:
        for process in processes:
            exit_code = process.poll()

            if exit_code is not None:
                raise RuntimeError(
                    f"Worker launcher process {process.pid} exited "
                    f"unexpectedly with code {exit_code}. "
                    "Check its benchmark log."
                )

        counts = get_job_status_counts(queue_name)

        completed = counts.get("completed", 0)
        dead_letter = counts.get("dead_letter", 0)
        cancelled = counts.get("cancelled", 0)

        terminal_jobs = completed + dead_letter + cancelled

        if terminal_jobs >= JOBS_PER_RUN:
            return counts, time.monotonic() - benchmark_start

        time.sleep(0.2)

    raise TimeoutError(
        f"Benchmark timed out after {BENCHMARK_TIMEOUT_SECONDS} seconds. "
        f"Latest status counts: {get_job_status_counts(queue_name)}"
    )


def wait_until_workers_idle(
    workers: list[tuple[str, int]],
    timeout: float = 15,
) -> None:
    worker_ids = [worker_id for worker_id, _ in workers]
    deadline = time.monotonic() + timeout

    while time.monotonic() < deadline:
        with SessionLocal() as db:
            active_jobs = db.scalar(
                select(func.count(Worker.worker_id)).where(
                    Worker.worker_id.in_(worker_ids),
                    Worker.current_job_id.is_not(None),
                )
            ) or 0

        if active_jobs == 0:
            return

        time.sleep(0.2)

    raise TimeoutError(
        "Workers did not become idle after job completion."
    )


def stop_actual_worker_process(process_id: int) -> None:
    """Stop the actual Python worker, not the Windows venv launcher."""

    if os.name == "nt":
        result = subprocess.run(
            [
                "taskkill",
                "/PID",
                str(process_id),
                "/T",
                "/F",
            ],
            capture_output=True,
            text=True,
            check=False,
        )

        if result.returncode != 0:
            combined_output = (
                result.stdout + "\n" + result.stderr
            ).strip()

            print(
                f"Process {process_id} may already have exited: "
                f"{combined_output}",
                flush=True,
            )
    else:
        try:
            os.kill(process_id, signal.SIGTERM)
        except ProcessLookupError:
            pass


def stop_benchmark_workers(
    processes: list[subprocess.Popen],
    workers: list[tuple[str, int]],
) -> None:
    """Stop idle workers and reconcile their registry records."""

    worker_ids = [worker_id for worker_id, _ in workers]

    # Stop the actual Python child processes using PIDs recorded by
    # the worker registry. Popen.pid may identify the venv launcher.
    for _, actual_process_id in workers:
        stop_actual_worker_process(actual_process_id)

    # The launcher should exit when its Python child exits.
    for process in processes:
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.terminate()

            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()

    # Force-stop does not execute the worker's Python finally block.
    # Explicitly reconcile the registry after the process has exited.
    with SessionLocal() as db:
        for worker_id in worker_ids:
            stop_worker(db, worker_id)

    with SessionLocal() as db:
        remaining_active = db.scalars(
            select(Worker.worker_id).where(
                Worker.worker_id.in_(worker_ids),
                Worker.status == "active",
            )
        ).all()

    if remaining_active:
        raise RuntimeError(
            "Some benchmark workers remain active in the registry: "
            + ", ".join(remaining_active)
        )

    print("All benchmark workers stopped and registry records reconciled.")


def run_benchmark(
    worker_count: int,
    repetition: int,
    timestamp: str,
) -> dict:
    run_id = uuid.uuid4().hex[:8]
    queue_name = f"wb-{run_id}-w{worker_count}-r{repetition}"

    workers: list[tuple[str, int]] = []
    processes: list[subprocess.Popen] = []
    completed_safely = False

    print(
        f"\nStarting run: workers={worker_count}, "
        f"repetition={repetition}, jobs={JOBS_PER_RUN}",
        flush=True,
    )

    # Snapshot existing records before launching this run's workers.
    existing_worker_ids = get_existing_worker_ids()

    # Job creation is deliberately excluded from benchmark timing.
    create_benchmark_jobs(queue_name, run_id)

    environment = os.environ.copy()
    environment["PYTHONUNBUFFERED"] = "1"

    # Timing begins immediately before worker process startup.
    benchmark_start = time.monotonic()

    try:
        for index in range(worker_count):
            log_path = LOG_DIR / (
                f"{timestamp}-w{worker_count}-r{repetition}-"
                f"worker{index + 1}.log"
            )

            with log_path.open("w", encoding="utf-8") as log_file:
                process = subprocess.Popen(
                    [sys.executable, "-m", "app.workers"],
                    cwd=PROJECT_ROOT,
                    env=environment,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                )

            processes.append(process)

        workers = wait_for_workers(
            existing_worker_ids=existing_worker_ids,
            expected_count=worker_count,
            processes=processes,
        )

        counts, elapsed = wait_for_jobs(
            queue_name=queue_name,
            processes=processes,
            benchmark_start=benchmark_start,
        )

        # Do not terminate a worker until it has released its job.
        wait_until_workers_idle(workers)

        completed = counts.get("completed", 0)
        dead_letter = counts.get("dead_letter", 0)
        pending = counts.get("pending", 0)
        running = counts.get("running", 0)
        retrying = counts.get("retrying", 0)
        cancelled = counts.get("cancelled", 0)

        # This benchmark expects every seeded job to complete successfully.
        if completed != JOBS_PER_RUN:
            raise RuntimeError(
                f"Expected {JOBS_PER_RUN} completed jobs, "
                f"but observed {completed}. "
                f"Status counts: {counts}"
            )

        attempts = get_attempt_count(queue_name)

        throughput = completed / elapsed if elapsed > 0 else 0
        success_rate = completed / JOBS_PER_RUN * 100

        result = {
            "workers": worker_count,
            "repetition": repetition,
            "jobs": JOBS_PER_RUN,
            "completed": completed,
            "dead_letter": dead_letter,
            "cancelled": cancelled,
            "pending": pending,
            "running": running,
            "retrying": retrying,
            "attempts": attempts,
            "elapsed_seconds": round(elapsed, 3),
            "throughput_jobs_per_second": round(throughput, 3),
            "success_rate_percent": round(success_rate, 2),
        }

        print(
            f"Completed: {completed}/{JOBS_PER_RUN} | "
            f"Time (startup + execution): {elapsed:.2f}s | "
            f"Throughput: {throughput:.2f} jobs/s | "
            f"Success: {success_rate:.1f}%",
            flush=True,
        )

        completed_safely = True
        return result

    finally:
        if completed_safely:
            stop_benchmark_workers(processes, workers)
        else:
            print(
                "\nWARNING: The run did not finish cleanly. "
                "Worker processes were deliberately not force-terminated "
                "because they may still hold jobs. Inspect the worker logs "
                "and database before stopping them.",
                flush=True,
            )

            if workers:
                print(
                    "Registered workers requiring inspection:",
                    ", ".join(
                        f"{worker_id} (PID {process_id})"
                        for worker_id, process_id in workers
                    ),
                    flush=True,
                )


def write_reports(results: list[dict], timestamp: str) -> None:
    BENCHMARK_DIR.mkdir(parents=True, exist_ok=True)

    csv_path = BENCHMARK_DIR / f"worker-execution-{timestamp}.csv"
    report_path = BENCHMARK_DIR / f"worker-execution-{timestamp}.md"

    with csv_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=list(results[0].keys()))
        writer.writeheader()
        writer.writerows(results)

    grouped: dict[int, list[dict]] = defaultdict(list)

    for result in results:
        grouped[result["workers"]].append(result)

    lines = [
        "# ForgeFlow Worker Execution Benchmark",
        "",
        f"- Date: {datetime.now(UTC).isoformat()}",
        f"- Python: {platform.python_version()}",
        f"- Platform: {platform.platform()}",
        f"- Logical CPU count: {os.cpu_count()}",
        "- Database: PostgreSQL `forgeflow_workerbench`",
        f"- Jobs per run: {JOBS_PER_RUN}",
        f"- Task: `demo.slow` ({TASK_DURATION_SECONDS}s)",
        f"- Repetitions per worker count: {REPETITIONS}",
        (
    "- Timing starts immediately before worker launch and ends "
    "when all jobs reach terminal states."
),
        "- Timing includes worker startup, registration, and job execution.",
        "- Job creation is excluded from the timed interval.",
        "- Every run requires all seeded jobs to complete successfully.",
        (
    "- This is a local worker execution benchmark, not a production "
    "capacity claim."
),
        "",
        "## Results",
        "",
        "| Workers | Run | Completed | Attempts | Time (s) | Throughput (jobs/s) | Success (%) |",
        "|---:|---:|---:|---:|---:|---:|---:|",
    ]

    for result in results:
        lines.append(
            f"| {result['workers']} "
            f"| {result['repetition']} "
            f"| {result['completed']}/{result['jobs']} "
            f"| {result['attempts']} "
            f"| {result['elapsed_seconds']:.3f} "
            f"| {result['throughput_jobs_per_second']:.3f} "
            f"| {result['success_rate_percent']:.2f} |"
        )

    lines.extend(
        [
            "",
            "## Average throughput by worker count",
            "",
            "| Workers | Average throughput (jobs/s) | Average elapsed time (s) |",
            "|---:|---:|---:|",
        ]
    )

    for worker_count in WORKER_COUNTS:
        runs = grouped[worker_count]

        avg_throughput = statistics.mean(
            run["throughput_jobs_per_second"] for run in runs
        )
        avg_elapsed = statistics.mean(
            run["elapsed_seconds"] for run in runs
        )

        lines.append(
            f"| {worker_count} | {avg_throughput:.3f} | {avg_elapsed:.3f} |"
        )

    lines.extend(
        [
            "",
            "## Interpretation",
            "",
            (
    "Compare throughput and elapsed time across worker counts. "
    "Higher worker counts do not necessarily produce higher throughput; "
    "database contention, process overhead and available CPU can affect "
    "scaling. Use the measured results rather than assuming linear scaling."
),
            "",
            "## Measurement scope",
            "",
            (
    "This benchmark measures execution of `demo.slow` jobs by independent "
    "worker processes sharing one PostgreSQL database. It does not measure "
    "external network traffic, distributed machines, or production deployment "
    "conditions."
),
            "",
            "Worker logs: `docs/benchmarks/logs/`",
            f"Raw CSV: `{csv_path.name}`",
        ]
    )

    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"\nCSV report: {csv_path}")
    print(f"Markdown report: {report_path}")


def main() -> None:
    validate_database()

    BENCHMARK_DIR.mkdir(parents=True, exist_ok=True)
    LOG_DIR.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")

    with SessionLocal() as db:
        database_version = db.execute(
            select(func.version())
        ).scalar_one()

    print("ForgeFlow worker execution benchmark")
    print("Database: forgeflow_workerbench")
    print(f"Python: {sys.version.split()[0]}")
    print(f"Logical CPUs: {os.cpu_count()}")
    print(f"PostgreSQL: {database_version.split(',')[0]}")
    print(f"Workers: {WORKER_COUNTS}")
    print(f"Repetitions: {REPETITIONS}")
    print(f"Jobs per run: {JOBS_PER_RUN}")

    results = []

    for worker_count in WORKER_COUNTS:
        for repetition in range(1, REPETITIONS + 1):
            result = run_benchmark(
                worker_count=worker_count,
                repetition=repetition,
                timestamp=timestamp,
            )
            results.append(result)

    write_reports(results, timestamp)

    total_jobs = sum(result["jobs"] for result in results)
    total_completed = sum(result["completed"] for result in results)

    print("\n========== BENCHMARK COMPLETE ==========")
    print(f"Total jobs: {total_jobs}")
    print(f"Completed jobs: {total_completed}")
    print(f"Overall completion: {total_completed / total_jobs * 100:.2f}%")


if __name__ == "__main__":
    main()
