"""Package pinned public reference inputs as deterministic gzip assets."""
import argparse
from collections import defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZipFile

GEONAMES_SHA = "a059822a281aff0e8cf2635d2f31b29a51cd83fd8437b48dad433528d26b5154"
NATURAL_EARTH_SHA = "57da82be755f4afccd8f3b14251bb2752f5df1395f47d2d86f817470c4a48862"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def encode_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def package(archive, boundary, destination):
    if digest(archive) != GEONAMES_SHA or digest(boundary) != NATURAL_EARTH_SHA:
        raise ValueError("Source checksums differ from the pinned catalog inputs")

    polygons = defaultdict(list)
    for feature in json.loads(boundary.read_bytes())["features"]:
        code = feature["properties"]["ISO_A2_EH"]
        if not re.fullmatch(r"[A-Z]{2}", code):
            continue
        geometry = feature["geometry"]
        coordinates = geometry["coordinates"]
        polygons[code].extend(
            [coordinates] if geometry["type"] == "Polygon" else coordinates
        )
    features = [
        {
            "type": "Feature",
            "properties": {"marketCode": code},
            "geometry": {"type": "MultiPolygon", "coordinates": rings},
        }
        for code, rings in sorted(polygons.items())
    ]
    with ZipFile(archive) as source:
        rows = [
            row.rstrip("\r\n").split("\t")
            for row in source.read("cities500.txt").decode().splitlines()
        ]
    if any(row[6] != "P" or row[8] not in polygons for row in rows):
        raise ValueError("A populated place lacks a geographic reference code")
    cities = "".join("\t".join(row[:2] + ["", ""] + row[4:11]) + "\n" for row in rows).encode()
    boundaries = encode_json({"type": "FeatureCollection", "features": features})
    destination.mkdir(parents=True, exist_ok=True)
    city_file = destination / "cities.tsv.gz"
    boundary_file = destination / "boundaries.geojson.gz"
    for path, data in ((city_file, cities), (boundary_file, boundaries)):
        with path.open("wb") as file, gzip.GzipFile(
            filename="", fileobj=file, mode="wb", mtime=0
        ) as out:
            out.write(data)
    manifest = {
        "version": "world-geonames-ne512-r1",
        "scope": sorted(polygons),
        "citySha256": digest(city_file),
        "boundarySha256": digest(boundary_file),
        "boundarySource": "Natural Earth 1:10m Admin 0 Map Units, distribution tag v5.1.2. ISO_A2_EH geographic references. Public domain.",
        "placeCount": len(rows),
        "placeCountryCount": len({row[8] for row in rows}),
        "geonamesArchiveSha256": GEONAMES_SHA,
        "naturalEarthSourceSha256": NATURAL_EARTH_SHA,
    }
    (destination / "manifest.json").write_bytes(
        (json.dumps(manifest, indent=2) + "\n").encode()
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geonames_archive", type=Path)
    parser.add_argument("natural_earth_geojson", type=Path)
    parser.add_argument("destination", type=Path)
    arguments = parser.parse_args()
    package(arguments.geonames_archive, arguments.natural_earth_geojson, arguments.destination)
