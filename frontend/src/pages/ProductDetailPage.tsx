import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type ApplicationType, type ProductDetail, type Technology, type TechnologyRole } from "../lib/api";
import { badgeClass, severityTone, statusTone } from "../lib/ui";
import { OwnerControl } from "../components/OwnerControl";

const TECHNOLOGY_ROLE_OPTIONS: TechnologyRole[] = ["Runtime", "Framework", "Database", "Server", "OperatingSystem", "Other"];

// SCR-04 (minimal): product detail — applications and versions tabs
// flattened into one page for now.
export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [appCode, setAppCode] = useState("");
  const [appName, setAppName] = useState("");
  const [appType, setAppType] = useState<ApplicationType>("Web");

  const [versionLabel, setVersionLabel] = useState("");
  const [versionApplicationId, setVersionApplicationId] = useState("");
  const [lastResult, setLastResult] = useState<string | null>(null);

  const [technologies, setTechnologies] = useState<Technology[]>([]);
  const [stackApplicationId, setStackApplicationId] = useState("");
  const [stackProductVersionId, setStackProductVersionId] = useState("");
  const [stackTechnologyId, setStackTechnologyId] = useState("");
  const [stackVersionId, setStackVersionId] = useState("");
  const [stackRole, setStackRole] = useState<TechnologyRole>("Other");
  const [stackSubmitting, setStackSubmitting] = useState(false);

  const selectedStackTechnology = technologies.find((t) => t.id === stackTechnologyId);

  async function reload() {
    if (!id) return;
    const [detail, techs] = await Promise.all([api.getProduct(id), api.listTechnologies()]);
    setProduct(detail);
    setTechnologies(techs.items);
    if (!versionApplicationId && detail.applications[0]) {
      setVersionApplicationId(detail.applications[0].id);
    }
    if (!stackApplicationId && detail.applications[0]) {
      setStackApplicationId(detail.applications[0].id);
    }
    if (!stackTechnologyId && techs.items[0]) {
      setStackTechnologyId(techs.items[0].id);
      setStackVersionId(techs.items[0].versions[0]?.id ?? "");
      if (techs.items[0].category === "Database") setStackRole("Database");
    }
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function onReassignProductOwner(ownerUserId: string) {
    if (!id) return;
    await api.reassignProductOwner(id, ownerUserId);
    await reload();
  }

  async function onAddApplication(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setError(null);
    try {
      await api.createApplication(id, { code: appCode, name: appName, applicationType: appType });
      setAppCode("");
      setAppName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add application");
    }
  }

  async function onAddVersion(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setError(null);
    try {
      await api.createProductVersion(id, {
        applicationId: versionApplicationId || undefined,
        versionLabel,
        isCurrentStable: true,
      });
      setVersionLabel("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add version");
    }
  }

  async function onPublish(versionId: string) {
    setError(null);
    setLastResult(null);
    try {
      const result = await api.publishRelease(versionId);
      setLastResult(`Published. ${result.releasedVulnerabilities} vulnerabilitie(s) moved to Released.`);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not publish release");
    }
  }

  function onStackApplicationChange(applicationId: string) {
    setStackApplicationId(applicationId);
    setStackProductVersionId("");
  }

  function onStackTechnologyChange(technologyId: string) {
    setStackTechnologyId(technologyId);
    const technology = technologies.find((t) => t.id === technologyId);
    setStackVersionId(technology?.versions[0]?.id ?? "");
    // A Technology catalogued under the "Database" category is almost
    // always meant to be attached with role=Database too — defaulting
    // Role to "Other" here silently broke the Register Database Instance
    // form's auto-load (it only looks at role, not category) the one time
    // someone left Role on its default instead of changing it by hand.
    if (technology?.category === "Database") setStackRole("Database");
  }

  async function onAttachTechnology(e: FormEvent) {
    e.preventDefault();
    if (!stackApplicationId || !stackVersionId) return;
    setError(null);
    setStackSubmitting(true);
    try {
      await api.attachApplicationTechnology(stackApplicationId, stackVersionId, stackRole, stackProductVersionId || undefined);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not attach technology");
    } finally {
      setStackSubmitting(false);
    }
  }

  async function onDetachTechnology(rowId: string) {
    setError(null);
    try {
      await api.archiveApplicationTechnology(rowId);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not remove technology");
    }
  }

  if (!product) {
    return <div className="app-loading">{error ?? "Loading…"}</div>;
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>
            {product.name} <span className="page-meta">({product.code})</span>
          </h1>
          <p className="page-subtitle">
            <span className={badgeClass(severityTone(product.businessCriticality))}>
              {product.businessCriticality}
            </span>{" "}
            <span className={badgeClass(statusTone(product.status))}>{product.status}</span>
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {lastResult && <div className="alert alert-success">{lastResult}</div>}

      <div className="card">
        <h3>Security owner</h3>
        <p className="page-subtitle">
          Whoever is accountable for this product's security posture. Distinct from the (still unassignable here)
          technical lead.
        </p>
        <OwnerControl owner={product.owner} onReassign={onReassignProductOwner} />
      </div>

      <div className="card">
        <h3>Applications</h3>
        <div className="table-wrap" style={{ marginBottom: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Code</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {product.applications.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.code}</td>
                  <td>{a.applicationType}</td>
                </tr>
              ))}
              {product.applications.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={3}>None yet — add one below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <form onSubmit={onAddApplication} className="form-row">
          <div className="field field-md">
            <label>Code<span className="required-mark">*</span></label>
            <input value={appCode} onChange={(e) => setAppCode(e.target.value)} required />
          </div>
          <div className="field field-lg">
            <label>Name<span className="required-mark">*</span></label>
            <input value={appName} onChange={(e) => setAppName(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Type<span className="required-mark">*</span></label>
            <select value={appType} onChange={(e) => setAppType(e.target.value as ApplicationType)}>
              <option>Web</option>
              <option>Mobile</option>
              <option>Desktop</option>
              <option>Api</option>
              <option>Batch</option>
              <option>DatabaseComponent</option>
              <option>Other</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary">
            Add application
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Versions</h3>
        <p className="page-subtitle">
          "Current stable" marks a version as a supported, current-production release — it is not exclusive, since
          different clients can be in production on different versions of the same application at the same time
          (e.g. one client still on v1 while another is already on v2).
        </p>
        <ul style={{ marginBottom: "1rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {product.productVersions.map((v) => (
            <li
              key={v.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.6rem",
                padding: "0.6rem 0.75rem",
                border: "1px solid var(--color-border)",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <strong>{v.versionLabel}</strong>
              {v.isCurrentStable && <span className="badge badge-info">current stable</span>}
              <span className={badgeClass(statusTone(v.supportStatus))}>{v.supportStatus}</span>
              <button className="btn btn-secondary btn-sm" style={{ marginLeft: "auto" }} onClick={() => onPublish(v.id)}>
                Publish release
              </button>
            </li>
          ))}
          {product.productVersions.length === 0 && <li className="page-subtitle">None yet — add one below.</li>}
        </ul>
        <form onSubmit={onAddVersion} className="form-row">
          <div className="field field-md">
            <label>Application</label>
            <select value={versionApplicationId} onChange={(e) => setVersionApplicationId(e.target.value)}>
              <option value="">(whole product)</option>
              {product.applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Version label<span className="required-mark">*</span></label>
            <input value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary">
            Add version (as current stable)
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Technology stack</h3>
        <p className="page-subtitle">
          Tools, languages, operating systems and other technologies each application runs on — with version. Scope
          an entry to one application version if the stack changed release to release, or leave it as the
          application-wide baseline. Add categories or new entries from{" "}
          <Link to="/configuration/technologies">Configuration</Link>.
        </p>
        <div className="table-wrap" style={{ marginBottom: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Application</th>
                <th>Applies to</th>
                <th>Category</th>
                <th>Technology</th>
                <th>Version</th>
                <th>Role</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {product.applications.flatMap((a) =>
                a.applicationTechnologies.map((at) => (
                  <tr key={at.id}>
                    <td>{a.name}</td>
                    <td>
                      {at.productVersion ? (
                        <span className="badge badge-info">{at.productVersion.versionLabel}</span>
                      ) : (
                        <span className="page-subtitle">All versions</span>
                      )}
                    </td>
                    <td>{at.technologyVersion.technology.category}</td>
                    <td>{at.technologyVersion.technology.name}</td>
                    <td>{at.technologyVersion.versionLabel}</td>
                    <td>{at.role}</td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => onDetachTechnology(at.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                )),
              )}
              {product.applications.every((a) => a.applicationTechnologies.length === 0) && (
                <tr className="empty-row">
                  <td colSpan={7}>None yet — attach one below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <form onSubmit={onAttachTechnology} className="form-row">
          <div className="field field-md">
            <label>Application<span className="required-mark">*</span></label>
            <select value={stackApplicationId} onChange={(e) => onStackApplicationChange(e.target.value)} required>
              {product.applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Applies to version</label>
            <select value={stackProductVersionId} onChange={(e) => setStackProductVersionId(e.target.value)}>
              <option value="">All versions (application-wide baseline)</option>
              {product.productVersions
                .filter((v) => v.applicationId === stackApplicationId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.versionLabel}
                  </option>
                ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Technology<span className="required-mark">*</span></label>
            <select
              value={stackTechnologyId}
              onChange={(e) => onStackTechnologyChange(e.target.value)}
              required
            >
              {technologies.length === 0 && <option value="">(add one in Configuration first)</option>}
              {technologies.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.category} — {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Version<span className="required-mark">*</span></label>
            <select value={stackVersionId} onChange={(e) => setStackVersionId(e.target.value)} required>
              {(selectedStackTechnology?.versions ?? []).length === 0 && (
                <option value="">(add a version in Configuration first)</option>
              )}
              {selectedStackTechnology?.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionLabel}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Role</label>
            <select value={stackRole} onChange={(e) => setStackRole(e.target.value as TechnologyRole)}>
              {TECHNOLOGY_ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={stackSubmitting || !stackApplicationId || !stackVersionId}
          >
            {stackSubmitting ? "Attaching…" : "Attach to application"}
          </button>
        </form>
      </div>
    </section>
  );
}
