# Sustainabytes

Sustainabytes is a lightweight medical-waste pickup dashboard for clinic and facility operations. It runs locally with Python 3 and uses a CSV file for durable request storage, so no database server or third-party packages are needed.

## Run locally

1. Install Python 3.
2. Double-click `run.bat`, or run `python venv\app.py` from this folder.
3. Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

The app listens on your computer only. To use a different local port, set the `PORT` environment variable before starting it.

## What it does

- Schedule a pickup with a facility, waste stream, estimated weight, address, and local date/time.
- Optionally attach your device's GPS coordinates; location access is requested only when you choose it.
- Track pickup, logged, last-updated, and collection timestamps in the dispatch queue.
- Edit pickup details, mark requests collected or reopen them, and permanently delete records with a confirmation prompt.
- Review live totals, facility counts, material-stream weights, and the saved request queue.
- Search and filter the queue by status and upcoming pickup date, export visible requests to CSV, and print the dashboard.
- Keep requests in the workspace CSV; if the local API is unavailable, the browser provides a separate local-storage fallback.

## Data and privacy

Workspace requests are stored in `venv/data/waste_logs.csv`. The server upgrades earlier CSV formats when it starts and writes updates atomically. The browser-only fallback is stored in this browser profile and does not automatically sync back to the server. GPS coordinates are saved only after you explicitly request your location.

This project is a local demonstration app, not a hosted or multi-user production service. Do not enter real patient information or regulated data.
