# MarkerStudio

Print ArUco markers and AprilTags, calibrate your camera, and test tracking in your browser. [Open MarkerStudio](https://cmower.github.io/marker_studio/)

1. **Calibrate your camera.** Print the checkerboard at 100% scale. Keep it in view as you move it toward each edge, change its distance, and tilt it. Calculate the calibration and download `camera.json`.
2. **Generate markers.** Choose a dictionary, IDs, and marker size. Download the PDF and `markers.json`. Print at 100% scale.
3. **Test tracking.** Open **Live test** with your webcam or a photo. Load your saved files to measure pose, or use **Measure a mounted bundle** for markers attached to an object.

## Run locally

From the repository root, run `python3 web/serve.py` and open [localhost:8000](http://localhost:8000/).

## Python

Install with `python -m pip install .` from the repository root. Use a frame from the calibrated camera. [Python guide](https://cmower.github.io/marker_studio/docs/)

```python
import cv2
from markers import MarkerTracker

tracker = MarkerTracker("camera.json", "markers.json")
pose = tracker.estimate_pose(cv2.imread("frame.jpg"))
if pose is not None:
    print(pose.translation)  # x, y, z in metres
```

This repository was renamed from `aruco_markers` to `marker_studio`. The original code and CLI guide are on the [legacy branch](https://github.com/cmower/marker_studio/tree/legacy).
