"""Compatibility alias for markers.calibrate."""

import sys
from markers import calibrate

sys.modules[__name__] = calibrate
