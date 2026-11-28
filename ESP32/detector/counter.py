import ctypes
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
MASK_THRESHOLD = 128
MIN_BLOB_AREA = 40
GAP = np.ones((5, 5), np.uint8)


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
    return out.people


def mask_from_instances(masks: np.ndarray, shape=None) -> np.ndarray:
    # Each person is eroded before merging, so people standing close stay separate blobs.
    mask = np.zeros(shape or masks.shape[1:], np.uint8)
    for m in masks:
        mask |= cv2.erode((m > 0.5).astype(np.uint8) * 255, GAP)
    return mask


def count_people(jpeg: bytes) -> int:
    global _model
    if _model is None:
        from ultralytics import YOLO
        _model = YOLO(str(HERE / "yolov8n-seg.pt"))
    frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("bad JPEG")
    r = _model(frame, classes=[0], verbose=False)[0]
    if r.masks is None:
        return 0
    return count_mask(mask_from_instances(r.masks.data.cpu().numpy()))
