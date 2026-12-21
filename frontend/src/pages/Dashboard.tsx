import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { api, ApiError, type DashboardData } from "../lib/api";
import { badgeClass, humanize, statusTone } from "../lib/ui";

// FR-DSH (M01, Section 28): a deliberately small subset of the SRS's 24
// cards / 11 KPIs — the heatmap, trend charts, daily snapshots, drill-down
// and the full Section 28.4 risk-rating engine are all deferred (see
// CLAUDE.md's "Deferred within Step 9"). Computed live on every load;
// "Data as of" is request time, not a stored nightly snapshot.
export function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDashboard()
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Welcome back{user ? `, ${user.displayName}` : ""}</h1>
          <p className="page-subtitle">
            {data ? `Data as of ${new Date(data.asOf).toLocaleString()}` : "Executive summary (FR-DSH)."}
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="stat-grid">
            <StatCard label="Total vulnerabilities" value={data.cards.c01TotalVulnerabilities} />
            <StatCard label="Open vulnerabilities" value={data.cards.c02OpenVulnerabilities} />
            <StatCard
              label="Open Critical / High"
              value={`${data.cards.c03OpenCriticalHigh.critical} / ${data.cards.c03OpenCriticalHigh.high}`}
              tone={data.cards.c03OpenCriticalHigh.critical > 0 ? "danger" : "warning"}
            />
            <StatCard label="Overdue instances" value={data.cards.c04OverdueInstances} tone="danger" />
            <StatCard label="Open client findings" value={data.cards.c06OpenClientFindings} />
            <StatCard label="Applications never tested" value={data.cards.c09NeverTestedApplications} tone="warning" />
            <StatCard label="Outdated client dependencies" value={data.cards.c18OutdatedClientDependencies} />
            <StatCard label="DB permission violations" value={data.cards.c20DatabasePermissionViolations} tone="danger" />
            <StatCard label="Overdue P1/P2 actions" value={data.cards.c21OverdueHighPriorityActions} tone="danger" />
            <StatCard label="Certificates expiring (30d)" value={data.cards.c22CertificatesExpiring30d} tone="warning" />
          </div>

          <div className="card">
            <h3>Coverage &amp; compliance KPIs</h3>
            <div className="stat-grid">
              <StatCard label="KPI-01 Security testing coverage" value={formatPct(data.kpis.kpi01SecurityTestingCoveragePct)} />
              <StatCard label="KPI-02 Vulnerability remediation" value={formatPct(data.kpis.kpi02VulnerabilityRemediationPct)} />
              <StatCard label="KPI-09 DB permission compliance" value={formatPct(data.kpis.kpi09DatabasePermissionCompliancePct)} />
            </div>
          </div>

          <div className="card">
            <div className="card-title-row">
              <h3>Immediate actions (P1)</h3>
              <Link to="/actions" className="btn btn-secondary btn-sm">
                View all actions
              </Link>
            </div>
            {data.immediateActionsPanel.oldestAgeDays !== null && (
              <p className="page-subtitle">
                {data.immediateActionsPanel.count} open · oldest is {data.immediateActionsPanel.oldestAgeDays} day(s) old
              </p>
            )}
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Title</th>
                    <th>Rule</th>
                    <th>Status</th>
                    <th>Due</th>
                    <th>Responsible</th>
                  </tr>
                </thead>
                <tbody>
                  {data.immediateActionsPanel.items.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link to="/actions">{a.actionCode}</Link>
                      </td>
                      <td>{a.actionTitle}</td>
                      <td>{humanize(a.triggerRule)}</td>
                      <td>
                        <span className={badgeClass(statusTone(a.status))}>{humanize(a.status)}</span>
                      </td>
                      <td>{new Date(a.dueDate).toLocaleDateString()}</td>
                      <td>{a.responsiblePerson?.displayName ?? "—"}</td>
                    </tr>
                  ))}
                  {data.immediateActionsPanel.items.length === 0 && (
                    <tr className="empty-row">
                      <td colSpan={6}>No open P1 actions.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <p style={{ marginBottom: "1rem" }}>More detail lives in these modules:</p>
            <div className="form-row">
              <Link to="/integrations" className="btn btn-secondary">
                Integrations
              </Link>
              <Link to="/database-permissions" className="btn btn-secondary">
                Database permissions
              </Link>
              <Link to="/actions" className="btn btn-secondary">
                Actions
              </Link>
              <Link to="/management-board" className="btn btn-secondary">
                Management board
              </Link>
              <Link to="/reminders" className="btn btn-secondary">
                Reminders
              </Link>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function formatPct(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

function StatCard({ label, value, tone }: { label: string; value: string | number; tone?: "danger" | "warning" }) {
  return (
    <div className="stat-card">
      <div className="stat-card-label">{label}</div>
      <div className={`stat-card-value${tone ? ` tone-${tone}` : ""}`}>{value}</div>
    </div>
  );
}
