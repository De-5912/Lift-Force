"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, Settings2 } from "lucide-react";
import { type ActionResult } from "@/app/actions";
import { useCommandRetry } from "@/lib/use-command-retry";
import {
  date,
  label,
  notificationCategories,
  type NotificationItem,
  type UserPreferences,
} from "@/lib/domain";
import { Badge, Empty } from "./ui";
import { Feedback } from "./action-form";

const configurableCategories = [
  "APPLICATION",
  "PROPOSAL",
  "INVITATION",
  "NEGOTIATION",
  "MESSAGE",
  "DEPLOYMENT",
] as const;

export function NotificationsClient({
  notifications,
  preferences,
}: {
  notifications: NotificationItem[];
  preferences: UserPreferences;
}) {
  const router = useRouter();
  const { busy, submit } = useCommandRetry();
  const [category, setCategory] = useState("ALL");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(
    preferences.notification_prefs,
  );
  const [result, setResult] = useState<ActionResult>({});

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  // Group repetitive updates sharing exact title + href + calendar day
  const filtered = notifications.filter(
    (n) =>
      (category === "ALL" || n.category === category) &&
      (!unreadOnly || !n.read_at),
  );

  const grouped: Array<NotificationItem & { count: number }> = [];
  const seen = new Map<string, number>();
  for (const n of filtered) {
    const key = `${n.category}|${n.title}|${n.href}|${n.created_at.slice(0, 10)}`;
    const idx = seen.get(key);
    if (idx !== undefined) {
      grouped[idx].count += 1;
      if (!n.read_at) grouped[idx].read_at = null;
    } else {
      seen.set(key, grouped.length);
      grouped.push({ ...n, count: 1 });
    }
  }

  return (
    <>
      <div
        className="results-toolbar"
        style={{ flexWrap: "wrap", gap: 12, marginBottom: 16 }}
      >
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <select
            aria-label="Filter notifications by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="ALL">All categories ({notifications.length})</option>
            {notificationCategories.map((cat) => (
              <option key={cat} value={cat}>
                {label(cat)}
              </option>
            ))}
          </select>
          <label className="check" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
            />
            Unread only ({unreadCount})
          </label>
        </div>
        <div className="actions">
          {unreadCount > 0 && (
            <button
              type="button"
              className="button secondary small"
              disabled={busy}
              onClick={async () => {
                const res = await submit("read_notifications", {});
                if (res) {
                  setResult(res);
                  if (res.success) router.refresh();
                }
              }}
            >
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
          <button
            type="button"
            className="button secondary small"
            onClick={() => setShowPrefs((v) => !v)}
          >
            <Settings2 size={15} /> Preferences
          </button>
        </div>
      </div>

      {showPrefs && (
        <section className="panel" style={{ marginBottom: 20 }}>
          <h2>Notification preferences</h2>
          <p>
            Choose which marketplace updates appear in your feed. Verification,
            account security and administrative notices always remain enabled.
          </p>
          <div className="form-grid" style={{ marginBottom: 14 }}>
            {configurableCategories.map((cat) => (
              <label key={cat} className="check">
                <input
                  type="checkbox"
                  checked={prefs[cat] !== false}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, [cat]: e.target.checked }))
                  }
                />
                {label(cat)} updates
              </label>
            ))}
            <label className="check">
              <input type="checkbox" checked disabled />
              Verification & security (Always on)
            </label>
            <label className="check">
              <input type="checkbox" checked disabled />
              Administrative notices (Always on)
            </label>
          </div>
          <button
            type="button"
            className="button small"
            disabled={busy}
            onClick={async () => {
              const res = await submit("update_preferences", {
                notification_prefs: prefs,
              });
              if (res) {
                setResult(res);
                if (res.success) {
                  setShowPrefs(false);
                  router.refresh();
                }
              }
            }}
          >
            Save preferences
          </button>
        </section>
      )}

      <Feedback result={result} />

      {!grouped.length ? (
        <Empty
          title={
            unreadOnly
              ? "No unread notifications"
              : "No notifications in this category"
          }
          body="Updates on invitations, applications, commercial offers, messages and deployments will appear here."
        />
      ) : (
        grouped.map((n) => (
          <article
            className="submission-card"
            key={n.id}
            style={{
              borderLeft: !n.read_at
                ? "4px solid var(--green)"
                : "1px solid var(--line)",
            }}
          >
            <div className="submission-top">
              <div>
                <div className="badges" style={{ margin: "0 0 6px" }}>
                  <Badge tone={!n.read_at ? "green" : "neutral"}>
                    {label(n.category)}
                  </Badge>
                  {!n.read_at && <Badge tone="orange">Unread</Badge>}
                  {n.count > 1 && <Badge>{n.count} grouped updates</Badge>}
                </div>
                <p style={{ color: "var(--ink)", fontWeight: !n.read_at ? 600 : 400, marginBottom: 4 }}>
                  {n.title}
                </p>
                <small>{date(n.created_at)}</small>
              </div>
              <div className="actions">
                <Link className="button secondary small" href={n.href || "/dashboard"}>
                  Open
                </Link>
                {!n.read_at && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={async () => {
                      const res = await submit("mark_notification_read", {
                        id: n.id,
                      });
                      if (res?.success) router.refresh();
                    }}
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          </article>
        ))
      )}
    </>
  );
}
