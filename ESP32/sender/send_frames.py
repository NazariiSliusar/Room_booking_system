import sys
import time
import urllib.request

import cv2

url = f"http://{sys.argv[1]}/frame"
interval = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
cam = cv2.VideoCapture(0)
if not cam.isOpened():
    sys.exit("webcam not available")

while True:
    ok, frame = cam.read()
    if ok:
        ok, jpeg = cv2.imencode(".jpg", cv2.resize(frame, (320, 240)), [cv2.IMWRITE_JPEG_QUALITY, 70])
        req = urllib.request.Request(url, data=jpeg.tobytes(), headers={"Content-Type": "image/jpeg"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                print(r.read().decode())
        except Exception as e:
            print("send failed:", e)
    time.sleep(interval)
