import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  api,
  ApiError,
  type Client,
  type ClientProduct,
  type DatabaseAccount,
  type DatabaseAccountType,
  type DatabaseInstance,
  type DatabasePrivilegeType,
  type DatabaseTypeOption,
  type Environment,
  type Product,
  type ProductDetail,
} from "../lib/api";
import { badgeClass, databaseInstanceLabel, humanize, statusTone } from "../lib/ui";
import { EmployeePicker } from "../components/EmployeePicker";
import { useAuth } from "../lib/AuthContext";

// "Register account" needs to tell instances apart by what they actually
// are (engine + schema), not just by application/environment — several
// instances can share both, and instanceReference is now optional (often
// null). databaseInstanceLabel() is still the fallback for the "which
// app/environment" part.
function accountInstancePickerLabel(i: DatabaseInstance): string {
  const head = [humanize(i.databaseType), i.schemaName].filter(Boolean).join(" · ");
  return `${head} — ${databaseInstanceLabel(i)}`;
}

const ACCOUNT_TYPES: DatabaseAccountType[] = [
  "ApplicationRuntime",
  "SchemaOwner",
  "Deployment",
  "Administrative",
  "ReportingReadOnly",
  "Support",
];

// "Permission" is a quick-pick convenience alongside Account type, not a
// replacement for it — Account type still drives BR-029's prohibited-CREATE
// check and BR-032's one-type-per-account rule, so it stays required.
// Picking a permission just grants a sensible starter set of privileges
// through the existing DatabasePrivilege mechanism (none of these is
// Create, so it never conflicts with an ApplicationRuntime account type).
const PERMISSION_PRIVILEGES: Record<"Read" | "Write", DatabasePrivilegeType[]> = {
  Read: ["Select"],
  Write: ["Select", "Insert", "Update", "Delete"],
};

// FR-DB (Step 8, Section 14.15): database instance/account register.
// BR-029/030/031's prohibited-privilege detection and effective-privilege
// resolution live on the account detail page; this page is the register +
// Quick Add, the same split SecurityTestingPage/VulnerabilityDetailPage use.
export function DatabasePermissionsPage() {
  const { user } = useAuth();
  const [instances, setInstances] = useState<DatabaseInstance[]>([]);
  const [accounts, setAccounts] = useState<DatabaseAccount[]>([]);
  const [overdueReviews, setOverdueReviews] = useState<DatabaseAccount[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [databaseTypes, setDatabaseTypes] = useState<DatabaseTypeOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submittingInstance, setSubmittingInstance] = useState(false);
  const [submittingAccount, setSubmittingAccount] = useState(false);

  const [clientId, setClientId] = useState("");
  const [clientProducts, setClientProducts] = useState<ClientProduct[]>([]);
  const [productId, setProductId] = useState("");
  const [productDetail, setProductDetail] = useState<ProductDetail | null>(null);
  const [applicationId, setApplicationId] = useState("");
  const [instanceVersionId, setInstanceVersionId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [databaseType, setDatabaseType] = useState("");
  const [databaseVersion, setDatabaseVersion] = useState("");
  const [schemaName, setSchemaName] = useState("");

  const [accountInstanceId, setAccountInstanceId] = useState("");
  const [databaseUsername, setDatabaseUsername] = useState("");
  const [accountType, setAccountType] = useState<DatabaseAccountType>("ApplicationRuntime");
  const [permission, setPermission] = useState<"Read" | "Write">("Read");
  const [ownerUserId, setOwnerUserId] = useState("");

  // Client -> Product -> Application -> Version is the same cascading-select
  // chain ClientDetailPage's "Assign a product" form uses: each step narrows
  // the next by what's actually related, instead of showing every row of
  // every table. Product is scoped to this client's licensed products
  // (ClientProduct), Application to the chosen product (ProductDetail),
  // Version to the chosen application's ProductVersions.
  async function loadClientProducts(cid: string) {
    if (!cid) {
      setClientProducts([]);
      return [];
    }
    const detail = await api.getClient(cid);
    setClientProducts(detail.clientProducts);
    return detail.clientProducts;
  }

  async function loadProductDetail(pid: string) {
    if (!pid) {
      setProductDetail(null);
      return null;
    }
    const detail = await api.getProduct(pid);
    setProductDetail(detail);
    return detail;
  }

  async function onClientChange(cid: string) {
    setClientId(cid);
    setProductId("");
    setApplicationId("");
    setInstanceVersionId("");
    setProductDetail(null);
    try {
      const cps = await loadClientProducts(cid);
      // Default to a product this actor can actually register an instance
      // against — registerInstance enforces the same ownership rule
      // server-side (assertProductAccess), so default to one the create
      // will actually succeed for, same convention as VulnerabilitiesPage's
      // Quick Add Product default.
      const myCps = cps.filter((cp) => user?.isSuperAdmin || cp.product.ownerUserId === user?.id);
      const firstProductId = myCps[0]?.product.id ?? "";
      if (firstProductId) await onProductChange(firstProductId);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not load this client's products");
    }
  }

  async function onProductChange(pid: string) {
    setProductId(pid);
    setApplicationId("");
    setInstanceVersionId("");
    try {
      const detail = await loadProductDetail(pid);
      const firstAppId = detail?.applications[0]?.id ?? "";
      if (firstAppId) setApplicationId(firstAppId);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not load this product");
    }
  }

  function onApplicationChange(appId: string) {
    setApplicationId(appId);
    setInstanceVersionId("");
  }

  const applicationsForProduct = productDetail?.applications ?? [];
  const instanceVersionOptions =
    productDetail?.productVersions.filter((v) => v.applicationId === applicationId || v.applicationId === null) ?? [];

  // This application+version's "Database"-role Technology stack entries
  // (see ProductDetailPage's "Technology stack" card) — scoped to the
  // selected Version when an entry is version-specific, always included
  // when it's baseline-wide. Drives both the Database type load below and
  // the Database version suggestions.
  function databaseRoleEntriesFor(appId: string, versionId: string) {
    return (applicationsForProduct.find((a) => a.id === appId)?.applicationTechnologies ?? []).filter(
      (at) => at.role === "Database" && (!at.productVersion || at.productVersion.id === versionId),
    );
  }

  // Database type "loads" from the selected Version: if this
  // application+version has a Database-role entry whose Technology name
  // matches one of the admin-managed database types, narrow the dropdown
  // to that match (and auto-select it below) instead of the full list —
  // same intent as Client/Product/Application, each narrowing the next by
  // what's actually attached, but falling back to the full list rather
  // than blocking when nothing is attached yet (most applications won't
  // have one).
  const matchedDatabaseTypes = databaseTypes.filter((t) =>
    databaseRoleEntriesFor(applicationId, instanceVersionId).some(
      (at) => at.technologyVersion.technology.name.trim().toLowerCase() === t.name.trim().toLowerCase(),
    ),
  );
  const databaseTypeOptions = matchedDatabaseTypes.length > 0 ? matchedDatabaseTypes : databaseTypes;

  // Both Database type AND Database version auto-fill from the same
  // matched entry (previously only type did — version only offered a
  // passive <datalist> suggestion the user had to pick by hand, which
  // looked like it wasn't loading at all). Read straight off the entry
  // instead of the databaseType state, so both fields update together in
  // one pass without waiting on each other across renders.
  useEffect(() => {
    const entries = databaseRoleEntriesFor(applicationId, instanceVersionId);
    if (entries.length === 0) return;
    const entry = entries[0];
    const matchedType = databaseTypes.find(
      (t) => t.name.trim().toLowerCase() === entry.technologyVersion.technology.name.trim().toLowerCase(),
    );
    if (matchedType) setDatabaseType(matchedType.name);
    setDatabaseVersion(entry.technologyVersion.versionLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId, instanceVersionId, productDetail]);

  // Suggestions for "Database version" — same <datalist> pattern as
  // VulnerabilityDetailPage's "Affected up to": a suggestion, not a hard
  // choice. Narrowed further to the selected Database type once one is
  // loaded/chosen, so picking a different type clears stale suggestions.
  const databaseVersionSuggestions = Array.from(
    new Set(
      databaseRoleEntriesFor(applicationId, instanceVersionId)
        .filter(
          (at) => !databaseType || at.technologyVersion.technology.name.trim().toLowerCase() === databaseType.trim().toLowerCase(),
        )
        .map((at) => at.technologyVersion.versionLabel),
    ),
  );

  async function reload() {
    const [instanceList, accountList, overdue, productList, environmentList, databaseTypeList] = await Promise.all([
      api.listDatabaseInstances(),
      api.listDatabaseAccounts(),
      api.listOverdueDatabaseReviews(),
      api.listProducts(),
      api.listEnvironments(),
      api.listDatabaseTypes(),
    ]);
    // Client dropdown is scoped to "clients licensed to a product this actor
    // owns" (every client, for a super admin) — listClients' own productIds
    // filter does the join server-side instead of an N+1 getClient() per
    // client on the frontend.
    const ownedProductIds = productList.items.filter((p) => p.ownerUserId === user?.id).map((p) => p.id);
    const clientList = await api.listClients(user?.isSuperAdmin ? undefined : { productIds: ownedProductIds });
    setInstances(instanceList.items);
    setAccounts(accountList.items);
    setOverdueReviews(overdue.items);
    setClients(clientList.items);
    setProducts(productList.items);
    setEnvironments(environmentList.items);
    setDatabaseTypes(databaseTypeList.items);
    if (!environmentId && environmentList.items[0]) setEnvironmentId(environmentList.items[0].id);
    if (!accountInstanceId) {
      // Scoped to this actor's own products (every instance, for a super
      // admin) — registerAccount enforces the same rule server-side.
      const myInstance = instanceList.items.find(
        (i) => user?.isSuperAdmin || productList.items.some((p) => p.id === i.productId && p.ownerUserId === user?.id),
      );
      if (myInstance) setAccountInstanceId(myInstance.id);
    }
    if (!databaseType && databaseTypeList.items[0]) setDatabaseType(databaseTypeList.items[0].name);
    if (!clientId && clientList.items[0]) await onClientChange(clientList.items[0].id);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onCreateInstance(e: FormEvent) {
    e.preventDefault();
    if (!clientId || !productId || !applicationId || !environmentId || !databaseType) return;
    setError(null);
    setSubmittingInstance(true);
    try {
      await api.registerDatabaseInstance({
        clientId,
        productId,
        applicationId,
        environmentId,
        databaseType,
        databaseVersion: databaseVersion || undefined,
        schemaName: schemaName || undefined,
      });
      setDatabaseVersion("");
      setSchemaName("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not register instance");
    } finally {
      setSubmittingInstance(false);
    }
  }

  async function onCreateAccount(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmittingAccount(true);
    try {
      const account = await api.registerDatabaseAccount(accountInstanceId, {
        databaseUsername,
        accountType,
        ownerUserId: ownerUserId || undefined,
      });
      try {
        await Promise.all(
          PERMISSION_PRIVILEGES[permission].map((privilegeType) =>
            api.addDatabasePrivilege({ accountId: account.id, privilegeType }),
          ),
        );
      } catch (privilegeErr) {
        setError(
          `Account registered, but could not grant its default ${permission} privileges: ${
            privilegeErr instanceof ApiError ? privilegeErr.problem.title : "unknown error"
          }. Add them from the account's detail page.`,
        );
      }
      setDatabaseUsername("");
      setOwnerUserId("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not register account");
    } finally {
      setSubmittingAccount(false);
    }
  }

  // Scope the whole page to products this actor owns (every product, for a
  // super admin): every write below (registerInstance/registerAccount/etc.)
  // already enforces the same rule server-side via assertProductAccess/
  // assertDatabaseInstanceAccess, so the pickers and lists here are filtered
  // to match, same convention as VulnerabilitiesPage's myProducts.
  const myClientProducts = clientProducts.filter((cp) => user?.isSuperAdmin || cp.product.ownerUserId === user?.id);
  const myProductIds = new Set(
    products.filter((p) => user?.isSuperAdmin || p.ownerUserId === user?.id).map((p) => p.id),
  );
  const myInstances = instances.filter((i) => user?.isSuperAdmin || myProductIds.has(i.productId));
  const myAccounts = accounts.filter((a) => user?.isSuperAdmin || (a.instance && myProductIds.has(a.instance.productId)));
  const myOverdueReviews = overdueReviews.filter(
    (a) => user?.isSuperAdmin || (a.instance && myProductIds.has(a.instance.productId)),
  );

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Database permissions</h1>
          <p className="page-subtitle">Instance/account register, role hierarchy and prohibited-privilege detection (FR-DB).</p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <h3>Register database instance</h3>
        <p className="page-subtitle">
          Need a database type that isn't listed? Add it from <Link to="/configuration/database-types">Configuration</Link>.
        </p>
        <form onSubmit={onCreateInstance} className="form-row">
          <div className="field field-md">
            <label>Client<span className="required-mark">*</span></label>
            <select value={clientId} onChange={(e) => onClientChange(e.target.value)} required disabled={clients.length === 0}>
              {clients.length === 0 && <option value="">(no clients licensed to a product you own)</option>}
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Product<span className="required-mark">*</span></label>
            <select value={productId} onChange={(e) => onProductChange(e.target.value)} required disabled={myClientProducts.length === 0}>
              {myClientProducts.length === 0 && clientProducts.length === 0 && (
                <option value="">(no products licensed to this client yet)</option>
              )}
              {myClientProducts.length === 0 && clientProducts.length > 0 && (
                <option value="">(you are not the security owner of any product licensed to this client)</option>
              )}
              {myClientProducts.map((cp) => (
                <option key={cp.product.id} value={cp.product.id}>
                  {cp.product.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Application<span className="required-mark">*</span></label>
            <select value={applicationId} onChange={(e) => onApplicationChange(e.target.value)} required disabled={!productId}>
              {applicationsForProduct.length === 0 && <option value="">(no applications on this product)</option>}
              {applicationsForProduct.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Version</label>
            <select value={instanceVersionId} onChange={(e) => setInstanceVersionId(e.target.value)} disabled={!applicationId}>
              <option value="">(not specified)</option>
              {instanceVersionOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionLabel}
                  {v.isCurrentStable ? " (current stable)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Environment<span className="required-mark">*</span></label>
            <select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} required>
              {environments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Database type<span className="required-mark">*</span></label>
            <select value={databaseType} onChange={(e) => setDatabaseType(e.target.value)} required>
              {databaseTypeOptions.length === 0 && <option value="">(add one in Configuration first)</option>}
              {databaseTypeOptions.map((t) => (
                <option key={t.id} value={t.name}>
                  {humanize(t.name)}
                </option>
              ))}
            </select>
            {matchedDatabaseTypes.length > 0 && (
              <p className="text-muted" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0" }}>
                Loaded from this application/version's Database tech stack entry.
              </p>
            )}
          </div>
          <div className="field field-md">
            <label>Database version</label>
            <input
              value={databaseVersion}
              onChange={(e) => setDatabaseVersion(e.target.value)}
              list="database-version-options"
              placeholder="e.g. 16.1"
            />
            <datalist id="database-version-options">
              {databaseVersionSuggestions.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </div>
          <div className="field field-md">
            <label>Schema name</label>
            <input value={schemaName} onChange={(e) => setSchemaName(e.target.value)} />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submittingInstance || !clientId || !productId || !applicationId || !environmentId || !databaseType}
          >
            {submittingInstance ? "Registering…" : "Register instance"}
          </button>
        </form>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Reference</th>
              <th>Client</th>
              <th>Product</th>
              <th>Type</th>
              <th>Environment</th>
              <th>Accounts</th>
              <th>Roles</th>
            </tr>
          </thead>
          <tbody>
            {myInstances.map((i) => (
              <tr key={i.id}>
                <td>{databaseInstanceLabel(i)}</td>
                <td>{i.client?.name ?? "—"}</td>
                <td>{i.product?.name ?? "—"}</td>
                <td>{humanize(i.databaseType)}</td>
                <td>{i.environment?.name ?? "—"}</td>
                <td>{i._count?.accounts ?? 0}</td>
                <td>{i._count?.roles ?? 0}</td>
              </tr>
            ))}
            {myInstances.length === 0 && (
              <tr className="empty-row">
                <td colSpan={7}>
                  {instances.length === 0
                    ? "No database instances registered yet."
                    : "No database instances on a product you own."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Register account</h3>
        <form onSubmit={onCreateAccount} className="form-row">
          <div className="field field-md">
            <label>Database &amp; Schema<span className="required-mark">*</span></label>
            <select value={accountInstanceId} onChange={(e) => setAccountInstanceId(e.target.value)} required disabled={myInstances.length === 0}>
              {myInstances.length === 0 && <option value="">(no database instances on a product you own yet)</option>}
              {myInstances.map((i) => (
                <option key={i.id} value={i.id}>
                  {accountInstancePickerLabel(i)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Username<span className="required-mark">*</span></label>
            <input value={databaseUsername} onChange={(e) => setDatabaseUsername(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Account type<span className="required-mark">*</span></label>
            <select value={accountType} onChange={(e) => setAccountType(e.target.value as DatabaseAccountType)}>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-sm">
            <label>Permission<span className="required-mark">*</span></label>
            <select value={permission} onChange={(e) => setPermission(e.target.value as "Read" | "Write")} required>
              <option value="Read">Read</option>
              <option value="Write">Write</option>
            </select>
            <p className="text-muted" style={{ fontSize: "0.8rem", margin: "0.25rem 0 0" }}>
              Grants Select (Read) or Select/Insert/Update/Delete (Write) on registration.
            </p>
          </div>
          <div className="field field-sm">
            <label>Owner</label>
            <EmployeePicker onPick={(u) => setOwnerUserId(u.id)} placeholder="Search employee id or name" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submittingAccount || myInstances.length === 0}>
            {submittingAccount ? "Registering…" : "Register account"}
          </button>
        </form>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Instance</th>
              <th>Type</th>
              <th>Compliance</th>
              <th>Next review</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {myAccounts.map((a) => (
              <tr key={a.id}>
                <td>{a.databaseUsername}</td>
                <td>{databaseInstanceLabel(a.instance)}</td>
                <td>{humanize(a.accountType)}</td>
                <td>
                  <span className={badgeClass(statusTone(a.complianceStatus))}>{humanize(a.complianceStatus)}</span>
                </td>
                <td>{a.nextReviewDate ? new Date(a.nextReviewDate).toLocaleDateString() : "—"}</td>
                <td>
                  <Link to={`/database-accounts/${a.id}`} className="btn btn-secondary btn-sm">
                    Manage
                  </Link>
                </td>
              </tr>
            ))}
            {myAccounts.length === 0 && (
              <tr className="empty-row">
                <td colSpan={6}>
                  {accounts.length === 0 ? "No accounts registered yet." : "No accounts on a product you own."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Overdue permission reviews</h3>
        <p className="page-subtitle">BR-034: review cycle is 90 days.</p>
        {myOverdueReviews.length === 0 ? (
          <p>No accounts are overdue for review.</p>
        ) : (
          <ul>
            {myOverdueReviews.map((a) => (
              <li key={a.id}>
                <Link to={`/database-accounts/${a.id}`}>{a.databaseUsername}</Link>{" "}
                <span className="text-muted">({databaseInstanceLabel(a.instance)})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
