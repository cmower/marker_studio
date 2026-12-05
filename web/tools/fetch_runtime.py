"""Prepare the self-hosted vision worker dependencies for local use or Pages."""

import hashlib
import json
import shutil
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1] / "runtime"
BASE = "https://cdn.jsdelivr.net/pyodide/v0.28.3/full/"
FILES = {
    "pyodide.js": "24a458425dcb4ea9836eb5ce26701d18cb769374e2b79247602ba605bf093278",
    "pyodide.asm.js": "b22e5831eade9ff10e6fe2c811c68688cd91f10154377b4f80debcf5bafa1e56",
    "pyodide.asm.wasm": "5effb6a1a6cc4a1a85bec4622701aa797c031e1de923cbbaf2ad47abdc4ab325",
    "python_stdlib.zip": "71fee17f88a6260ec8c9c7c063533ee59c021fdc88a1ce76247378d3c4a35f4c",
    "pyodide-lock.json": "f6e6f42f451f42affbbcddb00e8c9a3278dcbf399f57aab9f3f568839a7ff4a6",
}


def fetch(name, checksum):
    path = ROOT / name
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == checksum:
        return
    for attempt in range(3):
        try:
            with urlopen(BASE + name, timeout=90) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != checksum:
                raise ValueError(f"Checksum mismatch for {name}")
            temp = path.with_suffix(".part")
            temp.write_bytes(data)
            temp.replace(path)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def prepare_runtime():
    ROOT.mkdir(exist_ok=True)
    for filename, digest in FILES.items():
        fetch(filename, digest)
    shutil.copyfile(Path(__file__).with_name("PYODIDE-LICENSE"), ROOT / "PYODIDE-LICENSE")
    packages = json.loads((ROOT / "pyodide-lock.json").read_text())["packages"]
    for name in ("numpy", "opencv-python"):
        package = packages[name]
        fetch(package["file_name"], package["sha256"])


if __name__ == "__main__":
    prepare_runtime()
