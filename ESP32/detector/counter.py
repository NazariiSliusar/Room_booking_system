import ctypes
import math
from collections import deque
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
MASK_THRESHOLD = 128
MIN_BLOB_AREA = 40
MIN_CONFIDENCE = 0.4  # YOLO's default 0.25 counts legs and edges as extra people; 0.59 missed half-hidden people
SMOOTH_FRAMES = 5  # the count jumps from frame to frame: report the average of the last frames, rounded up
_recent = deque(maxlen=SMOOTH_FRAMES)


class Cfg(ctypes.Structure):
    _fields_ = [("threshold", ctypes.c_uint8), ("min_area", ctypes.c_uint32)]


class Result(ctypes.Structure):
    _fields_ = [("people", ctypes.c_uint16), ("largest_area", ctypes.c_uint32),
                ("fg_pixels", ctypes.c_uint32), ("saturated", ctypes.c_uint8)]


class Ws(ctypes.Structure):
    _fields_ = [("labels", ctypes.POINTER(ctypes.c_uint16)), ("labels_len", ctypes.c_size_t)]


_lib = ctypes.CDLL(str(HERE / "vendor" / "person_counter.dll"))
_lib.cp_count_people.argtypes = [ctypes.POINTER(ctypes.c_uint8), ctypes.c_uint16, ctypes.c_uint16,
                                 ctypes.POINTER(Cfg), ctypes.POINTER(Ws), ctypes.POINTER(Result)]
_model = None
last_view = None  # last frame with detections drawn, for `server.py --show` (test only, stays on this PC)


def count_mask(mask: np.ndarray) -> int:
    mask = np.ascontiguousarray(mask, np.uint8)
    h, w = mask.shape
    labels = (ctypes.c_uint16 * (w * h))()
    out = Result()
    rc = _lib.cp_count_people(mask.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8)), w, h,
                              ctypes.byref(Cfg(MASK_THRESHOLD, MIN_BLOB_AREA)),
                              ctypes.byref(Ws(labels, w * h)), ctypes.byref(out))
    if rc != 0:
        raise ValueError("person counter rejected the mask")
    if out.saturated:
        print("warning: person counter ran out of labels, count may be low; rebuild with a bigger -DCP_MAX_LABELS")
    return out.people


def mask_from_instances(masks: np.ndarray, shape=None) -> np.ndarray:
    # Every pixel belongs to one person and a 1 px cut separates neighbours, so people who touch or overlap
    # stay separate blobs. On overlap the smaller mask wins: it is usually the person in front.
    owner = np.zeros(shape or masks.shape[1:], np.int32)
    on = masks > 0.5
    for label, i in enumerate(np.argsort(-on.sum(axis=(1, 2))), start=1):
        owner[on[i]] = label
    for label in range(1, len(masks) + 1):
        # someone in front can split a person into pieces: keep the biggest piece so each person counts once
        n, parts = cv2.connectedComponents((owner == label).astype(np.uint8), connectivity=4)
        if n > 2:
            biggest = np.bincount(parts.ravel())[1:].argmax() + 1
            owner[(owner == label) & (parts != biggest)] = 0
    left, right, up, down = owner[:, :-1], owner[:, 1:], owner[:-1, :], owner[1:, :]
    h = (left != right) & (left > 0) & (right > 0)
    v = (up != down) & (up > 0) & (down > 0)
    cut = np.zeros(owner.shape, bool)
    cut[:, :-1] |= h
    cut[:, 1:] |= h
    cut[:-1, :] |= v
    cut[1:, :] |= v
    return np.where((owner > 0) & ~cut, 255, 0).astype(np.uint8)


def count_people(jpeg: bytes) -> int:
    global _model
    if _model is None:
        from ultralytics import YOLO
        _model = YOLO(str(HERE / "yolov8n-seg.pt"))
    frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("bad JPEG")
    global last_view
    r = _model(frame, classes=[0], conf=MIN_CONFIDENCE, verbose=False)[0]
    now = 0 if r.masks is None else count_mask(mask_from_instances(r.masks.data.cpu().numpy()))
    people = smooth(now)
    view = r.plot()
    cv2.putText(view, f"people: {people} (this frame {now})", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
    last_view = view
    return people


def smooth(now: int) -> int:
    _recent.append(now)
    return math.ceil(sum(_recent) / len(_recent))
