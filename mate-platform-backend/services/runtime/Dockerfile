FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY docs /app/docs
COPY mate-platform-backend /app/mate-platform-backend

WORKDIR /app/mate-platform-backend
RUN pip install --no-cache-dir --default-timeout=30 --retries=2 .

EXPOSE 8080
CMD ["python", "services/runtime/runtime_server.py"]
