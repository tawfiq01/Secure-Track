import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, type Severity, type SecurityTestDetail } from "../lib/api";
import { badgeClass, humanize, severityTone, statusTone } from "../lib/ui";

const SEVERITIES: Severity[] = ["Critical", "High", "Medium", "Low", "Info"];

// SCR-14 detail (minimal): test lifecycle (FR-VAPT-002), findings (FR-VAPT-006),
// retest (FR-VAPT-008).
export function SecurityTestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [test, setTest] = useState<SecurityTestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reportReference, setReportReference] = useState("");

  const [findingTitle, setFindingTitle] = useState("");
  const [findingSeverity, setFindingSeverity] = useState<Severity>("Medium");
  const [findingLocation, setFindingLocation] = useState("");

  const [linkingFindingId, setLinkingFindingId] = useState<string | null>(null);
  const [linkVulnerabilityId, setLinkVulnerabilityId] = useState("");
  const [creatingFindingId, setCreatingFindingId] = useState<string | null>(null);
  const [newVulnDescription, setNewVulnDescription] = useState("");
  const [newVulnCategory, setNewVulnCategory] = useState("Injection");

  async function reload() {
    if (!id) return;
    const detail = await api.getSecurityTest(id);
    setTest(detail);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function runAction(fn: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  if (!test) {
    return <section>{error ? <div className="alert alert-danger">{error}</div> : <p>Loading…</p>}</section>;
  }

  const canStart = test.status === "Planned";
  const canComplete = test.status === "InProgress" || test.status === "PartiallyTested";
  const canRetest = test.status === "Completed" || test.status === "PartiallyTested";

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>{test.testCode}</h1>
          <p className="page-subtitle">{test.title}</p>
        </div>
        <span className={badgeClass(statusTone(test.status))}>{humanize(test.status)}</span>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <h3>Details</h3>
        <dl className="detail-grid">
          <dt>Type</dt>
          <dd>{humanize(test.testType)}</dd>
          <dt>Application</dt>
          <dd>{test.application?.name}</dd>
          <dt>Tested version</dt>
          <dd>{test.productVersion?.versionLabel}</dd>
          <dt>Environment</dt>
          <dd>{test.environment?.name}</dd>
          <dt>Tester</dt>
          <dd>{test.testerName}</dd>
          <dt>Start date</dt>
          <dd>{new Date(test.startDate).toLocaleDateString()}</dd>
          <dt>End date</dt>
          <dd>{test.endDate ? new Date(test.endDate).toLocaleDateString() : "—"}</dd>
          <dt>Report reference</dt>
          <dd>{test.reportReference ?? "—"}</dd>
          <dt>Valid until</dt>
          <dd>{test.validUntil ? new Date(test.validUntil).toLocaleDateString() : "—"}</dd>
          <dt>Scope</dt>
          <dd>{test.scopeDescription}</dd>
        </dl>

        <div className="btn-row">
          {canStart && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => runAction(() => api.updateTestStatus(test.id, { status: "InProgress" }))}
            >
              Start test
            </button>
          )}
        </div>

        {canComplete && (
          <form
            className="form-row"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              runAction(() => api.updateTestStatus(test.id, { status: "Completed", endDate, reportReference }));
            }}
          >
            <div className="field field-md">
              <label>End date<span className="required-mark">*</span></label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
            </div>
            <div className="field field-lg">
              <label>Report reference<span className="required-mark">*</span></label>
              <input value={reportReference} onChange={(e) => setReportReference(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Complete test
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || !endDate}
              onClick={() => runAction(() => api.updateTestStatus(test.id, { status: "PartiallyTested", endDate }))}
            >
              Mark partially tested
            </button>
          </form>
        )}

        {canRetest && (
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() =>
                runAction(() =>
                  api.requestRetest(test.id, {
                    testerName: test.testerName,
                    startDate: new Date().toISOString().slice(0, 10),
                  }),
                )
              }
            >
              Request retest
            </button>
          </div>
        )}

        {test.originalTest && <p className="text-muted">Retest of {test.originalTest.testCode}</p>}
        {test.retests.length > 0 && (
          <p className="text-muted">Retests: {test.retests.map((r) => r.testCode).join(", ")}</p>
        )}
      </div>

      <div className="card">
        <h3>Add finding</h3>
        <form
          className="form-row"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            runAction(() =>
              api.addFinding(test.id, { title: findingTitle, severity: findingSeverity, location: findingLocation || undefined }),
            ).then(() => {
              setFindingTitle("");
              setFindingLocation("");
            });
          }}
        >
          <div className="field field-lg">
            <label>Title<span className="required-mark">*</span></label>
            <input value={findingTitle} onChange={(e) => setFindingTitle(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Severity<span className="required-mark">*</span></label>
            <select value={findingSeverity} onChange={(e) => setFindingSeverity(e.target.value as Severity)}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Location</label>
            <input value={findingLocation} onChange={(e) => setFindingLocation(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Add finding
          </button>
        </form>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Title</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Vulnerability</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {test.findings.map((f) => (
              <tr key={f.id}>
                <td>{f.findingReference}</td>
                <td>{f.title}</td>
                <td>
                  <span className={badgeClass(severityTone(f.severity))}>{f.severity}</span>
                </td>
                <td>
                  <span className={badgeClass(statusTone(f.status))}>{f.status}</span>
                </td>
                <td>{f.vulnerability ? f.vulnerability.vulnerabilityCode : "—"}</td>
                <td>
                  {f.status === "Open" && (
                    <>
                      {linkingFindingId === f.id ? (
                        <span className="btn-row">
                          <input
                            placeholder="Vulnerability id"
                            value={linkVulnerabilityId}
                            onChange={(e) => setLinkVulnerabilityId(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy}
                            onClick={() =>
                              runAction(() => api.linkFinding(f.id, linkVulnerabilityId)).then(() => setLinkingFindingId(null))
                            }
                          >
                            Link
                          </button>
                        </span>
                      ) : creatingFindingId === f.id ? (
                        <span className="btn-row">
                          <input
                            placeholder="Category"
                            value={newVulnCategory}
                            onChange={(e) => setNewVulnCategory(e.target.value)}
                          />
                          <input
                            placeholder="Description"
                            value={newVulnDescription}
                            onChange={(e) => setNewVulnDescription(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy}
                            onClick={() =>
                              runAction(() =>
                                api.createVulnerabilityFromFinding(f.id, {
                                  description: newVulnDescription,
                                  category: newVulnCategory,
                                }),
                              ).then(() => setCreatingFindingId(null))
                            }
                          >
                            Create
                          </button>
                        </span>
                      ) : (
                        <span className="btn-row">
                          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setLinkingFindingId(f.id)}>
                            Link existing
                          </button>
                          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setCreatingFindingId(f.id)}>
                            Create new
                          </button>
                        </span>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {test.findings.length === 0 && (
              <tr className="empty-row">
                <td colSpan={6}>No findings recorded yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
