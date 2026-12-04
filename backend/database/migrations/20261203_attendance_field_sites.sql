CREATE TABLE attendance_field_sites (
    field_site_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    company_id BIGINT UNSIGNED NOT NULL,
    branch_id BIGINT UNSIGNED DEFAULT NULL,
    site_code VARCHAR(80) NOT NULL,
    site_name VARCHAR(150) NOT NULL,
    latitude DECIMAL(10,7) NOT NULL,
    longitude DECIMAL(10,7) NOT NULL,
    geofence_radius_meters INT UNSIGNED NOT NULL DEFAULT 150,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (field_site_id),
    UNIQUE KEY uq_attendance_field_site_code (company_id, site_code),
    KEY ix_attendance_field_site_branch (company_id, branch_id, is_active),
    CONSTRAINT fk_attendance_field_site_company FOREIGN KEY (company_id)
        REFERENCES companies (company_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attendance_field_site_branch FOREIGN KEY (branch_id)
        REFERENCES branches (branch_id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE employee_attendance_work_modes (
    work_mode_assignment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    company_id BIGINT UNSIGNED NOT NULL,
    employee_id BIGINT UNSIGNED NOT NULL,
    work_mode ENUM('REMOTE', 'SITE') NOT NULL,
    field_site_id BIGINT UNSIGNED DEFAULT NULL,
    effective_from DATE NOT NULL,
    effective_to DATE DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (work_mode_assignment_id),
    KEY ix_employee_attendance_work_mode (company_id, employee_id, effective_from, effective_to, is_active),
    KEY ix_attendance_work_mode_site (field_site_id, effective_from, effective_to, is_active),
    CONSTRAINT fk_attendance_work_mode_company FOREIGN KEY (company_id)
        REFERENCES companies (company_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attendance_work_mode_employee FOREIGN KEY (employee_id)
        REFERENCES employees (employee_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attendance_work_mode_site FOREIGN KEY (field_site_id)
        REFERENCES attendance_field_sites (field_site_id) ON DELETE RESTRICT ON UPDATE CASCADE
);
