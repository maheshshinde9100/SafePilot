"""
ADAS Dashboard  -  Flask server
Run:  python app.py            ->  http://localhost:5000
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
import threading
import time
from collections import deque
from datetime import datetime

import cv2
import numpy as np
from flask import Flask, Response, jsonify, render_template, request, send_file, send_from_directory
from werkzeug.utils import secure_filename

from adas_core import ADASEngine, DEVICE_NAME, USE_GPU

BASE = os.path.dirname(os.path.abspath(__file__))
SAMPLES = os.path.join(BASE, "samples")
UPLOADS = os.path.join(BASE, "uploads")
RECORDS = os.path.join(BASE, "recordings")
for d in (SAMPLES, UPLOADS, RECORDS):
    os.makedirs(d, exist_ok=True)

ALLOWED = {".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024 * 1024   # 1 GB uploads


def placeholder_jpeg(text="SELECT A VIDEO SOURCE", title=True):
    img = np.full((540, 960, 3), (22, 17, 12), np.uint8)
    if title:
        cv2.putText(img, "ADAS PERCEPTION", (270, 240), cv2.FONT_HERSHEY_DUPLEX, 1.4, (255, 220, 0), 2, cv2.LINE_AA)
    (tw, _), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, .7, 1)
    cv2.putText(img, text, ((960 - tw) // 2, 300 if title else 275), cv2.FONT_HERSHEY_SIMPLEX, .7, (200, 200, 200), 1, cv2.LINE_AA)
    return cv2.imencode(".jpg", img)[1].tobytes()


# ──────────────────────────────────────────────────────────────────────────────
class Session:
    def __init__(self):
        self.engine = ADASEngine()
        self.cond = threading.Condition()
        self.lock = threading.RLock()
        self.cap = None
        self.source = {"type": "none", "name": "—"}
        self.paused = False
        self.ended = False
        self.step_once = False
        self.src_fps = 25.0
        self.total_frames = 0
        self.pos_frame = 0
        self.jpeg = placeholder_jpeg()
        self.frame_seq = 0
        self.tel = None
        self.events = deque(maxlen=500)
        self.event_id = 0
        self.history = deque(maxlen=20000)
        self.sess_start = time.time()
        self._last_risk = {}            # track id -> last risk level
        self._last_event = {}           # (track id, level) -> time of last event
        self._last_lane = "CENTERED"
        self._anchor = None             # (wall, video) for realtime sync
        self.recording = None           # dict(writer, path, size)
        self.stop = False
        self.last_browser_frame = 0.0
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    # ---- events -----------------------------------------------------------------
    def add_event(self, level, msg, t_video=None):
        with self.lock:
            self.event_id += 1
            self.events.append({"id": self.event_id, "time": datetime.now().strftime("%H:%M:%S"),
                                "t_video": t_video, "level": level, "msg": msg})

    def _derive_events(self, tel):
        now = time.time()
        for o in tel["objects"]:
            if o["risk"] in ("CRITICAL", "WARNING"):
                key = (o["id"], o["risk"])
                if now - self._last_event.get(key, 0) > 6.0 and self._last_risk.get(o["id"]) != o["risk"]:
                    ttc = f", TTC {o['ttc']}s" if o["ttc"] else ""
                    self.add_event(o["risk"], f"{o['cls']} #{o['id']} at {o['dist']} m{ttc}", tel["t_video"])
                    self._last_event[key] = now
            self._last_risk[o["id"]] = o["risk"]
        lane = tel["lane"]["state"]
        if lane != self._last_lane:
            self.add_event("LANE" if "DEP" in lane else "INFO", f"Lane status: {lane}", tel["t_video"])
            self._last_lane = lane

    # ---- source handling --------------------------------------------------------
    def open_source(self, kind, value=None, name=None):
        with self.lock:
            self._close_cap()
            self.engine.reset()
            self._last_risk.clear(); self._last_event.clear()
            self.ended = False
            self.paused = False
            self._anchor = None
            if kind == "browser":
                self.source = {"type": "browser", "name": "Browser camera"}
                self.src_fps, self.total_frames, self.pos_frame = 30.0, 0, 0
                self.add_event("INFO", "Source: browser camera")
                return True, "ok"
            if kind == "camera":
                cap = cv2.VideoCapture(int(value))
                label = f"Camera {value}"
            else:
                cap = cv2.VideoCapture(value)
                label = name or os.path.basename(str(value))
            if not cap.isOpened():
                self.source = {"type": "none", "name": "—"}
                return False, f"Cannot open source: {value}"
            self.cap = cap
            self.src_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
            if self.src_fps > 120 or self.src_fps < 1:
                self.src_fps = 25.0
            self.total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if kind == "file" else 0
            self.pos_frame = 0
            self.source = {"type": kind, "name": label,
                           "width": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
                           "height": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
                           "fps": round(self.src_fps, 1), "frames": self.total_frames,
                           "seekable": kind == "file"}
            self.add_event("INFO", f"Source: {label}")
            return True, "ok"

    def _close_cap(self):
        if self.cap is not None:
            self.cap.release()
            self.cap = None

    def seek(self, frac):
        with self.lock:
            if self.cap is not None and self.total_frames > 0:
                n = int(np.clip(frac, 0, 1) * (self.total_frames - 1))
                self.cap.set(cv2.CAP_PROP_POS_FRAMES, n)
                self.pos_frame = n
                self._anchor = None
                self.ended = False
                self.engine.detector.reset()
                self.engine.risk.reset()
                self.step_once = True

    # ---- recording --------------------------------------------------------------
    def start_recording(self):
        with self.lock:
            if self.recording:
                return self.recording["name"]
            name = datetime.now().strftime("adas_%Y%m%d_%H%M%S.mp4")
            self.recording = {"name": name, "path": os.path.join(RECORDS, name), "writer": None, "size": None, "n": 0}
            self.add_event("INFO", f"Recording started: {name}")
            return name

    def stop_recording(self):
        with self.lock:
            r, self.recording = self.recording, None
            if r and r["writer"] is not None:
                r["writer"].release()
            if r:
                self.add_event("INFO", f"Recording saved: {r['name']} ({r['n']} frames)")
            return r["name"] if r else None

    def _record(self, canvas):
        r = self.recording
        if not r:
            return
        if r["writer"] is None:
            h, w = canvas.shape[:2]
            r["size"] = (w, h)
            r["writer"] = cv2.VideoWriter(r["path"], cv2.VideoWriter_fourcc(*"mp4v"),
                                          max(5.0, min(30.0, self.tel["fps"] if self.tel else 15.0)), (w, h))
        if (canvas.shape[1], canvas.shape[0]) != r["size"]:
            canvas = cv2.resize(canvas, r["size"])
        r["writer"].write(canvas)
        r["n"] += 1

    # ---- publish ----------------------------------------------------------------
    def publish(self, canvas, tel):
        q = self.engine.settings.jpeg_quality
        jpg = cv2.imencode(".jpg", canvas, [cv2.IMWRITE_JPEG_QUALITY, int(q)])[1].tobytes()
        self._derive_events(tel)
        self.tel = tel
        self.history.append((tel["ts"], tel["t_video"], tel["fps"], tel["latency_ms"], tel["obj_count"],
                             tel["risk_counts"]["CRITICAL"], tel["risk_counts"]["WARNING"],
                             tel["nearest_m"], tel["min_ttc"], tel["lane"]["state"]))
        self._record(canvas)
        with self.cond:
            self.jpeg = jpg
            self.frame_seq += 1
            self.cond.notify_all()

    def process_browser_frame(self, data: bytes):
        arr = np.frombuffer(data, np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None or self.source.get("type") != "browser":
            return False
        with self.lock:
            canvas, tel = self.engine.process(frame, time.time() - self.sess_start)
        tel["t_video"] = round(time.time() - self.sess_start, 2)
        self.publish(canvas, tel)
        return True

    # ---- main loop (files / cameras / rtsp) ------------------------------------
    def _loop(self):
        while not self.stop:
            cap = self.cap
            if cap is None or self.source["type"] == "browser":
                time.sleep(0.05)
                continue
            if (self.paused or self.ended) and not self.step_once:
                time.sleep(0.04)
                self._anchor = None
                continue
            s = self.engine.settings
            try:
                with self.lock:
                    if self.cap is not cap:
                        continue
                    ret, raw = cap.read()
                    if ret:
                        self.pos_frame = int(cap.get(cv2.CAP_PROP_POS_FRAMES)) if self.source["type"] == "file" else self.pos_frame + 1
                if not ret:
                    if self.source["type"] == "file":
                        if s.loop:
                            with self.lock:
                                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                                self.pos_frame = 0
                                self.engine.reset()
                                self._last_risk.clear()
                                self._anchor = None
                            continue
                        self.ended = True
                        self.add_event("INFO", "End of video")
                    else:
                        time.sleep(0.2)
                    continue

                if self.source["type"] == "file":
                    t_video = max(0, self.pos_frame - 1) / self.src_fps
                else:
                    t_video = time.time() - self.sess_start
                was_step = self.step_once
                self.step_once = False
                canvas, tel = self.engine.process(raw, t_video)
                tel["source"] = self.source
                self.publish(canvas, tel)

                # ---- real-time sync
                if self.source["type"] == "file" and s.realtime_sync and not was_step:
                    now = time.perf_counter()
                    if self._anchor is None:
                        self._anchor = (now, t_video)
                    target = self._anchor[1] + (now - self._anchor[0]) * s.speed
                    behind = target - t_video
                    if behind > 1.5 / self.src_fps:
                        skip = min(int(behind * self.src_fps), 60)
                        with self.lock:
                            for _ in range(skip):
                                if not cap.grab():
                                    break
                            self.pos_frame += skip
                    elif behind < -0.005:
                        time.sleep(min(-behind, 0.2))
                elif self.source["type"] == "file" and not s.realtime_sync:
                    pass
            except Exception as e:   # keep the loop alive
                import traceback
                traceback.print_exc()
                self.add_event("ERROR", f"{type(e).__name__}: {e}"[:160])
                time.sleep(0.3)


S: Session | None = None


def sess() -> Session:
    return S


# ──────────────────────────────────────────────────────────────────────────────
#  ROUTES
# ──────────────────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html", device=DEVICE_NAME)


@app.route("/video_feed")
def video_feed():
    s = sess()

    def gen():
        last = -1
        while True:
            with s.cond:
                s.cond.wait_for(lambda: s.frame_seq != last, timeout=2.0)
                jpg, last = s.jpeg, s.frame_seq
            yield b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + str(len(jpg)).encode() + b"\r\n\r\n" + jpg + b"\r\n"
    return Response(gen(), mimetype="multipart/x-mixed-replace; boundary=frame",
                    headers={"Cache-Control": "no-store"})


def state_payload(s: Session):
    return {
        "source": s.source, "paused": s.paused, "ended": s.ended,
        "progress": (s.pos_frame / s.total_frames) if s.total_frames else 0,
        "pos_frame": s.pos_frame, "total_frames": s.total_frames, "src_fps": s.src_fps,
        "recording": s.recording["name"] if s.recording else None,
        "selected": s.engine.selected, "settings": s.engine.settings.to_dict(),
        "device": DEVICE_NAME, "gpu": USE_GPU,
    }


@app.route("/api/stream")
def api_stream():
    s = sess()

    def gen():
        last_ev = s.event_id
        last_seq = -1
        yield "retry: 1500\n\n"
        while True:
            with s.cond:
                s.cond.wait_for(lambda: s.frame_seq != last_seq, timeout=1.0)
                last_seq = s.frame_seq
            tel = s.tel
            ev = [e for e in list(s.events) if e["id"] > last_ev]
            if ev:
                last_ev = ev[-1]["id"]
            payload = {"tel": tel, "state": state_payload(s), "events": ev}
            yield f"data: {json.dumps(payload)}\n\n"
            time.sleep(0.07)       # cap SSE at ~14 Hz
    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@app.route("/api/state")
def api_state():
    s = sess()
    p = state_payload(s)
    p["events"] = list(s.events)[-100:]
    return jsonify(p)


@app.route("/api/settings", methods=["POST"])
def api_settings():
    s = sess()
    s.engine.settings.update(request.get_json(force=True) or {})
    s._anchor = None
    return jsonify(s.engine.settings.to_dict())


@app.route("/api/control", methods=["POST"])
def api_control():
    s = sess()
    d = request.get_json(force=True) or {}
    a = d.get("action")
    if a == "toggle":
        s.paused = not s.paused
    elif a == "pause":
        s.paused = True
    elif a == "play":
        if s.ended and s.cap is not None:
            s.seek(0)
        s.paused, s.ended = False, False
    elif a == "restart":
        s.seek(0)
        s.engine.reset()
        s.paused = False
    elif a == "seek":
        s.seek(float(d.get("pos", 0)))
    elif a == "step":
        s.paused = True
        s.step_once = True
    elif a == "retry_depth":
        s.engine.retry_depth()
    s._anchor = None
    return jsonify(state_payload(s))


@app.route("/api/select", methods=["POST"])
def api_select():
    s = sess()
    v = (request.get_json(force=True) or {}).get("id")
    s.engine.selected = int(v) if v is not None else None
    if s.paused:
        s.step_once = False
    return jsonify({"selected": s.engine.selected})


@app.route("/api/samples")
def api_samples():
    def ls(folder, kind):
        out = []
        for f in sorted(os.listdir(folder)):
            if os.path.splitext(f)[1].lower() in ALLOWED:
                out.append({"name": f, "kind": kind, "size_mb": round(os.path.getsize(os.path.join(folder, f)) / 1e6, 1)})
        return out
    return jsonify({"samples": ls(SAMPLES, "samples"), "uploads": ls(UPLOADS, "uploads")})


@app.route("/api/source", methods=["POST"])
def api_source():
    s = sess()
    d = request.get_json(force=True) or {}
    t = d.get("type")
    if t in ("samples", "uploads"):
        folder = SAMPLES if t == "samples" else UPLOADS
        path = os.path.join(folder, secure_filename(d.get("name", "")))
        if not os.path.isfile(path):
            return jsonify({"ok": False, "error": "File not found"}), 404
        ok, msg = s.open_source("file", path, d.get("name"))
    elif t == "camera":
        ok, msg = s.open_source("camera", int(d.get("index", 0)))
    elif t == "rtsp":
        url = (d.get("url") or "").strip()
        if not url:
            return jsonify({"ok": False, "error": "Empty URL"}), 400
        ok, msg = s.open_source("rtsp", url, "Stream " + url[:40])
    elif t == "browser":
        ok, msg = s.open_source("browser")
    else:
        return jsonify({"ok": False, "error": "Unknown source type"}), 400
    return jsonify({"ok": ok, "error": None if ok else msg, "state": state_payload(s)}), (200 if ok else 400)


@app.route("/api/upload", methods=["POST"])
def api_upload():
    f = request.files.get("file")
    if not f or not f.filename:
        return jsonify({"ok": False, "error": "No file"}), 400
    ext = os.path.splitext(f.filename)[1].lower()
    if ext not in ALLOWED:
        return jsonify({"ok": False, "error": f"Unsupported type {ext}"}), 400
    name = secure_filename(f.filename)
    f.save(os.path.join(UPLOADS, name))
    ok, msg = sess().open_source("file", os.path.join(UPLOADS, name), name)
    return jsonify({"ok": ok, "error": None if ok else msg, "name": name})


@app.route("/api/frame", methods=["POST"])
def api_frame():
    ok = sess().process_browser_frame(request.get_data())
    return ("", 204) if ok else ("", 409)


@app.route("/api/depth.jpg")
def api_depth():
    j = sess().engine.depth_jpeg
    return Response(j or placeholder_jpeg("DEPTH OFF / LOADING", False), mimetype="image/jpeg", headers={"Cache-Control": "no-store"})


@app.route("/api/pointcloud.jpg")
def api_pc():
    j = sess().engine.pc_jpeg
    return Response(j or placeholder_jpeg("POINT CLOUD OFF / LOADING", False), mimetype="image/jpeg", headers={"Cache-Control": "no-store"})


@app.route("/api/snapshot")
def api_snapshot():
    name = datetime.now().strftime("adas_snapshot_%Y%m%d_%H%M%S.jpg")
    return send_file(io.BytesIO(sess().jpeg), mimetype="image/jpeg", as_attachment=True, download_name=name)


@app.route("/api/record", methods=["POST"])
def api_record():
    s = sess()
    on = (request.get_json(force=True) or {}).get("on")
    name = s.start_recording() if on else s.stop_recording()
    return jsonify({"recording": s.recording["name"] if s.recording else None, "name": name})


@app.route("/api/recordings")
def api_recordings():
    out = [{"name": f, "size_mb": round(os.path.getsize(os.path.join(RECORDS, f)) / 1e6, 1)}
           for f in sorted(os.listdir(RECORDS), reverse=True) if f.endswith(".mp4")]
    return jsonify(out)


@app.route("/recordings/<path:fn>")
def recordings(fn):
    return send_from_directory(RECORDS, fn, as_attachment=True)


@app.route("/api/events")
def api_events():
    return jsonify(list(sess().events))


@app.route("/api/export/<kind>.csv")
def api_export(kind):
    s = sess()
    buf = io.StringIO()
    w = csv.writer(buf)
    if kind == "events":
        w.writerow(["id", "wall_time", "video_time_s", "level", "message"])
        for e in s.events:
            w.writerow([e["id"], e["time"], e["t_video"], e["level"], e["msg"]])
    else:
        w.writerow(["unix_ts", "video_time_s", "fps", "latency_ms", "objects", "critical", "warning",
                    "nearest_m", "min_ttc_s", "lane"])
        w.writerows(s.history)
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename=adas_{kind}.csv"})


@app.route("/api/health")
def api_health():
    return jsonify({"ok": True, "device": DEVICE_NAME, "frames": sess().frame_seq})


def main():
    global S
    ap = argparse.ArgumentParser(description="ADAS Dashboard")
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to expose on your network")
    ap.add_argument("--port", type=int, default=5000)
    ap.add_argument("--source", default=None, help="video path / camera index to open at start")
    args = ap.parse_args()

    print("\n" + "=" * 56 + "\n  ADAS DASHBOARD  -  real-time perception web app\n" + "=" * 56)
    print(f"  Device : {DEVICE_NAME}")
    S = Session()
    default = args.source
    if default is None and os.path.isfile(os.path.join(SAMPLES, "test.mp4")):
        S.open_source("file", os.path.join(SAMPLES, "test.mp4"), "test.mp4")
    elif default is not None:
        if default.isdigit():
            S.open_source("camera", int(default))
        else:
            S.open_source("file" if os.path.isfile(default) else "rtsp", default)
    print(f"  Open   : http://{'localhost' if args.host in ('127.0.0.1', '0.0.0.0') else args.host}:{args.port}\n")
    app.run(host=args.host, port=args.port, threaded=True, debug=False)


if __name__ == "__main__":
    main()
