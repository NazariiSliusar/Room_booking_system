import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_FRAME = 2_000_000


def make_server(port, count_people):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            if self.path != "/count":
                return self.send_error(404)
            length = int(self.headers.get("Content-Length") or 0)
            if not 0 < length <= MAX_FRAME:
                return self.send_error(400, "bad length")
            jpeg = self.rfile.read(length)
            if not jpeg.startswith(b"\xff\xd8"):
                return self.send_error(400, "not a JPEG")
            body = json.dumps({"people_count": int(count_people(jpeg))}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return ThreadingHTTPServer(("0.0.0.0", port), Handler)


if __name__ == "__main__":
    import counter

    show = "--show" in sys.argv  # test only: a window with what the camera sees and who was detected
    args = [a for a in sys.argv[1:] if a != "--show"]
    port = int(args[0]) if args else 8000
    httpd = make_server(port, counter.count_people)
    print(f"detector on :{port}/count" + (" (preview window, Q closes it)" if show else ""))
    if not show:
        httpd.serve_forever()
    else:
        import threading
        import cv2
        import numpy as np

        server = threading.Thread(target=httpd.serve_forever, daemon=True)
        server.start()
        waiting = np.zeros((240, 320, 3), np.uint8)
        cv2.putText(waiting, "waiting for frames...", (40, 125), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
        cv2.namedWindow("detector", cv2.WINDOW_NORMAL)
        cv2.setWindowProperty("detector", cv2.WND_PROP_FULLSCREEN, cv2.WINDOW_FULLSCREEN)
        while cv2.waitKey(50) & 0xFF != ord("q"):
            cv2.imshow("detector", waiting if counter.last_view is None else counter.last_view)
        cv2.destroyAllWindows()
        print("preview closed, detector keeps running")
        server.join()
