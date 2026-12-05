"""Run against the installed distribution with python -I web/tests/python_smoke.py."""

import warnings
from pathlib import Path

import cv2

with warnings.catch_warnings():
    warnings.filterwarnings("error", message="aruco_markers is deprecated.*")
    from markers import MarkerPose, MarkerTracker

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always", DeprecationWarning)
    from aruco_markers import MarkerTracker as LegacyTracker
    from aruco_markers.detect import MarkerPose as LegacyPose

assert any(w.category is DeprecationWarning and "from markers" in str(w.message) for w in caught)
assert LegacyTracker is MarkerTracker and LegacyPose is MarkerPose

sample = Path(__file__).resolve().parents[1] / "docs/sample"
tracker = MarkerTracker(sample / "camera.json", sample / "markers.json")
pose = tracker.estimate_pose(cv2.imread(str(sample / "frame.jpg")))
assert isinstance(pose, MarkerPose)
assert abs(pose.translation[2] - 0.473) < 0.002
