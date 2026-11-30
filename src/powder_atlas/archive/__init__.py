"""Forecast archive: every online run is kept so skill can be measured by lead time later.

See docs/design/10_forecast_archive.md. Writer: ``write``; reader: ``read``;
``uv run python -m powder_atlas.archive.cli list`` and ``... verify-layout``.
"""
