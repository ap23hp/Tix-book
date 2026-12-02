-- Re-send ONE dead-lettered email job (decision 089). Run by hand in Neon's
-- SQL editor, production branch, only after the read-only SELECT in
-- decision 089 has shown the job and its booking.
--
-- Why not pg-boss's redrive(): it only moves dead letter jobs that haven't
-- run yet, and our dead letter worker completes each one after reporting
-- it. This does what redrive() does for one job: a new job in the queue it
-- came from (source_name), same data ({ bookingId }), with that queue's
-- current retry settings. If it fails again, it returns to the dead letter
-- queue as before.
--
-- Replace DEAD-LETTER-JOB-ID with the dead letter job's id. It only matches
-- a dead letter job that has finished (completed, or failed after its own
-- retries), so running it twice by mistake re-sends twice: check first.
-- RETURNING shows the new job; no row means nothing was re-sent.
-- Tested by jobs.test.ts ("the documented re-send SQL").
INSERT INTO pgboss.job (
  name, data, retry_limit, retry_delay, retry_backoff, retry_delay_max,
  expire_seconds, deletion_seconds, keep_until, policy, dead_letter,
  heartbeat_seconds, source_root_id
)
SELECT
  q.name, d.data, q.retry_limit, q.retry_delay, q.retry_backoff,
  q.retry_delay_max, q.expire_seconds, q.deletion_seconds,
  now() + q.retention_seconds * interval '1 second', q.policy, q.dead_letter,
  q.heartbeat_seconds, COALESCE(d.source_root_id, d.source_id)
FROM pgboss.job d
JOIN pgboss.queue q ON q.name = d.source_name
WHERE d.name = 'email.dead-letter'
  AND d.id = 'DEAD-LETTER-JOB-ID'
  AND d.state IN ('completed', 'failed')
RETURNING id, name, data;
