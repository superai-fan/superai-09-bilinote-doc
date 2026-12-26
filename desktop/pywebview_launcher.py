"""Desktop launcher for the built SuperAI web workbench.

The launcher prefers pywebview when installed and otherwise serves dist/ with
Python's standard-library HTTP server so packaging and smoke tests stay
usable on machines without optional GUI dependencies.
"""
from __future__ import annotations

import argparse
import http.server
import importlib.util
import socket
import threading
import webbrowser
from pathlib import Path
from typing import Any

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8787


def resolve_dist_dir(value: str | None = None) -> Path:
    """Resolve and validate the frontend distribution directory."""
    candidate = Path(value).expanduser() if value else Path(__file__).resolve().parent.parent / "dist"
    candidate = candidate.resolve()
    index = candidate / "index.html"
    if not index.is_file():
        raise FileNotFoundError(f"Frontend entrypoint not found: {index}")
    return candidate


def choose_port(host: str, requested: int) -> int:
    """Return requested port, or an available ephemeral port when requested is 0."""
    if not 0 <= requested <= 65535:
        raise ValueError("port must be between 0 and 65535")
    if requested:
        return requested
    with socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((host, 0))
        return int(probe.getsockname()[1])


def make_server(host: str, port: int, dist_dir: Path) -> http.server.ThreadingHTTPServer:
    """Create a static server rooted at dist_dir without changing cwd."""
    handler = lambda *args, **kwargs: http.server.SimpleHTTPRequestHandler(  # noqa: E731
        *args, directory=str(dist_dir), **kwargs
    )
    return http.server.ThreadingHTTPServer((host, port), handler)


def launch(host: str, port: int, dist_dir: Path) -> int:
    """Launch pywebview, falling back to a browser-backed static server."""
    server = make_server(host, choose_port(host, port), dist_dir)
    actual_port = int(server.server_address[1])
    pywebview = importlib.util.find_spec("webview")
    if pywebview is not None:
        import webview  # type: ignore[import-not-found]

        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            webview.create_window("SuperAI Media2Article Studio", f"http://{host}:{actual_port}")
            webview.start()
        finally:
            server.shutdown()
            server.server_close()
        return 0

    url = f"http://{host}:{actual_port}"
    print(f"pywebview is not installed; static fallback listening at {url}")
    try:
        webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Launch the SuperAI desktop workbench")
    parser.add_argument("--host", default=DEFAULT_HOST, help="listen address (default: %(default)s)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="listen port; use 0 for an ephemeral port")
    parser.add_argument("--dist-dir", help="frontend dist directory (default: ../dist)")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    return launch(args.host, args.port, resolve_dist_dir(args.dist_dir))


if __name__ == "__main__":
    raise SystemExit(main())
