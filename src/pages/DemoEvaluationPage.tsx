import { useState, useEffect } from "react";
import axios from "axios";
import { getAPI } from "../utils/api";

const API = getAPI();

// Restricted view shown instead of (well, alongside, as the only usable tab) the
// normal teacher dashboard when HR/Chairman has assigned this teacher to evaluate
// one or more candidates' demo lessons — see HRPage's HiringProcessTab for where
// that assignment happens, and App.tsx's TeacherLayout for how this tab shows/hides.
export default function DemoEvaluationPage({ assignments, onSubmitted }: { assignments: any[]; onSubmitted: () => void }) {
  const [criteria, setCriteria] = useState<any[]>([]);
  const [results, setResults] = useState<Record<string, Record<string, boolean>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    axios.get(`${API}/hr/demo-criteria`).then(r => setCriteria(r.data || [])).catch(() => {});
  }, []);

  const toggle = (interviewId: string, criterionText: string) => {
    setResults(prev => ({
      ...prev,
      [interviewId]: { ...prev[interviewId], [criterionText]: !prev[interviewId]?.[criterionText] },
    }));
  };

  const submit = async (iv: any) => {
    setSaving(iv.id);
    try {
      await axios.patch(`${API}/hr/interviews/${iv.id}/scores`, {
        demo_criteria_results: results[iv.id] || {},
        demo_notes: notes[iv.id] || "",
        // Submitting an evaluation is proof the candidate attended — no separate
        // "mark Attended" click needed from HR for this round.
        demo_attended: true,
      });
      setMessage("✅ Evaluation submitted");
      onSubmitted();
    } catch {
      setMessage("❌ Error submitting evaluation");
    }
    setSaving(null);
    setTimeout(() => setMessage(""), 3000);
  };

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto">
      <div className="mb-4">
        <h1 className="text-lg font-bold text-gray-800">Demo Evaluation</h1>
        <p className="text-sm text-gray-500">Candidate(s) assigned to you — fill in the checklist and submit.</p>
      </div>

      {message && (
        <div className={`mb-4 px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
          {message}
        </div>
      )}

      {assignments.length === 0 ? (
        <div className="bg-white rounded-xl shadow border border-gray-200 p-8 text-center text-gray-400 text-sm">
          Nothing assigned to you right now.
        </div>
      ) : (
        <div className="space-y-4">
          {assignments.map(iv => {
            const a = iv.applicant || {};
            const res = results[iv.id] || {};
            return (
              <div key={iv.id} className="bg-white rounded-xl shadow border border-gray-200 p-4">
                <div className="flex items-center gap-2 mb-3">
                  {a.photo ? (
                    <img src={a.photo} alt="" className="w-9 h-9 rounded-full object-cover border border-gray-200" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-gray-200 text-gray-500 text-xs font-bold flex items-center justify-center">
                      {(a.name || "?").trim().charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-bold text-gray-800">{a.name || "Candidate"}</p>
                    <p className="text-xs text-gray-400">
                      {a.subject_applied_for || "—"}
                      {a.school_stage?.length ? ` · ${a.school_stage.join(", ")}` : ""}
                      {a.grade?.length ? ` · ${a.grade.join(", ")}` : ""}
                    </p>
                  </div>
                </div>

                {criteria.length === 0 ? (
                  <p className="text-xs text-gray-400 mb-2">No criteria set up yet — ask HR to add some, or just use the comments box below.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mb-3">
                    {criteria.map(c => (
                      <label key={c.id} className="flex items-center gap-2 text-sm text-gray-700 border border-gray-200 rounded px-2 py-1.5">
                        <input type="checkbox" checked={!!res[c.text]} onChange={() => toggle(iv.id, c.text)}
                          className="w-4 h-4 accent-indigo-600" />
                        {c.text}
                      </label>
                    ))}
                  </div>
                )}

                <label className="text-xs text-gray-500 block mb-1">Comments</label>
                <textarea
                  value={notes[iv.id] ?? ""}
                  onChange={e => setNotes(prev => ({ ...prev, [iv.id]: e.target.value }))}
                  rows={3}
                  className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full mb-3"
                  placeholder="Overall impression, strengths, areas to improve…"
                />

                <button onClick={() => submit(iv)} disabled={saving === iv.id}
                  className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
                  {saving === iv.id ? "Submitting…" : "Submit Evaluation"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
