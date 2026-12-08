
import json
import math
import time
from collections.abc import Callable
from typing import Any

TaskHandler = Callable[[dict[str, Any]], dict[str, Any]]

MAX_SLOW_TASK_DURATION_SECONDS = 300


class PermanentTaskError(Exception):
    """An invalid task request that should not be retried."""


def _is_finite_number(value: Any) -> bool:
    """Check whether a value is a finite integer or floating-point number."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False

    # Python integers have arbitrary precision and are always finite.
    if isinstance(value, int):
        return True

    return math.isfinite(value)


def _is_strict_json_value(
    value: Any,
    seen: set[int] | None = None,
) -> bool:
    if value is None or isinstance(value, (str, bool, int)):
        return True

    if isinstance(value, float):
        return math.isfinite(value)

    if not isinstance(value, (list, dict)):
        return False

    if seen is None:
        seen = set()

    value_id = id(value)

    if value_id in seen:
        return False

    seen.add(value_id)

    try:
        if isinstance(value, list):
            return all(
                _is_strict_json_value(item, seen)
                for item in value
            )

        if not all(isinstance(key, str) for key in value):
            return False

        return all(
            _is_strict_json_value(item, seen)
            for item in value.values()
        )
    finally:
        seen.remove(value_id)


def _validate_json_value(value: Any, field_name: str) -> None:
    try:
        if not _is_strict_json_value(value):
            raise ValueError("Value is not strict JSON")

        json.dumps(value, allow_nan=False)

    except (TypeError, ValueError, OverflowError, RecursionError) as exc:
        raise PermanentTaskError(
            f"{field_name} must contain valid JSON data"
        ) from exc


def slow_task(payload: dict[str, Any]) -> dict[str, Any]:
    """Controlled task for testing worker heartbeat renewal."""
    duration = payload.get("duration", 75)

    if (
        not _is_finite_number(duration)
        or not 0 <= duration <= MAX_SLOW_TASK_DURATION_SECONDS
    ):
        raise PermanentTaskError(
            "duration must be a finite number between "
            f"0 and {MAX_SLOW_TASK_DURATION_SECONDS} seconds"
        )

    time.sleep(duration)

    return {"completed_after_seconds": duration}


def echo_task(payload: dict[str, Any]) -> dict[str, Any]:
    """Return the submitted payload."""
    return {"echo": payload}


def add_task(payload: dict[str, Any]) -> dict[str, Any]:
    """Add two finite numeric values supplied in the payload."""
    a = payload.get("a")
    b = payload.get("b")

    if not _is_finite_number(a) or not _is_finite_number(b):
        raise PermanentTaskError(
            "Payload must contain finite numeric values for a and b"
        )

    try:
        result = a + b
    except OverflowError as exc:
        raise PermanentTaskError(
            "The addition result exceeds the supported numeric range"
        ) from exc

    if isinstance(result, float) and not math.isfinite(result):
        raise PermanentTaskError(
            "The addition result must be a finite number"
        )

    return {"result": result}


TASK_REGISTRY: dict[str, TaskHandler] = {
    "demo.echo": echo_task,
    "demo.add": add_task,
    "demo.slow": slow_task,
}


def execute_task(
    task_name: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Validate and execute a registered task."""
    if not isinstance(task_name, str) or not task_name.strip():
        raise PermanentTaskError("Task name must be a non-empty string")

    handler = TASK_REGISTRY.get(task_name)

    if handler is None:
        raise PermanentTaskError(f"Unknown task: {task_name}")

    if not isinstance(payload, dict):
        raise PermanentTaskError("Task payload must be a dictionary")

    _validate_json_value(payload, "Task payload")

    result = handler(payload)

    if not isinstance(result, dict):
        raise PermanentTaskError(
            "Task handler must return a dictionary"
        )

    _validate_json_value(result, "Task result")

    return result
