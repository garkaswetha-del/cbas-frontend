import { useState, useEffect, useRef, Fragment } from "react";
import axios from "axios";
import * as XLSX from "xlsx";
import { getAPI } from "../utils/api";
import { SCHOOLS } from "../config/schools";

const API = getAPI();
// The two real campuses — each is a fully separate backend/database, so viewing
// "both" on the Dashboard means fetching from both base URLs and merging client-side,
// not just filtering one shared dataset. (Excludes the throwaway local-test entry.)
const BRANCH_APIS = SCHOOLS.filter(s => s.id === "nanjangudu" || s.id === "krnagar");

function mergeSummaries(list: any[]) {
  if (list.length <= 1) return list[0] || null;
  const bySubject: Record<string, number> = {};
  for (const s of list) for (const [k, v] of Object.entries(s.bySubject || {})) bySubject[k] = (bySubject[k] || 0) + (v as number);
  const sum = (sel: (s: any) => number) => list.reduce((n, s) => n + sel(s), 0);
  return {
    totalApplicants: sum(s => s.totalApplicants),
    shortlisted: sum(s => s.shortlisted),
    selected: sum(s => s.selected),
    hired: sum(s => s.hired),
    joined: sum(s => s.joined),
    bySubject,
    interviews: {
      total: sum(s => s.interviews.total),
      attended: sum(s => s.interviews.attended),
      absent: sum(s => s.interviews.absent),
      upcoming: sum(s => s.interviews.upcoming),
    },
  };
}

function normaliseKey(k: string) { return k.toLowerCase().replace(/[^a-z0-9]/g, ""); }
function pick(row: any, ...candidates: string[]) {
  for (const c of candidates) {
    const hit = Object.keys(row).find(k => normaliseKey(k) === normaliseKey(c));
    if (hit && row[hit] !== undefined && row[hit] !== null && String(row[hit]).trim() !== "") return String(row[hit]).trim();
  }
  return "";
}
function fmtMoney(n: any) { return n === null || n === undefined || n === "" ? "—" : `₹${Number(n).toLocaleString("en-IN")}`; }
function fmtDate(d: any) { return d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"; }

// Shared across Applications / Hiring Process / Induction — uploaded once at application
// stage, shown wherever a candidate's name appears through the rest of hiring. Passing
// onChange (Applications table only) makes it clickable to upload/replace the photo
// right there, instead of needing to open Edit.
function Avatar({ src, name, onChange }: { src?: string; name?: string; onChange?: (dataUri: string) => void }) {
  const img = src
    ? <img src={src} alt={name || ""} className="w-6 h-6 rounded-full object-cover border border-gray-200 inline-block align-middle mr-1.5" />
    : (
      <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-500 text-[10px] font-bold inline-flex items-center justify-center align-middle mr-1.5">
        {(name || "?").trim().charAt(0).toUpperCase()}
      </span>
    );
  if (!onChange) return img;
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => onChange(ev.target?.result as string);
    reader.readAsDataURL(file);
  };
  return (
    <label className="inline-block align-middle cursor-pointer" title="Click to upload/change photo" onClick={e => e.stopPropagation()}>
      {img}
      <input type="file" accept="image/*" className="hidden" onChange={handleFile} />
    </label>
  );
}

const STAGE_LABELS: Record<string, string> = {
  applied: "Applied", shortlisted: "Shortlisted", interview_scheduled: "Interview Scheduled",
  interviewed: "Interviewed", selected: "Selected", rejected: "Rejected", hired: "Hired",
};
const STAGE_COLORS: Record<string, string> = {
  applied: "bg-gray-100 text-gray-600", shortlisted: "bg-blue-100 text-blue-700",
  interview_scheduled: "bg-yellow-100 text-yellow-700", interviewed: "bg-purple-100 text-purple-700",
  selected: "bg-green-100 text-green-700", rejected: "bg-red-100 text-red-700", hired: "bg-emerald-100 text-emerald-700",
};

type HiringSubTab = "dashboard" | "applications" | "process" | "induction";

export default function HRPage() {
  const [hiringSubTab, setHiringSubTab] = useState<HiringSubTab>("dashboard");

  const SUB_TABS: { id: HiringSubTab; label: string }[] = [
    { id: "dashboard", label: "Dashboard" },
    { id: "applications", label: "Applications" },
    { id: "process", label: "Hiring Process" },
    { id: "induction", label: "Induction" },
  ];

  return (
    <div className="p-3 sm:p-6">
      <div className="mb-4">
        <h1 className="text-xl font-bold text-gray-800">HR — Hiring</h1>
        <p className="text-sm text-gray-500">Applications → Hiring Process (Shortlist → Schedule → Interview → Score → Select) → Induction</p>
      </div>

      <div className="flex gap-1 mb-4 border-b border-gray-200 overflow-x-auto">
        {SUB_TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setHiringSubTab(t.id)}
            className={`px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-all ${
              hiringSubTab === t.id ? "border-indigo-600 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {hiringSubTab === "dashboard" && <DashboardTab />}
      {hiringSubTab === "applications" && <ApplicationsTab />}
      {hiringSubTab === "process" && <HiringProcessTab />}
      {hiringSubTab === "induction" && <InductionAdminTab />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// DASHBOARD
// ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, color, onClick }: { label: string; value: number; color: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-xl shadow border border-gray-200 p-4 text-center ${onClick ? "cursor-pointer hover:shadow-md hover:border-indigo-300 transition" : ""}`}
      title={onClick ? "Click to see who they are" : undefined}
    >
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-gray-500 mt-1">{label}</div>
    </div>
  );
}

function BreakdownCard({ title, data, onSelect }: { title: string; data: Record<string, number>; onSelect?: (key: string) => void }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = entries.length ? Math.max(...entries.map(e => e[1])) : 1;
  return (
    <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
      <h3 className="text-sm font-bold text-gray-700 mb-3">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-gray-400">No data yet</p>
      ) : (
        <div className="space-y-2">
          {entries.map(([key, count]) => (
            <button
              key={key}
              onClick={() => onSelect?.(key)}
              disabled={!onSelect}
              className={`w-full flex items-center gap-2 text-xs text-left ${onSelect ? "hover:bg-gray-50 rounded cursor-pointer" : "cursor-default"}`}
              title={onSelect ? "Click to see who they are" : undefined}
            >
              <span className="w-28 shrink-0 truncate text-gray-600" title={key}>{key}</span>
              <div className="flex-1 bg-gray-100 rounded-full h-3 overflow-hidden">
                <div className="bg-indigo-500 h-3 rounded-full" style={{ width: `${(count / max) * 100}%` }} />
              </div>
              <span className="w-6 text-right font-semibold text-gray-700">{count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Shows the actual people/interviews behind a clicked stat, breakdown row, or matrix cell
function DrillModal({ drill, batches, onClose, onAnyChange }: { drill: { title: string; kind: "applicants" | "interviews"; rows: any[] }; batches: any[]; onClose: () => void; onAnyChange: () => void }) {
  // Clicking any row here opens that one candidate's full record — editable, right
  // in the dashboard — instead of just a flat read-only line in this list.
  const [selected, setSelected] = useState<{ applicant: any; interview?: any } | null>(null);
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-700">{drill.title} ({drill.rows.length})</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {drill.rows.length === 0 ? (
            <p className="p-6 text-center text-xs text-gray-400">No one here yet</p>
          ) : drill.kind === "applicants" ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                  <th className="px-3 py-2 text-left">Name</th>
                  <th className="px-3 py-2 text-left">Branch</th>
                  <th className="px-3 py-2 text-left">Subject</th>
                  <th className="px-3 py-2 text-left">School Stage</th>
                  <th className="px-3 py-2 text-left">Grade</th>
                  <th className="px-3 py-2 text-left">Contact</th>
                  <th className="px-3 py-2 text-center">Pipeline</th>
                </tr>
              </thead>
              <tbody>
                {drill.rows.map((a: any) => (
                  <tr key={a.id} className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => setSelected({ applicant: a })} title="Click to see full details">
                    <td className="px-3 py-2 font-medium text-gray-800"><Avatar src={a.photo} name={a.name} />{a.name || "—"}</td>
                    <td className="px-3 py-2">{a.branch || "—"}</td>
                    <td className="px-3 py-2">{a.subject_applied_for || "—"}</td>
                    <td className="px-3 py-2">{(a.school_stage && a.school_stage.length) ? a.school_stage.join(", ") : "—"}</td>
                    <td className="px-3 py-2">{(a.grade && a.grade.length) ? a.grade.join(", ") : "—"}</td>
                    <td className="px-3 py-2">{a.contact_no || a.email || "—"}</td>
                    <td className="px-3 py-2 text-center">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${STAGE_COLORS[a.stage] || "bg-gray-100 text-gray-500"}`}>
                        {STAGE_LABELS[a.stage] || a.stage}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                  <th className="px-3 py-2 text-left">Candidate</th>
                  <th className="px-3 py-2 text-center">Written</th>
                  <th className="px-3 py-2 text-center">Oral</th>
                  <th className="px-3 py-2 text-center">Demo</th>
                  <th className="px-3 py-2 text-center">Result</th>
                </tr>
              </thead>
              <tbody>
                {drill.rows.map((i: any) => {
                  const roundCell = (round: "written" | "oral" | "demo") => {
                    const date = i[`${round}_date`];
                    const attended = i[`${round}_attended`];
                    if (!date) return <span className="text-gray-300">—</span>;
                    return <span>{fmtDate(date)} {attended === true ? "✅" : attended === false ? "❌" : ""}</span>;
                  };
                  return (
                    <tr key={i.id} className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => i.applicant && setSelected({ applicant: { ...i.applicant, _apiBase: i._apiBase }, interview: i })} title={i.applicant ? "Click to see full details" : undefined}>
                      <td className="px-3 py-2 font-medium text-gray-800">{i.applicant?.name || "—"}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">{roundCell("written")}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">{roundCell("oral")}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">{roundCell("demo")}</td>
                      <td className="px-3 py-2 text-center">{i.result || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {selected && (
        <CandidateEditModal
          applicant={selected.applicant}
          batches={batches.filter(b => !b._apiBase || !selected.applicant._apiBase || b._apiBase === selected.applicant._apiBase)}
          interview={selected.interview}
          apiBase={selected.applicant._apiBase}
          onClose={() => setSelected(null)}
          onSaved={() => { setSelected(null); onAnyChange(); }}
        />
      )}
    </div>
  );
}

// The one shared "focused candidate" view — every applicant field, from application
// through joining, editable in one place. Used from the Dashboard drill-down,
// Applications, and Hiring Process alike so there's a single edit surface instead of
// three different partial ones. Opens as a modal, so everyone else on screen is
// hidden behind it rather than cluttering the view.
function CandidateEditModal({ applicant, batches, interview, apiBase, onClose, onSaved }: {
  applicant: any; batches: any[]; interview?: any; apiBase?: string; onClose: () => void; onSaved: (updated: any) => void;
}) {
  // Defaults to the logged-in branch's API — but when this candidate came from a
  // combined/other-branch dashboard view, it carries its own origin branch instead,
  // so edits always land on the database the candidate actually lives in.
  const base = apiBase || applicant._apiBase || API;
  const [form, setForm] = useState<any>({ ...applicant, school_stage: applicant.school_stage || [], grade: applicant.grade || [] });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const save = async () => {
    setSaving(true); setErr("");
    const payload = {
      name: form.name, email: form.email, contact_no: form.contact_no, address: form.address, locality: form.locality,
      qualification: form.qualification, experience_years: form.experience_years === "" ? null : form.experience_years,
      experience_detail: form.experience_detail, skills: form.skills,
      guardian_name: form.guardian_name, religion: form.religion, caste: form.caste,
      previous_salary: form.previous_salary === "" ? null : form.previous_salary,
      expected_salary: form.expected_salary === "" ? null : form.expected_salary,
      subject_applied_for: form.subject_applied_for, school_stage: form.school_stage, grade: form.grade,
      branch: form.branch, batch_id: form.batch_id || null, source_portal: form.source_portal, photo: form.photo,
      background_verified: !!form.background_verified, background_verified_notes: form.background_verified_notes,
      salary_slip_verified: !!form.salary_slip_verified, salary_slip_verified_notes: form.salary_slip_verified_notes,
      previous_employer_verified: !!form.previous_employer_verified, previous_employer_verified_notes: form.previous_employer_verified_notes,
      induction_override: form.induction_override === undefined ? null : form.induction_override,
      joined: !!form.joined, joining_date: form.joining_date || null,
    };
    try {
      const r = await axios.patch(`${base}/hr/applicants/${applicant.id}`, payload);
      onSaved({ ...applicant, ...payload, ...r.data });
    } catch { setErr("❌ Error saving changes"); setSaving(false); return; }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-700">{form.name || "Candidate"}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          <section>
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-2">Application Details</h4>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["name", "Name"], ["email", "Email"], ["contact_no", "Contact No"], ["locality", "Locality"],
                ["qualification", "Qualification"], ["experience_years", "Experience (years)"],
                ["subject_applied_for", "Subject Applying For"], ["skills", "Skills"],
                ["guardian_name", "Father/Husband Name"], ["religion", "Religion"], ["caste", "Caste"],
                ["previous_salary", "Previous Salary"], ["expected_salary", "Expected Salary"], ["source_portal", "Source Portal"],
              ] as const).map(([key, label]) => (
                <div key={key}>
                  <label className="text-xs text-gray-500 block mb-1">{label}</label>
                  <input value={form[key] ?? ""} onChange={e => set(key, e.target.value)}
                    className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
                </div>
              ))}
              <div className="col-span-2">
                <label className="text-xs text-gray-500 block mb-1">Address</label>
                <input value={form.address ?? ""} onChange={e => set("address", e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
              </div>
              <div className="col-span-2">
                <label className="text-xs text-gray-500 block mb-1">Experience Detail</label>
                <textarea value={form.experience_detail ?? ""} onChange={e => set("experience_detail", e.target.value)} rows={2}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Branch</label>
                <select value={form.branch || ""} onChange={e => set("branch", e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  <option value="">— Select —</option>
                  <option value="Nanjangudu">Nanjangudu</option>
                  <option value="KR Nagar">KR Nagar</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Batch</label>
                <select value={form.batch_id || ""} onChange={e => set("batch_id", e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  <option value="">— Unassigned —</option>
                  {batches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Photo</label>
                <div className="flex items-center gap-2">
                  {form.photo && <img src={form.photo} alt="" className="w-8 h-8 rounded-full object-cover border border-gray-200" />}
                  <input type="file" accept="image/*" onChange={e => {
                    const file = e.target.files?.[0]; if (!file) return;
                    const reader = new FileReader();
                    reader.onload = ev => set("photo", ev.target?.result as string);
                    reader.readAsDataURL(file);
                  }} className="text-xs" />
                </div>
              </div>
              <div className="col-span-2">
                <label className="text-xs text-gray-500 block mb-1">Stage(s) Applying For</label>
                <div className="flex flex-wrap gap-2 border border-gray-300 rounded px-2 py-1.5">
                  {SCHOOL_STAGES.map(s => (
                    <label key={s} className="flex items-center gap-1 text-xs text-gray-700">
                      <input type="checkbox" checked={(form.school_stage || []).includes(s)}
                        onChange={e => set("school_stage", e.target.checked ? [...(form.school_stage || []), s] : (form.school_stage || []).filter((x: string) => x !== s))}
                        className="w-3.5 h-3.5 accent-indigo-600" />
                      {s}
                    </label>
                  ))}
                </div>
              </div>
              <div className="col-span-2">
                <label className="text-xs text-gray-500 block mb-1">Grade(s) Applying For</label>
                <div className="flex flex-wrap gap-2 border border-gray-300 rounded px-2 py-1.5">
                  {GRADES.map(g => (
                    <label key={g} className="flex items-center gap-1 text-xs text-gray-700">
                      <input type="checkbox" checked={(form.grade || []).includes(g)}
                        onChange={e => set("grade", e.target.checked ? [...(form.grade || []), g] : (form.grade || []).filter((x: string) => x !== g))}
                        className="w-3.5 h-3.5 accent-indigo-600" />
                      {g}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="border-t border-gray-100 pt-3">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-2">Verification</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                ["background_verified", "background_verified_notes", "Background Verification"],
                ["salary_slip_verified", "salary_slip_verified_notes", "Salary Slip Verification"],
                ["previous_employer_verified", "previous_employer_verified_notes", "Previous Employer Verification"],
              ] as const).map(([checkField, notesField, label]) => (
                <div key={checkField} className="bg-gray-50 border border-gray-200 rounded p-2">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 mb-1">
                    <input type="checkbox" checked={!!form[checkField]} onChange={e => set(checkField, e.target.checked)}
                      className="w-3.5 h-3.5 accent-indigo-600" />
                    {label}
                  </label>
                  <input value={form[notesField] || ""} onChange={e => set(notesField, e.target.value)} placeholder="Comment…"
                    className="border border-gray-300 rounded px-1.5 py-1 text-xs w-full" />
                </div>
              ))}
            </div>
          </section>

          <section className="border-t border-gray-100 pt-3">
            <h4 className="text-xs font-bold text-gray-500 uppercase mb-2">Induction &amp; Joining</h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Induction Completion</label>
                <select value={form.induction_override === null || form.induction_override === undefined ? "" : String(form.induction_override)}
                  onChange={e => set("induction_override", e.target.value === "" ? null : e.target.value === "true")}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  <option value="">Auto (by video progress)</option>
                  <option value="true">Mark Complete</option>
                  <option value="false">Mark Incomplete</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Joining Date</label>
                <input type="date" value={form.joining_date ? String(form.joining_date).slice(0, 10) : ""} onChange={e => set("joining_date", e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
              </div>
              <div className="col-span-2">
                <label className="flex items-center gap-2 text-xs text-gray-700">
                  <input type="checkbox" checked={!!form.joined} onChange={e => set("joined", e.target.checked)} className="w-4 h-4 accent-indigo-600" />
                  Candidate has joined
                </label>
              </div>
            </div>
          </section>

          {interview && (
            <section className="border-t border-gray-100 pt-3">
              <h4 className="text-xs font-bold text-gray-500 uppercase mb-2">Hiring Progress (view here — edit rounds in Hiring Process tab)</h4>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {(["written", "oral", "demo"] as const).map(round => (
                  <div key={round} className="bg-gray-50 border border-gray-200 rounded p-2">
                    <p className="font-semibold text-gray-600 capitalize mb-1">{round}</p>
                    <p className="text-gray-500">Date: {interview[`${round}_date`] ? fmtDate(interview[`${round}_date`]) : "—"}</p>
                    <p className="text-gray-500">Attended: {interview[`${round}_attended`] === true ? "Yes" : interview[`${round}_attended`] === false ? "No" : "—"}</p>
                    <p className="text-gray-500">Marks: {interview[`${round}_marks`] ?? "—"}/{interview[`${round}_max`] ?? "—"}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">Result: {interview.result || "—"}</p>
            </section>
          )}

          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-200">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-gray-600 hover:text-gray-800">Cancel</button>
          <button onClick={save} disabled={saving} className="px-4 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DashboardTab() {
  const [summary, setSummary] = useState<any>(null);
  const [allApplicants, setAllApplicants] = useState<any[]>([]);
  const [allInterviews, setAllInterviews] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [batchFilter, setBatchFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [drill, setDrill] = useState<{ title: string; kind: "applicants" | "interviews"; rows: any[] } | null>(null);

  // Which branch(es) to show — defaults to whichever branch you're logged into.
  // "both" fetches from both branch backends in parallel and merges the results.
  const [branchView, setBranchView] = useState<string>(() => {
    const cur = localStorage.getItem("cbas_school_id");
    return BRANCH_APIS.some(b => b.id === cur) ? (cur as string) : BRANCH_APIS[0].id;
  });
  const basesFor = (view: string) => view === "both" ? BRANCH_APIS.map(b => b.api) : [BRANCH_APIS.find(b => b.id === view)?.api || API];

  const load = async () => {
    setLoading(true);
    try {
      const bases = basesFor(branchView);
      const perBranch = await Promise.all(bases.map(base => Promise.all([
        axios.get(`${base}/hr/dashboard/summary`, { params: { batch_id: batchFilter || undefined } }),
        axios.get(`${base}/hr/applicants`),
        axios.get(`${base}/hr/interviews`),
        axios.get(`${base}/hr/batches`),
      ])));
      const branchName = (base: string) => BRANCH_APIS.find(b => b.api === base)?.location || base;
      setSummary(mergeSummaries(perBranch.map(([s]) => s.data)));
      setAllApplicants(perBranch.flatMap(([, a], idx) => (a.data || []).map((x: any) => ({ ...x, _apiBase: bases[idx] }))));
      setAllInterviews(perBranch.flatMap(([, , i], idx) => (i.data || []).map((x: any) => ({ ...x, _apiBase: bases[idx] }))));
      setBatches(perBranch.flatMap(([, , , b], idx) => (b.data || []).map((x: any) => ({
        ...x, _apiBase: bases[idx],
        name: bases.length > 1 ? `${x.name} (${branchName(bases[idx])})` : x.name,
      }))));
    } catch { setSummary(null); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [batchFilter, branchView]);
  // A batch picked under one branch view won't exist under another — clear it on switch.
  useEffect(() => { setBatchFilter(""); }, [branchView]);

  // The matrix + drill-downs below use the raw lists — scope them to the selected batch too
  const applicants = batchFilter ? allApplicants.filter(a => a.batch_id === batchFilter) : allApplicants;
  const applicantIds = new Set(applicants.map(a => a.id));
  const interviews = batchFilter ? allInterviews.filter(i => applicantIds.has(i.applicant_id)) : allInterviews;

  if (loading) return <div className="p-8 text-center text-gray-400 text-sm">Loading…</div>;
  if (!summary) return <div className="p-8 text-center text-gray-400 text-sm">Couldn't load dashboard data</div>;

  const showApplicants = (title: string, rows: any[]) => setDrill({ title, kind: "applicants", rows });
  const showInterviews = (title: string, rows: any[]) => setDrill({ title, kind: "interviews", rows });

  // Stage x Subject matrix — a candidate covering multiple stages is counted once per stage they cover
  const matrix: Record<string, Record<string, { applied: any[]; selected: any[] }>> = {};
  const stageSet = new Set<string>(SCHOOL_STAGES);
  const subjectSet = new Set<string>();
  for (const a of applicants) {
    const subj = a.subject_applied_for || "Unspecified";
    subjectSet.add(subj);
    const aStages: string[] = (a.school_stage && a.school_stage.length) ? a.school_stage : ["Unspecified"];
    for (const s of aStages) {
      stageSet.add(s);
      if (!matrix[s]) matrix[s] = {};
      if (!matrix[s][subj]) matrix[s][subj] = { applied: [], selected: [] };
      matrix[s][subj].applied.push(a);
      if (a.stage === "selected" || a.stage === "hired") matrix[s][subj].selected.push(a);
    }
  }
  const stageOrderPref = [...SCHOOL_STAGES, "Unspecified"];
  const matrixStages = stageOrderPref.filter(s => stageSet.has(s)).concat(Array.from(stageSet).filter(s => !stageOrderPref.includes(s)));
  const matrixSubjects = Array.from(subjectSet).sort((a, b) => a === "Unspecified" ? 1 : b === "Unspecified" ? -1 : a.localeCompare(b));

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow border border-gray-200 p-3 flex items-center gap-3 flex-wrap">
        <label className="text-xs text-gray-500">Branch</label>
        <select value={branchView} onChange={e => setBranchView(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
          {BRANCH_APIS.map(b => <option key={b.id} value={b.id}>{b.location}</option>)}
          <option value="both">Both</option>
        </select>
        <label className="text-xs text-gray-500">Batch</label>
        <select value={batchFilter} onChange={e => setBatchFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
          <option value="">All Batches</option>
          {batches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        {batchFilter && <span className="text-xs text-gray-400">Showing {applicants.length} candidate(s) in this batch</span>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatCard label="Total Applicants" value={summary.totalApplicants} color="text-gray-800" onClick={() => showApplicants("All Applicants", applicants)} />
        <StatCard label="Shortlisted" value={summary.shortlisted} color="text-blue-600" onClick={() => showApplicants("Shortlisted", applicants.filter(a => a.is_shortlisted))} />
        <StatCard label="Interviewed" value={summary.interviews.attended} color="text-purple-600" onClick={() => showInterviews("Interviewed (completed Written, Oral & Demo)", interviews.filter(i => i.demo_attended === true))} />
        <StatCard label="Selected" value={summary.selected} color="text-green-600" onClick={() => showApplicants("Selected", applicants.filter(a => a.stage === "selected"))} />
        <StatCard label="Joined" value={summary.joined} color="text-teal-600" onClick={() => showApplicants("Joined", applicants.filter(a => a.joined))} />
        <StatCard label="Hired" value={summary.hired} color="text-emerald-600" onClick={() => showApplicants("Hired", applicants.filter(a => a.stage === "hired"))} />
      </div>

      <div className="grid grid-cols-1 gap-4">
        <BreakdownCard title="By Subject Applied For" data={summary.bySubject} onSelect={key => showApplicants(`Subject: ${key}`, applicants.filter(a => (a.subject_applied_for || "Unspecified") === key))} />
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 overflow-x-auto">
        <h3 className="text-sm font-bold text-gray-700 mb-1">Stage × Subject Breakdown</h3>
        <p className="text-[11px] text-gray-400 mb-3">Each cell: applied, with selected/hired in green. Click a number to see who they are.</p>
        {matrixSubjects.length === 0 ? (
          <p className="text-xs text-gray-400">No data yet</p>
        ) : (
          <table className="text-xs border-collapse w-full">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left border-b border-gray-200 text-gray-600">Stage</th>
                {matrixSubjects.map(subj => (
                  <th key={subj} className="px-3 py-2 text-center border-b border-gray-200 text-gray-600 whitespace-nowrap">{subj}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrixStages.map(s => (
                <tr key={s} className="border-b border-gray-100">
                  <td className="px-3 py-2 font-medium text-gray-700 whitespace-nowrap">{s}</td>
                  {matrixSubjects.map(subj => {
                    const cell = matrix[s]?.[subj] || { applied: [], selected: [] };
                    return (
                      <td key={subj} className="px-3 py-2 text-center whitespace-nowrap">
                        {cell.applied.length === 0 ? (
                          <span className="text-gray-300">—</span>
                        ) : (
                          <>
                            <button onClick={() => showApplicants(`${s} — ${subj}`, cell.applied)} className="text-gray-700 hover:text-indigo-600 hover:underline font-medium">
                              {cell.applied.length}
                            </button>
                            {cell.selected.length > 0 && (
                              <button onClick={() => showApplicants(`${s} — ${subj} (Selected/Hired)`, cell.selected)} className="text-green-600 hover:underline ml-1 text-[11px]">
                                ({cell.selected.length})
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
        <h3 className="text-sm font-bold text-gray-700 mb-3">Interviews</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Scheduled" value={summary.interviews.total} color="text-gray-800" onClick={() => showInterviews("Total Scheduled Interviews", interviews)} />
          <StatCard label="Attended" value={summary.interviews.attended} color="text-green-600" onClick={() => showInterviews("Attended (completed all 3 rounds)", interviews.filter(i => i.demo_attended === true))} />
          <StatCard label="Absent" value={summary.interviews.absent} color="text-red-500" onClick={() => showInterviews("Absent (at some round)", interviews.filter(i => i.written_attended === false || i.oral_attended === false || i.demo_attended === false))} />
          <StatCard label="Upcoming / Not Marked" value={summary.interviews.upcoming} color="text-yellow-600" onClick={() => showInterviews("Upcoming / Not Marked", interviews.filter(i => i.demo_attended !== true && i.written_attended !== false && i.oral_attended !== false && i.demo_attended !== false))} />
        </div>
      </div>

      {drill && <DrillModal drill={drill} batches={batches} onClose={() => setDrill(null)} onAnyChange={load} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// APPLICATIONS
// ─────────────────────────────────────────────────────────────────
const SCHOOL_STAGES = ["Foundation", "Preparatory", "Middle", "Secondary"];
// Same canonical grade sequence used elsewhere in the app (grade-prior-marks, grade-subjects) —
// finer-grained than school_stage, e.g. "Grade 3" within Preparatory.
const GRADES = [
  "Nursery", "Pre-KG", "LKG", "UKG",
  "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5",
  "Grade 6", "Grade 7", "Grade 8", "Grade 9", "Grade 10",
];
const EMPTY_FORM = {
  name: "", email: "", contact_no: "", address: "", locality: "",
  qualification: "", experience_years: "", experience_detail: "", skills: "",
  guardian_name: "", religion: "", caste: "",
  previous_salary: "", expected_salary: "", subject_applied_for: "", school_stage: [] as string[], grade: [] as string[], branch: "", source_portal: "",
};

function ApplicationsTab() {
  const [applicants, setApplicants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [uploadBranch, setUploadBranch] = useState("Nanjangudu");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<any>(EMPTY_FORM);
  const [resumeFile, setResumeFile] = useState<string>("");
  const [resumeFileName, setResumeFileName] = useState("");
  const [photoFile, setPhotoFile] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  // While one candidate's row is expanded, everyone else collapses out of view
  // instead of staying listed — keeps the screen focused on just that candidate.
  const [showAllWhileExpanded, setShowAllWhileExpanded] = useState(false);
  useEffect(() => { setShowAllWhileExpanded(false); }, [expanded]);
  const fileRef = useRef<HTMLInputElement>(null);
  const xlsxRef = useRef<HTMLInputElement>(null);
  const resumesRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [uploadingResumes, setUploadingResumes] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewingResume, setViewingResume] = useState<{ name: string; url: string } | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [showBatchModal, setShowBatchModal] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/hr/applicants`, { params: { search: search || undefined, stage: stageFilter || undefined, branch: branchFilter || undefined } });
      setApplicants(r.data || []);
    } catch { setApplicants([]); }
    setLoading(false);
  };
  const loadBatches = () => axios.get(`${API}/hr/batches`).then(r => setBatches(r.data || [])).catch(() => {});
  useEffect(() => { loadBatches(); }, []);
  const batchName = (id: string) => batches.find(b => b.id === id)?.name || "";

  const setApplicantBatch = async (a: any, batchId: string) => {
    setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, batch_id: batchId } : x));
    try {
      await axios.patch(`${API}/hr/applicants/${a.id}`, { batch_id: batchId || null });
    } catch {
      setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, batch_id: a.batch_id } : x));
      setMessage("❌ Error updating batch"); setTimeout(() => setMessage(""), 3000);
    }
  };
  const onBatchSelect = async (a: any, value: string) => {
    if (value !== "__new__") { setApplicantBatch(a, value); return; }
    const name = window.prompt('New batch name (e.g. "Batch 7")');
    if (!name) return;
    try {
      const r = await axios.post(`${API}/hr/batches`, { name });
      setBatches(prev => [...prev, r.data]);
      setApplicantBatch(a, r.data.id);
    } catch { setMessage("❌ Error creating batch"); setTimeout(() => setMessage(""), 3000); }
  };

  // Debounced so typing in the search box doesn't refetch (and flash the table) on every keystroke
  useEffect(() => {
    const t = setTimeout(() => load(), search ? 400 : 0);
    return () => clearTimeout(t);
  }, [search, stageFilter, branchFilter]);
  useEffect(() => { setSelected(new Set()); }, [search, stageFilter, branchFilter]);

  const toggleShortlist = async (a: any) => {
    const next = !a.is_shortlisted;
    setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, is_shortlisted: next, stage: next ? "shortlisted" : "applied" } : x));
    try {
      await axios.patch(`${API}/hr/applicants/${a.id}/shortlist`, { is_shortlisted: next });
    } catch {
      setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, is_shortlisted: a.is_shortlisted, stage: a.stage } : x));
      setMessage("❌ Error updating shortlist"); setTimeout(() => setMessage(""), 3000);
    }
  };

  const setApplicantField = (a: any, field: string, value: any) => {
    setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, [field]: value } : x));
  };
  const saveApplicantField = async (a: any, field: string, value: any) => {
    try { await axios.patch(`${API}/hr/applicants/${a.id}`, { [field]: value }); }
    catch { setMessage("❌ Error saving"); setTimeout(() => setMessage(""), 3000); }
  };
  const toggleVerification = async (a: any, field: string) => {
    const next = !a[field];
    setApplicantField(a, field, next);
    try { await axios.patch(`${API}/hr/applicants/${a.id}`, { [field]: next }); }
    catch {
      setApplicantField(a, field, a[field]);
      setMessage("❌ Error saving verification"); setTimeout(() => setMessage(""), 3000);
    }
  };

  const deleteApplicant = async (a: any) => {
    if (!confirm(`Delete ${a.name || "this applicant"}? This can't be undone.`)) return;
    try {
      await axios.delete(`${API}/hr/applicants/${a.id}`);
      setApplicants(prev => prev.filter(x => x.id !== a.id));
      setMessage("✅ Applicant deleted");
    } catch { setMessage("❌ Error deleting applicant"); }
    setTimeout(() => setMessage(""), 3000);
  };

  // Opens the full edit view for this candidate — every field, application through
  // joining — not just subject/stage. Shared with Hiring Process and the Dashboard.
  const openEdit = (a: any) => setEditing(a);

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected(prev => prev.size === applicants.length ? new Set() : new Set(applicants.map(a => a.id)));
  };

  const uploadPhoto = async (a: any, dataUri: string) => {
    setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, photo: dataUri } : x));
    try {
      await axios.patch(`${API}/hr/applicants/${a.id}`, { photo: dataUri });
    } catch {
      setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, photo: a.photo } : x));
      setMessage("❌ Error uploading photo"); setTimeout(() => setMessage(""), 3000);
    }
  };

  const [bulkBatchId, setBulkBatchId] = useState("");
  const assignSelectedToBatch = async () => {
    if (!bulkBatchId || selected.size === 0) return;
    const ids = Array.from(selected);
    try {
      await Promise.all(ids.map(id => axios.patch(`${API}/hr/applicants/${id}`, { batch_id: bulkBatchId })));
      setApplicants(prev => prev.map(x => selected.has(x.id) ? { ...x, batch_id: bulkBatchId } : x));
      setMessage(`✅ Assigned ${ids.length} candidate(s) to ${batchName(bulkBatchId)}`);
      setSelected(new Set());
      setBulkBatchId("");
    } catch { setMessage("❌ Error assigning batch"); }
    setTimeout(() => setMessage(""), 3000);
  };

  const deleteSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`Delete ${selected.size} selected applicant(s)? This can't be undone.`)) return;
    const ids = Array.from(selected);
    try {
      await axios.post(`${API}/hr/applicants/bulk-delete`, { ids });
      setApplicants(prev => prev.filter(x => !selected.has(x.id)));
      setMessage(`✅ Deleted ${ids.length} applicant(s)`);
      setSelected(new Set());
    } catch { setMessage("❌ Error deleting applicants"); }
    setTimeout(() => setMessage(""), 3000);
  };

  const handleResumeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setResumeFileName(file.name);
    const reader = new FileReader();
    reader.onload = ev => setResumeFile(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => setPhotoFile(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const saveNew = async () => {
    if (!form.name) { setMessage("❌ Name is required"); return; }
    setSaving(true);
    try {
      await axios.post(`${API}/hr/applicants`, { ...form, resume_file: resumeFile || undefined, photo: photoFile || undefined });
      setMessage("✅ Applicant added");
      setForm(EMPTY_FORM); setResumeFile(""); setResumeFileName(""); setPhotoFile(""); setShowAdd(false);
      load();
    } catch { setMessage("❌ Error saving applicant"); }
    setSaving(false);
    setTimeout(() => setMessage(""), 3000);
  };

  const handleExcelImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      const wb = XLSX.read(ev.target?.result, { type: "binary" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });
      const parsed = rows.map(row => ({
        name: pick(row, "Name", "Candidate Name"),
        email: pick(row, "Email", "Email ID"),
        contact_no: pick(row, "Contact", "Phone", "Mobile", "Contact No"),
        address: pick(row, "Address"),
        locality: pick(row, "Locality", "Area", "Where they stay", "Location"),
        qualification: pick(row, "Qualification", "Education"),
        experience_years: pick(row, "Experience", "Experience (Years)", "Years of Experience") || undefined,
        experience_detail: pick(row, "Experience Detail"),
        skills: pick(row, "Skills", "Skill Set", "Key Skills"),
        guardian_name: pick(row, "Father Name", "Husband Name", "Father/Husband Name", "Guardian"),
        religion: pick(row, "Religion"),
        caste: pick(row, "Caste"),
        previous_salary: pick(row, "Previous Salary", "Current Salary") || undefined,
        expected_salary: pick(row, "Expected Salary") || undefined,
        subject_applied_for: pick(row, "Subject", "Subject Applied For", "Applying For"),
        source_portal: pick(row, "Portal", "Source"),
      })).filter(r => r.name || r.email || r.contact_no);
      if (parsed.length === 0) { setMessage("❌ No usable rows found in that file"); setTimeout(() => setMessage(""), 3000); return; }
      setImporting(true);
      try {
        const r = await axios.post(`${API}/hr/applicants/bulk`, { rows: parsed });
        setMessage(`✅ Imported ${r.data?.saved ?? parsed.length} applicants`);
        load();
      } catch { setMessage("❌ Error importing file"); }
      setImporting(false);
      setTimeout(() => setMessage(""), 4000);
      if (xlsxRef.current) xlsxRef.current.value = "";
    };
    reader.readAsBinaryString(file);
  };

  const handleResumesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingResumes(true);
    setMessage("");
    try {
      const formData = new FormData();
      Array.from(files).forEach(f => formData.append("files", f));
      formData.append("branch", uploadBranch);
      const r = await axios.post(`${API}/hr/applicants/upload-resumes`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const failed = (r.data?.results || []).filter((x: any) => !x.created);
      setMessage(
        `✅ Parsed ${r.data?.created ?? 0} of ${r.data?.total ?? files.length} resume(s)` +
        (failed.length ? ` — couldn't read: ${failed.map((f: any) => f.filename).join(", ")}` : "")
      );
      load();
    } catch {
      setMessage("❌ Error uploading resumes");
    }
    setUploadingResumes(false);
    setTimeout(() => setMessage(""), 6000);
    if (resumesRef.current) resumesRef.current.value = "";
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, subject, locality..."
          className="border border-gray-300 rounded px-3 py-1.5 text-sm flex-1 min-w-[200px]" />
        <select value={stageFilter} onChange={e => setStageFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
          <option value="">All stages</option>
          {Object.entries(STAGE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={branchFilter} onChange={e => setBranchFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
          <option value="">All branches</option>
          <option value="Nanjangudu">Nanjangudu</option>
          <option value="KR Nagar">KR Nagar</option>
        </select>
        <select value={uploadBranch} onChange={e => setUploadBranch(e.target.value)} title="Branch these uploaded resumes belong to"
          className="border border-indigo-300 rounded px-2 py-1.5 text-sm bg-indigo-50">
          <option value="Nanjangudu">Upload as: Nanjangudu</option>
          <option value="KR Nagar">Upload as: KR Nagar</option>
        </select>
        <button onClick={() => resumesRef.current?.click()} disabled={uploadingResumes} className="px-3 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
          {uploadingResumes ? "Reading resumes..." : "📄 Upload Resumes (PDF/Word)"}
        </button>
        <input ref={resumesRef} type="file" accept=".pdf,.docx" multiple onChange={handleResumesUpload} className="hidden" />
        <button onClick={() => setShowAdd(s => !s)} className="px-3 py-1.5 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 font-medium">
          {showAdd ? "Cancel" : "+ Add Manually"}
        </button>
        <button onClick={() => xlsxRef.current?.click()} disabled={importing} className="px-3 py-1.5 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 font-medium">
          {importing ? "Importing..." : "⬆ Import Excel"}
        </button>
        <input ref={xlsxRef} type="file" accept=".xlsx,.xls" onChange={handleExcelImport} className="hidden" />
        <button onClick={() => setShowBatchModal(true)} className="px-3 py-1.5 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 font-medium">
          ⚙ Manage Batches
        </button>
      </div>
      <p className="text-xs text-gray-400 -mt-2 mb-4">
        "Upload Resumes" is the normal way in — pick one or more PDF/Word resumes and each becomes its own applicant, auto-filled from the file.
        "Import Excel" is only for when you already have a spreadsheet of candidates typed out somewhere.
      </p>

      {selected.size > 0 && (
        <div className="flex items-center gap-2 mb-4 px-3 py-2 bg-red-50 border border-red-200 rounded-lg">
          <span className="text-xs text-red-700 font-medium">{selected.size} selected</span>
          <select value={bulkBatchId} onChange={e => setBulkBatchId(e.target.value)} className="border border-gray-300 rounded px-2 py-1 text-xs">
            <option value="">Assign to batch…</option>
            {batches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button onClick={assignSelectedToBatch} disabled={!bulkBatchId} className="px-3 py-1 bg-indigo-600 text-white text-xs rounded hover:bg-indigo-700 disabled:opacity-50 font-semibold">
            Assign Batch
          </button>
          <button onClick={deleteSelected} className="px-3 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700 font-semibold">
            🗑 Delete Selected
          </button>
          <button onClick={() => setSelected(new Set())} className="text-xs text-gray-500 underline">Clear selection</button>
        </div>
      )}

      {message && (
        <div className={`mb-4 px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
          {message}
        </div>
      )}

      {showAdd && (
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4 mb-4">
          <h3 className="text-sm font-bold text-gray-700 mb-3">New Applicant</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              ["name", "Name *"], ["email", "Email"], ["contact_no", "Contact No"],
              ["locality", "Locality / Where they stay"], ["qualification", "Qualification"], ["experience_years", "Experience (years)"],
              ["subject_applied_for", "Subject Applying For"], ["skills", "Skills"], ["guardian_name", "Father/Husband Name"], ["religion", "Religion"],
              ["caste", "Caste"], ["previous_salary", "Previous Salary"], ["expected_salary", "Expected Salary"],
              ["source_portal", "Source Portal"],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="text-xs text-gray-500 block mb-1">{label}</label>
                <input value={form[key]} onChange={e => setForm((f: any) => ({ ...f, [key]: e.target.value }))}
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
              </div>
            ))}
            <div>
              <label className="text-xs text-gray-500 block mb-1">Stage(s) Applying For</label>
              <div className="flex flex-wrap gap-2 border border-gray-300 rounded px-2 py-1.5">
                {SCHOOL_STAGES.map(s => (
                  <label key={s} className="flex items-center gap-1 text-xs text-gray-700">
                    <input type="checkbox" checked={(form.school_stage || []).includes(s)}
                      onChange={e => setForm((f: any) => ({
                        ...f,
                        school_stage: e.target.checked ? [...(f.school_stage || []), s] : (f.school_stage || []).filter((x: string) => x !== s),
                      }))}
                      className="w-3.5 h-3.5 accent-indigo-600" />
                    {s}
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-0.5">Select more than one if they cover grades spanning stages (e.g. grade 8 & 9).</p>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <label className="text-xs text-gray-500 block mb-1">Grade(s) Applying For</label>
              <div className="flex flex-wrap gap-2 border border-gray-300 rounded px-2 py-1.5">
                {GRADES.map(g => (
                  <label key={g} className="flex items-center gap-1 text-xs text-gray-700">
                    <input type="checkbox" checked={(form.grade || []).includes(g)}
                      onChange={e => setForm((f: any) => ({
                        ...f,
                        grade: e.target.checked ? [...(f.grade || []), g] : (f.grade || []).filter((x: string) => x !== g),
                      }))}
                      className="w-3.5 h-3.5 accent-indigo-600" />
                    {g}
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-0.5">More precise than Stage above — e.g. "Grade 3" within Preparatory.</p>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Branch Applying For *</label>
              <select value={form.branch || ""} onChange={e => setForm((f: any) => ({ ...f, branch: e.target.value }))}
                className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                <option value="">— Select —</option>
                <option value="Nanjangudu">Nanjangudu</option>
                <option value="KR Nagar">KR Nagar</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="text-xs text-gray-500 block mb-1">Address</label>
              <input value={form.address} onChange={e => setForm((f: any) => ({ ...f, address: e.target.value }))}
                className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Resume (optional)</label>
              <input ref={fileRef} type="file" accept=".pdf,.doc,.docx" onChange={handleResumeFile} className="text-xs" />
              {resumeFileName && <p className="text-xs text-gray-400 mt-1">{resumeFileName}</p>}
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Photo (optional — shown throughout hiring)</label>
              <div className="flex items-center gap-2">
                <input type="file" accept="image/*" onChange={handlePhotoFile} className="text-xs" />
                {photoFile && <img src={photoFile} alt="Preview" className="w-8 h-8 rounded-full object-cover border border-gray-200" />}
              </div>
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">Leave anything blank if it's not on the resume — nothing here is required except name.</p>
          <button onClick={saveNew} disabled={saving} className="mt-3 px-4 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
            {saving ? "Saving..." : "Save Applicant"}
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        {loading && applicants.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">Loading…</div>
        ) : applicants.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">No applicants yet</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                <th className="px-3 py-2 text-center">
                  <input type="checkbox" checked={applicants.length > 0 && selected.size === applicants.length} onChange={toggleSelectAll} className="w-4 h-4 accent-red-600" title="Select all" />
                </th>
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left">Branch</th>
                <th className="px-3 py-2 text-left">Subject</th>
                <th className="px-3 py-2 text-left">School Stage</th>
                <th className="px-3 py-2 text-left">Grade</th>
                <th className="px-3 py-2 text-left">Qualification</th>
                <th className="px-3 py-2 text-left">Experience</th>
                <th className="px-3 py-2 text-left">Locality</th>
                <th className="px-3 py-2 text-left">Contact</th>
                <th className="px-3 py-2 text-left">Batch</th>
                <th className="px-3 py-2 text-center">Stage</th>
                <th className="px-3 py-2 text-center">Shortlist</th>
                <th className="px-3 py-2 text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(expanded && !showAllWhileExpanded ? applicants.filter(x => x.id === expanded) : applicants).map(a => (
                <Fragment key={a.id}>
                  <tr className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-3 py-2 text-center">
                      <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggleSelect(a.id)} className="w-4 h-4 accent-red-600" />
                    </td>
                    <td className="px-3 py-2 font-medium text-gray-800 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}><Avatar src={a.photo} name={a.name} onChange={dataUri => uploadPhoto(a, dataUri)} />{a.name || "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.branch || "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.subject_applied_for || "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{(a.school_stage && a.school_stage.length) ? a.school_stage.join(", ") : "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{(a.grade && a.grade.length) ? a.grade.join(", ") : "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.qualification || "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.experience_years ? `${a.experience_years} yrs` : "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.locality || "—"}</td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>{a.contact_no || a.email || "—"}</td>
                    <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                      <select value={a.batch_id || ""} onChange={e => onBatchSelect(a, e.target.value)}
                        className="border border-gray-300 rounded px-1.5 py-1 text-xs">
                        <option value="">— None —</option>
                        {batches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                        <option value="__new__">+ New Batch…</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-center cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>
                      <span className={`px-2 py-0.5 rounded-full font-medium ${STAGE_COLORS[a.stage] || "bg-gray-100 text-gray-500"}`}>
                        {STAGE_LABELS[a.stage] || a.stage}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input type="checkbox" checked={!!a.is_shortlisted} onChange={() => toggleShortlist(a)} className="w-4 h-4 accent-indigo-600" title="Shortlist this candidate" />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button onClick={() => openEdit(a)} className="text-indigo-500 hover:text-indigo-700" title="Edit applicant">✏️</button>
                        <button onClick={() => deleteApplicant(a)} className="text-red-500 hover:text-red-700" title="Delete applicant">🗑</button>
                      </div>
                    </td>
                  </tr>
                  {expanded === a.id && (
                    <tr className="bg-indigo-50/40">
                      <td colSpan={14} className="px-4 py-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div><span className="text-gray-400">Email:</span> {a.email || "—"}</div>
                          <div><span className="text-gray-400">Address:</span> {a.address || "—"}</div>
                          <div className="col-span-2 sm:col-span-4"><span className="text-gray-400">Skills:</span> {a.skills || "—"}</div>
                          <div><span className="text-gray-400">Father/Husband:</span> {a.guardian_name || "—"}</div>
                          <div><span className="text-gray-400">Religion:</span> {a.religion || "—"}</div>
                          <div><span className="text-gray-400">Caste:</span> {a.caste || "—"}</div>
                          <div><span className="text-gray-400">Previous Salary:</span> {fmtMoney(a.previous_salary)}</div>
                          <div><span className="text-gray-400">Expected Salary:</span> {fmtMoney(a.expected_salary)}</div>
                          <div><span className="text-gray-400">Source:</span> {a.source_portal || "—"}</div>
                          <div><span className="text-gray-400">Applied:</span> {fmtDate(a.created_at)}</div>
                          {a.resume_file && (
                            <div>
                              <button onClick={() => setViewingResume({ name: a.name || "Resume", url: a.resume_file })} className="text-indigo-600 underline">
                                View Resume
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="border-t border-indigo-100 pt-2 mt-2">
                          <p className="text-[11px] font-semibold text-gray-500 mb-1">Verification</p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {([
                              ["background_verified", "background_verified_notes", "Background Verification"],
                              ["salary_slip_verified", "salary_slip_verified_notes", "Salary Slip Verification"],
                              ["previous_employer_verified", "previous_employer_verified_notes", "Previous Employer Verification"],
                            ] as const).map(([checkField, notesField, label]) => (
                              <div key={checkField} className="bg-white border border-gray-200 rounded p-2">
                                <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 mb-1">
                                  <input type="checkbox" checked={!!a[checkField]} onChange={() => toggleVerification(a, checkField)}
                                    className="w-3.5 h-3.5 accent-indigo-600" />
                                  {label}
                                </label>
                                <input
                                  value={a[notesField] || ""}
                                  onChange={e => setApplicantField(a, notesField, e.target.value)}
                                  onBlur={e => saveApplicantField(a, notesField, e.target.value)}
                                  placeholder="Comment…"
                                  className="border border-gray-300 rounded px-1.5 py-1 text-xs w-full"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {expanded && !showAllWhileExpanded && applicants.length > 1 && (
                <tr>
                  <td colSpan={14} className="px-3 py-2 text-center text-xs text-gray-400 bg-gray-50">
                    {applicants.length - 1} other candidate(s) hidden while you're focused on this one —{" "}
                    <button onClick={() => setShowAllWhileExpanded(true)} className="text-indigo-600 underline font-medium">Show all</button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {viewingResume && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setViewingResume(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-2 border-b border-gray-200">
              <h3 className="text-sm font-bold text-gray-700">{viewingResume.name}'s Resume</h3>
              <button onClick={() => setViewingResume(null)} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
            </div>
            {viewingResume.url.startsWith("data:application/pdf") ? (
              <iframe src={viewingResume.url} className="flex-1 w-full rounded-b-xl" title="Resume preview" />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-gray-500">
                <p>Word files can't be previewed in-browser — only PDF resumes support in-app viewing.</p>
                <a href={viewingResume.url} download={viewingResume.name} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-xs font-medium">
                  ⬇ Download instead
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {editing && (
        <CandidateEditModal
          applicant={editing}
          batches={batches}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setApplicants(prev => prev.map(x => x.id === updated.id ? { ...x, ...updated } : x));
            setEditing(null);
            setMessage("✅ Applicant updated");
            setTimeout(() => setMessage(""), 3000);
          }}
        />
      )}

      {showBatchModal && (
        <ManageBatchesModal onClose={() => setShowBatchModal(false)} onChange={loadBatches} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// HIRING PROCESS (merged: Shortlist -> Schedule -> Interview -> Score -> Select)
// ─────────────────────────────────────────────────────────────────
const PROCESS_STAGES = ["Foundation", "Preparatory", "Middle", "Secondary"];
const STEP_LABELS: Record<string, string> = {
  needs_written_schedule: "Needs Written Schedule",
  awaiting_written: "Awaiting Written",
  written_absent: "Absent (Written)",
  needs_oral_schedule: "Needs Oral Schedule",
  awaiting_oral: "Awaiting Oral",
  oral_absent: "Absent (Oral)",
  needs_demo_schedule: "Needs Demo Schedule",
  awaiting_demo: "Awaiting Demo",
  demo_absent: "Absent (Demo)",
  needs_decision: "Needs Decision",
  hold: "On Hold",
  selected: "Selected",
  rejected: "Rejected",
};
const STEP_COLORS: Record<string, string> = {
  needs_written_schedule: "bg-gray-100 text-gray-600",
  awaiting_written: "bg-yellow-100 text-yellow-700",
  written_absent: "bg-red-100 text-red-700",
  needs_oral_schedule: "bg-gray-100 text-gray-600",
  awaiting_oral: "bg-yellow-100 text-yellow-700",
  oral_absent: "bg-red-100 text-red-700",
  needs_demo_schedule: "bg-gray-100 text-gray-600",
  awaiting_demo: "bg-yellow-100 text-yellow-700",
  demo_absent: "bg-red-100 text-red-700",
  needs_decision: "bg-blue-100 text-blue-700",
  hold: "bg-orange-100 text-orange-700",
  selected: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
};
// Each round only becomes reachable once the previous one's attendance is marked
// (or HR explicitly overrides past an absence) — see written/oral_proceed_anyway.
function stepFor(iv: any): string {
  if (!iv) return "needs_written_schedule";
  if (iv.result === "selected") return "selected";
  if (iv.result === "rejected") return "rejected";
  if (iv.result === "hold") return "hold";

  if (!iv.written_date) return "needs_written_schedule";
  if (iv.written_attended === null || iv.written_attended === undefined) return "awaiting_written";
  if (iv.written_attended === false && !iv.written_proceed_anyway) return "written_absent";

  if (!iv.oral_date) return "needs_oral_schedule";
  if (iv.oral_attended === null || iv.oral_attended === undefined) return "awaiting_oral";
  if (iv.oral_attended === false && !iv.oral_proceed_anyway) return "oral_absent";

  if (!iv.demo_date) return "needs_demo_schedule";
  if (iv.demo_attended === null || iv.demo_attended === undefined) return "awaiting_demo";
  if (iv.demo_attended === false) return "demo_absent";

  return "needs_decision";
}
function roundNeedingSchedule(step: string): "written" | "oral" | "demo" | null {
  if (step === "needs_written_schedule") return "written";
  if (step === "needs_oral_schedule") return "oral";
  if (step === "needs_demo_schedule") return "demo";
  return null;
}

function HiringProcessTab() {
  const [applicants, setApplicants] = useState<any[]>([]);
  const [interviews, setInterviews] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  // Which candidate's full "Hiring Progress" modal is open, if any.
  const [expanded, setExpanded] = useState<string | null>(null);

  const [batchTab, setBatchTab] = useState<string>(""); // "" = All, "unassigned" = no batch, else batch id

  const [stepFilter, setStepFilter] = useState("");
  const [qualFilter, setQualFilter] = useState("");
  const [minExp, setMinExp] = useState("");
  const [localityFilter, setLocalityFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");

  const [schedForm, setSchedForm] = useState<Record<string, { date: string; time: string; interviewer: string }>>({});
  const [scheduling, setScheduling] = useState<string | null>(null);

  const [questionsMap, setQuestionsMap] = useState<Record<string, { question: string; expected_answer: string }[]>>({});
  const [loadingQuestions, setLoadingQuestions] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, { subject: string; stage: string }>>({});
  const [questionsOpen, setQuestionsOpen] = useState<Set<string>>(new Set());
  const toggleSet = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  const [scoreEdits, setScoreEdits] = useState<Record<string, any>>({});
  const [savingScores, setSavingScores] = useState<string | null>(null);
  const [scoresOpen, setScoresOpen] = useState<Set<string>>(new Set());

  const [emailPrompt, setEmailPrompt] = useState<{ applicantId: string; email: string } | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [letter, setLetter] = useState<{ name: string; dataUri: string } | null>(null);
  const [resultOpen, setResultOpen] = useState<Set<string>>(new Set());

  const [savingJoin, setSavingJoin] = useState<string | null>(null);
  const [generatingLetter, setGeneratingLetter] = useState<string | null>(null);
  const [joinedFilter, setJoinedFilter] = useState("");

  const [editingCandidate, setEditingCandidate] = useState<any | null>(null);

  const [remarks, setRemarks] = useState<any[]>([]);
  const [showRemarksModal, setShowRemarksModal] = useState(false);
  const loadRemarks = () => axios.get(`${API}/hr/remarks`).then(r => setRemarks(r.data || [])).catch(() => {});
  useEffect(() => { loadRemarks(); }, []);
  const addRemarkToInterview = async (iv: any, text: string) => {
    const next = [...(iv.oral_remarks || []), text];
    setInterviews(prev => prev.map(x => x.id === iv.id ? { ...x, oral_remarks: next } : x));
    try { await axios.patch(`${API}/hr/interviews/${iv.id}/scores`, { oral_remarks: next }); }
    catch { setMessage("❌ Error saving remark"); setTimeout(() => setMessage(""), 3000); load(); }
  };
  const removeRemarkFromInterview = async (iv: any, text: string) => {
    const next = (iv.oral_remarks || []).filter((r: string) => r !== text);
    setInterviews(prev => prev.map(x => x.id === iv.id ? { ...x, oral_remarks: next } : x));
    try { await axios.patch(`${API}/hr/interviews/${iv.id}/scores`, { oral_remarks: next }); }
    catch { setMessage("❌ Error removing remark"); setTimeout(() => setMessage(""), 3000); load(); }
  };

  const [teachers, setTeachers] = useState<any[]>([]);
  const [demoCriteria, setDemoCriteria] = useState<any[]>([]);
  const [showDemoCriteriaModal, setShowDemoCriteriaModal] = useState(false);
  const loadDemoCriteria = () => axios.get(`${API}/hr/demo-criteria`).then(r => setDemoCriteria(r.data || [])).catch(() => {});
  useEffect(() => {
    loadDemoCriteria();
    axios.get(`${API}/users`).then(r => setTeachers((r.data || []).filter((u: any) => u.role === "teacher"))).catch(() => {});
  }, []);
  const teacherName = (userId: string) => teachers.find(t => t.id === userId)?.name || "—";
  const setDemoEvaluator = async (iv: any, userId: string) => {
    setInterviews(prev => prev.map(x => x.id === iv.id ? { ...x, demo_evaluator_user_id: userId || null } : x));
    try { await axios.patch(`${API}/hr/interviews/${iv.id}/scores`, { demo_evaluator_user_id: userId || null }); }
    catch { setMessage("❌ Error assigning demo evaluator"); setTimeout(() => setMessage(""), 3000); load(); }
  };

  const stored = localStorage.getItem("cbas_user");
  const currentUser = stored ? JSON.parse(stored) : null;

  const load = async () => {
    setLoading(true);
    try {
      const [apps, ivs] = await Promise.all([
        axios.get(`${API}/hr/applicants`, { params: { shortlisted: "true" } }),
        axios.get(`${API}/hr/interviews`),
      ]);
      setApplicants(apps.data || []);
      setInterviews(ivs.data || []);
    } catch { setApplicants([]); setInterviews([]); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  // Batches sorted most-recent-first (by start date, falling back to creation time) —
  // used both to default the batch tab-strip and to order the tabs themselves.
  const sortByRecency = (list: any[]) => [...list].sort((x, y) => (y.start_date || y.created_at || "").localeCompare(x.start_date || x.created_at || ""));
  useEffect(() => {
    axios.get(`${API}/hr/batches`).then(r => {
      const list = r.data || [];
      setBatches(list);
      const mostRecent = sortByRecency(list)[0];
      if (mostRecent) setBatchTab(mostRecent.id);
    }).catch(() => {});
  }, []);

  const interviewFor = (applicantId: string) => interviews.find((i: any) => i.applicant_id === applicantId);
  const batchFor = (applicant: any) => batches.find((b: any) => b.id === applicant.batch_id);
  const batchTabs = [{ id: "", name: "All" }, ...sortByRecency(batches), { id: "unassigned", name: "Unassigned" }];

  const rows = applicants.map(a => ({ applicant: a, interview: interviewFor(a.id) }));
  const filtered = rows.filter(({ applicant: a, interview: iv }) => {
    if (batchTab === "unassigned" && a.batch_id) return false;
    if (batchTab && batchTab !== "unassigned" && a.batch_id !== batchTab) return false;
    if (stepFilter && stepFor(iv) !== stepFilter) return false;
    if (qualFilter && !(a.qualification || "").toLowerCase().includes(qualFilter.toLowerCase())) return false;
    if (minExp && Number(a.experience_years || 0) < Number(minExp)) return false;
    if (localityFilter && !(a.locality || "").toLowerCase().includes(localityFilter.toLowerCase())) return false;
    if (subjectFilter && !(a.subject_applied_for || "").toLowerCase().includes(subjectFilter.toLowerCase())) return false;
    if (stageFilter && !((a.school_stage && a.school_stage.length) ? a.school_stage : []).includes(stageFilter)) return false;
    if (joinedFilter === "joined" && !a.joined) return false;
    if (joinedFilter === "not_joined" && a.joined) return false;
    return true;
  });

  // ---- scheduling (per round — written/oral/demo each have their own date) ----
  const ROUND_LABELS: Record<string, string> = { written: "Written", oral: "Oral", demo: "Demo" };
  const NEXT_ROUND: Record<string, string> = { written: "oral", oral: "demo" };
  type Round = "written" | "oral" | "demo";

  const fieldFor = (a: any, iv: any, round: Round) => {
    const key = `${a.id}__${round}`;
    if (schedForm[key]) return schedForm[key];
    const batchInterviewer = batchFor(a)?.[`${round}_interviewer`] || "";
    return {
      date: iv?.[`${round}_date`]?.slice(0, 10) || "",
      time: iv?.[`${round}_time`] || "",
      interviewer: iv?.[`${round}_interviewer`] || batchInterviewer,
    };
  };
  const setField = (a: any, iv: any, round: Round, key: "date" | "time" | "interviewer", value: string) => {
    const k = `${a.id}__${round}`;
    setSchedForm(prev => ({ ...prev, [k]: { ...fieldFor(a, iv, round), [key]: value } }));
  };
  const scheduleFor = async (a: any, iv: any, round: Round) => {
    const f = fieldFor(a, iv, round);
    if (!f.date) { setMessage("❌ Pick a date first"); setTimeout(() => setMessage(""), 3000); return; }
    const k = `${a.id}__${round}`;
    setScheduling(k);
    try {
      await axios.post(`${API}/hr/interviews/schedule`, {
        applicant_id: a.id, round, interview_date: f.date, slot_time: f.time, interviewer_name: f.interviewer, scheduled_by: currentUser?.name,
      });
      setMessage(`✅ ${ROUND_LABELS[round]} interview scheduled for ${a.name || "candidate"}`);
      load();
    } catch { setMessage("❌ Error scheduling"); }
    setScheduling(null);
    setTimeout(() => setMessage(""), 3000);
  };

  // ---- notify / attendance / proceed-anyway (per round) ----
  const notify = async (iv: any, round: Round) => { await axios.patch(`${API}/hr/interviews/${iv.id}/notified`, { round }); load(); };
  const attendance = async (iv: any, round: Round, attended: boolean) => { await axios.patch(`${API}/hr/interviews/${iv.id}/attendance`, { round, attended }); load(); };
  const proceedAnyway = async (iv: any, round: "written" | "oral") => { await axios.patch(`${API}/hr/interviews/${iv.id}/proceed-anyway`, { round, value: true }); load(); };

  // ---- NCF questions ----
  const overrideFor = (a: any) => overrides[a.id] || {
    subject: a.subject_applied_for || "",
    stage: Array.isArray(a.school_stage) ? (a.school_stage.length === 1 ? a.school_stage[0] : "") : (a.school_stage || ""),
  };
  const setOverride = (a: any, key: "subject" | "stage", value: string) => {
    setOverrides(prev => ({ ...prev, [a.id]: { ...overrideFor(a), [key]: value } }));
  };
  const genQuestions = async (a: any) => {
    const ov = overrideFor(a);
    setLoadingQuestions(a.id);
    try {
      const r = await axios.get(`${API}/hr/applicants/${a.id}/interview-questions`, {
        params: { subject: ov.subject || undefined, stage: ov.stage || undefined },
      });
      setQuestionsMap(p => ({ ...p, [a.id]: r.data?.questions || [] }));
    } catch { setQuestionsMap(p => ({ ...p, [a.id]: [] })); }
    setLoadingQuestions(null);
  };

  // ---- scores (per round — each round has its own marks/max/notes) ----
  const scoreFieldsFor = (iv: any, round: Round) => {
    const key = `${iv.id}__${round}`;
    if (scoreEdits[key]) return scoreEdits[key];
    return { marks: iv[`${round}_marks`] ?? "", max: iv[`${round}_max`] ?? "", notes: iv[`${round}_notes`] ?? "" };
  };
  const setScoreField = (iv: any, round: Round, key: "marks" | "max" | "notes", value: string) => {
    const k = `${iv.id}__${round}`;
    setScoreEdits(prev => ({ ...prev, [k]: { ...scoreFieldsFor(iv, round), [key]: value } }));
  };
  const saveScores = async (iv: any, round: Round) => {
    const k = `${iv.id}__${round}`;
    setSavingScores(k);
    const e = scoreFieldsFor(iv, round);
    try {
      await axios.patch(`${API}/hr/interviews/${iv.id}/scores`, {
        [`${round}_marks`]: e.marks === "" ? null : Number(e.marks),
        [`${round}_max`]: e.max === "" ? null : Number(e.max),
        [`${round}_notes`]: e.notes,
      });
      setMessage("✅ Scores saved");
      load();
    } catch { setMessage("❌ Error saving scores"); }
    setSavingScores(null);
    setTimeout(() => setMessage(""), 3000);
  };
  const scoreInput = (iv: any, round: Round, field: "marks" | "max") => (
    <input type="number" step="0.5" value={scoreFieldsFor(iv, round)[field] ?? ""}
      onChange={e => setScoreField(iv, round, field, e.target.value)}
      className="border border-gray-300 rounded px-1.5 py-1 text-xs w-16 text-right" />
  );
  const totalScore = (iv: any) => (Number(iv.written_marks) || 0) + (Number(iv.oral_marks) || 0) + (Number(iv.demo_marks) || 0);
  const totalMax = (iv: any) => (Number(iv.written_max) || 0) + (Number(iv.oral_max) || 0) + (Number(iv.demo_max) || 0);

  // Attended candidates among the current filter — the side-by-side comparison an
  // interviewer needs when e.g. filtering to "Science, Middle" to decide between
  // everyone who sat that combination's interview.
  const scoreboard = filtered
    .filter(({ interview: iv }) => iv && iv.demo_attended === true)
    .sort((x, y) => totalScore(y.interview) - totalScore(x.interview));

  // ---- decision ----
  const decide = async (a: any, iv: any, result: "selected" | "rejected" | "hold", email?: string) => {
    setDeciding(iv.id);
    try {
      const r = await axios.patch(`${API}/hr/interviews/${iv.id}/decide`, { result, email });
      if (result === "selected" && r.data?.temp_password) {
        setMessage(`✅ ${a.name} selected. Login created — temp password: ${r.data.temp_password} (share this with them; induction has been assigned)`);
      } else {
        setMessage(`✅ Marked ${result}`);
      }
      setEmailPrompt(null);
      load();
    } catch (e: any) {
      setMessage("❌ " + (e?.response?.data?.message || "Error"));
    }
    setDeciding(null);
  };
  const trySelect = (a: any, iv: any) => {
    if (!a.email) { setEmailPrompt({ applicantId: a.id, email: "" }); return; }
    decide(a, iv, "selected");
  };

  // ---- joining & appointment letter ----
  const setJoining = async (a: any, patch: Partial<{ joining_date: string; joined: boolean }>) => {
    setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, ...patch } : x));
    setSavingJoin(a.id);
    try {
      await axios.patch(`${API}/hr/applicants/${a.id}`, patch);
    } catch {
      setApplicants(prev => prev.map(x => x.id === a.id ? { ...x, joined: a.joined, joining_date: a.joining_date } : x));
      setMessage("❌ Error saving joining info"); setTimeout(() => setMessage(""), 3000);
    }
    setSavingJoin(null);
  };
  const generateLetter = async (a: any) => {
    setGeneratingLetter(a.id);
    try {
      const r = await axios.post(`${API}/hr/applicants/${a.id}/generate-appointment-letter`);
      setLetter({ name: a.name || "Candidate", dataUri: r.data.appointment_letter });
      setMessage("✅ Appointment letter generated");
    } catch (e: any) {
      setMessage("❌ " + (e?.response?.data?.message || "Error generating letter"));
    }
    setGeneratingLetter(null);
    setTimeout(() => setMessage(""), 4000);
  };

  // One self-contained schedule -> notify -> attendance -> marks block, reused for
  // each of the three rounds since they're now scheduled/attended independently.
  const renderRoundStep = (a: any, iv: any, round: Round, stepNum: number) => {
    const dateVal = iv?.[`${round}_date`];
    const attended = iv?.[`${round}_attended`];
    const notified = iv?.[`${round}_notified`];
    const marksSet = iv?.[`${round}_marks`] != null;
    const f = fieldFor(a, iv, round);
    const schedKey = `${a.id}__${round}`;
    const scoreKey = `${iv?.id}__${round}`;
    const scoresAreOpen = !marksSet || scoresOpen.has(scoreKey);
    const circleColor = attended === true ? "bg-green-500 text-white" : attended === false ? "bg-red-500 text-white" : "bg-indigo-600 text-white";
    const nextRound = NEXT_ROUND[round];

    return (
      <div className="flex gap-3" key={round}>
        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${circleColor}`}>
          {attended === true ? "✓" : attended === false ? "✗" : stepNum}
        </div>
        <div className="flex-1 pb-1">
          <p className="text-xs font-bold text-gray-600 mb-1.5">{ROUND_LABELS[round]} Round</p>

          {!dateVal ? (
            <div className="flex flex-wrap gap-2 items-end">
              <input type="date" value={f.date} onChange={e => setField(a, iv, round, "date", e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-xs" />
              <input value={f.time} onChange={e => setField(a, iv, round, "time", e.target.value)} placeholder="10:30 AM"
                className="border border-gray-300 rounded px-2 py-1 text-xs w-24" />
              <input value={f.interviewer} onChange={e => setField(a, iv, round, "interviewer", e.target.value)} placeholder="Interviewer"
                className="border border-gray-300 rounded px-2 py-1 text-xs w-32" />
              <button onClick={() => scheduleFor(a, iv, round)} disabled={scheduling === schedKey}
                className="px-3 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50 font-medium">
                {scheduling === schedKey ? "..." : "📅 Schedule"}
              </button>
            </div>
          ) : attended === null || attended === undefined ? (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <p className="text-gray-700">
                <span className="font-semibold text-gray-600">Scheduled:</span> {fmtDate(dateVal)} {iv[`${round}_time`] || ""}
                {iv[`${round}_interviewer`] ? ` · ${iv[`${round}_interviewer`]}` : ""}
              </p>
              {notified
                ? <span className="text-green-600">✓ Notified</span>
                : <button onClick={() => notify(iv, round)} className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded hover:bg-indigo-200">Mark Notified</button>}
              <span className="inline-flex gap-1">
                <button onClick={() => attendance(iv, round, true)} className="px-2 py-0.5 bg-green-100 text-green-700 rounded hover:bg-green-200">Attended</button>
                <button onClick={() => attendance(iv, round, false)} className="px-2 py-0.5 bg-red-100 text-red-700 rounded hover:bg-red-200">Absent</button>
              </span>
            </div>
          ) : attended === false ? (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-red-500 font-medium">✗ Absent</span>
              {nextRound && (
                iv[`${round}_proceed_anyway`] ? (
                  <span className="text-indigo-600">✓ Allowed to proceed to {ROUND_LABELS[nextRound]} anyway</span>
                ) : (
                  <button onClick={() => proceedAnyway(iv, round as "written" | "oral")} className="text-indigo-600 underline">
                    Let them proceed to {ROUND_LABELS[nextRound]} anyway
                  </button>
                )
              )}
            </div>
          ) : scoresAreOpen ? (
            <div className="flex flex-wrap gap-3 items-end">
              <div><label className="block text-[10px] text-gray-400">Marks</label>{scoreInput(iv, round, "marks")} / {scoreInput(iv, round, "max")}</div>
              <div className="flex-1 min-w-[150px]">
                <label className="block text-[10px] text-gray-400">{ROUND_LABELS[round]} Notes</label>
                <input value={scoreFieldsFor(iv, round).notes} onChange={e => setScoreField(iv, round, "notes", e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1 text-xs w-full" />
              </div>
              <button onClick={() => { saveScores(iv, round); toggleSet(scoresOpen, setScoresOpen, scoreKey); }} disabled={savingScores === scoreKey}
                className="px-3 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50 text-xs">
                {savingScores === scoreKey ? "..." : "💾 Save"}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-xs text-gray-700">
                <span className="font-semibold text-gray-600">{ROUND_LABELS[round]}:</span> {iv[`${round}_marks`] ?? "—"}{iv[`${round}_max`] ? ` / ${iv[`${round}_max`]}` : ""}
                {iv[`${round}_notes`] && <span className="text-gray-400"> — {iv[`${round}_notes`]}</span>}
              </p>
              <button onClick={() => toggleSet(scoresOpen, setScoresOpen, scoreKey)} className="text-xs text-indigo-600 underline">✏️ Edit</button>
            </div>
          )}

          {round === "oral" && attended === true && (
            <div className="mt-2">
              <label className="block text-[10px] text-gray-400 mb-1">Remarks</label>
              <div className="flex flex-wrap gap-1 mb-1">
                {(iv.oral_remarks || []).map((r: string) => (
                  <span key={r} className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full px-2 py-0.5 text-[11px]">
                    {r}
                    <button onClick={() => removeRemarkFromInterview(iv, r)} className="text-indigo-400 hover:text-red-600" title="Remove this remark from the candidate">✕</button>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <select value="" onChange={e => { if (e.target.value) addRemarkToInterview(iv, e.target.value); }}
                  className="border border-gray-300 rounded px-1.5 py-1 text-xs">
                  <option value="">+ Add remark…</option>
                  {remarks.filter(r => !(iv.oral_remarks || []).includes(r.text)).map(r => (
                    <option key={r.id} value={r.text}>{r.text}</option>
                  ))}
                </select>
                <button onClick={() => setShowRemarksModal(true)} className="text-[11px] text-gray-400 hover:text-gray-600 underline" title="Add/remove options from the remarks list">
                  ⚙ Manage
                </button>
              </div>
            </div>
          )}

          {round === "demo" && attended === true && (
            <div className="mt-2">
              <label className="block text-[10px] text-gray-400 mb-1">Demo Evaluation</label>
              {iv.demo_criteria_results ? (
                <div className="bg-white border border-gray-200 rounded p-2">
                  <p className="text-[11px] text-gray-500 mb-1">Evaluated by {teacherName(iv.demo_evaluator_user_id)}</p>
                  <div className="flex flex-wrap gap-1 mb-1">
                    {Object.entries(iv.demo_criteria_results as Record<string, boolean>).map(([criterion, checked]) => (
                      <span key={criterion} className={`px-2 py-0.5 rounded-full text-[11px] border ${checked ? "bg-green-50 text-green-700 border-green-200" : "bg-gray-50 text-gray-500 border-gray-200"}`}>
                        {checked ? "✓" : "✗"} {criterion}
                      </span>
                    ))}
                  </div>
                  {iv.demo_notes && <p className="text-xs text-gray-600">{iv.demo_notes}</p>}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <select value={iv.demo_evaluator_user_id || ""} onChange={e => setDemoEvaluator(iv, e.target.value)}
                    className="border border-gray-300 rounded px-1.5 py-1 text-xs">
                    <option value="">Assign demo evaluator…</option>
                    {teachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  {iv.demo_evaluator_user_id && <span className="text-[11px] text-gray-400">Awaiting submission</span>}
                  <button onClick={() => setShowDemoCriteriaModal(true)} className="text-[11px] text-gray-400 hover:text-gray-600 underline" title="Add/remove demo evaluation criteria">
                    ⚙ Manage Criteria
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex gap-1 mb-3 border-b border-gray-200 overflow-x-auto">
        {batchTabs.map(b => (
          <button
            key={b.id}
            onClick={() => setBatchTab(b.id)}
            className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap border-b-2 transition-all ${
              batchTab === b.id ? "border-indigo-600 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {b.name}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select value={stepFilter} onChange={e => setStepFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
          <option value="">All steps</option>
          {Object.entries(STEP_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input value={qualFilter} onChange={e => setQualFilter(e.target.value)} placeholder="Filter: qualification"
          className="border border-gray-300 rounded px-2 py-1.5 text-xs" />
        <input value={minExp} onChange={e => setMinExp(e.target.value)} placeholder="Min experience (yrs)" type="number"
          className="border border-gray-300 rounded px-2 py-1.5 text-xs w-40" />
        <input value={localityFilter} onChange={e => setLocalityFilter(e.target.value)} placeholder="Filter: locality"
          className="border border-gray-300 rounded px-2 py-1.5 text-xs" />
        <input value={subjectFilter} onChange={e => setSubjectFilter(e.target.value)} placeholder="Filter: subject"
          className="border border-gray-300 rounded px-2 py-1.5 text-xs" />
        <select value={stageFilter} onChange={e => setStageFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs">
          <option value="">All stages</option>
          {PROCESS_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={joinedFilter} onChange={e => setJoinedFilter(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs">
          <option value="">Joined: any</option>
          <option value="joined">Joined</option>
          <option value="not_joined">Not joined yet</option>
        </select>
      </div>

      {message && (
        <div className="mb-4 px-4 py-2 rounded text-sm border bg-green-50 border-green-300 text-green-800 flex items-center justify-between flex-wrap gap-2">
          <span>{message}</span>
          {letter && (
            <a href={letter.dataUri} download={`${letter.name.replace(/\s+/g, "_")}_Appointment_Letter.pdf`}
              className="px-3 py-1 bg-green-600 text-white text-xs rounded hover:bg-green-700 font-semibold whitespace-nowrap">
              ⬇ Download Appointment Letter
            </a>
          )}
        </div>
      )}

      {emailPrompt && (
        <div className="mb-4 bg-yellow-50 border border-yellow-300 rounded-lg p-3">
          <p className="text-xs text-yellow-800 mb-2">No email on file for this candidate — needed to create their login.</p>
          <div className="flex gap-2">
            <input value={emailPrompt.email} onChange={e => setEmailPrompt(p => p && { ...p, email: e.target.value })} placeholder="email@example.com"
              className="border border-gray-300 rounded px-2 py-1 text-xs flex-1" />
            <button onClick={() => {
              const row = rows.find(r => r.applicant.id === emailPrompt.applicantId);
              if (row && row.interview) decide(row.applicant, row.interview, "selected", emailPrompt.email);
            }} className="px-3 py-1 bg-indigo-600 text-white text-xs rounded hover:bg-indigo-700">Confirm & Select</button>
            <button onClick={() => setEmailPrompt(null)} className="px-3 py-1 bg-gray-100 text-xs rounded hover:bg-gray-200">Cancel</button>
          </div>
        </div>
      )}

      {scoreboard.length > 0 && (
        <div className="bg-white rounded-xl shadow border-2 border-indigo-200 overflow-hidden mb-4">
          <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between flex-wrap gap-1">
            <h3 className="text-xs font-bold text-indigo-800">
              📊 Scoreboard — {scoreboard.length} candidate{scoreboard.length > 1 ? "s" : ""} to compare
              {(subjectFilter || stageFilter) && ` (${subjectFilter || "any subject"}${stageFilter ? `, ${stageFilter}` : ""})`}
            </h3>
            <p className="text-[10px] text-indigo-500">Sorted by total score, highest first — use the Subject / Stage filters above to narrow this down</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                  <th className="px-3 py-2 text-left">Name</th>
                  <th className="px-3 py-2 text-left">Subject</th>
                  <th className="px-3 py-2 text-left">Stage</th>
                  <th className="px-3 py-2 text-center">Written</th>
                  <th className="px-3 py-2 text-center">Oral</th>
                  <th className="px-3 py-2 text-center">Demo</th>
                  <th className="px-3 py-2 text-center">Total</th>
                  <th className="px-3 py-2 text-left">Notes</th>
                  <th className="px-3 py-2 text-center">Result</th>
                  <th className="px-3 py-2 text-center">Decide</th>
                </tr>
              </thead>
              <tbody>
                {scoreboard.map(({ applicant: a, interview: iv }, idx) => (
                  <tr key={a.id} className={`border-b border-gray-100 ${idx === 0 && totalScore(iv) > 0 ? "bg-green-50/50" : ""}`}>
                    <td className="px-3 py-2 font-medium text-gray-800 whitespace-nowrap">
                      <Avatar src={a.photo} name={a.name} />
                      {a.name || "—"}
                      {idx === 0 && totalScore(iv) > 0 && <span className="ml-1" title="Highest score in this comparison">🏆</span>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{a.subject_applied_for || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{(a.school_stage && a.school_stage.length) ? a.school_stage.join(", ") : "—"}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">{iv.written_marks ?? "—"}{iv.written_max ? ` / ${iv.written_max}` : ""}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">{iv.oral_marks ?? "—"}{iv.oral_max ? ` / ${iv.oral_max}` : ""}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">{iv.demo_marks ?? "—"}{iv.demo_max ? ` / ${iv.demo_max}` : ""}</td>
                    <td className="px-3 py-2 text-center font-semibold whitespace-nowrap">{totalScore(iv)}{totalMax(iv) ? ` / ${totalMax(iv)}` : ""}</td>
                    <td className="px-3 py-2 min-w-[160px] max-w-xs whitespace-pre-wrap">
                      {[iv.written_notes && `W: ${iv.written_notes}`, iv.oral_notes && `O: ${iv.oral_notes}`, iv.demo_notes && `D: ${iv.demo_notes}`]
                        .filter(Boolean).join("\n") || "—"}
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${
                        iv.result === "selected" ? "bg-green-100 text-green-700" : iv.result === "rejected" ? "bg-red-100 text-red-700" :
                        iv.result === "hold" ? "bg-yellow-100 text-yellow-700" : "bg-gray-100 text-gray-500"
                      }`}>
                        {iv.result === "pending" ? "Pending" : iv.result}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      {iv.result === "pending" || resultOpen.has(iv.id) ? (
                        <span className="inline-flex gap-1">
                          <button onClick={() => { trySelect(a, iv); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-1.5 py-0.5 bg-green-100 text-green-700 rounded hover:bg-green-200 disabled:opacity-50">Select</button>
                          <button onClick={() => { decide(a, iv, "hold"); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-1.5 py-0.5 bg-yellow-100 text-yellow-700 rounded hover:bg-yellow-200 disabled:opacity-50">Hold</button>
                          <button onClick={() => { decide(a, iv, "rejected"); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-1.5 py-0.5 bg-red-100 text-red-700 rounded hover:bg-red-200 disabled:opacity-50">Reject</button>
                          {iv.result !== "pending" && <button onClick={() => toggleSet(resultOpen, setResultOpen, iv.id)} className="text-gray-400 underline">Cancel</button>}
                        </span>
                      ) : (
                        <span className="inline-flex gap-2">
                          <button onClick={() => toggleSet(resultOpen, setResultOpen, iv.id)} className="text-indigo-600 underline">✏️ Edit</button>
                          <button onClick={() => setExpanded(a.id)} className="text-gray-500 underline">View</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        {loading && applicants.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">No shortlisted candidates match</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left">Subject</th>
                <th className="px-3 py-2 text-left">School Stage</th>
                <th className="px-3 py-2 text-left">Grade</th>
                <th className="px-3 py-2 text-left">Qualification</th>
                <th className="px-3 py-2 text-left">Experience</th>
                <th className="px-3 py-2 text-center">Step</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ applicant: a, interview: iv }) => {
                const step = stepFor(iv);
                const roundToSchedule = roundNeedingSchedule(step);
                const f = roundToSchedule ? fieldFor(a, iv, roundToSchedule) : null;
                return (
                  <tr key={a.id} className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => setExpanded(a.id)}>
                    <td className="px-3 py-2 font-medium text-gray-800"><Avatar src={a.photo} name={a.name} />{a.name || "—"}</td>
                    <td className="px-3 py-2">{a.subject_applied_for || "—"}</td>
                    <td className="px-3 py-2">{(a.school_stage && a.school_stage.length) ? a.school_stage.join(", ") : "—"}</td>
                    <td className="px-3 py-2">{(a.grade && a.grade.length) ? a.grade.join(", ") : "—"}</td>
                    <td className="px-3 py-2">{a.qualification || "—"}</td>
                    <td className="px-3 py-2">{a.experience_years ? `${a.experience_years} yrs` : "—"}</td>
                    <td className="px-3 py-2 text-center">
                      {roundToSchedule && f ? (
                        <div className="flex items-center gap-1 justify-center flex-wrap" onClick={e => e.stopPropagation()}>
                          <span className="text-[10px] text-gray-400 font-medium">{ROUND_LABELS[roundToSchedule]}:</span>
                          <input type="date" value={f.date} onChange={e => setField(a, iv, roundToSchedule, "date", e.target.value)}
                            className="border border-gray-300 rounded px-1.5 py-1 text-xs w-32" />
                          <input value={f.time} onChange={e => setField(a, iv, roundToSchedule, "time", e.target.value)} placeholder="Time"
                            className="border border-gray-300 rounded px-1.5 py-1 text-xs w-16" />
                          <button onClick={() => scheduleFor(a, iv, roundToSchedule)} disabled={scheduling === `${a.id}__${roundToSchedule}`}
                            className="px-2 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50 text-xs font-medium whitespace-nowrap">
                            {scheduling === `${a.id}__${roundToSchedule}` ? "..." : "📅 Schedule"}
                          </button>
                        </div>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full font-medium ${STEP_COLORS[step]}`}>{STEP_LABELS[step]}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {expanded && (() => {
        const row = rows.find(r => r.applicant.id === expanded);
        if (!row) return null;
        const { applicant: a, interview: iv } = row;
        const tracker: [string, string, boolean, boolean][] = [
          ["written", "Written", iv?.written_attended === true, iv?.written_attended === false && !iv?.written_proceed_anyway],
          ["oral", "Oral", iv?.oral_attended === true, iv?.oral_attended === false && !iv?.oral_proceed_anyway],
          ["demo", "Demo", iv?.demo_attended === true, iv?.demo_attended === false],
          ["decision", "Decision", !!iv?.result && iv.result !== "pending" && iv.result !== "rejected", iv?.result === "rejected"],
          ["joining", "Joining", !!a.joined, false],
        ];
        return (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setExpanded(null)}>
            <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex items-start justify-between px-4 py-3 border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <Avatar src={a.photo} name={a.name} />
                  <div>
                    <h3 className="text-sm font-bold text-gray-800">{a.name || "Candidate"}</h3>
                    <p className="text-xs text-gray-400">
                      {a.subject_applied_for || "—"}
                      {a.school_stage?.length ? ` · ${a.school_stage.join(", ")}` : ""}
                      {a.grade?.length ? ` · ${a.grade.join(", ")}` : ""}
                      {a.branch ? ` · ${a.branch}` : ""}
                    </p>
                    <button onClick={() => setEditingCandidate(a)} className="text-xs text-indigo-600 hover:text-indigo-800 underline font-medium mt-0.5">
                      ✏️ Edit Candidate Details
                    </button>
                  </div>
                </div>
                <button onClick={() => setExpanded(null)} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
              </div>

              <div className="flex items-center gap-1 px-4 py-2 border-b border-gray-100 overflow-x-auto">
                {tracker.map(([key, label, done, failed], idx) => (
                  <Fragment key={key}>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${failed ? "bg-red-100 text-red-700" : done ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                      {failed ? "✗" : done ? "✓" : "•"} {label}
                    </span>
                    {idx < tracker.length - 1 && <span className="text-gray-300 text-xs">→</span>}
                  </Fragment>
                ))}
              </div>

              <div className="p-4 overflow-y-auto">
                <div className="space-y-4 max-w-3xl">
                  {/* Step 1: Written round */}
                  {renderRoundStep(a, iv, "written", 1)}

                  {/* Step 2: Oral round — unlocked once Written is attended (or overridden) */}
                  {(iv?.written_attended === true || iv?.written_proceed_anyway) && renderRoundStep(a, iv, "oral", 2)}

                  {/* Step 3: Demo round — unlocked once Oral is attended (or overridden) */}
                  {(iv?.oral_attended === true || iv?.oral_proceed_anyway) && renderRoundStep(a, iv, "demo", 3)}

                  {/* Step 4: Decision — unlocked once Demo is attended */}
                  {iv && iv.demo_attended === true && (
                    <div className="flex gap-3">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${iv.result !== "pending" ? "bg-green-500 text-white" : "bg-indigo-600 text-white"}`}>
                        {iv.result !== "pending" ? "✓" : "4"}
                      </div>
                      <div className="flex-1 pb-1">
                        <p className="text-xs font-bold text-gray-600 mb-1.5">Decision</p>
                        {iv.result === "pending" || resultOpen.has(iv.id) ? (
                          <span className="inline-flex gap-1 items-center">
                            <button onClick={() => { trySelect(a, iv); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-2 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200 disabled:opacity-50 text-xs">Select</button>
                            <button onClick={() => { decide(a, iv, "hold"); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded hover:bg-yellow-200 disabled:opacity-50 text-xs">Hold</button>
                            <button onClick={() => { decide(a, iv, "rejected"); toggleSet(resultOpen, setResultOpen, iv.id); }} disabled={deciding === iv.id} className="px-2 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200 disabled:opacity-50 text-xs">Reject</button>
                            {iv.result !== "pending" && <button onClick={() => toggleSet(resultOpen, setResultOpen, iv.id)} className="text-xs text-gray-400 underline">Cancel</button>}
                          </span>
                        ) : (
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <p className="text-xs text-gray-700">Result: <span className="font-semibold capitalize">{iv.result}</span></p>
                            <button onClick={() => toggleSet(resultOpen, setResultOpen, iv.id)} className="text-xs text-indigo-600 underline">✏️ Edit</button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Step 5: Joining & Appointment Letter */}
                  {iv && iv.result === "selected" && (
                    <div className="flex gap-3">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${a.joined ? "bg-green-500 text-white" : "bg-indigo-600 text-white"}`}>
                        {a.joined ? "✓" : "5"}
                      </div>
                      <div className="flex-1 pb-1">
                        <p className="text-xs font-bold text-gray-600 mb-1.5">Joining</p>
                        <div className="flex flex-wrap gap-3 items-end">
                          <div>
                            <label className="block text-[10px] text-gray-400">Joining Date</label>
                            <input type="date" value={a.joining_date ? a.joining_date.slice(0, 10) : ""}
                              onChange={e => setJoining(a, { joining_date: e.target.value })}
                              className="border border-gray-300 rounded px-2 py-1 text-xs" />
                          </div>
                          <label className="flex items-center gap-1 text-xs text-gray-700 pb-1.5">
                            <input type="checkbox" checked={!!a.joined}
                              onChange={e => setJoining(a, { joined: e.target.checked })}
                              className="w-3.5 h-3.5 accent-indigo-600" />
                            Joined
                          </label>
                          {savingJoin === a.id && <span className="text-[10px] text-gray-400">Saving...</span>}
                          <button onClick={() => generateLetter(a)} disabled={!a.joined || generatingLetter === a.id}
                            title={!a.joined ? "Mark as joined first" : ""}
                            className="px-3 py-1 bg-purple-600 text-white rounded hover:bg-purple-700 disabled:opacity-50 text-xs font-medium">
                            {generatingLetter === a.id ? "..." : a.appointment_letter ? "🔄 Regenerate Appointment Letter" : "📄 Generate Appointment Letter"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Separate tool, not part of the sequential flow — usable anytime */}
                <div className="mt-4 pt-3 border-t border-dashed border-gray-300 max-w-3xl">
                  <button onClick={() => toggleSet(questionsOpen, setQuestionsOpen, a.id)}
                    className="text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 rounded-lg px-3 py-1.5 flex items-center gap-1.5 hover:bg-purple-100">
                    🤖 NCF Interview Questions <span>{questionsOpen.has(a.id) ? "▲ Hide" : "▼ Show"}</span>
                  </button>
                  {questionsOpen.has(a.id) && (
                    <div className="mt-2">
                      <div className="flex flex-wrap gap-2 items-center mb-2">
                        <input value={overrideFor(a).subject} onChange={e => setOverride(a, "subject", e.target.value)} placeholder="Subject"
                          title="Subject (override if blank or wrong)" className="border border-gray-300 rounded px-2 py-1 text-xs w-28" />
                        <select value={overrideFor(a).stage} onChange={e => setOverride(a, "stage", e.target.value)}
                          title="Stage (override if blank or wrong)" className="border border-gray-300 rounded px-2 py-1 text-xs w-28">
                          <option value="">Stage</option>
                          {PROCESS_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button onClick={() => genQuestions(a)} disabled={loadingQuestions === a.id}
                          className="px-2 py-1 bg-purple-100 text-purple-700 rounded hover:bg-purple-200 disabled:opacity-50 text-xs">
                          {loadingQuestions === a.id ? "Generating..." : questionsMap[a.id] ? "🔄 Regenerate" : "🤖 Generate"}
                        </button>
                      </div>
                      {questionsMap[a.id] && (
                        questionsMap[a.id].length === 0 ? (
                          <p className="text-gray-400 text-xs">No questions generated — check the Groq API key is configured.</p>
                        ) : (
                          <ol className="list-decimal list-inside space-y-2 text-gray-700 bg-purple-50 rounded p-3">
                            {questionsMap[a.id].map((q, i) => (
                              <li key={i}>
                                <span className="font-medium">{q.question}</span>
                                {q.expected_answer && (
                                  <div className="ml-5 mt-1 text-gray-600 bg-white rounded border border-purple-200 px-2 py-1">
                                    <span className="font-semibold text-purple-700">Expected answer: </span>{q.expected_answer}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ol>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {showRemarksModal && (
        <ManageRemarksModal remarks={remarks} onClose={() => setShowRemarksModal(false)} onChange={loadRemarks} />
      )}
      {showDemoCriteriaModal && (
        <ManageDemoCriteriaModal criteria={demoCriteria} onClose={() => setShowDemoCriteriaModal(false)} onChange={loadDemoCriteria} />
      )}
      {editingCandidate && (
        <CandidateEditModal
          applicant={editingCandidate}
          batches={batches}
          interview={interviewFor(editingCandidate.id)}
          onClose={() => setEditingCandidate(null)}
          onSaved={(updated) => {
            setApplicants(prev => prev.map(x => x.id === updated.id ? { ...x, ...updated } : x));
            setEditingCandidate(null);
            setMessage("✅ Candidate updated");
            setTimeout(() => setMessage(""), 3000);
          }}
        />
      )}
    </div>
  );
}

// Shared, editable pool of oral-round remark tags — add new ones or remove unused
// ones here; removing one only stops it from being offered, candidates already
// tagged with it keep it.
function ManageRemarksModal({ remarks, onClose, onChange }: { remarks: any[]; onClose: () => void; onChange: () => void }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const add = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try { await axios.post(`${API}/hr/remarks`, { text: text.trim() }); setText(""); onChange(); } catch {}
    setSaving(false);
  };
  const remove = async (id: string) => {
    if (!confirm("Remove this remark from the picklist? Candidates already tagged with it keep it.")) return;
    try { await axios.delete(`${API}/hr/remarks/${id}`); onChange(); } catch {}
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-700">Manage Remarks</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex gap-2">
            <input value={text} onChange={e => setText(e.target.value)} placeholder="New remark…"
              className="border border-gray-300 rounded px-2 py-1.5 text-sm flex-1" />
            <button onClick={add} disabled={saving || !text.trim()}
              className="px-3 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
              + Add
            </button>
          </div>
          <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
            {remarks.length === 0 ? (
              <p className="p-3 text-xs text-gray-400 text-center">No remarks yet</p>
            ) : remarks.map(r => (
              <div key={r.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{r.text}</span>
                <button onClick={() => remove(r.id)} className="text-red-500 hover:text-red-700 text-xs" title="Remove from picklist">🗑</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// Admin-editable demo evaluation checklist — shown to whichever teacher is assigned
// to evaluate a candidate's demo lesson. Same add/delete pattern as remarks.
function ManageDemoCriteriaModal({ criteria, onClose, onChange }: { criteria: any[]; onClose: () => void; onChange: () => void }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const add = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try { await axios.post(`${API}/hr/demo-criteria`, { text: text.trim() }); setText(""); onChange(); } catch {}
    setSaving(false);
  };
  const remove = async (id: string) => {
    if (!confirm("Remove this criterion from the checklist? Candidates already evaluated keep their existing results.")) return;
    try { await axios.delete(`${API}/hr/demo-criteria/${id}`); onChange(); } catch {}
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-700">Manage Demo Evaluation Criteria</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex gap-2">
            <input value={text} onChange={e => setText(e.target.value)} placeholder="New criterion…"
              className="border border-gray-300 rounded px-2 py-1.5 text-sm flex-1" />
            <button onClick={add} disabled={saving || !text.trim()}
              className="px-3 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
              + Add
            </button>
          </div>
          <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
            {criteria.length === 0 ? (
              <p className="p-3 text-xs text-gray-400 text-center">No criteria yet</p>
            ) : criteria.map(c => (
              <div key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>{c.text}</span>
                <button onClick={() => remove(c.id)} className="text-red-500 hover:text-red-700 text-xs" title="Remove from checklist">🗑</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// INDUCTION (admin side)
// ─────────────────────────────────────────────────────────────────
function InductionAdminTab() {
  const [videos, setVideos] = useState<any[]>([]);
  const [overview, setOverview] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [applicants, setApplicants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddVideo, setShowAddVideo] = useState(false);
  const [videoForm, setVideoForm] = useState({ title: "", description: "", video_url: "", duration_seconds: "", due_days: "" });
  const [message, setMessage] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [v, o, u, ap] = await Promise.all([
        axios.get(`${API}/hr/induction/videos`),
        axios.get(`${API}/hr/induction/overview`),
        axios.get(`${API}/users`),
        axios.get(`${API}/hr/applicants`),
      ]);
      setVideos(v.data || []);
      setOverview(o.data || []);
      setUsers(u.data || []);
      setApplicants(ap.data || []);
    } catch { setVideos([]); setOverview([]); setUsers([]); setApplicants([]); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  const photoForUser = (userId: string) => applicants.find((a: any) => a.user_id === userId)?.photo;
  const applicantForUser = (userId: string) => applicants.find((a: any) => a.user_id === userId);

  const setOverride = async (applicantId: string, value: boolean | null) => {
    setApplicants(prev => prev.map(a => a.id === applicantId ? { ...a, induction_override: value } : a));
    try {
      await axios.patch(`${API}/hr/applicants/${applicantId}`, { induction_override: value });
    } catch {
      setMessage("❌ Error updating completion status"); setTimeout(() => setMessage(""), 3000);
      load();
    }
  };

  const addVideo = async () => {
    if (!videoForm.title || !videoForm.video_url) { setMessage("❌ Title and video URL are required"); return; }
    try {
      await axios.post(`${API}/hr/induction/videos`, {
        ...videoForm,
        duration_seconds: Number(videoForm.duration_seconds) || 0,
        due_days: videoForm.due_days ? Number(videoForm.due_days) : undefined,
        sort_order: videos.length,
      });
      setMessage("✅ Video added");
      setVideoForm({ title: "", description: "", video_url: "", duration_seconds: "", due_days: "" });
      setShowAddVideo(false);
      load();
    } catch { setMessage("❌ Error adding video"); }
    setTimeout(() => setMessage(""), 3000);
  };

  const byUser: Record<string, any[]> = {};
  overview.forEach((p: any) => { if (!byUser[p.user_id]) byUser[p.user_id] = []; byUser[p.user_id].push(p); });

  const nameFor = (userId: string) => users.find(u => u.id === userId)?.name || userId;

  const hire = async (userId: string) => {
    if (!confirm(`Mark ${nameFor(userId)} as hired? This gives them full teacher access.`)) return;
    try {
      await axios.patch(`${API}/hr/induction/hire/${userId}`);
      setMessage("✅ Hired — they'll now go through the normal teacher setup on next login");
      load();
    } catch { setMessage("❌ Error"); }
    setTimeout(() => setMessage(""), 4000);
  };

  return (
    <div>
      {message && (
        <div className={`mb-4 px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
          {message}
        </div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 mb-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-gray-700">Induction Videos</h3>
          <button onClick={() => setShowAddVideo(s => !s)} className="px-3 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 font-medium">
            {showAddVideo ? "Cancel" : "+ Add Video"}
          </button>
        </div>
        {showAddVideo && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3 items-end">
            <div className="col-span-2">
              <label className="text-xs text-gray-500 block mb-1">Title</label>
              <input value={videoForm.title} onChange={e => setVideoForm(f => ({ ...f, title: e.target.value }))} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-gray-500 block mb-1">Direct video URL (.mp4)</label>
              <input value={videoForm.video_url} onChange={e => setVideoForm(f => ({ ...f, video_url: e.target.value }))} placeholder="https://..." className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Duration (seconds)</label>
              <input type="number" value={videoForm.duration_seconds} onChange={e => setVideoForm(f => ({ ...f, duration_seconds: e.target.value }))} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-gray-500 block mb-1">Description</label>
              <input value={videoForm.description} onChange={e => setVideoForm(f => ({ ...f, description: e.target.value }))} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Due in (days)</label>
              <input type="number" value={videoForm.due_days} onChange={e => setVideoForm(f => ({ ...f, due_days: e.target.value }))} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full" />
            </div>
            <button onClick={addVideo} className="px-3 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 font-semibold">Save</button>
          </div>
        )}
        {loading && videos.length === 0 ? <p className="text-xs text-gray-400">Loading…</p> : videos.length === 0 ? (
          <p className="text-xs text-gray-400">No induction videos yet — new selects won't have anything assigned until you add some.</p>
        ) : (
          <ul className="text-xs space-y-1">
            {videos.map(v => (
              <li key={v.id} className="flex items-center justify-between border-b border-gray-100 py-1.5">
                <span>{v.title} {!v.is_active && <span className="text-gray-400">(inactive)</span>}</span>
                <span className="text-gray-400">{v.duration_seconds ? `${Math.round(v.duration_seconds / 60)} min` : "—"} {v.due_days ? `· due in ${v.due_days}d` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-700">Candidates in Induction</h3>
        </div>
        {Object.keys(byUser).length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">Nobody in induction right now</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                <th className="px-3 py-2 text-left">Candidate</th>
                <th className="px-3 py-2 text-left">Progress</th>
                <th className="px-3 py-2 text-left">Completion</th>
                <th className="px-3 py-2 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(byUser).map(([userId, rows]) => {
                const done = rows.filter(r => r.completed).length;
                const autoAllDone = done === rows.length;
                const applicant = applicantForUser(userId);
                const override = applicant?.induction_override ?? null;
                const finalComplete = override !== null ? override : autoAllDone;
                return (
                  <tr key={userId} className="border-b border-gray-100">
                    <td className="px-3 py-2 font-medium text-gray-800"><Avatar src={photoForUser(userId)} name={nameFor(userId)} />{nameFor(userId)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {rows.map((r: any) => (
                          <span key={r.id} title={r.video?.title} className={`px-1.5 py-0.5 rounded text-xs ${r.completed ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                            {r.completed ? "✓" : `${r.video?.duration_seconds ? Math.round((Number(r.watched_seconds) / r.video.duration_seconds) * 100) : 0}%`} {r.video?.title}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={override === true ? "complete" : override === false ? "incomplete" : "auto"}
                        onChange={e => {
                          const v = e.target.value;
                          if (!applicant) return;
                          setOverride(applicant.id, v === "complete" ? true : v === "incomplete" ? false : null);
                        }}
                        disabled={!applicant}
                        title="Manual override takes priority over video-completion status"
                        className="border border-gray-300 rounded px-1.5 py-1 text-xs"
                      >
                        <option value="auto">Auto ({autoAllDone ? "Complete" : "Incomplete"})</option>
                        <option value="complete">Mark Complete</option>
                        <option value="incomplete">Mark Incomplete</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {finalComplete
                        ? <button onClick={() => hire(userId)} className="px-3 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700 font-medium">Hire</button>
                        : <span className="text-gray-400">{done}/{rows.length} done</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// BATCHES — group candidates for interviewing; set a default interviewer
// per round once per batch instead of retyping it for every candidate.
// ─────────────────────────────────────────────────────────────────
const emptyBatchForm = { name: "", start_date: "", end_date: "", written_interviewer: "", oral_interviewer: "", demo_interviewer: "" };

// Full batch CRUD (name, date range, default interviewers) — opened from a button in
// Applications rather than living as its own top-level tab, so batch admin stays
// one click away from where candidates actually get assigned to a batch.
function ManageBatchesModal({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyBatchForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = async () => {
    setLoading(true);
    try { setBatches((await axios.get(`${API}/hr/batches`)).data || []); } catch { setBatches([]); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const startEdit = (b: any) => {
    setEditingId(b.id);
    setForm({
      name: b.name || "", start_date: b.start_date?.slice(0, 10) || "", end_date: b.end_date?.slice(0, 10) || "",
      written_interviewer: b.written_interviewer || "", oral_interviewer: b.oral_interviewer || "", demo_interviewer: b.demo_interviewer || "",
    });
  };
  const cancelEdit = () => { setEditingId(null); setForm(emptyBatchForm); };

  const save = async () => {
    if (!form.name.trim()) { setMessage("❌ Batch name is required"); setTimeout(() => setMessage(""), 3000); return; }
    setSaving(true);
    try {
      if (editingId) await axios.patch(`${API}/hr/batches/${editingId}`, form);
      else await axios.post(`${API}/hr/batches`, form);
      setMessage(`✅ Batch ${editingId ? "updated" : "created"}`);
      cancelEdit();
      load();
      onChange();
    } catch { setMessage("❌ Error saving batch"); }
    setSaving(false);
    setTimeout(() => setMessage(""), 3000);
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this batch? Candidates assigned to it will just become unassigned, nothing else is affected.")) return;
    try { await axios.delete(`${API}/hr/batches/${id}`); load(); onChange(); } catch {}
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
    <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
    <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
      <h3 className="text-sm font-bold text-gray-700">Manage Batches</h3>
      <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none px-2">✕</button>
    </div>
    <div className="p-4 space-y-4">
      {message && (
        <div className={`px-4 py-2 rounded text-sm border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
          {message}
        </div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
        <h3 className="text-sm font-bold text-gray-700 mb-3">{editingId ? "Edit Batch" : "Create Batch"}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Batch Name</label>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Batch 1 — Dec Week 1"
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Start Date</label>
            <input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">End Date</label>
            <input type="date" value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
        </div>
        <p className="text-xs text-gray-400 mb-2">Default interviewer per round — auto-fills when scheduling a candidate in this batch, still editable per candidate.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Written Interviewer</label>
            <input value={form.written_interviewer} onChange={e => setForm(f => ({ ...f, written_interviewer: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Oral Interviewer</label>
            <input value={form.oral_interviewer} onChange={e => setForm(f => ({ ...f, oral_interviewer: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Demo Interviewer</label>
            <input value={form.demo_interviewer} onChange={e => setForm(f => ({ ...f, demo_interviewer: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={save} disabled={saving} className="px-4 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
            {saving ? "Saving..." : editingId ? "💾 Update Batch" : "+ Create Batch"}
          </button>
          {editingId && (
            <button onClick={cancelEdit} className="px-4 py-1.5 bg-white border border-gray-300 text-gray-600 text-xs rounded-lg hover:bg-gray-50 font-medium">
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200"><h3 className="text-sm font-bold text-gray-700">All Batches</h3></div>
        {loading ? (
          <div className="p-6 text-center text-gray-400 text-sm">Loading…</div>
        ) : batches.length === 0 ? (
          <div className="p-6 text-center text-gray-400 text-sm">No batches yet — create one above.</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-50 border-b text-gray-600">
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left">Dates</th>
                <th className="px-3 py-2 text-left">Written</th>
                <th className="px-3 py-2 text-left">Oral</th>
                <th className="px-3 py-2 text-left">Demo</th>
                <th className="px-3 py-2 text-center">Candidates</th>
                <th className="px-3 py-2 text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b: any, i: number) => (
                <tr key={b.id} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                  <td className="px-3 py-2 font-medium text-gray-800">{b.name}</td>
                  <td className="px-3 py-2 text-gray-500">{fmtDate(b.start_date)} – {fmtDate(b.end_date)}</td>
                  <td className="px-3 py-2">{b.written_interviewer || "—"}</td>
                  <td className="px-3 py-2">{b.oral_interviewer || "—"}</td>
                  <td className="px-3 py-2">{b.demo_interviewer || "—"}</td>
                  <td className="px-3 py-2 text-center">{b.candidate_count}</td>
                  <td className="px-3 py-2 text-center">
                    <button onClick={() => startEdit(b)} className="text-indigo-600 hover:underline mr-2">Edit</button>
                    <button onClick={() => remove(b.id)} className="text-red-600 hover:underline">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
    </div>
    </div>
  );
}
