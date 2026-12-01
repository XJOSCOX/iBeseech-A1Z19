import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';

const [manifestPath, citiesPath, boundariesPath] = process.argv.slice(2);
if (!manifestPath || !citiesPath || !boundariesPath) {
  throw new Error(
    'Usage: node prepare-location-catalog.mjs manifest.json cities.tsv[.gz] boundaries.geojson[.gz]',
  );
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const citiesBytes = readFileSync(citiesPath);
const boundariesBytes = readFileSync(boundariesPath);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hasControl = (value) =>
  [...value].some((character) => character < ' ' || character === '\x7f');
const decompress = (path, bytes) =>
  (path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8');
const marketPattern = /^[A-Z]{2}(?:-[A-Z0-9-]{1,40})?$/;
if (
  !/^[a-zA-Z0-9.-]{1,80}$/.test(manifest.version) ||
  manifest.citySha256 !== hash(citiesBytes) ||
  manifest.boundarySha256 !== hash(boundariesBytes) ||
  typeof manifest.boundarySource !== 'string' ||
  manifest.boundarySource.length < 1 ||
  manifest.boundarySource.length > 300 ||
  hasControl(manifest.boundarySource) ||
  !Array.isArray(manifest.scope) ||
  !manifest.scope.length ||
  new Set(manifest.scope).size !== manifest.scope.length ||
  manifest.scope.some(
    (code) => typeof code !== 'string' || !marketPattern.test(code),
  )
) {
  throw new Error('Catalog provenance or reviewed scope is invalid');
}

const boundaries = JSON.parse(decompress(boundariesPath, boundariesBytes));
const markets = new Map();
if (
  boundaries.type !== 'FeatureCollection' ||
  !Array.isArray(boundaries.features)
) {
  throw new Error('Expected a reviewed GeoJSON FeatureCollection');
}
for (const feature of boundaries.features) {
  const market = feature.properties?.marketCode;
  if (
    !manifest.scope.includes(market) ||
    markets.has(market) ||
    !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)
  ) {
    throw new Error('Invalid or duplicate reviewed geographic boundary');
  }
  markets.set(market, feature.geometry);
}
if (markets.size !== manifest.scope.length) {
  throw new Error('Every reviewed reference code needs exactly one boundary');
}

const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
const version = literal(manifest.version);
const statements = [
  'BEGIN;',
  'SET LOCAL standard_conforming_strings=on;',
  `INSERT INTO ibeseech.location_catalog(version,city_sha256,boundary_sha256,boundary_source)
   VALUES (${version},${literal(manifest.citySha256)},${literal(manifest.boundarySha256)},${literal(manifest.boundarySource)});`,
];
for (const [market, geometry] of markets) {
  statements.push(
    `INSERT INTO ibeseech.location_market_reference VALUES (${version},${literal(market)},
     extensions.st_multi(extensions.st_collectionextract(
       extensions.st_makevalid(extensions.st_geomfromgeojson(${literal(JSON.stringify(geometry))})),3)));`,
  );
}
const cityIds = new Set();
const csvText = (value) => '"' + value.replaceAll('"', '""') + '"';
statements.push(
  'CREATE TEMP TABLE catalog_city (id integer PRIMARY KEY, region text, label text, lon double precision, lat double precision) ON COMMIT DROP;',
  'COPY catalog_city (id, region, label, lon, lat) FROM STDIN WITH (FORMAT csv);',
);
for (const row of decompress(citiesPath, citiesBytes).split(/\r?\n/u)) {
  if (!row) continue;
  const [id, name, , , latitude, longitude, feature, , country, , region] =
    row.split('\t');
  if (feature !== 'P' || !/^[A-Z]{2}$/.test(country)) continue;
  const subdivision = country + '-' + region;
  const market = markets.has(subdivision) ? subdivision : country;
  if (!markets.has(market)) continue;
  if (
    !/^[1-9]\d{0,8}$/.test(id) ||
    cityIds.has(id) ||
    !name ||
    hasControl(name) ||
    !latitude?.trim() ||
    !longitude?.trim() ||
    !(Number(latitude) >= -90 && Number(latitude) <= 90) ||
    !(Number(longitude) >= -180 && Number(longitude) <= 180)
  )
    throw new Error('Invalid or duplicate populated-place record');

  const label =
    `${name} (${region && region !== '00' ? subdivision : country})`.slice(
      0,
      160,
    );
  statements.push(
    [
      id,
      csvText(market),
      csvText(label),
      Number(longitude),
      Number(latitude),
    ].join(','),
  );
  cityIds.add(id);
}
if (
  !cityIds.size ||
  (manifest.placeCount !== undefined && cityIds.size !== manifest.placeCount)
)
  throw new Error('Place count does not match the reviewed catalog');
statements.push(
  '\\.',
  `INSERT INTO ibeseech.location_city_reference (version,geoname_id,market_code,label,center)
     SELECT ${version},id,region,label,extensions.st_setsrid(extensions.st_makepoint(lon,lat),4326)::extensions.geography
     FROM catalog_city;`,
  'COMMIT;',
);
process.stdout.write(statements.join('\n') + '\n');
