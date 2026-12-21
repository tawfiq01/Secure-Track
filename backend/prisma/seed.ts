// Bootstrap seed: the very first Super Administrator account, role and
// permission, so there is someone who can sign in and create everything else
// through the UI (SC-23: at most 3 Super Administrators, use is logged).
//
// Run with: npm run seed -w backend
import { PrismaClient } from "@prisma/client";
import { hashPassword, validatePasswordPolicy } from "../src/modules/auth/password.js";

const prisma = new PrismaClient();

async function main() {
  // Each section below is independently idempotent (find-or-create), so
  // re-running this script after the first time is safe and will pick up
  // anything added since — unlike an all-or-nothing early return, which
  // silently skipped the environments block the first time it was added here.
  let admin = await prisma.user.findUnique({ where: { username: "admin" } });

  if (!admin) {
    const bootstrapPassword = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMeNow#2026!";
    const policyError = validatePasswordPolicy(bootstrapPassword);
    if (policyError) {
      throw new Error(`Bootstrap password fails policy: ${policyError}`);
    }

    // The user row itself has no creator (DB-C02 bootstrap exception noted in schema.prisma).
    admin = await prisma.user.create({
      data: {
        username: "admin",
        displayName: "Super Administrator",
        email: "admin@securetrack.local",
        passwordHash: await hashPassword(bootstrapPassword),
        status: "Active",
        mustChangePassword: true,
        createdBy: null,
      },
    });

    const role = await prisma.role.create({
      data: {
        code: "SUPER_ADMIN",
        name: "Super Administrator",
        description: "Technical administrator: users, roles, scopes, configuration (Section 17).",
        isSystem: true,
        createdBy: admin.id,
      },
    });

    const permission = await prisma.permission.create({
      data: {
        code: "config.manage",
        moduleCode: "FR-ADM",
        description: "Manage master data, lookups and system settings.",
        createdBy: admin.id,
      },
    });

    await prisma.rolePermission.create({
      data: { roleId: role.id, permissionId: permission.id, createdBy: admin.id },
    });

    await prisma.userRole.create({
      data: { userId: admin.id, roleId: role.id, createdBy: admin.id },
    });

    console.log("Bootstrap admin created.");
    console.log(`  username: admin`);
    console.log(`  password: ${bootstrapPassword} (must be changed on first sign-in)`);
  } else {
    console.log("Bootstrap admin already exists; skipping account creation.");
  }

  // FR-CLT-008: the six standard environments, administrators may add more.
  const environments: Array<{ code: string; name: string; isProduction: boolean; sortOrder: number }> = [
    { code: "DEV", name: "Development", isProduction: false, sortOrder: 1 },
    { code: "SIT", name: "SIT", isProduction: false, sortOrder: 2 },
    { code: "UAT", name: "UAT", isProduction: false, sortOrder: 3 },
    { code: "STAGING", name: "Staging", isProduction: false, sortOrder: 4 },
    { code: "PROD", name: "Production", isProduction: true, sortOrder: 5 },
    { code: "DR", name: "Disaster Recovery", isProduction: true, sortOrder: 6 },
  ];
  for (const env of environments) {
    await prisma.environment.upsert({
      where: { code: env.code },
      update: {},
      create: { ...env, createdBy: admin.id },
    });
  }

  console.log(`Environments ready: ${environments.map((e) => e.code).join(", ")}`);

  // BR-015: default remediation SLA by severity, product-agnostic (productId
  // null) so every product falls back to these until a product-specific
  // policy is added. Same target days for Production and NonProduction for
  // now — differentiated non-production targets aren't in the retained SRS
  // figures; an admin can add a stricter/looser row later (no SLA-policy
  // admin UI yet, so that would currently need a direct insert).
  const slaDefaults: Array<{ severity: "Critical" | "High" | "Medium" | "Low"; targetDays: number }> = [
    { severity: "Critical", targetDays: 7 },
    { severity: "High", targetDays: 30 },
    { severity: "Medium", targetDays: 90 },
    { severity: "Low", targetDays: 180 },
  ];
  const effectiveFrom = new Date("2026-01-01T00:00:00.000Z");
  for (const { severity, targetDays } of slaDefaults) {
    for (const environmentType of ["Production", "NonProduction"] as const) {
      const existing = await prisma.slaPolicy.findFirst({
        where: { severity, environmentType, productId: null, isArchived: false },
      });
      if (!existing) {
        await prisma.slaPolicy.create({
          data: { severity, environmentType, productId: null, targetDays, effectiveFrom, createdBy: admin.id },
        });
      }
    }
  }
  console.log("Default SLA policies ready (BR-015): Critical 7d, High 30d, Medium 90d, Low 180d.");

  // TECH_CATEGORY lookup (Section 26.4): starter set; administrators add more
  // via the Configuration page as needed (BR-009 — no code change required).
  const technologyCategories = ["Tool", "Language", "OS"];
  for (const name of technologyCategories) {
    await prisma.technologyCategory.upsert({
      where: { name },
      update: {},
      create: { name, createdBy: admin.id },
    });
  }
  console.log(`Technology categories ready: ${technologyCategories.join(", ")}`);

  // DATABASE_TYPE lookup: starter set matching the database engines this
  // register already had data for (the old DatabaseType enum's values);
  // administrators add more via the Configuration page (BR-009).
  const databaseTypes = ["Oracle", "PostgreSql", "MySql", "SqlServer", "MongoDb", "Other"];
  for (const name of databaseTypes) {
    await prisma.databaseTypeOption.upsert({
      where: { name },
      update: {},
      create: { name, createdBy: admin.id },
    });
  }
  console.log(`Database types ready: ${databaseTypes.join(", ")}`);

  // VULN_CATEGORY lookup (Section 26 lookup_values list_code): starter set —
  // the pre-existing free-typed values already used in this dev DB
  // (Injection, Cryptography, Unsupported Technology, Configuration) plus
  // the rest of the OWASP Top 10-style categories; administrators add more
  // via the Configuration page as needed (BR-009 — no code change required).
  const vulnerabilityCategories = [
    "Broken Access Control",
    "Broken Authentication",
    "Configuration",
    "Cross-Site Scripting (XSS)",
    "Cryptography",
    "Injection",
    "Insecure Deserialization",
    "Security Logging and Monitoring Failures",
    "Server-Side Request Forgery (SSRF)",
    "Unsupported Technology",
    "XML External Entities (XXE)",
  ];
  for (const name of vulnerabilityCategories) {
    await prisma.vulnerabilityCategory.upsert({
      where: { name },
      update: {},
      create: { name, createdBy: admin.id },
    });
  }
  console.log(`Vulnerability categories ready: ${vulnerabilityCategories.join(", ")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
