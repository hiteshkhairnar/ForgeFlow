
from __future__ import annotations

import argparse
import asyncio
import math
import os
import platform
import sys
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx


def percentile(values: list[float], percent: float) -> float:
    """Calculate a nearest-rank percentile."""
    if not values:
        return 0.0

    ordered = sorted(values)
    index = max(0, math.ceil(percent / 100 * len(ordered)) - 1)
    return ordered[index]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Benchmark ForgeFlow job-submission API."
    )
    parser.add_argument(
        "--base-url",
        default="http://127.0.0.1:8010",
        help="ForgeFlow API base URL.",
    )
    parser.add_argument(
        "--requests-per-level",
        type=int,
        default=100,
        help="Measured requests at each concurrency level.",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        nargs="+",
        default=[1, 5, 10, 25],
        help="Concurrency levels to benchmark.",
    )
    parser.add_argument(
        "--output-dir",
        default="docs/benchmarks",
        help="Directory for the Markdown report.",
    )
    return parser.parse_args()


async def submit_job(
    client: httpx.AsyncClient,
    base_url: str,
    run_id: str,
    scenario: int,
    request_number: int,
) -> dict[str, Any]:
    payload = {
        "task_name": "demo.echo",
        "queue_name": "load-test",
        "payload": {
            "message": (
                f"forgeflow-load-{run_id}-{scenario}-{request_number}"
            )
        },
        "priority": 5,
        "max_attempts": 3,
        "idempotency_key": (
            f"load-{run_id}-{scenario}-{request_number}"
        ),
    }

    started = time.perf_counter()

    try:
        response = await client.post(
            f"{base_url}/api/v1/jobs",
            json=payload,
        )
        elapsed_ms = (time.perf_counter() - started) * 1000

        return {
            "success": response.status_code == 201,
            "status": response.status_code,
            "latency_ms": elapsed_ms,
            "error": (
                None
                if response.status_code == 201
                else response.text[:250]
            ),
        }

    except httpx.HTTPError as exc:
        elapsed_ms = (time.perf_counter() - started) * 1000

        return {
            "success": False,
            "status": "connection_error",
            "latency_ms": elapsed_ms,
            "error": str(exc)[:250],
        }


async def run_scenario(
    client: httpx.AsyncClient,
    base_url: str,
    run_id: str,
    requests_count: int,
    concurrency: int,
    scenario: int,
) -> dict[str, Any]:
    semaphore = asyncio.Semaphore(concurrency)

    async def bounded_request(index: int) -> dict[str, Any]:
        async with semaphore:
            return await submit_job(
                client,
                base_url,
                run_id,
                scenario,
                index,
            )

    started = time.perf_counter()

    results = await asyncio.gather(
        *(bounded_request(index) for index in range(requests_count))
    )

    elapsed_seconds = time.perf_counter() - started

    successful = [item for item in results if item["success"]]
    failed = [item for item in results if not item["success"]]
    latencies = [item["latency_ms"] for item in results]

    return {
        "concurrency": concurrency,
        "total": len(results),
        "success": len(successful),
        "failed": len(failed),
        "elapsed_seconds": elapsed_seconds,
        "throughput": (
            len(results) / elapsed_seconds if elapsed_seconds > 0 else 0
        ),
        "success_rate": (
            len(successful) / len(results) * 100 if results else 0
        ),
        "p50": percentile(latencies, 50),
        "p95": percentile(latencies, 95),
        "p99": percentile(latencies, 99),
        "mean": (
            sum(latencies) / len(latencies) if latencies else 0
        ),
        "errors": failed[:5],
    }


async def benchmark(args: argparse.Namespace) -> None:
    base_url = args.base_url.rstrip("/")
    run_id = uuid.uuid4().hex[:12]

    max_concurrency = max(args.concurrency)
    limits = httpx.Limits(
        max_connections=max_concurrency,
        max_keepalive_connections=max_concurrency,
    )

    timeout = httpx.Timeout(30.0, connect=10.0)

    print("\n========== FORGEFLOW LOAD TEST ==========")
    print(f"API: {base_url}")
    print(f"Requests per level: {args.requests_per_level}")
    print(f"Concurrency levels: {args.concurrency}")
    print(f"Run ID: {run_id}")

    async with httpx.AsyncClient(
        limits=limits,
        timeout=timeout,
    ) as client:
        print("\nChecking database health...")

        health = await client.get(f"{base_url}/health/database")
        if health.status_code != 200:
            raise RuntimeError(
                f"Database health check failed: "
                f"HTTP {health.status_code} - {health.text[:250]}"
            )

        print("Database health check passed.")

        print("\nPreparing the load-test queue...")

        warmup = await submit_job(
            client,
            base_url,
            run_id,
            0,
            0,
        )

        if not warmup["success"]:
            raise RuntimeError(
                f"Warm-up submission failed: {warmup['error']}"
            )

        print("Warm-up submission accepted.")

        reports = []

        for scenario, concurrency in enumerate(args.concurrency, start=1):
            print(
                f"\nRunning {args.requests_per_level} requests "
                f"at concurrency {concurrency}..."
            )

            result = await run_scenario(
                client,
                base_url,
                run_id,
                args.requests_per_level,
                concurrency,
                scenario,
            )

            reports.append(result)

            print(
                f"  Success: {result['success']}/{result['total']} | "
                f"Throughput: {result['throughput']:.2f} req/s | "
                f"p95: {result['p95']:.2f} ms | "
                f"Errors: {result['failed']}"
            )

    generated_at = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S UTC")
    timestamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    report_path = output_dir / f"local-load-test-{timestamp}.md"

    lines = [
        "# ForgeFlow Local API Load Test",
        "",
        f"- Generated: {generated_at}",
        f"- Run ID: `{run_id}`",
        f"- API: `{base_url}`",
        "- Endpoint: `POST /api/v1/jobs`",
        "- Task: `demo.echo`",
        "- Queue: `load-test`",
        f"- Requests per concurrency level: {args.requests_per_level}",
        f"- Python: `{sys.version.split()[0]}`",
        f"- OS: `{platform.platform()}`",
        f"- CPU: `{platform.processor() or 'Not reported by platform'}`",
        f"- Logical CPU count: `{os.cpu_count()}`",
        "- API server configuration: one Uvicorn worker",
        "- Database: isolated local PostgreSQL load-test database",
        "- Worker execution: excluded; this measures API submission only",
        "",
        "## Results",
        "",
        "| Concurrency | Requests | Successful | Failed | Success rate | "
        "Throughput (req/s) | Mean (ms) | p50 (ms) | p95 (ms) | p99 (ms) |",
        "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]

    for result in reports:
        lines.append(
            f"| {result['concurrency']} "
            f"| {result['total']} "
            f"| {result['success']} "
            f"| {result['failed']} "
            f"| {result['success_rate']:.2f}% "
            f"| {result['throughput']:.2f} "
            f"| {result['mean']:.2f} "
            f"| {result['p50']:.2f} "
            f"| {result['p95']:.2f} "
            f"| {result['p99']:.2f} |"
        )

    lines.extend(
        [
            "",
            "## Errors",
            "",
        ]
    )

    errors_found = False

    for result in reports:
        if result["errors"]:
            errors_found = True
            lines.append(
                f"### Concurrency {result['concurrency']}"
            )

            for error in result["errors"]:
                lines.append(
                    f"- HTTP status: `{error['status']}`; "
                    f"latency: `{error['latency_ms']:.2f} ms`; "
                    f"error: `{error['error']}`"
                )

            lines.append("")

    if not errors_found:
        lines.append("No failed requests were recorded.")

    lines.extend(
        [
            "",
            "## Methodology and limitations",
            "",
            "- Requests submit jobs through the public FastAPI endpoint.",
            "- Each measured request uses a unique idempotency key.",
            "- One sequential warm-up submission prepares the queue.",
            "- Latency is measured from request start to response receipt.",
            "- Throughput is measured across the complete scenario duration.",
            "- Percentiles use the nearest-rank method.",
            "- The benchmark measures job acceptance and database persistence,",
            "  not background worker execution or task completion.",
            "- Results describe this local machine and configuration only.",
            "- No production performance or capacity guarantee is implied.",
            "",
        ]
    )

    report_path.write_text(
        "\n".join(lines),
        encoding="utf-8",
    )

    print("\n========== BENCHMARK COMPLETE ==========")
    print(f"Report: {report_path.resolve()}")
    print("\nSummary:")

    for result in reports:
        print(
            f"Concurrency {result['concurrency']:>2}: "
            f"{result['success']}/{result['total']} successful, "
            f"{result['throughput']:.2f} req/s, "
            f"p95 {result['p95']:.2f} ms"
        )


def main() -> None:
    args = parse_args()

    if args.requests_per_level < 1:
        raise SystemExit("--requests-per-level must be at least 1.")

    if not args.concurrency or any(level < 1 for level in args.concurrency):
        raise SystemExit("All concurrency levels must be at least 1.")

    try:
        asyncio.run(benchmark(args))
    except (httpx.HTTPError, RuntimeError) as exc:
        raise SystemExit(f"\nBenchmark aborted: {exc}") from exc


if __name__ == "__main__":
    main()
