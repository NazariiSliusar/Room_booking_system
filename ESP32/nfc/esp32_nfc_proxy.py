"""Phone (NFC app over USB, adb reverse tcp:8090 tcp:8090) -> this laptop -> our ESP32 test board.

The ESP32 decides (person on camera in the last 10 s) and writes to Supabase; this only carries the request.
Run: py esp32_nfc_proxy.py <ESP32 IP>
"""
import json
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def make_proxy(port, target):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            headers = {"Content-Type": "application/json", "apikey": self.headers.get("apikey", "")}
            req = urllib.request.Request(target + self.path, data=body, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    self.reply(r.status, r.read())
            except urllib.error.HTTPError as e:
                self.reply(e.code, e.read())
            except OSError as e:
                self.reply(502, json.dumps({"message": f"ESP32 not reachable at {target}: {e}"}).encode())

        def reply(self, code, data):
            print(code, data.decode(errors="replace"))
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: py esp32_nfc_proxy.py <ESP32 IP>")
    print(f"phone http://127.0.0.1:8090 -> ESP32 http://{sys.argv[1]}")
    make_proxy(8090, f"http://{sys.argv[1]}").serve_forever()
