from typing import Any

from pydantic import BaseModel


class HTTPErrorResponse(BaseModel):
    detail: Any