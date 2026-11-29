"""
adas_core.py  -  Headless ADAS perception engine (web edition)

Re-uses the original pipeline (YOLOv8 + ByteTrack, MiDaS depth, Hough lane
detection, heuristic segmentation, TTC risk assessment, BEV + point cloud)
but:
  * has no OpenCV window / keyboard handling
  * every layer can be switched on/off live through `Settings`
  * returns structured telemetry (JSON-friendly) for the dashboard
  * keeps the video's aspect ratio (the original stretched everything to 16:9)
  * computes TTC in real seconds (video time) instead of "frames"
"""
from __future__ import annotations

import math
import os
import time
import threading
import warnings
from collections import defaultdict, deque
from dataclasses import dataclass, field, asdict
from datetime import datetime

import cv2
import numpy as np
import torch

warnings.filterwarnings("ignore")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# ──────────────────────────────────────────────────────────────────────────────
#  CONFIG / SETTINGS
# ──────────────────────────────────────────────────────────────────────────────

CLASS_LABELS = {0: "PEDESTRIAN", 1: "CYCLIST", 2: "CAR", 3: "MOTORCYCLE", 5: "BUS", 7: "TRUCK"}

COL = {
    "cyan": (255, 220, 0), "green": (60, 255, 60), "lime": (30, 255, 180),
    "orange": (0, 160, 255), "red": (0, 40, 255), "magenta": (255, 0, 200),
    "blue": (255, 100, 0), "white": (240, 240, 240), "dark": (10, 12, 16),
    "panel_bg": (18, 20, 26), "yellow": (0, 220, 255), "teal": (200, 230, 50),
}
CLASS_COLORS = {0: COL["magenta"], 1: COL["teal"], 2: COL["cyan"],
                3: COL["lime"], 5: COL["orange"], 7: COL["red"]}
RISK_COLORS = {"CRITICAL": COL["red"], "WARNING": COL["orange"],
               "CAUTION": COL["yellow"], "SAFE": COL["green"]}

FONT = cv2.FONT_HERSHEY_SIMPLEX
FONT_MONO = cv2.FONT_HERSHEY_DUPLEX


@dataclass
class Settings:
    # detection
    yolo_conf: float = 0.35
    yolo_iou: float = 0.45
    classes: list = field(default_factory=lambda: [0, 1, 2, 3, 5, 7])
    # modules
    depth_enabled: bool = True
    depth_interval: int = 2
    lane_enabled: bool = True
    seg_enabled: bool = True
    seg_interval: int = 4
    # drawing layers (video overlay)
    show_boxes: bool = True
    show_info: bool = True
    show_trails: bool = True
    show_lanes: bool = True
    show_seg: bool = True
    show_hud: bool = True
    show_banner: bool = True
    # risk thresholds
    ttc_warn: float = 3.0
    ttc_caution: float = 6.0
    danger_dist: float = 8.0
    warn_dist: float = 15.0
    caution_dist: float = 25.0
    # performance
    process_size: int = 960        # long side in px
    jpeg_quality: int = 80
    realtime_sync: bool = True     # drop frames to keep up with video clock
    speed: float = 1.0
    loop: bool = True
    # tracking
    trail_len: int = 30

    def update(self, d: dict):
        for k, v in d.items():
            if not hasattr(self, k):
                continue
            cur = getattr(self, k)
            try:
                if isinstance(cur, bool):
                    v = bool(v)
                elif isinstance(cur, int):
                    v = int(v)
                elif isinstance(cur, float):
                    v = float(v)
                elif isinstance(cur, list):
                    v = [int(x) for x in v]
            except (TypeError, ValueError):
                continue
            setattr(self, k, v)

    def to_dict(self):
        return asdict(self)


# ──────────────────────────────────────────────────────────────────────────────
#  DEVICE
# ──────────────────────────────────────────────────────────────────────────────

def get_device():
    if torch.cuda.is_available():
        return torch.device("cuda"), True, torch.cuda.get_device_name(0)
    return torch.device("cpu"), False, "CPU"


DEVICE, USE_GPU, DEVICE_NAME = get_device()
USE_FP16 = USE_GPU


class ExpSmooth:
    def __init__(self, alpha=0.3):
        self.alpha, self._val = alpha, None

    def update(self, x):
        self._val = x if self._val is None else self.alpha * x + (1 - self.alpha) * self._val
        return self._val

    @property
    def value(self):
        return self._val


# ──────────────────────────────────────────────────────────────────────────────
#  MODULES
# ──────────────────────────────────────────────────────────────────────────────

class ObjectDetectorTracker:
    def __init__(self, weights: str):
        from ultralytics import YOLO
        self.model = YOLO(weights)
        self.model.to(DEVICE)
        self._init_state()

    def _init_state(self):
        self._trail = defaultdict(lambda: deque(maxlen=60))
        self._sm = defaultdict(lambda: [ExpSmooth(0.4) for _ in range(4)])
        self._prev = {}
        self._speed = defaultdict(lambda: ExpSmooth(0.25))

    def reset(self):
        """Call when the source changes / restarts (also resets ByteTrack)."""
        self._init_state()
        try:
            predictor = self.model.predictor
            if predictor is not None and hasattr(predictor, "trackers"):
                for t in predictor.trackers:
                    t.reset()
        except Exception:
            pass
        self.model.predictor = None

    def run(self, frame, s: Settings):
        extra = {"half": True} if USE_FP16 else {}
        res = self.model.track(
            frame, persist=True, conf=s.yolo_conf, iou=s.yolo_iou,
            classes=s.classes or [0, 1, 2, 3, 5, 7], tracker="bytetrack.yaml",
            verbose=False, **extra,
        )
        tracks = []
        if res and res[0].boxes is not None:
            for box in res[0].boxes:
                if box.id is None:
                    continue
                tid = int(box.id.item())
                cls = int(box.cls.item())
                conf = float(box.conf.item())
                x1, y1, x2, y2 = box.xyxy[0].cpu().numpy().astype(int)
                sm = self._sm[tid]
                sx1, sy1, sx2, sy2 = (int(sm[0].update(x1)), int(sm[1].update(y1)),
                                      int(sm[2].update(x2)), int(sm[3].update(y2)))
                cx, cy = (sx1 + sx2) // 2, (sy1 + sy2) // 2
                self._trail[tid].append((cx, cy))
                prev = self._prev.get(tid)
                d = math.hypot(cx - prev[0], cy - prev[1]) if prev else 0.0
                spd = self._speed[tid].update(d)
                self._prev[tid] = (cx, cy)
                tracks.append(dict(track_id=tid, cls=cls, conf=conf, box=(sx1, sy1, sx2, sy2),
                                   center=(cx, cy), speed_px=spd,
                                   trail=list(self._trail[tid])[-s.trail_len:]))
        return tracks


class DepthEstimator:
    """MiDaS monocular depth (0..1, 1 = closest)."""

    def __init__(self, model_name="MiDaS_small"):
        last = None
        for repo in ("intel-isl/MiDaS", "isl-org/MiDaS"):
            try:
                self.model = torch.hub.load(repo, model_name, pretrained=True, trust_repo=True)
                tf = torch.hub.load(repo, "transforms", trust_repo=True)
                break
            except Exception as e:      # try the next mirror name
                last = e
        else:
            raise last
        self.model.to(DEVICE).eval()
        if USE_FP16:
            self.model = self.model.half()
        self.transform = tf.dpt_transform if model_name in ("DPT_Large", "DPT_Hybrid") else tf.small_transform

    @torch.inference_mode()
    def run(self, frame_rgb):
        inp = self.transform(frame_rgb).to(DEVICE)
        if USE_FP16:
            inp = inp.half()
        pred = self.model(inp)
        pred = torch.nn.functional.interpolate(pred.unsqueeze(1), size=frame_rgb.shape[:2],
                                               mode="bicubic", align_corners=False).squeeze()
        d = pred.float().cpu().numpy()
        lo, hi = d.min(), d.max()
        return (d - lo) / (hi - lo) if hi - lo > 1e-5 else np.zeros_like(d)

    @staticmethod
    def false_color(depth):
        return cv2.applyColorMap((depth * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)

    @staticmethod
    def estimate_distance_m(depth_map, box):
        x1, y1, x2, y2 = box
        h, w = depth_map.shape
        x1, x2 = max(0, x1), min(w, x2)
        y1, y2 = max(0, y1), min(h, y2)
        roi = depth_map[(y1 + y2) // 2:y2, x1:x2]
        if roi.size == 0:
            return 99.9
        return round(2.0 + (1.0 - float(np.median(roi))) * 78.0, 1)


def geometric_distance_m(box, frame_h, horizon=0.45):
    """Flat-road estimate from the bottom edge of the box (used when MiDaS is
    off / still loading / unavailable). Calibrated for a typical dashcam."""
    yb = min(1.0, box[3] / frame_h)
    if yb <= horizon + 0.02:
        return 99.9
    return round(min(99.9, 6.5 * (1 - horizon) / (yb - horizon)), 1)


class LaneDetector:
    def __init__(self):
        self._l = [ExpSmooth(0.3) for _ in range(3)]
        self._r = [ExpSmooth(0.3) for _ in range(3)]
        self.state = "CENTERED"
        self.offset = 0.0     # -1..1 normalised lateral offset

    def reset(self):
        self.__init__()

    @staticmethod
    def _fit(lines, side):
        if lines is None:
            return None
        xs, ys = [], []
        for ln in np.asarray(lines).reshape(-1, 4):
            x1, y1, x2, y2 = (int(v) for v in ln)
            slope = (y2 - y1) / (x2 - x1 + 1e-6)
            if (side == "left" and slope < -0.3) or (side == "right" and slope > 0.3):
                xs += [x1, x2]; ys += [y1, y2]
        return np.polyfit(ys, xs, 2) if len(xs) >= 2 else None

    def run(self, gray):
        fh, fw = gray.shape
        edges = cv2.Canny(cv2.GaussianBlur(gray, (7, 7), 0), 50, 150)
        mask = np.zeros_like(edges)
        cv2.fillPoly(mask, [np.array([[(0, fh), (fw, fh), (fw, int(fh * .55)), (0, int(fh * .55))]], np.int32)], 255)
        k = fw / 1280.0
        lines = cv2.HoughLinesP(cv2.bitwise_and(edges, mask), 1, np.pi / 180, 40,
                                minLineLength=max(20, int(60 * k)), maxLineGap=max(30, int(80 * k)))
        lp, rp = self._fit(lines, "left"), self._fit(lines, "right")
        if lp is not None:
            lp = np.array([s.update(v) for s, v in zip(self._l, lp)])
        elif all(s.value is not None for s in self._l):
            lp = np.array([s.value for s in self._l])
        if rp is not None:
            rp = np.array([s.update(v) for s, v in zip(self._r, rp)])
        elif all(s.value is not None for s in self._r):
            rp = np.array([s.value for s in self._r])
        if lp is not None and rp is not None:
            mid = (np.polyval(lp, fh) + np.polyval(rp, fh)) / 2
            off = mid - fw / 2
            thr = 50 * k
            self.offset = float(np.clip(off / (fw * 0.25), -1, 1))
            self.state = "LEFT DEPARTURE" if off < -thr else "RIGHT DEPARTURE" if off > thr else "CENTERED"
        return lp, rp, self.state


class SegmentationEngine:
    def run(self, bgr, tracks):
        h, w = bgr.shape[:2]
        seg = np.zeros((h, w), np.uint8)
        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
        sz = int(h * .45)
        sky = np.zeros((h, w), np.uint8)
        sky[:sz] = cv2.bitwise_or(cv2.inRange(hsv[:sz], (90, 20, 100), (140, 255, 255)),
                                  cv2.inRange(hsv[:sz], (0, 0, 160), (180, 40, 255)))
        seg[sky > 0] = 2
        rs = int(h * .55)
        road = np.zeros((h, w), np.uint8)
        road[rs:] = cv2.inRange(hsv[rs:], (0, 0, 40), (180, 60, 200))
        seg[road > 0] = 1
        for t in tracks:
            x1, y1, x2, y2 = t["box"]
            seg[max(0, y1):y2, max(0, x1):x2] = 3
        return seg

    @staticmethod
    def overlay(bgr, seg, alpha=0.28):
        o = bgr.copy()
        o[seg == 1] = (o[seg == 1] * .5 + np.array([80, 60, 10]) * .5).astype(np.uint8)
        o[seg == 2] = (o[seg == 2] * .6 + np.array([60, 10, 10]) * .4).astype(np.uint8)
        o[seg == 3] = (o[seg == 3] * .65 + np.array([60, 0, 80]) * .35).astype(np.uint8)
        return cv2.addWeighted(o, alpha, bgr, 1 - alpha, 0)


class CollisionRiskAssessor:
    """Time-to-collision from the distance history, in real (video) seconds."""

    def __init__(self):
        self.hist = defaultdict(lambda: deque(maxlen=60))   # tid -> (t, dist)

    def reset(self):
        self.hist.clear()

    def assess(self, tracks, dist_fn, t_video, s: Settings, update_hist=True):
        out = []
        for t in tracks:
            tid = t["track_id"]
            raw = dist_fn(t["box"])
            h = self.hist[tid]
            if update_hist:
                prev = h[-1][1] if h else raw
                h.append((t_video, round(prev + 0.35 * (raw - prev), 2)))   # EMA-smoothed distance
            dist = h[-1][1] if h else raw
            # closing speed = least-squares slope over the last ~1.5 s (robust to box jitter)
            closing = 0.0                                  # m/s, positive = approaching
            win = [p for p in h if h[-1][0] - p[0] <= 1.5]
            if len(win) >= 5 and win[-1][0] - win[0][0] >= 0.5:
                ts = np.array([p[0] for p in win]); ds = np.array([p[1] for p in win])
                closing = float(np.clip(-np.polyfit(ts - ts.mean(), ds, 1)[0], -40, 40))
            ttc = dist / closing if closing > 0.5 else 999.0
            if dist < s.danger_dist or ttc < s.ttc_warn:
                risk = "CRITICAL"
            elif ttc < s.ttc_caution or dist < s.warn_dist:
                risk = "WARNING"
            elif dist < s.caution_dist:
                risk = "CAUTION"
            else:
                risk = "SAFE"
            out.append({**t, "dist_m": dist, "ttc": round(min(ttc, 999.0), 1),
                        "closing_ms": round(closing, 2), "risk": risk})
        return out


# ──────────────────────────────────────────────────────────────────────────────
#  PANELS (depth / point cloud) – returned as JPEGs for the dashboard
# ──────────────────────────────────────────────────────────────────────────────

def render_point_cloud(depth, seg, w=480, h=300, n=2600):
    canvas = np.full((h, w, 3), (26, 20, 14), np.uint8)
    dh, dw = depth.shape
    ys, xs = np.meshgrid(np.linspace(int(dh * .3), dh - 1, 70, dtype=int),
                         np.linspace(0, dw - 1, 90, dtype=int), indexing="ij")
    ys, xs = ys.ravel(), xs.ravel()
    if seg is not None:
        ok = seg[ys, xs] != 2
        ys, xs = ys[ok], xs[ok]
    if len(ys) == 0:
        return canvas
    idx = np.random.choice(len(ys), min(n, len(ys)), replace=False)
    ys, xs = ys[idx], xs[idx]
    ds = depth[ys, xs]
    px = np.clip((xs / dw * w).astype(int), 0, w - 1)
    py = np.clip(((1 - ds) * h * .9).astype(int) + int(h * .05), 0, h - 1)
    cols = cv2.applyColorMap((ds * 255).astype(np.uint8).reshape(-1, 1), cv2.COLORMAP_PLASMA).reshape(-1, 3)
    for i in range(len(px)):
        cv2.circle(canvas, (int(px[i]), int(py[i])), 2, tuple(int(c) for c in cols[i]), -1)
    return canvas


# ──────────────────────────────────────────────────────────────────────────────
#  HUD DRAWING
# ──────────────────────────────────────────────────────────────────────────────

def _alpha_rect(canvas, p1, p2, color, alpha, border=None, bt=1):
    x1, y1 = max(0, p1[0]), max(0, p1[1])
    x2, y2 = min(canvas.shape[1] - 1, p2[0]), min(canvas.shape[0] - 1, p2[1])
    if x2 <= x1 or y2 <= y1:
        return
    roi = canvas[y1:y2, x1:x2]
    canvas[y1:y2, x1:x2] = cv2.addWeighted(np.full_like(roi, color), alpha, roi, 1 - alpha, 0)
    if border:
        cv2.rectangle(canvas, (x1, y1), (x2, y2), border, bt)


def _text(canvas, txt, pos, scale=.45, color=COL["white"], th=1, font=FONT):
    cv2.putText(canvas, txt, (pos[0] + 1, pos[1] + 1), font, scale, (0, 0, 0), th + 1, cv2.LINE_AA)
    cv2.putText(canvas, txt, pos, font, scale, color, th, cv2.LINE_AA)


def draw_lanes(canvas, lp, rp, departure):
    if lp is None and rp is None:
        return
    h, w = canvas.shape[:2]
    ys = np.linspace(int(h * .55), h - 1, 60)

    def pts(c):
        xs = np.polyval(c, ys).astype(int)
        ok = (xs >= 0) & (xs < w)
        return list(zip(xs[ok], ys.astype(int)[ok]))
    lpts = pts(lp) if lp is not None else []
    rpts = pts(rp) if rp is not None else []
    if lpts and rpts:
        ov = canvas.copy()
        cv2.fillPoly(ov, [np.array(lpts + rpts[::-1], np.int32)], (0, 180, 60))
        cv2.addWeighted(ov, .18, canvas, .82, 0, canvas)
    col = COL["yellow"] if "DEPARTURE" in departure else COL["lime"]
    for p in (lpts, rpts):
        for i in range(len(p) - 1):
            cv2.line(canvas, p[i], p[i + 1], col, 2, cv2.LINE_AA)


def draw_tracks(canvas, tracks, s: Settings, selected=None):
    sc = canvas.shape[1] / 1280.0
    fs = max(.34, .34 * sc * 1.5)
    for t in tracks:
        x1, y1, x2, y2 = t["box"]
        cls, risk = t["cls"], t["risk"]
        color = CLASS_COLORS.get(cls, COL["white"])
        rcol = RISK_COLORS[risk]
        sel = selected is not None and t["track_id"] == selected
        if s.show_trails and len(t["trail"]) > 1:
            tr = t["trail"]
            for i in range(1, len(tr)):
                c = tuple(int(v * i / len(tr)) for v in color)
                cv2.line(canvas, tr[i - 1], tr[i], c, 2, cv2.LINE_AA)
        if s.show_boxes:
            cl = 12
            lw = 3 if sel else 2
            for (px, py), (dx, dy) in [((x1, y1), (cl, cl)), ((x2, y1), (-cl, cl)),
                                       ((x1, y2), (cl, -cl)), ((x2, y2), (-cl, -cl))]:
                cv2.line(canvas, (px, py), (px + dx, py), color, lw)
                cv2.line(canvas, (px, py), (px, py + dy), color, lw)
            cv2.rectangle(canvas, (x1, y1), (x2, y2), rcol if sel else color, 2 if sel else 1)
        if s.show_info:
            lab = CLASS_LABELS.get(cls, "OBJ")
            lines = [(f"{lab} #{t['track_id']}  {t['conf']:.0%}", color),
                     (f"Dist {t['dist_m']:.1f}m", COL["white"]),
                     (f"TTC  {t['ttc'] if t['ttc'] < 99 else '--'}s", rcol),
                     (f"{risk}", rcol)]
            lh = int(15 * max(1, sc * 1.4))
            pw = int(150 * max(1, sc * 1.4))
            py1 = max(0, y1 - lh * 4 - 4)
            _alpha_rect(canvas, (x1, py1), (x1 + pw, y1), COL["panel_bg"], .78, rcol)
            by = py1 + lh - 2
            for txt, c in lines:
                _text(canvas, txt, (x1 + 4, by), fs, c)
                by += lh
            d = f"{t['dist_m']:.1f}m"
            tw, th = cv2.getTextSize(d, FONT, .45, 1)[0]
            bx = (x1 + x2) // 2 - tw // 2
            _alpha_rect(canvas, (bx - 3, y2 + 2), (bx + tw + 3, y2 + th + 6), rcol, .6)
            _text(canvas, d, (bx, y2 + th + 2), .45, COL["dark"])


def draw_hud(canvas, tel, s: Settings, flash):
    h, w = canvas.shape[:2]
    bar = max(24, int(h * .04))
    fs = max(.36, bar / 62.0)
    _alpha_rect(canvas, (0, 0), (w, bar), COL["dark"], .88, COL["blue"])
    _text(canvas, "ADAS PERCEPTION", (8, int(bar * .7)), fs * 1.1, COL["cyan"], font=FONT_MONO)
    x = int(w * .30)
    for txt, col in [(f"FPS {tel['fps']:4.1f}", COL["lime"]), (f"LAT {tel['latency_ms']:4.0f}ms", COL["lime"]),
                     (f"OBJ {tel['obj_count']:02d}", COL["yellow"])]:
        _text(canvas, txt, (x, int(bar * .7)), fs, col)
        x += int(len(txt) * 12 * fs * 1.3) + 12
    _alpha_rect(canvas, (0, h - bar), (w, h), COL["dark"], .88, COL["blue"])
    rc = tel["risk_counts"]
    items = [(f"LANE {tel['lane']['state']}", COL["red"] if "DEP" in tel["lane"]["state"] else COL["green"]),
             (f"CRIT {rc['CRITICAL']}", COL["red"]), (f"WARN {rc['WARNING']}", COL["orange"]),
             (f"SAFE {rc['SAFE']}", COL["green"]), (f"{tel['device']}", COL["magenta"])]
    x = 8
    for txt, col in items:
        _text(canvas, txt, (x, h - int(bar * .3)), fs, col)
        x += int(len(txt) * 12 * fs * 1.3) + 14


def draw_banner(canvas, tracks, flash):
    crit = [t for t in tracks if t["risk"] == "CRITICAL"]
    if not crit or not flash:
        return
    h, w = canvas.shape[:2]
    sc = max(.7, w / 1280.0 * 1.3)
    bw, bh = int(340 * sc), int(52 * sc)
    bx, by = (w - bw) // 2, int(h * .06) + 6
    _alpha_rect(canvas, (bx, by), (bx + bw, by + bh), COL["red"], .85, COL["orange"], 2)
    c = min(crit, key=lambda t: t["dist_m"])
    _text(canvas, "COLLISION WARNING", (bx + int(46 * sc), by + int(21 * sc)), .6 * sc, COL["white"], 2)
    s2 = f"Dist {c['dist_m']:.1f}m" + (f"  TTC {c['ttc']:.1f}s" if c["ttc"] < 99 else "")
    _text(canvas, s2, (bx + int(70 * sc), by + int(42 * sc)), .42 * sc, COL["yellow"])


# ──────────────────────────────────────────────────────────────────────────────
#  ENGINE
# ──────────────────────────────────────────────────────────────────────────────

class ADASEngine:
    """Stateful per-stream pipeline. Call process(frame, t_video) per frame."""

    def __init__(self, weights=None):
        weights = weights or os.path.join(BASE_DIR, "yolov8n.pt")
        self.settings = Settings()
        self.lock = threading.Lock()
        self.detector = ObjectDetectorTracker(weights)
        self.depth = None
        self.depth_error = None
        self.depth_loading = False
        self.lane = LaneDetector()
        self.seg_engine = SegmentationEngine()
        self.risk = CollisionRiskAssessor()
        self.frame_idx = 0
        self.depth_map = None
        self.depth_jpeg = None
        self.pc_jpeg = None
        self.seg_map = None
        self.lp = self.rp = None
        self.selected = None
        self._times = deque(maxlen=20)
        self._last = time.perf_counter()
        self.total_ids = defaultdict(set)   # class label -> set(track ids)

    # depth model is loaded lazily (and in the background) so the UI is usable at once
    def ensure_depth(self):
        if self.depth is not None or self.depth_loading or self.depth_error:
            return
        self.depth_loading = True

        def _load():
            try:
                self.depth = DepthEstimator()
            except Exception as e:                       # offline / hub blocked
                self.depth_error = f"{type(e).__name__}: {e}"[:200]
            finally:
                self.depth_loading = False
        threading.Thread(target=_load, daemon=True).start()

    def retry_depth(self):
        self.depth_error = None
        self.ensure_depth()

    def reset(self):
        self.detector.reset()
        self.lane.reset()
        self.risk.reset()
        self.frame_idx = 0
        self.depth_map = self.seg_map = None
        self.lp = self.rp = None
        self.total_ids.clear()
        self._times.clear()
        self._last = time.perf_counter()

    def process(self, raw, t_video: float):
        s = self.settings
        t0 = time.perf_counter()
        H, W = raw.shape[:2]
        sc = s.process_size / max(H, W)
        if sc < 1.0 or abs(sc - 1.0) > 1e-3:
            frame = cv2.resize(raw, (int(W * sc) // 2 * 2, int(H * sc) // 2 * 2),
                               interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_LINEAR)
        else:
            frame = raw
        h, w = frame.shape[:2]
        self.frame_idx += 1
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

        tracks = self.detector.run(frame, s)

        # depth
        depth_updated = False
        if s.depth_enabled:
            self.ensure_depth()
            if self.depth is not None and (self.depth_map is None or self.frame_idx % max(1, s.depth_interval) == 0):
                self.depth_map = self.depth.run(rgb)
                depth_updated = True
                dc = self.depth.false_color(self.depth_map)
                self.depth_jpeg = cv2.imencode(".jpg", cv2.resize(dc, (480, int(480 * h / w))),
                                               [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()
        else:
            self.depth_map = None

        if s.seg_enabled and (self.seg_map is None or self.frame_idx % max(1, s.seg_interval) == 0):
            self.seg_map = self.seg_engine.run(frame, tracks)
        if depth_updated and self.depth_map is not None:
            pc = render_point_cloud(self.depth_map, self.seg_map)
            self.pc_jpeg = cv2.imencode(".jpg", pc, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()

        lane_state, lane_off = "CENTERED", 0.0
        if s.lane_enabled:
            self.lp, self.rp, lane_state = self.lane.run(gray)
            lane_off = self.lane.offset
        else:
            self.lp = self.rp = None

        use_midas = s.depth_enabled and self.depth_map is not None
        if use_midas:
            dm = self.depth_map
            tr = self.risk.assess(tracks, lambda b: DepthEstimator.estimate_distance_m(dm, b), t_video, s, update_hist=depth_updated)
        else:
            tr = self.risk.assess(tracks, lambda b: geometric_distance_m(b, h), t_video, s, update_hist=True)
        dist_mode = "midas" if use_midas else "geometric"
        if dist_mode != getattr(self, "_dist_mode", dist_mode):
            self.risk.reset()            # distance scales differ between modes
        self._dist_mode = dist_mode

        # ── compose
        canvas = frame.copy()
        if s.show_seg and s.seg_enabled and self.seg_map is not None:
            canvas = self.seg_engine.overlay(canvas, self.seg_map)
        if s.show_lanes:
            draw_lanes(canvas, self.lp, self.rp, lane_state)
        draw_tracks(canvas, tr, s, self.selected)

        now = time.perf_counter()
        self._times.append(now - self._last)
        self._last = now
        fps = 1.0 / (sum(self._times) / len(self._times)) if self._times else 0.0
        latency = (now - t0) * 1000.0

        rc = {"CRITICAL": 0, "WARNING": 0, "CAUTION": 0, "SAFE": 0}
        cls_counts = defaultdict(int)
        for t in tr:
            rc[t["risk"]] += 1
            lab = CLASS_LABELS.get(t["cls"], "OBJ")
            cls_counts[lab] += 1
            self.total_ids[lab].add(t["track_id"])

        nearest = min(tr, key=lambda t: t["dist_m"]) if tr else None
        if nearest and nearest["dist_m"] >= 99.9:
            nearest = None
        min_ttc = min((t["ttc"] for t in tr if t["ttc"] < 99), default=None)
        worst = next((r for r in ("CRITICAL", "WARNING", "CAUTION") if rc[r]), "SAFE")

        tel = {
            "ts": time.time(), "t_video": round(t_video, 2), "frame": self.frame_idx,
            "frame_w": w, "frame_h": h,
            "fps": round(fps, 1), "latency_ms": round(latency, 1),
            "obj_count": len(tr), "risk_counts": rc, "worst": worst,
            "class_counts": dict(cls_counts),
            "total_unique": {k: len(v) for k, v in self.total_ids.items()},
            "nearest_m": nearest["dist_m"] if nearest else None,
            "nearest_id": nearest["track_id"] if nearest else None,
            "min_ttc": min_ttc,
            "lane": {"state": lane_state, "offset": round(lane_off, 3),
                     "detected": self.lp is not None and self.rp is not None},
            "device": "GPU FP16" if USE_FP16 else ("GPU" if USE_GPU else "CPU"),
            "depth": {"on": s.depth_enabled, "mode": dist_mode, "ready": self.depth is not None,
                      "loading": self.depth_loading, "error": self.depth_error},
            "objects": [{
                "id": t["track_id"], "cls": CLASS_LABELS.get(t["cls"], "OBJ"), "cls_id": t["cls"],
                "conf": round(t["conf"], 2), "box": [int(v) for v in t["box"]],
                "dist": t["dist_m"], "ttc": t["ttc"] if t["ttc"] < 99 else None,
                "closing": t["closing_ms"], "risk": t["risk"], "speed_px": round(t["speed_px"], 1),
            } for t in sorted(tr, key=lambda t: t["dist_m"])],
        }

        flash = (self.frame_idx // 8) % 2 == 0
        if s.show_hud:
            draw_hud(canvas, tel, s, flash)
        if s.show_banner:
            draw_banner(canvas, tr, flash)
        return canvas, tel
