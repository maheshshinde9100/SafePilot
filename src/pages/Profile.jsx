import { useEffect, useState } from "react";
import ProtectedRoute from "../components/ProtectedRoute";
import { useAuth } from "../context/AuthContext";
import { upsertUser, listUsers } from "../lib/dataService";

export default function Profile() {
  const { user, role } = useAuth();
  const [profile, setProfile] = useState({ name: "", email: "", role: role || "user" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const docs = await listUsers(200).catch(() => []);
        const match = Array.isArray(docs) ? docs.find((d) => d.email === user?.email) : null;
        if (match) {
          setProfile({
            $id: match.$id,
            name: match.name || user?.name || "",
            email: match.email || user?.email || "",
            role: match.role || role || "user",
          });
        } else {
          setProfile({ name: user?.name || "", email: user?.email || "", role: role || "user" });
        }
      } catch (e) {
        setError(e?.message || "Failed to load profile");
      } finally {
        setLoading(false);
      }
    })();
  }, [user, role]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const payload = { ...profile };
      const saved = await upsertUser(payload);
      setProfile((p) => ({ ...p, $id: saved.$id }));
    } catch (e) {
      setError(e?.message || "Failed to save profile. Ensure VITE_APPWRITE_COL_USERS is configured and write permissions are set.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProtectedRoute allowedRoles={["admin", "owner", "driver"]}>
      <div className="page">
        <div>
          <div className="eyebrow">Account</div>
          <h1 className="h1 mt-1.5">Profile</h1>
          <p className="muted mt-1.5">Details associated with your SafePilot account.</p>
        </div>

        {loading ? (
          <div className="card px-5 py-10 text-center text-[13px] text-ink-3">Loading profile…</div>
        ) : (
          <div className="card max-w-[560px] p-5">
            <div className="space-y-4">
              <div>
                <label className="label" htmlFor="name">Full name</label>
                <input
                  id="name"
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label" htmlFor="email">Email</label>
                <input
                  id="email"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label" htmlFor="role">Role</label>
                <input id="role" value={profile.role} disabled className="input text-ink-3" />
                <p className="mt-1.5 text-[11px] text-ink-3">Roles are managed by an administrator.</p>
              </div>

              {error && (
                <div className="rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                  {String(error)}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-line pt-4">
                <span className="text-[11px] text-ink-3">Saved to the Users collection.</span>
                <button onClick={save} disabled={saving} className="btn btn-primary">
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}