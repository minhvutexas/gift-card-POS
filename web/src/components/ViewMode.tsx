import { Navigate } from 'react-router-dom';
import { Eye, X } from 'lucide-react';
import { viewMode } from '../lib/api';
import { useSession } from '../lib/session';

/** Platform admin "view salon (read-only)". The /view link itself is read in main.tsx (consumeViewLink). */
export function ViewStart() {
  return <Navigate to="/" replace />;
}

function exitView() {
  viewMode.end();
  window.close(); // works when the admin page opened this tab
  window.location.replace('/platform');
}

/** Bar across the top while viewing: whose salon, read-only, when it ends, and Exit. */
export function ViewBanner() {
  const { me, logout } = useSession();
  const v = viewMode.get();
  if (!v || !me) return null;
  const ends = new Date(v.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex flex-wrap items-center gap-x-3 gap-y-1 bg-amber-100 px-4 py-2 text-sm text-amber-950 dark:bg-amber-900 dark:text-amber-50"
    >
      <Eye className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <strong>View only: {me.business.name}</strong> <span className="font-mono">CID {me.business.cid}</span>. You can look but not change anything. Ends at{' '}
        {ends}.
      </span>
      <button
        type="button"
        onClick={async () => {
          await logout();
          exitView();
        }}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-950 px-3 font-semibold text-white hover:bg-amber-800 dark:bg-amber-50 dark:text-amber-950 dark:hover:bg-amber-200"
      >
        <X className="h-4 w-4" aria-hidden /> Exit view
      </button>
    </div>
  );
}

/** The view expired or was closed: never fall back to this device's own salon session. */
export function ViewEnded() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-6 text-center dark:border-zinc-800 dark:bg-zinc-900">
        <Eye className="mx-auto h-8 w-8 text-zinc-400" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold">View ended</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">Read-only views last 30 minutes. Open the salon again from the admin page.</p>
        <button
          type="button"
          onClick={exitView}
          className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center rounded-lg bg-zinc-900 px-4 font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          Back to admin
        </button>
      </div>
    </main>
  );
}
