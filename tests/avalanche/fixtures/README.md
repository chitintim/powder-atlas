# Avalanche test fixtures

Two Météo-France BRA files, trimmed. The `BSH` block (the 7-day archive) is
removed to keep them small. Nothing else is changed.

| File | Original URL | Why |
|---|---|---|
| `Haute-Tarentaise_20261128154300.xml` | https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/2026/11/28/xml/Haute-Tarentaise_20261128154300.xml | Early-season bulletin with an altitude split (1800 m) and aspect flags |
| `Queyras_20260412160800.xml` | https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/2026/04/12/xml/Queyras_20260412160800.xml | Altitude split with a within-day evolution (`EVOLURISQUE2="3"`) |

Source: Météo-France, Bulletin d'estimation du risque d'avalanche (BRA), via
data.gouv.fr, Licence Ouverte 2.0 (Etalab). Retrieved 2026-11-30.
`mini_massifs.geojson` is hand-made for the polygon tests and is not real data.
