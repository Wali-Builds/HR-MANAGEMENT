import { Router, type Request, type Response } from "express";
import { authenticate } from "../../common/middleware/authenticate.middleware.js";
import { requireAnyPermission } from "../../common/middleware/authorization.middleware.js";
import { requireCompletedPasswordChange } from "../../common/middleware/password-change.middleware.js";
import { validateRequest } from "../../common/middleware/validate.middleware.js";
import { asyncHandler } from "../../common/utils/async-handler.js";
import { sendSuccess } from "../../common/utils/api-response.js";
import type { AuthContext } from "../auth/auth.types.js";
import {
  assignEmployeeAttendanceWorkMode,
  createAttendanceFieldSite,
  deactivateEmployeeAttendanceWorkMode,
  getSelfAttendanceWorkMode,
  listCompanyAttendanceWorkModes,
  listAttendanceFieldSites,
  listEmployeeAttendanceWorkModes,
  updateEmployeeAttendanceWorkMode,
  updateAttendanceFieldSite,
} from "./attendance-field.service.js";
import {
  assignEmployeeWorkModeRequestSchema,
  createFieldSiteRequestSchema,
  deactivateEmployeeWorkModeRequestSchema,
  getSelfWorkModeRequestSchema,
  listCompanyWorkModesRequestSchema,
  listEmployeeWorkModesRequestSchema,
  listFieldSitesRequestSchema,
  updateEmployeeWorkModeRequestSchema,
  updateFieldSiteRequestSchema,
} from "./attendance-field.schema.js";

function authContext(response: Response): AuthContext {
  const auth = response.locals.auth as AuthContext | undefined;
  if (!auth) throw new Error("AUTHENTICATION_REQUIRED");
  return auth;
}

export const attendanceFieldRouter = Router();
attendanceFieldRouter.use(authenticate, requireCompletedPasswordChange);

attendanceFieldRouter.get(
  "/field-sites",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(listFieldSitesRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const result = await listAttendanceFieldSites(authContext(response));
    sendSuccess(response, { message: "Attendance field sites retrieved successfully", data: result });
  }),
);

attendanceFieldRouter.post(
  "/field-sites",
  requireAnyPermission("biometric.manage", "attendance.manage"),
  validateRequest(createFieldSiteRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as { body: Parameters<typeof createAttendanceFieldSite>[0] };
    const fieldSite = await createAttendanceFieldSite(validated.body, authContext(response));
    response.status(201);
    sendSuccess(response, { message: "Attendance field site created successfully", data: { fieldSite } });
  }),
);

attendanceFieldRouter.patch(
  "/field-sites/:fieldSiteId",
  requireAnyPermission("biometric.manage", "attendance.manage"),
  validateRequest(updateFieldSiteRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as {
      params: { fieldSiteId: string };
      body: Parameters<typeof updateAttendanceFieldSite>[1];
    };
    const fieldSite = await updateAttendanceFieldSite(validated.params.fieldSiteId, validated.body, authContext(response));
    sendSuccess(response, { message: "Attendance field site updated successfully", data: { fieldSite } });
  }),
);

attendanceFieldRouter.get(
  "/self/work-mode",
  requireAnyPermission("employee.view_self", "attendance.manage"),
  validateRequest(getSelfWorkModeRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const result = await getSelfAttendanceWorkMode(authContext(response));
    sendSuccess(response, { message: "Attendance work mode retrieved successfully", data: result });
  }),
);

attendanceFieldRouter.get(
  "/work-modes",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(listCompanyWorkModesRequestSchema),
  asyncHandler(async (request: Request, response: Response) => {
    const validated = response.locals.validated as { query: { workMode?: "REMOTE" | "SITE" } };
    const result = await listCompanyAttendanceWorkModes(validated.query.workMode, authContext(response));
    sendSuccess(response, { message: "Attendance work modes retrieved successfully", data: result });
  }),
);

attendanceFieldRouter.get(
  "/employees/:employeeId/attendance-work-modes",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(listEmployeeWorkModesRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as { params: { employeeId: string } };
    const result = await listEmployeeAttendanceWorkModes(validated.params.employeeId, authContext(response));
    sendSuccess(response, { message: "Employee attendance work-mode assignments retrieved successfully", data: result });
  }),
);

attendanceFieldRouter.post(
  "/employees/:employeeId/attendance-work-modes",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(assignEmployeeWorkModeRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as {
      params: { employeeId: string };
      body: Parameters<typeof assignEmployeeAttendanceWorkMode>[1];
    };
    const assignment = await assignEmployeeAttendanceWorkMode(validated.params.employeeId, validated.body, authContext(response));
    response.status(201);
    sendSuccess(response, { message: "Employee attendance work mode assigned successfully", data: { assignment } });
  }),
);

attendanceFieldRouter.patch(
  "/employees/:employeeId/attendance-work-modes/:assignmentId",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(updateEmployeeWorkModeRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as {
      params: { employeeId: string; assignmentId: string };
      body: Parameters<typeof updateEmployeeAttendanceWorkMode>[2];
    };
    const assignment = await updateEmployeeAttendanceWorkMode(
      validated.params.employeeId,
      validated.params.assignmentId,
      validated.body,
      authContext(response),
    );
    sendSuccess(response, { message: "Employee attendance work-mode assignment updated successfully", data: { assignment } });
  }),
);

attendanceFieldRouter.delete(
  "/employees/:employeeId/attendance-work-modes/:assignmentId",
  requireAnyPermission("biometric.manage", "attendance.manage", "attendance.work_mode.manage"),
  validateRequest(deactivateEmployeeWorkModeRequestSchema),
  asyncHandler(async (_request: Request, response: Response) => {
    const validated = response.locals.validated as { params: { employeeId: string; assignmentId: string } };
    const result = await deactivateEmployeeAttendanceWorkMode(validated.params.employeeId, validated.params.assignmentId, authContext(response));
    sendSuccess(response, { message: "Employee attendance work-mode assignment deactivated", data: result });
  }),
);
