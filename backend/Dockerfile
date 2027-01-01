# Stage 1 - build frontend
FROM --platform=$BUILDPLATFORM node:22 AS frontend-build

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/. .
RUN npm run build

# Stage 2 - build go binary (cross-compiled on the build platform)
FROM --platform=$BUILDPLATFORM golang:1.27 AS go-build

WORKDIR /app
COPY backend/go.mod backend/go.sum ./backend/
RUN cd backend && go mod download
COPY backend ./backend
COPY --from=frontend-build /app/backend/internal/webui/dist ./backend/internal/webui/dist

ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
WORKDIR /app/backend
RUN test -f internal/webui/dist/index.html && CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -tags embed_frontend \
    -trimpath -ldflags="-s -w -X main.version=$VERSION" -o /my-expense-report .
RUN mkdir /data

# Stage 3 - minimal runtime image (tzdata so the TZ env var works)
FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata

COPY --from=go-build /my-expense-report /my-expense-report
COPY --from=go-build /data /data

VOLUME /data
EXPOSE 3000

ENTRYPOINT ["/my-expense-report", "-d", "/data"]
