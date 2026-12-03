-- Match the geography operand in location_coarse_market so PostGIS can
-- prefilter candidate boundaries before its exact distance predicate.
CREATE INDEX location_market_boundary_geography_gist
  ON ibeseech.location_market_reference USING gist (
    (boundary::extensions.geography) extensions.gist_geography_ops
  );
