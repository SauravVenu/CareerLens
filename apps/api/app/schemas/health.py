from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Response schema for the service health check endpoint."""

    status: str
    service: str
    version: str
    environment: str
