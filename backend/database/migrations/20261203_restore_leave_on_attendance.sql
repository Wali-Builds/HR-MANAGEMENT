-- Preserve approved leave requests while marking attended dates as not taken.
ALTER TABLE leave_request_days
    ADD COLUMN not_taken_at DATETIME DEFAULT NULL,
    ADD COLUMN not_taken_attendance_id BIGINT UNSIGNED DEFAULT NULL,
    ADD COLUMN balance_restored_units DECIMAL(10,2) NOT NULL DEFAULT 0,
    ADD KEY ix_leave_request_day_not_taken (not_taken_at, leave_request_id);
