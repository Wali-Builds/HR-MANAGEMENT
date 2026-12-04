import { z } from "zod";

const idSchema = z.string().trim().regex(/^[1-9]\d*$/, "ID must be a positive integer");
const latitudeSchema = z.coerce.number().min(-90).max(90);
const longitudeSchema = z.coerce.number().min(-180).max(180);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD").refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Enter a valid calendar date");

const siteFields = {
  branchId: idSchema.nullable().optional(),
  siteCode: z.string().trim().min(1).max(80),
  siteName: z.string().trim().min(2).max(150),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  geofenceRadiusMeters: z.coerce.number().int().min(25).max(5000).default(150),
  isActive: z.boolean().default(true),
};

export const listFieldSitesRequestSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({}).passthrough(),
  query: z.object({}).passthrough(),
});

export const createFieldSiteRequestSchema = z.object({
  body: z.object(siteFields).strict(),
  params: z.object({}).passthrough(),
  query: z.object({}).passthrough(),
});

export const updateFieldSiteRequestSchema = z.object({
  body: z.object({
    branchId: idSchema.nullable().optional(),
    siteCode: siteFields.siteCode.optional(),
    siteName: siteFields.siteName.optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    geofenceRadiusMeters: z.coerce.number().int().min(25).max(5000).optional(),
    isActive: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required"),
  params: z.object({ fieldSiteId: idSchema }),
  query: z.object({}).passthrough(),
});

export const listEmployeeWorkModesRequestSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({ employeeId: idSchema }),
  query: z.object({}).passthrough(),
});

export const listCompanyWorkModesRequestSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({}).passthrough(),
  query: z.object({ workMode: z.enum(["REMOTE", "SITE"]).optional() }).passthrough(),
});

export const getSelfWorkModeRequestSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({}).passthrough(),
  query: z.object({}).passthrough(),
});

export const deactivateEmployeeWorkModeRequestSchema = z.object({
  body: z.object({}).passthrough(),
  params: z.object({ employeeId: idSchema, assignmentId: idSchema }),
  query: z.object({}).passthrough(),
});

const workModeBodySchema = z.object({
    workMode: z.enum(["REMOTE", "SITE"]),
    fieldSiteId: idSchema.nullable().optional(),
    effectiveFrom: dateSchema,
    effectiveTo: dateSchema.nullable().optional(),
  }).strict().superRefine((value, context) => {
    if (value.workMode === "SITE" && !value.fieldSiteId) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["fieldSiteId"], message: "A field site is required for site attendance" });
    }
    if (value.workMode === "REMOTE" && value.fieldSiteId) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["fieldSiteId"], message: "Remote assignments cannot include a field site" });
    }
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["effectiveTo"], message: "End date must be on or after the start date" });
    }
  });

export const assignEmployeeWorkModeRequestSchema = z.object({
  body: workModeBodySchema,
  params: z.object({ employeeId: idSchema }),
  query: z.object({}).passthrough(),
});

export const updateEmployeeWorkModeRequestSchema = z.object({
  body: workModeBodySchema,
  params: z.object({ employeeId: idSchema, assignmentId: idSchema }),
  query: z.object({}).passthrough(),
});

export const checkFieldPunchRequestSchema = z.object({
  body: z.object({
    latitude: latitudeSchema,
    longitude: longitudeSchema,
    accuracyMeters: z.coerce.number().positive().max(1000),
    checkInAt: z.string().datetime({ offset: true }).optional(),
    checkOutAt: z.string().datetime({ offset: true }).optional(),
  }).strict(),
  params: z.object({}).passthrough(),
  query: z.object({}).passthrough(),
});

export type CreateFieldSiteInput = z.infer<typeof createFieldSiteRequestSchema>["body"];
export type UpdateFieldSiteInput = z.infer<typeof updateFieldSiteRequestSchema>["body"];
export type AssignWorkModeInput = z.infer<typeof assignEmployeeWorkModeRequestSchema>["body"];
export type FieldPunchInput = z.infer<typeof checkFieldPunchRequestSchema>["body"];
