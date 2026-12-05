"""Compatibility alias for markers.tracker."""

import sys
from markers import tracker

sys.modules[__name__] = tracker
