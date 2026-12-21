import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  api,
  ApiError,
  type DatabaseTypeOption,
  type Dependency,
  type DependencyEcosystem,
  type Role,
  type RoleDetail,
  type SupportStatus,
  type Technology,
  type TechnologyCategory,
  type User,
  type VulnerabilityCategory,
} from "../lib/api";
import { EmployeePicker } from "../components/EmployeePicker";
import { badgeClass, statusTone } from "../lib/ui";
import { useAuth } from "../lib/AuthContext";
import { useBranding } from "../lib/BrandingContext";

// Configuration is a submenu (see Layout.tsx's NAV_ITEMS "children"): each
// lookup that feeds the vulnerability detail page's "Add component" form
// (FR-VUL-004) and an application's technology/dependency baseline gets its
// own route/page below instead of one long combined page.

export function ConfigCategoriesPage() {
  const [categories, setCategories] = useState<TechnologyCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function reload() {
    const cats = await api.listTechnologyCategories();
    setCategories(cats.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onAddCategory(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createTechnologyCategory({ name: categoryName });
      setCategoryName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add category");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Technology categories</h1>
          <p className="page-subtitle">
            The dropdown values offered for a technology's category (Tool, Language, OS, …) — add more here as
            needed, no code change required (BR-009).
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
          {categories.map((c) => (
            <li key={c.id} className="badge badge-info">
              {c.name}
            </li>
          ))}
          {categories.length === 0 && <li className="page-subtitle">None yet — add one below.</li>}
        </ul>
        <form onSubmit={onAddCategory} className="form-row">
          <div className="field field-md">
            <label>Category name<span className="required-mark">*</span></label>
            <input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} required placeholder="Tool" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Adding…" : "Add category"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ConfigTechnologiesPage() {
  const [technologies, setTechnologies] = useState<Technology[]>([]);
  const [categories, setCategories] = useState<TechnologyCategory[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [techName, setTechName] = useState("");
  const [techCategory, setTechCategory] = useState("");
  const [techVendor, setTechVendor] = useState("");
  const [techSubmitting, setTechSubmitting] = useState(false);

  const [versionTechnologyId, setVersionTechnologyId] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [versionSupportStatus, setVersionSupportStatus] = useState<SupportStatus>("Supported");
  const [versionSubmitting, setVersionSubmitting] = useState(false);

  async function reload() {
    const [techs, cats] = await Promise.all([api.listTechnologies(), api.listTechnologyCategories()]);
    setTechnologies(techs.items);
    setCategories(cats.items);
    if (!versionTechnologyId && techs.items[0]) setVersionTechnologyId(techs.items[0].id);
    if (!techCategory && cats.items[0]) setTechCategory(cats.items[0].name);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onAddTechnology(e: FormEvent) {
    e.preventDefault();
    if (!techCategory) return;
    setError(null);
    setTechSubmitting(true);
    try {
      await api.createTechnology({ name: techName, category: techCategory, vendor: techVendor || undefined });
      setTechName("");
      setTechVendor("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add technology");
    } finally {
      setTechSubmitting(false);
    }
  }

  async function onAddVersion(e: FormEvent) {
    e.preventDefault();
    if (!versionTechnologyId) return;
    setError(null);
    setVersionSubmitting(true);
    try {
      await api.createTechnologyVersion(versionTechnologyId, {
        versionLabel,
        supportStatus: versionSupportStatus,
      });
      setVersionLabel("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add version");
    } finally {
      setVersionSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Technologies</h1>
          <p className="page-subtitle">
            The technology catalog (FR-TEC) — tools, languages, operating systems and more, each with its own
            versions, available on a product's "Technology stack" and a vulnerability's "Add component" form.
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <div className="table-wrap" style={{ marginBottom: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Vendor</th>
                <th>Versions</th>
              </tr>
            </thead>
            <tbody>
              {technologies.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>{t.category}</td>
                  <td>{t.vendor ?? "—"}</td>
                  <td>
                    {t.versions.length === 0 && "—"}
                    {t.versions.map((v) => (
                      <span key={v.id} className={badgeClass(statusTone(v.supportStatus))} style={{ marginRight: "0.3rem" }}>
                        {v.versionLabel} ({v.supportStatus})
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
              {technologies.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={4}>No technologies yet — add one below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={onAddTechnology} className="form-row" style={{ marginBottom: "1rem" }}>
          <div className="field field-md">
            <label>Name<span className="required-mark">*</span></label>
            <input value={techName} onChange={(e) => setTechName(e.target.value)} required placeholder="Apache Tomcat" />
          </div>
          <div className="field field-md">
            <label>Category<span className="required-mark">*</span></label>
            <select value={techCategory} onChange={(e) => setTechCategory(e.target.value)} required>
              {categories.length === 0 && <option value="">(add a category in Technology categories first)</option>}
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Vendor</label>
            <input value={techVendor} onChange={(e) => setTechVendor(e.target.value)} placeholder="Apache Software Foundation" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={techSubmitting || !techCategory}>
            {techSubmitting ? "Adding…" : "Add technology"}
          </button>
        </form>

        <form onSubmit={onAddVersion} className="form-row">
          <div className="field field-md">
            <label>Technology<span className="required-mark">*</span></label>
            <select value={versionTechnologyId} onChange={(e) => setVersionTechnologyId(e.target.value)} required>
              {technologies.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Version label<span className="required-mark">*</span></label>
            <input value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} required placeholder="9.0.65" />
          </div>
          <div className="field field-md">
            <label>Support status</label>
            <select value={versionSupportStatus} onChange={(e) => setVersionSupportStatus(e.target.value as SupportStatus)}>
              <option value="Supported">Supported</option>
              <option value="Maintenance">Maintenance</option>
              <option value="Deprecated">Deprecated</option>
              <option value="EndOfSupport">End of support</option>
            </select>
          </div>
          <button type="submit" className="btn btn-secondary" disabled={versionSubmitting || !versionTechnologyId}>
            {versionSubmitting ? "Adding…" : "Add version"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ConfigDatabaseTypesPage() {
  const [databaseTypes, setDatabaseTypes] = useState<DatabaseTypeOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [typeName, setTypeName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function reload() {
    const types = await api.listDatabaseTypes();
    setDatabaseTypes(types.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onAddType(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createDatabaseType({ name: typeName });
      setTypeName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add database type");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Database types</h1>
          <p className="page-subtitle">
            The dropdown values offered for a database instance's engine (Oracle, PostgreSql, MySql, …) on the
            Database permissions "Register database instance" form — add more here as needed, no code change
            required (BR-009).
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
          {databaseTypes.map((t) => (
            <li key={t.id} className="badge badge-info">
              {t.name}
            </li>
          ))}
          {databaseTypes.length === 0 && <li className="page-subtitle">None yet — add one below.</li>}
        </ul>
        <form onSubmit={onAddType} className="form-row">
          <div className="field field-md">
            <label>Database type name<span className="required-mark">*</span></label>
            <input value={typeName} onChange={(e) => setTypeName(e.target.value)} required placeholder="MariaDb" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Adding…" : "Add database type"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ConfigVulnerabilityCategoriesPage() {
  const [categories, setCategories] = useState<VulnerabilityCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function reload() {
    const cats = await api.listVulnerabilityCategories();
    setCategories(cats.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onAddCategory(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createVulnerabilityCategory({ name: categoryName });
      setCategoryName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add category");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Vulnerability categories</h1>
          <p className="page-subtitle">
            The dropdown values offered for a vulnerability's category (Injection, Broken Access Control, …) on the
            Vulnerabilities page's Quick Add form — add more here as needed, no code change required (BR-009).
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
          {categories.map((c) => (
            <li key={c.id} className="badge badge-info">
              {c.name}
            </li>
          ))}
          {categories.length === 0 && <li className="page-subtitle">None yet — add one below.</li>}
        </ul>
        <form onSubmit={onAddCategory} className="form-row">
          <div className="field field-md">
            <label>Category name<span className="required-mark">*</span></label>
            <input
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              required
              placeholder="Broken Access Control"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Adding…" : "Add category"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ConfigDependenciesPage() {
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [depEcosystem, setDepEcosystem] = useState<DependencyEcosystem>("Npm");
  const [depName, setDepName] = useState("");
  const [depSubmitting, setDepSubmitting] = useState(false);

  async function reload() {
    const deps = await api.listDependencies();
    setDependencies(deps.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onAddDependency(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDepSubmitting(true);
    try {
      await api.createDependency({ ecosystem: depEcosystem, name: depName });
      setDepName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add dependency");
    } finally {
      setDepSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Dependencies</h1>
          <p className="page-subtitle">
            The dependency catalog (FR-DEP) — third-party libraries available on an application's dependency
            baseline and a vulnerability's "Add component" form.
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <div className="table-wrap" style={{ marginBottom: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Ecosystem</th>
              </tr>
            </thead>
            <tbody>
              {dependencies.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{d.ecosystem}</td>
                </tr>
              ))}
              {dependencies.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={2}>No dependencies yet — add one below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={onAddDependency} className="form-row">
          <div className="field field-md">
            <label>Ecosystem<span className="required-mark">*</span></label>
            <select value={depEcosystem} onChange={(e) => setDepEcosystem(e.target.value as DependencyEcosystem)}>
              <option value="Npm">Npm</option>
              <option value="Maven">Maven</option>
              <option value="NuGet">NuGet</option>
              <option value="PyPI">PyPI</option>
              <option value="Pub">Pub</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div className="field field-md">
            <label>Name<span className="required-mark">*</span></label>
            <input value={depName} onChange={(e) => setDepName(e.target.value)} required placeholder="acme-json" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={depSubmitting}>
            {depSubmitting ? "Adding…" : "Add dependency"}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ConfigRolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [roleCode, setRoleCode] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [detail, setDetail] = useState<RoleDetail | null>(null);
  const [mappingBusy, setMappingBusy] = useState(false);

  async function reload(keepSelection?: string) {
    const list = await api.listRoles();
    setRoles(list.items);
    if (keepSelection) {
      setSelectedRoleId(keepSelection);
    } else if (!selectedRoleId && list.items[0]) {
      setSelectedRoleId(list.items[0].id);
    }
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedRoleId) {
      setDetail(null);
      return;
    }
    api
      .getRole(selectedRoleId)
      .then(setDetail)
      .catch((err) => setError(err instanceof ApiError ? err.problem.title : "Could not load that role"));
  }, [selectedRoleId]);

  async function onAddRole(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const role = await api.createRole({
        code: roleCode,
        name: roleName,
        description: roleDescription || undefined,
      });
      setRoleCode("");
      setRoleName("");
      setRoleDescription("");
      await reload(role.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add role");
    } finally {
      setSubmitting(false);
    }
  }

  async function onPickUser(user: User) {
    if (!selectedRoleId) return;
    setError(null);
    setMappingBusy(true);
    try {
      const d = await api.assignUserToRole(selectedRoleId, user.id);
      setDetail(d);
      await reload(selectedRoleId);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not map this user to the role");
    } finally {
      setMappingBusy(false);
    }
  }

  async function onRemoveUser(userId: string) {
    if (!selectedRoleId) return;
    setError(null);
    setMappingBusy(true);
    try {
      const d = await api.unassignUserFromRole(selectedRoleId, userId);
      setDetail(d);
      await reload(selectedRoleId);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not remove this user from the role");
    } finally {
      setMappingBusy(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Roles</h1>
          <p className="page-subtitle">
            Roles available to map to a user — here, or through the Migration page's Role column (FR-IMP). A role
            added here is matched by name or code, so it's usable in the very next CSV/Excel import with no extra
            step.
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <div className="table-wrap" style={{ marginBottom: "1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Description</th>
                <th>Mapped users</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.description ?? "—"}</td>
                  <td>{r.userCount}</td>
                </tr>
              ))}
              {roles.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={4}>No roles yet — add one below.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={onAddRole} className="form-row">
          <div className="field field-md">
            <label>Code<span className="required-mark">*</span></label>
            <input
              value={roleCode}
              onChange={(e) => setRoleCode(e.target.value)}
              required
              placeholder="SECURITY_MANAGER"
            />
          </div>
          <div className="field field-md">
            <label>Name<span className="required-mark">*</span></label>
            <input
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              required
              placeholder="Security Manager"
            />
          </div>
          <div className="field field-lg">
            <label>Description</label>
            <input
              value={roleDescription}
              onChange={(e) => setRoleDescription(e.target.value)}
              placeholder="Optional"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Adding…" : "Add role"}
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Map a role to a user</h3>
        <div className="form-row" style={{ marginBottom: "1rem" }}>
          <div className="field field-md">
            <label>Role</label>
            <select value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
              {roles.length === 0 && <option value="">(add a role above first)</option>}
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-lg">
            <label>Add user</label>
            <EmployeePicker onPick={onPickUser} width="100%" />
          </div>
        </div>

        <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {detail?.users.map((u) => (
            <li key={u.id} className="badge badge-info">
              {u.displayName} <span className="page-meta">#{u.id}</span>{" "}
              <button
                type="button"
                className="link-button"
                disabled={mappingBusy}
                onClick={() => onRemoveUser(u.id)}
                style={{ marginLeft: "0.3rem" }}
              >
                remove
              </button>
            </li>
          ))}
          {detail && detail.users.length === 0 && (
            <li className="page-subtitle">No users mapped to this role yet.</li>
          )}
        </ul>
      </div>
    </section>
  );
}

const BRANDING_ACCEPT = "image/png,image/jpeg,image/svg+xml,image/webp,image/x-icon,image/vnd.microsoft.icon,.ico";
const BRANDING_MAX_BYTES = 1 * 1024 * 1024; // matches branding.routes.ts's own multer limit

function BrandingAssetCard({
  kind,
  title,
  description,
  previewClassName,
}: {
  kind: "logo" | "favicon";
  title: string;
  description: string;
  previewClassName: string;
}) {
  const { user } = useAuth();
  const { branding, reloadBranding } = useBranding();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asset = branding[kind];
  const canManage = user?.isSuperAdmin ?? false;

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // same file can be re-picked after an error
    if (!file) return;
    if (file.size > BRANDING_MAX_BYTES) {
      setError("That file is over the 1 MB limit — resize or re-export it smaller and try again.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.uploadBrandingAsset(kind, file);
      await reloadBranding();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : `Could not upload the ${kind}`);
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    setError(null);
    setBusy(true);
    try {
      await api.clearBrandingAsset(kind);
      await reloadBranding();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : `Could not remove the ${kind}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h3>{title}</h3>
      <p className="page-subtitle">{description}</p>
      {!canManage && (
        <p className="page-subtitle">Only a Super Administrator can change this — ask one to make the change for you.</p>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      <div className="form-row" style={{ alignItems: "center" }}>
        <div className={previewClassName}>
          {asset ? <img src={asset.dataUrl} alt={title} /> : <span className="page-subtitle">Default</span>}
        </div>
        <div className="field field-lg">
          <input type="file" accept={BRANDING_ACCEPT} disabled={!canManage || busy} onChange={onPick} />
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!canManage || busy || !asset}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
      {asset && <p className="page-meta">Last updated {new Date(asset.updatedAt).toLocaleString()}</p>}
    </div>
  );
}

export function ConfigBrandingPage() {
  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Branding</h1>
          <p className="page-subtitle">
            The logo shown in the sidebar and on the Login page, and the browser tab's favicon — applies for every
            user, immediately, with no restart needed. Not part of the SRS's own numbered requirements.
          </p>
        </div>
      </header>

      <BrandingAssetCard
        kind="logo"
        title="Logo"
        description="Shown next to “SecureTrack” in the sidebar and on the Login page. PNG, JPEG, SVG or WebP, up to 1 MB."
        previewClassName="branding-preview branding-preview-logo"
      />
      <BrandingAssetCard
        kind="favicon"
        title="Favicon"
        description="Shown as the browser tab icon on every page, including Login. PNG, SVG or ICO work best at this size, up to 1 MB."
        previewClassName="branding-preview branding-preview-favicon"
      />
    </section>
  );
}
