import { useState } from "react";
import axios from "axios";
import { getAPI } from "../utils/api";
import { UniformExcelImportButton, UniformStudentSearch, SelectedStudentHeader, UniformStudentRow } from "../components/UniformCounter";

const API = getAPI();

function SizeBlock({ title, ts, setTs, bottom, setBottom }: { title: string; ts: string; setTs: (v: string) => void; bottom: string; setBottom: (v: string) => void }) {
  return (
    <div>
      <p className="text-xs font-bold text-gray-500 uppercase mb-2">{title}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-gray-500 block mb-1">T-shirt size</label>
          <input value={ts} onChange={e => setTs(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
        </div>
        <div>
          <label className="text-xs text-gray-500 block mb-1">Trackpant / Denim shorts size</label>
          <input value={bottom} onChange={e => setBottom(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
        </div>
      </div>
    </div>
  );
}

export default function UniformExchangePage({ user }: { user: { id: string; name?: string } }) {
  const [student, setStudent] = useState<UniformStudentRow | null>(null);
  const [origGreyT, setOrigGreyT] = useState(""); const [origGreyB, setOrigGreyB] = useState("");
  const [origHouseT, setOrigHouseT] = useState(""); const [origHouseB, setOrigHouseB] = useState("");
  const [newGreyT, setNewGreyT] = useState(""); const [newGreyB, setNewGreyB] = useState("");
  const [newHouseT, setNewHouseT] = useState(""); const [newHouseB, setNewHouseB] = useState("");
  const [exchangeGiven, setExchangeGiven] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const reset = () => {
    setStudent(null);
    setOrigGreyT(""); setOrigGreyB(""); setOrigHouseT(""); setOrigHouseB("");
    setNewGreyT(""); setNewGreyB(""); setNewHouseT(""); setNewHouseB("");
    setExchangeGiven(false);
  };

  const submit = async () => {
    if (!student) return;
    setSaving(true);
    try {
      await axios.post(`${API}/uniform/exchanges`, {
        student_id: student.id, entered_by_user_id: user.id, entered_by_name: user.name,
        date: new Date().toISOString().slice(0, 10),
        original_grey_tshirt_size: origGreyT || undefined, original_grey_bottom_size: origGreyB || undefined,
        original_house_tshirt_size: origHouseT || undefined, original_house_bottom_size: origHouseB || undefined,
        new_grey_tshirt_size: newGreyT || undefined, new_grey_bottom_size: newGreyB || undefined,
        new_house_tshirt_size: newHouseT || undefined, new_house_bottom_size: newHouseB || undefined,
        exchange_given: exchangeGiven,
      });
      setMessage("✅ Exchange recorded");
      reset();
    } catch {
      setMessage("❌ Error saving exchange");
    }
    setSaving(false);
    setTimeout(() => setMessage(""), 3000);
  };

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-lg font-bold text-gray-800">Uniform Exchange</h1>
        <UniformExcelImportButton onDone={r => { setMessage(`✅ Import done: ${r.created} new, ${r.updated} updated`); setTimeout(() => setMessage(""), 4000); }} />
      </div>

      {message && (
        <div className={`px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>{message}</div>
      )}

      {!student ? (
        <UniformStudentSearch onSelect={setStudent} />
      ) : (
        <div className="space-y-4">
          <SelectedStudentHeader student={student} onChangeStudent={reset} />

          <div className="bg-white rounded-xl shadow border border-gray-200 p-4 space-y-4">
            <div>
              <p className="text-xs font-bold text-gray-700 uppercase mb-2">Uniform Collected (originally given)</p>
              <div className="space-y-3">
                <SizeBlock title="Grey Uniform / Nursery Uniform" ts={origGreyT} setTs={setOrigGreyT} bottom={origGreyB} setBottom={setOrigGreyB} />
                <SizeBlock title="House Uniform" ts={origHouseT} setTs={setOrigHouseT} bottom={origHouseB} setBottom={setOrigHouseB} />
              </div>
            </div>
            <div className="border-t border-gray-100 pt-3">
              <p className="text-xs font-bold text-gray-700 uppercase mb-2">Uniform Exchanged (new sizes)</p>
              <div className="space-y-3">
                <SizeBlock title="Grey Uniform / Nursery Uniform" ts={newGreyT} setTs={setNewGreyT} bottom={newGreyB} setBottom={setNewGreyB} />
                <SizeBlock title="House Uniform" ts={newHouseT} setTs={setNewHouseT} bottom={newHouseB} setBottom={setNewHouseB} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" checked={exchangeGiven} onChange={e => setExchangeGiven(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
              Exchange given?
            </label>
            <button onClick={submit} disabled={saving} className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
              {saving ? "Saving..." : "✅ Record Exchange"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
