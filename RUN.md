# SafePilot — Run Guide

Three processes make up the full stack:

| Process | Command | Port | Purpose |
| --- | --- | --- | --- |
| Web app (Vite) | `npm run dev` | 5173 | React dashboard |
| Realtime backend | `npm run mock-server` | 3001 | Socket.IO + MQTT bridge (sensor data, alerts, ignition, remote control) |
| ADAS engine (Flask) | `adas-dashboard/run.bat` or `python adas-dashboard/app.py` | 5000 | YOLOv8 perception service, proxied by Vite at `/adas-api` |

## 1. Prerequisites

- Node.js 18+ (tested on 24)
- Python 3.10–3.12 with `pip` (Torch wheels may not exist for the very newest Python yet)
- An Appwrite Cloud project (database + collections already referenced in `.env`)
- A HiveMQ Cloud broker (or any MQTT 3.1.1 broker with TLS)
- Optional hardware: ESP8266 vehicle controller (WebSocket on port 81), ESP32 camera stream

## 2. Environment

The project reads configuration from `.env` in the project root. Required groups:

```ini
# Appwrite
VITE_APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1
VITE_APPWRITE_PROJECT_ID=...
VITE_APPWRITE_PROJECT_NAME=...
VITE_APPWRITE_API_KEY=...            # only used by the setup/seed scripts
VITE_APPWRITE_DB_ID=...
VITE_APPWRITE_COL_* = ...            # collection IDs (already present in the repo .env)

# HiveMQ (MQTT over TLS = 8883, WebSocket over TLS = 8884)
VITE_HIVEMQ_HOST=...
VITE_HIVEMQ_PORT=8883
VITE_HIVEMQ_WS_PORT=8884
VITE_HIVEMQ_USERNAME=...
VITE_HIVEMQ_PASSWORD=...

# Topics and vehicle tuning
VITE_MQTT_STATUS_TOPIC=...
VITE_MQTT_COMMAND_TOPIC=...
VITE_MAX_SPEED=20
VITE_ACCELERATION_RATE=...
VITE_SOCKET_URL=http://localhost:3001
```

`VITE_*` values are compiled into the browser bundle — use broker credentials scoped to this project only.

## 3. Install

```bash
npm install          # frontend + Node backend (already installed in this repo)
```

First-time database bootstrap (optional, only if your Appwrite project is empty):

```bash
npm run appwrite-setup
npm run appwrite-insert-data
```

## 4. Run the stack

Use three terminals.

**Terminal A — web app**

```bash
npm run dev
```

Open http://localhost:5173.

**Terminal B — realtime backend**

```bash
npm run mock-server
```

Feeds `sensor_data`, `new_alert`, `auth_event`, `ignition_status`, `remote_control` and `emergency_event` over Socket.IO and bridges MQTT to/from HiveMQ. Optional synthetic publisher: `npm run mqtt-test-server`.

**Terminal C — ADAS perception engine**

Windows (creates the venv and installs requirements on first run):

```bat
cd adas-dashboard
run.bat
```

macOS / Linux:

```bash
cd adas-dashboard
./run.sh
```

Manual equivalent:

```bash
cd adas-dashboard
python -m venv .venv
.venv\Scripts\activate        # Windows
source .venv/bin/activate     # macOS / Linux
pip install -r requirements.txt
python app.py                 # add --port 5000 --source samples/test.mp4 if needed
```

Notes:

- The first start downloads the YOLOv8n weights (~6 MB) automatically; the optional MiDaS depth model downloads on first use, so the first minute can be slow.
- The engine opens `samples/test.mp4` by default. Pass `--source <path|index|rtsp-url>` to change it.
- Standalone dashboard: http://localhost:5000 (useful for debugging).

## 5. ADAS inside the main app

Vite proxies `/adas-api` → `http://127.0.0.1:5000` (see `vite.config.js`), so the browser stays on one origin and MJPEG, SSE, uploads and downloads all work without CORS setup. The React page itself lives at `/adas`.

- Sign in as **admin** or **owner**.
- Top navigation → **ADAS Perception** icon (route `/adas`).
- If the panel says "ADAS service not reachable", start Terminal C and press **Retry**. Health check: http://127.0.0.1:5000/api/health.

Drivers and regular users cannot access the page (route is guarded by `ProtectedRoute allowedRoles={["admin","owner"]}`).

## 6. Cockpit (Overview page)

For admin/owner accounts the Overview page is a single-screen cockpit — the camera and the car controls sit together, with ADAS telemetry in the left and right rails. Driver and user accounts are redirected to the **Telemetry** page, which holds the sensor metrics, driver state, shortcuts and alert feed.

- **Camera** — type the camera IP (or full stream URL, e.g. `http://192.168.233.18/stream`) in the field above the video and press **Apply**. The URL is stored in the browser.
- **ADAS on the camera feed** — applying the camera URL also pushes it to the ADAS engine (`/api/source`). The raw camera frame is replaced by the annotated ADAS stream and the side rails fill with live perception data (threat level, risk counts, nearest object, min TTC, lane, depth, FPS/latency, last event). "ADAS not running on this feed" appears if the engine is down or cannot open the stream.
- **Car link IP** — peer-to-peer WebSocket to the ESP8266 at `ws://<ip>:81`. Enter the IP and press **Link**; the link reconnects automatically.
- **Drive** — **Forward**, **Stop** and **Back** send the same `{"type":"drive","direction":…,"speed":…}` messages as the Direct Control page. **Stop** also re-centers the steering.
- **Steer** — hold **Left** or **Right** to steer (`{"type":"steer","direction":…}`), release to re-center; **Center** does it explicitly.
- **Speed** — 0–20 km/h in 0.5 km/h steps; the set speed is pushed live while driving. The right rail also shows the speed reported by the car.

The cockpit sends a stop command on unmount or socket close. The ADAS panel's **Camera** tab shows the same stream and can restart perception on it with **Run ADAS**.

## 7. Roles

Roles come from Appwrite user labels (`admin`, `owner`, `driver`, `user`) or the `role` preference on the user. Assign them in the Appwrite console before testing restricted pages.

## 8. Build and lint

```bash
npm run lint         # ESLint over the repo
npm run build        # production bundle in dist/
npm run preview      # serve dist/ (the /adas proxy is configured for preview too)
```

## 9. Troubleshooting

- **ADAS offline in the app** — Flask not running, or port 5000 busy. Check `http://127.0.0.1:5000/api/health`; restart with `--port 5001` only if you also update the proxy target in `vite.config.js`.
- **Video area black but telemetry updates** — MJPEG stream blocked; reload the page and confirm `/adas-api/video_feed` loads directly while the dev server is running.
- **Socket status Offline** — `npm run mock-server` not running or `VITE_SOCKET_URL` wrong.
- **MQTT connection refused** — use TLS port `8883` for MQTT (`mqtts://`) and `8884` for the browser WebSocket; verify host/user/password in the HiveMQ console.
- **Camera blank in the cockpit** — ESP8266/ESP32 streams are plain HTTP; a dashboard served over HTTPS blocks the mixed content. Run locally over HTTP, or expose the camera through HTTPS. Also confirm the IP in the field above the video, then press **Apply**.
- **Direct control page** — enter the ESP8266 IP on the same LAN; it must expose a WebSocket server on port 81. The cockpit sends a stop command if the link drops.
- **Torch install issues (Windows)** — use Python 3.10–3.12 64-bit; a CUDA-enabled Torch is optional, CPU works at lower FPS.
- **Large uploads** — the ADAS service accepts files up to 1 GB and stores them in `adas-dashboard/uploads/` (gitignored).

Runtime artifacts (`adas-dashboard/.venv`, `__pycache__`, `uploads/`, `recordings/`, `*.pt`) are gitignored.