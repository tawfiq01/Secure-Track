import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Client, type ClientFinding, type ClientFindingStatus, type Severity } from "../lib/api";
import { badgeClass, humanize, severityTone, statusTone } from "../lib/ui";

const SEVERITIES: Severity[] = ["Critical", "High", "Medium", "Low", "Info"];
const NEXT_STATUSES: Record<ClientFindingStatus, ClientFindingStatus[]> = {
  Received: ["UnderReview", "Rejected"],
  UnderReview: ["InRemediation", "Rejected"],
  Disputed: ["UnderReview", "InRemediation", "Rejected"],
  InRemediation: ["FixDelivered"],
  FixDelivered: ["RetestPending", "Closed"],
  RetestPending: ["Closed", "InRemediation"],
  Closed: [],
  Rejected: [],
};

// SCR-15 (minimal): client-reported findings register, Quick Add (FR-CRV-002),
// dual severity (BR-012), dispute (FR-CRV-003), lifecycle (FR-CRV-005) and
// closure with client confirmation (FR-CRV-007/BR-006).
export function ClientFindingsPage() {
  const [findings, setFindings] = useState<ClientFinding[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [clientId, setClientId] = useState("");
  const [clientReference, setClientReference] = useState("");
  const [clientSeverity, setClientSeverity] = useState<Severity>("Medium");
  const [reportedOn, setReportedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [clientDeadline, setClientDeadline] = useState("");
  const [linkMode, setLinkMode] = useState<"existing" | "new">("existing");
  const [vulnerabilityId, setVulnerabilityId] = useState("");
  const [productId, setProductId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Injection");

  const [disputingId, setDisputingId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closureEvidence, setClosureEvidence] = useState("");
  const [clientConfirmedOn, setClientConfirmedOn] = useState("");

  async function reload() {
    const [findingList, clientList] = await Promise.all([api.listClientFindings(), api.listClients()]);
    setFindings(findingList.items);
    setClients(clientList.items);
    if (!clientId && clientList.items[0]) setClientId(clientList.items[0].id);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await runAction(() =>
      api.registerClientFinding({
        clientId,
        clientReference,
        clientSeverity,
        reportedOn,
        clientDeadline: clientDeadline || undefined,
        vulnerabilityId: linkMode === "existing" ? vulnerabilityId : undefined,
        productId: linkMode === "new" ? productId : undefined,
        title: linkMode === "new" ? title : undefined,
        description: linkMode === "new" ? description : undefined,
        category: linkMode === "new" ? category : undefined,
      }),
    );
    setClientReference("");
    setVulnerabilityId("");
    setTitle("");
    setDescription("");
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Client findings</h1>
          <p className="page-subtitle">Client-reported vulnerability management (FR-CRV).</p>
        </div>
        <a className="btn btn-secondary" href="/api/v1/reports/client-findings.csv" target="_blank" rel="noreferrer">
          Export CSV
        </a>
      </header>

      <div className="card">
        <h3>Register finding</h3>
        <form onSubmit={onSubmit} className="form-row">
          <div className="field field-md">
            <label>Client<span className="required-mark">*</span></label>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Client reference<span className="required-mark">*</span></label>
            <input value={clientReference} onChange={(e) => setClientReference(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Client severity<span className="required-mark">*</span></label>
            <select value={clientSeverity} onChange={(e) => setClientSeverity(e.target.value as Severity)}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Reported on<span className="required-mark">*</span></label>
            <input type="date" value={reportedOn} onChange={(e) => setReportedOn(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Client deadline</label>
            <input type="date" value={clientDeadline} onChange={(e) => setClientDeadline(e.target.value)} />
          </div>
          <div className="field field-md">
            <label>Vulnerability<span className="required-mark">*</span></label>
            <select value={linkMode} onChange={(e) => setLinkMode(e.target.value as "existing" | "new")}>
              <option value="existing">Link existing</option>
              <option value="new">Create new</option>
            </select>
          </div>
          {linkMode === "existing" ? (
            <div className="field field-md">
              <label>Vulnerability id<span className="required-mark">*</span></label>
              <input value={vulnerabilityId} onChange={(e) => setVulnerabilityId(e.target.value)} required />
            </div>
          ) : (
            <>
              <div className="field field-md">
                <label>Product id<span className="required-mark">*</span></label>
                <input value={productId} onChange={(e) => setProductId(e.target.value)} required />
              </div>
              <div className="field field-lg">
                <label>Title<span className="required-mark">*</span></label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div className="field field-lg">
                <label>Description<span className="required-mark">*</span></label>
                <input value={description} onChange={(e) => setDescription(e.target.value)} required />
              </div>
              <div className="field field-md">
                <label>Category<span className="required-mark">*</span></label>
                <input value={category} onChange={(e) => setCategory(e.target.value)} required />
              </div>
            </>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Registering…" : "Register"}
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
              <th>Reference</th>
              <th>Client</th>
              <th>Vulnerability</th>
              <th>Client severity</th>
              <th>Internal severity</th>
              <th>Status</th>
              <th>Deadline</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {findings.map((f) => (
              <tr key={f.id}>
                <td>{f.clientReference}</td>
                <td>{f.client?.name}</td>
                <td>{f.vulnerability?.vulnerabilityCode}</td>
                <td>
                  <span className={badgeClass(severityTone(f.clientSeverity))}>{f.clientSeverity}</span>
                </td>
                <td>
                  {f.vulnerability && (
                    <span className={badgeClass(severityTone(f.vulnerability.internalSeverity))}>
                      {f.vulnerability.internalSeverity}
                    </span>
                  )}
                  {f.vulnerability && f.vulnerability.internalSeverity !== f.clientSeverity && (
                    <span className={badgeClass("warning")}> Disputed severity</span>
                  )}
                </td>
                <td>
                  <span className={badgeClass(statusTone(f.status))}>{humanize(f.status)}</span>
                  {f.isOverdue && <span className={badgeClass("danger")}> Overdue</span>}
                </td>
                <td>{f.clientDeadline ? new Date(f.clientDeadline).toLocaleDateString() : "—"}</td>
                <td>
                  <div className="btn-row">
                    {NEXT_STATUSES[f.status].map((next) =>
                      next === "Closed" ? (
                        <button
                          key={next}
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={busy}
                          onClick={() => setClosingId(f.id)}
                        >
                          Close
                        </button>
                      ) : (
                        <button
                          key={next}
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={busy}
                          onClick={() => runAction(() => api.updateClientFindingStatus(f.id, next))}
                        >
                          {humanize(next)}
                        </button>
                      ),
                    )}
                    {f.status !== "Disputed" && f.status !== "Closed" && f.status !== "Rejected" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={busy}
                        onClick={() => setDisputingId(f.id)}
                      >
                        Dispute
                      </button>
                    )}
                  </div>

                  {disputingId === f.id && (
                    <div className="btn-row">
                      <input
                        placeholder="Dispute reason"
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() =>
                          runAction(() => api.disputeClientFinding(f.id, disputeReason)).then(() => {
                            setDisputingId(null);
                            setDisputeReason("");
                          })
                        }
                      >
                        Submit
                      </button>
                    </div>
                  )}

                  {closingId === f.id && (
                    <div className="btn-row">
                      <input
                        placeholder="Closure evidence*"
                        value={closureEvidence}
                        onChange={(e) => setClosureEvidence(e.target.value)}
                      />
                      <input
                        type="date"
                        placeholder="Client confirmed on"
                        value={clientConfirmedOn}
                        onChange={(e) => setClientConfirmedOn(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() =>
                          runAction(() =>
                            api.closeClientFinding(f.id, {
                              closureEvidenceReference: closureEvidence,
                              clientConfirmedOn: clientConfirmedOn || undefined,
                            }),
                          ).then(() => {
                            setClosingId(null);
                            setClosureEvidence("");
                            setClientConfirmedOn("");
                          })
                        }
                      >
                        Confirm close
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {findings.length === 0 && (
              <tr className="empty-row">
                <td colSpan={8}>No client findings registered yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
