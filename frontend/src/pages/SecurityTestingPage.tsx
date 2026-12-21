import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  api,
  ApiError,
  type Application,
  type Client,
  type CoverageGap,
  type Environment,
  type NeverTestedApplication,
  type ProductVersion,
  type SecurityTest,
  type TestType,
} from "../lib/api";
import { badgeClass, humanize, statusTone } from "../lib/ui";

const TEST_TYPES: TestType[] = ["InternalVapt", "ExternalVapt", "CodeReview", "ClientVapt", "Scanner", "ChecklistBased"];

// SCR-14 (minimal): security test register, Quick Add (FR-VAPT-001), coverage
// gaps (BR-021/BR-024) and never-tested applications (BR-023).
export function SecurityTestingPage() {
  const [tests, setTests] = useState<SecurityTest[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [versions, setVersions] = useState<ProductVersion[]>([]);
  const [neverTested, setNeverTested] = useState<NeverTestedApplication[]>([]);
  const [coverageGaps, setCoverageGaps] = useState<CoverageGap[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState("");
  const [testType, setTestType] = useState<TestType>("InternalVapt");
  const [applicationId, setApplicationId] = useState("");
  const [productVersionId, setProductVersionId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [clientId, setClientId] = useState("");
  const [testerName, setTesterName] = useState("");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scopeDescription, setScopeDescription] = useState("");

  async function reload() {
    const [testList, appList, envList, clientList, gaps, never] = await Promise.all([
      api.listSecurityTests(),
      api.listApplications(),
      api.listEnvironments(),
      api.listClients(),
      api.listCoverageGaps(),
      api.listNeverTested(),
    ]);
    setTests(testList.items);
    setApplications(appList.items);
    setEnvironments(envList.items);
    setClients(clientList.items);
    setCoverageGaps(gaps.items);
    setNeverTested(never.items);
    if (!applicationId && appList.items[0]) setApplicationId(appList.items[0].id);
    if (!environmentId && envList.items[0]) setEnvironmentId(envList.items[0].id);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const application = applications.find((a) => a.id === applicationId);
    if (!application) {
      setVersions([]);
      return;
    }
    api
      .getProduct(application.productId)
      .then((product) => {
        setVersions(product.productVersions);
        setProductVersionId((current) => current || product.productVersions[0]?.id || "");
      })
      .catch(() => setVersions([]));
  }, [applicationId, applications]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.registerTest({
        title,
        testType,
        applicationId,
        productVersionId,
        environmentId,
        clientId: testType === "ClientVapt" ? clientId || undefined : undefined,
        testerName,
        startDate,
        scopeDescription,
      });
      setTitle("");
      setTesterName("");
      setScopeDescription("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not register test");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Security testing</h1>
          <p className="page-subtitle">VAPT register, coverage and findings (FR-VAPT).</p>
        </div>
      </header>

      <div className="card">
        <h3>Register test</h3>
        <form onSubmit={onSubmit} className="form-row">
          <div className="field field-lg">
            <label>Title<span className="required-mark">*</span></label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Type<span className="required-mark">*</span></label>
            <select value={testType} onChange={(e) => setTestType(e.target.value as TestType)}>
              {TEST_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Application<span className="required-mark">*</span></label>
            <select value={applicationId} onChange={(e) => { setApplicationId(e.target.value); setProductVersionId(""); }} required>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Tested version<span className="required-mark">*</span></label>
            <select value={productVersionId} onChange={(e) => setProductVersionId(e.target.value)} required>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionLabel}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Environment<span className="required-mark">*</span></label>
            <select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} required>
              {environments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
          {testType === "ClientVapt" && (
            <div className="field field-md">
              <label>Client<span className="required-mark">*</span></label>
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
                <option value="">Select a client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field field-md">
            <label>Tester name<span className="required-mark">*</span></label>
            <input value={testerName} onChange={(e) => setTesterName(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Start date<span className="required-mark">*</span></label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </div>
          <div className="field field-lg">
            <label>Scope<span className="required-mark">*</span></label>
            <input value={scopeDescription} onChange={(e) => setScopeDescription(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Registering…" : "Register test"}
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
              <th>Title</th>
              <th>Type</th>
              <th>Status</th>
              <th>Tester</th>
              <th>Valid until</th>
            </tr>
          </thead>
          <tbody>
            {tests.map((t) => (
              <tr key={t.id}>
                <td>
                  <Link to={`/security-tests/${t.id}`}>{t.testCode}</Link>
                </td>
                <td>{t.title}</td>
                <td>{humanize(t.testType)}</td>
                <td>
                  <span className={badgeClass(statusTone(t.status))}>{humanize(t.status)}</span>
                </td>
                <td>{t.testerName}</td>
                <td>{t.validUntil ? new Date(t.validUntil).toLocaleDateString() : "—"}</td>
              </tr>
            ))}
            {tests.length === 0 && (
              <tr className="empty-row">
                <td colSpan={6}>No tests registered yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Never tested applications</h3>
        <p className="page-subtitle">BR-023: no test has ever completed against these.</p>
        {neverTested.length === 0 ? (
          <p>Every application has at least one completed test.</p>
        ) : (
          <ul>
            {neverTested.map((a) => (
              <li key={a.id}>
                {a.name} <span className="text-muted">({a.product.name})</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h3>Coverage gaps</h3>
        <p className="page-subtitle">BR-021/BR-024: deployed app+environment+version combinations without current coverage.</p>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Application</th>
                <th>Environment</th>
                <th>Deployed version</th>
                <th>Reason</th>
                <th>Released after last test</th>
              </tr>
            </thead>
            <tbody>
              {coverageGaps.map((g) => (
                <tr key={g.installationId}>
                  <td>{g.client.name}</td>
                  <td>{g.application.name}</td>
                  <td>{g.environment.name}</td>
                  <td>{g.deployedVersion?.versionLabel ?? "—"}</td>
                  <td>
                    <span className={badgeClass(statusTone(g.reason))}>{humanize(g.reason)}</span>
                  </td>
                  <td>{g.releasedAfterLastTest ? "Yes" : "No"}</td>
                </tr>
              ))}
              {coverageGaps.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={6}>No coverage gaps on deployed installations with a known version.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
