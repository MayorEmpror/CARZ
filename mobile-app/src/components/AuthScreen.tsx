import { useState } from "react";
import { Car, CheckCircle2, Eye, EyeOff, Server, ShieldCheck } from "lucide-react";
import { apiRequest } from "../lib/api";
import { hapticLight, hapticSuccess } from "../lib/native";
import type { AppUser, UserRole } from "../types";

interface AuthScreenProps {
  serverUrl: string;
  onChangeServerUrl: (url: string) => Promise<void>;
  onAuthenticated: (sessionId: string, user: AppUser) => void;
}

const ROLES: { value: UserRole; label: string }[] = [
  { value: "customer", label: "Customer" },
  { value: "driver", label: "Driver" },
  { value: "owner", label: "Owner" },
];

export default function AuthScreen({
  serverUrl,
  onChangeServerUrl,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<UserRole>("customer");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [showServer, setShowServer] = useState(false);
  const [draftServer, setDraftServer] = useState(serverUrl);
  const [healthState, setHealthState] = useState<string | null>(null);

  async function doLogin(targetEmail: string, targetPassword: string, targetRole: UserRole) {
    const loginRes = await apiRequest<{
      success: boolean;
      message?: string;
      sessionId?: string;
      role?: string;
    }>(serverUrl, "/api/auth/login", {
      method: "POST",
      body: { email: targetEmail.trim(), password: targetPassword, role: targetRole },
    });

    if (!loginRes.success || !loginRes.sessionId) {
      throw new Error(loginRes.message ?? "Invalid email or password.");
    }

    let user: AppUser;
    try {
      const me = await apiRequest<{ user: AppUser }>(serverUrl, "/api/auth/me", {
        token: loginRes.sessionId,
      });
      user = me.user;
    } catch {
      user = {
        user_id: 0,
        full_name: targetEmail.split("@")[0],
        email: targetEmail.trim(),
        phone: null,
        role: loginRes.role ?? targetRole,
      };
    }

    await hapticSuccess();
    onAuthenticated(loginRes.sessionId, user);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    void hapticLight();

    try {
      if (mode === "register") {
        await apiRequest(serverUrl, "/api/auth/register", {
          method: "POST",
          body: { fullName, email, phone, password, confirmPassword, role },
        });
        setInfo("Account created! Signing you in…");
        await doLogin(email, password, role);
      } else {
        await doLogin(email, password, role);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePingServer() {
    setHealthState("Checking…");
    try {
      const res = await apiRequest<{ ok: boolean; service?: string }>(
        draftServer,
        "/api/health",
      );
      if (!res.ok) throw new Error("Server unreachable");
      await onChangeServerUrl(draftServer);
      setHealthState("Connected ✓");
    } catch {
      setHealthState("Failed — check URL & Codespaces public port 3000");
    }
  }

  async function quickDemo(targetRole: UserRole) {
    setError(null);
    setBusy(true);
    const demoEmail =
      targetRole === "customer"
        ? "customer1@demo.example.com"
        : targetRole === "driver"
          ? "driver1@demo.example.com"
          : "owner1@demo.example.com";
    setEmail(demoEmail);
    setPassword("demo1234");
    setRole(targetRole);
    try {
      await doLogin(demoEmail, "demo1234", targetRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="flex min-h-full flex-col justify-center bg-[#09090b] px-5 py-8"
      style={{
        paddingTop: "max(2rem, env(safe-area-inset-top))",
        paddingBottom: "max(2rem, env(safe-area-inset-bottom))",
        backgroundImage: "radial-gradient(circle at 20% 0%, rgba(16,185,129,0.16), transparent 45%)",
      }}
    >
      <div className="mx-auto w-full max-w-sm">
        {/* Brand */}
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500 text-black shadow-lg shadow-emerald-500/25">
            <Car size={22} strokeWidth={2.3} />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">AutoLink</h1>
            <p className="text-xs text-neutral-400">Rent · Drive · Live Track</p>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-3xl border border-white/10 bg-neutral-900/80 p-5 shadow-2xl backdrop-blur-xl">
          {/* Mode switch */}
          <div className="mb-4 grid grid-cols-2 rounded-xl bg-black/50 p-1">
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                  setInfo(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === m ? "bg-white text-black" : "text-neutral-400 hover:text-white"
                }`}
              >
                {m === "login" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          {/* Role selector */}
          <div className="mb-4">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Account role
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {ROLES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setRole(r.value)}
                  className={`rounded-xl border py-2 text-xs font-medium transition ${
                    role === r.value
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-white/10 bg-black/40 text-neutral-400"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "register" && (
              <>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 text-sm text-white outline-none focus:border-emerald-500"
                />
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone number"
                  className="w-full rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 text-sm text-white outline-none focus:border-emerald-500"
                />
              </>
            )}

            <input
              required
              type="email"
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="w-full rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 text-sm text-white outline-none focus:border-emerald-500"
            />

            <div className="relative">
              <input
                required
                minLength={8}
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 pr-10 text-sm text-white outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400"
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {mode === "register" && (
              <input
                required
                minLength={8}
                type={showPass ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm password"
                className="w-full rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 text-sm text-white outline-none focus:border-emerald-500"
              />
            )}

            {error && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            )}
            {info && (
              <p className="flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                <CheckCircle2 size={14} />
                {info}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-black transition hover:bg-emerald-400 disabled:opacity-60"
            >
              {busy
                ? "Connecting…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account & continue"}
            </button>
          </form>

          {mode === "login" && (
            <div className="mt-4 border-t border-white/10 pt-3.5">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] text-neutral-400">
                <ShieldCheck size={12} className="text-emerald-400" />
                Quick demo accounts (password: demo1234)
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {ROLES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    disabled={busy}
                    onClick={() => void quickDemo(r.value)}
                    className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-[11px] font-medium text-neutral-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Backend endpoint toggle */}
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowServer((v) => !v)}
            className="mx-auto flex items-center gap-1.5 text-[11px] text-neutral-500 hover:text-neutral-300"
          >
            <Server size={12} />
            Backend: {(() => {
              try {
                return new URL(serverUrl).host;
              } catch {
                return serverUrl;
              }
            })()}
          </button>

          {showServer && (
            <div className="mt-2.5 space-y-2 rounded-2xl border border-white/10 bg-neutral-900/90 p-3.5">
              <input
                type="url"
                autoCapitalize="none"
                value={draftServer}
                onChange={(e) => setDraftServer(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-neutral-400">
                  {healthState ?? "GitHub Codespaces / Railway / LAN URL"}
                </span>
                <button
                  type="button"
                  onClick={() => void handlePingServer()}
                  className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-black"
                >
                  Save &amp; Ping
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
