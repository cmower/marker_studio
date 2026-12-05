"""Compatibility alias for markers.main."""

import sys
from markers import main

sys.modules[__name__] = main
