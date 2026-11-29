import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import { useAuth } from "../context/AuthContext";
import { listDriverProfiles, listAssignments, listCars, listDriverRecords } from "../lib/dataService";

export default function OwnerDriverDetail() {
  const { user } = useAuth();
  const ownerId = user?.$id;
  const { driverId } = useParams();

  const [driver, setDriver] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [cars, setCars] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const currentAssignment = useMemo(() => assignments.find((a) => a.active), [assignments]);
  const currentCar = useMemo(
    () => (currentAssignment ? cars.find((c) => c.$id === currentAssignment.carId) : null),
    [currentAssignment, cars]
  );

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [driversRes, carsRes, assignmentsRes, recordsRes] = await Promise.all([
          listDriverProfiles({ ownerId }),
          listCars({ ownerId }),
          listAssignments({ ownerId, driverProfileId: driverId }),
          listDriverRecords({ driverProfileId: driverId }),
        ]);
        setDriver(driversRes.find((d) => d.$id === driverId) || null);
        setCars(carsRes);
        setAssignments(assignmentsRes);
        setRecords(recordsRes);
      } catch (e) {
        setError(e?.message || "Failed to load driver detail");
      } finally {
        setLoading(false);
      }
    })();
  }, [ownerId, driverId]);

  return (
    <ProtectedRoute allowedRoles={["owner", "admin"]}>
      <div className="page">
        <div>
          <Link to="/owner-drivers" className="inline-flex items-center gap-1.5 text-[12px] text-ink-3 transition-colors hover:text-ink">
            <ArrowLeft size={13} />
            Drivers
          </Link>
          <h1 className="h1 mt-2.5">{driver?.name || "Driver details"}</h1>
          <p className="muted mt-1.5">Profile, current assignment and safety records.</p>
        </div>

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{String(error)}</div>
        )}

        {loading ? (
          <div className="card px-5 py-10 text-center text-[13px] text-ink-3">Loading driver…</div>
        ) : !driver ? (
          <div className="card px-5 py-12 text-center text-[13px] text-ink-3">Driver not found.</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="card p-5 lg:col-span-2">
              <div className="eyebrow">Profile</div>
              <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
                {[
                  ["Email", driver.email],
                  ["Phone", driver.phone],
                  ["License", driver.licenseNo],
                  ["Last medical", driver.lastMedicalCheck],
                  ["Violations", driver.violations ?? 0],
                ].map(([k, v]) => (
                  <div key={k}>
                    <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">{k}</div>
                    <div className="mt-0.5 text-[13px] text-ink-2">{v || "—"}</div>
                  </div>
                ))}
              </div>
              {driver.backgroundNotes && (
                <p className="mt-4 border-t border-line pt-4 text-[12px] leading-relaxed text-ink-3">{driver.backgroundNotes}</p>
              )}
            </div>

            <div className="card p-5">
              <div className="eyebrow">Current assignment</div>
              {currentAssignment && currentCar ? (
                <div className="mt-4 space-y-2.5">
                  <div className="text-[14px] font-medium text-ink">
                    {currentCar.alias || `${currentCar.make} ${currentCar.model}`}
                  </div>
                  <div className="text-[12px] text-ink-3">Plate: <span className="text-ink-2">{currentCar.plateNumber || "—"}</span></div>
                  <div className="text-[12px] text-ink-3">VIN: <span className="text-ink-2">{currentCar.vin || "—"}</span></div>
                  <div className="text-[12px] text-ink-3">Since: <span className="text-ink-2">{currentAssignment.ts || "—"}</span></div>
                  <span className="pill pill-ok">Active</span>
                </div>
              ) : (
                <div className="mt-4 text-[13px] text-ink-3">No active vehicle assigned.</div>
              )}
            </div>

            <div className="card overflow-hidden">
              <div className="card-head">
                <span className="h2">All assignments</span>
                <span className="pill pill-info">{assignments.length}</span>
              </div>
              {assignments.length === 0 ? (
                <div className="px-5 py-8 text-center text-[12px] text-ink-3">No assignments found.</div>
              ) : (
                <ul className="divide-y divide-white/[0.04]">
                  {assignments.map((a) => {
                    const car = cars.find((c) => c.$id === a.carId);
                    return (
                      <li key={a.$id} className="flex items-center justify-between px-5 py-3">
                        <span className="truncate text-[12px] text-ink-2">
                          {car ? car.alias || `${car.make} ${car.model}` : a.carId}
                        </span>
                        <span className="text-[10px] uppercase tracking-[0.08em] text-ink-3">
                          {a.active ? "Active" : `Ended ${a.endedAt || ""}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="card overflow-hidden lg:col-span-2">
              <div className="card-head">
                <span className="h2">Driver records</span>
                <span className="pill pill-info">{records.length}</span>
              </div>
              {records.length === 0 ? (
                <div className="px-5 py-8 text-center text-[12px] text-ink-3">No records found.</div>
              ) : (
                <ul className="divide-y divide-white/[0.04]">
                  {records.map((r) => {
                    const critical = r.level === "critical";
                    const warning = r.level === "warning";
                    return (
                      <li key={r.$id} className="flex items-start gap-3 px-5 py-3.5">
                        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${critical ? "bg-rose-400" : warning ? "bg-amber-400" : "bg-sky-400"}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] text-ink">{r.title || r.type}</span>
                            <span className="text-[10px] tabular-nums text-ink-3">{r.ts || "—"}</span>
                          </div>
                          {r.description && <div className="mt-0.5 text-[12px] text-ink-3">{r.description}</div>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}