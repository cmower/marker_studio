"""Compatibility imports for scripts written before MarkerStudio."""

from warnings import warn as _warn

_warn(
    "aruco_markers is deprecated. Import from markers instead.",
    DeprecationWarning,
    stacklevel=2,
)

from markers import *  # Re-export the original public API.
