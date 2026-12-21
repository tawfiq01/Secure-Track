import { useState } from "react";
import { ApiError, type User, type UserRef } from "../lib/api";
import { badgeClass } from "../lib/ui";
import { EmployeePicker } from "./EmployeePicker";

// Shared owner-reassignment control (FR-OWN's original use on a vulnerability
// or instance owner; also used for a Product's security owner). Shows the
// current owner as a badge plus a Reassign button that swaps in the shared
// EmployeePicker; the parent's onReassign decides which endpoint to call.
export function OwnerControl({ owner, onReassign }: { owner: UserRef | null | undefined; onReassign: (ownerUserId: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  function startEditing() {
    setEditing(true);
    setSelectedUser(null);
  }

  async function submit() {
    if (!selectedUser) return;
    setRowError(null);
    try {
      await onReassign(selectedUser.id);
      setEditing(false);
    } catch (err) {
      setRowError(err instanceof ApiError ? err.problem.title : "Could not reassign owner");
    }
  }

  return (
    <div className="cell-stack">
      <span className={badgeClass(owner ? "info" : "neutral")}>{owner ? owner.displayName : "Unassigned"}</span>
      {editing ? (
        <div className="cell-stack-inline">
          <EmployeePicker onPick={setSelectedUser} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={submit} disabled={!selectedUser}>
            Save
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary btn-sm" onClick={startEditing}>
          Reassign
        </button>
      )}
      {rowError && (
        <div className="field-error" role="alert">
          {rowError}
        </div>
      )}
    </div>
  );
}
