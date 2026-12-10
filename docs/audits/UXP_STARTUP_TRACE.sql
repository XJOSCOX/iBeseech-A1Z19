-- Run only on authorized local Perfetto traces. Output excludes identifiers and payloads.
INCLUDE PERFETTO MODULE android.startup.time_to_display;

CREATE PERFETTO VIEW ibeseech_audit_launch AS
SELECT
  s.ts, s.startup_type, t.time_to_initial_display AS ttid,
  t.time_to_full_display AS ttfd, t.upid
FROM android_startups s
JOIN android_startup_time_to_display t USING (startup_id)
WHERE s.package = 'com.ibeseech.app.dev';

SELECT
  startup_type,
  ROUND(ttid / 1e6, 1) AS ttid_ms,
  ROUND(ttfd / 1e6, 1) AS ttfd_ms,
  ROUND((
    SELECT SUM(MAX(0, MIN(sc.ts + sc.dur, l.ts + l.ttid) - MAX(sc.ts, l.ts)))
    FROM sched sc JOIN thread th USING (utid)
    WHERE th.upid = l.upid AND sc.dur > 0
      AND sc.ts < l.ts + l.ttid AND sc.ts + sc.dur > l.ts
  ) / 1e6, 1) AS app_cpu_to_ttid_ms,
  ROUND((
    SELECT SUM(MAX(0, MIN(sc.ts + sc.dur, l.ts + l.ttid) - MAX(sc.ts, l.ts)))
    FROM sched sc JOIN thread th USING (utid)
    WHERE th.upid = l.upid AND th.is_main_thread AND sc.dur > 0
      AND sc.ts < l.ts + l.ttid AND sc.ts + sc.dur > l.ts
  ) / 1e6, 1) AS main_cpu_to_ttid_ms
FROM ibeseech_audit_launch l;

SELECT
  l.startup_type,
  COUNT(fr.id) AS frames_to_ttfd,
  SUM(CASE WHEN fr.on_time_finish = 0 THEN 1 ELSE 0 END) AS app_deadline_misses,
  SUM(CASE WHEN fr.present_type = 'Late Present' THEN 1 ELSE 0 END) AS late_present,
  ROUND(AVG(fr.dur) / 1e6, 1) AS average_frame_duration_ms,
  ROUND(MAX(fr.dur) / 1e6, 1) AS max_frame_duration_ms
FROM ibeseech_audit_launch l
JOIN actual_frame_timeline_slice fr
  ON fr.upid = l.upid AND fr.ts >= l.ts AND fr.ts <= l.ts + l.ttfd
GROUP BY l.ts, l.startup_type;

SELECT
  s.name,
  ROUND((s.ts - l.ts) / 1e6, 1) AS from_launch_ms,
  ROUND(s.dur / 1e6, 1) AS duration_ms
FROM slice s
JOIN ibeseech_audit_launch l ON s.ts >= l.ts AND s.ts <= l.ts + COALESCE(l.ttfd, l.ttid + 1000000000)
WHERE s.dur >= 0 AND (s.name GLOB 'IB HTTP *' OR s.name IN (
  'IB bundled legal assets', 'IB session restore', 'IB auth availability',
  'IB location state', 'IB Discovery capabilities', 'IB Discovery page',
  'IB Capabilities decode', 'IB Discovery page decode'
))
ORDER BY s.ts;

-- Report the first visible Discover portrait independently of the projection TTFD.
WITH launches AS (
  SELECT ts, upid, LEAD(ts) OVER (ORDER BY ts) AS next_launch FROM ibeseech_audit_launch
),
first_portraits AS (
  SELECT l.ts, l.upid, MIN(s.ts) AS first_draw
  FROM launches l
  JOIN thread th ON th.upid = l.upid AND th.is_main_thread
  JOIN thread_track tt ON tt.utid = th.utid
  JOIN slice s ON s.track_id = tt.id AND s.name = 'IB Discovery portrait first draw'
  WHERE s.ts BETWEEN l.ts AND MIN(COALESCE(l.next_launch, l.ts + 15000000000), l.ts + 15000000000)
  GROUP BY l.ts, l.upid
)
SELECT s.name, ROUND((s.ts - f.ts) / 1e6, 1) AS from_launch_ms, ROUND(s.dur / 1e6, 1) AS duration_ms
FROM first_portraits f
JOIN slice s ON s.ts BETWEEN f.ts AND f.first_draw
WHERE s.dur >= 0 AND s.name IN (
  'IB Discovery portrait authorization', 'IB Discovery portrait download',
  'IB Discovery portrait decode', 'IB Discovery portrait first draw'
)
ORDER BY f.ts, s.ts;

-- Failure markers may precede a successful recovery or occur without any first draw.
SELECT
  s.name,
  ROUND((s.ts - l.ts) / 1e6, 1) AS from_launch_ms
FROM ibeseech_audit_launch l
JOIN thread th ON th.upid = l.upid AND th.is_main_thread
JOIN thread_track tt ON tt.utid = th.utid
JOIN slice s ON s.track_id = tt.id AND s.ts BETWEEN l.ts AND l.ts + 15000000000
WHERE s.name GLOB 'IB Discovery initial read *'
  OR s.name GLOB 'IB Discovery portrait failure *'
ORDER BY l.ts, s.ts;
