"""Compatibility alias for markers.detect."""

import sys
from markers import detect

sys.modules[__name__] = detect
