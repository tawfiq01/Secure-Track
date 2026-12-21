import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Client } from "../lib/api";
import { badgeClass, statusTone } from "../lib/ui";

// SCR-05 (minimal): client list + Quick Add (FR-CLT-001).
export function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState("Bank");
  const [submitting, setSubmitting] = useState(false);

  async function reload() {
    const { items } = await api.listClients();
    setClients(items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createClient({ name, code, clientCategory: category });
      setName("");
      setCode("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not create client");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Clients</h1>
          <p className="page-subtitle">Organizations licensed to use your products.</p>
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
            <label>Category<span className="required-mark">*</span></label>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option>Bank</option>
              <option>NBFI</option>
              <option>Government</option>
              <option>Other</option>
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
              <th>Category</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td>{c.code}</td>
                <td>
                  <Link to={`/clients/${c.id}`}>{c.name}</Link>
                </td>
                <td>{c.clientCategory}</td>
                <td>
                  <span className={badgeClass(statusTone(c.status))}>{c.status}</span>
                </td>
              </tr>
            ))}
            {clients.length === 0 && (
              <tr className="empty-row">
                <td colSpan={4}>No clients yet — add one above.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
