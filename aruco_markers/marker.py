"""Compatibility alias for markers.marker."""

import sys
from markers import marker

sys.modules[__name__] = marker
