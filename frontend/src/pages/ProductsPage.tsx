import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type BusinessCriticality, type Product } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import { badgeClass, severityTone, statusTone } from "../lib/ui";

// SCR-03/SCR-04 (minimal): product list + Quick Add (FR-PRD-001's 4
// mandatory fields only — name, code, owner, criticality).
export function ProductsPage() {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [criticality, setCriticality] = useState<BusinessCriticality>("Medium");
  const [submitting, setSubmitting] = useState(false);

  async function reload() {
    const { items } = await api.listProducts();
    setProducts(items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setSubmitting(true);
    try {
      await api.createProduct({ name, code, ownerUserId: user.id, businessCriticality: criticality });
      setName("");
      setCode("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not create product");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Products</h1>
          <p className="page-subtitle">Products and applications registered in SecureTrack.</p>
        </div>
      </header>

      <div className="card">
        <h3>Quick add</h3>
        <form onSubmit={onSubmit} className="form-row">
          <div className="field field-lg">
            <label>Name<span className="required-mark">*</span></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Code<span className="required-mark">*</span></label>
            <input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="2-12 chars" />
          </div>
          <div className="field field-md">
            <label>Criticality<span className="required-mark">*</span></label>
            <select value={criticality} onChange={(e) => setCriticality(e.target.value as BusinessCriticality)}>
              <option>Critical</option>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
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
              <th>Name</th>
              <th>Criticality</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>
                  <Link to={`/products/${p.id}`}>{p.name}</Link>
                </td>
                <td>
                  <span className={badgeClass(severityTone(p.businessCriticality))}>{p.businessCriticality}</span>
                </td>
                <td>
                  <span className={badgeClass(statusTone(p.status))}>{p.status}</span>
                </td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr className="empty-row">
                <td colSpan={4}>No products yet — add one above.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
