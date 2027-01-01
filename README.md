# My Expense Report

A self-hosted web app for tracking and analyzing personal expenses. Single Go binary with an embedded Vue frontend; data is stored as JSON files.

## Features

- Import transactions from CSV, add them manually, or sync nightly via [Plaid](https://plaid.com) (requires your own Plaid credentials)
- Categorize with category rules or manual assignment
- Dashboard charts plus monthly and yearly reports

## Docker

```
docker run -d --name expense-report -p 3000:3000 -v expense-data:/data -e TZ=America/New_York joshtxdev/my-expense-report
```

The Plaid sync runs at 2am in the `TZ` time zone (UTC if unset).

## Binaries

Download from the [releases page](https://github.com/Josh-TX/my-expense-report/releases), then open http://localhost:3000.

```
my-expense-report [-p|--port <port>] [-d|--data-dir <path>]
```

| Flag | Env var | Default | Description |
|---|---|---|---|
| `-p`, `--port` | `EXPENSE_REPORT_PORT` | `3000` | port to listen on |
| `-d`, `--data-dir` | `EXPENSE_REPORT_DATA_DIR` | `<user config dir>/my-expense-report` | data folder (created if missing) |
| `-v`, `--version` | | | print version and exit |

## Security

The app has no authentication, and the data folder holds your transactions and Plaid secrets. Don't expose it to the internet; run it only on a network you trust.

## Building

Requires Go 1.27+ and Node 22+.

```
make build      # builds the frontend, then the binary (bin/my-expense-report)
```

For development, run `go run .` in `backend/` with `--port 8080`, and `npm run dev` in `frontend/`.
