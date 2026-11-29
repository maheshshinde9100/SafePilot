import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import { listUsers } from "../lib/dataService";

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const docs = await listUsers(100);
        setUsers(docs);
      } catch (e) {
        setError(e?.message || "Failed to load users. Ensure VITE_APPWRITE_COL_USERS is configured and permissions are set.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <div className="page">
        <div>
          <div className="eyebrow">System</div>
          <h1 className="h1 mt-1.5">Users</h1>
          <p className="muted mt-1.5">Accounts and roles configured in Appwrite.</p>
        </div>

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{String(error)}</div>
        )}

        <div className="card overflow-hidden">
          <div className="card-head">
            <div className="flex items-center gap-2">
              <Users size={14} className="text-ink-3" />
              <span className="h2">Directory</span>
            </div>
            <span className="pill pill-info">{users.length}</span>
          </div>

          {loading ? (
            <div className="px-5 py-10 text-center text-[13px] text-ink-3">Loading accounts…</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th className="th">Name</th>
                    <th className="th">Email</th>
                    <th className="th">Role</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.$id} className="row-hover">
                      <td className="td text-ink">{u.name || "—"}</td>
                      <td className="td">{u.email || u.username || "—"}</td>
                      <td className="td">
                        <span className="pill pill-info">{u.role || u.prefs?.role || "user"}</span>
                      </td>
                      <td className="td">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          {u.status || "active"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr>
                      <td className="px-4 py-10 text-center text-[13px] text-ink-3" colSpan={4}>
                        No users found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </ProtectedRoute>
  );
}