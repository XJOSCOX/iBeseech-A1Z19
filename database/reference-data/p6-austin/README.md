# Austin restricted Development city catalog

Historical preflight only. D226 rejected Austin-only rollout coverage. Use the [worldwide catalog](../p6-world/README.md) for the consolidated rollout.

This is proposed reference coverage for the two authorized Development testers. It includes 61 GeoNames populated places inside Census CBSA 12420, including Pflugerville, Austin, Round Rock, Cedar Park, Georgetown, Leander, Hutto, Buda, Kyle, San Marcos, Bastrop and Lockhart. The boundary covers the Austin-Round Rock-San Marcos metro. The loader's `US-TX` reference key describes this artifact only. The polygon does not cover all of Texas and grants no market eligibility.

## Provenance and licenses

- GeoNames `cities500.zip` was retrieved on November 30, 2026 (America/Chicago). The prepared `cities.tsv` retains unchanged source records with US/TX codes and feature class P whose public reference points fall inside the polygon, sorted by GeoNames ID. GeoNames data is licensed CC BY 4.0 and provided without warranty. [GeoNames data and attribution](https://download.geonames.org/export/dump/readme.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- The U.S. Census Bureau TIGERweb CBSA MapServer layer 15 supplies the ACS 2025 vintage Metropolitan Statistical Areas. The query selected GEOID `12420` in EPSG:4326. Geometry is unchanged and the output keeps the Census name and CBSA identifier and adds the application reference key. This is a repackaging of public U.S. Census Bureau geography. It carries no warranty or Census endorsement. [TIGERweb layer metadata](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/CBSA/MapServer/15?f=pjson) · [Census reuse and citation guidance](https://www2.census.gov/geo/pdfs/maps-data/data/tiger/tgrshp2023/TGRSHP2023_TechDoc.pdf#page=12)
- [Manifest](manifest.json) pins the original source download and prepared asset hashes. Keep the prepared files in UTF-8 with LF line endings. The candidate loader checks the prepared assets before generating staging SQL.

## Inactive import rehearsal

From the repository root, use Node to generate SQL after the candidate migrations exist:

```text
node database/scripts/prepare-location-catalog.mjs database/reference-data/p6-austin/manifest.json database/reference-data/p6-austin/cities.tsv database/reference-data/p6-austin/boundaries.geojson
```

Review the output and import only through the authorized migration operator. The generated transaction inserts an inactive catalog. After a separate hosted approval, the provider catalog and the backend's `DATING_LOCATION_CATALOG_VERSION` setting must both select the same version. Preserve the twelve Disabled market states and keep discovery and member publication closed.

This boundary has geographic integrity checks for the proposed test scope. It is statistical reference data for restricted Development and remains subject to owner review before hosted use.
