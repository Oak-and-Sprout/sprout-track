# ---------------------------------------------------
# Builder: compilers, dev dependencies and caches stay in this stage
# ---------------------------------------------------
FROM node:22-alpine AS builder

# Build arguments
ARG ENABLE_NOTIFICATIONS=true
ARG DATABASE_PROVIDER=sqlite

# - openssl: lets Prisma detect which schema engine to download
# - python3 make g++: build tools for better-sqlite3 native module
RUN apk add --no-cache openssl python3 make g++

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./

# Copy prisma files first
COPY prisma ./prisma/
COPY prisma.config.ts ./

# Copy the prisma-provider script (needed before prisma generate)
COPY scripts/prisma-provider.js ./scripts/

# Install dependencies
RUN npm ci

# Disable Next.js telemetry
ENV NEXT_TELEMETRY_DISABLED=1

# Configure Prisma for the target database provider and generate clients
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}
RUN npm run prisma:generate && \
    npm run prisma:generate:log

# Copy application files
COPY . .

# Conditionally set up notification files and directories if ENABLE_NOTIFICATIONS is true
RUN if [ "$ENABLE_NOTIFICATIONS" = "true" ]; then \
      echo "Notification features enabled - setting up notification infrastructure..." && \
      mkdir -p /app/logs && \
      chmod 755 /app/logs && \
      echo "Notification logs directory created" && \
      # Fix line endings and permissions on cron script for Alpine
      sed -i 's/\r$//' /app/scripts/run-notification-cron.sh && \
      chmod +x /app/scripts/run-notification-cron.sh && \
      echo "Notification cron script prepared"; \
    else \
      echo "Notification features disabled - skipping notification setup"; \
    fi

# Create env directory and base .env file (ENC_HASH and JWT_SECRET are generated at container startup)
# DATABASE_URL is set at runtime via environment variables; SQLite file paths are
# only baked in for sqlite builds so a stale env volume can't clobber a
# PostgreSQL deployment (issue #171)
RUN mkdir -p /app/env && \
    echo "Creating base .env file..." && \
    echo "# Environment variables for Docker container" > /app/env/.env && \
    echo "DATABASE_PROVIDER=\"${DATABASE_PROVIDER}\"" >> /app/env/.env && \
    echo "ENABLE_LOG=\"false\"" >> /app/env/.env && \
    if [ "$DATABASE_PROVIDER" = "sqlite" ]; then \
      echo "DATABASE_URL=\"file:/db/baby-tracker.db\"" >> /app/env/.env && \
      echo "LOG_DATABASE_URL=\"file:/db/baby-tracker-logs.db\"" >> /app/env/.env; \
    fi && \
    echo "NODE_ENV=production" >> /app/env/.env && \
    echo "PORT=3000" >> /app/env/.env && \
    echo "TZ=UTC" >> /app/env/.env && \
    echo "AUTH_LIFE=86400" >> /app/env/.env && \
    echo "REFRESH_TOKEN_LIFE=604800" >> /app/env/.env && \
    echo "IDLE_TIME=604800" >> /app/env/.env && \
    echo "APP_VERSION=1.6.9" >> /app/env/.env && \
    echo "COOKIE_SECURE=false" >> /app/env/.env && \
    echo "ENABLE_NOTIFICATIONS=true" >> /app/env/.env && \
    echo "Base .env file created (ENC_HASH and JWT_SECRET are generated at startup)" && \
    # Create symlink so Next.js can find the env file at build time and runtime
    ln -sf /app/env/.env /app/.env

# Build-time placeholder database URLs (also the runtime SQLite defaults, so
# keep them in sync with the runner stage).
# docker-startup.sh treats these exact values as placeholders, so runtime env
# and the persisted env file always win over them.
ENV DATABASE_URL="file:/db/baby-tracker.db"
ENV LOG_DATABASE_URL="file:/db/baby-tracker-logs.db"

# Build the application
RUN npm run build

# Drop everything the running container doesn't need: dev dependencies, the
# Next.js build cache, the SWC compiler, the glibc binaries npm installs next to
# the musl ones (package-lock.json has no libc field for it to filter on), README
# images, source maps (except Prisma's, which keeps startup errors readable), the
# SQLite sources, and Prisma engines for databases the app doesn't support.
# Keep @img/sharp-wasm32: sharp falls back to it on x64 CPUs without x86-64-v2.
RUN npm prune --omit=dev && \
    rm -rf .next/cache public/readme \
      node_modules/@next/swc-* \
      node_modules/@img/sharp-linux-* \
      node_modules/@img/sharp-libvips-linux-* && \
    find node_modules .next -type f -name '*.map' \
      ! -path '*/@prisma/client/runtime/client.js.map' -delete && \
    find node_modules -type d -path '*/better-sqlite3/deps' -prune -exec rm -rf {} + && \
    find node_modules/@prisma/client/runtime -type f \
      \( -name '*mysql*' -o -name '*sqlserver*' -o -name '*cockroachdb*' \) -delete

# .next/node_modules links to every package the server loads at runtime. A broken
# link means the prune removed one of them, so fail here instead of on a request.
RUN broken=$(find -L .next/node_modules -type l -maxdepth 2) && \
    if [ -n "$broken" ]; then echo "Missing runtime packages:" $broken && exit 1; fi

# ---------------------------------------------------
# Runner: the published image
# ---------------------------------------------------
FROM node:22-alpine

# Build arguments (ARGs don't carry over between stages)
ARG ENABLE_NOTIFICATIONS=true
ARG DATABASE_PROVIDER=sqlite

# Install system packages:
# - tzdata: timezone support
# - openssl: ENC_HASH generation
# - dcron: notification cron jobs
# - curl: healthcheck
# - postgresql-client: pg_isready for PostgreSQL healthchecks
RUN apk add --no-cache tzdata openssl dcron curl postgresql-client

WORKDIR /app

# Prisma CLI, tsx, scripts and prisma/ are all used by docker-startup.sh, which
# regenerates the clients for the runtime DATABASE_PROVIDER on every start
COPY --from=builder /app ./

# Set environment variables
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}
ENV DATABASE_URL="file:/db/baby-tracker.db"
ENV LOG_DATABASE_URL="file:/db/baby-tracker-logs.db"
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV PORT=3000
ENV TZ=UTC

# Set notification environment variable from build arg
ENV ENABLE_NOTIFICATIONS=${ENABLE_NOTIFICATIONS}

# Create volume mount points
VOLUME /db
VOLUME /app/env
VOLUME /app/Files

# Copy startup script that runs migrations and starts the app
COPY docker-startup.sh /usr/local/bin/docker-startup.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-startup.sh && \
    chmod +x /usr/local/bin/docker-startup.sh && \
    ls -la /usr/local/bin/docker-startup.sh && \
    echo "Startup script copied and made executable"

# Set entrypoint to run migrations before starting the app
ENTRYPOINT ["/usr/local/bin/docker-startup.sh"]

# Start the application
CMD ["npm", "start"]

# Expose the port
EXPOSE 3000
