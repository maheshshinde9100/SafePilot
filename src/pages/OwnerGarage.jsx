import { useEffect, useState } from "react";
import { Car, Trash2 } from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import { useAuth } from "../context/AuthContext";
import { deleteCar, listCars, upsertCar, listDriverProfiles, listAssignments, assignDriver, unassignDriver } from "../lib/dataService";

const FIELDS = [
  { key: "alias", label: "Alias", placeholder: "Unit 01" },
  { key: "plateNumber", label: "Plate", placeholder: "MH 01 AB 1234" },
  { key: "vin", label: "VIN", placeholder: "17-character VIN" },
  { key: "make", label: "Make", placeholder: "Toyota" },
  { key: "model", label: "Model", placeholder: "Innova" },
  { key: "year", label: "Year", placeholder: "2024" },
  { key: "color", label: "Color", placeholder: "White" },
];

export default function OwnerGarage() {
  const { user, role } = useAuth();
  const [cars, setCars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const [selectedByCar, setSelectedByCar] = useState({});

  const [form, setForm] = useState({ alias: "", plateNumber: "", vin: "", make: "", model: "", year: "", color: "" });
  const canEdit = role === "owner" || role === "admin";

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [carsRes, driversRes, assignsRes] = await Promise.all([
          listCars({ ownerId: user?.$id }),
          listDriverProfiles({ ownerId: user?.$id }),
          listAssignments({ ownerId: user?.$id }),
        ]);
        setCars(carsRes);
        setDrivers(driversRes);
        setAssignments(assignsRes);
      } catch (e) {
        setError(e?.message || "Failed to load garage data. Check permissions and env IDs.");
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.$id]);

  async function saveCar(e) {
    e.preventDefault();
    try {
      const payload = { ...form, ownerId: user.$id };
      const saved = await upsertCar(payload);
      setCars((prev) => [{ ...saved }, ...prev]);
      setForm({ alias: "", plateNumber: "", vin: "", make: "", model: "", year: "", color: "" });
    } catch (e) {
      setError(e?.message || "Failed to save car");
    }
  }

  async function removeCar(id) {
    try {
      await deleteCar(id);
      setCars((prev) => prev.filter((c) => c.$id !== id));
    } catch (e) {
      setError(e?.message || "Failed to delete car");
    }
  }

  function activeAssignmentForCar(carId) {
    return assignments.find((a) => a.carId === carId && (a.active === 1 || a.active === true));
  }

  async function doAssign(carId) {
    const driverProfileId = selectedByCar[carId];
    if (!driverProfileId) return;
    setAssignBusy(true);
    try {
      const created = await assignDriver({ ownerId: user.$id, carId, driverProfileId });
      setAssignments((prev) => [created, ...prev]);
      setSelectedByCar((m) => ({ ...m, [carId]: "" }));
    } catch (e) {
      setError(e?.message || "Failed to assign driver");
    } finally {
      setAssignBusy(false);
    }
  }

  async function doUnassign(assignId) {
    setAssignBusy(true);
    try {
      const ended = await unassignDriver(assignId);
      setAssignments((prev) => prev.map((a) => (a.$id === assignId ? ended : a)));
    } catch (e) {
      setError(e?.message || "Failed to unassign driver");
    } finally {
      setAssignBusy(false);
    }
  }

  return (
    <ProtectedRoute allowedRoles={["owner", "admin"]}>
      <div className="page">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">Fleet</div>
            <h1 className="h1 mt-1.5">Garage</h1>
            <p className="muted mt-1.5">Manage rental vehicles, availability and active driver assignments.</p>
          </div>
          <span className="pill pill-info self-start sm:self-auto">{cars.length} vehicles</span>
        </div>

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{String(error)}</div>
        )}

        {canEdit && (
          <form onSubmit={saveCar} className="card p-5">
            <div className="flex items-center gap-2">
              <Car size={14} className="text-ink-3" />
              <span className="h2">Add vehicle</span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {FIELDS.map((f) => (
                <div key={f.key}>
                  <label className="label" htmlFor={`car-${f.key}`}>{f.label}</label>
                  <input
                    id={`car-${f.key}`}
                    className="input"
                    placeholder={f.placeholder}
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  />
                </div>
              ))}
              <div className="flex items-end">
                <button className="btn btn-primary w-full">Save vehicle</button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="card px-5 py-10 text-center text-[13px] text-ink-3">Loading vehicles…</div>
        ) : cars.length === 0 ? (
          <div className="card px-5 py-12 text-center">
            <div className="text-[13px] text-ink-2">No vehicles yet</div>
            <div className="mt-1 text-[12px] text-ink-3">Add your first vehicle to start assigning drivers.</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cars.map((c) => {
              const active = activeAssignmentForCar(c.$id);
              const activeDriver = drivers.find((d) => d.$id === active?.driverProfileId);
              return (
                <div key={c.$id} className="card flex flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[15px] font-medium text-ink">
                        {c.alias || `${c.make || "—"} ${c.model || ""}`}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-ink-3">{c.plateNumber || "No plate"}</div>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => removeCar(c.$id)}
                        className="btn btn-ghost h-8 w-8 shrink-0 px-0 text-ink-3 hover:text-rose-300"
                        aria-label="Delete vehicle"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-4 text-[12px]">
                    {[
                      ["Make", c.make],
                      ["Model", c.model],
                      ["Year", c.year],
                      ["Color", c.color],
                      ["VIN", c.vin],
                    ].map(([k, v]) => (
                      <div key={k} className={k === "VIN" ? "col-span-2" : ""}>
                        <dt className="text-[10px] uppercase tracking-[0.08em] text-ink-3">{k}</dt>
                        <dd className="mt-0.5 truncate text-ink-2">{v || "—"}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-4 border-t border-line pt-4">
                    <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">Driver assignment</div>
                    {active ? (
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[12px] text-ink-2">{activeDriver?.name || activeDriver?.email || active.driverProfileId}</div>
                          <span className="pill pill-ok mt-1">Active</span>
                        </div>
                        {canEdit && (
                          <button disabled={assignBusy} onClick={() => doUnassign(active.$id)} className="btn btn-sm">
                            Unassign
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center gap-2">
                        <select
                          value={selectedByCar[c.$id] || ""}
                          onChange={(e) => setSelectedByCar((m) => ({ ...m, [c.$id]: e.target.value }))}
                          className="select h-8 min-w-0 flex-1"
                        >
                          <option value="">Select driver</option>
                          {drivers.map((d) => (
                            <option key={d.$id} value={d.$id}>{d.name || d.email}</option>
                          ))}
                        </select>
                        {canEdit && (
                          <button
                            disabled={assignBusy || !selectedByCar[c.$id]}
                            onClick={() => doAssign(c.$id)}
                            className="btn btn-sm"
                          >
                            Assign
                          </button>
                        )}
                      </div>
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