import { useCallback, useEffect, useState } from "react";
import { ConfirmEmailPage } from "./auth/ConfirmEmailPage.tsx";
import { LoginForm } from "./auth/LoginForm.tsx";
import { ForgotForm, ResetForm } from "./auth/RecoveryForms.tsx";
import { RegisterForm } from "./auth/RegisterForm.tsx";
import { loadSession, logoutSession, setCsrfToken, type AuthUser, type SessionData } from "./auth/api.ts";
import { Dashboard } from "./dashboard/Dashboard.tsx";
import { useToast } from "./ui/feedback/Toast.tsx";

const authPaths = new Set(["/login", "/register", "/forgot-password", "/reset-password", "/confirm-email"]);

export function App() {
  const notify = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const sync = () => setPath(window.location.pathname);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    let active = true;
    loadSession()
      .then((data) => { if (active && data) setUser(data.user); })
      .catch(() => null)
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (user && authPaths.has(path)) {
      window.history.replaceState(null, "", "/");
      setPath("/");
    }
  }, [user, path]);

  const navigate = useCallback((target: string, replace = false) => {
    if (replace) window.history.replaceState(null, "", target);
    else window.history.pushState(null, "", target);
    setPath(target);
    window.scrollTo(0, 0);
  }, []);

  const onSuccess = useCallback((data: SessionData) => {
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    navigate("/", true);
    notify(data.user.maxLink ? "Здравствуйте! Ссылка MAX сохранена." : "Здравствуйте, " + data.user.login + "!", "success");
  }, [navigate, notify]);

  const onLogout = useCallback(async () => {
    setLoading(true);
    await logoutSession();
    setUser(null);
    setLoading(false);
    navigate("/login", true);
  }, [navigate]);

  if (loading) return <main style={{ padding: 24 }}><p>Проверяем сеанс…</p></main>;

  const params = new URLSearchParams(window.location.search);
  if (path === "/confirm-email") return <ConfirmEmailPage token={params.get("token") ?? ""} />;
  if (path === "/reset-password") return <ResetForm token={params.get("token") ?? ""} />;

  if (!user) {
    if (path === "/register") return <RegisterForm />;
    if (path === "/forgot-password") return <ForgotForm />;
    return <LoginForm onSuccess={onSuccess} />;
  }

  return <Dashboard user={user} onUserChange={setUser} onLogout={() => { void onLogout(); }} />;
}
