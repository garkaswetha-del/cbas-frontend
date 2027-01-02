import { useState, useRef } from "react";
import axios from "axios";
import * as XLSX from "xlsx";
import { getAPI } from "../utils/api";

const API = getAPI();

export type UniformStudentRow = {
  id: string;
  admission_number: string;
  phone_no?: string;
  name?: string;
  grade?: string;
  section?: string;
  previous_grade?: string;
  previous_section?: string;
  study_fees_paid: boolean;
  books_uniforms_paid: boolean;
};

// Re-uploadable any time (every few minutes, as parents pay at school) — upserts the
// roster by admission number. Shared across all 3 counter logins since any of them
// can refresh it.
export function UniformExcelImportButton({ onDone }: { onDone: (result: { total: number; created: number; updated: number; skipped: number }) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setImporting(true);
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const wb = XLSX.read(ev.target?.result, { type: "binary" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
        const r = await axios.post(`${API}/uniform/students/bulk-import`, { rows });
        onDone(r.data);
      } catch {
        onDone({ total: 0, created: 0, updated: 0, skipped: 0 });
      }
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    };
    reader.readAsBinaryString(file);
  };

  return (
    <div>
      <button onClick={() => fileRef.current?.click()} disabled={importing}
        className="px-3 py-1.5 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 disabled:opacity-50 font-medium">
        {importing ? "Importing..." : "⬆ Import/Refresh Student Fee Status"}
      </button>
      <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFile} className="hidden" />
    </div>
  );
}

function FeeBadge({ paid, label }: { paid: boolean; label: string }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${paid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
      {paid ? "✓" : "✗"} {label}
    </span>
  );
}

// Shared by all 3 counters: search by phone, fall back to previous grade/section if
// nobody's found, then hand the selected student back to the caller (which shows the
// fee-status gate and its own counter-specific form).
export function UniformStudentSearch({ onSelect }: { onSelect: (student: UniformStudentRow) => void }) {
  const [phone, setPhone] = useState("");
  const [results, setResults] = useState<UniformStudentRow[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [prevGrade, setPrevGrade] = useState("");
  const [prevSection, setPrevSection] = useState("");

  const searchByPhone = async () => {
    if (!phone.trim()) return;
    setSearching(true);
    setShowFallback(false);
    try {
      const r = await axios.get(`${API}/uniform/students/search`, { params: { phone } });
      setResults(r.data || []);
      if ((r.data || []).length === 0) setShowFallback(true);
    } catch { setResults([]); setShowFallback(true); }
    setSearching(false);
  };

  const searchByPrevious = async () => {
    if (!prevGrade.trim()) return;
    setSearching(true);
    try {
      const r = await axios.get(`${API}/uniform/students/search`, { params: { previous_grade: prevGrade, previous_section: prevSection || undefined } });
      setResults(r.data || []);
    } catch { setResults([]); }
    setSearching(false);
  };

  return (
    <div className="bg-white rounded-xl shadow border border-gray-200 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Search by phone number"
          onKeyDown={e => e.key === "Enter" && searchByPhone()}
          className="border border-gray-300 rounded px-3 py-1.5 text-sm flex-1" />
        <button onClick={searchByPhone} disabled={searching} className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
          {searching ? "..." : "Search"}
        </button>
      </div>

      {showFallback && (
        <div className="border-t border-gray-100 pt-3">
          <p className="text-xs text-gray-400 mb-2">No student found by that phone number. Search by previous grade + section instead:</p>
          <div className="flex items-center gap-2 flex-wrap">
            <input value={prevGrade} onChange={e => setPrevGrade(e.target.value)} placeholder="Previous Grade (e.g. Grade 3)"
              className="border border-gray-300 rounded px-3 py-1.5 text-sm" />
            <input value={prevSection} onChange={e => setPrevSection(e.target.value)} placeholder="Previous Section (optional)"
              className="border border-gray-300 rounded px-3 py-1.5 text-sm" />
            <button onClick={searchByPrevious} disabled={searching} className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
              {searching ? "..." : "Search"}
            </button>
          </div>
        </div>
      )}

      {results !== null && (
        <div className="border-t border-gray-100 pt-3">
          {results.length === 0 ? (
            <p className="text-xs text-gray-400">No students found.</p>
          ) : (
            <div className="space-y-1.5">
              {results.map(s => (
                <button key={s.id} onClick={() => onSelect(s)}
                  className="w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-lg border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 text-sm">
                  <span>
                    <span className="font-medium text-gray-800">{s.name || "—"}</span>
                    <span className="text-gray-400 ml-2">{s.grade}{s.section ? ` · ${s.section}` : ""} · Adm# {s.admission_number}{s.phone_no ? ` · ${s.phone_no}` : ""}</span>
                  </span>
                  <span className="flex gap-1.5 shrink-0">
                    <FeeBadge paid={s.study_fees_paid} label="Study Fees" />
                    <FeeBadge paid={s.books_uniforms_paid} label="Books/Uniform Fees" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Header shown once a student is picked — fee status + a way to go back to search.
export function SelectedStudentHeader({ student, onChangeStudent }: { student: UniformStudentRow; onChangeStudent: () => void }) {
  const bothPaid = student.study_fees_paid && student.books_uniforms_paid;
  return (
    <div className={`rounded-xl shadow border p-4 flex items-center justify-between gap-3 flex-wrap ${bothPaid ? "bg-white border-gray-200" : "bg-red-50 border-red-200"}`}>
      <div>
        <p className="text-sm font-bold text-gray-800">{student.name || "Candidate"}</p>
        <p className="text-xs text-gray-400">{student.grade}{student.section ? ` · ${student.section}` : ""} · Adm# {student.admission_number}{student.phone_no ? ` · ${student.phone_no}` : ""}</p>
      </div>
      <div className="flex items-center gap-2">
        <FeeBadge paid={student.study_fees_paid} label="Study Fees" />
        <FeeBadge paid={student.books_uniforms_paid} label="Books/Uniform Fees" />
        <button onClick={onChangeStudent} className="text-xs text-indigo-600 underline ml-2">Change Student</button>
      </div>
      {!bothPaid && (
        <p className="w-full text-xs text-red-700 font-medium">
          Both study fees and books/uniform fees must be paid before anything can be given to this student.
        </p>
      )}
    </div>
  );
}
