"""Use camera and marker configuration files exported by MarkerStudio."""

import json
from typing import Optional

import cv2
import numpy as np

from .detect import MarkerPose, load_detector


class MarkerTracker:
    """Estimate the pose of a printed sheet or mounted bundle from its visible tags."""

    def __init__(self, camera_file, marker_file):
        """Load camera.json and a marker layout or mounted bundle exported by MarkerStudio."""
        with open(camera_file, encoding="utf-8") as stream:
            camera = json.load(stream)
        with open(marker_file, encoding="utf-8") as stream:
            layout = json.load(stream)
        if camera.get("version") != 1 or layout.get("version") != 1:
            raise ValueError("Unsupported MarkerStudio configuration version")
        self.image_size = tuple(camera["image_size"])
        self.camera_matrix = np.asarray(camera["camera_matrix"], dtype=np.float64)
        self.distortion_coefficients = np.asarray(camera["distortion_coefficients"], dtype=np.float64)
        self.detector = load_detector(layout["dictionary"])
        self.marker_corners = {
            marker["id"]: np.asarray(marker["corners_m"], dtype=np.float32)
            for marker in layout["markers"]
        }

    def estimate_pose(self, frame: np.ndarray) -> Optional[MarkerPose]:
        """Estimate the layout pose from a grayscale or BGR image at the calibrated resolution.

        The translation is in metres in the camera frame. Return None when the
        layout cannot be located. A different image resolution raises ValueError.
        """
        if frame.shape[:2][::-1] != self.image_size:
            raise ValueError(f"Calibration expects image dimensions {self.image_size}")
        corners, ids, _ = self.detector.detectMarkers(frame)
        if ids is None:
            return None
        model, image = [], []
        for tag, points in zip(ids.ravel(), corners):
            if tag in self.marker_corners:
                model.append(self.marker_corners[tag])
                image.append(points.reshape(4, 2))
        if not model:
            return None
        success, rotation, translation = cv2.solvePnP(
            np.concatenate(model), np.concatenate(image),
            self.camera_matrix, self.distortion_coefficients,
        )
        if success and translation[2, 0] > 0:
            return MarkerPose(rotation, translation)
        return None
