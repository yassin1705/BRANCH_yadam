#!/usr/bin/env python3
"""
Lit les métadonnées EXIF d'une photo et affiche :
date de prise de vue, latitude, longitude et nom de la ville.

Installation :
    pip install pillow geopy
    (optionnel, pour les photos iPhone .HEIC : pip install pillow-heif)

Utilisation :
    python photo_info.py photo.jpg
"""
import sys
import json
from datetime import datetime

from PIL import Image
from geopy.geocoders import Nominatim
from geopy.exc import GeopyError

# Support optionnel du format HEIC (iPhone)
try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

EXIF_IFD = 0x8769   # sous-dossier EXIF
GPS_IFD = 0x8825    # sous-dossier GPS


def dms_to_decimal(dms, ref):
    """Convertit (degrés, minutes, secondes) en degrés décimaux."""
    deg, minutes, seconds = (float(x) for x in dms)
    value = deg + minutes / 60 + seconds / 3600
    if ref in ("S", "W"):
        value = -value
    return round(value, 6)


def get_date(exif):
    """Retourne la date de prise de vue au format ISO, ou None."""
    raw = (
        exif.get_ifd(EXIF_IFD).get(36867)   # DateTimeOriginal
        or exif.get_ifd(EXIF_IFD).get(36868)  # DateTimeDigitized
        or exif.get(306)                      # DateTime
    )
    if not raw:
        return None
    try:
        return datetime.strptime(str(raw).strip(), "%Y:%m:%d %H:%M:%S").isoformat(sep=" ")
    except ValueError:
        return str(raw)


def get_coordinates(exif):
    """Retourne (latitude, longitude) ou (None, None)."""
    gps = exif.get_ifd(GPS_IFD)
    if not gps or 2 not in gps or 4 not in gps:
        return None, None
    try:
        lat = dms_to_decimal(gps[2], gps.get(1, "N"))
        lon = dms_to_decimal(gps[4], gps.get(3, "E"))
        return lat, lon
    except (TypeError, ValueError, ZeroDivisionError):
        return None, None


def get_city(lat, lon):
    """Retourne le nom de la ville via OpenStreetMap (Nominatim), ou None."""
    try:
        geolocator = Nominatim(user_agent="photo_info_script")
        location = geolocator.reverse((lat, lon), language="fr", exactly_one=True, timeout=10)
        if not location:
            return None
        address = location.raw.get("address", {})
        for key in ("city", "town", "village", "municipality", "county", "state"):
            if key in address:
                return address[key]
    except GeopyError:
        pass
    return None


def analyze_photo(path):
    with Image.open(path) as img:
        exif = img.getexif()

    date = get_date(exif)
    lat, lon = get_coordinates(exif)
    city = get_city(lat, lon) if lat is not None else None

    return {
        "date": date,
        "latitude": lat,
        "longitude": lon,
        "ville": city,
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage : python photo_info.py chemin/vers/photo.jpg")
        sys.exit(1)

    try:
        result = analyze_photo(sys.argv[1])
    except FileNotFoundError:
        print(f"Fichier introuvable : {sys.argv[1]}")
        sys.exit(1)
    except OSError as e:
        print(f"Impossible d'ouvrir l'image : {e}")
        sys.exit(1)

    print(json.dumps(result, ensure_ascii=False, indent=2))
