import {
  getNotifications,
  getUserPreferences,
  requireUser,
} from "@/lib/data";
import { PageTitle } from "@/components/ui";
import { NotificationsClient } from "@/components/notifications-client";

export default async function NotificationsPage() {
  await requireUser();
  const [notifications, preferences] = await Promise.all([
    getNotifications(),
    getUserPreferences(),
  ]);
  return (
    <>
      <PageTitle
        eyebrow="Updates & alerts"
        title="Notifications"
        description="Filter updates by workflow category, mark items read and control marketplace preferences."
      />
      <NotificationsClient
        notifications={notifications}
        preferences={preferences}
      />
    </>
  );
}
