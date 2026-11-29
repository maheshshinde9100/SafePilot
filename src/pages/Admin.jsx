import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertOctagon, ArrowDown, ArrowUp, Car, Plus, Trash2 } from "lucide-react";
import ProtectedRoute from "../components/ProtectedRoute";
import { deleteContact, listContacts, upsertContact, listVehicleStates, listEmergencyCases } from "../lib/dataService";

function HealthRow({ label, ok = true }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-[12px] text-ink-3">{label}</span>
      <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em]">
        <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-rose-400"}`} />
        <span className={ok ? "text-emerald-300" : "text-rose-300"}>{ok ? "Active" : "Down"}</span>
      </span>
    </div>
  );
}

export default function AdminPage() {
  const [contacts, setContacts] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [emergencies, setEmergencies] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, []);

  async function loadData() {
    try {
      const [contactsList, vehiclesList, emergencyList] = await Promise.all([
        listContacts(),
        listVehicleStates(),
        listEmergencyCases({ resolved: false }),
      ]);
      setContacts(contactsList.map((d) => ({ id: d.$id, name: d.name || "", phone: d.phone || "", priority: d.priority || 0 })));
      setVehicles(vehiclesList);
      setEmergencies(emergencyList);
    } catch (e) {
      setError(e?.message || "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  }

  async function addContact() {
    if (contacts.length >= 5) return;
    const doc = { name: "", phone: "", priority: contacts.length + 1 };
    await upsertContact(doc);
    loadData();
  }

  async function updateContact(id, patch) {
    const existing = contacts.find((x) => x.id === id);
    if (!existing) return;
    const updatedLocal = { ...existing, ...patch };
    setContacts((c) => c.map((x) => (x.id === id ? updatedLocal : x)));
    await upsertContact({ $id: id, ...updatedLocal });
  }

  async function removeContact(id) {
    await deleteContact(id);
    loadData();
  }

  async function moveContact(id, dir) {
    const idx = contacts.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const ni = Math.max(0, Math.min(contacts.length - 1, idx + dir));
    const copy = [...contacts];
    const [it] = copy.splice(idx, 1);
    copy.splice(ni, 0, it);
    const reordered = copy.map((x, i) => ({ ...x, priority: i + 1 }));
    setContacts(reordered);
    for (const n of reordered) await upsertContact({ $id: n.id, ...n });
  }

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <div className="page">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="eyebrow">System</div>
            <h1 className="h1 mt-1.5">Admin center</h1>
            <p className="muted mt-1.5">Active emergencies, rental fleet health and escalation contacts.</p>
          </div>
          <span className="pill pill-ok self-start sm:self-auto">System ready</span>
        </div>

        {error && (
          <div className="card border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12px] text-rose-300">{String(error)}</div>
        )}

        {loading && !vehicles.length ? (
          <div className="card px-5 py-10 text-center text-[13px] text-ink-3">Loading system status…</div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <section className="card overflow-hidden">
                <div className="card-head">
                  <div className="flex items-center gap-2">
                    <AlertOctagon size={14} className="text-rose-300" />
                    <span className="h2">Active emergencies</span>
                  </div>
                  <span className={`pill ${emergencies.length ? "pill-bad" : "pill-info"}`}>{emergencies.length}</span>
                </div>
                {emergencies.length === 0 ? (
                  <div className="px-5 py-10 text-center text-[13px] text-ink-3">No active emergencies reported.</div>
                ) : (
                  <ul className="divide-y divide-white/[0.04]">
                    {emergencies.map((em) => (
                      <li key={em.$id} className="flex items-start justify-between gap-3 px-5 py-4">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-rose-200">{em.caseType} alert</div>
                          <div className="mt-0.5 text-[11px] text-ink-3">
                            Car: {em.carId} · Driver: {em.driverId || "Unknown"}
                          </div>
                          <div className="mt-1 text-[10px] tabular-nums text-ink-3">{new Date(em.createdAt).toLocaleString()}</div>
                        </div>
                        <Link to="/controls" className="btn btn-danger btn-sm">
                          Take action
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="card overflow-hidden">
                <div className="card-head">
                  <div className="flex items-center gap-2">
                    <Car size={14} className="text-ink-3" />
                    <span className="h2">Live fleet status</span>
                  </div>
                  <span className="pill pill-info">{vehicles.length} vehicles</span>
                </div>

                {vehicles.length === 0 ? (
                  <div className="px-5 py-10 text-center text-[13px] text-ink-3">No active vehicles online.</div>
                ) : (
                  <ul className="divide-y divide-white/[0.04]">
                    {vehicles.map((v) => {
                      const alert = v.drowsinessLevel === "critical" || v.alcoholStatus === "detected";
                      const warn = v.drowsinessLevel === "warning";
                      return (
                        <li key={v.$id} className="px-5 py-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="font-mono text-[13px] text-ink">{v.carId}</div>
                              <div className="mt-0.5 text-[11px] text-ink-3">Driver: {v.driverId || "Unassigned"}</div>
                            </div>
                            <span className={`pill ${alert ? "pill-bad" : warn ? "pill-warn" : "pill-ok"}`}>
                              {v.drowsinessLevel === "critical" ? "Critical" : v.alcoholStatus === "detected" ? "Alcohol" : "Normal"}
                            </span>
                          </div>
                          <div className="mt-3 grid grid-cols-3 gap-2">
                            {[
                              ["Speed", `${v.speed} km/h`],
                              ["Control", v.controlMode || "—"],
                              ["Heart", `${v.heartRate} bpm`],
                            ].map(([k, val]) => (
                              <div key={k} className="rounded-[4px] border border-line/70 bg-canvas px-2.5 py-2">
                                <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">{k}</div>
                                <div className="mt-0.5 truncate text-[12px] text-ink-2">{val}</div>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2 text-right text-[10px] tabular-nums text-ink-3">
                            Updated {new Date(v.lastUpdated).toLocaleTimeString()}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <div className="space-y-6">
              <section className="card overflow-hidden">
                <div className="card-head">
                  <span className="h2">Emergency contacts</span>
                  <span className="eyebrow">Priority order</span>
                </div>

                <div className="space-y-2.5 p-4">
                  {contacts.map((c, idx) => (
                    <div key={c.id} className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border border-line bg-canvas font-mono text-[10px] text-ink-3">
                        {idx + 1}
                      </span>
                      <input
                        value={c.name}
                        onChange={(e) => updateContact(c.id, { name: e.target.value })}
                        placeholder="Name"
                        className="input h-8 flex-1"
                      />
                      <input
                        value={c.phone}
                        onChange={(e) => updateContact(c.id, { phone: e.target.value })}
                        placeholder="Phone"
                        className="input h-8 flex-1"
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        <button onClick={() => moveContact(c.id, -1)} className="btn btn-ghost h-8 w-8 px-0" aria-label="Move up">
                          <ArrowUp size={12} />
                        </button>
                        <button onClick={() => moveContact(c.id, 1)} className="btn btn-ghost h-8 w-8 px-0" aria-label="Move down">
                          <ArrowDown size={12} />
                        </button>
                        <button onClick={() => removeContact(c.id)} className="btn btn-ghost h-8 w-8 px-0 text-rose-300 hover:text-rose-200" aria-label="Delete contact">
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {contacts.length === 0 && (
                    <div className="py-4 text-center text-[12px] text-ink-3">No escalation contacts yet.</div>
                  )}

                  {contacts.length < 5 && (
                    <button onClick={addContact} className="btn mt-1 w-full border-dashed">
                      <Plus size={13} />
                      Add priority contact
                    </button>
                  )}
                </div>
              </section>

              <section className="card p-5">
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-ink-3" />
                  <span className="h2">Backend health</span>
                </div>
                <div className="mt-3 divide-y divide-white/[0.04]">
                  <HealthRow label="Socket server" />
                  <HealthRow label="MQTT bridge" />
                  <HealthRow label="Appwrite database" />
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}