"""Start the workbench on localhost using only the Python standard library."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from tools.fetch_runtime import prepare_runtime

WEB = Path(__file__).resolve().parent


class Preview(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path in ("/docs", "/docs/") and not (WEB / "docs/index.html").exists():
            self.send_response(302)
            self.send_header("Location", "https://github.com/cmower/marker_studio#python")
            self.end_headers()
            return
        super().do_GET()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    print("Preparing the local OpenCV runtime…", flush=True)
    prepare_runtime()
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(Preview, directory=str(WEB))) as server:
        print(f"MarkerStudio is ready at http://localhost:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
