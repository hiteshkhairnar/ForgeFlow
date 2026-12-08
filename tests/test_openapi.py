
from app.main import app


def test_openapi_contains_all_expected_routes():
    schema = app.openapi()

    expected_routes = {
        "/",
        "/health",
        "/health/database",
        "/api/v1/jobs",
        "/api/v1/jobs/metrics",
        "/api/v1/jobs/dead-letter",
        "/api/v1/jobs/{job_id}",
        "/api/v1/jobs/{job_id}/cancel",
        "/api/v1/jobs/{job_id}/retry",
        "/api/v1/jobs/{job_id}/attempts",
        "/api/v1/workers",
        "/api/v1/workers/{worker_id}",
        "/api/v1/history",
        "/api/v1/queues",
        "/api/v1/queues/{queue_name}",
        "/api/v1/queues/{queue_name}/jobs",
        "/api/v1/queues/{queue_name}/pause",
        "/api/v1/queues/{queue_name}/resume",
    }

    assert expected_routes.issubset(schema["paths"])


def test_health_endpoints_document_success_response_models():
    schema = app.openapi()

    expected_models = {
        "/": "RootResponse",
        "/health": "HealthResponse",
        "/health/database": "DatabaseHealthResponse",
    }

    for path, model_name in expected_models.items():
        response_schema = (
            schema["paths"][path]["get"]["responses"]["200"]
            ["content"]["application/json"]["schema"]
        )

        assert response_schema["$ref"] == (
            f"#/components/schemas/{model_name}"
        )


def test_database_health_documents_service_unavailable_response():
    schema = app.openapi()

    responses = schema["paths"]["/health/database"]["get"]["responses"]

    assert "200" in responses
    assert "503" in responses
    assert responses["503"]["description"] == (
        "Database connection unavailable"
    )


def test_job_creation_documents_conflict_response():
    schema = app.openapi()

    responses = schema["paths"]["/api/v1/jobs"]["post"]["responses"]

    assert "201" in responses
    assert "409" in responses


def test_resource_endpoints_document_not_found_responses():
    schema = app.openapi()

    endpoints = [
        ("/api/v1/jobs/{job_id}", "get"),
        ("/api/v1/jobs/{job_id}/attempts", "get"),
        ("/api/v1/jobs/{job_id}/cancel", "post"),
        ("/api/v1/jobs/{job_id}/retry", "post"),
        ("/api/v1/workers/{worker_id}", "get"),
        ("/api/v1/queues/{queue_name}", "get"),
        ("/api/v1/queues/{queue_name}/jobs", "get"),
    ]

    for path, method in endpoints:
        responses = schema["paths"][path][method]["responses"]
        assert "404" in responses


def test_history_response_documents_uuid_identifiers():
    schema = app.openapi()

    history_item = schema["components"]["schemas"][
        "ExecutionHistoryItem"
    ]

    assert history_item["properties"]["id"]["format"] == "uuid"
    assert history_item["properties"]["job_id"]["format"] == "uuid"


def test_job_creation_documents_validation_constraints():
    schema = app.openapi()

    job_create = schema["components"]["schemas"]["JobCreate"]
    properties = job_create["properties"]

    assert properties["task_name"]["minLength"] == 1
    assert properties["task_name"]["maxLength"] == 150
    assert properties["priority"]["minimum"] == 1
    assert properties["priority"]["maximum"] == 10
    assert properties["max_attempts"]["minimum"] == 1
    assert properties["max_attempts"]["maximum"] == 20
    assert set(job_create["required"]) == {"task_name", "payload"}
