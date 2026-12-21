import { useEffect, useState } from "react";
import { api, type User } from "../lib/api";

// Shared employee search box (GET /users, by id or name) used wherever the
// app needs to pick a user: FR-OWN's owner reassignment, FR-REM's
// remediation assignee, and FR-DB-002's account owner. onPick fires once
// per selection; the parent decides what to do with the chosen user (submit
// immediately, or hold it for a form's own submit button). Risk-acceptance
// approver still uses no picker at all, since there is nothing to pick there
// (self-service accept).
export function EmployeePicker({
  onPick,
  placeholder,
  width,
}: {
  onPick: (user: User) => void;
  placeholder?: string;
  width?: string;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<User[]>([]);
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    if (picked) return;
    const handle = setTimeout(() => {
      api
        .listUsers(search || undefined)
        .then((r) => setResults(r.items))
        .catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(handle);
  }, [search, picked]);

  function pick(user: User) {
    setPicked(true);
    setSearch(`${user.displayName} (#${user.id})`);
    setResults([]);
    onPick(user);
  }

  return (
    <span style={{ position: "relative", display: "inline-block" }}>
      <input
        placeholder={placeholder ?? "Search employee id or name"}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPicked(false);
        }}
        style={{ width: width ?? "12rem" }}
      />
      {results.length > 0 && !picked && (
        <ul className="owner-picker-results">
          {results.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => pick(u)}>
                {u.displayName} <span className="page-meta">#{u.id} · {u.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
