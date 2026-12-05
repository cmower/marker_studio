from setuptools import setup

with open("README.md", "r", encoding="utf-8") as fh:
    long_description = fh.read()

setup(
    name="aruco_markers",
    description="Track ArUco markers and AprilTags with MarkerStudio calibration and layout files.",
    long_description=long_description,
    long_description_content_type="text/markdown",
    version="1.2.0",
    author="Christopher E. Mower",
    author_email="christopher.mower@kcl.ac.uk",
    url="https://github.com/cmower/marker_studio",
    packages=["markers", "aruco_markers"],
    license="Apache License 2.0",
    entry_points={
        "console_scripts": [
            "aruco = markers.main:main",
        ],
    },
    project_urls={
        "Homepage": "https://cmower.github.io/marker_studio/",
        "Documentation": "https://cmower.github.io/marker_studio/docs/",
        "Bug Tracker": "https://github.com/cmower/marker_studio/issues",
        "Source": "https://github.com/cmower/marker_studio",
    },
    install_requires=[
        "opencv-contrib-python",
        "numpy",
        "matplotlib",
        "scipy",
        "reportlab",
        "attrs",
    ],
)
