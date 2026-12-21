import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import {
  api,
  ApiError,
  type Application,
  type ClientDetail,
  type ClientProductSupportStatus,
  type Environment,
  type ProductVersion,
} from "../lib/api";
import { badgeClass, statusTone } from "../lib/ui";

const SUPPORT_STATUS_OPTIONS: ClientProductSupportStatus[] = ["Active", "Suspended", "Ended"];

// SCR-06 (minimal): client detail — licensed products and installations,
// plus the form that creates one (which is what assigns a product to the
// client and copies its technology/dependency baseline, per BR-008).
export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [applicationId, setApplicationId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [productVersions, setProductVersions] = useState<ProductVersion[]>([]);
  const [installVersionId, setInstallVersionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editContractReference, setEditContractReference] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editSupportStatus, setEditSupportStatus] = useState<ClientProductSupportStatus>("Active");

  async function loadProductVersions(appId: string, apps: Application[]) {
    const application = apps.find((a) => a.id === appId);
    if (!application) {
      setProductVersions([]);
      return;
    }
    const product = await api.getProduct(application.productId);
    setProductVersions(product.productVersions.filter((v) => v.applicationId === appId || v.applicationId === null));
  }

  async function reload() {
    if (!id) return;
    const [detail, apps, envs] = await Promise.all([
      api.getClient(id),
      api.listApplications(),
      api.listEnvironments(),
    ]);
    setClient(detail);
    setApplications(apps.items);
    setEnvironments(envs.items);
    const effectiveApplicationId = applicationId || apps.items[0]?.id || "";
    if (!applicationId && effectiveApplicationId) setApplicationId(effectiveApplicationId);
    if (!environmentId && envs.items[0]) setEnvironmentId(envs.items[0].id);
    if (effectiveApplicationId) await loadProductVersions(effectiveApplicationId, apps.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function onApplicationChange(appId: string) {
    setApplicationId(appId);
    setInstallVersionId("");
    loadProductVersions(appId, applications).catch((err) =>
      setError(err instanceof ApiError ? err.problem.title : "Could not load versions"),
    );
  }

  async function onCreateInstallation(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setError(null);
    setLastResult(null);
    try {
      const installation = await api.createInstallation(id, {
        applicationId,
        environmentId,
        deployedVersionId: installVersionId || undefined,
      });
      const inherited =
        (installation as unknown as {
          installationTechnologies?: unknown[];
          dependencyVersions?: unknown[];
        }).installationTechnologies?.length ?? 0;
      setLastResult(`Installation created. Baseline inherited: ${inherited} technology row(s).`);
      setInstallVersionId("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not create installation");
    }
  }

  function startEditProduct(cp: ClientDetail["clientProducts"][number]) {
    setEditingProductId(cp.id);
    setEditContractReference(cp.contractReference ?? "");
    setEditStartDate(cp.startDate ? cp.startDate.slice(0, 10) : "");
    setEditSupportStatus(cp.supportStatus);
    setError(null);
  }

  async function onSaveProductEdit(e: FormEvent) {
    e.preventDefault();
    if (!id || !editingProductId) return;
    setError(null);
    try {
      await api.updateClientProduct(id, editingProductId, {
        contractReference: editContractReference || undefined,
        startDate: editStartDate || undefined,
        supportStatus: editSupportStatus,
      });
      setEditingProductId(null);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not update product");
    }
  }

  async function onArchiveProduct(cp: ClientDetail["clientProducts"][number]) {
    if (!id) return;
    if (!window.confirm(`Unassign ${cp.product.name} from this client?`)) return;
    setError(null);
    try {
      await api.archiveClientProduct(id, cp.id);
      if (editingProductId === cp.id) setEditingProductId(null);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not unassign product");
    }
  }

  if (!client) {
    return <div className="app-loading">{error ?? "Loading…"}</div>;
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>
            {client.name} <span className="page-meta">({client.code})</span>
          </h1>
          <p className="page-subtitle">
            {client.clientCategory} · <span className={badgeClass(statusTone(client.status))}>{client.status}</span>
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
        <h3>Licensed products</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Contract reference</th>
                <th>Start date</th>
                <th>Support status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {client.clientProducts.map((cp) =>
                editingProductId === cp.id ? (
                  <tr key={cp.id}>
                    <td colSpan={5}>
                      <form onSubmit={onSaveProductEdit} className="form-row">
                        <div className="field field-md">
                          <label>{cp.product.name} — contract reference</label>
                          <input
                            value={editContractReference}
                            onChange={(e) => setEditContractReference(e.target.value)}
                            maxLength={80}
                          />
                        </div>
                        <div className="field field-sm">
                          <label>Start date</label>
                          <input
                            type="date"
                            value={editStartDate}
                            onChange={(e) => setEditStartDate(e.target.value)}
                          />
                        </div>
                        <div className="field field-sm">
                          <label>Support status</label>
                          <select
                            value={editSupportStatus}
                            onChange={(e) => setEditSupportStatus(e.target.value as ClientProductSupportStatus)}
                          >
                            {SUPPORT_STATUS_OPTIONS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button type="submit" className="btn btn-primary">
                          Save
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setEditingProductId(null)}>
                          Cancel
                        </button>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={cp.id}>
                    <td>{cp.product.name}</td>
                    <td>{cp.contractReference ?? "—"}</td>
                    <td>{cp.startDate ? cp.startDate.slice(0, 10) : "—"}</td>
                    <td>
                      <span className={badgeClass(statusTone(cp.supportStatus))}>{cp.supportStatus}</span>
                    </td>
                    <td>
                      <button type="button" className="btn btn-secondary" onClick={() => startEditProduct(cp)}>
                        Edit
                      </button>{" "}
                      <button type="button" className="btn btn-danger" onClick={() => onArchiveProduct(cp)}>
                        Unassign
                      </button>
                    </td>
                  </tr>
                ),
              )}
              {client.clientProducts.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={5}>None yet — create an installation below to assign one.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Installations</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Application</th>
                <th>Environment</th>
                <th>Version</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {client.installations.map((inst) => (
                <tr key={inst.id}>
                  <td>{inst.application?.name}</td>
                  <td>{inst.environment?.name}</td>
                  <td>{inst.deployedVersion?.versionLabel ?? "—"}</td>
                  <td>
                    <span className={badgeClass(statusTone(inst.status))}>{inst.status}</span>
                  </td>
                </tr>
              ))}
              {client.installations.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={4}>None yet — assign a product below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Assign a product (create an installation)</h3>
        <form onSubmit={onCreateInstallation} className="form-row">
          <div className="field field-lg">
            <label>Application<span className="required-mark">*</span></label>
            <select value={applicationId} onChange={(e) => onApplicationChange(e.target.value)} required>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.product?.name} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Environment<span className="required-mark">*</span></label>
            <select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} required>
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Version</label>
            <select value={installVersionId} onChange={(e) => setInstallVersionId(e.target.value)}>
              <option value="">(not specified)</option>
              {productVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionLabel}
                  {v.isCurrentStable ? " (current stable)" : ""}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary">
            Create installation
          </button>
        </form>
      </div>
    </section>
  );
}
