import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type ReminderFeed } from "../lib/api";
import { badgeClass, severityTone } from "../lib/ui";

// FR-RMD (Step 6): "what needs a human's attention right now" — computed
// live rather than pushed by a notification channel, since none exists yet
// (that's Step 9's job).
export function RemindersPage() {
  const [feed, setFeed] = useState<ReminderFeed | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listReminders()
      .then(setFeed)
      .catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Reminders</h1>
          <p className="page-subtitle">Stale installations, overdue remediations and acceptances about to expire.</p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      {!feed ? (
        <div className="app-loading">Loading…</div>
      ) : (
        <>
          <div className="card">
            <h3>Stale installations — no status update in 7+ days</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vulnerability</th>
                    <th>Client</th>
                    <th>Owner</th>
                    <th>Last update</th>
                  </tr>
                </thead>
                <tbody>
                  {feed.staleInstances.map((s) => (
                    <tr key={s.instanceId}>
                      <td>
                        <Link to={`/vulnerabilities/${s.vulnerability.id}`}>
                          {s.vulnerability.vulnerabilityCode} — {s.vulnerability.title}
                        </Link>{" "}
                        <span className={badgeClass(severityTone(s.vulnerability.internalSeverity))}>
                          {s.vulnerability.internalSeverity}
                        </span>
                      </td>
                      <td>{s.client}</td>
                      <td>{s.owner?.displayName ?? "Unassigned"}</td>
                      <td>{s.lastUpdateAt.slice(0, 10)}</td>
                    </tr>
                  ))}
                  {feed.staleInstances.length === 0 && (
                    <tr className="empty-row">
                      <td colSpan={4}>Nothing stale.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Overdue remediations — planned fix date passed</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vulnerability</th>
                    <th>Fixation status</th>
                    <th>Assignee</th>
                    <th>Planned fix date</th>
                  </tr>
                </thead>
                <tbody>
                  {feed.overdueRemediations.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link to={`/vulnerabilities/${r.vulnerability.id}`}>
                          {r.vulnerability.vulnerabilityCode} — {r.vulnerability.title}
                        </Link>{" "}
                        <span className={badgeClass(severityTone(r.vulnerability.internalSeverity))}>
                          {r.vulnerability.internalSeverity}
                        </span>
                      </td>
                      <td>{r.vulnerability.fixationStatus}</td>
                      <td>{r.assignedTo?.displayName ?? "Unassigned"}</td>
                      <td>{r.plannedFixDate?.slice(0, 10) ?? "—"}</td>
                    </tr>
                  ))}
                  {feed.overdueRemediations.length === 0 && (
                    <tr className="empty-row">
                      <td colSpan={4}>Nothing overdue.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3>Risk acceptances expiring within 14 days</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vulnerability</th>
                    <th>Client</th>
                    <th>Requested by</th>
                    <th>Approved by</th>
                    <th>Expires on</th>
                  </tr>
                </thead>
                <tbody>
                  {feed.expiringAcceptances.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/vulnerabilities/${a.instance.vulnerability.id}`}>
                          {a.instance.vulnerability.vulnerabilityCode} — {a.instance.vulnerability.title}
                        </Link>{" "}
                        <span className={badgeClass(severityTone(a.instance.vulnerability.internalSeverity))}>
                          {a.instance.vulnerability.internalSeverity}
                        </span>
                      </td>
                      <td>{a.instance.installation?.client?.name}</td>
                      <td>{a.requestedBy?.displayName ?? "—"}</td>
                      <td>{a.approvedBy?.displayName ?? "—"}</td>
                      <td>{a.expiresOn?.slice(0, 10) ?? "—"}</td>
                    </tr>
                  ))}
                  {feed.expiringAcceptances.length === 0 && (
                    <tr className="empty-row">
                      <td colSpan={5}>Nothing expiring soon.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
