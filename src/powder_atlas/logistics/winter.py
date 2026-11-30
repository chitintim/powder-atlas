"""Winter caveats attached to transfers. Static text, not computed; all of it needs a human check.

OSRM's car profile does not know that a mountain pass is closed in winter, so a route can use
one. ``closed_passes_used`` matches the road names the router reports against a hand-kept list.
"""

from __future__ import annotations

# lower-case substrings of OSM road names -> pass, normally closed in winter [unverified - recalled]
WINTER_CLOSED = {
    "iseran": "Col de l'Iseran",
    "galibier": "Col du Galibier",
    "petit-saint-bernard": "Col du Petit-Saint-Bernard",
    "petit saint-bernard": "Col du Petit-Saint-Bernard",
    "piccolo san bernardo": "Col du Petit-Saint-Bernard",
    "mont-cenis": "Col du Mont-Cenis",
    "moncenisio": "Col du Mont-Cenis",
    "roselend": "Cormet de Roselend",
    "madeleine": "Col de la Madeleine",
    "sarenne": "Col de Sarenne",
    "croix de fer": "Col de la Croix de Fer",
    "glandon": "Col du Glandon",
    "colombière": "Col de la Colombière",
    "joux plane": "Col de Joux Plane",
    "kusatsu": "Shiga-Kusatsu Kogen Route",
    "zao echo": "Zao Echo Line",
}

TARENTAISE = {
    "val-disere", "tignes", "val-thorens", "meribel", "courchevel", "les-arcs", "la-plagne",
    "sainte-foy-tarentaise", "la-rosiere",
}  # fmt: skip

NOTE_UNVERIFIED = "unverified, needs a human check"
FREE_FLOW = "free-flow, no traffic, no winter conditions"


def closed_passes_used(names: tuple[str, ...]) -> list[str]:
    found: list[str] = []
    for name in names:
        low = name.lower()
        for key, label in WINTER_CLOSED.items():
            if key in low and label not in found:
                found.append(label)
    return found


def resort_notes(resort_id: str, region: str) -> list[str]:
    """Generic winter notes for a resort, from research 09 section C.4 (all unverified)."""
    u = f"({NOTE_UNVERIFIED})"
    notes: list[str] = []
    if region == "french-alps":
        notes.append(
            "Times ignore winter conditions. Passes normally closed in winter (Iseran, Galibier, "
            "Petit-Saint-Bernard, Mont-Cenis, Cormet de Roselend, Madeleine, Sarenne) may "
            f"have been used by the router if a row says so {u}."
        )
        notes.append(
            "French winter equipment rule (Loi Montagne, 1 Nov to 31 Mar in designated zones): "
            f"winter or 3PMSF tyres, or chains/socks in the car {u}."
        )
        if resort_id in TARENTAISE:
            notes.append(
                f"Saturday changeover traffic on the Tarentaise valley road can add hours {u}."
            )
        if resort_id in {"la-grave", "serre-chevalier"}:
            notes.append(
                "Col du Lautaret (Grenoble side) is normally open but the road can be closed "
                f"after heavy snowfall; Galibier is closed {u}."
            )
        if resort_id in {"alpe-d-huez", "les-deux-alpes"}:
            notes.append(f"Col de Sarenne between the two resorts is closed in winter {u}.")
        if resort_id == "chamonix":
            notes.append(
                "From Italy the road goes through the Mont-Blanc tunnel (toll, can be closed or "
                f"restricted) {u}."
            )
        if resort_id == "la-rosiere":
            notes.append(f"The road to Italy over the Petit-Saint-Bernard is closed in winter {u}.")
    elif region == "hokkaido":
        notes.append(
            f"Hire cars use studless tyres; storms can close expressways and roads {u}. "
            f"A UK driver needs an international driving permit for Japan {u}."
        )
    elif region in {"tohoku", "niigata-nagano"}:
        notes.append(
            f"Heavy snow can close roads for hours; check road status before driving {u}. "
            f"A UK driver needs an international driving permit for Japan {u}."
        )
        if region == "niigata-nagano":
            notes.append(
                "Most visitors use trains and buses from Tokyo. Rail times from the airports "
                "are NOT in this data; a human must add them from timetables."
            )
        if resort_id == "shiga-kogen":
            notes.append(f"The Shiga-Kusatsu Kogen Route over the ridge is closed in winter {u}.")
        if resort_id == "zao-onsen":
            notes.append(f"The Zao Echo Line toll road is closed in winter {u}.")
    elif region == "benchmark-us":
        notes.append(
            "Little Cottonwood Canyon (SR-210) closes for avalanche control and has a traction "
            f"law in winter; allow extra time {u}."
        )
    return notes
