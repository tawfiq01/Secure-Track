import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, type DatabasePrivilegeType, type DatabaseRole } from "../lib/api";
import { badgeClass, databaseInstanceLabel, humanize, statusTone } from "../lib/ui";

type AccountDetail = Awaited<ReturnType<typeof api.getDatabaseAccount>>;

const PRIVILEGE_TYPES: DatabasePrivilegeType[] = [
  "Select",
  "Insert",
  "Update",
  "Delete",
  "Execute",
  "Create",
  "Alter",
  "Drop",
  "Grant",
  "Session",
  "AdministrativeRole",
];

// FR-DB-003/004/005/006/010: role grants, direct privileges, effective
// privilege resolution (direct + role-inherited), and BR-034's periodic
// review — all against one account. BR-029's prohibited-CREATE detection
// runs server-side on every mutation here (databasePermissions.service.ts's
// evaluateCompliance); this page just reflects the resulting status.
export function DatabaseAccountDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [account, setAccount] = useState<AccountDetail | null>(null);
  const [roles, setRoles] = useState<DatabaseRole[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [newRoleName, setNewRoleName] = useState("");
  const [grantRoleId, setGrantRoleId] = useState("");

  const [privilegeHolder, setPrivilegeHolder] = useState<"account" | "role">("account");
  const [privilegeRoleId, setPrivilegeRoleId] = useState("");
  const [privilegeType, setPrivilegeType] = useState<DatabasePrivilegeType>("Select");
  const [objectType, setObjectType] = useState("");
  const [objectName, setObjectName] = useState("");

  const [reviewDate, setReviewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reviewFindings, setReviewFindings] = useState("");

  async function reload() {
    if (!id) return;
    const detail = await api.getDatabaseAccount(id);
    setAccount(detail);
    const instance = await api.getDatabaseInstance(detail.instanceId);
    setRoles(instance.roles);
    if (!grantRoleId && instance.roles[0]) setGrantRoleId(instance.roles[0].id);
    if (!privilegeRoleId && instance.roles[0]) setPrivilegeRoleId(instance.roles[0].id);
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

  if (!account) {
    return <section>{error ? <div className="alert alert-danger">{error}</div> : <p>Loading…</p>}</section>;
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>{account.databaseUsername}</h1>
          <p className="page-subtitle">{databaseInstanceLabel(account.instance)} · {humanize(account.accountType)}</p>
        </div>
        <span className={badgeClass(statusTone(account.complianceStatus))}>{humanize(account.complianceStatus)}</span>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <h3>Effective privileges</h3>
        <p className="page-subtitle">FR-DB-005: direct privileges plus everything inherited through a role, to any depth.</p>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Privilege</th>
                <th>Object</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {account.effectivePrivileges.map((p, idx) => (
                <tr key={idx}>
                  <td>
                    <span
                      className={badgeClass(
                        account.accountType === "ApplicationRuntime" && p.privilegeType === "Create" ? "danger" : "neutral",
                      )}
                    >
                      {humanize(p.privilegeType)}
                    </span>
                  </td>
                  <td>{p.objectType ?? "—"}</td>
                  <td>{p.source}</td>
                </tr>
              ))}
              {account.effectivePrivileges.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={3}>No privileges recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Add privilege</h3>
        <form
          className="form-row"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            runAction(() =>
              api.addDatabasePrivilege({
                accountId: privilegeHolder === "account" ? account.id : undefined,
                roleId: privilegeHolder === "role" ? privilegeRoleId : undefined,
                privilegeType,
                objectType: objectType || undefined,
                objectName: objectName || undefined,
              }),
            ).then(() => {
              setObjectType("");
              setObjectName("");
            });
          }}
        >
          <div className="field field-md">
            <label>Holder<span className="required-mark">*</span></label>
            <select value={privilegeHolder} onChange={(e) => setPrivilegeHolder(e.target.value as "account" | "role")}>
              <option value="account">This account (direct)</option>
              <option value="role">A role</option>
            </select>
          </div>
          {privilegeHolder === "role" && (
            <div className="field field-md">
              <label>Role<span className="required-mark">*</span></label>
              <select value={privilegeRoleId} onChange={(e) => setPrivilegeRoleId(e.target.value)} required>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.roleName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field field-md">
            <label>Privilege<span className="required-mark">*</span></label>
            <select value={privilegeType} onChange={(e) => setPrivilegeType(e.target.value as DatabasePrivilegeType)}>
              {PRIVILEGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </select>
          </div>
          {privilegeType === "Create" && (
            <div className="field field-md">
              <label>Object type</label>
              <input
                value={objectType}
                onChange={(e) => setObjectType(e.target.value)}
                placeholder="Table, View, Procedure…"
              />
            </div>
          )}
          <div className="field field-md">
            <label>Object name</label>
            <input value={objectName} onChange={(e) => setObjectName(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Add privilege
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Roles granted to this account</h3>
        <ul>
          {account.roleGrants.map((g) => (
            <li key={g.id}>{g.grantedRole.roleName}</li>
          ))}
          {account.roleGrants.length === 0 && <li className="text-muted">No roles granted yet.</li>}
        </ul>

        <div className="btn-row" style={{ marginBottom: "1rem" }}>
          <input placeholder="New role name" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || !newRoleName.trim()}
            onClick={() =>
              runAction(() => api.registerDatabaseRole(account.instanceId, newRoleName)).then(() => setNewRoleName(""))
            }
          >
            Create role on this instance
          </button>
        </div>

        <div className="btn-row">
          <select value={grantRoleId} onChange={(e) => setGrantRoleId(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.roleName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !grantRoleId}
            onClick={() => runAction(() => api.grantRoleToAccount(account.id, grantRoleId))}
          >
            Grant role to this account
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Record permission review</h3>
        <p className="page-subtitle">
          BR-034: next review defaults to 90 days out. Next due:{" "}
          {account.nextReviewDate ? new Date(account.nextReviewDate).toLocaleDateString() : "—"}
        </p>
        <form
          className="form-row"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            runAction(() => api.recordDatabaseReview(account.id, { reviewDate, findings: reviewFindings || undefined })).then(
              () => setReviewFindings(""),
            );
          }}
        >
          <div className="field field-md">
            <label>Review date<span className="required-mark">*</span></label>
            <input type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} required />
          </div>
          <div className="field field-lg">
            <label>Findings</label>
            <input value={reviewFindings} onChange={(e) => setReviewFindings(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Record review
          </button>
        </form>

        <div className="table-wrap" style={{ marginTop: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Reviewer</th>
                <th>Findings</th>
                <th>Next review</th>
              </tr>
            </thead>
            <tbody>
              {account.reviews.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.reviewDate).toLocaleDateString()}</td>
                  <td>{r.reviewer?.displayName ?? "—"}</td>
                  <td>{r.findings ?? "—"}</td>
                  <td>{new Date(r.nextReviewDate).toLocaleDateString()}</td>
                </tr>
              ))}
              {account.reviews.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={4}>No reviews recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
