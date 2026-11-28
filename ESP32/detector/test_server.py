import json
import threading
import unittest
import urllib.error
import urllib.request

import server


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.seen = []
        self.httpd = server.make_server(0, lambda jpeg: self.seen.append(jpeg) or 3)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}/count"

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def post(self, body):
        req = urllib.request.Request(self.url, data=body, headers={"Content-Type": "image/jpeg"})
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read())

    def test_returns_count_for_jpeg(self):
        jpeg = b"\xff\xd8\x00\x01rest"
        self.assertEqual(self.post(jpeg), {"people_count": 3})
        self.assertEqual(self.seen, [jpeg])

    def test_rejects_non_jpeg(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.post(b"hello")
        self.assertEqual(e.exception.code, 400)
        self.assertEqual(self.seen, [])


if __name__ == "__main__":
    unittest.main()
