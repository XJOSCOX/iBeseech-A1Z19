import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';

const [manifestPath, citiesPath, boundariesPath] = process.argv.slice(2);
if (!manifestPath || !citiesPath || !boundariesPath) {
  throw new Error(
    'Usage: node prepare-location-catalog.mjs manifest.json cities.tsv boundaries.geojson',
  );
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const citiesBytes = readFileSync(citiesPath);
const boundariesBytes = readFileSync(boundariesPath);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hasControl = (value) =>
  [...value].some((character) => character < ' ' || character === '\x7f');
const allowedCountries = new Set([
  'US',
  'CA',
  'GB',
  'FR',
  'HT',
  'AU',
  'DO',
  'MX',
  'ES',
  'BE',
  'CH',
  'NZ',
]);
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
    (code) =>
      !marketPattern.test(code) || !allowedCountries.has(code.slice(0, 2)),
  )
) {
  throw new Error('Catalog provenance or reviewed scope is invalid');
}

const boundaries = JSON.parse(boundariesBytes.toString('utf8'));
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
    throw new Error('Invalid or duplicate reviewed market boundary');
  }
  markets.set(market, feature.geometry);
}
if (markets.size !== manifest.scope.length) {
  throw new Error('Every reviewed market needs exactly one boundary');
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
     extensions.st_multi(extensions.st_geomfromgeojson(${literal(JSON.stringify(geometry))})));`,
  );
}
const cityIds = new Set();
for (const row of citiesBytes.toString('utf8').split(/\r?\n/u)) {
  if (!row) continue;
  const [id, name, , , latitude, longitude, feature, , country, , region] =
    row.split('\t');
  if (feature !== 'P' || !allowedCountries.has(country)) continue;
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
  const center = `extensions.st_setsrid(extensions.st_makepoint(${Number(longitude)},${Number(latitude)}),4326)`;
  statements.push(
    `INSERT INTO ibeseech.location_city_reference
     SELECT ${version},${id},${literal(market)},${literal(label)},${center}::extensions.geography
     FROM ibeseech.location_market_reference m WHERE m.version=${version} AND m.market_code=${literal(market)}
     AND extensions.st_containsproperly(m.boundary,${center});`,
  );
  cityIds.add(id);
}
if (!cityIds.size)
  throw new Error('No places fall within the reviewed coverage list');
statements.push(
  `DO $$ BEGIN IF EXISTS (
    SELECT 1 FROM ibeseech.location_market_reference m WHERE m.version=${version}
    AND NOT EXISTS (SELECT 1 FROM ibeseech.location_city_reference c WHERE c.version=m.version AND c.market_code=m.market_code)
  ) THEN RAISE EXCEPTION 'A reviewed boundary has no in-scope places'; END IF; END $$;`,
  'COMMIT;',
);
process.stdout.write(statements.join('\n') + '\n');
