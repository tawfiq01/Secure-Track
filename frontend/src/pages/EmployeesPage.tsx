import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Role, type User } from "../lib/api";
import { EmployeePicker } from "../components/EmployeePicker";
import { badgeClass, statusTone } from "../lib/ui";

interface EmployeeFormState {
  name: string;
  email: string;
  password: string;
  employeeId: string;
  team: string;
  department: string;
  division: string;
  designation: string;
  grade: string;
  reportingManagerId: string | null;
  reportingManagerLabel: string | null;
}

const EMPTY_FORM: EmployeeFormState = {
  name: "",
  email: "",
  password: "",
  employeeId: "",
  team: "",
  department: "",
  division: "",
  designation: "",
  grade: "",
  reportingManagerId: null,
  reportingManagerLabel: null,
};

// Employee directory: every owner/assignee/approver field in the app points
// at this same User table — there is no separate "Employee" entity. Add and
// Edit here mirror FR-IMP's per-row create/update rules (employeeImport.
// service.ts) for a single person instead of a whole file; Active/Inactive
// is a reversible operational toggle (auth.service.ts already blocks sign-in
// for a non-Active status), distinct from the permanent archive (BR-042)
// this page never exposes.
export function EmployeesPage() {
  const [employees, setEmployees] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [addForm, setAddForm] = useState<EmployeeFormState>(EMPTY_FORM);
  const [addRoleId, setAddRoleId] = useState("");
  const [addSubmitting, setAddSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EmployeeFormState>(EMPTY_FORM);
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  async function reload(query?: string) {
    const { items } = await api.listUsers(query || undefined);
    setEmployees(items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    api
      .listRoles()
      .then((r) => setRoles(r.items))
      .catch(() => setRoles([]));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      reload(search).catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    }, 200);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  async function onAddSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setAddSubmitting(true);
    try {
      await api.createUser({
        name: addForm.name,
        email: addForm.email,
        password: addForm.password,
        roleId: addRoleId || undefined,
        employeeId: addForm.employeeId || undefined,
        team: addForm.team || undefined,
        department: addForm.department || undefined,
        division: addForm.division || undefined,
        designation: addForm.designation || undefined,
        grade: addForm.grade || undefined,
        reportingManagerId: addForm.reportingManagerId || undefined,
      });
      setAddForm(EMPTY_FORM);
      setAddRoleId("");
      await reload(search);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not add employee");
    } finally {
      setAddSubmitting(false);
    }
  }

  function startEdit(user: User) {
    setError(null);
    setEditingId(user.id);
    setEditForm({
      name: user.displayName,
      email: user.email,
      password: "",
      employeeId: user.employeeId ?? "",
      team: user.team ?? "",
      department: user.department ?? "",
      division: user.division ?? "",
      designation: user.jobTitle ?? "",
      grade: user.grade ?? "",
      reportingManagerId: user.reportingManager?.id ?? null,
      reportingManagerLabel: user.reportingManager?.displayName ?? null,
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditForm(EMPTY_FORM);
  }

  async function onEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setError(null);
    setEditSubmitting(true);
    try {
      await api.updateUser(editingId, {
        name: editForm.name,
        email: editForm.email,
        password: editForm.password || undefined,
        employeeId: editForm.employeeId || null,
        team: editForm.team || null,
        department: editForm.department || null,
        division: editForm.division || null,
        designation: editForm.designation || null,
        grade: editForm.grade || null,
        reportingManagerId: editForm.reportingManagerId,
      });
      cancelEdit();
      await reload(search);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not save changes");
    } finally {
      setEditSubmitting(false);
    }
  }

  async function onToggleStatus(user: User) {
    setError(null);
    setStatusBusyId(user.id);
    try {
      await api.setUserStatus(user.id, user.status === "Active" ? "Inactive" : "Active");
      await reload(search);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not change this employee's status");
    } finally {
      setStatusBusyId(null);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Employees</h1>
          <p className="page-subtitle">
            Everyone who can be an owner, assignee or approver elsewhere in the app. Search by employee id,
            username or name.
          </p>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="card">
        <h3>Add employee</h3>
        <form onSubmit={onAddSubmit} className="form-row">
          <div className="field field-md">
            <label>Name<span className="required-mark">*</span></label>
            <input
              value={addForm.name}
              onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
              required
            />
          </div>
          <div className="field field-md">
            <label>Email<span className="required-mark">*</span></label>
            <input
              type="email"
              value={addForm.email}
              onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
              required
            />
          </div>
          <div className="field field-md">
            <label>Password<span className="required-mark">*</span></label>
            <input
              type="password"
              value={addForm.password}
              onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
              required
            />
          </div>
          <div className="field field-md">
            <label>Role</label>
            <select value={addRoleId} onChange={(e) => setAddRoleId(e.target.value)}>
              <option value="">(none yet)</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-md">
            <label>Employee ID</label>
            <input
              value={addForm.employeeId}
              onChange={(e) => setAddForm({ ...addForm, employeeId: e.target.value })}
            />
          </div>
          <div className="field field-md">
            <label>Team</label>
            <input value={addForm.team} onChange={(e) => setAddForm({ ...addForm, team: e.target.value })} />
          </div>
          <div className="field field-md">
            <label>Department</label>
            <input
              value={addForm.department}
              onChange={(e) => setAddForm({ ...addForm, department: e.target.value })}
            />
          </div>
          <div className="field field-md">
            <label>Division</label>
            <input
              value={addForm.division}
              onChange={(e) => setAddForm({ ...addForm, division: e.target.value })}
            />
          </div>
          <div className="field field-md">
            <label>Designation</label>
            <input
              value={addForm.designation}
              onChange={(e) => setAddForm({ ...addForm, designation: e.target.value })}
            />
          </div>
          <div className="field field-md">
            <label>Grade</label>
            <input value={addForm.grade} onChange={(e) => setAddForm({ ...addForm, grade: e.target.value })} />
          </div>
          <div className="field field-md">
            <label>Reporting manager</label>
            <EmployeePicker
              onPick={(u) => setAddForm({ ...addForm, reportingManagerId: u.id, reportingManagerLabel: u.displayName })}
              width="100%"
            />
            {addForm.reportingManagerLabel && (
              <span className="page-meta">Picked: {addForm.reportingManagerLabel}</span>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={addSubmitting}>
            {addSubmitting ? "Adding…" : "Add employee"}
          </button>
        </form>
      </div>

      {editingId && (
        <div className="card">
          <h3>Edit employee</h3>
          <form onSubmit={onEditSubmit} className="form-row">
            <div className="field field-md">
              <label>Name<span className="required-mark">*</span></label>
              <input
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                required
              />
            </div>
            <div className="field field-md">
              <label>Email<span className="required-mark">*</span></label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                required
              />
            </div>
            <div className="field field-md">
              <label>New password</label>
              <input
                type="password"
                value={editForm.password}
                onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                placeholder="Leave blank to keep current"
              />
            </div>
            <div className="field field-md">
              <label>Employee ID</label>
              <input
                value={editForm.employeeId}
                onChange={(e) => setEditForm({ ...editForm, employeeId: e.target.value })}
              />
            </div>
            <div className="field field-md">
              <label>Team</label>
              <input value={editForm.team} onChange={(e) => setEditForm({ ...editForm, team: e.target.value })} />
            </div>
            <div className="field field-md">
              <label>Department</label>
              <input
                value={editForm.department}
                onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
              />
            </div>
            <div className="field field-md">
              <label>Division</label>
              <input
                value={editForm.division}
                onChange={(e) => setEditForm({ ...editForm, division: e.target.value })}
              />
            </div>
            <div className="field field-md">
              <label>Designation</label>
              <input
                value={editForm.designation}
                onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
              />
            </div>
            <div className="field field-md">
              <label>Grade</label>
              <input value={editForm.grade} onChange={(e) => setEditForm({ ...editForm, grade: e.target.value })} />
            </div>
            <div className="field field-md">
              <label>Reporting manager</label>
              <EmployeePicker
                onPick={(u) => setEditForm({ ...editForm, reportingManagerId: u.id, reportingManagerLabel: u.displayName })}
                width="100%"
              />
              <span className="page-meta">
                {editForm.reportingManagerLabel ? `Current: ${editForm.reportingManagerLabel}` : "None set"}
                {editForm.reportingManagerId && (
                  <button
                    type="button"
                    className="link-button"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={() => setEditForm({ ...editForm, reportingManagerId: null, reportingManagerLabel: null })}
                  >
                    clear
                  </button>
                )}
              </span>
            </div>
            <button type="submit" className="btn btn-primary" disabled={editSubmitting}>
              {editSubmitting ? "Saving…" : "Save changes"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={cancelEdit}>
              Cancel
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <div className="form-row" style={{ marginBottom: "1rem" }}>
          <div className="field field-lg">
            <label>Search</label>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Employee id, username or name"
            />
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Id</th>
                <th>Name</th>
                <th>Username</th>
                <th>Email</th>
                <th>Department</th>
                <th>Job title</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((u) => (
                <tr key={u.id}>
                  <td>{u.id}</td>
                  <td>{u.displayName}</td>
                  <td>{u.username}</td>
                  <td>{u.email}</td>
                  <td>{u.department ?? "—"}</td>
                  <td>{u.jobTitle ?? "—"}</td>
                  <td>
                    <span className={badgeClass(statusTone(u.status))}>{u.status}</span>
                  </td>
                  <td>
                    <div className="btn-row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => startEdit(u)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={statusBusyId === u.id}
                        onClick={() => onToggleStatus(u)}
                      >
                        {statusBusyId === u.id ? "…" : u.status === "Active" ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {employees.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={8}>No employees match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
