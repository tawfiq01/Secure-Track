import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  ApiError,
  type BusinessCriticality,
  type EncryptionStatus,
  type Integration,
  type IntegrationType,
  type Product,
  type SecurityAssessmentStatus,
  type VendorSupportStatus,
} from "../lib/api";
import { badgeClass, humanize } from "../lib/ui";

const INTEGRATION_TYPES: IntegrationType[] = [
  "PaymentGateway",
  "SmsGateway",
  "EmailService",
  "BankingApi",
  "GovernmentApi",
  "NidVerificationService",
  "BiometricService",
  "ExternalAuthenticationService",
  "CloudService",
  "ThirdPartySdk",
  "ErpIntegration",
  "ExternalDatabase",
];
const ENCRYPTION_STATUSES: EncryptionStatus[] = ["Enabled", "NotEnabled", "Unknown"];
const VENDOR_SUPPORT_STATUSES: VendorSupportStatus[] = ["Supported", "Unsupported", "Unknown"];
const ASSESSMENT_STATUSES: SecurityAssessmentStatus[] = ["NotDone", "InProgress", "Done", "Overdue"];
const CRITICALITIES: BusinessCriticality[] = ["Critical", "High", "Medium", "Low"];

function riskTone(level: Integration["riskLevel"]): "danger" | "warning" | "caution" | "success" {
  if (level === "Critical") return "danger";
  if (level === "High") return "warning";
  if (level === "Medium") return "caution";
  return "success";
}

// FR-INT (Step 8, Section 14.14): third-party integration register, with
// BR-035's derived risk score/level and certificate-expiry tracking
// (FR-INT-004). Owners are typed-in user ids, matching every other page's
// convention — there is no GET /users endpoint yet.
export function IntegrationsPage() {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [expiring, setExpiring] = useState<Integration[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [integrationName, setIntegrationName] = useState("");
  const [providerName, setProviderName] = useState("");
  const [integrationType, setIntegrationType] = useState<IntegrationType>("CloudService");
  const [productId, setProductId] = useState("");
  const [sensitiveDataInvolved, setSensitiveDataInvolved] = useState(false);
  const [encryptionStatus, setEncryptionStatus] = useState<EncryptionStatus>("Unknown");
  const [vendorSupportStatus, setVendorSupportStatus] = useState<VendorSupportStatus>("Unknown");
  const [securityAssessmentStatus, setSecurityAssessmentStatus] = useState<SecurityAssessmentStatus>("NotDone");
  const [certificateExpiryDate, setCertificateExpiryDate] = useState("");
  const [technicalOwnerId, setTechnicalOwnerId] = useState("");
  const [dependencyCriticality, setDependencyCriticality] = useState<BusinessCriticality>("Medium");

  async function reload() {
    const [list, certs, productList] = await Promise.all([
      api.listIntegrations(),
      api.listExpiringCertificates(),
      api.listProducts(),
    ]);
    setIntegrations(list.items);
    setExpiring(certs.items);
    setProducts(productList.items);
    if (!productId && productList.items[0]) setProductId(productList.items[0].id);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.registerIntegration({
        integrationName,
        providerName,
        integrationType,
        productId,
        sensitiveDataInvolved,
        encryptionStatus,
        vendorSupportStatus,
        securityAssessmentStatus,
        certificateExpiryDate: certificateExpiryDate || undefined,
        technicalOwnerId: technicalOwnerId || undefined,
        dependencyCriticality,
      });
      setIntegrationName("");
      setProviderName("");
      setCertificateExpiryDate("");
      setTechnicalOwnerId("");
      setSensitiveDataInvolved(false);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not register integration");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Third-party integrations</h1>
          <p className="page-subtitle">Integration register, BR-035 risk scoring, certificate expiry (FR-INT).</p>
        </div>
        <a className="btn btn-secondary" href="/api/v1/reports/integrations.csv" target="_blank" rel="noreferrer">
          Export CSV
        </a>
      </header>

      <div className="card">
        <h3>Register integration</h3>
        <form onSubmit={onSubmit} className="form-row">
          <div className="field field-lg">
            <label>Integration name<span className="required-mark">*</span></label>
            <input value={integrationName} onChange={(e) => setIntegrationName(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Provider<span className="required-mark">*</span></label>
            <input value={providerName} onChange={(e) => setProviderName(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Type<span className="required-mark">*</span></label>
            <select value={integrationType} onChange={(e) => setIntegrationType(e.target.value as IntegrationType)}>
              {INTEGRATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Product<span className="required-mark">*</span></label>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} required>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Encryption</label>
            <select value={encryptionStatus} onChange={(e) => setEncryptionStatus(e.target.value as EncryptionStatus)}>
              {ENCRYPTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Vendor support</label>
            <select value={vendorSupportStatus} onChange={(e) => setVendorSupportStatus(e.target.value as VendorSupportStatus)}>
              {VENDOR_SUPPORT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Security assessment</label>
            <select
              value={securityAssessmentStatus}
              onChange={(e) => setSecurityAssessmentStatus(e.target.value as SecurityAssessmentStatus)}
            >
              {ASSESSMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Certificate expiry</label>
            <input type="date" value={certificateExpiryDate} onChange={(e) => setCertificateExpiryDate(e.target.value)} />
          </div>
          <div className="field field-md">
            <label>Dependency criticality</label>
            <select value={dependencyCriticality} onChange={(e) => setDependencyCriticality(e.target.value as BusinessCriticality)}>
              {CRITICALITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-sm">
            <label>Technical owner (user id)</label>
            <input value={technicalOwnerId} onChange={(e) => setTechnicalOwnerId(e.target.value)} placeholder="User id" />
          </div>
          <div className="field field-sm">
            <label>Sensitive data</label>
            <label style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <input type="checkbox" checked={sensitiveDataInvolved} onChange={(e) => setSensitiveDataInvolved(e.target.checked)} />
              Involved
            </label>
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Registering…" : "Register integration"}
          </button>
        </form>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Type</th>
              <th>Product</th>
              <th>Risk</th>
              <th>Certificate expiry</th>
              <th>Clients</th>
            </tr>
          </thead>
          <tbody>
            {integrations.map((i) => (
              <tr key={i.id}>
                <td>{i.integrationCode}</td>
                <td>{i.integrationName}</td>
                <td>{humanize(i.integrationType)}</td>
                <td>{i.product?.name ?? "—"}</td>
                <td>
                  <span className={badgeClass(riskTone(i.riskLevel))}>
                    {i.riskLevel} ({i.riskPoints})
                  </span>
                </td>
                <td>{i.certificateExpiryDate ? new Date(i.certificateExpiryDate).toLocaleDateString() : "—"}</td>
                <td>{i.clients?.length ?? 0}</td>
              </tr>
            ))}
            {integrations.length === 0 && (
              <tr className="empty-row">
                <td colSpan={7}>No integrations registered yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Certificates expiring soon</h3>
        <p className="page-subtitle">BR-035: alerts at 90/60/30/14/7 days; an action is raised at 30 days (AR-11).</p>
        {expiring.length === 0 ? (
          <p>No certificates expiring soon.</p>
        ) : (
          <ul>
            {expiring.map((i) => (
              <li key={i.id}>
                {i.integrationCode} — {i.integrationName}{" "}
                <span className="text-muted">
                  (expires {i.certificateExpiryDate ? new Date(i.certificateExpiryDate).toLocaleDateString() : "—"})
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
