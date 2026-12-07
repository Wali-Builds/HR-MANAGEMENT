import {
  type PoolConnection
} from "mariadb";

import { env } from "../../config/env.js";

import {
  databasePool
} from "../../database/pool.js";

import type {
  AuthContext,
  AuthUserRow,
  AuthorizationData,
  DatabaseId,
  RequestMetadata
} from "./auth.types.js";

function idToString(
  value: DatabaseId | null
): string | null {
  if (value === null) {
    return null;
  }

  return String(value);
}

function databaseBoolean(
  value: number | boolean
): boolean {
  return value === true || Number(value) === 1;
}

export async function findUserByIdentifier(
  identifier: string
): Promise<AuthUserRow | null> {
  const rows = await databasePool.query(
    `
      SELECT
          user_id,
          company_id,
          employee_id,
          username,
          email,
          password_hash,
          is_platform_admin,
          is_active,
          is_email_verified,
          must_change_password,
          failed_login_attempts,
          locked_until
      FROM users
      WHERE deleted_at IS NULL
        AND (
            username = ?
            OR email = ?
        )
      LIMIT 1
    `,
    [
      identifier,
      identifier
    ]
  );

  return (
    rows[0] as AuthUserRow | undefined
  ) ?? null;
}

export async function loadAuthorization(
  userId: DatabaseId,
  isPlatformAdmin: boolean
): Promise<AuthorizationData> {
  const roleRows = await databasePool.query(
    `
      SELECT DISTINCT
          r.role_code
      FROM user_roles ur
      INNER JOIN roles r
          ON r.role_id = ur.role_id
      WHERE ur.user_id = ?
        AND ur.is_active = 1
        AND r.is_active = 1
        AND (
            ur.expires_at IS NULL
            OR ur.expires_at > CURRENT_TIMESTAMP
        )
      ORDER BY r.role_code
    `,
    [userId]
  );

  const roleCodes = roleRows.map(
    (row: unknown) =>
      String(
        (
          row as {
            role_code: string;
          }
        ).role_code
      )
  );

  let permissionRows: unknown[];

  if (isPlatformAdmin) {
    permissionRows =
      await databasePool.query(
        `
          SELECT permission_code
          FROM permissions
          ORDER BY permission_code
        `
      );
  } else {
    permissionRows =
      await databasePool.query(
        `
          SELECT DISTINCT
              p.permission_code
          FROM user_roles ur
          INNER JOIN roles r
              ON r.role_id = ur.role_id
          INNER JOIN role_permissions rp
              ON rp.role_id = r.role_id
          INNER JOIN permissions p
              ON p.permission_id =
                 rp.permission_id
          WHERE ur.user_id = ?
            AND ur.is_active = 1
            AND r.is_active = 1
            AND (
                ur.expires_at IS NULL
                OR ur.expires_at >
                   CURRENT_TIMESTAMP
            )
          ORDER BY p.permission_code
        `,
        [userId]
      );
  }

  const permissions = permissionRows.map(
    (row: unknown) =>
      String(
        (
          row as {
            permission_code: string;
          }
        ).permission_code
      )
  );

  // edited by wali: Resolve branch scope only from active Branch Admin assignments.
  const branchRows = await databasePool.query(
    `
      SELECT DISTINCT employee_assignment.branch_id AS branch_id
      FROM user_roles ur
      INNER JOIN roles r
          ON r.role_id = ur.role_id
      INNER JOIN role_permissions rp
          ON rp.role_id = r.role_id
      INNER JOIN permissions p
          ON p.permission_id = rp.permission_id
      INNER JOIN users assigned_user
          ON assigned_user.user_id = ur.user_id
      LEFT JOIN employee_assignments employee_assignment
          ON employee_assignment.assignment_id = (
            SELECT ea.assignment_id
            FROM employee_assignments ea
            WHERE ea.employee_id = assigned_user.employee_id
              AND ea.is_current = 1
            ORDER BY ea.effective_from DESC, ea.assignment_id DESC
            LIMIT 1
          )
      INNER JOIN branches b
          ON b.branch_id = employee_assignment.branch_id
         AND b.company_id = ur.company_id
         AND b.is_active = 1
         AND b.deleted_at IS NULL
      WHERE ur.user_id = ?
        AND employee_assignment.branch_id IS NOT NULL
        AND ur.company_id = (SELECT u.company_id FROM users u WHERE u.user_id = ?)
        AND ur.is_active = 1
        AND r.is_active = 1
        AND p.permission_code = 'BRANCH_ADMIN'
        AND (
            ur.expires_at IS NULL
            OR ur.expires_at > CURRENT_TIMESTAMP
        )
      ORDER BY branch_id
    `,
    [userId, userId]
  );

  const branchIds = branchRows.map((row: unknown) =>
    String((row as { branch_id: DatabaseId }).branch_id)
  );

  const departmentRows = await databasePool.query(
    `
      SELECT DISTINCT employee_assignment.department_id AS department_id
      FROM user_roles ur
      INNER JOIN roles r
          ON r.role_id = ur.role_id
      INNER JOIN role_permissions rp
          ON rp.role_id = r.role_id
      INNER JOIN permissions p
          ON p.permission_id = rp.permission_id
      INNER JOIN users assigned_user
          ON assigned_user.user_id = ur.user_id
      LEFT JOIN employee_assignments employee_assignment
          ON employee_assignment.assignment_id = (
            SELECT ea.assignment_id
            FROM employee_assignments ea
            WHERE ea.employee_id = assigned_user.employee_id
              AND ea.is_current = 1
            ORDER BY ea.effective_from DESC, ea.assignment_id DESC
            LIMIT 1
          )
      INNER JOIN departments d
          ON d.department_id = employee_assignment.department_id
         AND d.company_id = ur.company_id
         AND d.is_active = 1
         AND d.deleted_at IS NULL
      WHERE ur.user_id = ?
        AND employee_assignment.department_id IS NOT NULL
        AND ur.company_id = (SELECT u.company_id FROM users u WHERE u.user_id = ?)
        AND ur.is_active = 1
        AND r.is_active = 1
        AND p.permission_code = 'DEPARTMENT_ADMIN'
        AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
      ORDER BY department_id
    `,
    [userId, userId]
  );

  const departmentIds = departmentRows.map((row: unknown) =>
    String((row as { department_id: DatabaseId }).department_id)
  );

  // edited by wali: Expand the Branch Admin marker only for branch-bound assignments.
  if (
    branchIds.length > 0 &&
    permissions.some((permission) => permission.toUpperCase() === "BRANCH_ADMIN")
  ) {
    permissions.push(
      "branch.view",
      "department.view",
      "department.manage",
      "designation.view",
      "designation.manage",
      "position.view",
      "position.manage",
      "employee.view_all",
      "employee.create",
      "employee.update",
      "leave.period.view",
      "leave.request.view",
      "leave.request.approve",
      "leave.balance.view",
      // edited by wali: Initialization has a dedicated permission so adjustment/recalculation stays denied.
      "leave.balance.initialize"
    );
  }

  // Department Admin receives the same actions as Branch Admin, limited to assigned departments.
  if (
    departmentIds.length > 0 &&
    permissions.some((permission) => permission.toUpperCase() === "DEPARTMENT_ADMIN")
  ) {
    permissions.push(
      "department.view",
      "department.manage",
      "designation.view",
      "designation.manage",
      "position.view",
      "position.manage",
      "employee.view_all",
      "employee.view_self",
      "employee.create",
      "employee.update",
      "leave.period.view",
      "leave.request.view",
      "leave.request.approve",
      "leave.balance.view",
      "leave.balance.initialize",
      "attendance.view",
      "attendance.finalize",
      "attendance.adjustment.view",
      "attendance.adjustment.manage",
      "attendance.adjustment.approve",
      // Department Admins can assign remote and site attendance for employees in their departments.
      "attendance.work_mode.manage"
    );
  }

  return {
    roleCodes,
    permissions,
    branchIds,
    departmentIds
  };
}

// edited by wali: Detect users whose assigned role was deactivated so login can show the role-specific message.
export async function hasAssignmentToInactiveRole(
  userId: DatabaseId
): Promise<boolean> {
  const rows = await databasePool.query(
    `
      SELECT 1 AS has_inactive_role
      FROM user_roles ur
      INNER JOIN roles r
          ON r.role_id = ur.role_id
      WHERE ur.user_id = ?
        AND r.is_active = 0
        AND (
            ur.expires_at IS NULL
            OR ur.expires_at > CURRENT_TIMESTAMP
        )
      LIMIT 1
    `,
    [userId]
  );

  return rows.length > 0;
}

export async function recordFailedLogin(
  user: AuthUserRow,
  nextAttemptCount: number,
  lockedUntil: Date | null,
  metadata: RequestMetadata
): Promise<void> {
  const connection =
    await databasePool.getConnection();

  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    await connection.query(
      `
        UPDATE users
        SET
            failed_login_attempts = ?,
            locked_until = ?
        WHERE user_id = ?
      `,
      [
        nextAttemptCount,
        lockedUntil,
        user.user_id
      ]
    );

    await connection.query(
      `
        INSERT INTO activity_logs (
            company_id,
            user_id,
            module_name,
            action_name,
            table_name,
            record_id,
            new_values,
            request_method,
            request_path,
            ip_address,
            user_agent
        )
        VALUES (
            ?,
            ?,
            'auth',
            'login_failed',
            'users',
            ?,
            ?,
            'POST',
            '/api/v1/auth/login',
            ?,
            ?
        )
      `,
      [
        user.company_id,
        user.user_id,
        String(user.user_id),
        JSON.stringify({
          failedLoginAttempts:
            nextAttemptCount,

          lockedUntil:
            lockedUntil?.toISOString() ??
            null
        }),
        metadata.ipAddress,
        metadata.userAgent
      ]
    );

    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }

    throw error;
  } finally {
    connection.release();
  }
}

export async function createSuccessfulSession(
  user: AuthUserRow,
  refreshTokenHash: string,
  refreshTokenExpiresAt: Date,
  metadata: RequestMetadata,
  deviceName: string | null
): Promise<string> {
  const connection =
    await databasePool.getConnection();

  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const sessionResult =
      await connection.query(
        `
          INSERT INTO user_sessions (
              user_id,
              refresh_token_hash,
              ip_address,
              user_agent,
              device_name,
              expires_at
          )
          VALUES (?, ?, ?, ?, ?, ?)
        `,
        [
          user.user_id,
          refreshTokenHash,
          metadata.ipAddress,
          metadata.userAgent,
          deviceName,
          refreshTokenExpiresAt
        ]
      );

    const sessionId = String(
      sessionResult.insertId
    );

    await connection.query(
      `
        UPDATE users
        SET
            failed_login_attempts = 0,
            locked_until = NULL,
            last_login_at =
                CURRENT_TIMESTAMP
        WHERE user_id = ?
      `,
      [user.user_id]
    );

    await connection.query(
      `
        INSERT INTO activity_logs (
            company_id,
            user_id,
            module_name,
            action_name,
            table_name,
            record_id,
            new_values,
            request_method,
            request_path,
            ip_address,
            user_agent
        )
        VALUES (
            ?,
            ?,
            'auth',
            'login_success',
            'user_sessions',
            ?,
            ?,
            'POST',
            '/api/v1/auth/login',
            ?,
            ?
        )
      `,
      [
        user.company_id,
        user.user_id,
        sessionId,
        JSON.stringify({
          sessionId,
          deviceName,
          expiresAt:
            refreshTokenExpiresAt
              .toISOString()
        }),
        metadata.ipAddress,
        metadata.userAgent
      ]
    );

    await connection.commit();
    transactionStarted = false;

    return sessionId;
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }

    throw error;
  } finally {
    connection.release();
  }
}

export async function getAuthenticatedContext(
  userId: string,
  sessionId: string
): Promise<AuthContext | null> {
  const rows = await databasePool.query(
    `
      SELECT
          u.user_id,
          u.company_id,
          u.employee_id,
          u.username,
          u.email,
          u.is_platform_admin,
          u.is_email_verified,
          u.must_change_password
      FROM user_sessions s
      INNER JOIN users u
          ON u.user_id = s.user_id
      WHERE s.session_id = ?
        AND s.user_id = ?
        AND s.revoked_at IS NULL
        AND s.expires_at >
            CURRENT_TIMESTAMP
        AND u.is_active = 1
        AND u.deleted_at IS NULL
      LIMIT 1
    `,
    [
      sessionId,
      userId
    ]
  );

  const user = rows[0] as
    | {
        user_id: DatabaseId;
        company_id: DatabaseId | null;
        employee_id: DatabaseId | null;
        username: string;
        email: string | null;
        is_platform_admin: number | boolean;
        is_email_verified: number | boolean;
        must_change_password: number | boolean;
      }
    | undefined;

  if (!user) {
    return null;
  }

  const isPlatformAdmin =
    databaseBoolean(
      user.is_platform_admin
    );

  const authorization =
    await loadAuthorization(
      user.user_id,
      isPlatformAdmin
    );

  return {
    userId:
      String(user.user_id),

    sessionId,

    companyId:
      idToString(user.company_id),

    employeeId:
      idToString(user.employee_id),

    username:
      user.username,

    email:
      user.email,

    isPlatformAdmin,

    isEmailVerified:
      databaseBoolean(
        user.is_email_verified
      ),

    mustChangePassword:
      databaseBoolean(
        user.must_change_password
      ),

    roleCodes:
      authorization.roleCodes,

    permissions:
      authorization.permissions,

    branchIds:
      authorization.branchIds,

    departmentIds:
      authorization.departmentIds
  };
}
