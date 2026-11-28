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
    from counter import count_people

    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"detector on :{port}/count")
    make_server(port, count_people).serve_forever()
