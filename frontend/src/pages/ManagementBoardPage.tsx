import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type ManagementBoardRow } from "../lib/api";
import { badgeClass } from "../lib/ui";

// FR-MGB (Step 6, CR-01/Appendix A): per-product rollup for management — a
// narrower, fixed scorecard, not the general-purpose dashboard/report/export
// builder that's Step 9's job.
export function ManagementBoardPage() {
  const [rows, setRows] = useState<ManagementBoardRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getManagementBoard()
      .then((res) => setRows(res.items))
      .catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Management board</h1>
          <p className="page-subtitle">Open vulnerabilities by product, with overdue, accepted and stale counts (CR-01).</p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Open</th>
                <th>Critical</th>
                <th>High</th>
                <th>Medium</th>
                <th>Low</th>
                <th>Overdue</th>
                <th>Accepted</th>
                <th>Stale (7d+)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.productId}>
                  <td>
                    <Link to={`/products/${r.productId}`}>
                      {r.productCode} — {r.productName}
                    </Link>
                  </td>
                  <td>{r.openCount}</td>
                  <td>{r.openCritical > 0 ? <span className={badgeClass("danger")}>{r.openCritical}</span> : 0}</td>
                  <td>{r.openHigh > 0 ? <span className={badgeClass("warning")}>{r.openHigh}</span> : 0}</td>
                  <td>{r.openMedium > 0 ? <span className={badgeClass("caution")}>{r.openMedium}</span> : 0}</td>
                  <td>{r.openLow > 0 ? <span className={badgeClass("info")}>{r.openLow}</span> : 0}</td>
                  <td>{r.overdueCount > 0 ? <span className={badgeClass("danger")}>{r.overdueCount}</span> : 0}</td>
                  <td>{r.acceptedCount}</td>
                  <td>{r.staleCount > 0 ? <span className={badgeClass("warning")}>{r.staleCount}</span> : 0}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={9}>No products yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
