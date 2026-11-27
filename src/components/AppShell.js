import AuthProvider from '@/components/auth/AuthProvider';
import AppHeader from '@/components/AppHeader';
import RealtimeProvider from '@/components/realtime/RealtimeProvider';
import NotificationsProvider from '@/components/notifications/NotificationsProvider';

/** Chrome for signed-in pages. `user` must already be a verified public user. */
export default function AppShell({ user, children }) {
  return (
    <AuthProvider user={user}>
      <RealtimeProvider>
        <NotificationsProvider>
          <AppHeader />
          <main className="mx-auto w-full max-w-6xl px-4 py-8">{children}</main>
        </NotificationsProvider>
      </RealtimeProvider>
    </AuthProvider>
  );
}
