import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import esp32_nfc_proxy

PATH = "/rest/v1/rpc/record_nfc_scan"


def serve(httpd):
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


class FakeEsp32(BaseHTTPRequestHandler):
    seen = []
    reply = (200, {"ok": True})

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        FakeEsp32.seen.append((self.path, self.headers.get("apikey"), json.loads(body)))
        code, data = FakeEsp32.reply
        out = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *args):
        pass


class ProxyTest(unittest.TestCase):
    def setUp(self):
        FakeEsp32.seen = []
        self.esp = serve(ThreadingHTTPServer(("127.0.0.1", 0), FakeEsp32))
        self.start_proxy(f"http://127.0.0.1:{self.esp.server_address[1]}")

    def start_proxy(self, target):
        self.proxy = serve(esp32_nfc_proxy.make_proxy(0, target))
        self.url = f"http://127.0.0.1:{self.proxy.server_address[1]}{PATH}"

    def tearDown(self):
        for s in (self.proxy, self.esp):
            s.shutdown()
            s.server_close()

    def post(self, body):
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "apikey": "k"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_forwards_scan_and_returns_answer(self):
        scan = {"card_uid": "04A1", "reader_id": "r", "reader_token": "t"}
        FakeEsp32.reply = (200, {"display_name": "Ann", "board_room": "Z-3-03"})
        self.assertEqual(self.post(scan), (200, {"display_name": "Ann", "board_room": "Z-3-03"}))
        self.assertEqual(FakeEsp32.seen, [(PATH, "k", scan)])

    def test_passes_rejection_through(self):
        FakeEsp32.reply = (400, {"message": "nobody seen"})
        self.assertEqual(self.post({"card_uid": "04A1"}), (400, {"message": "nobody seen"}))

    def test_esp32_down_gives_clear_error(self):
        self.proxy.shutdown()
        self.proxy.server_close()
        self.start_proxy("http://127.0.0.1:9")
        code, body = self.post({"card_uid": "04A1"})
        self.assertEqual(code, 502)
        self.assertIn("ESP32", body["message"])


if __name__ == "__main__":
    unittest.main()
