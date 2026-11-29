# SafePilot ADAS Dashboard

Your real-time ADAS pipeline (YOLOv8 + ByteTrack, MiDaS depth, Hough lanes, TTC risk, BEV, point cloud)
turned into an interactive web dashboard. No more `python main.py video.mp4` – start the server once and
control everything from the browser.

## Run

    # Windows:  double-click run.bat      Linux/macOS:  ./run.sh
    # or manually
    pip install -r requirements.txt
    python app.py                 # -> http://localhost:5000
    python app.py --host 0.0.0.0 --port 8000      # reachable from other devices on your network
    python app.py --source 0                       # start on server webcam
    python app.py --source path/to/video.mp4

The first run downloads the MiDaS depth model (~80 MB, needs internet once). If it can't be downloaded the
dashboard keeps working using a geometric (flat-road) distance estimate and shows a notice.
Uses your GPU automatically if CUDA PyTorch is installed.

## What's in the dashboard
* **Live annotated video** (MJPEG) – click any object to lock onto it; hover for details; double-click = fullscreen
* **Player** – play/pause, frame step, restart, seek bar, 0.25x–2x speed, snapshot, **record annotated video**
* **Sources** – sample/uploaded videos, drag-and-drop upload, **your browser webcam**, server webcam, RTSP/HTTP stream
* **Threat level** gauge, KPIs (objects, nearest distance, min TTC, unique objects), lane-keeping widget
* **Interactive bird's-eye view** (zoomable range, danger zones, click to select), live depth map, 3-D point cloud
* **Live charts** – FPS/latency, risk over time, nearest distance & TTC, class distribution
* **Sortable/filterable object table** with per-object distance history
* **Event log** (collision warnings, lane departures) + CSV export of events and per-frame telemetry
* **Controls drawer** – every overlay layer, confidence/IoU, class filter, depth/lane/segmentation modules,
  collision thresholds, processing size, stream quality, presets (Performance / Balanced / Quality)
* Audible critical alerts (M), keyboard shortcuts (press `?`)

## Project layout
    app.py            Flask server (video stream, SSE telemetry, REST API)
    adas_core.py      your pipeline refactored into a headless engine
    templates/ static/  dashboard UI (no build step, Chart.js bundled -> works offline)
    samples/          put demo videos here;   uploads/  and  recordings/  are created automatically
    yolov8n.pt        detector weights (swap for yolov8s/m.pt in adas_core.ADASEngine for more accuracy)

## Changes vs. the original script
* Video keeps its aspect ratio (the original stretched everything to 1280x720)
* TTC is computed in real seconds from a smoothed closing speed (the original divided by metres-per-*frame*)
* Frames are dropped to stay in real time on slow machines (toggle "Real-time sync")
* Distances fall back to a geometric estimate when MiDaS is off or unavailable

## Tips
* CPU-only and laggy? Controls -> **Performance** preset (smaller frames, depth every 4th frame).
* Browser webcam needs `http://localhost` or HTTPS (browser security rule).
* Distances are monocular estimates, not metric ground truth – for demonstration/research, not for real vehicles.
