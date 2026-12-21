import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Action, type ActionPriority, type ActionStatus } from "../lib/api";
import { badgeClass, humanize, statusTone } from "../lib/ui";

const PRIORITIES: ActionPriority[] = ["P1", "P2", "P3", "P4"];
const STATUSES: ActionStatus[] = ["Open", "InProgress", "Blocked", "Completed", "Cancelled"];

type Filter = "mine" | "immediate" | "overdue" | "all";

function priorityTone(p: ActionPriority): "danger" | "warning" | "caution" | "neutral" {
  if (p === "P1") return "danger";
  if (p === "P2") return "warning";
  if (p === "P3") return "caution";
  return "neutral";
}

// FR-ACT (Step 9, Section 14.16): My Tasks / Immediate Actions / Overdue
// Tasks views (FR-ACT-004), manual creation (FR-ACT-002), inline
// status/progress/evidence update (FR-ACT-005, P1-completion-needs-evidence
// gate enforced server-side), and the manually-triggered AR-01..AR-14
// recompute (FR-ACT-001; no nightly job, see CLAUDE.md).
export function ActionsPage() {
  const [filter, setFilter] = useState<Filter>("mine");
  const [actions, setActions] = useState<Action[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recomputeSummary, setRecomputeSummary] = useState<string | null>(null);

  const [actionTitle, setActionTitle] = useState("");
  const [relatedModule, setRelatedModule] = useState("FR-VUL");
  const [relatedRecordType, setRelatedRecordType] = useState("Vulnerability");
  const [relatedRecordId, setRelatedRecordId] = useState("");
  const [priority, setPriority] = useState<ActionPriority>("P3");
  const [responsiblePersonId, setResponsiblePersonId] = useState("");
  const [description, setDescription] = useState("");

  const [evidenceDraft, setEvidenceDraft] = useState<Record<string, string>>({});

  async function reload() {
    const query =
      filter === "mine"
        ? { mine: true }
        : filter === "immediate"
          ? { priority: "P1" as ActionPriority }
          : filter === "overdue"
            ? { overdueOnly: true }
            : {};
    const list = await api.listActions(query);
    setActions(list.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.createManualAction({
        actionTitle,
        relatedModule,
        relatedRecordType,
        relatedRecordId,
        priority,
        responsiblePersonId,
        description: description || undefined,
      });
      setActionTitle("");
      setRelatedRecordId("");
      setDescription("");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not create action");
    } finally {
      setBusy(false);
    }
  }

  async function onRecompute() {
    setError(null);
    setBusy(true);
    try {
      const result = await api.recomputeActions();
      setRecomputeSummary(`${result.created} action(s) created, ${result.autoResolved} auto-resolved.`);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Recompute failed");
    } finally {
      setBusy(false);
    }
  }

  async function onStatusChange(action: Action, status: ActionStatus) {
    setError(null);
    try {
      await api.updateAction(action.id, {
        status,
        completionEvidence: status === "Completed" ? evidenceDraft[action.id] : undefined,
      });
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not update action");
    }
  }

  async function onProgressChange(action: Action, progressPercentage: number) {
    setError(null);
    try {
      await api.updateAction(action.id, { progressPercentage });
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not update action");
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Actions</h1>
          <p className="page-subtitle">Immediate action &amp; task management (FR-ACT).</p>
        </div>
        <div className="btn-row">
          <a className="btn btn-secondary" href="/api/v1/reports/actions.csv" target="_blank" rel="noreferrer">
            Export CSV
          </a>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onRecompute}>
            Recompute automatic actions
          </button>
        </div>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {recomputeSummary && <div className="alert alert-success">{recomputeSummary}</div>}

      <div className="card">
        <h3>Create manual action</h3>
        <form onSubmit={onCreate} className="form-row">
          <div className="field field-lg">
            <label>Title<span className="required-mark">*</span></label>
            <input value={actionTitle} onChange={(e) => setActionTitle(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Related module<span className="required-mark">*</span></label>
            <input value={relatedModule} onChange={(e) => setRelatedModule(e.target.value)} required />
          </div>
          <div className="field field-md">
            <label>Related record type<span className="required-mark">*</span></label>
            <input value={relatedRecordType} onChange={(e) => setRelatedRecordType(e.target.value)} required />
          </div>
          <div className="field field-sm">
            <label>Related record id<span className="required-mark">*</span></label>
            <input value={relatedRecordId} onChange={(e) => setRelatedRecordId(e.target.value)} required />
          </div>
          <div className="field field-sm">
            <label>Priority<span className="required-mark">*</span></label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as ActionPriority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-sm">
            <label>Responsible (user id)<span className="required-mark">*</span></label>
            <input value={responsiblePersonId} onChange={(e) => setResponsiblePersonId(e.target.value)} required />
          </div>
          <div className="field field-lg">
            <label>Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Create action
          </button>
        </form>
      </div>

      <div className="btn-row" style={{ marginBottom: "1rem" }}>
        {([
          ["mine", "My tasks"],
          ["immediate", "Immediate (P1)"],
          ["overdue", "Overdue"],
          ["all", "All"],
        ] as [Filter, string][]).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`btn btn-sm ${filter === value ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Title</th>
              <th>Rule</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Due</th>
              <th>Responsible</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {actions.map((a) => (
              <tr key={a.id}>
                <td>{a.actionCode}</td>
                <td>{a.actionTitle}</td>
                <td>{humanize(a.triggerRule)}</td>
                <td>
                  <span className={badgeClass(priorityTone(a.priority))}>{a.priority}</span>
                </td>
                <td>
                  <span className={badgeClass(statusTone(a.status))}>{humanize(a.status)}</span>
                </td>
                <td>{a.progressPercentage}%</td>
                <td>{new Date(a.dueDate).toLocaleDateString()}</td>
                <td>{a.responsiblePerson?.displayName ?? "—"}</td>
                <td>
                  {a.status !== "Completed" && a.status !== "Cancelled" && a.status !== "AutoResolved" && (
                    <div className="cell-stack-inline">
                      <select defaultValue="" onChange={(e) => e.target.value && onStatusChange(a, e.target.value as ActionStatus)}>
                        <option value="" disabled>
                          Set status…
                        </option>
                        {STATUSES.filter((s) => s !== a.status).map((s) => (
                          <option key={s} value={s}>
                            {humanize(s)}
                          </option>
                        ))}
                      </select>
                      {a.priority === "P1" && (
                        <input
                          placeholder="Completion evidence"
                          style={{ width: "10rem" }}
                          value={evidenceDraft[a.id] ?? ""}
                          onChange={(e) => setEvidenceDraft((d) => ({ ...d, [a.id]: e.target.value }))}
                        />
                      )}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        style={{ width: "4rem" }}
                        defaultValue={a.progressPercentage}
                        onBlur={(e) => onProgressChange(a, Number(e.target.value))}
                      />
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {actions.length === 0 && (
              <tr className="empty-row">
                <td colSpan={9}>No actions match this view.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
