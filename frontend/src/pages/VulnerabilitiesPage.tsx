import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  api,
  ApiError,
  type Product,
  type Vulnerability,
  type VulnerabilityCategory,
  type VulnerabilityOrigin,
} from "../lib/api";
import { badgeClass, severityTone, statusTone } from "../lib/ui";

// SCR-xx (minimal): vulnerability register list + Quick Add (FR-VUL-001).
export function VulnerabilitiesPage() {
  const [vulnerabilities, setVulnerabilities] = useState<Vulnerability[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<VulnerabilityCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [origin, setOrigin] = useState<VulnerabilityOrigin>("InternalTest");
  const [productId, setProductId] = useState("");
  const [cvssScore, setCvssScore] = useState("");
  const [discoveredOn, setDiscoveredOn] = useState(() => new Date().toISOString().slice(0, 10));

  async function reload() {
    const [vulns, prods, cats] = await Promise.all([
      api.listVulnerabilities(),
      api.listProducts(),
      api.listVulnerabilityCategories(),
    ]);
    setVulnerabilities(vulns.items);
    setProducts(prods.items);
    setCategories(cats.items);
    if (!productId && prods.items[0]) setProductId(prods.items[0].id);
    if (!category && cats.items[0]) setCategory(cats.items[0].name);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createVulnerability({
        title,
        description,
        category,
        origin,
        productId,
        cvssScore: cvssScore ? Number(cvssScore) : undefined,
        discoveredOn,
      });
      setTitle("");
      setDescription("");
      setCvssScore("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not create vulnerability");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Vulnerabilities</h1>
          <p className="page-subtitle">Vulnerability master register with severity and fixation tracking.</p>
        </div>
        <a className="btn btn-secondary" href="/api/v1/reports/vulnerabilities.csv" target="_blank" rel="noreferrer">
          Export CSV
        </a>
      </header>

      <div className="card">
        <h3>Quick add</h3>
        <form onSubmit={onSubmit} className="form-row">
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
            <select value={category} onChange={(e) => setCategory(e.target.value)} required>
              {categories.length === 0 && <option value="">(add a category in Configuration first)</option>}
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Origin<span className="required-mark">*</span></label>
            <select value={origin} onChange={(e) => setOrigin(e.target.value as VulnerabilityOrigin)}>
              <option>InternalTest</option>
              <option>ClientReported</option>
              <option>ThirdPartyDependency</option>
              <option>Checklist</option>
              <option>Advisory</option>
              <option>Other</option>
            </select>
          </div>
          <div className="field field-md">
            <label>Product<span className="required-mark">*</span></label>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} required>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-sm">
            <label>CVSS score</label>
            <input value={cvssScore} onChange={(e) => setCvssScore(e.target.value)} placeholder="0.0-10.0" />
          </div>
          <div className="field field-md">
            <label>Discovered on<span className="required-mark">*</span></label>
            <input type="date" value={discoveredOn} onChange={(e) => setDiscoveredOn(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting || !category}>
            {submitting ? "Adding…" : "Quick Add"}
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
              <th>Code</th>
              <th>Title</th>
              <th>Severity</th>
              <th>Fixation status</th>
              <th>Closure</th>
            </tr>
          </thead>
          <tbody>
            {vulnerabilities.map((v) => (
              <tr key={v.id}>
                <td>
                  <Link to={`/vulnerabilities/${v.id}`}>{v.vulnerabilityCode}</Link>
                </td>
                <td>{v.title}</td>
                <td>
                  <span className={badgeClass(severityTone(v.internalSeverity))}>{v.internalSeverity}</span>
                </td>
                <td>
                  <span className={badgeClass(statusTone(v.fixationStatus))}>{v.fixationStatus}</span>
                </td>
                <td>
                  <span className={badgeClass(statusTone(v.closureStatus))}>{v.closureStatus}</span>
                </td>
              </tr>
            ))}
            {vulnerabilities.length === 0 && (
              <tr className="empty-row">
                <td colSpan={5}>No vulnerabilities yet — add one above.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
