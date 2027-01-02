import { useState, useEffect } from "react";
import axios from "axios";
import { getAPI } from "../utils/api";

const API = getAPI();

type Row = { grade: string; bookset_packed: number; bookset_distributed: number; uniforms_distributed: number };

export default function UniformStockPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");

  const load = async () => {
    try {
      const r = await axios.get(`${API}/uniform/dashboard/summary`);
      setRows(r.data.rows || []);
      setLastUpdated(r.data.lastUpdated);
    } catch { /* keep showing last good data */ }
    setLoading(false);
  };

  // Live-updating — refresh every 15s so the count reflects distribution as it happens.
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  const save = async (grade: string) => {
    const value = Number(edits[grade]);
    if (Number.isNaN(value)) return;
    setSaving(grade);
    try {
      await axios.patch(`${API}/uniform/stock`, { grade, bookset_packed: value });
      setMessage(`✅ ${grade} updated`);
      setEdits(prev => { const next = { ...prev }; delete next[grade]; return next; });
      load();
    } catch { setMessage("❌ Error saving"); }
    setSaving(null);
    setTimeout(() => setMessage(""), 3000);
  };

  if (loading) return <div className="p-8 text-center text-gray-400 text-sm">Loading…</div>;

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-lg font-bold text-gray-800">Books &amp; Uniform Stock</h1>
        {lastUpdated && <p className="text-xs text-gray-400">Live — last refreshed {new Date(lastUpdated).toLocaleTimeString()}</p>}
      </div>

      {message && (
        <div className={`px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>{message}</div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b text-gray-600">
              <th className="px-3 py-2 text-left">Grade</th>
              <th className="px-3 py-2 text-center">Bookset Packed (edit)</th>
              <th className="px-3 py-2 text-center">Bookset Distributed</th>
              <th className="px-3 py-2 text-center">Uniforms Distributed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.grade} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                <td className="px-3 py-2 font-medium text-gray-700">{r.grade}</td>
                <td className="px-3 py-2 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <input type="number" value={edits[r.grade] ?? r.bookset_packed} onChange={e => setEdits(prev => ({ ...prev, [r.grade]: e.target.value }))}
                      className="border border-gray-300 rounded px-2 py-1 text-sm w-20 text-right" />
                    <button onClick={() => save(r.grade)} disabled={saving === r.grade} className="text-xs text-indigo-600 underline disabled:opacity-50">
                      {saving === r.grade ? "..." : "Save"}
                    </button>
                  </div>
                </td>
                <td className="px-3 py-2 text-center text-gray-700">{r.bookset_distributed}</td>
                <td className="px-3 py-2 text-center text-gray-700">{r.uniforms_distributed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
