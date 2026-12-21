import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Notification } from "../lib/api";
import { badgeClass, humanize } from "../lib/ui";

// A notification's relatedRecordType/relatedRecordId is free-text metadata
// (actions.service.ts/vulnerabilities.service.ts/ownership.service.ts/...
// each set their own) — only the types with an actual detail page to send
// the user to are wired up here. "AffectedClientInstallation" is deliberately
// absent: there is no standalone instance-detail page, so every notification
// about an instance already points at its vulnerability instead (see
// vulnerabilities.service.ts/ownership.service.ts).
function notificationLink(n: Notification): string | null {
  if (!n.relatedRecordType || !n.relatedRecordId) return null;
  switch (n.relatedRecordType) {
    case "Vulnerability":
      return `/vulnerabilities/${n.relatedRecordId}`;
    default:
      return null;
  }
}

// FR-NTF-001 (the only Phase-1 Must in Section 14.19; email, preferences,
// reminder offsets and escalation are all deferred, see CLAUDE.md): in-app
// notification centre, unread count, mark-read, link to the related record.
export function NotificationsPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const list = await api.listNotifications();
    setNotifications(list.items);
  }

  useEffect(() => {
    reload().catch((err) => setError(err instanceof ApiError ? err.problem.title : String(err)));
  }, []);

  async function onMarkRead(id: string) {
    try {
      await api.markNotificationRead(id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not mark as read");
    }
  }

  async function onMarkAllRead() {
    try {
      await api.markAllNotificationsRead();
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : "Could not mark all as read");
    }
  }

  async function onOpen(n: Notification) {
    const link = notificationLink(n);
    if (!link) return;
    if (!n.readAt) {
      try {
        await api.markNotificationRead(n.id);
      } catch {
        // Navigate regardless — a failed mark-read shouldn't block the link.
      }
    }
    navigate(link);
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Notifications</h1>
          <p className="page-subtitle">In-app notification centre (FR-NTF-001).</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onMarkAllRead}>
          Mark all read
        </button>
      </header>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>Message</th>
              <th>When</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {notifications.map((n) => {
              const link = notificationLink(n);
              return (
                <tr
                  key={n.id}
                  style={{ ...(n.readAt ? undefined : { fontWeight: 600 }), ...(link ? { cursor: "pointer" } : undefined) }}
                  onClick={link ? () => onOpen(n) : undefined}
                  title={link ? "Open the related vulnerability" : undefined}
                >
                  <td>
                    <span className={badgeClass(n.readAt ? "neutral" : "info")}>{humanize(n.notificationType)}</span>
                  </td>
                  <td>{n.message}</td>
                  <td>{new Date(n.createdAt).toLocaleString()}</td>
                  <td>
                    {!n.readAt && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMarkRead(n.id);
                        }}
                      >
                        Mark read
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {notifications.length === 0 && (
              <tr className="empty-row">
                <td colSpan={4}>No notifications yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
