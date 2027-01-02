import { useState } from "react";
import axios from "axios";
import { getAPI } from "../utils/api";
import { UniformExcelImportButton, UniformStudentSearch, SelectedStudentHeader, UniformStudentRow } from "../components/UniformCounter";

const API = getAPI();

export default function UniformDistributionPage({ user }: { user: { id: string; name?: string } }) {
  const [student, setStudent] = useState<UniformStudentRow | null>(null);
  const [booksetCollected, setBooksetCollected] = useState(false);
  const [greyTshirt, setGreyTshirt] = useState("");
  const [greyBottom, setGreyBottom] = useState("");
  const [houseTshirt, setHouseTshirt] = useState("");
  const [houseBottom, setHouseBottom] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const bothPaid = !!student && student.study_fees_paid && student.books_uniforms_paid;

  const reset = () => {
    setStudent(null); setBooksetCollected(false);
    setGreyTshirt(""); setGreyBottom(""); setHouseTshirt(""); setHouseBottom("");
  };

  const submit = async () => {
    if (!student) return;
    setSaving(true);
    try {
      await axios.post(`${API}/uniform/distributions`, {
        student_id: student.id, entered_by_user_id: user.id, entered_by_name: user.name,
        date: new Date().toISOString().slice(0, 10),
        bookset_collected: booksetCollected,
        grey_tshirt_size: greyTshirt || undefined, grey_bottom_size: greyBottom || undefined,
        house_tshirt_size: houseTshirt || undefined, house_bottom_size: houseBottom || undefined,
      });
      setMessage("✅ Distribution recorded");
      reset();
    } catch {
      setMessage("❌ Error saving — check that both fees are paid");
    }
    setSaving(false);
    setTimeout(() => setMessage(""), 3000);
  };

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-lg font-bold text-gray-800">Books &amp; Uniform Distribution</h1>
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

          {bothPaid && (
            <div className="bg-white rounded-xl shadow border border-gray-200 p-4 space-y-4">
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input type="checkbox" checked={booksetCollected} onChange={e => setBooksetCollected(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
                Bookset collected
              </label>

              <div>
                <p className="text-xs font-bold text-gray-500 uppercase mb-2">Grey Uniform / Nursery Uniform</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">T-shirt size</label>
                    <input value={greyTshirt} onChange={e => setGreyTshirt(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">Trackpant / Denim shorts size</label>
                    <input value={greyBottom} onChange={e => setGreyBottom(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
                  </div>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-gray-500 uppercase mb-2">House Uniform</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">T-shirt size</label>
                    <input value={houseTshirt} onChange={e => setHouseTshirt(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">Trackpant / Denim shorts size</label>
                    <input value={houseBottom} onChange={e => setHouseBottom(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
                  </div>
                </div>
              </div>

              <button onClick={submit} disabled={saving} className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
                {saving ? "Saving..." : "✅ Record Distribution"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
