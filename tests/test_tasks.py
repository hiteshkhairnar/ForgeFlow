
import math

import pytest

from app.workers.tasks import (
    TASK_REGISTRY,
    PermanentTaskError,
    execute_task,
)


def test_slow_task_rejects_extremely_large_integer_duration():
    with pytest.raises(PermanentTaskError, match="finite number"):
        execute_task("demo.slow", {"duration": 10**1000})


def test_add_task_accepts_extremely_large_integer_operands():
    large_number = 10**1000

    result = execute_task(
        "demo.add",
        {"a": large_number, "b": large_number},
    )

    assert result["result"] == large_number * 2


def test_add_task_rejects_floating_point_overflow():
    with pytest.raises(PermanentTaskError, match="finite number"):
        execute_task("demo.add", {"a": 1e308, "b": 1e308})


@pytest.mark.parametrize(
    ("a", "b", "expected"),
    [
        (10, 20, 30),
        (1.5, 2.5, 4.0),
        (-10, 5, -5),
        (0, 0, 0),
    ],
)
def test_add_task_handles_valid_numeric_inputs(a, b, expected):
    result = execute_task("demo.add", {"a": a, "b": b})

    assert result["result"] == expected


def test_echo_task_returns_nested_payload():
    payload = {
        "message": "hello",
        "metadata": {
            "source": "test",
            "tags": ["backend", "worker"],
        },
    }

    result = execute_task("demo.echo", payload)

    assert result == {"echo": payload}


@pytest.mark.parametrize(
    "task_name",
    [
        "",
        " ",
        "\t",
    ],
)
def test_execute_task_rejects_blank_task_names(task_name):
    with pytest.raises(PermanentTaskError, match="Task name"):
        execute_task(task_name, {})


def test_execute_task_rejects_unknown_task():
    with pytest.raises(PermanentTaskError, match="Unknown task"):
        execute_task("demo.unknown", {})


@pytest.mark.parametrize(
    "payload",
    [
        None,
        [],
        "invalid",
        123,
    ],
)
def test_execute_task_rejects_non_dictionary_payload(payload):
    with pytest.raises(PermanentTaskError, match="dictionary"):
        execute_task("demo.echo", payload)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        (True, 1),
        (False, 2),
        (math.nan, 1),
        (math.inf, 1),
        (-math.inf, 1),
        (1, "2"),
        (None, 1),
    ],
)
def test_add_task_rejects_invalid_numeric_operands(a, b):
    with pytest.raises(PermanentTaskError):
        execute_task("demo.add", {"a": a, "b": b})


@pytest.mark.parametrize(
    "duration",
    [
        -1,
        301,
        math.nan,
        math.inf,
        -math.inf,
        True,
        "1",
    ],
)
def test_slow_task_rejects_invalid_duration(duration):
    with pytest.raises(PermanentTaskError):
        execute_task("demo.slow", {"duration": duration})


def test_slow_task_accepts_zero_duration():
    result = execute_task("demo.slow", {"duration": 0})

    assert result == {"completed_after_seconds": 0}


def test_execute_task_rejects_invalid_json_payload():
    payload = {"invalid": object()}

    with pytest.raises(PermanentTaskError, match="valid JSON"):
        execute_task("demo.echo", payload)

@pytest.mark.parametrize(
    "payload",
    [
        {"items": (1, 2, 3)},
        {1: "integer key"},
    ],
)
def test_execute_task_rejects_non_strict_json_payload(payload):
    with pytest.raises(PermanentTaskError, match="valid JSON"):
        execute_task("demo.echo", payload)

def test_execute_task_rejects_circular_json_payload():
    payload = {}
    payload["self"] = payload

    with pytest.raises(PermanentTaskError, match="valid JSON"):
        execute_task("demo.echo", payload)


def test_execute_task_accepts_shared_non_circular_json_values():
    shared_value = {"items": [1, 2, 3]}
    payload = {
        "first": shared_value,
        "second": shared_value,
    }

    result = execute_task("demo.echo", payload)

    assert result == {"echo": payload}

def test_execute_task_rejects_non_dictionary_handler_result(monkeypatch):
    monkeypatch.setitem(
        TASK_REGISTRY,
        "test.invalid_result",
        lambda payload: [1, 2, 3],
    )

    with pytest.raises(PermanentTaskError, match="must return a dictionary"):
        execute_task("test.invalid_result", {})


@pytest.mark.parametrize(
    "result",
    [
        {"items": (1, 2, 3)},
        {1: "integer key"},
    ],
)
def test_execute_task_rejects_non_strict_json_handler_result(
    monkeypatch,
    result,
):
    monkeypatch.setitem(
        TASK_REGISTRY,
        "test.invalid_result",
        lambda payload: result,
    )

    with pytest.raises(PermanentTaskError, match="valid JSON"):
        execute_task("test.invalid_result", {})