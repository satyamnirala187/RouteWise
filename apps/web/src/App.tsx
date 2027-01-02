import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { loadSession, logout, type SessionInfo } from "./api";
import AdminShell from "./components/AdminShell";
import { whenIdle } from "./idle";
import ConnectPage from "./pages/ConnectPage";
import HistoryPage from "./pages/HistoryPage";
import LivePage from "./pages/LivePage";
import LoginPage, { NewPasswordPage } from "./pages/LoginPage";
import PreparePage from "./pages/PreparePage";
import RiderPage from "./pages/RiderPage";
import SavedRoutePage from "./pages/SavedRoutePage";
import { MAX_AGE_MS, readRoute, type SavedRoute } from "./offline/snapshot";

// Another address leads here and keeps the open round (`?round=`).
function Go({ to }: { to: string }) { const { search } = useLocation(); return <Navigate to={{ pathname: to, search }} replace />; }

// Route guards only choose which screen to show. Every permission is enforced by the API.
export default function App() {
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined);
  const [unreachable, setUnreachable] = useState(false);
  const [saved, setSaved] = useState<SavedRoute | null>(null);   // shown while the server cannot be reached
  const navigate = useNavigate();
  const checking = useRef<AbortController | null>(null);

  // Only a server 401 means "signed out". If the server cannot be reached (or answers unreadably) we cannot tell, so
  // we say so and keep the cookie; we never invent a session and never treat the failure as a logout.
  // `keep`: the saved route stays on screen while we look again.
  const check = useCallback(async (keep = false) => {
    checking.current?.abort();
    const ac = (checking.current = new AbortController());
    if (!keep) { setUnreachable(false); setSession(undefined); }
    try {
      const s = await loadSession(ac.signal);
      if (keep) await whenIdle();   // the live page replaces the saved one: not under the rider's thumb
      if (!ac.signal.aborted) { setUnreachable(false); setSaved(null); setSession(s); }
    } catch {
      const route = await readRoute();
      if (!ac.signal.aborted) { setSaved(route); setUnreachable(true); }
    }
  }, []);

  const look = useCallback(() => check(true), [check]);
  useEffect(() => { void check(); return () => checking.current?.abort(); }, [check]);
  useEffect(() => {
    if (!unreachable) return;
    const again = () => { void check(saved !== null); };
    const onVisible = () => { if (!document.hidden) again(); };
    window.addEventListener("online", again);   // the connection came back: look again without a tap
    document.addEventListener("visibilitychange", onVisible);
    const expiry = saved && setTimeout(again, saved.saved_at + MAX_AGE_MS - Date.now());
    return () => {
      window.removeEventListener("online", again); document.removeEventListener("visibilitychange", onVisible);
      if (expiry) clearTimeout(expiry);
    };
  }, [unreachable, saved, check]);

  const onSignedOut = useCallback(() => {
    checking.current?.abort();
    setUnreachable(false);
    setSaved(null);
    setSession(null);
    navigate("/login", { replace: true });
  }, [navigate]);

  const signOut = useCallback(async () => {
    await logout().catch(() => undefined);
    onSignedOut();
  }, [onSignedOut]);

  if (unreachable) return saved ? <SavedRoutePage saved={saved} onRefresh={look} onSignOut={signOut} /> : <ConnectPage onRetry={() => void check()} />;
  if (session === undefined) {
    return <p className="rw p-6 text-rw-muted" role="status">Loading…</p>;
  }

  if (session?.must_change_password) return <NewPasswordPage onDone={setSession} onSignOut={signOut} onUnauthorized={onSignedOut} />;

  const home = session?.role === "admin" ? "/admin/prepare" : session?.role === "rider" ? "/rider" : "/login";

  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to={home} replace /> : <LoginPage onSignedIn={setSession} />} />
      <Route
        path="/admin"
        element={session?.role === "admin" ? <AdminShell onSignOut={signOut} /> : <Navigate to={home} replace />}
      >
        <Route index element={<Go to="/admin/prepare" />} />
        <Route path="prepare" element={<PreparePage onUnauthorized={onSignedOut} />} />
        <Route path="live" element={<LivePage onUnauthorized={onSignedOut} />} />
        <Route path="history" element={<HistoryPage onUnauthorized={onSignedOut} />} />
      </Route>
      <Route
        path="/rider"
        element={session?.role === "rider" ? <RiderPage session={session} onSignOut={signOut} onUnauthorized={onSignedOut} /> : <Navigate to={home} replace />}
      />
      <Route path="*" element={<Go to={home} />} />
    </Routes>
  );
}
