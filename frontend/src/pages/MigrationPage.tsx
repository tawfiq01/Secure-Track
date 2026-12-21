import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, type ImportJob, type ImportMode, type Role } from "../lib/api";
import { Link } from "react-router-dom";
import { badgeClass, statusTone } from "../lib/ui";

// FR-IMP (bulk import, Section 14.21): upload a CSV or Excel file, see a
// preview of what would be created/updated and what's wrong before anything
// is saved, then confirm. Two import types share this one page and the same
// two-phase preview/commit mechanics — only the natural key, the column
// headers and the API endpoints they call differ:
//  - Employees: natural key is Employee ID.
//  - Technologies: natural key is Name+Category for the Technology, and
//    Name+Category+Version Label for its optional TechnologyVersion — several
//    rows can share one Technology to add more than one of its versions.
// .xlsx/.xls/.xlsm go through SheetJS's own CDN-distributed build in both
// cases (see employeeImport.service.ts's comment — the npm-registry build
// has unpatched CVEs SheetJS no longer fixes there).
type MigrationType = "employee" | "technology";

interface MigrationConfig {
  tabLabel: string;
  heading: string;
  description: string;
  headers: string[];
  templateBase: string;
  list: () => Promise<{ items: ImportJob[] }>;
  upload: (file: File, mode: ImportMode) => Promise<ImportJob>;
  commit: (id: string) => Promise<ImportJob>;
  discard: (id: string) => Promise<ImportJob>;
  get: (id: string) => Promise<ImportJob>;
}

const EMPLOYEE_CONFIG: MigrationConfig = {
  tabLabel: "Employees",
  heading: "Upload employees",
  description:
    "A row whose Employee ID already exists updates that employee instead of creating a new one; Password is " +
    "required for a new employee and optional for an update (leave blank to keep the current password).",
  headers: [
    "Employee ID",
    "Name",
    "Email",
    "Password",
    "Role",
    "Team",
    "Department",
    "Division",
    "Reporting Manager Employee ID",
    "Designation",
    "Grade",
  ],
  templateBase: "/api/v1/employee-imports",
  list: () => api.listEmployeeImports(),
  upload: (file, mode) => api.uploadEmployeeImport(file, mode),
  commit: (id) => api.commitEmployeeImport(id),
  discard: (id) => api.discardEmployeeImport(id),
  get: (id) => api.getEmployeeImport(id),
};

const TECHNOLOGY_CONFIG: MigrationConfig = {
  tabLabel: "Technologies",
  heading: "Upload technologies",
  description:
    "A row whose Name+Category already exists updates that technology's Vendor/Description instead of creating a " +
    "second one. Version Label is optional — leave it blank to only add/update the technology itself, or set it to " +
    "also add/update one of its versions (several rows can share one Name+Category to add several versions). " +
    "Support Status, Release Date, End Of Support Date, Is Recommended and Notes only apply when Version Label is set.",
  headers: [
    "Name",
    "Category",
    "Vendor",
    "Description",
    "Version Label",
    "Support Status",
    "Release Date",
    "End Of Support Date",
    "Is Recommended",
    "Notes",
  ],
  templateBase: "/api/v1/technology-imports",
  list: () => api.listTechnologyImports(),
  upload: (file, mode) => api.uploadTechnologyImport(file, mode),
  commit: (id) => api.commitTechnologyImport(id),
  discard: (id) => api.discardTechnologyImport(id),
  get: (id) => api.getTechnologyImport(id),
};

export function MigrationPage() {
  const [activeType, setActiveType] = useState<MigrationType>("employee");
  const config = activeType === "employee" ? EMPLOYEE_CONFIG : TECHNOLOGY_CONFIG;

  const [history, setHistory] = useState<ImportJob[]>([]);
  const [current, setCurrent] = useState<ImportJob | null>(null);
  const [mode, setMode] = useState<ImportMode>("ValidRowsOnly");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function reloadHistory(cfg: MigrationConfig) {
    const { items } = await cfg.list();
    setHistory(items);
  }

  useEffect(() => {
    setCurrent(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    reloadHistory(config).catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // The Role column (Employees only) is matched against these — same
    // lookup Configuration → Roles manages, so a role added there shows up
    // here immediately.
    if (activeType === "employee") {
      api
        .listRoles()
        .then((r) => setRoles(r.items))
        .catch(() => setRoles([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeType]);

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const job = await config.upload(file, mode);
      setCurrent(job);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await reloadHistory(config);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not upload the file");
    } finally {
      setUploading(false);
    }
  }

  async function onCommit() {
    if (!current) return;
    setError(null);
    setBusy(true);
    try {
      const job = await config.commit(current.id);
      setCurrent(job);
      await reloadHistory(config);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not commit the import");
    } finally {
      setBusy(false);
    }
  }

  async function onDiscard() {
    if (!current) return;
    setError(null);
    setBusy(true);
    try {
      const job = await config.discard(current.id);
      setCurrent(job);
      await reloadHistory(config);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not discard the import");
    } finally {
      setBusy(false);
    }
  }

  async function viewJob(id: string) {
    setError(null);
    try {
      const job = await config.get(id);
      setCurrent(job);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not load that import");
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Migration</h1>
          <p className="page-subtitle">Bulk-import records from a CSV or Excel file (FR-IMP).</p>
        </div>
      </header>

      <div className="tabs" style={{ marginBottom: "1rem" }}>
        {([EMPLOYEE_CONFIG, TECHNOLOGY_CONFIG] as const).map((cfg) => (
          <button
            key={cfg.tabLabel}
            type="button"
            className={`tab ${cfg === config ? "tab-active" : ""}`}
            onClick={() => setActiveType(cfg === EMPLOYEE_CONFIG ? "employee" : "technology")}
          >
            {cfg.tabLabel}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <h3>{config.heading}</h3>
        <p className="page-subtitle">
          .csv, .xlsx, .xls or .xlsm, header row required with these exact columns: {config.headers.join(", ")}.{" "}
          {config.description} Nothing is saved until you review the preview below and commit.
        </p>
        <div className="btn-row" style={{ marginBottom: "1rem" }}>
          <a className="btn btn-secondary" href={`${config.templateBase}/template.xlsx`} target="_blank" rel="noreferrer">
            Download Excel template
          </a>
          <a className="btn btn-secondary" href={`${config.templateBase}/template.csv`} target="_blank" rel="noreferrer">
            Download CSV template
          </a>
        </div>

        {activeType === "employee" && (
          <>
            <p className="page-subtitle" style={{ marginBottom: "0.4rem" }}>
              Valid values for the Role column (managed in <Link to="/configuration/roles">Configuration → Roles</Link>,
              matched by name or code — add one there to use it here):
            </p>
            <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
              {roles.map((r) => (
                <li key={r.id} className="badge badge-info">
                  {r.name}
                </li>
              ))}
              {roles.length === 0 && (
                <li className="page-subtitle">
                  No roles configured yet — add one in <Link to="/configuration/roles">Configuration → Roles</Link>{" "}
                  first.
                </li>
              )}
            </ul>
          </>
        )}

        {activeType === "technology" && (
          <p className="page-subtitle" style={{ marginBottom: "1rem" }}>
            Valid values for the Category column are managed in{" "}
            <Link to="/configuration/technologies">Configuration → Technologies</Link> (add one there to use it
            here); Support Status, when given, must be one of Supported, Maintenance, Deprecated, EndOfSupport.
          </p>
        )}

        <form onSubmit={onUpload} className="form-row">
          <div className="field field-lg">
            <label>File<span className="required-mark">*</span></label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              required
            />
          </div>
          <div className="field field-md">
            <label>If a row has an error</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as ImportMode)}>
              <option value="ValidRowsOnly">Import the valid rows, skip the rest</option>
              <option value="AllOrNothing">Import nothing if any row has an error</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading ? "Uploading…" : "Upload & validate"}
          </button>
        </form>
      </div>

      {current && (
        <div className="card">
          <h3>
            {current.batchCode} — <span className={badgeClass(statusTone(current.status))}>{current.status}</span>
          </h3>
          <p className="page-subtitle">
            {current.fileName}: {current.totalRows} row(s), {current.validRows} valid, {current.errorRows} error(s),{" "}
            {current.committedRows} committed.
          </p>

          {current.status === "Preview" && (
            <div className="form-row" style={{ marginBottom: "1rem" }}>
              <button type="button" className="btn btn-primary" onClick={onCommit} disabled={busy}>
                {busy ? "Committing…" : `Commit ${current.validRows} row(s)`}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onDiscard} disabled={busy}>
                Discard
              </button>
            </div>
          )}

          {current.errors && current.errors.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Column</th>
                    <th>Problem</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {current.errors.map((e) => (
                    <tr key={e.id}>
                      <td>{e.rowNumber}</td>
                      <td>{e.columnName ?? "—"}</td>
                      <td>{e.errorMessage}</td>
                      <td>{e.rawValue ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h3>Import history — {config.tabLabel}</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Batch</th>
                <th>File</th>
                <th>Status</th>
                <th>Rows</th>
                <th>Committed</th>
                <th>Started by</th>
                <th>Started at</th>
              </tr>
            </thead>
            <tbody>
              {history.map((j) => (
                <tr key={j.id}>
                  <td>
                    <button type="button" className="link-button" onClick={() => viewJob(j.id)}>
                      {j.batchCode}
                    </button>
                  </td>
                  <td>{j.fileName}</td>
                  <td>
                    <span className={badgeClass(statusTone(j.status))}>{j.status}</span>
                  </td>
                  <td>
                    {j.validRows}/{j.totalRows} valid
                  </td>
                  <td>{j.committedRows}</td>
                  <td>{j.starter?.displayName ?? "—"}</td>
                  <td>{new Date(j.startedAt).toLocaleString()}</td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={7}>No imports yet — upload a file above.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
