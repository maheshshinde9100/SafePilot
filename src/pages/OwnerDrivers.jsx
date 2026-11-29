import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, UserPlus, Trash2 } from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import { useAuth } from "../context/AuthContext";
import {
  listDriverProfiles,
  upsertDriverProfile,
  deleteDriverProfile,
  listCars,
  listAssignments,
  assignDriver,
  unassignDriver,
} from "../lib/dataService";

const FIELDS = [
  { key: "name", label: "Name", type: "text", placeholder: "Full name" },
  { key: "email", label: "Email", type: "email", placeholder: "driver@company.com" },
  { key: "phone", label: "Phone", type: "text", placeholder: "+91 90000 00000" },
  { key: "licenseNo", label: "License", type: "text", placeholder: "DL-XXXXXXXXXXXX" },
  { key: "lastMedicalCheck", label: "Last medical", type: "date" },
  { key: "violations", label: "Violations", type: "number", placeholder: "0" },
];

export default function OwnerDrivers() {
  const { user, role } = useAuth();
  const ownerId = user?.$id;
  const canEdit = role === "owner" || role === "admin";

  const [drivers, setDrivers] = useState([]);
  const [cars, setCars] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    licenseNo: "",
    backgroundNotes: "",
    violations: 0,
    lastMedicalCheck: "",
  });

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [d, c, a] = await Promise.all([
          listDriverProfiles({ ownerId }).catch(() => []),
          listCars({ ownerId }).catch(() => []),
          listAssignments({ ownerId }).catch(() => []),
        ]);
        setDrivers(d);
        setCars(c);
        setAssignments(a);
      } catch (e) {
        setError(e?.message || "Failed to load drivers/cars/assignments");
      } finally {
        setLoading(false);
      }
    })();
  }, [ownerId]);

  const assignmentsByDriver = useMemo(() => {
    const map = new Map();
    for (const a of assignments) {
      if (!map.has(a.driverProfileId)) map.set(a.driverProfileId, []);
      map.get(a.driverProfileId).push(a);
    }
    return map;
  }, [assignments]);

  async function saveDriver(e) {
    e.preventDefault();
    try {
      const payload = { ...form, ownerId, violations: Number(form.violations || 0) };
      const saved = await upsertDriverProfile(payload);
      setDrivers((prev) => [saved, ...prev]);
      setForm({ name: "", email: "", phone: "", licenseNo: "", backgroundNotes: "", violations: 0, lastMedicalCheck: "" });
    } catch (e) {
      setError(e?.message || "Failed to save driver profile");
    }
  }

  async function removeDriver(id) {
    try {
      await deleteDriverProfile(id);
      setDrivers((prev) => prev.filter((d) => d.$id !== id));
      setAssignments((prev) => prev.filter((a) => a.driverProfileId !== id));
    } catch (e) {
      setError(e?.message || "Failed to delete driver");
    }
  }

  async function doAssign(driverProfileId, carId) {
    try {
      const created = await assignDriver({ ownerId, driverProfileId, carId, active: true });
      setAssignments((prev) => [created, ...prev]);
    } catch (e) {
      setError(e?.message || "Failed to assign driver to car");
    }
  }

  async function doUnassign(assignmentId) {
    try {
      const updated = await unassignDriver(assignmentId);
      setAssignments((prev) => prev.map((a) => (a.$id === assignmentId ? updated : a)));
    } catch (e) {
      setError(e?.message || "Failed to unassign driver");
    }
  }

  return (
    <ProtectedRoute allowedRoles={["owner", "admin"]}>
      <div className="page">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">Fleet</div>
            <h1 className="h1 mt-1.5">Drivers</h1>
            <p className="muted mt-1.5">Rental drivers, medical checks and vehicle assignments.</p>
          </div>
          <span className="pill pill-info self-start sm:self-auto">{drivers.length} drivers</span>
        </div>

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{String(error)}</div>
        )}

        {canEdit && (
          <form onSubmit={saveDriver} className="card p-5">
            <div className="flex items-center gap-2">
              <UserPlus size={14} className="text-ink-3" />
              <span className="h2">Add driver</span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((f) => (
                <div key={f.key}>
                  <label className="label" htmlFor={`drv-${f.key}`}>{f.label}</label>
                  <input
                    id={`drv-${f.key}`}
                    type={f.type}
                    className="input"
                    placeholder={f.placeholder}
                    min={f.type === "number" ? "0" : undefined}
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  />
                </div>
              ))}
              <div className="sm:col-span-2">
                <label className="label" htmlFor="drv-notes">Background notes</label>
                <input
                  id="drv-notes"
                  className="input"
                  placeholder="Optional notes"
                  value={form.backgroundNotes}
                  onChange={(e) => setForm({ ...form, backgroundNotes: e.target.value })}
                />
              </div>
              <div className="flex items-end">
                <button className="btn btn-primary w-full">Save driver</button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="card px-5 py-10 text-center text-[13px] text-ink-3">Loading drivers…</div>
        ) : drivers.length === 0 ? (
          <div className="card px-5 py-12 text-center">
            <div className="text-[13px] text-ink-2">No drivers yet</div>
            <div className="mt-1 text-[12px] text-ink-3">Add a driver to assign them to a vehicle.</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {drivers.map((d) => {
              const list = assignmentsByDriver.get(d.$id) || [];
              return (
                <div key={d.$id} className="card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/owner-drivers/${d.$id}`} className="group flex items-center gap-1 text-[15px] font-medium text-ink">
                        <span className="truncate group-hover:text-accent-soft">{d.name || d.email}</span>
                        <ChevronRight size={14} className="shrink-0 text-ink-3" />
                      </Link>
                      <div className="mt-1 text-[12px] text-ink-3">
                        {[d.email, d.phone, d.licenseNo && `Lic ${d.licenseNo}`].filter(Boolean).join(" · ") || "No contact details"}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => removeDriver(d.$id)}
                        className="btn btn-ghost h-8 w-8 shrink-0 px-0 text-ink-3 hover:text-rose-300"
                        aria-label="Delete driver"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>

                  {d.backgroundNotes && <p className="mt-3 text-[12px] leading-relaxed text-ink-3">{d.backgroundNotes}</p>}

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-3">
                    <span>Violations: <span className="text-ink-2">{d.violations ?? 0}</span></span>
                    <span>Last medical: <span className="text-ink-2">{d.lastMedicalCheck || "—"}</span></span>
                  </div>

                  <div className="mt-4 border-t border-line pt-4">
                    <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Assignments</div>
                    <div className="mt-2 space-y-1.5">
                      {list.length === 0 && <div className="text-[12px] text-ink-3">No assignments</div>}
                      {list.map((a) => {
                        const car = cars.find((c) => c.$id === a.carId);
                        return (
                          <div key={a.$id} className="flex items-center justify-between rounded-[4px] border border-line/70 bg-canvas px-3 py-2">
                            <div className="min-w-0 text-[12px] text-ink-2">
                              <span className="truncate">{car ? car.alias || `${car.make} ${car.model}` : a.carId}</span>
                              <span className={`ml-2 text-[10px] uppercase tracking-[0.08em] ${a.active ? "text-emerald-300" : "text-ink-3"}`}>
                                {a.active ? "Active" : "Inactive"}
                              </span>
                            </div>
                            {a.active && canEdit && (
                              <button onClick={() => doUnassign(a.$id)} className="text-[11px] text-ink-3 hover:text-ink">
                                Unassign
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {canEdit && (
                      <select
                        className="select mt-3 h-8 w-full"
                        onChange={(e) => e.target.value && doAssign(d.$id, e.target.value)}
                        defaultValue=""
                      >
                        <option value="" disabled>Assign to vehicle…</option>
                        {cars.map((c) => (
                          <option key={c.$id} value={c.$id}>
                            {c.alias || `${c.make} ${c.model}`} ({c.plateNumber})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}