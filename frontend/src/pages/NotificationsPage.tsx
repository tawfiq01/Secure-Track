import { useEffect, useState } from "react";
import { api, ApiError, type Notification } from "../lib/api";
import { badgeClass, humanize } from "../lib/ui";

// FR-NTF-001 (the only Phase-1 Must in Section 14.19; email, preferences,
// reminder offsets and escalation are all deferred, see CLAUDE.md): in-app
// notification centre, unread count, mark-read, link to the related record.
export function NotificationsPage() {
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
            {notifications.map((n) => (
              <tr key={n.id} style={n.readAt ? undefined : { fontWeight: 600 }}>
                <td>
                  <span className={badgeClass(n.readAt ? "neutral" : "info")}>{humanize(n.notificationType)}</span>
                </td>
                <td>{n.message}</td>
                <td>{new Date(n.createdAt).toLocaleString()}</td>
                <td>
                  {!n.readAt && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMarkRead(n.id)}>
                      Mark read
                    </button>
                  )}
                </td>
              </tr>
            ))}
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
