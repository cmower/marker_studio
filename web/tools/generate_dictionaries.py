"""Regenerate the printable marker bitmaps with Python, NumPy, and OpenCV.

Each dictionary has an inner grid size, marker count, and base64 data. Within
each marker, inner cells run from top left to bottom right, most significant
bit first, white = 1. Each ID starts at a new byte. Add the one-cell black
border when drawing. These are the predefined dictionaries in marker.py.
"""

import base64
import json
from pathlib import Path

import cv2
import numpy as np


def dictionary_data(name):
    dictionary = cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, name))
    size = dictionary.markerSize
    count = len(dictionary.bytesList)
    generate = (
        cv2.aruco.generateImageMarker
        if hasattr(cv2.aruco, "generateImageMarker")
        else cv2.aruco.drawMarker
    )

    data = bytearray()
    for marker_id in range(count):
        marker = generate(dictionary, marker_id, size + 2)
        data.extend(np.packbits(marker[1:-1, 1:-1]).tobytes())
    return {"size": size, "count": count, "data": base64.b64encode(data).decode("ascii")}


if __name__ == "__main__":
    names = [
        f"DICT_{size}X{size}_{count}"
        for size in (4, 5, 6, 7)
        for count in (50, 100, 250, 1000)
    ] + [
        "DICT_ARUCO_ORIGINAL",
        "DICT_APRILTAG_16h5",
        "DICT_APRILTAG_25h9",
        "DICT_APRILTAG_36h10",
        "DICT_APRILTAG_36h11",
    ]
    dictionaries = {name: dictionary_data(name) for name in names}
    destination = Path(__file__).resolve().parents[1] / "dictionaries.json"
    destination.write_text(json.dumps(dictionaries, indent=2) + "\n", encoding="ascii")
