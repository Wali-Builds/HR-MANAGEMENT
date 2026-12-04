-- added by wali: Speed up the attendance summary lookup for approved leave on one date.
CREATE INDEX ix_leave_request_days_date_request
    ON leave_request_days (leave_date, leave_request_id);
