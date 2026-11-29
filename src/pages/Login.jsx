import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Login() {
  const { login, error, isAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && isAuthenticated) navigate("/dashboard", { replace: true });
  }, [authLoading, isAuthenticated, navigate]);

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await login({ email, password });
      if (res.ok) navigate("/dashboard", { replace: true });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-2">
      <section className="hidden flex-col justify-between border-r border-line p-12 lg:flex">
        <div className="flex items-center gap-2.5">
          <img src="/brand.svg" alt="" className="h-8 w-8 rounded-[7px]" />
          <span className="text-[15px] font-medium tracking-tight text-ink">SafePilot</span>
        </div>

        <div className="max-w-[440px]">
          <div className="eyebrow">Rental fleet safety</div>
          <h1 className="mt-3 text-[38px] font-normal leading-[1.15] tracking-[-0.02em] text-ink">
            Fewer accidents. Safer rentals.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-3">
            Watch the road with ADAS perception, catch impairment before ignition and step in remotely when a rental driver is at risk.
          </p>
          <ul className="mt-8 space-y-3">
            {[
              "Driver impairment and drowsiness monitoring",
              "ADAS perception with collision risk and depth",
              "Remote control and emergency response in seconds",
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5 text-[13px] text-ink-2">
                <CheckCircle2 size={15} className="text-accent-soft" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="text-[11px] text-ink-3">© {new Date().getFullYear()} SafePilot · Rental Safety OS</div>
      </section>

      <section className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <img src="/brand.svg" alt="" className="h-8 w-8 rounded-[7px]" />
            <span className="text-[15px] font-medium tracking-tight text-ink">SafePilot</span>
          </div>

          <h2 className="text-[22px] font-medium tracking-[-0.02em] text-ink">Sign in</h2>
          <p className="muted mt-1.5">Sign in to protect your rental fleet.</p>

          <form onSubmit={onSubmit} className="mt-7 space-y-4">
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
                placeholder="you@company.com"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                placeholder="••••••••"
                required
              />
            </div>

            {error && (
              <div className="rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                {String(error)}
              </div>
            )}

            <button disabled={loading} className="btn btn-primary w-full">
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-[11px] leading-relaxed text-ink-3">
            Access is managed by your rental operator. Sessions are secured by Appwrite.
          </p>
        </div>
      </section>
    </div>
  );
}