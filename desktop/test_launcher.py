import http.client
import tempfile
import unittest
from pathlib import Path

from pywebview_launcher import choose_port, make_server, parse_args, resolve_dist_dir


class LauncherTests(unittest.TestCase):
    def test_resolves_index_from_explicit_dist_directory(self):
        with tempfile.TemporaryDirectory() as temp:
            dist = Path(temp) / "dist"
            dist.mkdir()
            (dist / "index.html").write_text("<!doctype html>", encoding="utf-8")
            self.assertEqual(resolve_dist_dir(str(dist)), dist.resolve())

    def test_rejects_dist_without_index(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(FileNotFoundError):
                resolve_dist_dir(temp)

    def test_argument_parsing(self):
        args = parse_args(["--host", "localhost", "--port", "0", "--dist-dir", "/tmp/dist"])
        self.assertEqual((args.host, args.port, args.dist_dir), ("localhost", 0, "/tmp/dist"))
        defaults = parse_args([])
        self.assertEqual((defaults.host, defaults.port, defaults.dist_dir), ("127.0.0.1", 8787, None))

    def test_port_selection(self):
        self.assertEqual(choose_port("127.0.0.1", 45678), 45678)
        port = choose_port("127.0.0.1", 0)
        self.assertGreater(port, 0)
        self.assertLessEqual(port, 65535)
        with self.assertRaises(ValueError):
            choose_port("127.0.0.1", 70000)

    def test_static_server_resolves_index(self):
        with tempfile.TemporaryDirectory() as temp:
            dist = Path(temp)
            (dist / "index.html").write_text("hello desktop", encoding="utf-8")
            server = make_server("127.0.0.1", 0, dist)
            try:
                import threading
                thread = threading.Thread(target=server.handle_request)
                thread.start()
                connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
                connection.request("GET", "/index.html")
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(response.read(), b"hello desktop")
                thread.join(timeout=2)
            finally:
                server.server_close()


if __name__ == "__main__":
    unittest.main()
