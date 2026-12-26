-- Run ONCE on an existing database, BEFORE deploying the new backend.
-- Back up first. The old backend keeps working after this runs.

ALTER TABLE users
  ADD COLUMN password_reset_attempts INT NOT NULL DEFAULT 0;

ALTER TABLE rating_review
  ADD COLUMN job_id INT NULL;

-- Link each old rating to the first completed job between the same two
-- people. Only the earliest rating per pair is linked; others stay NULL and
-- still count towards averages.
UPDATE rating_review rr
JOIN (
  SELECT MIN(id) AS rating_id FROM rating_review GROUP BY reviewer_id, reviewee_id
) first_rating ON first_rating.rating_id = rr.id
JOIN (
  SELECT sr.requester_id, w.user_id AS worker_user_id, MIN(j.id) AS job_id
  FROM job j
  JOIN service_request sr ON sr.id = j.request_id
  JOIN worker w ON w.id = j.worker_id
  WHERE LOWER(j.status) = 'completed'
  GROUP BY sr.requester_id, w.user_id
) done
  ON (rr.reviewer_id = done.requester_id AND rr.reviewee_id = done.worker_user_id)
  OR (rr.reviewer_id = done.worker_user_id AND rr.reviewee_id = done.requester_id)
SET rr.job_id = done.job_id;

ALTER TABLE rating_review
  ADD UNIQUE KEY uq_rating_job_reviewer (job_id, reviewer_id);
