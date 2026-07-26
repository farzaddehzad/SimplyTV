"""One-command entry point: download -> extract -> serve -> open browser.

    python3 run.py

Requires only Python 3 (stdlib). Serves the dashboard at http://localhost:8765.
"""

import http.server
import os
import webbrowser

import download
import extract

APP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app")
PORT = 8765

if __name__ == "__main__":
    print("Step 1/3 — downloading corpus:")
    download.download_all()
    print("\nStep 2/3 — extracting:")
    extract.extract()
    print(f"\nStep 3/3 — serving dashboard at http://localhost:{PORT} (Ctrl-C to stop)")
    os.chdir(APP_DIR)
    webbrowser.open(f"http://localhost:{PORT}")
    http.server.ThreadingHTTPServer(("", PORT), http.server.SimpleHTTPRequestHandler).serve_forever()
