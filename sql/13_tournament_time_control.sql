USE chess_scratch;

ALTER TABLE tournament
ADD COLUMN initial_time_seconds INT NOT NULL DEFAULT 600,
ADD COLUMN increment_seconds INT NOT NULL DEFAULT 5,
ADD CONSTRAINT chk_tournament_time
CHECK (
    initial_time_seconds > 0
    AND increment_seconds >= 0
);
