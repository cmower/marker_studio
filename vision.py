"""OpenCV operations for the browser worker. All coordinates use OpenCV conventions."""

import json
import cv2
import numpy as np


def checker_view(gray, board):
    size = (board["columns"] - 1, board["rows"] - 1)
    # Search a smaller image, then refine on the full frame for calibration.
    scale = min(1, 1100 / max(gray.shape))
    small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else gray
    found, corners = cv2.findChessboardCorners(small, size)
    if not found:
        return None
    corners /= scale
    cv2.cornerSubPix(gray, corners, (5, 5), (-1, -1),
                     (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.01))
    corners = corners.reshape(-1, 2)
    # Estimate the board's facing direction for comparing views before the
    # intrinsics are known. The calibration solver still uses the original pixels.
    height, width = gray.shape
    rays = (corners - [width / 2, height / 2]) / max(width, height)
    grid = np.mgrid[:size[0], :size[1]].T.reshape(-1, 2).astype(np.float32)
    homography, _ = cv2.findHomography(grid, rays, method=0)
    if homography is None:
        return None
    normal = np.cross(homography[:, 0], homography[:, 1])
    length = np.linalg.norm(normal)
    if not np.isfinite(length) or length == 0:
        return None
    normal /= length
    if normal[2] < 0:
        normal = -normal
    return dict(corners=corners.tolist(), normal=normal.tolist())


def calibrate(options):
    board = options["board"]
    nx, ny = board["columns"] - 1, board["rows"] - 1
    points = np.zeros((nx * ny, 3), np.float32)
    points[:, :2] = np.mgrid[:nx, :ny].T.reshape(-1, 2) * (board["square"] / 1000)
    views = [np.array(v, np.float32) for v in options["views"]]
    resolution = tuple(options["image_size"])
    rms, matrix, distortion, _, _ = cv2.calibrateCamera([points] * len(views), views, resolution, None, None)
    if not cv2.checkRange(matrix)[0] or not cv2.checkRange(distortion)[0] or not np.isfinite(rms):
        raise ValueError("Calibration did not converge. Capture more tilted views.")
    return dict(version=1, image_size=resolution, camera_matrix=matrix.tolist(),
                distortion_coefficients=distortion.ravel().tolist(), rms_px=rms, views=len(views))


def camera_params(camera):
    return np.array(camera["camera_matrix"], dtype=float), np.array(camera["distortion_coefficients"], dtype=float)


def local_corners(side_mm):
    h = side_mm / 2000
    return np.float32([[-h, h, 0], [h, h, 0], [h, -h, 0], [-h, -h, 0]])


def pose(xyz, uv, camera, square=False):
    k, d = camera_params(camera)
    ok, r, t = cv2.solvePnP(xyz, uv, k, d, flags=cv2.SOLVEPNP_IPPE_SQUARE if square else cv2.SOLVEPNP_ITERATIVE)
    if not ok or t[2, 0] <= 0:
        return None
    return r, t


_detectors = {}


def detect(gray, options):
    name = options["dictionary"]
    if name not in _detectors:
        dictionary = cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, name))
        params = cv2.aruco.DetectorParameters()
        params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
        _detectors[name] = cv2.aruco.ArucoDetector(dictionary, params)
    corners, ids, _ = _detectors[name].detectMarkers(gray)
    if ids is None:
        return dict(markers=[], bundle=None)
    camera = options.get("camera")
    xyz = local_corners(options["side"])
    markers, matched_xyz, matched_uv = [], [], []
    layout = {m["id"]: m["corners_m"] for m in options.get("layout", [])}
    for tag, pts in zip(ids.ravel().tolist(), corners):
        uv = pts.reshape(4, 2)
        marker = dict(id=tag, corners=uv.tolist())
        if camera:
            estimate = pose(xyz, uv, camera, square=True)
            if estimate is not None:
                r, t = estimate
                marker.update(distance_m=float(np.linalg.norm(t)), rvec=r.ravel().tolist(), tvec_m=t.ravel().tolist())
            if tag in layout:
                matched_xyz.extend(layout[tag])
                matched_uv.extend(uv)
        markers.append(marker)
    bundle = None
    if len(matched_xyz) >= 4:
        estimate = pose(np.array(matched_xyz, np.float32), np.array(matched_uv, np.float32), camera)
        if estimate is not None:
            r, t = estimate
            axes = np.eye(3) * (options["side"] / 1300)
            projected = cv2.projectPoints(np.vstack(([0, 0, 0], axes)), r, t, *camera_params(camera))[0]
            bundle = dict(distance_m=float(np.linalg.norm(t)), axes=projected.reshape(-1, 2).tolist(),
                          rvec=r.ravel().tolist(), tvec_m=t.ravel().tolist())
    return dict(markers=markers, bundle=bundle)


def transform(r, t):
    result = np.eye(4)
    result[:3, :3] = cv2.Rodrigues(np.asarray(r, dtype=float))[0]
    result[:3, 3] = np.ravel(t)
    return result


def average_pose(samples):
    # Project the mean rotation onto SO(3).
    mean = np.mean(samples, axis=0)
    u, _, vt = np.linalg.svd(mean[:3, :3])
    mean[:3, :3] = u @ np.diag([1, 1, np.linalg.det(u @ vt)]) @ vt
    return mean


def mounted_bundle(options):
    views = options["views"]
    reference = min(m["id"] for m in views[0])
    local = local_corners(options["side"])
    known = {reference: np.eye(4)}
    identities = {m["id"] for view in views for m in view}
    # Connect every marker to the reference through simultaneous observations.
    while len(known) < len(identities):
        samples = {}
        for view in views:
            camera_from = {m["id"]: transform(m["rvec"], m["tvec_m"]) for m in view}
            for anchor in camera_from.keys() & known.keys():
                world_from_camera = known[anchor] @ np.linalg.inv(camera_from[anchor])
                for tag in camera_from.keys() - known.keys():
                    samples.setdefault(tag, []).append(world_from_camera @ camera_from[tag])
        if not samples:
            raise ValueError("Capture a view linking the separate groups of markers.")
        known.update({tag: average_pose(poses) for tag, poses in samples.items()})
    return dict(version=1, dictionary=options["dictionary"], marker_size_mm=options["side"],
                reference_id=reference, markers=[
                    dict(id=tag, corners_m=(local @ matrix[:3, :3].T + matrix[:3, 3]).tolist())
                    for tag, matrix in sorted(known.items())
                ])


def process(operation, options_json, pixels=None):
    options = json.loads(options_json)
    if operation == "calibrate":
        result = calibrate(options)
    elif operation == "bundle":
        result = mounted_bundle(options)
    else:
        w, h = options["image_size"]
        rgba = np.frombuffer(pixels.to_py(), np.uint8).reshape(h, w, 4)
        gray = cv2.cvtColor(rgba, cv2.COLOR_RGBA2GRAY)
        result = checker_view(gray, options["board"]) if operation == "checker" else detect(gray, options)
    return json.dumps(result, allow_nan=False)
