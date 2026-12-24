FROM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web ./
RUN npx vite build && npm run check:dist

FROM python:3.14.11-slim@sha256:6d1ef73b35eb9aa9e2e268517bc82e2e8ec7a74dbac397b46c70b020331084d0
ENV PYTHONDONTWRITEBYTECODE=1
# Same folders as in the repository: the app finds apps/web/dist relative to its own files.
WORKDIR /app/services/api
COPY services/api/requirements.lock ./
RUN pip install --no-cache-dir -r requirements.lock
COPY services/api/alembic.ini ./
COPY services/api/migrations migrations
COPY services/api/routewise_api routewise_api
COPY --from=web /web/dist /app/apps/web/dist
USER 10001
# One process only: the planning queue and the one-password-check-at-a-time limit live inside it.
CMD ["uvicorn", "--factory", "routewise_api.main:get_app", "--host", "0.0.0.0", "--port", "8000"]
