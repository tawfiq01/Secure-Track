// Thin fetch wrapper. Every call carries the session cookie (credentials:
// "include") rather than a bearer token, matching API-02 (server-side session,
// not a browser-stored token).

export interface ApiProblem {
  type: string;
  title: string;
  status: number;
  code: string;
  correlation_id: string;
  errors?: { field: string; message: string }[];
}

export class ApiError extends Error {
  problem: ApiProblem;
  constructor(problem: ApiProblem) {
    super(problem.title);
    this.problem = problem;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });

  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as ApiProblem | null;
    throw new ApiError(
      problem ?? {
        type: "/problems/unknown",
        title: "Something went wrong",
        status: res.status,
        code: "ST-9000",
        correlation_id: "unknown",
      },
    );
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  mfaEnabled: boolean;
  isSuperAdmin: boolean;
}

// --- Step 2: products, clients, technology, dependency registers ---------

export type BusinessCriticality = "Critical" | "High" | "Medium" | "Low";
export type ApplicationType = "Web" | "Mobile" | "Desktop" | "Api" | "Batch" | "DatabaseComponent" | "Other";

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: string;
  businessCriticality: BusinessCriticality;
  ownerUserId: string | null;
  owner?: UserRef | null;
}

export interface Application {
  id: string;
  productId: string;
  code: string;
  name: string;
  applicationType: ApplicationType;
  product?: { id: string; name: string; code: string };
}

export interface ProductVersion {
  id: string;
  productId: string;
  applicationId: string | null;
  versionLabel: string;
  isCurrentStable: boolean;
  supportStatus: string;
}

export interface ProductDetail extends Product {
  applications: (Application & { modules: unknown[]; applicationTechnologies: ApplicationTechnology[] })[];
  productVersions: ProductVersion[];
}

export interface Client {
  id: string;
  code: string;
  name: string;
  clientCategory: string;
  status: string;
}

export interface Environment {
  id: string;
  code: string;
  name: string;
  isProduction: boolean;
}

export interface ClientInstallation {
  id: string;
  clientId: string;
  productId: string;
  applicationId: string;
  environmentId: string;
  deployedVersionId: string | null;
  status: string;
  application?: Application;
  environment?: Environment;
  deployedVersion?: { id: string; versionLabel: string } | null;
}

export type ClientProductSupportStatus = "Active" | "Suspended" | "Ended";

export interface ClientProduct {
  id: string;
  product: Product;
  contractReference: string | null;
  startDate: string | null;
  supportStatus: ClientProductSupportStatus;
}

export interface ClientDetail extends Client {
  clientProducts: ClientProduct[];
  installations: ClientInstallation[];
}

export type SupportStatus = "Supported" | "Maintenance" | "Deprecated" | "EndOfSupport";
export type DependencyEcosystem = "Maven" | "Npm" | "NuGet" | "PyPI" | "Pub" | "Other";
export type TechnologyRole = "Runtime" | "Framework" | "Database" | "Server" | "OperatingSystem" | "Other";

export interface TechnologyCategory {
  id: string;
  name: string;
}

// VULN_CATEGORY lookup: admin-managed, not a fixed set — mirrors TechnologyCategory.
export interface VulnerabilityCategory {
  id: string;
  name: string;
}

export interface Technology {
  id: string;
  name: string;
  category: string;
  vendor?: string | null;
  versions: { id: string; versionLabel: string; supportStatus: SupportStatus; isRecommended: boolean }[];
}

export interface ApplicationTechnology {
  id: string;
  role: TechnologyRole;
  technologyVersion: {
    id: string;
    versionLabel: string;
    technology: { id: string; name: string; category: string };
  };
  productVersion?: { id: string; versionLabel: string } | null;
}

export interface Dependency {
  id: string;
  ecosystem: DependencyEcosystem;
  name: string;
}

// --- Step 3: vulnerability register -------------------------------------

export type Severity = "Critical" | "High" | "Medium" | "Low" | "Info";
export type VulnerabilityOrigin =
  | "InternalTest"
  | "ClientReported"
  | "ThirdPartyDependency"
  | "Checklist"
  | "Advisory"
  | "Other";
export type FixationStatus =
  | "Open"
  | "UnderReview"
  | "Confirmed"
  | "Assigned"
  | "InProgress"
  | "FixDeveloped"
  | "QaPending"
  | "QaPassed"
  | "QaFailed"
  | "ReadyForRelease"
  | "Released"
  | "Deferred"
  | "NonFixable"
  | "FalsePositive"
  | "Reopened";
export type ClosureStatus = "Open" | "PartiallyClosed" | "Closed" | "NotApplicable";
export type ComponentType = "Application" | "Module" | "Dependency" | "Technology";
export type InstanceStatus = "Open" | "Accepted" | "Closed" | "NotAffected" | "FalsePositive";

export interface Vulnerability {
  id: string;
  vulnerabilityCode: string;
  title: string;
  cveId: string | null;
  cweId: string | null;
  category: string;
  origin: VulnerabilityOrigin;
  productId: string;
  internalSeverity: Severity;
  cvssScore: string | null;
  fixationStatus: FixationStatus;
  closureStatus: ClosureStatus;
  discoveredOn: string;
  targetDate: string | null;
  fixationDocumentLink: string | null;
}

export interface AffectedComponent {
  id: string;
  componentType: ComponentType;
  dependency?: { id: string; name: string } | null;
  technology?: { id: string; name: string } | null;
  application?: { id: string; name: string } | null;
  affectedFrom: string | null;
  affectedTo: string | null;
  fixedVersion: string | null;
}

export type DeploymentStatus =
  | "NotPlanned"
  | "PendingScheduling"
  | "WaitingClientApproval"
  | "Scheduled"
  | "UatDeployed"
  | "ProductionDeployed"
  | "DeploymentFailed"
  | "RolledBack"
  | "VerificationPending"
  | "Verified"
  | "ClientConfirmed";
export type VerificationStatus = "NotStarted" | "Pending" | "Passed" | "Failed";
export type ConfirmationStatus = "NotRequired" | "Pending" | "Confirmed";
export type AcceptanceStatus = "None" | "Requested" | "Active" | "Expired" | "Revoked";

export interface UserRef {
  id: string;
  username: string;
  displayName: string;
  email: string;
}

export interface User extends UserRef {
  department: string | null;
  jobTitle: string | null;
  status: string;
  employeeId: string | null;
  team: string | null;
  division: string | null;
  grade: string | null;
  reportingManager?: { id: string; displayName: string } | null;
}

// Role management (RBAC master data) — created here, mapped to a User here
// too, and the same Role.name/Role.code values are what FR-IMP's Role
// column is matched against (employeeImport.service.ts's matchRole), so a
// role created on this page is immediately valid in the next Migration
// upload with no separate step.
export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  userCount: number;
}

export interface RoleUserRef {
  id: string;
  displayName: string;
  username: string;
  employeeId: string | null;
}

export interface RoleDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  users: RoleUserRef[];
}

export interface BrandingAsset {
  dataUrl: string;
  mimeType: string;
  updatedAt: string;
}

export interface Branding {
  logo: BrandingAsset | null;
  favicon: BrandingAsset | null;
}

// FR-IMP: employee bulk import. ImportMode/ImportStatus mirror the Prisma
// enums of the same name (backend/prisma/schema.prisma's ImportJob).
export type ImportMode = "ValidRowsOnly" | "AllOrNothing";
export type ImportStatus = "Uploaded" | "Validating" | "Preview" | "Running" | "Completed" | "CompletedWithErrors" | "Rejected" | "Failed";

export interface ImportJobError {
  id: string;
  rowNumber: number;
  columnName: string | null;
  errorCode: string;
  errorMessage: string;
  rawValue: string | null;
}

// Shape shared by every bulk-import job (FR-IMP) regardless of importType —
// Employee and Technology imports both use the same ImportJob/ImportJobError
// schema scaffolding (backend/prisma/schema.prisma), so one type covers both.
export interface ImportJob {
  id: string;
  batchCode: string;
  mode: ImportMode;
  fileName: string;
  status: ImportStatus;
  totalRows: number;
  validRows: number;
  errorRows: number;
  committedRows: number;
  startedAt: string;
  finishedAt: string | null;
  starter?: { id: string; displayName: string };
  errors?: ImportJobError[];
}

export interface AffectedInstance {
  id: string;
  instanceStatus: InstanceStatus;
  deploymentStatus: DeploymentStatus;
  verificationStatus: VerificationStatus;
  confirmationStatus: ConfirmationStatus;
  acceptanceStatus: AcceptanceStatus;
  dueDate: string | null;
  ownerUserId: string | null;
  owner?: UserRef | null;
  installation?: {
    client?: { name: string };
    environment?: { name: string };
    application?: { name: string };
    product?: { id: string; name: string; ownerUserId: string | null };
  };
}

export interface VulnerabilityDetail extends Vulnerability {
  description: string;
  owner?: UserRef | null;
  product?: { id: string; name: string; code: string };
  components: AffectedComponent[];
  instances: AffectedInstance[];
  sources: { id: string; sourceType: string; sourceReference: string }[];
  timeline: { id: string; fieldName: string; oldValue: string | null; newValue: string; reason: string | null; createdAt: string }[];
}

// --- Step 6: ownership, daily status, reminders, management board (CR-01) ---

export interface DailyStatusUpdate {
  id: string;
  instanceId: string;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface ManagementBoardRow {
  productId: string;
  productCode: string;
  productName: string;
  openCount: number;
  openCritical: number;
  openHigh: number;
  openMedium: number;
  openLow: number;
  overdueCount: number;
  acceptedCount: number;
  staleCount: number;
}

export interface ReminderVulnerabilityRef {
  id: string;
  vulnerabilityCode: string;
  title: string;
  internalSeverity: Severity;
}

export interface StaleInstanceReminder {
  instanceId: string;
  vulnerability: ReminderVulnerabilityRef;
  client: string;
  owner: UserRef | null;
  lastUpdateAt: string;
}

export interface OverdueRemediationReminder {
  id: string;
  vulnerabilityId: string;
  plannedFixDate: string | null;
  vulnerability: ReminderVulnerabilityRef & { fixationStatus: FixationStatus };
  assignedTo: UserRef | null;
}

export interface ExpiringAcceptanceReminder {
  id: string;
  instanceId: string;
  expiresOn: string | null;
  instance: { vulnerability: ReminderVulnerabilityRef; installation?: { client?: { name: string } } };
  requestedBy: UserRef | null;
  approvedBy: UserRef | null;
}

export interface ReminderFeed {
  staleInstances: StaleInstanceReminder[];
  overdueRemediations: OverdueRemediationReminder[];
  expiringAcceptances: ExpiringAcceptanceReminder[];
}

// --- Step 4: remediation, release, deployment, verification -------------

export interface RemediationRecord {
  id: string;
  vulnerabilityId: string;
  assignedToUserId: string;
  assignedTo?: UserRef;
  assignedOn: string;
  plannedFixDate: string | null;
  actualFixDate: string | null;
  fixVersionId: string | null;
  fixDescription: string | null;
  rootCause: string | null;
}

// --- Step 5: risk acceptance, expiry, overdue logic ----------------------

export interface RiskAcceptance {
  id: string;
  instanceId: string;
  justification: string;
  requestedByUserId: string;
  requestedOn: string;
  approvedByUserId: string | null;
  approvedOn: string | null;
  expiresOn: string | null;
  revokedByUserId: string | null;
  revokedOn: string | null;
  revokeReason: string | null;
  requestedBy?: { id: string; username: string; displayName: string };
  approvedBy?: { id: string; username: string; displayName: string } | null;
  revokedBy?: { id: string; username: string; displayName: string } | null;
}

// --- Step 7: VAPT tests, coverage, client findings --------------------

export type TestType = "InternalVapt" | "ExternalVapt" | "CodeReview" | "ClientVapt" | "Scanner" | "ChecklistBased" | "Retest";
export type TestStatus = "Planned" | "InProgress" | "Completed" | "PartiallyTested" | "RetestingRequired" | "RetestingCompleted";
export type FindingStatus = "Open" | "Linked" | "Rejected";
export type ClientFindingStatus =
  | "Received"
  | "UnderReview"
  | "Disputed"
  | "InRemediation"
  | "FixDelivered"
  | "RetestPending"
  | "Closed"
  | "Rejected";

export interface SecurityTest {
  id: string;
  testCode: string;
  title: string;
  testType: TestType;
  applicationId: string;
  productVersionId: string;
  environmentId: string;
  clientId: string | null;
  testerName: string;
  startDate: string;
  endDate: string | null;
  status: TestStatus;
  scopeDescription: string;
  reportReference: string | null;
  validUntil: string | null;
  originalTestId: string | null;
  application?: Application & { product?: Product };
  productVersion?: ProductVersion;
  environment?: Environment;
  client?: Client | null;
}

export interface SecurityFinding {
  id: string;
  securityTestId: string;
  findingReference: string;
  title: string;
  severity: Severity;
  cvssScore: string | null;
  location: string | null;
  description: string | null;
  status: FindingStatus;
  vulnerabilityId: string | null;
  vulnerability?: { id: string; vulnerabilityCode: string; title: string } | null;
}

export interface SecurityTestDetail extends SecurityTest {
  findings: SecurityFinding[];
  retests: SecurityTest[];
  originalTest: SecurityTest | null;
  timeline: { id: string; fieldName: string; oldValue: string | null; newValue: string; reason: string | null; createdAt: string }[];
}

export interface NeverTestedApplication {
  id: string;
  name: string;
  code: string;
  product: Product;
}

export interface CoverageGap {
  installationId: string;
  client: { id: string; name: string };
  application: { id: string; name: string };
  environment: { id: string; name: string };
  deployedVersion: { id: string; versionLabel: string } | null;
  reason: "NeverTested" | "VersionMismatch" | "Expired";
  releasedAfterLastTest: boolean;
  lastTestedOn: string | null;
  validUntil: string | null;
}

export interface ClientFinding {
  id: string;
  clientId: string;
  clientReference: string;
  vulnerabilityId: string;
  instanceId: string | null;
  securityTestId: string | null;
  clientSeverity: Severity;
  clientDeadline: string | null;
  reportedOn: string;
  status: ClientFindingStatus;
  disputeReason: string | null;
  clientConfirmedOn: string | null;
  closureEvidenceReference: string | null;
  client?: { id: string; name: string; code: string };
  vulnerability?: { id: string; vulnerabilityCode: string; title: string; internalSeverity: Severity };
  daysRemaining?: number | null;
  isOverdue?: boolean;
}

// --- Step 8: third-party integrations, database permission register -------

export type IntegrationType =
  | "PaymentGateway"
  | "SmsGateway"
  | "EmailService"
  | "BankingApi"
  | "GovernmentApi"
  | "NidVerificationService"
  | "BiometricService"
  | "ExternalAuthenticationService"
  | "CloudService"
  | "ThirdPartySdk"
  | "ErpIntegration"
  | "ExternalDatabase";
export type EncryptionStatus = "Enabled" | "NotEnabled" | "Unknown";
export type VendorSupportStatus = "Supported" | "Unsupported" | "Unknown";
export type SecurityAssessmentStatus = "NotDone" | "InProgress" | "Done" | "Overdue";
export type IntegrationRiskLevel = "Low" | "Medium" | "High" | "Critical";

export interface Integration {
  id: string;
  integrationCode: string;
  integrationName: string;
  providerName: string;
  integrationType: IntegrationType;
  productId: string;
  applicationId: string | null;
  sensitiveDataInvolved: boolean;
  encryptionStatus: EncryptionStatus;
  certificateExpiryDate: string | null;
  vendorSupportStatus: VendorSupportStatus;
  securityAssessmentStatus: SecurityAssessmentStatus;
  knownVulnerabilities: string | null;
  dependencyCriticality: BusinessCriticality;
  riskPoints: number;
  riskLevel: IntegrationRiskLevel;
  product?: { id: string; name: string };
  clients?: { client: { id: string; name: string } }[];
}

// DATABASE_TYPE lookup: admin-managed, not a fixed set — mirrors TechnologyCategory.
export interface DatabaseTypeOption {
  id: string;
  name: string;
}
export type DatabaseAccountType = "ApplicationRuntime" | "SchemaOwner" | "Deployment" | "Administrative" | "ReportingReadOnly" | "Support";
export type DatabaseAccountStatus = "Active" | "Disabled" | "Decommissioned";
export type DatabaseComplianceStatus = "NotEvaluated" | "Compliant" | "Violation" | "Exception";
export type DatabasePrivilegeType =
  | "Select"
  | "Insert"
  | "Update"
  | "Delete"
  | "Execute"
  | "Create"
  | "Alter"
  | "Drop"
  | "Grant"
  | "Session"
  | "AdministrativeRole";

export interface DatabaseInstance {
  id: string;
  clientId: string;
  productId: string;
  applicationId: string;
  environmentId: string;
  databaseType: string;
  databaseVersion: string | null;
  instanceReference: string | null;
  schemaName: string | null;
  client?: { id: string; name: string };
  product?: { id: string; name: string };
  application?: { id: string; name: string };
  environment?: { id: string; name: string; isProduction: boolean };
  _count?: { accounts: number; roles: number };
}

export interface DatabaseAccount {
  id: string;
  instanceId: string;
  databaseUsername: string;
  accountType: DatabaseAccountType;
  ownerUserId: string | null;
  purpose: string | null;
  accountStatus: DatabaseAccountStatus;
  complianceStatus: DatabaseComplianceStatus;
  lastReviewDate: string | null;
  nextReviewDate: string | null;
  instance?: DatabaseInstance & { client?: { id: string; name: string }; product?: { id: string; name: string } };
  owner?: UserRef | null;
}

export interface DatabaseRole {
  id: string;
  instanceId: string;
  roleName: string;
}

export interface DatabaseRoleGrant {
  id: string;
  accountId: string | null;
  holderRoleId: string | null;
  grantedRoleId: string;
}

export interface DatabasePrivilege {
  id: string;
  accountId: string | null;
  roleId: string | null;
  privilegeType: DatabasePrivilegeType;
  objectType: string | null;
  objectName: string | null;
}

export interface DatabasePermissionReview {
  id: string;
  accountId: string;
  reviewerId: string;
  reviewDate: string;
  findings: string | null;
  nextReviewDate: string;
  reviewer?: UserRef;
}

// --- Step 9: actions, notifications, dashboard ----------------------------

export type ActionPriority = "P1" | "P2" | "P3" | "P4";
export type ActionStatus = "Open" | "InProgress" | "Blocked" | "Completed" | "Cancelled" | "AutoResolved";
export type ActionTriggerRule =
  | "Manual"
  | "Ar01"
  | "Ar02"
  | "Ar03"
  | "Ar04"
  | "Ar06"
  | "Ar07"
  | "Ar08"
  | "Ar09"
  | "Ar10"
  | "Ar11"
  | "Ar12"
  | "Ar13"
  | "Ar14";

export interface StatusHistoryEntry {
  id: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string;
  reason: string | null;
  createdAt: string;
}

export interface Action {
  id: string;
  actionCode: string;
  actionTitle: string;
  relatedModule: string;
  relatedRecordType: string;
  relatedRecordId: string;
  clientId: string | null;
  productId: string | null;
  triggerRule: ActionTriggerRule;
  priority: ActionPriority;
  description: string | null;
  responsiblePersonId: string;
  dueDate: string;
  status: ActionStatus;
  progressPercentage: number;
  completionEvidence: string | null;
  remarks: string | null;
  createdAt: string;
  responsiblePerson?: UserRef;
  assignedBy?: UserRef | null;
  client?: { id: string; name: string } | null;
  product?: { id: string; name: string } | null;
}

export type NotificationType = "Assignment" | "Deadline" | "Overdue" | "Approval" | "Finding" | "Other";

export interface Notification {
  id: string;
  notificationType: NotificationType;
  message: string;
  relatedRecordType: string | null;
  relatedRecordId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface DashboardData {
  asOf: string;
  cards: {
    c01TotalVulnerabilities: number;
    c02OpenVulnerabilities: number;
    c03OpenCriticalHigh: { critical: number; high: number };
    c04OverdueInstances: number;
    c06OpenClientFindings: number;
    c09NeverTestedApplications: number;
    c18OutdatedClientDependencies: number;
    c20DatabasePermissionViolations: number;
    c21OverdueHighPriorityActions: number;
    c22CertificatesExpiring30d: number;
  };
  kpis: {
    kpi01SecurityTestingCoveragePct: number | null;
    kpi02VulnerabilityRemediationPct: number | null;
    kpi09DatabasePermissionCompliancePct: number | null;
  };
  immediateActionsPanel: {
    count: number;
    oldestAgeDays: number | null;
    items: Action[];
  };
}

export const api = {
  login: (username: string, password: string) =>
    request<{ user: SessionUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<{ user: SessionUser }>("/auth/me"),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    request<void>("/auth/me/password", { method: "PUT", body: JSON.stringify({ currentPassword, newPassword }) }),

  // FR-PRD
  listProducts: () => request<{ items: Product[] }>("/products"),
  createProduct: (input: {
    name: string;
    code: string;
    ownerUserId: string;
    businessCriticality: BusinessCriticality;
    description?: string;
  }) => request<Product>("/products", { method: "POST", body: JSON.stringify(input) }),
  getProduct: (id: string) => request<ProductDetail>(`/products/${id}`),
  // FR-OWN: reassign a product's security owner.
  reassignProductOwner: (productId: string, ownerUserId: string) =>
    request<Product>(`/products/${productId}/owner`, {
      method: "PUT",
      body: JSON.stringify({ ownerUserId }),
    }),
  createApplication: (
    productId: string,
    input: { code: string; name: string; applicationType: ApplicationType },
  ) => request<Application>(`/products/${productId}/applications`, { method: "POST", body: JSON.stringify(input) }),
  createProductVersion: (
    productId: string,
    input: { applicationId?: string; versionLabel: string; isCurrentStable?: boolean },
  ) => request<ProductVersion>(`/products/${productId}/versions`, { method: "POST", body: JSON.stringify(input) }),
  listApplications: () => request<{ items: Application[] }>("/applications"),

  // FR-TEC / FR-DEP
  listTechnologyCategories: () => request<{ items: TechnologyCategory[] }>("/technology-categories"),
  createTechnologyCategory: (input: { name: string }) =>
    request<TechnologyCategory>("/technology-categories", { method: "POST", body: JSON.stringify(input) }),
  listTechnologies: () => request<{ items: Technology[] }>("/technologies"),
  createTechnology: (input: { name: string; category: string; vendor?: string }) =>
    request<Technology>("/technologies", { method: "POST", body: JSON.stringify(input) }),
  createTechnologyVersion: (
    technologyId: string,
    input: { versionLabel: string; supportStatus?: SupportStatus },
  ) => request(`/technologies/${technologyId}/versions`, { method: "POST", body: JSON.stringify(input) }),
  attachApplicationTechnology: (
    applicationId: string,
    technologyVersionId: string,
    role?: TechnologyRole,
    productVersionId?: string,
  ) =>
    request<ApplicationTechnology>(`/applications/${applicationId}/technologies`, {
      method: "POST",
      body: JSON.stringify({ technologyVersionId, role, productVersionId }),
    }),
  archiveApplicationTechnology: (id: string) =>
    request<ApplicationTechnology>(`/application-technologies/${id}/archive`, { method: "POST" }),
  listDependencies: () => request<{ items: Dependency[] }>("/dependencies"),
  createDependency: (input: { ecosystem: string; name: string }) =>
    request<Dependency>("/dependencies", { method: "POST", body: JSON.stringify(input) }),
  attachApplicationDependency: (applicationId: string, dependencyId: string, baselineVersion: string) =>
    request(`/applications/${applicationId}/dependencies`, {
      method: "POST",
      body: JSON.stringify({ dependencyId, baselineVersion }),
    }),

  // FR-CLT
  listClients: (filter?: { productIds?: string[] }) => {
    const params = new URLSearchParams();
    if (filter?.productIds && filter.productIds.length > 0) params.set("productIds", filter.productIds.join(","));
    const qs = params.toString();
    return request<{ items: Client[] }>(`/clients${qs ? `?${qs}` : ""}`);
  },
  createClient: (input: { name: string; code: string; clientCategory: string }) =>
    request<Client>("/clients", { method: "POST", body: JSON.stringify(input) }),
  getClient: (id: string) => request<ClientDetail>(`/clients/${id}`),
  createInstallation: (
    clientId: string,
    input: { applicationId: string; environmentId: string; deployedVersionId?: string },
  ) => request<ClientInstallation>(`/clients/${clientId}/installations`, { method: "POST", body: JSON.stringify(input) }),
  listEnvironments: () => request<{ items: Environment[] }>("/environments"),
  updateClientProduct: (
    clientId: string,
    clientProductId: string,
    input: { contractReference?: string; startDate?: string; supportStatus?: ClientProductSupportStatus },
  ) =>
    request<ClientProduct>(`/clients/${clientId}/products/${clientProductId}`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  archiveClientProduct: (clientId: string, clientProductId: string) =>
    request<ClientProduct>(`/clients/${clientId}/products/${clientProductId}/archive`, { method: "POST" }),

  // Employee directory — backs the employee-list page and every owner/
  // assignee/approver search-by-id-or-name picker.
  listUsers: (search?: string) => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    const qs = params.toString();
    return request<{ items: User[] }>(`/users${qs ? `?${qs}` : ""}`);
  },
  createUser: (input: {
    name: string;
    email: string;
    password: string;
    roleId?: string;
    employeeId?: string;
    team?: string;
    department?: string;
    division?: string;
    designation?: string;
    grade?: string;
    reportingManagerId?: string;
  }) => request<User>("/users", { method: "POST", body: JSON.stringify(input) }),
  updateUser: (
    id: string,
    input: {
      name?: string;
      email?: string;
      password?: string;
      employeeId?: string | null;
      team?: string | null;
      department?: string | null;
      division?: string | null;
      designation?: string | null;
      grade?: string | null;
      reportingManagerId?: string | null;
    },
  ) => request<User>(`/users/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  setUserStatus: (id: string, status: "Active" | "Inactive") =>
    request<User>(`/users/${id}/status`, { method: "PUT", body: JSON.stringify({ status }) }),

  // FR-VUL
  listVulnerabilityCategories: () => request<{ items: VulnerabilityCategory[] }>("/vulnerability-categories"),
  createVulnerabilityCategory: (input: { name: string }) =>
    request<VulnerabilityCategory>("/vulnerability-categories", { method: "POST", body: JSON.stringify(input) }),
  listVulnerabilities: (filter?: { severity?: Severity; search?: string }) => {
    const params = new URLSearchParams();
    if (filter?.severity) params.set("severity", filter.severity);
    if (filter?.search) params.set("search", filter.search);
    const qs = params.toString();
    return request<{ items: Vulnerability[] }>(`/vulnerabilities${qs ? `?${qs}` : ""}`);
  },
  createVulnerability: (input: {
    title: string;
    description: string;
    category: string;
    origin: VulnerabilityOrigin;
    productId: string;
    cveId?: string;
    cweId?: string;
    cvssScore?: number;
    discoveredOn: string;
  }) => request<Vulnerability>("/vulnerabilities", { method: "POST", body: JSON.stringify(input) }),
  getVulnerability: (id: string) => request<VulnerabilityDetail>(`/vulnerabilities/${id}`),
  updateFixationStatus: (id: string, status: FixationStatus, reason?: string, fixationDocumentLink?: string) =>
    request<Vulnerability>(`/vulnerabilities/${id}/fixation-status`, {
      method: "PUT",
      body: JSON.stringify({ status, reason, fixationDocumentLink }),
    }),
  addAffectedComponent: (
    id: string,
    input: {
      componentType: ComponentType;
      dependencyId?: string;
      technologyId?: string;
      applicationId?: string;
      affectedTo?: string;
      affectedToInclusive?: boolean;
      fixedVersion?: string;
    },
  ) => request<AffectedComponent>(`/vulnerabilities/${id}/components`, { method: "POST", body: JSON.stringify(input) }),
  archiveAffectedComponent: (id: string, componentId: string) =>
    request<AffectedComponent>(`/vulnerabilities/${id}/components/${componentId}/archive`, { method: "POST" }),
  identifyAffected: (id: string) =>
    request<{ matched: number; created: number }>(`/vulnerabilities/${id}/identify-affected`, { method: "POST" }),

  // FR-REM
  assignRemediation: (
    vulnerabilityId: string,
    input: { assignedToUserId: string; plannedFixDate?: string; fixVersionId?: string; fixDescription?: string; rootCause?: string },
  ) => request<RemediationRecord>(`/vulnerabilities/${vulnerabilityId}/remediation`, { method: "PUT", body: JSON.stringify(input) }),
  getRemediation: (vulnerabilityId: string) => request<RemediationRecord>(`/vulnerabilities/${vulnerabilityId}/remediation`),

  // FR-REL
  publishRelease: (productVersionId: string) =>
    request<{ version: ProductVersion; releasedVulnerabilities: number }>(`/product-versions/${productVersionId}/publish`, {
      method: "POST",
    }),

  // FR-DPL / FR-VER / confirmation (FR-VUL-009)
  updateDeploymentStatus: (instanceId: string, status: DeploymentStatus, notes?: string) =>
    request<AffectedInstance>(`/instances/${instanceId}/deployment-status`, {
      method: "PUT",
      body: JSON.stringify({ status, notes }),
    }),
  updateVerificationStatus: (instanceId: string, status: VerificationStatus, evidenceReference?: string) =>
    request<AffectedInstance>(`/instances/${instanceId}/verification-status`, {
      method: "PUT",
      body: JSON.stringify({ status, evidenceReference }),
    }),
  updateConfirmationStatus: (instanceId: string, status: ConfirmationStatus) =>
    request<AffectedInstance>(`/instances/${instanceId}/confirmation-status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),

  // FR-NFX: a single save, straight to Active — no separate approval step.
  acceptRisk: (instanceId: string, input: { justification: string; expiresOn: string }) =>
    request<RiskAcceptance>(`/instances/${instanceId}/risk-acceptance/accept`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  revokeRiskAcceptance: (instanceId: string, reason: string) =>
    request<AffectedInstance>(`/instances/${instanceId}/risk-acceptance/revoke`, {
      method: "PUT",
      body: JSON.stringify({ reason }),
    }),
  getRiskAcceptance: (instanceId: string) => request<RiskAcceptance>(`/instances/${instanceId}/risk-acceptance`),

  // FR-OWN
  reassignVulnerabilityOwner: (vulnerabilityId: string, ownerUserId: string) =>
    request<Vulnerability>(`/vulnerabilities/${vulnerabilityId}/owner`, {
      method: "PUT",
      body: JSON.stringify({ ownerUserId }),
    }),
  assignInstanceOwner: (instanceId: string, ownerUserId: string) =>
    request<AffectedInstance>(`/instances/${instanceId}/owner`, {
      method: "PUT",
      body: JSON.stringify({ ownerUserId }),
    }),

  // FR-DST
  postDailyStatusUpdate: (instanceId: string, note: string) =>
    request<DailyStatusUpdate>(`/instances/${instanceId}/daily-status`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  listDailyStatusUpdates: (instanceId: string) =>
    request<{ items: DailyStatusUpdate[]; total: number }>(`/instances/${instanceId}/daily-status`),

  // FR-MGB (CR-01, Appendix A)
  getManagementBoard: () => request<{ items: ManagementBoardRow[] }>("/management-board"),

  // FR-RMD
  listReminders: () => request<ReminderFeed>("/reminders"),

  // FR-VAPT
  listSecurityTests: (filter?: { applicationId?: string; status?: TestStatus }) => {
    const params = new URLSearchParams();
    if (filter?.applicationId) params.set("applicationId", filter.applicationId);
    if (filter?.status) params.set("status", filter.status);
    const qs = params.toString();
    return request<{ items: SecurityTest[] }>(`/security-tests${qs ? `?${qs}` : ""}`);
  },
  listNeverTested: () => request<{ items: NeverTestedApplication[] }>("/security-tests/never-tested"),
  listCoverageGaps: () => request<{ items: CoverageGap[] }>("/security-tests/coverage-gaps"),
  registerTest: (input: {
    title: string;
    testType: TestType;
    applicationId: string;
    productVersionId: string;
    environmentId: string;
    clientId?: string;
    testerName: string;
    testerOrganization?: string;
    startDate: string;
    scopeDescription: string;
  }) => request<SecurityTest>("/security-tests", { method: "POST", body: JSON.stringify(input) }),
  getSecurityTest: (id: string) => request<SecurityTestDetail>(`/security-tests/${id}`),
  updateTestStatus: (id: string, input: { status: TestStatus; endDate?: string; reportReference?: string }) =>
    request<SecurityTest>(`/security-tests/${id}/status`, { method: "PUT", body: JSON.stringify(input) }),
  requestRetest: (id: string, input: { testerName: string; testerOrganization?: string; startDate: string; scopeDescription?: string }) =>
    request<SecurityTest>(`/security-tests/${id}/retest`, { method: "POST", body: JSON.stringify(input) }),
  addFinding: (
    testId: string,
    input: { findingReference?: string; title: string; severity: Severity; cvssScore?: number; location?: string; description?: string },
  ) => request<SecurityFinding>(`/security-tests/${testId}/findings`, { method: "POST", body: JSON.stringify(input) }),
  linkFinding: (findingId: string, vulnerabilityId: string) =>
    request<SecurityFinding>(`/security-findings/${findingId}/link`, { method: "PUT", body: JSON.stringify({ vulnerabilityId }) }),
  createVulnerabilityFromFinding: (
    findingId: string,
    input: { description: string; category: string; title?: string; cvssScore?: number },
  ) => request<SecurityFinding>(`/security-findings/${findingId}/vulnerability`, { method: "POST", body: JSON.stringify(input) }),

  // FR-CRV
  listClientFindings: (filter?: { clientId?: string; status?: ClientFindingStatus }) => {
    const params = new URLSearchParams();
    if (filter?.clientId) params.set("clientId", filter.clientId);
    if (filter?.status) params.set("status", filter.status);
    const qs = params.toString();
    return request<{ items: ClientFinding[] }>(`/client-findings${qs ? `?${qs}` : ""}`);
  },
  registerClientFinding: (input: {
    clientId: string;
    clientReference: string;
    clientSeverity: Severity;
    reportedOn: string;
    clientDeadline?: string;
    vulnerabilityId?: string;
    productId?: string;
    title?: string;
    description?: string;
    category?: string;
    cvssScore?: number;
  }) => request<ClientFinding>("/client-findings", { method: "POST", body: JSON.stringify(input) }),
  disputeClientFinding: (id: string, reason: string) =>
    request<ClientFinding>(`/client-findings/${id}/dispute`, { method: "PUT", body: JSON.stringify({ reason }) }),
  updateClientFindingStatus: (id: string, status: ClientFindingStatus) =>
    request<ClientFinding>(`/client-findings/${id}/status`, { method: "PUT", body: JSON.stringify({ status }) }),
  closeClientFinding: (id: string, input: { closureEvidenceReference: string; clientConfirmedOn?: string }) =>
    request<ClientFinding>(`/client-findings/${id}/close`, { method: "PUT", body: JSON.stringify(input) }),

  // --- Step 8/9: integrations, database permissions, actions, notifications, dashboard ---

  // FR-INT
  listIntegrations: (filter?: { productId?: string; riskLevel?: IntegrationRiskLevel }) => {
    const params = new URLSearchParams();
    if (filter?.productId) params.set("productId", filter.productId);
    if (filter?.riskLevel) params.set("riskLevel", filter.riskLevel);
    const qs = params.toString();
    return request<{ items: Integration[] }>(`/integrations${qs ? `?${qs}` : ""}`);
  },
  listExpiringCertificates: () => request<{ items: Integration[] }>("/integrations/certificates-expiring"),
  registerIntegration: (input: {
    integrationName: string;
    providerName: string;
    integrationType: IntegrationType;
    productId: string;
    applicationId?: string;
    sensitiveDataInvolved?: boolean;
    encryptionStatus?: EncryptionStatus;
    certificateExpiryDate?: string;
    vendorSupportStatus?: VendorSupportStatus;
    securityAssessmentStatus?: SecurityAssessmentStatus;
    knownVulnerabilities?: string;
    technicalOwnerId?: string;
    businessOwnerId?: string;
    dependencyCriticality?: BusinessCriticality;
    credentialReference?: string;
  }) => request<Integration>("/integrations", { method: "POST", body: JSON.stringify(input) }),
  getIntegration: (id: string) => request<Integration & { clients: { client: Client }[] }>(`/integrations/${id}`),
  linkIntegrationClient: (id: string, clientId: string) =>
    request(`/integrations/${id}/clients`, { method: "POST", body: JSON.stringify({ clientId }) }),

  // FR-DB
  listDatabaseTypes: () => request<{ items: DatabaseTypeOption[] }>("/database-types"),
  createDatabaseType: (input: { name: string }) =>
    request<DatabaseTypeOption>("/database-types", { method: "POST", body: JSON.stringify(input) }),
  listDatabaseInstances: (filter?: { clientId?: string; productId?: string }) => {
    const params = new URLSearchParams();
    if (filter?.clientId) params.set("clientId", filter.clientId);
    if (filter?.productId) params.set("productId", filter.productId);
    const qs = params.toString();
    return request<{ items: DatabaseInstance[] }>(`/database-instances${qs ? `?${qs}` : ""}`);
  },
  registerDatabaseInstance: (input: {
    clientId: string;
    productId: string;
    applicationId: string;
    environmentId: string;
    databaseType: string;
    databaseVersion?: string;
    instanceReference?: string;
    schemaName?: string;
  }) => request<DatabaseInstance>("/database-instances", { method: "POST", body: JSON.stringify(input) }),
  getDatabaseInstance: (id: string) => request<DatabaseInstance & { accounts: DatabaseAccount[]; roles: DatabaseRole[] }>(`/database-instances/${id}`),
  listDatabaseAccounts: (filter?: { instanceId?: string }) => {
    const params = new URLSearchParams();
    if (filter?.instanceId) params.set("instanceId", filter.instanceId);
    const qs = params.toString();
    return request<{ items: DatabaseAccount[] }>(`/database-accounts${qs ? `?${qs}` : ""}`);
  },
  registerDatabaseAccount: (
    instanceId: string,
    input: { databaseUsername: string; accountType: DatabaseAccountType; ownerUserId?: string; purpose?: string },
  ) => request<DatabaseAccount>(`/database-instances/${instanceId}/accounts`, { method: "POST", body: JSON.stringify(input) }),
  getDatabaseAccount: (id: string) =>
    request<
      DatabaseAccount & {
        directPrivileges: DatabasePrivilege[];
        roleGrants: (DatabaseRoleGrant & { grantedRole: DatabaseRole })[];
        reviews: DatabasePermissionReview[];
        effectivePrivileges: { privilegeType: string; objectType: string | null; objectName: string | null; source: string }[];
      }
    >(`/database-accounts/${id}`),
  registerDatabaseRole: (instanceId: string, roleName: string) =>
    request<DatabaseRole>(`/database-instances/${instanceId}/roles`, { method: "POST", body: JSON.stringify({ roleName }) }),
  grantRoleToAccount: (accountId: string, roleId: string) =>
    request(`/database-accounts/${accountId}/role-grants`, { method: "POST", body: JSON.stringify({ roleId }) }),
  addDatabasePrivilege: (input: {
    accountId?: string;
    roleId?: string;
    privilegeType: DatabasePrivilegeType;
    objectType?: string;
    objectName?: string;
  }) => request<DatabasePrivilege>("/database-privileges", { method: "POST", body: JSON.stringify(input) }),
  revokeDatabasePrivilege: (id: string) => request(`/database-privileges/${id}`, { method: "DELETE" }),
  recordDatabaseReview: (accountId: string, input: { reviewDate: string; findings?: string; nextReviewDate?: string }) =>
    request<DatabasePermissionReview>(`/database-accounts/${accountId}/reviews`, { method: "POST", body: JSON.stringify(input) }),
  listOverdueDatabaseReviews: () => request<{ items: DatabaseAccount[] }>("/database-accounts/overdue-reviews"),

  // FR-ACT
  listActions: (filter?: { mine?: boolean; status?: ActionStatus; priority?: ActionPriority; overdueOnly?: boolean }) => {
    const params = new URLSearchParams();
    if (filter?.mine) params.set("mine", "true");
    if (filter?.status) params.set("status", filter.status);
    if (filter?.priority) params.set("priority", filter.priority);
    if (filter?.overdueOnly) params.set("overdueOnly", "true");
    const qs = params.toString();
    return request<{ items: Action[] }>(`/actions${qs ? `?${qs}` : ""}`);
  },
  createManualAction: (input: {
    actionTitle: string;
    relatedModule: string;
    relatedRecordType: string;
    relatedRecordId: string;
    priority: ActionPriority;
    responsiblePersonId: string;
    description?: string;
    clientId?: string;
    productId?: string;
  }) => request<Action>("/actions", { method: "POST", body: JSON.stringify(input) }),
  getAction: (id: string) => request<Action & { timeline: StatusHistoryEntry[] }>(`/actions/${id}`),
  updateAction: (
    id: string,
    input: { status?: ActionStatus; progressPercentage?: number; completionEvidence?: string; remarks?: string },
  ) => request<Action>(`/actions/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  recomputeActions: () => request<{ created: number; autoResolved: number; rules: Record<string, { created: number; autoResolved: number }> }>(
    "/actions/recompute",
    { method: "POST" },
  ),

  // FR-NTF-001
  listNotifications: (unreadOnly?: boolean) =>
    request<{ items: Notification[] }>(`/notifications${unreadOnly ? "?unreadOnly=true" : ""}`),
  countUnreadNotifications: () => request<{ count: number }>("/notifications/unread-count"),
  markNotificationRead: (id: string) => request<Notification>(`/notifications/${id}/read`, { method: "PUT" }),
  markAllNotificationsRead: () => request("/notifications/read-all", { method: "PUT" }),

  // FR-DSH
  getDashboard: () => request<DashboardData>("/dashboard"),

  // FR-IMP: employee bulk import. Upload is multipart, not JSON, so it
  // can't go through request() — the browser needs to set its own
  // multipart boundary, which a forced "Content-Type: application/json"
  // header would break.
  listEmployeeImports: () => request<{ items: ImportJob[] }>("/employee-imports"),
  getEmployeeImport: (id: string) => request<ImportJob>(`/employee-imports/${id}`),
  uploadEmployeeImport: async (file: File, mode: ImportMode): Promise<ImportJob> => {
    const form = new FormData();
    form.append("file", file);
    form.append("mode", mode);
    const res = await fetch("/api/v1/employee-imports", { method: "POST", credentials: "include", body: form });
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as ApiProblem | null;
      throw new ApiError(
        problem ?? { type: "/problems/unknown", title: "Could not upload the file", status: res.status, code: "ST-9000", correlation_id: "unknown" },
      );
    }
    return res.json();
  },
  commitEmployeeImport: (id: string) => request<ImportJob>(`/employee-imports/${id}/commit`, { method: "POST" }),
  discardEmployeeImport: (id: string) => request<ImportJob>(`/employee-imports/${id}/discard`, { method: "POST" }),

  // FR-IMP: technology bulk import (Technology + TechnologyVersion), same
  // two-phase preview/commit mechanics as the employee import above.
  listTechnologyImports: () => request<{ items: ImportJob[] }>("/technology-imports"),
  getTechnologyImport: (id: string) => request<ImportJob>(`/technology-imports/${id}`),
  uploadTechnologyImport: async (file: File, mode: ImportMode): Promise<ImportJob> => {
    const form = new FormData();
    form.append("file", file);
    form.append("mode", mode);
    const res = await fetch("/api/v1/technology-imports", { method: "POST", credentials: "include", body: form });
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as ApiProblem | null;
      throw new ApiError(
        problem ?? { type: "/problems/unknown", title: "Could not upload the file", status: res.status, code: "ST-9000", correlation_id: "unknown" },
      );
    }
    return res.json();
  },
  commitTechnologyImport: (id: string) => request<ImportJob>(`/technology-imports/${id}/commit`, { method: "POST" }),
  discardTechnologyImport: (id: string) => request<ImportJob>(`/technology-imports/${id}/discard`, { method: "POST" }),

  // Roles (RBAC master data) + mapping a role to a user.
  listRoles: () => request<{ items: Role[] }>("/roles"),
  createRole: (input: { code: string; name: string; description?: string }) =>
    request<Role>("/roles", { method: "POST", body: JSON.stringify(input) }),
  getRole: (id: string) => request<RoleDetail>(`/roles/${id}`),
  assignUserToRole: (roleId: string, userId: string) =>
    request<RoleDetail>(`/roles/${roleId}/users`, { method: "POST", body: JSON.stringify({ userId }) }),
  unassignUserFromRole: (roleId: string, userId: string) =>
    request<RoleDetail>(`/roles/${roleId}/users/${userId}`, { method: "DELETE" }),

  // Configuration -> Branding: logo/favicon. GET is public (no session
  // needed — the Login page renders it too), the writes require being a
  // Super Administrator. Upload is multipart, same reason as the import
  // uploads above: the browser needs to set its own boundary.
  getBranding: () => request<Branding>("/branding"),
  uploadBrandingAsset: async (kind: "logo" | "favicon", file: File): Promise<BrandingAsset> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/v1/branding/${kind}`, { method: "POST", credentials: "include", body: form });
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as ApiProblem | null;
      throw new ApiError(
        problem ?? { type: "/problems/unknown", title: "Could not upload the file", status: res.status, code: "ST-9000", correlation_id: "unknown" },
      );
    }
    return res.json();
  },
  clearBrandingAsset: (kind: "logo" | "favicon") => request<void>(`/branding/${kind}`, { method: "DELETE" }),
};
