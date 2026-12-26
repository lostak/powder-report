#!/usr/bin/env bash
# The whole walk through this build of Power Rank on the phone image: see walk.py.
cd "$(dirname "$0")" && pip install -q pillow && PYTHONPATH=../android-check python3 walk.py PowerRank.apk
