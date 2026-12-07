import { useState, useEffect, useRef } from "react";
import { currentAcademicYear } from "../utils/academicYear";
import AcademicYearSelect from "../components/AcademicYearSelect";
import axios from "axios";
import PromotionWizard from "../components/PromotionWizard";
import AcademicCalendarPage from "./AcademicCalendarPage";
import { TeacherSOW } from "./SOWPage";
import LPTabsPage from "./LPTabsPage";
import { KPICard, AMETable, AMESubjectTable, MarkRangeFilter } from "./PASAPage";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, Cell,
} from "recharts";

import { getAPI } from '../utils/api';
const API = getAPI();
const GROQ_API = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_KEY = import.meta.env.VITE_GROQ_API_KEY || "";

const SUBJECT_COLORS = ["#ef4444","#f97316","#10b981","#8b5cf6","#06b6d4","#f59e0b","#ec4899","#84cc16","#14b8a6","#6366f1"];
const BAND_COLORS: Record<string, string> = { "A": "#ef4444", "M2": "#f97316", "M1": "#f59e0b", "E2": "#84cc16", "E1": "#10b981", "A+": "#6366f1" };

const n = (v: any) => +(v ?? 0);
const fmtPct = (v: number) => `${v.toFixed(1)}%`;
const scoreBg = (p: number) => p >= 80 ? "bg-green-100 text-green-800" : p >= 60 ? "bg-blue-100 text-blue-800" : p >= 40 ? "bg-yellow-100 text-yellow-800" : p > 0 ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-400";
const scoreColor = (p: number) => p >= 80 ? "text-green-600" : p >= 60 ? "text-blue-600" : p >= 40 ? "text-yellow-600" : p > 0 ? "text-red-500" : "text-gray-400";

const EXAM_TYPES = ["PA1", "PA2", "SA1", "PA3", "PA4", "SA2"];

const GRADE_ORDER_AP = ["Nursery","Pre-KG","LKG","UKG","Grade 1","Grade 2","Grade 3","Grade 4","Grade 5","Grade 6","Grade 7","Grade 8","Grade 9","Grade 10"];
const GRADE_CAPS_AP: Record<string,{cap:number}> = {
  "Nursery": {cap:17000}, "Pre-KG": {cap:17000}, "LKG": {cap:17000}, "UKG": {cap:17000},
  "Grade 1": {cap:19000}, "Grade 2": {cap:19000}, "Grade 3": {cap:19000},
  "Grade 4": {cap:21000}, "Grade 5": {cap:21000},
  "Grade 6": {cap:23000}, "Grade 7": {cap:23000},
  "Grade 8": {cap:26000}, "Grade 9": {cap:26000}, "Grade 10": {cap:26000},
};

const QUAL_RANK_AP: Record<string, number> = {
  "NTT": 1, "NST": 2, "DED": 3, "BED": 4,
  "GRADUATION WITH BED": 5, "POST GRADUATION WITH BED": 6,
};
const GRADE_MIN_QUAL_RANK_AP: Record<string, number> = {
  "Nursery": 0, "Pre-KG": 0, "LKG": 0, "UKG": 0,
  "Grade 1": 2, "Grade 2": 2, "Grade 3": 2,
  "Grade 4": 3, "Grade 5": 3,
  "Grade 6": 5, "Grade 7": 5,
  "Grade 8": 6, "Grade 9": 6, "Grade 10": 6,
};
const RESP_KEYS = ["resp_phonics","resp_math","resp_reading","resp_handwriting","resp_kannada_reading","resp_notes_hw","resp_library","resp_parental_engagement","resp_below_a_students","resp_english_grammar","resp_others"];

function calcHike(overallPct: number, respCount: number, overCap: boolean, highestGrade: string|null, qualification: string|null) {
  if (!overallPct) return { base: 0, extra: 0, penalty: 0, total: 0, band: "", overCap: false };
  let base = 0, band = "";
  if (overCap) {
    if (overallPct >= 80)      { base = 10; band = "≥ 80% (capped)"; }
    else if (overallPct >= 70) { base = 8;  band = "70–79% (capped)"; }
    else if (overallPct >= 51) { base = 6;  band = "51–69% (capped)"; }
    else                       { base = 5;  band = "≤ 50% (capped)"; }
  } else {
    if (overallPct >= 81)      { base = 15; band = "≥ 81%"; }
    else if (overallPct >= 75) { base = 12; band = "75–80%"; }
    else if (overallPct >= 61) { base = 10; band = "61–74%"; }
    else if (overallPct >= 51) { base = 8;  band = "51–60%"; }
    else                       { base = 5;  band = "≤ 50%"; }
  }
  const extra = respCount > 0 ? 7 : 0;
  const minRank = highestGrade ? (GRADE_MIN_QUAL_RANK_AP[highestGrade] ?? 0) : 0;
  const qualRank = qualification !== null ? (QUAL_RANK_AP[qualification.toUpperCase()] ?? -1) : null;
  const hasQualPenalty = qualRank !== null && minRank > 0 && qualRank < minRank;
  const penalty = hasQualPenalty ? 2 : 0;
  return { base, extra, penalty, total: base + extra - penalty, band, overCap };
}

// Map curriculum subject names → competency framework subject keys
const SUBJECT_TO_COMPETENCY: Record<string, string> = {
  "mathematics": "numeracy", "maths": "numeracy", "math": "numeracy",
  "english": "language", "english language": "language",
  "social studies": "social_science", "evs": "social_science",
};
const COMPETENCY_TO_DISPLAY: Record<string, string> = {
  "numeracy": "Mathematics", "language": "English",
  "social_science": "Social Science", "science": "Science",
};
const toCompetencySubject = (s: string): string => {
  const base = s.trim().toLowerCase().replace(/\s+/g,"_").replace(/[()]/g,"");
  return SUBJECT_TO_COMPETENCY[base.replace(/_/g," ")] || SUBJECT_TO_COMPETENCY[base] || base;
};
// Convert stored subject key (lowercase/underscore) to display-friendly title
const fmtSubject = (s: string): string => {
  if (!s) return "—";
  return COMPETENCY_TO_DISPLAY[s] || s.replace(/_/g," ").replace(/\b\w/g, c => c.toUpperCase());
};

interface TeacherDashboardProps {
  user: any;
  mappings: any;
  activeTab: string;
  activeGroup: "class" | "self";
  academicYear: string;
  setAcademicYear: (y: string) => void;
  lockYearSelector?: boolean;
  onMappingsSaved?: () => void;
}

export default function TeacherDashboardPage({ user, mappings, activeTab, activeGroup, academicYear, setAcademicYear, lockYearSelector, onMappingsSaved }: TeacherDashboardProps) {

  const TAB_LABELS: Record<string, string> = {
    students:       "My Students",
    pasa:           "PA/SA Marks",
    activities:     "Activities",
    ai_tools:       "AI Tools",
    alerts:         "Alerts",
    promotion:      "Promotion",
    portfolio:      "Student Portfolio",
    my_mappings:    "My Teaching Assignments",
    insights:       "Class Insights",
    profile:        "My Profile",
    self_baseline:  "My Baseline",
    appraisal:      "My Appraisal",
    observations:   "My Observations",
    self_ai:        "My AI",
    memos:          "Memos",
    calendar:        "Academic Calendar",
    lp:              "LP",
  };

  return (
    <div>
      {/* Top bar */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 bg-white border-b border-gray-200 sticky top-0 z-10">
        <div>
          <h1 className="text-sm font-bold text-gray-800">{TAB_LABELS[activeTab] || "Dashboard"}</h1>
          <p className="text-xs text-gray-400">Welcome, {user?.name}</p>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
          {academicYear !== currentAcademicYear() && (
            <span className="hidden sm:inline px-3 py-1 bg-yellow-50 border border-yellow-300 rounded-lg text-xs text-yellow-700 font-medium">
              Viewing {academicYear} — past year
            </span>
          )}
          <div>
            <label className="text-xs text-gray-400 block mb-0.5">Academic Year</label>
            {lockYearSelector ? (
              <div className="border border-gray-200 bg-gray-50 rounded px-2 py-1.5 text-xs text-gray-500" title="Set up your current-year classes first to switch years">
                {academicYear}
              </div>
            ) : (
              <AcademicYearSelect value={academicYear} onChange={setAcademicYear} className="text-xs" />
            )}
          </div>
        </div>
      </div>

      {/* Tab content */}
      <div className="p-4 sm:p-6">
        {activeTab === "my_mappings"    && <MyAssignmentsTab user={user} academicYear={academicYear} isCurrentYear={academicYear === currentAcademicYear()} onSaved={onMappingsSaved} />}
        {activeTab === "insights"       && <ClassInsightsTab user={user} academicYear={academicYear} />}
        {activeTab === "students"       && <StudentsTab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "pasa"           && <PASATab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "activities"     && <ActivitiesTab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "ai_tools"       && <AIToolsTab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "alerts"         && <AlertsTab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "promotion"      && (
          <div className="p-4 md:p-6 w-full max-w-4xl">
            {!mappings?.is_class_teacher
              ? <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Only class teachers can access the Promotion tab.</div>
              : (!mappings?.class_grade || !mappings?.class_section)
                ? <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Class assignment not loaded yet. Please wait a moment and try again.</div>
                : <PromotionWizard
                    academicYear={academicYear}
                    fixedGrade={mappings.class_grade}
                    fixedSection={mappings.class_section}
                  />
            }
          </div>
        )}
        {activeTab === "portfolio"      && <PortfolioTab user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "profile"        && <ProfileTab user={user} />}
        {activeTab === "self_baseline"  && <BaselineTab user={user} academicYear={academicYear} />}
        {activeTab === "appraisal"      && <AppraisalTab user={user} academicYear={academicYear} />}
        {activeTab === "observations"   && <ObservationsTab user={user} academicYear={academicYear} />}
        {activeTab === "self_ai"        && <SelfAITab user={user} academicYear={academicYear} />}
        {activeTab === "memos"          && <MemosTab user={user} academicYear={academicYear} />}
        {activeTab === "calendar"       && <AcademicCalendarPage readOnly />}
        {activeTab === "sow"            && <TeacherSOW user={user} mappings={mappings} academicYear={academicYear} />}
        {activeTab === "lp"             && <LPTabsPage user={user} mappings={mappings} academicYear={academicYear} role="teacher" />}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 0: MY TEACHING ASSIGNMENTS — self-service grade/section/subject mapping.
// Same shape of data admin's User Management → Assignments tab writes (same
// /mappings/save endpoint, same teacher_mappings table) — this just lets the
// teacher fill in her own record instead of waiting on the admin to do it.
// ─────────────────────────────────────────────────────────────────
const SELF_MAP_GRADES = [
  "Pre-KG", "LKG", "UKG",
  "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5",
  "Grade 6", "Grade 7", "Grade 8", "Grade 9", "Grade 10",
];

function buildSelfMapRows(mappings: any[]) {
  const rowMap: Record<string, any> = {};
  for (const m of mappings) {
    if (!m.grade) continue;
    if (!rowMap[m.grade]) rowMap[m.grade] = { grade: m.grade, subjects: [], sections: [] };
    if (m.subject && !rowMap[m.grade].subjects.includes(m.subject)) rowMap[m.grade].subjects.push(m.subject);
    if (m.section && !rowMap[m.grade].sections.includes(m.section)) rowMap[m.grade].sections.push(m.section);
  }
  const result = Object.values(rowMap);
  return result.length > 0 ? result : [{ grade: "", subjects: [], sections: [] }];
}
function extractSelfMapClassTeacher(mappings: any[]) {
  const ct = mappings.find((m: any) => m.is_class_teacher);
  return { grade: ct?.grade || "", section: ct?.section || "" };
}

function MyAssignmentsTab({ user, academicYear, isCurrentYear, onSaved }: { user: any; academicYear: string; isCurrentYear: boolean; onSaved?: () => void }) {
  const [rows, setRows] = useState<any[]>([{ grade: "", subjects: [], sections: [] }]);
  const [gradeSubjects, setGradeSubjects] = useState<Record<string, string[]>>({});
  const [allSectionsFull, setAllSectionsFull] = useState<{ grade: string; name: string }[]>([]);
  const [classTeacherGrade, setClassTeacherGrade] = useState("");
  const [classTeacherSection, setClassTeacherSection] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      axios.get(`${API}/grade-subjects`),
      axios.get(`${API}/sections/counts?academic_year=${academicYear}`),
      axios.get(`${API}/mappings/teacher/${user.id}?academic_year=${academicYear}`),
    ]).then(([gs, secs, own]) => {
      if (cancelled) return;
      setGradeSubjects(gs.data || {});
      const active = (secs.data || []).filter((s: any) => s.is_active !== false);
      setAllSectionsFull(active.map((s: any) => ({ grade: s.grade, name: s.name })));
      const mine = own.data || [];
      setRows(buildSelfMapRows(mine));
      const ct = extractSelfMapClassTeacher(mine);
      setClassTeacherGrade(ct.grade);
      setClassTeacherSection(ct.section);
    }).catch(() => {}).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [user.id, academicYear]);

  const sectionsForGrade = (grade: string) => allSectionsFull.filter(s => s.grade === grade).map(s => s.name);

  const addRow = () => setRows(prev => [...prev, { grade: "", subjects: [], sections: [] }]);
  const removeRow = (i: number) => setRows(prev => prev.filter((_, idx) => idx !== i));
  const updateRow = (i: number, patch: any) => setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  const toggleInRow = (i: number, key: "subjects" | "sections", val: string) => {
    setRows(prev => prev.map((r, idx) => {
      if (idx !== i) return r;
      const list = r[key].includes(val) ? r[key].filter((x: string) => x !== val) : [...r[key], val];
      return { ...r, [key]: list };
    }));
  };

  // Every grade+section the teacher has actually picked below — the Class Teacher
  // dropdown can only point at one of these, never an arbitrary section.
  const allSelectedSections = rows
    .filter((r: any) => r.grade)
    .flatMap((r: any) => (r.sections.length ? r.sections : []).map((s: string) => ({ grade: r.grade, section: s })));

  const save = async () => {
    const mappings: any[] = [];
    for (const row of rows) {
      if (!row.grade) continue;
      const secs = row.sections.length > 0 ? row.sections : [""];
      const subs: (string | null)[] = row.subjects.length > 0 ? row.subjects : [null];
      for (const sec of secs) {
        for (const sub of subs) {
          mappings.push({
            grade: row.grade,
            section: sec,
            subject: sub,
            is_class_teacher: row.grade === classTeacherGrade && sec === classTeacherSection,
          });
        }
      }
    }
    if (mappings.length === 0) {
      setMessage("❌ Pick at least one grade before saving");
      setTimeout(() => setMessage(""), 3000);
      return;
    }
    setSaving(true);
    try {
      await axios.post(`${API}/mappings/save`, { teacher_id: user.id, academic_year: academicYear, mappings });
      setMessage(`✅ Saved your ${academicYear} assignments`);
      onSaved?.();
    } catch {
      setMessage("❌ Error saving — please try again");
    }
    setSaving(false);
    setTimeout(() => setMessage(""), 3500);
  };

  if (loading) return <div className="p-8 text-center text-gray-400 text-sm">Loading your assignments…</div>;

  return (
    <div className="max-w-3xl">
      {!isCurrentYear && (
        <div className="mb-4 px-4 py-2.5 bg-yellow-50 border border-yellow-300 rounded-lg text-xs text-yellow-700">
          You're editing <strong>{academicYear}</strong>, not the current year. This is saved as its own separate record — it never touches any other year's data.
        </div>
      )}

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 mb-4">
        <h3 className="text-sm font-bold text-gray-700 mb-1">Your classes for {academicYear}</h3>
        <p className="text-xs text-gray-500 mb-3">Add every grade you teach, then pick the sections and subjects within each one.</p>

        {rows.map((row: any, i: number) => (
          <div key={i} className="border border-gray-200 rounded-lg p-3 mb-3">
            <div className="flex items-center justify-between mb-2">
              <select
                value={row.grade}
                onChange={e => updateRow(i, { grade: e.target.value, subjects: [], sections: [] })}
                className="border border-gray-300 rounded px-2 py-1.5 text-xs font-medium"
              >
                <option value="">-- Select grade --</option>
                {SELF_MAP_GRADES.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
              {rows.length > 1 && (
                <button onClick={() => removeRow(i)} className="text-xs text-red-500 hover:text-red-700">Remove grade</button>
              )}
            </div>

            {row.grade && (
              <>
                <p className="text-xs text-gray-500 mb-1">Sections</p>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {sectionsForGrade(row.grade).length === 0 && <span className="text-xs text-gray-400">No sections found for this grade</span>}
                  {sectionsForGrade(row.grade).map(sec => (
                    <button
                      key={sec}
                      onClick={() => toggleInRow(i, "sections", sec)}
                      className={`px-2 py-1 rounded-full text-xs border ${row.sections.includes(sec) ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300 hover:border-indigo-400"}`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>

                <p className="text-xs text-gray-500 mb-1">Subjects</p>
                <div className="flex flex-wrap gap-1.5">
                  {(gradeSubjects[row.grade] || []).length === 0 && <span className="text-xs text-gray-400">No subjects configured for this grade — ask admin to add them under Grade &amp; Subject Mapping</span>}
                  {(gradeSubjects[row.grade] || []).map(sub => (
                    <button
                      key={sub}
                      onClick={() => toggleInRow(i, "subjects", sub)}
                      className={`px-2 py-1 rounded-full text-xs border ${row.subjects.includes(sub) ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-600 border-gray-300 hover:border-purple-400"}`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ))}

        <button onClick={addRow} className="text-xs text-indigo-600 hover:text-indigo-800 font-medium">+ Add another grade</button>
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 mb-4">
        <h3 className="text-sm font-bold text-gray-700 mb-1">👑 Class Teacher</h3>
        <p className="text-xs text-gray-500 mb-3">If you're the class teacher for one of your sections above, mark it here. Leave unset otherwise.</p>
        <select
          value={allSelectedSections.some((x: any) => x.grade === classTeacherGrade && x.section === classTeacherSection) ? `${classTeacherGrade}__${classTeacherSection}` : ""}
          onChange={e => {
            const [g, s] = e.target.value ? e.target.value.split("__") : ["", ""];
            setClassTeacherGrade(g); setClassTeacherSection(s);
          }}
          className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full sm:w-64"
        >
          <option value="">-- Not a class teacher --</option>
          {allSelectedSections.map((x: any, i: number) => (
            <option key={i} value={`${x.grade}__${x.section}`}>{x.grade} — {x.section}</option>
          ))}
        </select>
      </div>

      {message && (
        <div className={`mb-4 px-4 py-2 rounded text-xs border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
          {message}
        </div>
      )}

      <button
        onClick={save}
        disabled={saving}
        className="px-5 py-2.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold"
      >
        {saving ? "Saving..." : `💾 Save my ${academicYear} assignments`}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 0.5: CLASS INSIGHTS — a home for teacher-facing insight widgets.
// First section is previous-year grade performance; more sections can be
// added here later without needing a new sidebar entry each time.
// ─────────────────────────────────────────────────────────────────
interface GoalRow {
  current_grade: string; subject: string;
  previous_grade: string | null; previous_academic_year: string;
  achieved_percentage: number | null; this_year_goal: number | null;
  next_grade: string | null; next_academic_year: string; next_year_goal: number | null;
}

function ClassInsightsTab({ user, academicYear }: { user: any; academicYear: string }) {
  const [rows, setRows] = useState<GoalRow[]>([]);
  const [edits, setEdits] = useState<Record<number, { thisYear: string; nextYear: string }>>({});
  const [saving, setSaving] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = () => {
    setLoading(true);
    axios.get(`${API}/grade-subject-goals/for-teacher/${user.id}?academic_year=${academicYear}`)
      .then(r => {
        const data: GoalRow[] = r.data || [];
        setRows(data);
        const initial: Record<number, { thisYear: string; nextYear: string }> = {};
        data.forEach((row, i) => {
          initial[i] = {
            thisYear: row.this_year_goal !== null ? String(row.this_year_goal) : "",
            nextYear: row.next_year_goal !== null ? String(row.next_year_goal) : "",
          };
        });
        setEdits(initial);
      })
      .catch(() => { setRows([]); setEdits({}); })
      .finally(() => setLoading(false));
  };

  useEffect(load, [user.id, academicYear]);

  const saveRow = async (i: number) => {
    const row = rows[i];
    const edit = edits[i];
    const thisYearNum = edit.thisYear === "" ? null : Number(edit.thisYear);
    const nextYearNum = edit.nextYear === "" ? null : Number(edit.nextYear);
    if ((edit.thisYear !== "" && isNaN(thisYearNum as number)) || (edit.nextYear !== "" && isNaN(nextYearNum as number))) {
      setMessage("❌ Goals must be numbers"); setTimeout(() => setMessage(""), 3000); return;
    }
    setSaving(i);
    try {
      const calls: Promise<any>[] = [];
      if (thisYearNum !== null) {
        calls.push(axios.post(`${API}/grade-subject-goals`, {
          academic_year: academicYear, grade: row.current_grade, subject: row.subject,
          goal_percentage: thisYearNum, set_by: user?.name,
        }));
      }
      if (nextYearNum !== null && row.next_grade) {
        calls.push(axios.post(`${API}/grade-subject-goals`, {
          academic_year: row.next_academic_year, grade: row.next_grade, subject: row.subject,
          goal_percentage: nextYearNum, set_by: user?.name,
        }));
      }
      await Promise.all(calls);
      setMessage("✅ Goals saved");
      load();
    } catch {
      setMessage("❌ Error saving — please try again");
    }
    setSaving(null);
    setTimeout(() => setMessage(""), 3000);
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h3 className="text-sm font-bold text-gray-700 mb-1">🎯 Goal Tracking</h3>
        <p className="text-xs text-gray-500 mb-3">
          For each grade and subject you teach this year: last year's average as a reference, plus your goal for this year and for next year (when these students move up).
        </p>

        {message && (
          <div className={`mb-3 px-4 py-2 rounded text-xs border ${message.startsWith("✅") ? "bg-green-50 border-green-300 text-green-800" : "bg-red-50 border-red-300 text-red-800"}`}>
            {message}
          </div>
        )}

        {loading ? (
          <div className="p-6 text-center text-gray-400 text-sm bg-white rounded-xl border border-gray-200">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-center text-gray-400 text-sm bg-white rounded-xl border border-gray-200">
            No grade/subject assignments found for {academicYear} yet.
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                    <th className="px-3 py-2 text-left">Grade · Subject</th>
                    <th className="px-3 py-2 text-right">Last year</th>
                    <th className="px-3 py-2 text-right">This year's goal</th>
                    <th className="px-3 py-2 text-right">Next year's goal</th>
                    <th className="px-3 py-2 text-center">Save</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-gray-800">{row.current_grade} · {row.subject}</p>
                        {row.previous_grade && (
                          <p className="text-gray-400">vs {row.previous_grade}, {row.previous_academic_year}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {row.achieved_percentage !== null
                          ? <span className={`font-semibold ${scoreColor(row.achieved_percentage)}`}>{row.achieved_percentage}%</span>
                          : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <input
                          type="number" min={0} max={100} step="0.1"
                          value={edits[i]?.thisYear ?? ""}
                          onChange={e => setEdits(prev => ({ ...prev, [i]: { ...prev[i], thisYear: e.target.value } }))}
                          placeholder="—"
                          className="border border-gray-300 rounded px-2 py-1 text-xs w-20 text-right"
                        />
                        <span className="text-gray-400 ml-1">% ({row.current_grade})</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {row.next_grade ? (
                          <>
                            <input
                              type="number" min={0} max={100} step="0.1"
                              value={edits[i]?.nextYear ?? ""}
                              onChange={e => setEdits(prev => ({ ...prev, [i]: { ...prev[i], nextYear: e.target.value } }))}
                              placeholder="—"
                              className="border border-gray-300 rounded px-2 py-1 text-xs w-20 text-right"
                            />
                            <span className="text-gray-400 ml-1">% ({row.next_grade})</span>
                          </>
                        ) : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          onClick={() => saveRow(i)}
                          disabled={saving === i}
                          className="px-2.5 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50 font-medium"
                        >
                          {saving === i ? "..." : "💾"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Future Class Insights sections go here */}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 1: MY PROFILE
// ─────────────────────────────────────────────────────────────────
function ProfileTab({ user }: { user: any }) {
  const [form, setForm] = useState({ name: user?.name || "", phone: user?.phone || "", qualification: user?.qualification || "", experience: user?.experience || "" });
  const [pwForm, setPwForm] = useState({ current: "", newPw: "", confirm: "" });
  const [photo, setPhoto] = useState<string>(user?.photo || "");
  const [msg, setMsg] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhoto(reader.result as string);
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      await axios.patch(`${API}/users/${user.id}`, { ...form, photo: photo || undefined });
      // Update local storage
      const stored = localStorage.getItem("cbas_user");
      if (stored) {
        const u = JSON.parse(stored);
        localStorage.setItem("cbas_user", JSON.stringify({ ...u, ...form, photo }));
      }
      setMsg("✅ Profile saved successfully");
    } catch { setMsg("❌ Error saving profile"); }
    setSaving(false);
    setTimeout(() => setMsg(""), 3000);
  };

  const changePassword = async () => {
    if (!pwForm.current) { setPwMsg("❌ Please enter your current password"); setTimeout(() => setPwMsg(""), 3000); return; }
    if (!pwForm.newPw || pwForm.newPw !== pwForm.confirm) { setPwMsg("❌ Passwords do not match"); setTimeout(() => setPwMsg(""), 3000); return; }
    if (pwForm.newPw.length < 6) { setPwMsg("❌ Password must be at least 6 characters"); setTimeout(() => setPwMsg(""), 3000); return; }
    try {
      await axios.patch(`${API}/users/${user.id}/change-password`, { current_password: pwForm.current, new_password: pwForm.newPw });
      setPwMsg("✅ Password changed successfully");
      setPwForm({ current: "", newPw: "", confirm: "" });
    } catch (err: any) {
      const msg = err?.response?.data?.message || "Error changing password";
      setPwMsg(`❌ ${msg}`);
    }
    setTimeout(() => setPwMsg(""), 4000);
  };

  return (
    <div className="max-w-2xl space-y-5">
      {/* Photo + basic info */}
      <div className="bg-white rounded-xl shadow p-6">
        <h2 className="text-sm font-bold text-gray-700 mb-4">Profile Information</h2>
        <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6 mb-5">
          <div className="flex flex-col items-center gap-2">
            {photo ? (
              <img src={photo} alt="Profile" className="w-20 h-20 rounded-full object-cover border-2 border-indigo-300" />
            ) : (
              <div className="w-20 h-20 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 text-2xl font-bold border-2 border-indigo-300">
                {user?.name?.[0]?.toUpperCase()}
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
            <button onClick={() => fileRef.current?.click()} className="text-xs text-indigo-600 hover:underline">Change Photo</button>
          </div>
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Full Name</label>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Phone</label>
              <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Qualification</label>
              <input value={form.qualification} onChange={e => setForm(f => ({ ...f, qualification: e.target.value }))}
                placeholder="e.g. B.Ed, M.Sc" className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Experience (years)</label>
              <input type="number" value={form.experience} onChange={e => setForm(f => ({ ...f, experience: e.target.value }))}
                className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Email</label>
              <input value={user?.email || ""} disabled className="border border-gray-200 rounded px-3 py-2 text-sm w-full bg-gray-50 text-gray-400" />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Role</label>
              <input value={user?.role || ""} disabled className="border border-gray-200 rounded px-3 py-2 text-sm w-full bg-gray-50 text-gray-400 capitalize" />
            </div>
          </div>
        </div>
        {msg && <p className={`text-sm mb-3 ${msg.startsWith("✅") ? "text-green-600" : "text-red-600"}`}>{msg}</p>}
        <button onClick={saveProfile} disabled={saving}
          className="px-5 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
          {saving ? "Saving..." : "💾 Save Profile"}
        </button>
      </div>

      {/* Change Password */}
      <div className="bg-white rounded-xl shadow p-6">
        <h2 className="text-sm font-bold text-gray-700 mb-4">Change Password</h2>
        <div className="grid grid-cols-1 gap-3 max-w-sm">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Current Password</label>
            <input type="password" value={pwForm.current} onChange={e => setPwForm(f => ({ ...f, current: e.target.value }))}
              className="border border-gray-300 rounded px-3 py-2 text-sm w-full" placeholder="Enter current password" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">New Password</label>
            <input type="password" value={pwForm.newPw} onChange={e => setPwForm(f => ({ ...f, newPw: e.target.value }))}
              className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Confirm New Password</label>
            <input type="password" value={pwForm.confirm} onChange={e => setPwForm(f => ({ ...f, confirm: e.target.value }))}
              className="border border-gray-300 rounded px-3 py-2 text-sm w-full" />
          </div>
        </div>
        {pwMsg && <p className={`text-sm mt-2 mb-2 ${pwMsg.startsWith("✅") ? "text-green-600" : "text-red-600"}`}>{pwMsg}</p>}
        <button onClick={changePassword} className="mt-3 px-5 py-2 bg-gray-700 text-white text-sm rounded-lg hover:bg-gray-800 font-medium">
          🔒 Change Password
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Student detail modal — Fix #7
// ─────────────────────────────────────────────────────────────────
function StudentDetailModal({ student, academicYear, onClose }: any) {
  const [pasaData, setPasaData] = useState<any>(null);
  const [baselineData, setBaselineData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAll = async () => {
      setLoading(true);
      const [pr, br] = await Promise.allSettled([
        axios.get(`${API}/pasa/student/${student.id}/analysis?academic_year=${academicYear}`),
        axios.get(`${API}/baseline/student/${student.id}/portfolio`),
      ]);
      setPasaData(pr.status === "fulfilled" && pr.value.data ? pr.value.data : null);
      setBaselineData(br.status === "fulfilled" ? br.value.data : null);
      setLoading(false);
    };
    fetchAll();
  }, [student.id, academicYear]);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 flex-shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">{student.name}</h2>
            <p className="text-xs text-gray-400">{student.current_class} · {student.section}{student.admission_no ? ` · ${student.admission_no}` : ""}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-xl font-bold p-1 leading-none">✕</button>
        </div>
        <div className="overflow-y-auto flex-1 p-5 space-y-5">
          {loading ? (
            <div className="text-center text-gray-400 py-10 text-sm">Loading student data...</div>
          ) : (
            <>
              {/* Baseline */}
              <div>
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Baseline Assessment</h3>
                {baselineData?.assessments?.length ? (
                  <div className="space-y-2">
                    {baselineData.assessments.map((a: any, i: number) => (
                      <div key={i} className="bg-gray-50 rounded-lg p-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">{a.round?.replace("baseline_", "R")}</span>
                        <span className="text-xs text-gray-500 capitalize">{a.stage}</span>
                        {a.literacy_total && <span className={`text-xs px-2 py-0.5 rounded ${scoreBg(n(a.literacy_total))}`}>Literacy: {n(a.literacy_total).toFixed(0)}%</span>}
                        {a.numeracy_total && <span className={`text-xs px-2 py-0.5 rounded ${scoreBg(n(a.numeracy_total))}`}>Numeracy: {n(a.numeracy_total).toFixed(0)}%</span>}
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(n(a.overall_score))}`}>Overall: {n(a.overall_score).toFixed(0)}%</span>
                        <span className="ml-auto text-xs font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded">{a.level}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">No baseline assessment recorded yet.</p>
                )}
              </div>

              {/* PA/SA */}
              <div>
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">PA / SA Performance</h3>
                {pasaData?.examTypes?.length ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {pasaData.examTypes.map((exam: string) => {
                      const es = pasaData.examSummary?.find((e: any) => e.exam === exam);
                      return (
                        <div key={exam} className="bg-gray-50 rounded-lg p-3">
                          <p className="text-xs font-bold text-indigo-700 mb-1">{exam}</p>
                          {es ? (
                            <>
                              <p className={`text-xl font-bold ${scoreColor(n(es.grand_percentage))}`}>{n(es.grand_percentage).toFixed(0)}%</p>
                              <p className="text-xs text-gray-400">{es.total_obtained}/{es.total_max} marks</p>
                              {es.band && <span className="text-xs font-bold px-1.5 py-0.5 rounded mt-1 inline-block" style={{ backgroundColor: (BAND_COLORS[es.band] || "#888") + "25", color: BAND_COLORS[es.band] || "#888" }}>{es.band}</span>}
                            </>
                          ) : <p className="text-xs text-gray-400">No data</p>}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">No PA/SA marks recorded yet.</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// INLINE BASELINE TAB — deep analysis + entry form inside My Students
// ─────────────────────────────────────────────────────────────────
function InlineBaselineTab({ grade, section, academicYear, mappings, user }: any) {
  const [roundsData, setRoundsData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showEntry, setShowEntry] = useState(false);

  const classMappingEntry = (mappings?.mappings || []).find((m: any) => m.is_class_teacher);
  const isClassTeacherHere =
    (classMappingEntry?.grade?.toLowerCase() === grade?.toLowerCase() &&
     classMappingEntry?.section?.toLowerCase() === section?.toLowerCase()) ||
    (mappings?.class_grade?.toLowerCase() === grade?.toLowerCase() &&
     mappings?.class_section?.toLowerCase() === section?.toLowerCase());

  useEffect(() => {
    if (!grade || !section) return;
    setRoundsData(null);
    setShowEntry(false);
    const doFetch = async () => {
      setLoading(true);
      try {
        const r = await axios.get(`${API}/baseline/section/rounds?grade=${encodeURIComponent(grade)}&section=${encodeURIComponent(section)}&academic_year=${academicYear}`);
        setRoundsData(r.data);
      } catch { setRoundsData(null); }
      setLoading(false);
    };
    doFetch();
  }, [grade, section, academicYear, refreshKey]);

  const computeStats = () => {
    if (!roundsData?.students?.length) return null;
    const students = roundsData.students;
    const latestRound = roundsData.rounds?.[roundsData.rounds.length - 1];
    if (!latestRound) return null;
    const prevRound = roundsData.rounds?.length >= 2 ? roundsData.rounds[roundsData.rounds.length - 2] : null;

    const studentStats = students.map((s: any) => {
      const rnd = s.rounds?.find((r: any) => r.round === latestRound);
      if (!rnd?.exists) return null;
      const lit = rnd.literacy_total != null ? +rnd.literacy_total : null;
      const num = rnd.numeracy_total != null ? +rnd.numeracy_total : null;
      const overall = rnd.overall != null ? +rnd.overall
        : (lit !== null && num !== null ? (lit + num) / 2 : lit ?? num ?? null);
      if (overall === null) return null;
      const level = overall >= 80 ? "L4" : overall >= 60 ? "L3" : overall >= 40 ? "L2" : "L1";

      let prevOverall: number | null = null;
      if (prevRound) {
        const prnd = s.rounds?.find((r: any) => r.round === prevRound);
        if (prnd?.exists) {
          const pl = prnd.literacy_total != null ? +prnd.literacy_total : null;
          const pn = prnd.numeracy_total != null ? +prnd.numeracy_total : null;
          prevOverall = prnd.overall != null ? +prnd.overall
            : (pl !== null && pn !== null ? (pl + pn) / 2 : pl ?? pn ?? null);
        }
      }

      const gaps: string[] = [];
      if (rnd.literacy_scores) Object.entries(rnd.literacy_scores).forEach(([d, v]: [string, any]) => {
        const max = rnd.max_marks?.[d] || 0;
        const pct = max > 0 ? (+v / max) * 100 : +v;
        if (pct < 60) gaps.push(d);
      });
      if (rnd.numeracy_scores) Object.entries(rnd.numeracy_scores).forEach(([d, v]: [string, any]) => {
        const max = rnd.max_marks?.[d] || 0;
        const pct = max > 0 ? (+v / max) * 100 : +v;
        if (pct < 60) gaps.push(d);
      });

      return { name: s.student_name, student_id: s.student_id, lit, num, overall, level, prevOverall, gaps };
    }).filter(Boolean);

    if (!studentStats.length) return null;
    const avg = (arr: (number | null)[]) => {
      const v = arr.filter((x): x is number => x !== null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
    };
    const litAvg = avg(studentStats.map((s: any) => s.lit));
    const numAvg = avg(studentStats.map((s: any) => s.num));
    const overallAvg = avg(studentStats.map((s: any) => s.overall));
    const levelDist: Record<string, number> = { L4: 0, L3: 0, L2: 0, L1: 0 };
    studentStats.forEach((s: any) => { levelDist[s.level] = (levelDist[s.level] || 0) + 1; });
    const belowAvg = studentStats.filter((s: any) => s.overall < 60).sort((a: any, b: any) => a.overall - b.overall);
    const gapCount: Record<string, number> = {};
    studentStats.forEach((s: any) => s.gaps.forEach((g: string) => { gapCount[g] = (gapCount[g] || 0) + 1; }));
    const topGaps = Object.entries(gapCount).sort((a, b) => b[1] - a[1]).slice(0, 6);

    return { studentStats, litAvg, numAvg, overallAvg, levelDist, belowAvg, topGaps, latestRound, prevRound, total: studentStats.length };
  };

  const stats = computeStats();
  const roundCount = roundsData?.rounds?.length || 0;

  if (loading) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Loading baseline data...</div>;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="text-sm font-bold text-indigo-800">Baseline Assessment — {grade} · {section}</h3>
          <p className="text-xs text-gray-500 mt-0.5">{roundCount} round{roundCount !== 1 ? "s" : ""} completed · {stats?.total || 0} students assessed</p>
        </div>
        {isClassTeacherHere && (
          <button
            onClick={() => setShowEntry(v => !v)}
            className={`px-4 py-2 text-sm rounded-lg font-medium border transition-all ${showEntry ? "bg-gray-100 text-gray-700 border-gray-300" : "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"}`}>
            {showEntry ? "✕ Close Entry" : "+ Enter / Edit Scores"}
          </button>
        )}
      </div>

      {/* Inline entry form */}
      {showEntry && isClassTeacherHere && (
        <div className="border-2 border-indigo-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-200">
            <p className="text-xs font-semibold text-indigo-700">Score Entry — {grade} · {section}</p>
          </div>
          <div className="p-1">
            <BaselineEntryTab
              key={`${grade}-${section}-${refreshKey}`}
              user={user}
              academicYear={academicYear}
              grade={grade}
              section={section}
              onSaved={() => setRefreshKey(k => k + 1)}
            />
          </div>
        </div>
      )}

      {!stats && !loading && (
        <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400">
          <p className="text-sm">No baseline assessments recorded for this section yet.</p>
          {isClassTeacherHere && <p className="text-xs mt-1 text-indigo-500">Click "+ Enter / Edit Scores" above to start.</p>}
        </div>
      )}

      {stats && (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Students Assessed", value: stats.total, color: "border-indigo-500" },
              { label: "Literacy Avg", value: `${stats.litAvg.toFixed(1)}%`, color: "border-blue-500" },
              { label: "Numeracy Avg", value: `${stats.numAvg.toFixed(1)}%`, color: "border-purple-500" },
              { label: "Overall Avg", value: `${stats.overallAvg.toFixed(1)}%`, color: "border-green-500" },
            ].map(s => (
              <div key={s.label} className={`bg-white rounded-xl shadow p-4 border-l-4 ${s.color}`}>
                <p className="text-xs text-gray-500">{s.label}</p>
                <p className="text-2xl font-bold text-gray-800">{s.value}</p>
              </div>
            ))}
          </div>

          {/* Level Distribution */}
          <div className="bg-white rounded-xl shadow p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">
              Level Distribution — {stats.latestRound?.replace("baseline_", "Round ")}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { key: "L4", label: "L4 — Exceeding", color: "#059669", bg: "bg-green-50 border-green-200" },
                { key: "L3", label: "L3 — Meeting", color: "#0284c7", bg: "bg-blue-50 border-blue-200" },
                { key: "L2", label: "L2 — Approaching", color: "#d97706", bg: "bg-yellow-50 border-yellow-200" },
                { key: "L1", label: "L1 — Beginning", color: "#dc2626", bg: "bg-red-50 border-red-200" },
              ].map(l => (
                <div key={l.key} className={`rounded-xl p-4 text-center border ${l.bg}`}>
                  <p className="text-xs font-medium mb-1" style={{ color: l.color }}>{l.label}</p>
                  <p className="text-3xl font-bold text-gray-800">{stats.levelDist[l.key] || 0}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {stats.total > 0 ? (((stats.levelDist[l.key] || 0) / stats.total) * 100).toFixed(0) : 0}%
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Below Average + Gap Analysis */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl shadow p-4 border-t-4 border-red-400">
              <h3 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                ⚠️ Needs Attention (below 60%)
                <span className="ml-auto bg-red-100 text-red-700 text-xs font-bold px-2 py-0.5 rounded-full">{stats.belowAvg.length}</span>
              </h3>
              {stats.belowAvg.length === 0 ? (
                <p className="text-xs text-green-600">✅ All students above 60%</p>
              ) : (
                <div className="space-y-1 max-h-52 overflow-y-auto">
                  {stats.belowAvg.map((s: any, i: number) => (
                    <div key={i} className="flex items-center justify-between px-2 py-1.5 bg-red-50 rounded border border-red-100 text-xs">
                      <span className="font-medium text-gray-800">{s.name}</span>
                      <div className="flex items-center gap-2">
                        <span className={`font-bold px-1.5 py-0.5 rounded-full ${scoreBg(s.overall)}`}>{s.overall.toFixed(1)}%</span>
                        {s.prevOverall !== null && (
                          <span className={s.overall >= s.prevOverall ? "text-green-600 text-xs font-bold" : "text-red-600 text-xs font-bold"}>
                            {s.overall >= s.prevOverall ? "▲" : "▼"}{Math.abs(s.overall - s.prevOverall).toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl shadow p-4 border-t-4 border-orange-400">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">🎯 Major Gap Areas</h3>
              {stats.topGaps.length === 0 ? (
                <p className="text-xs text-green-600">✅ No significant gaps detected</p>
              ) : (
                <div className="space-y-2">
                  {stats.topGaps.map(([domain, count]: [string, any]) => (
                    <div key={domain} className="flex items-center gap-2 text-xs">
                      <span className="min-w-[110px] font-medium text-gray-700 truncate">{domain}</span>
                      <div className="flex-1 bg-gray-100 rounded-full h-2">
                        <div className="bg-orange-400 h-2 rounded-full" style={{ width: `${(count / stats.total) * 100}%` }} />
                      </div>
                      <span className="text-orange-700 font-bold whitespace-nowrap">{count}/{stats.total}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Student Breakdown Table */}
          <div className="bg-white rounded-xl shadow overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-700">
                Student Breakdown — {stats.latestRound?.replace("baseline_", "Round ")}
              </h3>
              {stats.prevRound && (
                <span className="text-xs text-gray-400">vs. {stats.prevRound.replace("baseline_", "Round ")}</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-indigo-700 text-white">
                    <th className="px-3 py-2 text-left min-w-[160px]">Student</th>
                    <th className="px-3 py-2 text-center">Literacy</th>
                    <th className="px-3 py-2 text-center">Numeracy</th>
                    <th className="px-3 py-2 text-center">Overall</th>
                    {stats.prevRound && <th className="px-3 py-2 text-center">vs. Prev</th>}
                    <th className="px-3 py-2 text-center">Level</th>
                    <th className="px-3 py-2 text-left">Gap Domains</th>
                  </tr>
                </thead>
                <tbody>
                  {[...stats.studentStats]
                    .sort((a: any, b: any) => b.overall - a.overall)
                    .map((s: any, i: number) => (
                      <tr key={s.student_id} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                        <td className="px-3 py-2 font-medium text-gray-800">{s.name}</td>
                        <td className="px-3 py-2 text-center">
                          {s.lit !== null
                            ? <span className={`font-bold px-1.5 py-0.5 rounded-full ${scoreBg(s.lit)}`}>{s.lit.toFixed(1)}%</span>
                            : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {s.num !== null
                            ? <span className={`font-bold px-1.5 py-0.5 rounded-full ${scoreBg(s.num)}`}>{s.num.toFixed(1)}%</span>
                            : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`font-bold px-1.5 py-0.5 rounded-full ${scoreBg(s.overall)}`}>{s.overall.toFixed(1)}%</span>
                        </td>
                        {stats.prevRound && (
                          <td className="px-3 py-2 text-center">
                            {s.prevOverall !== null
                              ? <span className={s.overall >= s.prevOverall ? "text-green-600 font-bold" : "text-red-600 font-bold"}>
                                  {s.overall >= s.prevOverall ? "▲" : "▼"}{Math.abs(s.overall - s.prevOverall).toFixed(1)}
                                </span>
                              : <span className="text-gray-300">—</span>}
                          </td>
                        )}
                        <td className="px-3 py-2 text-center">
                          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${scoreBg(s.overall)}`}>{s.level}</span>
                        </td>
                        <td className="px-3 py-2">
                          {s.gaps.length > 0
                            ? <div className="flex flex-wrap gap-1">
                                {s.gaps.map((g: string) => <span key={g} className="text-xs bg-red-100 text-red-700 px-1.5 py-0.5 rounded">{g}</span>)}
                              </div>
                            : <span className="text-green-600 text-xs">✅</span>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// SHARED: Student Analysis View (used by Tab 2 + Tab 3)
// Fix #1 baseline fields, #2 activities format, #3 empty rows,
// #4 lazy PASA fetch, #5 section case, #6 search, #7 drill-down
// ─────────────────────────────────────────────────────────────────
function StudentAnalysisView({ students, subjects, baselineData, activitiesData, academicYear, grade, section, mappings, user }: any) {
  const [subTab, setSubTab] = useState<"pasa" | "baseline" | "activities">("pasa");
  const [selectedExam, setSelectedExam] = useState("PA1");
  // Fix #4: lazy PASA cache — only fetch on demand, one exam at a time
  const [pasaCache, setPasaCache] = useState<Record<string, any>>({});
  const [pasaLoading, setPasaLoading] = useState(false);
  // Fix #6: search filter
  const [search, setSearch] = useState("");
  // Fix #7: student drill-down modal
  const [selectedStudent, setSelectedStudent] = useState<any>(null);

  // Reset cache when section changes
  useEffect(() => { setPasaCache({}); setSearch(""); }, [grade, section, academicYear]);

  // Fix #4: fetch only the currently selected exam, cache result
  useEffect(() => {
    if (subTab !== "pasa" || !grade || !section) return;
    if (pasaCache[selectedExam] !== undefined) return;
    const fetchExam = async () => {
      setPasaLoading(true);
      try {
        const r = await axios.get(`${API}/pasa/dashboard/section?grade=${encodeURIComponent(grade)}&section=${encodeURIComponent(section)}&academic_year=${academicYear}&exam_type=${selectedExam}`);
        const d = r.data;
        setPasaCache(prev => ({ ...prev, [selectedExam]: d?.subjectSummary?.length ? d : null }));
      } catch {
        setPasaCache(prev => ({ ...prev, [selectedExam]: null }));
      }
      setPasaLoading(false);
    };
    fetchExam();
  }, [selectedExam, subTab, grade, section, academicYear]);

  const examData = pasaCache[selectedExam];

  // Fix #3: only show students who have an assessment
  const assessedBaseline = (baselineData || []).filter((b: any) => b.assessment);

  const searchLower = search.trim().toLowerCase();
  const matchSearch = (name: string) => !searchLower || name?.toLowerCase().includes(searchLower);

  const SUB_TABS = [
    { id: "pasa",       label: "📊 PA/SA Marks" },
    { id: "baseline",   label: "📈 Baseline" },
    { id: "activities", label: `🎯 Activities${activitiesData?.length ? ` (${activitiesData.length})` : ""}` },
  ];

  return (
    <div className="space-y-4">
      {/* Sub-tab bar + search — Fix #6 */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-2 flex-wrap">
          {SUB_TABS.map(t => (
            <button key={t.id} onClick={() => setSubTab(t.id as any)}
              className={`px-3 py-1.5 text-xs rounded-lg font-medium border whitespace-nowrap ${subTab === t.id ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search student..." aria-label="Search student"
          className="ml-auto border border-gray-300 rounded px-3 py-1.5 text-xs w-44 focus:outline-none focus:border-indigo-400"
        />
      </div>

      {/* ── PA/SA Sub-tab — Fix #4 lazy load ── */}
      {subTab === "pasa" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <label className="text-xs text-gray-500">Exam:</label>
            <select value={selectedExam} onChange={e => setSelectedExam(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm">
              {EXAM_TYPES.map(e => <option key={e} value={e}>{e}</option>)}
            </select>
            {pasaLoading && <span className="text-xs text-indigo-400 animate-pulse">Loading...</span>}
          </div>

          {pasaLoading ? (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Loading {selectedExam} data...</div>
          ) : examData ? (
            <div className="space-y-4">
              {/* Summary cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <KPICard label="Students" value={examData.total_students || students.length} color="border-indigo-500" />
                <KPICard label="Section Avg" value={fmtPct(n(examData.section_avg))} color="border-green-500" />
                <KPICard label="Pass Rate (≥33%)" value={`${examData.pass_rate ?? "—"}%`} color="border-blue-500" />
                <KPICard label="Exam" value={selectedExam} color="border-orange-500" />
              </div>

              {/* Strongest / weakest subject for this section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between">
                  <div><p className="text-xs text-gray-500">🏆 Strongest Subject</p><p className="text-lg font-bold text-green-700">{examData.strongest_subject?.subject}</p></div>
                  <p className="text-xl font-bold text-green-700">{examData.strongest_subject?.avg?.toFixed?.(1)}%</p>
                </div>
                <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between">
                  <div><p className="text-xs text-gray-500">⚠️ Weakest Subject (suggested focus)</p><p className="text-lg font-bold text-red-700">{examData.weakest_subject?.subject}</p></div>
                  <p className="text-xl font-bold text-red-700">{examData.weakest_subject?.avg?.toFixed?.(1)}%</p>
                </div>
              </div>

              <AMETable ame={examData.amePerStudent} title="A/M/E Report — Per Student (Overall Average)" />
              <AMESubjectTable bands={examData.amePerSubject} />

              {examData.examTypeTrend?.length > 0 && (
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-bold text-gray-700 mb-3">📈 Trend Across Exam Types ({academicYear})</h3>
                  <div className="flex items-end gap-4 h-32">
                    {examData.examTypeTrend.map((e: any) => (
                      <div key={e.exam_type} className="flex-1 flex flex-col items-center justify-end h-full">
                        <span className="text-xs font-bold text-gray-700 mb-1">{e.avg?.toFixed(1)}%</span>
                        <div className="w-full bg-indigo-500 rounded-t" style={{ height: `${Math.max(e.avg, 2)}%` }}></div>
                        <span className="text-xs text-gray-500 mt-1">{e.exam_type}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white rounded-xl shadow overflow-hidden">
                  <div className="px-4 py-3 bg-green-50 border-b border-green-200"><h3 className="text-sm font-bold text-green-800">🏆 Toppers</h3></div>
                  <table className="w-full text-xs">
                    <thead><tr className="bg-gray-50 border-b"><th className="px-3 py-2 text-left">Student</th><th className="px-3 py-2 text-right">Avg %</th></tr></thead>
                    <tbody>{examData.toppers?.map((s: any, i: number) => (
                      <tr key={s.student_id} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                        <td className="px-3 py-2">{s.student_name}</td><td className="px-3 py-2 text-right font-bold text-green-700">{s.avg?.toFixed(1)}%</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <div className="bg-white rounded-xl shadow overflow-hidden">
                  <div className="px-4 py-3 bg-red-50 border-b border-red-200"><h3 className="text-sm font-bold text-red-800">⚠️ Needs Attention (below 33%)</h3></div>
                  {examData.needsAttention?.length === 0 ? (
                    <div className="p-4 text-center text-gray-400 text-sm">No students below the pass threshold 🎉</div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead><tr className="bg-gray-50 border-b"><th className="px-3 py-2 text-left">Student</th><th className="px-3 py-2 text-right">Avg %</th></tr></thead>
                      <tbody>{examData.needsAttention?.map((s: any, i: number) => (
                        <tr key={s.student_id} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                          <td className="px-3 py-2">{s.student_name}</td><td className="px-3 py-2 text-right font-bold text-red-700">{s.avg?.toFixed(1)}%</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  )}
                </div>
              </div>

              <MarkRangeFilter academicYear={academicYear} examType={selectedExam} grade={grade} section={section} />

              {/* Advancing / Retracting */}
              {(examData.advancing?.length > 0 || examData.retracting?.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-white rounded-xl shadow p-4 border-t-4 border-green-400">
                    <h3 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                      📈 Advancing
                      <span className="ml-auto bg-green-100 text-green-700 text-xs font-bold px-2 py-0.5 rounded-full">{examData.advancing?.length}</span>
                    </h3>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {examData.advancing?.map((s: any, i: number) => (
                        <div key={i} className="flex items-center justify-between px-2 py-1.5 bg-green-50 rounded border border-green-100 text-xs">
                          <span className="font-medium text-gray-800">{s.student_name}</span>
                          <span className="text-green-700 font-bold">▲+{n(s.change).toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl shadow p-4 border-t-4 border-red-400">
                    <h3 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                      📉 Retracting
                      <span className="ml-auto bg-red-100 text-red-700 text-xs font-bold px-2 py-0.5 rounded-full">{examData.retracting?.length}</span>
                    </h3>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {examData.retracting?.map((s: any, i: number) => (
                        <div key={i} className="flex items-center justify-between px-2 py-1.5 bg-red-50 rounded border border-red-100 text-xs">
                          <span className="font-medium text-gray-800">{s.student_name}</span>
                          <span className="text-red-700 font-bold">▼{Math.abs(n(s.change)).toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Student rankings table — Fix #7 click to open modal */}
              <div className="bg-white rounded-xl shadow p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Student Rankings — {selectedExam}</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse" style={{ minWidth: `${350 + (examData.subjects?.length || 0) * 100}px` }}>
                    <thead>
                      <tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-center sticky left-0 bg-indigo-700 min-w-[45px]">Rank</th>
                        <th className="px-3 py-2 text-left sticky left-[45px] bg-indigo-700 border-l border-indigo-600 min-w-[160px]">Student</th>
                        {examData.subjects?.map((sub: string) => (
                          <th key={sub} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[90px]">{sub}</th>
                        ))}
                        <th className="px-3 py-2 text-center border-l border-indigo-600 min-w-[75px]">Grand %</th>
                        <th className="px-3 py-2 text-center min-w-[55px]">Band</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...(examData.students_ranked || [])]
                        .sort((a, b) => n(b.grand_percentage) - n(a.grand_percentage))
                        .filter((s: any) => matchSearch(s.student_name))
                        .map((s: any, i: number) => {
                          const isAdv = examData.advancing?.some((a: any) => a.student_name === s.student_name);
                          const isRet = examData.retracting?.some((r: any) => r.student_name === s.student_name);
                          const stuObj = students.find((st: any) => st.id === s.student_id || st.name === s.student_name);
                          return (
                            <tr key={s.student_name}
                              className={`${i % 2 === 0 ? "bg-white" : "bg-gray-50"} ${stuObj ? "cursor-pointer hover:bg-indigo-50" : ""} transition-colors`}
                              onClick={() => stuObj && setSelectedStudent(stuObj)}>
                              <td className="px-3 py-2 text-center font-bold text-gray-400 sticky left-0 bg-inherit">{s.rank || i + 1}</td>
                              <td className="px-3 py-2 sticky left-[45px] bg-inherit border-l border-gray-100 font-medium text-gray-800 hover:text-indigo-600">
                                {s.student_name}
                                {isAdv && <span className="ml-1 text-green-500 font-bold">▲</span>}
                                {isRet && <span className="ml-1 text-red-500 font-bold">▼</span>}
                              </td>
                              {examData.subjects?.map((sub: string) => {
                                const sd = s.subjects?.[sub];
                                return (
                                  <td key={sub} className="px-2 py-2 text-center border-l border-gray-100">
                                    {sd?.is_absent ? <span className="text-red-400 font-bold">AB</span>
                                      : sd?.percentage != null ? <span className={`px-1 py-0.5 rounded ${scoreBg(n(sd.percentage))}`}>{n(sd.percentage).toFixed(0)}%</span>
                                      : <span className="text-gray-300">—</span>}
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2 text-center border-l border-gray-100">
                                <span className={`font-bold px-2 py-0.5 rounded-full ${scoreBg(n(s.grand_percentage))}`}>{s.grand_percentage ? fmtPct(n(s.grand_percentage)) : "—"}</span>
                              </td>
                              <td className="px-3 py-2 text-center">
                                {s.band && <span className="font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: BAND_COLORS[s.band] + "20", color: BAND_COLORS[s.band] }}>{s.band}</span>}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-gray-400 mt-2">Click a student row to view their full profile.</p>
              </div>

              {/* Subject avg chart */}
              {examData.subject_averages && Object.keys(examData.subject_averages).length > 0 && (
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Subject-wise Average %</h3>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={Object.entries(examData.subject_averages).map(([s, v]) => ({ name: s, avg: n(v) }))} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={110} />
                      <Tooltip formatter={(v: any) => [`${v}%`, "Avg"]} />
                      <Bar dataKey="avg" radius={[0, 4, 4, 0]}>
                        {Object.entries(examData.subject_averages).map((_, i) => <Cell key={i} fill={SUBJECT_COLORS[i % SUBJECT_COLORS.length]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400">
              <p className="text-sm">No PA/SA data for {selectedExam}. Marks not entered yet.</p>
            </div>
          )}
        </div>
      )}

      {/* ── Baseline Sub-tab — deep analysis + inline entry ── */}
      {subTab === "baseline" && (
        <InlineBaselineTab
          grade={grade}
          section={section}
          academicYear={academicYear}
          mappings={mappings}
          user={user}
        />
      )}

      {/* ── Activities Sub-tab — Fix #2 show activity definitions ── */}
      {subTab === "activities" && (
        <div className="space-y-4">
          {activitiesData?.length > 0 ? (
            <div className="bg-white rounded-xl shadow p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">
                Activities — {activitiesData.length} created for this section
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-indigo-700 text-white">
                      <th className="px-3 py-2 text-left min-w-[180px]">Activity</th>
                      <th className="px-3 py-2 text-center">Subject</th>
                      <th className="px-3 py-2 text-center">Date</th>
                      <th className="px-3 py-2 text-center">Type</th>
                      <th className="px-3 py-2 text-center">Max Marks</th>
                      <th className="px-3 py-2 text-center">Competencies</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activitiesData.map((a: any, i: number) => (
                      <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                        <td className="px-3 py-2 font-medium text-gray-800">{a.name || "—"}</td>
                        <td className="px-3 py-2 text-center">{fmtSubject(a.subject)}</td>
                        <td className="px-3 py-2 text-center text-gray-500">
                          {a.activity_date ? new Date(a.activity_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "—"}
                        </td>
                        <td className="px-3 py-2 text-center">{a.activity_type || "—"}</td>
                        <td className="px-3 py-2 text-center font-bold">{a.total_max_marks || "—"}</td>
                        <td className="px-3 py-2 text-center text-indigo-600 font-semibold">
                          {a.competency_mappings?.length ?? a.rubrics?.length ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-400 mt-2">Go to the Activities tab to enter or review marks per student.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400">
              <p className="text-sm">No activities created for this section yet.</p>
              <p className="text-xs mt-1">Create activities in the Activities tab.</p>
            </div>
          )}
        </div>
      )}

      {/* Fix #7: Student detail modal */}
      {selectedStudent && (
        <StudentDetailModal
          student={selectedStudent}
          academicYear={academicYear}
          onClose={() => setSelectedStudent(null)}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 2: MY STUDENTS
// ─────────────────────────────────────────────────────────────────
function StudentsTab({ user, mappings, academicYear }: any) {
  const [baselineData, setBaselineData] = useState<any[]>([]);
  const [activitiesData, setActivitiesData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedGrade, setSelectedGrade] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const classGrade = mappings?.class_grade || "";
  const classSection = mappings?.class_section || "";

  // Build unique grade/section combos from mappings
  const combos: { grade: string; section: string; subjects: string[] }[] = [];
  if (mappings?.mappings) {
    const seen = new Set<string>();
    mappings.mappings.forEach((m: any) => {
      const key = `${m.grade}||${m.section}`;
      if (!seen.has(key)) {
        seen.add(key);
        combos.push({ grade: m.grade, section: m.section, subjects: mappings.mappings.filter((x: any) => x.grade === m.grade && x.section === m.section).map((x: any) => x.subject) });
      }
    });
  }

  useEffect(() => {
    if (combos.length && !selectedGrade) {
      setSelectedGrade(combos[0].grade);
      setSelectedSection(combos[0].section);
    }
  }, [mappings]);

  useEffect(() => {
    if (selectedGrade && selectedSection) fetchData();
  }, [selectedGrade, selectedSection, academicYear]);

  const [students, setStudents] = useState<any[]>([]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Students + baseline + activities in parallel (PASA is lazy-loaded in StudentAnalysisView)
      const [sr, br, ar] = await Promise.allSettled([
        axios.get(`${API}/students?grade=${encodeURIComponent(selectedGrade)}&section=${encodeURIComponent(selectedSection)}`),
        axios.get(`${API}/baseline/section?academic_year=${academicYear}&grade=${encodeURIComponent(selectedGrade)}&section=${encodeURIComponent(selectedSection)}`),
        axios.get(`${API}/activities/section?academic_year=${academicYear}&grade=${encodeURIComponent(selectedGrade)}&section=${encodeURIComponent(selectedSection)}`),
      ]);
      setStudents(sr.status === "fulfilled" ? (sr.value.data?.data || sr.value.data || []).filter((s: any) => s.is_active !== false) : []);
      setBaselineData(br.status === "fulfilled" ? (br.value.data || []) : []);
      setActivitiesData(ar.status === "fulfilled" ? (ar.value.data || []) : []);
    } catch { }
    setLoading(false);
  };

  if (!mappings) {
    return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400"><p className="text-sm">Loading your assignments...</p></div>;
  }

  if (!combos.length) {
    return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400"><p className="text-sm">No student assignments found for {academicYear}. Contact admin.</p></div>;
  }

  const currentCombo = combos.find(c => c.grade === selectedGrade && c.section === selectedSection);

  return (
    <div className="space-y-4">
      {/* Section selector */}
      <div className="bg-white rounded-xl shadow p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Your Assigned Sections</h3>
        <div className="flex gap-2 flex-wrap overflow-x-auto pb-1">
          {combos.map(c => {
            const isMyClass = classGrade && classSection && c.grade === classGrade && c.section === classSection;
            const isSelected = selectedGrade === c.grade && selectedSection === c.section;
            return (
              <button key={`${c.grade}-${c.section}`}
                onClick={() => { setSelectedGrade(c.grade); setSelectedSection(c.section); }}
                className={`px-3 py-2 text-xs rounded-lg font-medium border transition-all ${isSelected ? "bg-indigo-600 text-white border-indigo-600" : isMyClass ? "bg-indigo-50 text-indigo-700 border-indigo-400 hover:bg-indigo-100" : "bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
                {c.grade} — {c.section}
                {isMyClass && <span className="ml-1 text-xs font-bold">★ My Class</span>}
                <span className="block text-xs opacity-75">{c.subjects.join(", ")}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400"><p className="text-sm">Loading...</p></div>
      ) : (
        <StudentAnalysisView
          students={students}
          subjects={currentCombo?.subjects}
          grade={selectedGrade}
          section={selectedSection}
          baselineData={baselineData}
          activitiesData={activitiesData}
          academicYear={academicYear}
          mappings={mappings}
          user={user}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 3: MY APPRAISAL
// ─────────────────────────────────────────────────────────────────
function AppraisalTab({ user, academicYear }: any) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => { fetchData(); }, [academicYear]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/appraisal/teacher/${user.id}?academic_year=${academicYear}`);
      setData(r.data);
    } catch { setData(null); }
    setLoading(false);
  };

  if (loading) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400"><p className="text-sm">Loading...</p></div>;
  if (!data) return (
    <div className="bg-white rounded-xl shadow p-10 text-center">
      <p className="text-4xl mb-3">📋</p>
      <p className="text-sm font-semibold text-gray-600">No appraisal found for {academicYear}</p>
      <p className="text-xs text-gray-400 mt-1">Your appraisal will appear here once the principal completes your evaluation.</p>
    </div>
  );

  const pct = n(data.overall_percentage || (data.overall_score ? data.overall_score * 100 : 0));
  const isNursery = !!(data.literacy_band || data.numeracy_band || n(data.literacy_score) > 0 || n(data.numeracy_score) > 0);

  const respCount = RESP_KEYS.filter(k => data[k]).length;
  const classes: string[] = user?.assigned_classes || [];
  const highestGrade = classes.reduce((best: string|null, g: string) => {
    if (!best) return g;
    return GRADE_ORDER_AP.indexOf(g) > GRADE_ORDER_AP.indexOf(best) ? g : best;
  }, null);
  const qualification: string|null = user?.appraisal_qualification || user?.qualification || null;
  const hike = calcHike(pct, respCount, !!(user?.over_salary_cap), highestGrade, qualification);

  const pctColor = pct >= 80 ? "#10b981" : pct >= 60 ? "#6366f1" : pct >= 40 ? "#f59e0b" : "#ef4444";

  type Section = { label: string; weight: string; score: number; max: number; comment: string | null; color: string };
  const sections: Section[] = isNursery
    ? [
        { label: "Literacy",            weight: "10%",   score: n(data.literacy_score),          max: 0.1,  comment: data.literacy_section_comment,          color: "bg-pink-50 border-pink-200" },
        { label: "Numeracy",            weight: "10%",   score: n(data.numeracy_score),          max: 0.1,  comment: data.numeracy_section_comment,          color: "bg-blue-50 border-blue-200" },
        { label: "Skills & Knowledge",  weight: "10%",   score: n(data.skills_score),            max: 0.1,  comment: data.skills_section_comment,            color: "bg-green-50 border-green-200" },
        { label: "Behaviour & Attitude",weight: "10%",   score: n(data.behaviour_score),         max: 0.1,  comment: data.behaviour_section_comment,         color: "bg-yellow-50 border-yellow-200" },
        { label: "Parents Feedback",    weight: "20%",   score: n(data.parents_feedback_score),  max: 0.2,  comment: data.parents_feedback_section_comment,  color: "bg-pink-50 border-pink-200" },
        { label: "Classroom Teaching",  weight: "20%",   score: n(data.classroom_score),         max: 0.2,  comment: data.classroom_section_comment,         color: "bg-purple-50 border-purple-200" },
        { label: "English Comm",        weight: "20%",   score: n(data.english_comm_score),      max: 0.2,  comment: data.english_comm_section_comment,      color: "bg-orange-50 border-orange-200" },
        { label: "Responsibilities",    weight: "Extra", score: n(data.responsibilities_score),  max: 0.05, comment: data.responsibilities_section_comment,  color: "bg-teal-50 border-teal-200" },
      ]
    : [
        { label: "Exam Marks",          weight: "50%",   score: n(data.exam_score),              max: 0.5,  comment: data.exam_section_comment,              color: "bg-blue-50 border-blue-200" },
        { label: "Skills & Knowledge",  weight: "10%",   score: n(data.skills_score),            max: 0.1,  comment: data.skills_section_comment,            color: "bg-green-50 border-green-200" },
        { label: "Behaviour & Attitude",weight: "10%",   score: n(data.behaviour_score),         max: 0.1,  comment: data.behaviour_section_comment,         color: "bg-yellow-50 border-yellow-200" },
        { label: "Parents Feedback",    weight: "10%",   score: n(data.parents_feedback_score),  max: 0.1,  comment: data.parents_feedback_section_comment,  color: "bg-pink-50 border-pink-200" },
        { label: "Classroom Teaching",  weight: "10%",   score: n(data.classroom_score),         max: 0.1,  comment: data.classroom_section_comment,         color: "bg-purple-50 border-purple-200" },
        { label: "English Comm",        weight: "5%",    score: n(data.english_comm_score),      max: 0.05, comment: data.english_comm_section_comment,      color: "bg-orange-50 border-orange-200" },
        { label: "Responsibilities",    weight: "5%",    score: n(data.responsibilities_score),  max: 0.05, comment: data.responsibilities_section_comment,  color: "bg-teal-50 border-teal-200" },
      ];

  return (
    <div className="max-w-2xl space-y-4">
      {/* Overall score header */}
      <div className="bg-white rounded-xl shadow p-5 flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-gray-800">{user?.name}</h2>
          <p className="text-sm text-gray-500">Appraisal Report — {academicYear}</p>
          {data.is_shared
            ? <span className="inline-block mt-1 text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">✅ Shared by Principal</span>
            : <span className="inline-block mt-1 text-xs px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-700 font-medium">⏳ Not yet shared</span>
          }
        </div>
        <div className="text-center">
          <p className="text-4xl font-bold" style={{ color: pctColor }}>{pct.toFixed(1)}%</p>
          <p className="text-xs text-gray-400 mt-0.5">Overall Score</p>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full mt-1 inline-block ${scoreBg(pct)}`}>{fmtPct(pct)}</span>
        </div>
      </div>

      {/* Salary Hike Card */}
      {pct > 0 ? (
        <div className="bg-white rounded-xl shadow p-5 border-l-4 border-green-500">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-gray-800">Your Salary Hike</h3>
              <p className="text-xs text-gray-400 mt-0.5">Based on your appraisal score</p>
            </div>
            <span className={`text-3xl font-bold ${hike.total >= 15 ? "text-green-600" : hike.total >= 10 ? "text-blue-600" : "text-orange-600"}`}>
              {hike.total}%
            </span>
          </div>
          <div className="bg-gray-50 rounded-lg p-3 text-xs space-y-1.5">
            <div className="flex justify-between text-gray-700">
              <span>Score <span className="font-semibold text-indigo-700">{pct.toFixed(1)}%</span> → Band: <span className="font-semibold">{hike.band}</span></span>
              <span className="font-semibold">Base: {hike.base}%</span>
            </div>
            {respCount > 0 && (
              <div className="flex justify-between text-gray-700">
                <span>Extra Responsibilities ({respCount} active)</span>
                <span className="font-semibold text-green-600">+ {hike.extra}%</span>
              </div>
            )}
            {hike.overCap && (
              <div className="flex justify-between text-orange-700">
                <span>Salary above grade cap — reduced (capping) rates applied</span>
                <span className="font-semibold">↓</span>
              </div>
            )}
            {hike.penalty > 0 && (
              <div className="flex justify-between text-red-700">
                <span>Qualification not met for this grade</span>
                <span className="font-semibold">− {hike.penalty}%</span>
              </div>
            )}
            <div className="border-t border-gray-200 pt-1.5 flex justify-between font-bold text-gray-800">
              <span>Total Hike</span>
              <span className={hike.total >= 15 ? "text-green-700" : hike.total >= 10 ? "text-blue-700" : "text-orange-700"}>{hike.total}%</span>
            </div>
          </div>
          <div className="mt-3 bg-indigo-50 rounded-lg p-3 text-xs text-indigo-700">
            <p className="font-semibold mb-1">How hike is calculated:</p>
            <p>• Score ≥ 81% → <strong>15%</strong> &nbsp;|&nbsp; 75–80% → <strong>12%</strong> &nbsp;|&nbsp; 61–74% → <strong>10%</strong> &nbsp;|&nbsp; 51–60% → <strong>8%</strong> &nbsp;|&nbsp; 50% → <strong>5%</strong></p>
            <p className="mt-0.5">• Taking up extra responsibilities adds <strong>+7%</strong> to your hike</p>
            <p className="mt-0.5">• Teaching a grade without the required qualification deducts <strong>−2%</strong></p>
            {hike.overCap && <p className="mt-0.5">• Salary above grade cap — reduced (capping) rates apply: 80%+ → 10%, 70–79% → 8%, 51–69% → 6%</p>}
          </div>
          {/* Improvement suggestion */}
          {!hike.overCap && (() => {
            if (pct >= 81) return (
              <div className="mt-3 bg-green-50 border border-green-200 rounded-lg p-3 text-xs text-green-800">
                <p className="font-semibold">🎉 You are in the highest hike band!</p>
                <p className="mt-0.5">Maintain your performance to keep the 15% hike next year too.</p>
              </div>
            );
            let needed = 0, nextHike = 0;
            if (pct >= 75) { needed = 81; nextHike = 15; }
            else if (pct >= 61) { needed = 75; nextHike = 12; }
            else if (pct >= 51) { needed = 61; nextHike = 10; }
            else if (pct >= 50) { needed = 51; nextHike = 8; }
            else { needed = 50; nextHike = 5; }
            const gap = (needed - pct).toFixed(1);
            return (
              <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800">
                <p className="font-semibold">💡 How to improve your hike:</p>
                <p className="mt-0.5">Improve your overall score by <strong>{gap}%</strong> (reach <strong>{needed}%</strong>) to unlock a <strong>{nextHike}% hike</strong>.</p>
                <p className="mt-1">Focus on sections where you scored below 80% — especially high-weight sections (Exam Marks 50%, Parents Feedback, Classroom Teaching).</p>
              </div>
            );
          })()}
        </div>
      ) : null}

      {/* Section-by-section report */}
      <div className="bg-white rounded-xl shadow overflow-hidden">
        <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-100">
          <h3 className="text-sm font-semibold text-indigo-800">Section-wise Breakdown</h3>
        </div>
        <div className="divide-y divide-gray-100">
          {sections.map((s, i) => {
            const sPct = s.max > 0 ? Math.min((s.score / s.max) * 100, 100) : 0;
            const barColor = sPct >= 80 ? "#10b981" : sPct >= 60 ? "#6366f1" : sPct >= 40 ? "#f59e0b" : "#ef4444";
            return (
              <div key={i} className={`p-4 ${s.color} border-l-4`}>
                <div className="flex items-center justify-between mb-1.5">
                  <div>
                    <span className="text-sm font-semibold text-gray-800">{s.label}</span>
                    <span className="ml-2 text-xs text-gray-400">({s.weight})</span>
                  </div>
                  <span className="text-sm font-bold text-gray-800">{sPct.toFixed(1)}%</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2 mb-2">
                  <div className="h-2 rounded-full transition-all" style={{ width: `${sPct}%`, backgroundColor: barColor }} />
                </div>
                {s.comment
                  ? <p className="text-xs text-gray-700 italic bg-white/70 rounded px-2 py-1 border border-white/80">💬 {s.comment}</p>
                  : <p className="text-xs text-gray-400 italic">No comment from principal.</p>
                }
              </div>
            );
          })}
        </div>
      </div>

      {/* Overall remarks */}
      {data.overall_remarks && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
          <h3 className="text-sm font-semibold text-indigo-800 mb-1">Principal's Overall Remarks</h3>
          <p className="text-sm text-indigo-700">{data.overall_remarks}</p>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB 5: MY BASELINE
// ─────────────────────────────────────────────────────────────────
function BaselineTab({ user, academicYear }: any) {
  const STAGE_ORDER = ["foundation","preparatory","middle","secondary"];
  const STAGE_LABELS: Record<string,string> = { foundation:"Foundation", preparatory:"Preparatory", middle:"Middle", secondary:"Secondary" };
  const STAGE_GRADE: Record<string,string> = { foundation:"Grade 2", preparatory:"Grade 5", middle:"Grade 8", secondary:"Grade 10" };
  const PROMOTION_THRESHOLD = 80;
  const DOMAIN_COLORS = ["#6366f1","#8b5cf6","#06b6d4","#10b981","#f59e0b","#ef4444","#ec4899","#84cc16"];

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubj, setActiveSubj] = useState<"literacy"|"numeracy">("literacy");
  const [lastUpdated, setLastUpdated] = useState<string>("");

  useEffect(() => { fetchData(); }, [academicYear]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/teacher/${user.id}?academic_year=${academicYear}`);
      setData(r.data);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch { setData(null); }
    setLoading(false);
  };

  if (loading) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Loading...</div>;
  if (!data?.assessments?.length) return (
    <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400">
      <p className="text-2xl mb-2">📊</p>
      <p className="text-sm font-medium">No baseline data found for {academicYear}.</p>
      <p className="text-xs mt-1">Your administrator will enter your assessment scores.</p>
    </div>
  );

  const assessments: any[] = data.assessments || [];

  // All assessments are now single records per round (subject field kept for compat)
  const allRounds = assessments.sort((a:any,b:any) => a.round > b.round ? 1 : -1);
  const latest = allRounds[allRounds.length - 1];

  const hasLit = allRounds.some((a:any) => a.literacy_scores && Object.keys(a.literacy_scores).length > 0);
  const hasNum = allRounds.some((a:any) => a.numeracy_scores && Object.keys(a.numeracy_scores).length > 0);
  const litRounds = allRounds.filter((a:any) => a.literacy_scores && Object.keys(a.literacy_scores).length > 0);
  const numRounds = allRounds.filter((a:any) => a.numeracy_scores && Object.keys(a.numeracy_scores).length > 0);
  const latestLit = litRounds[litRounds.length - 1];
  const latestNum = numRounds[numRounds.length - 1];

  const litAvg = latestLit?.literacy_total != null ? +latestLit.literacy_total : null;
  const numAvg = latestNum?.numeracy_total != null ? +latestNum.numeracy_total : null;
  const overall = latest?.overall_score != null ? +latest.overall_score : (litAvg !== null && numAvg !== null ? (litAvg+numAvg)/2 : (litAvg ?? numAvg ?? 0));

  // Get domain names from the subject-specific latest round, not the overall latest round
  const LIT_LABELS = latestLit?.literacy_scores ? Object.keys(latestLit.literacy_scores) : ["Listening","Speaking","Reading","Writing"];
  const NUM_LABELS = latestNum?.numeracy_scores ? Object.keys(latestNum.numeracy_scores) : ["Operations","Base 10","Measurement","Geometry"];
  const LIT_DOMAINS = LIT_LABELS; // same — now using names directly
  const NUM_DOMAINS = NUM_LABELS;

  const litStage = (latestLit?.gaps as any)?.lit_stage || latestLit?.stage || latest?.stage || "foundation";
  const numStage = (latestNum?.gaps as any)?.num_stage || latestNum?.stage || latest?.stage || "foundation";
  const litGrade = STAGE_GRADE[litStage];
  const numGrade = STAGE_GRADE[numStage];

  // Subject-wise promotion — read from gaps JSONB where we stored lit_promoted / num_promoted
  const litPromotedInfo = (latestLit?.gaps as any) || {};
  const numPromotedInfo = (latestNum?.gaps as any) || {};
  const litPromoted = litPromotedInfo.lit_promoted === true || latestLit?.promoted === true;
  const numPromoted = numPromotedInfo.num_promoted === true || latestNum?.promoted === true;
  const litPromotedTo = litPromotedInfo.lit_promoted_to || latestLit?.promoted_to_stage || null;
  const numPromotedTo = numPromotedInfo.num_promoted_to || latestNum?.promoted_to_stage || null;

  // Gaps = domains below 60% (using pct values from literacy_pct / numeracy_pct)
  const litGaps = hasLit && latestLit?.literacy_pct
    ? Object.entries(latestLit.literacy_pct).filter(([,v]) => (v as number) < 60).map(([d]) => d)
    : [];
  const numGaps = hasNum && latestNum?.numeracy_pct
    ? Object.entries(latestNum.numeracy_pct).filter(([,v]) => (v as number) < 60).map(([d]) => d)
    : [];

  // Stage progression per subject
  const getStageGroups = (rounds: any[], domains: string[]) => {
    const groups: Record<string, any[]> = {};
    rounds.forEach(r => {
      const s = r.stage || "foundation";
      if (!groups[s]) groups[s] = [];
      groups[s].push(r);
    });
    return groups;
  };

  // Chart data for a subject: one point per round using pct values
  const buildTrendData = (rounds: any[], domains: string[], labels: string[], pctKey: string) =>
    rounds.map((r:any, i:number) => {
      const pctObj = r[pctKey] || {};
      const obj: any = { name: `R${i+1}`, round: r.round };
      labels.forEach((l,j) => { obj[l] = +(pctObj[domains[j]] ?? pctObj[l] ?? 0); });
      const vals = labels.map(l => +(pctObj[l] ?? 0)).filter(v=>v>0);
      obj["Avg"] = vals.length ? +(vals.reduce((a,b)=>a+b,0)/vals.length).toFixed(1) : 0;
      return obj;
    });

  const litTrend = buildTrendData(litRounds, LIT_DOMAINS, LIT_LABELS, "literacy_pct");
  const numTrend = buildTrendData(numRounds, NUM_DOMAINS, NUM_LABELS, "numeracy_pct");

  const litStageGroups = getStageGroups(litRounds, LIT_DOMAINS);
  const numStageGroups = getStageGroups(numRounds, NUM_DOMAINS);

  const scoreBadge = (v: number) => v >= 80 ? "bg-green-100 text-green-800" : v >= 60 ? "bg-blue-100 text-blue-800" : v >= 40 ? "bg-yellow-100 text-yellow-800" : v > 0 ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-400";

  const SubjectCharts = ({ rounds, trend, domains, labels, stageGroups, subj, pctKey }: any) => {
    if (!rounds.length) return null;
    const latestRnd = rounds[rounds.length-1];
    const pctObj = latestRnd[pctKey] || {};
    const vals = labels.map((l:string) => +(pctObj[l] ?? 0)).filter((v:number)=>v>0);
    const avg = vals.length ? vals.reduce((a:number,b:number)=>a+b,0)/vals.length : 0;
    const rGaps = (latestRnd?.gaps as any) || {};
    const isLit = subj === "literacy";
    const promoted = isLit ? (rGaps.lit_promoted === true || latestRnd?.promoted === true) : (rGaps.num_promoted === true);
    const promotedTo = isLit ? (rGaps.lit_promoted_to || latestRnd?.promoted_to_stage) : rGaps.num_promoted_to;
    const currentStage = isLit ? (rGaps.lit_stage || latestRnd?.stage || "foundation") : (rGaps.num_stage || latestRnd?.stage || "foundation");
    const currentGrade = STAGE_GRADE[currentStage] || "Grade 2";

    return (
      <div className="space-y-4">
        {/* Stage journey */}
        <div className="flex gap-2 flex-wrap items-center">
          <span className="text-xs text-gray-500 font-medium">Stage Journey:</span>
          {STAGE_ORDER.map((s,i) => {
            const hasStage = !!stageGroups[s];
            const isCurrentStage = currentStage === s;
            const wasPromoted = rounds.some((r:any) => {
              const rg = (r.gaps as any) || {};
              return (isLit ? rg.lit_promoted : rg.num_promoted) && (isLit ? (rg.lit_stage || r.stage) : (rg.num_stage || r.stage)) === s;
            });
            return (
              <span key={s} className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                wasPromoted ? "bg-green-600 text-white border-green-600" :
                isCurrentStage ? "bg-indigo-600 text-white border-indigo-600" :
                hasStage ? "bg-gray-200 text-gray-600 border-gray-300" :
                "bg-gray-50 text-gray-300 border-gray-200"
              }`}>
                {STAGE_LABELS[s]} {wasPromoted ? "✓" : isCurrentStage ? "← now" : ""}
              </span>
            );
          })}
        </div>

        {/* Promotion banner */}
        {promoted && (
          <div className="bg-green-50 border border-green-300 rounded-xl p-3 flex items-center gap-3">
            <span className="text-2xl">🎉</span>
            <div>
              <p className="text-sm font-bold text-green-800">Stage Promoted!</p>
              <p className="text-xs text-green-600">Promoted to <strong>{STAGE_LABELS[promotedTo]||promotedTo}</strong> stage · Next assessment: {STAGE_GRADE[promotedTo?.toLowerCase()||"foundation"]} competencies</p>
            </div>
          </div>
        )}

        {/* Domain scores — latest round */}
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h4 className="text-xs font-bold text-gray-600 mb-3">Latest Round — {STAGE_LABELS[currentStage]||currentStage} Stage (Assessed on {currentGrade} competencies)</h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {labels.map((label:string) => {
              const val = +(pctObj[label] ?? 0);
              return (
                <div key={label} className={`rounded-lg p-3 text-center ${scoreBadge(val)}`}>
                  <div className="text-lg font-bold">{val > 0 ? val.toFixed(1)+"%" : "—"}</div>
                  <div className="text-xs mt-0.5">{label}</div>
                  {val > 0 && val < 60 && <div className="text-xs mt-0.5">⚠️ gap</div>}
                </div>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between">
            <span className="text-xs text-gray-500">Subject Average</span>
            <span className={`text-sm font-bold px-3 py-1 rounded-lg ${scoreBadge(avg)}`}>
              {avg > 0 ? avg.toFixed(1)+"%" : "—"} {avg >= 80 ? "🎉" : ""}
            </span>
          </div>
        </div>

        {/* Trend chart — only if 2+ rounds */}
        {trend.length >= 2 && (
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h4 className="text-xs font-bold text-gray-600 mb-3">Score Trend Across Rounds</h4>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={trend} margin={{ top:5, right:20, bottom:5, left:0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize:11 }} />
                <YAxis domain={[0,100]} tick={{ fontSize:11 }} tickFormatter={v=>`${v}%`} />
                <Tooltip formatter={(v:any)=>`${(+v).toFixed(1)}%`} />
                <Legend wrapperStyle={{ fontSize:11 }} />
                {/* 80% threshold line */}
                <Line type="monotone" dataKey="Avg" stroke="#6366f1" strokeWidth={3} dot={{ r:5 }} name="Avg" />
                {labels.map((l:string,i:number) => (
                  <Line key={l} type="monotone" dataKey={l} stroke={DOMAIN_COLORS[i]} strokeWidth={1.5} dot={{ r:3 }} strokeDasharray="4 2" />
                ))}
              </LineChart>
            </ResponsiveContainer>
            {/* 80% indicator */}
            <div className="mt-2 flex items-center gap-2 text-xs text-gray-500">
              <div className="w-6 h-0.5 bg-green-500"></div>
              <span>80% = Promotion threshold</span>
            </div>
          </div>
        )}

        {/* Per-domain bar chart */}
        {trend.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h4 className="text-xs font-bold text-gray-600 mb-3">Domain Breakdown (Latest Round)</h4>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={labels.map((l:string) => ({ domain:l, score: +(pctObj[l] ?? 0), threshold:80 }))} margin={{top:5,right:10,bottom:5,left:0}}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="domain" tick={{ fontSize:10 }} />
                <YAxis domain={[0,100]} tick={{ fontSize:10 }} tickFormatter={v=>`${v}%`} />
                <Tooltip formatter={(v:any)=>`${(+v).toFixed(1)}%`} />
                <Bar dataKey="score" radius={[4,4,0,0]}>
                  {labels.map((_:string,i:number) => {
                    const val = +(pctObj[labels[i]] ?? 0);
                    return <Cell key={i} fill={val >= 80 ? "#10b981" : val >= 60 ? "#6366f1" : val >= 40 ? "#f59e0b" : "#ef4444"} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 w-full max-w-3xl">
      {/* Header with refresh */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-gray-700">📊 My Baseline Assessment</h3>
          {lastUpdated && <p className="text-xs text-gray-400">Last synced: {lastUpdated}</p>}
        </div>
        <button onClick={fetchData} disabled={loading}
          className="px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-50 flex items-center gap-1 disabled:opacity-50">
          {loading ? "⏳" : "🔄"} Refresh
        </button>
      </div>
      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label:"Overall", val: overall > 0 ? overall.toFixed(1)+"%" : "—", color: scoreBadge(overall) },
          { label:"Lit Avg", val: litAvg !== null ? litAvg.toFixed(1)+"%" : "—", color: scoreBadge(litAvg||0) },
          { label:"Num Avg", val: numAvg !== null ? numAvg.toFixed(1)+"%" : "—", color: scoreBadge(numAvg||0) },
          { label:"Gaps", val: [...litGaps,...numGaps].length, color:"bg-orange-50 text-orange-800" },
        ].map(k => (
          <div key={k.label} className={`rounded-xl p-3 text-center border ${k.color}`}>
            <div className="text-xl font-bold">{k.val}</div>
            <div className="text-xs mt-0.5">{k.label}</div>
          </div>
        ))}
      </div>

      {/* Stage summary */}
      <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
        <h3 className="text-sm font-bold text-gray-700 mb-3">Current Stage</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {hasLit && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="text-xs text-blue-600 font-semibold mb-1">📖 Literacy</div>
              <div className="text-sm font-bold text-blue-800">{STAGE_LABELS[litStage]} Stage</div>
              <div className="text-xs text-blue-600">Assessed on {litGrade} competencies</div>
              {litPromoted && (
                <div className="text-xs text-green-700 font-bold mt-1 bg-green-50 rounded px-2 py-0.5">
                  🎉 Promoted to {litPromotedTo ? STAGE_LABELS[litPromotedTo] || litPromotedTo : "next stage"}
                </div>
              )}
            </div>
          )}
          {hasNum && (
            <div className="bg-purple-50 border border-purple-200 rounded-lg p-3">
              <div className="text-xs text-purple-600 font-semibold mb-1">🔢 Numeracy</div>
              <div className="text-sm font-bold text-purple-800">{STAGE_LABELS[numStage]} Stage</div>
              <div className="text-xs text-purple-600">Assessed on {numGrade} competencies</div>
              {numPromoted && (
                <div className="text-xs text-green-700 font-bold mt-1 bg-green-50 rounded px-2 py-0.5">
                  🎉 Promoted to {numPromotedTo ? STAGE_LABELS[numPromotedTo] || numPromotedTo : "next stage"}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Stage progression timeline — all rounds */}
      {allRounds.length > 1 && (
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
          <h3 className="text-sm font-bold text-gray-700 mb-3">📈 Stage Progression</h3>
          <div className="overflow-x-auto">
            <table className="text-xs border-collapse w-full" style={{minWidth:"400px"}}>
              <thead>
                <tr className="bg-indigo-700 text-white">
                  <th className="px-3 py-2 text-left">Subject</th>
                  {allRounds.map((r:any, i:number) => (
                    <th key={r.round} className="px-3 py-2 text-center">Round {i+1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-blue-50">
                  <td className="px-3 py-2 font-bold text-blue-700">📖 Literacy</td>
                  {allRounds.map((r:any, i:number) => {
                    const rGaps = (r.gaps as any) || {};
                    const stage = rGaps.lit_stage || r.stage || "foundation";
                    const promoted = rGaps.lit_promoted === true;
                    const promotedTo = rGaps.lit_promoted_to;
                    const pct = r.literacy_total != null ? +r.literacy_total : null;
                    return (
                      <td key={r.round} className="px-2 py-2 text-center">
                        <div className="text-xs capitalize font-medium text-blue-700">{STAGE_LABELS[stage]||stage}</div>
                        {pct !== null && <div className={`text-xs font-bold mt-0.5 px-1.5 py-0.5 rounded-full inline-block ${pct>=80?"bg-green-100 text-green-700":pct>=60?"bg-blue-100 text-blue-700":pct>=40?"bg-yellow-100 text-yellow-700":"bg-red-100 text-red-700"}`}>{pct.toFixed(1)}%</div>}
                        {promoted && <div className="text-green-600 font-bold text-xs mt-0.5">🎉 → {STAGE_LABELS[promotedTo]||promotedTo}</div>}
                      </td>
                    );
                  })}
                </tr>
                <tr className="bg-purple-50">
                  <td className="px-3 py-2 font-bold text-purple-700">🔢 Numeracy</td>
                  {allRounds.map((r:any, i:number) => {
                    const rGaps = (r.gaps as any) || {};
                    const stage = rGaps.num_stage || r.stage || "foundation";
                    const promoted = rGaps.num_promoted === true;
                    const promotedTo = rGaps.num_promoted_to;
                    const pct = r.numeracy_total != null ? +r.numeracy_total : null;
                    return (
                      <td key={r.round} className="px-2 py-2 text-center">
                        <div className="text-xs capitalize font-medium text-purple-700">{STAGE_LABELS[stage]||stage}</div>
                        {pct !== null && <div className={`text-xs font-bold mt-0.5 px-1.5 py-0.5 rounded-full inline-block ${pct>=80?"bg-green-100 text-green-700":pct>=60?"bg-blue-100 text-blue-700":pct>=40?"bg-yellow-100 text-yellow-700":"bg-red-100 text-red-700"}`}>{pct.toFixed(1)}%</div>}
                        {promoted && <div className="text-green-600 font-bold text-xs mt-0.5">🎉 → {STAGE_LABELS[promotedTo]||promotedTo}</div>}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Gap analysis */}
      {(litGaps.length > 0 || numGaps.length > 0) && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-4">
          <h3 className="text-sm font-bold text-orange-800 mb-2">⚠️ Gap Areas (below subject average)</h3>
          <div className="flex flex-wrap gap-2">
            {litGaps.map(g => <span key={g} className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">📖 {g}</span>)}
            {numGaps.map(g => <span key={g} className="px-3 py-1 bg-purple-100 text-purple-800 rounded-full text-xs font-medium">🔢 {g}</span>)}
          </div>
          <p className="text-xs text-orange-600 mt-2">These domains are below your subject average. Use AI Practice Paper to improve.</p>
        </div>
      )}

      {/* Subject tabs */}
      {hasLit && hasNum && (
        <div className="flex gap-2">
          {["literacy","numeracy"].map(s => (
            <button key={s} onClick={()=>setActiveSubj(s as any)}
              className={`px-4 py-2 text-sm rounded-lg font-medium border ${activeSubj===s?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
              {s === "literacy" ? "📖 Literacy" : "🔢 Numeracy"}
            </button>
          ))}
        </div>
      )}

      {/* Charts */}
      {(!hasLit || !hasNum || activeSubj === "literacy") && hasLit && (
        <SubjectCharts rounds={litRounds} trend={litTrend} domains={LIT_DOMAINS} labels={LIT_LABELS} stageGroups={litStageGroups} subj="literacy" pctKey="literacy_pct" />
      )}
      {(!hasLit || !hasNum || activeSubj === "numeracy") && hasNum && (
        <SubjectCharts rounds={numRounds} trend={numTrend} domains={NUM_DOMAINS} labels={NUM_LABELS} stageGroups={numStageGroups} subj="numeracy" pctKey="numeracy_pct" />
      )}

      {/* All rounds history table */}
      {assessments.length > 0 && (
        <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
            <h3 className="text-sm font-bold text-gray-700">All Rounds History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse" style={{minWidth:"600px"}}>
              <thead>
                <tr className="bg-indigo-700 text-white">
                  <th className="px-3 py-2 text-left">Round</th>
                  <th className="px-3 py-2 text-center">Subject</th>
                  <th className="px-3 py-2 text-center">Stage</th>
                  <th className="px-3 py-2 text-center">Date</th>
                  <th className="px-3 py-2 text-center">Avg</th>
                  <th className="px-3 py-2 text-center">Promoted?</th>
                </tr>
              </thead>
              <tbody>
                {assessments.map((a:any,i:number) => {
                  const domains = a.subject==="literacy" ? LIT_DOMAINS : NUM_DOMAINS;
                  const avg = domains.reduce((s:number,d:string)=>s + Number(a[d]||0),0)/domains.length;
                  return (
                    <tr key={a.id||i} className={`border-b border-gray-100 ${i%2===0?"bg-white":"bg-gray-50"}`}>
                      <td className="px-3 py-2 font-medium">{a.round?.replace("baseline_","R")}</td>
                      <td className="px-3 py-2 text-center">{a.subject==="literacy"?"📖 Literacy":"🔢 Numeracy"}</td>
                      <td className="px-3 py-2 text-center capitalize">{STAGE_LABELS[a.stage]||a.stage}</td>
                      <td className="px-3 py-2 text-center text-gray-500">{a.assessment_date||"—"}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`px-2 py-0.5 rounded font-bold ${scoreBadge(avg)}`}>{avg>0?avg.toFixed(1)+"%":"—"}</span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {a.promoted ? <span className="text-green-700 font-bold">🎉 → {a.promoted_to_stage}</span> : <span className="text-gray-400">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// PA/SA TAB — Marks Entry + Full Analysis (teacher's subjects only)
// ─────────────────────────────────────────────────────────────────
function PASATab({ user, mappings, academicYear }: any) {
  const EXAM_TYPES = ["FA1","FA2","SA1","FA3","FA4","SA2","Custom"];

  const allMappingsPasa: any[] = mappings?.mappings || [];
  const teacherSubjects: string[] = [...new Set(allMappingsPasa.map((m:any) => m.subject).filter(Boolean))] as string[];
  const isClassTeacher = !!(mappings?.is_class_teacher);
  const classGrade = mappings?.class_grade || "";
  const classSection = mappings?.class_section || "";

  // All unique grade+section combos the teacher has access to
  const allSections: { grade: string; section: string }[] = [...new Map([
    ...(classGrade && classSection ? [{ grade: classGrade, section: classSection }] : []),
    ...allMappingsPasa.filter((m: any) => m.grade && m.section).map((m: any) => ({ grade: m.grade, section: m.section })),
  ].map((s) => [`${s.grade}__${s.section}`, s])).values()];
  const defaultSection = allSections[0] || { grade: "", section: "" };

  const [subTab, setSubTab] = useState<"sheet"|"dashboard">("sheet");
  const [sheetSection, setSheetSection] = useState<{ grade: string; section: string }>(defaultSection);
  const [dashSection, setDashSection] = useState<{ grade: string; section: string }>(defaultSection);
  const [examType, setExamType] = useState("FA1");

  // Sheet state
  const [gradeSubjects, setGradeSubjects] = useState<Record<string,string[]>>({});
  const [students, setStudents] = useState<any[]>([]);
  const [configs, setConfigs] = useState<any[]>([]);
  const [maxMarks, setMaxMarks] = useState<Record<string,string>>({});
  const [marks, setMarks] = useState<Record<string,Record<string,string>>>({});
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [importingMarks,setImportingMarks]=useState(false);

  // Dashboard state
  const [dashData, setDashData] = useState<any>(null);
  const [dashExam, setDashExam] = useState("");
  const [loadingDash, setLoadingDash] = useState(false);

  const [msg, setMsg] = useState("");

  useEffect(() => { if (subTab==="dashboard") fetchDashboard(); }, [subTab, dashExam, academicYear, dashSection.grade, dashSection.section]);
  useEffect(() => {
    axios.get(`${API}/grade-subjects`).then(r => setGradeSubjects(r.data || {})).catch(() => {});
  }, []);
  useEffect(() => { if (sheetSection.grade && sheetSection.section) loadSheet(); }, [sheetSection.grade, sheetSection.section, examType, academicYear]);

  const subjects = teacherSubjects.filter(s => (gradeSubjects[sheetSection.grade] || []).includes(s));

  const loadSheet = async () => {
    setLoadingSheet(true);setMsg("");
    try {
      const [studentsRes, configsRes] = await Promise.all([
        axios.get(`${API}/students?grade=${encodeURIComponent(sheetSection.grade)}&section=${encodeURIComponent(sheetSection.section)}&academic_year=${academicYear}`),
        axios.get(`${API}/pasa/config/section?grade=${encodeURIComponent(sheetSection.grade)}&section=${encodeURIComponent(sheetSection.section)}&academic_year=${academicYear}`),
      ]);
      const sl = studentsRes.data || [];
      setStudents(sl);
      const relevantConfigs = (configsRes.data?.configs || []).filter((c:any)=>c.exam_type===examType);
      setConfigs(relevantConfigs);

      const mm: Record<string,string> = {};
      relevantConfigs.forEach((c:any)=>{ mm[c.subject] = String(c.total_marks); });
      setMaxMarks(mm);

      const im: Record<string,Record<string,string>> = {};
      sl.forEach((s:any)=>{ im[s.id] = {}; });
      await Promise.all(relevantConfigs.map(async (c:any) => {
        try {
          const r = await axios.get(`${API}/pasa/marks/entry?exam_config_id=${c.id}&grade=${encodeURIComponent(sheetSection.grade)}&section=${encodeURIComponent(sheetSection.section)}`);
          (r.data?.students||[]).forEach((rs:any)=>{
            if (!im[rs.student_id]) im[rs.student_id] = {};
            const existing = rs.existing_marks;
            if (!existing) return;
            if (existing.is_absent) { im[rs.student_id][c.subject] = "AB"; return; }
            const cs = (existing.competency_scores||[])[0];
            im[rs.student_id][c.subject] = cs?.marks_obtained!=null ? String(cs.marks_obtained) : "";
          });
        } catch {}
      }));
      setMarks(im);
    } catch { setMsg("❌ Failed to load sheet."); }
    setLoadingSheet(false);
  };

  const rowTotal = (sid:string) => {
    let obtained=0,maxSum=0,any=false;
    subjects.forEach(sub=>{
      const mm=+(maxMarks[sub]||0);
      if(!mm)return;
      const cell=marks[sid]?.[sub];
      if(cell===undefined||cell==="")return;
      if(cell.trim().toLowerCase().startsWith("ab"))return;
      const n=Number(cell);
      if(isNaN(n))return;
      obtained+=Math.min(n,mm);maxSum+=mm;any=true;
    });
    return{obtained,maxSum,pct:maxSum>0?+((obtained/maxSum)*100).toFixed(1):0,any};
  };

  const saveSheet = async () => {
    const activeSubjects = subjects.filter(sub=>+(maxMarks[sub]||0)>0);
    if (!activeSubjects.length) { setMsg("❌ Enter Max Marks for at least one subject column"); return; }
    setSavingSheet(true);
    try {
      for (const subject of activeSubjects) {
        const mmVal = +maxMarks[subject];
        const existing = configs.find((c:any)=>c.subject===subject);
        let configId = existing?.id;
        if (!existing || +existing.total_marks !== mmVal) {
          const competencies = [{ competency_id: "TOTAL", competency_code: subject, competency_name: subject, max_marks: mmVal }];
          const r = await axios.post(`${API}/pasa/config`,{
            teacher_id:user.id, teacher_name:user.name,
            subject, grade:sheetSection.grade, section:sheetSection.section,
            exam_type:examType, academic_year:academicYear, competencies,
          });
          configId = r.data?.config_id || configId;
        }
        if (!configId) continue;
        const entries = students.map((s:any)=>{
          const cell = marks[s.id]?.[subject] ?? "";
          const isAbsent = cell.trim().toLowerCase().startsWith("ab");
          const n = cell===""||isAbsent ? null : Math.min(Number(cell), mmVal);
          return {
            student_id:s.id, student_name:s.name, is_absent:isAbsent,
            competency_scores:[{ competency_id:"TOTAL", competency_code:subject, competency_name:subject,
              marks_obtained: isAbsent?null:(n!==null&&!isNaN(n)?n:null), max_marks:mmVal }],
          };
        });
        await axios.post(`${API}/pasa/marks`,{
          exam_config_id:configId, grade:sheetSection.grade, section:sheetSection.section,
          subject, exam_type:examType, academic_year:academicYear, teacher_id:user.id, entries,
        });
      }
      setMsg("✅ Sheet saved!");
      loadSheet();
    } catch { setMsg("❌ Save failed."); }
    setSavingSheet(false);setTimeout(()=>setMsg(""),3000);
  };

  const downloadMarksTemplate=async()=>{
    if(!students.length||!subjects.length)return;
    const XLSX=await import("xlsx");
    const header=["Student Name",...subjects.map(s=>`${s} (out of ${maxMarks[s]||"?"}) — AB if absent`)];
    const rows=students.map((s:any)=>[s.name,...subjects.map(()=>"")]);
    const ws=XLSX.utils.aoa_to_sheet([header,...rows]);
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Marks");
    const fname=`${sheetSection.grade}_${sheetSection.section}_${examType}_template.xlsx`.replace(/\s+/g,"_");
    XLSX.writeFile(wb,fname);
  };

  const importMarksFromExcel=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];
    if(!file)return;
    setImportingMarks(true);
    try{
      const XLSX=await import("xlsx");
      const buffer=await file.arrayBuffer();
      const wb=XLSX.read(buffer);
      const ws=wb.Sheets[wb.SheetNames[0]];
      const rows:any[][]=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
      if(rows.length<2){setMsg("❌ No data rows found in file");setImportingMarks(false);e.target.value="";return;}
      const headerRow=rows[0];
      const colSubject:Record<number,string>={};
      for(let c=1;c<headerRow.length;c++){
        const text=(headerRow[c]??"").toString().trim().toLowerCase();
        const match=subjects.find(sub=>text.startsWith(sub.toLowerCase()));
        if(match)colSubject[c]=match;
      }
      if(!Object.keys(colSubject).length){setMsg("❌ Couldn't match any columns to your subjects");setImportingMarks(false);e.target.value="";return;}
      const norm=(v:any)=>(v??"").toString().trim().toLowerCase();
      const byName:Record<string,any>={};
      students.forEach((s:any)=>{byName[norm(s.name)]=s;});
      const newMarks={...marks};
      let matchedRows=0;
      for(let i=1;i<rows.length;i++){
        const row=rows[i];
        const name=row[0];
        if(!name)continue;
        const stu=byName[norm(name)];
        if(!stu)continue;
        matchedRows++;
        if(!newMarks[stu.id])newMarks[stu.id]={};
        Object.entries(colSubject).forEach(([idx,sub])=>{
          const cell=row[+idx];
          if(cell===""||cell===null||cell===undefined)return;
          newMarks[stu.id][sub]=cell.toString().trim();
        });
      }
      setMarks(newMarks);
      setMsg(`✅ Imported ${matchedRows} of ${rows.length-1} rows — review below, then Save`);
    }catch{setMsg("❌ Couldn't read that file — is it a valid .xlsx/.xls?");}
    setImportingMarks(false);e.target.value="";setTimeout(()=>setMsg(""),6000);
  };

  const fetchDashboard = async () => {
    if (!dashSection.grade || !dashSection.section) return;
    setLoadingDash(true);setDashData(null);
    try {
      const et = dashExam?`&exam_type=${dashExam}`:"";
      const r = await axios.get(`${API}/pasa/dashboard/section?grade=${encodeURIComponent(dashSection.grade)}&section=${encodeURIComponent(dashSection.section)}&academic_year=${academicYear}${et}`);
      setDashData(r.data);
    } catch {}
    setLoadingDash(false);
  };

  if (!allSections.length) return (
    <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">
      <p className="text-2xl mb-2">📋</p>
      <p className="text-sm font-medium">No section assigned yet.</p>
      <p className="text-xs mt-1">Contact your admin to assign you as a class teacher or subject teacher to a section.</p>
    </div>
  );

  const SectionPicker = ({ value, onChange }: { value: { grade: string; section: string }; onChange: (v: { grade: string; section: string }) => void }) => (
    <select value={`${value.grade}__${value.section}`} onChange={e => { const [g, s] = e.target.value.split("__"); onChange({ grade: g, section: s }); }}
      className="border border-indigo-300 rounded px-2 py-1 text-xs text-indigo-800 bg-indigo-50 font-medium">
      {allSections.map(s => <option key={`${s.grade}__${s.section}`} value={`${s.grade}__${s.section}`}>{s.grade} — {s.section}</option>)}
    </select>
  );


  return (
    <div className="space-y-4">
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3">
        <p className="text-sm font-bold text-indigo-800">📝 PA/SA Marks — {academicYear}</p>
        <p className="text-xs text-indigo-600">Subject-wise marks · {academicYear}</p>
      </div>

      <div className="flex gap-2 flex-wrap">
        {[{id:"sheet",label:"✏️ Marks Entry"},{id:"dashboard",label:"📊 Dashboard"}].map(t=>(
          <button key={t.id} onClick={()=>setSubTab(t.id as any)}
            className={`px-4 py-2 text-sm rounded-lg font-medium ${subTab===t.id?"bg-indigo-600 text-white":"bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {msg&&<div className={`px-4 py-2 rounded text-sm border ${msg.startsWith("✅")?"bg-green-50 border-green-300 text-green-800":"bg-red-50 border-red-300 text-red-800"}`}>{msg}</div>}

      {/* SHEET TAB */}
      {subTab==="sheet"&&(
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4 flex gap-3 flex-wrap items-end">
            <div><label className="text-xs text-gray-500 block mb-1">Section</label>
              <SectionPicker value={sheetSection} onChange={setSheetSection} /></div>
            <div><label className="text-xs text-gray-500 block mb-1">Exam Type</label>
              <select value={examType} onChange={e=>setExamType(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                {EXAM_TYPES.map(t=><option key={t} value={t}>{t}</option>)}</select></div>
          </div>

          {loadingSheet&&<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Loading sheet...</div>}

          {!loadingSheet&&subjects.length===0&&(
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">
              No subject match between your assigned subjects and {sheetSection.grade || "this grade"}'s Subjects list.
            </div>
          )}

          {!loadingSheet&&subjects.length>0&&students.length===0&&(
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No students enrolled in this section for {academicYear}.</div>
          )}

          {!loadingSheet&&subjects.length>0&&students.length>0&&(
            <div className="space-y-3">
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-sm font-bold text-indigo-800">{examType} — {sheetSection.grade} {sheetSection.section}</p>
                  <p className="text-xs text-indigo-600">{students.length} students · set Max Marks per subject below, then enter marks</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button onClick={downloadMarksTemplate} className="px-3 py-2 bg-white border border-gray-300 text-gray-600 text-xs rounded-lg hover:bg-gray-50 font-medium">
                    ⬇ Download Template</button>
                  <label className="px-3 py-2 bg-white border border-gray-300 text-gray-600 text-xs rounded-lg hover:bg-gray-50 font-medium cursor-pointer">
                    {importingMarks?"Importing...":"📤 Import from Excel"}
                    <input type="file" accept=".xlsx,.xls" onChange={importMarksFromExcel} disabled={importingMarks} className="hidden" />
                  </label>
                  <button onClick={saveSheet} disabled={savingSheet} className="px-4 py-2 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 disabled:opacity-50 font-medium">
                    {savingSheet?"Saving...":"💾 Save Sheet"}
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-xl shadow overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-left sticky left-0 bg-indigo-700 min-w-[150px]">Student</th>
                        {subjects.map(sub=>(
                          <th key={sub} className="px-2 py-2 text-center min-w-[90px]">
                            <div className="text-xs font-medium">{sub}</div>
                            <input type="number" min={1} max={500} value={maxMarks[sub]||""} placeholder="Max"
                              onChange={e=>setMaxMarks(p=>({...p,[sub]:e.target.value}))}
                              className="mt-1 border border-indigo-300 rounded px-1 py-0.5 w-16 text-center text-xs text-gray-800" />
                          </th>
                        ))}
                        <th className="px-2 py-2 text-center min-w-[60px]">Total</th>
                        <th className="px-2 py-2 text-center min-w-[45px]">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s:any,i:number)=>{
                        const {obtained,maxSum,pct,any}=rowTotal(s.id);
                        return(
                          <tr key={s.id} className={i%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-2 font-medium text-gray-800 sticky left-0 bg-inherit">{s.name}</td>
                            {subjects.map(sub=>{
                              const hasMax=!!maxMarks[sub];
                              return(
                                <td key={sub} className="px-2 py-1 text-center">
                                  <input type="text" value={marks[s.id]?.[sub]??""}
                                    disabled={!hasMax}
                                    placeholder={hasMax?"":"set max"}
                                    onChange={e=>{
                                      const v=e.target.value;
                                      setMarks(p=>({...p,[s.id]:{...p[s.id],[sub]:v}}));
                                    }}
                                    className="border border-gray-300 rounded px-1 py-0.5 w-14 text-center disabled:bg-gray-100" />
                                </td>
                              );
                            })}
                            <td className="px-2 py-2 text-center font-bold">
                              {any?`${obtained}/${maxSum}`:<span className="text-gray-300 font-normal">—</span>}</td>
                            <td className="px-2 py-2 text-center">
                              {any&&<span className={`px-1 py-0.5 rounded text-xs font-bold ${pct>=80?"bg-green-100 text-green-700":pct>=60?"bg-blue-100 text-blue-700":pct>=40?"bg-yellow-100 text-yellow-700":"bg-red-100 text-red-700"}`}>{pct}%</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <button onClick={saveSheet} disabled={savingSheet} className="px-6 py-2.5 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 disabled:opacity-50 font-medium">
                {savingSheet?"Saving...":"💾 Save Sheet"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* DASHBOARD TAB */}
      {subTab==="dashboard"&&(
        <div className="space-y-4">
          <div className="flex gap-3 items-end flex-wrap">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Section</label>
              <SectionPicker value={dashSection} onChange={v=>{setDashSection(v);setDashData(null);}} />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Exam Type</label>
              <select value={dashExam} onChange={e=>setDashExam(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                <option value="">All Exams</option>
                {EXAM_TYPES.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <button onClick={fetchDashboard} className="px-3 py-1.5 bg-white border border-gray-300 rounded text-sm text-gray-600 hover:bg-gray-50">🔄 Refresh</button>
          </div>
          {loadingDash?(
            <div className="bg-white rounded-xl shadow p-8 text-center"><div className="inline-block w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>
          ):dashData&&(
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <KPICard label="Overall Average" value={`${dashData.overall_avg?.toFixed?.(1) ?? dashData.overall_avg}%`} color="border-indigo-500" />
                <KPICard label="Pass Rate (≥33%)" value={`${dashData.pass_rate ?? "—"}%`} color="border-green-500" />
                <KPICard label="Unique Students" value={dashData.unique_students_assessed} color="border-blue-500" />
                <KPICard label="Subjects" value={dashData.subjects?.length} color="border-gray-400" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between">
                  <div><p className="text-xs text-gray-500">🏆 Strongest Subject</p><p className="text-lg font-bold text-green-700">{dashData.strongest_subject?.subject}</p></div>
                  <p className="text-xl font-bold text-green-700">{dashData.strongest_subject?.avg?.toFixed?.(1)}%</p>
                </div>
                <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between">
                  <div><p className="text-xs text-gray-500">⚠️ Weakest Subject (suggested focus)</p><p className="text-lg font-bold text-red-700">{dashData.weakest_subject?.subject}</p></div>
                  <p className="text-xl font-bold text-red-700">{dashData.weakest_subject?.avg?.toFixed?.(1)}%</p>
                </div>
              </div>
              <div className="bg-white rounded-xl shadow p-4">
                <h3 className="text-sm font-bold text-gray-700 mb-3">Subject & Competency Overview</h3>
                {dashData.subjectSummary?.length===0?(
                  <p className="text-xs text-gray-400">No data yet. Enter marks first.</p>
                ):dashData.subjectSummary?.map((s:any)=>(
                  <div key={s.subject} className="mb-4">
                    <div className="flex items-center gap-3 mb-1">
                      <span className="text-xs font-medium text-gray-700 w-24 truncate">{s.subject}</span>
                      <div className="flex-1 bg-gray-100 rounded-full h-2">
                        <div className="bg-indigo-500 h-2 rounded-full" style={{width:`${s.avg_percentage}%`}}></div>
                      </div>
                      <span className="text-xs font-bold text-gray-700 w-20 text-right">{s.avg_percentage?.toFixed(1)}%</span>
                    </div>
                    {s.competency_avgs?.length>0&&(
                      <div className="ml-28 flex gap-2 flex-wrap">
                        {s.competency_avgs.map((c:any)=>(
                          <span key={c.code} className={`px-1.5 py-0.5 rounded text-xs ${c.avg<60?"bg-red-100 text-red-700":"bg-green-100 text-green-700"}`}>{c.code}: {c.avg?.toFixed(0)}%</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <AMETable ame={dashData.amePerStudent} title="A/M/E Report — Per Student (Overall Average)" />
              <AMESubjectTable bands={dashData.amePerSubject} />
              {dashData.examTypeTrend?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-bold text-gray-700 mb-3">📈 Trend Across Exam Types ({academicYear})</h3>
                  <div className="flex items-end gap-4 h-32">
                    {dashData.examTypeTrend.map((e:any)=>(
                      <div key={e.exam_type} className="flex-1 flex flex-col items-center justify-end h-full">
                        <span className="text-xs font-bold text-gray-700 mb-1">{e.avg?.toFixed(1)}%</span>
                        <div className="w-full bg-indigo-500 rounded-t" style={{height:`${Math.max(e.avg,2)}%`}}></div>
                        <span className="text-xs text-gray-500 mt-1">{e.exam_type}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white rounded-xl shadow overflow-hidden">
                  <div className="px-4 py-3 bg-green-50 border-b border-green-200"><h3 className="text-sm font-bold text-green-800">🏆 Toppers</h3></div>
                  <table className="w-full text-xs">
                    <thead><tr className="bg-gray-50 border-b"><th className="px-3 py-2 text-left">Student</th><th className="px-3 py-2 text-right">Avg %</th></tr></thead>
                    <tbody>{dashData.toppers?.map((s:any,i:number)=>(
                      <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                        <td className="px-3 py-2">{s.student_name}</td><td className="px-3 py-2 text-right font-bold text-green-700">{s.avg?.toFixed(1)}%</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <div className="bg-white rounded-xl shadow overflow-hidden">
                  <div className="px-4 py-3 bg-red-50 border-b border-red-200"><h3 className="text-sm font-bold text-red-800">⚠️ Needs Attention (below 33%)</h3></div>
                  {dashData.needsAttention?.length===0?(
                    <div className="p-4 text-center text-gray-400 text-sm">No students below the pass threshold 🎉</div>
                  ):(
                    <table className="w-full text-xs">
                      <thead><tr className="bg-gray-50 border-b"><th className="px-3 py-2 text-left">Student</th><th className="px-3 py-2 text-right">Avg %</th></tr></thead>
                      <tbody>{dashData.needsAttention?.map((s:any,i:number)=>(
                        <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                          <td className="px-3 py-2">{s.student_name}</td><td className="px-3 py-2 text-right font-bold text-red-700">{s.avg?.toFixed(1)}%</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  )}
                </div>
              </div>
              <MarkRangeFilter academicYear={academicYear} examType={dashExam} grade={dashSection.grade} section={dashSection.section} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// ACTIVITIES TAB — Create + Marks Entry + Coverage + Analysis
// ─────────────────────────────────────────────────────────────────
function ActivitiesTab({ user, mappings, academicYear }: any) {
  const ACTIVITY_TYPES = ["Individual","Group","Project","Assessment","Workshop","Other"];
  const LEVELS = ["Beginning","Developing","Approaching","Meeting","Exceeding","Proficient","Advanced","Mastery"];
  const LEVEL_COLOR: Record<string,string> = {
    Beginning:"bg-red-100 text-red-700", Developing:"bg-orange-100 text-orange-700",
    Approaching:"bg-yellow-100 text-yellow-700", Meeting:"bg-lime-100 text-lime-700",
    Exceeding:"bg-green-100 text-green-700", Proficient:"bg-teal-100 text-teal-700",
    Advanced:"bg-blue-100 text-blue-700", Mastery:"bg-purple-100 text-purple-700",
  };
  const GRADE_TO_STAGE: Record<string,string> = {
    "Pre-KG":"foundation","LKG":"foundation","UKG":"foundation",
    "Grade 1":"foundation","Grade 2":"foundation",
    "Grade 3":"preparatory","Grade 4":"preparatory","Grade 5":"preparatory",
    "Grade 6":"middle","Grade 7":"middle","Grade 8":"middle",
    "Grade 9":"secondary","Grade 10":"secondary",
  };
  const normalizeSubject = (s: string) => toCompetencySubject(s);

  const [subTab, setSubTab] = useState<"create"|"marks"|"report"|"coverage"|"analysis">("create");
  const [activities, setActivities] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [showForm, setShowForm] = useState(false);

  // Build teacher combos from mappings
  const allMappings: any[] = mappings?.mappings || [];
  const gradeSet = new Set<string>();
  const sectionsByGrade: Record<string,string[]> = {};
  const subjectSet = new Set<string>();
  allMappings.forEach((m: any) => {
    gradeSet.add(m.grade);
    if (m.subject) subjectSet.add(m.subject);
    if (!sectionsByGrade[m.grade]) sectionsByGrade[m.grade] = [];
    if (m.section && !sectionsByGrade[m.grade].includes(m.section)) sectionsByGrade[m.grade].push(m.section);
  });
  const allGrades = [...gradeSet].sort();
  const allSubjects = [...subjectSet].sort();

  // Create form state
  const [form, setForm] = useState({
    name: "", description: "", grade: allGrades[0]||"",
    sections: [] as string[], subject: allSubjects[0]||"",
    activity_type: "Individual", activity_date: new Date().toISOString().split("T")[0],
  });
  const [competencies, setCompetencies] = useState<any[]>([]);
  const [selectedComps, setSelectedComps] = useState<string[]>([]);
  // rubrics: { [competency_id]: { name: string, items: [{name:string, max_marks:number}] } }
  const [rubrics, setRubrics] = useState<Record<string,{name:string,items:{name:string,max_marks:number}[]}>>({});
  const [savingActivity, setSavingActivity] = useState(false);

  // Marks entry state
  const [marksFilterGrade, setMarksFilterGrade] = useState(allGrades[0]||"");
  const [marksFilterSection, setMarksFilterSection] = useState("");
  const [marksFilterSubject, setMarksFilterSubject] = useState("");
  const [selectedActivity, setSelectedActivity] = useState<any>(null);
  const [marksData, setMarksData] = useState<any>(null);
  // { student_id: { competency_id: { rubric_index: marks } } }
  const [localMarks, setLocalMarks] = useState<Record<string,Record<string,Record<string,number|null>>>>({});
  const [savingMarks, setSavingMarks] = useState(false);
  const [marksViewMode, setMarksViewMode] = useState(false);
  // Combined marks table (all activities for selected grade/section/subject)
  const [teacherCombined, setTeacherCombined] = useState<any>(null);
  const [teacherLocalMarks, setTeacherLocalMarks] = useState<Record<string,Record<string,Record<string,Record<string,number|null>>>>>({});
  const [teacherViewModeSet, setTeacherViewModeSet] = useState<Set<string>>(new Set());
  const [savingActivityId, setSavingActivityId] = useState<string|null>(null);

  // Coverage
  const [coverageGrade, setCoverageGrade] = useState("");
  const [coverage, setCoverage] = useState<any>(null);

  // Subject-wise report
  const [reportGrade, setReportGrade] = useState(allGrades[0]||"");
  const [reportSection, setReportSection] = useState("");
  const [reportData, setReportData] = useState<any>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [expandedActivity, setExpandedActivity] = useState<string|null>(null);

  useEffect(() => { fetchActivities(); }, [academicYear]);
  useEffect(() => {
    if (form.grade && form.subject) fetchCompetencies();
    setForm(p => ({ ...p, sections: [], }));
    setSelectedComps([]);
    setRubrics({});
  }, [form.grade, form.subject]);
  useEffect(() => { if (selectedActivity) { fetchMarksData(); setMarksViewMode(false); } }, [selectedActivity]);
  useEffect(()=>{
    if(marksFilterGrade&&marksFilterSection&&marksFilterSubject) fetchTeacherCombined();
    else setTeacherCombined(null);
  },[marksFilterGrade,marksFilterSection,marksFilterSubject,academicYear]);
  useEffect(() => { if (subTab==="coverage" && coverageGrade) fetchCoverage(); }, [subTab, coverageGrade]);
  useEffect(() => {
    if (subTab==="report") {
      const g = reportGrade || allGrades[0];
      const s = reportSection || (sectionsByGrade[g]||[])[0];
      if (g && s) fetchReport(g, s);
    }
  }, [subTab, reportGrade, reportSection]);

  const fetchActivities = async () => {
    try {
      const results = await Promise.all(allGrades.map(grade =>
        axios.get(`${API}/activities?academic_year=${academicYear}&grade=${encodeURIComponent(grade)}`).then(r=>r.data||[]).catch(()=>[])
      ));
      const merged = results.flat();
      const seen = new Set<string>();
      setActivities(merged.filter((a:any)=>{ if(seen.has(a.id))return false; seen.add(a.id); return true; }));
    } catch {}
  };

  const fetchCompetencies = async () => {
    try {
      const subNorm = normalizeSubject(form.subject);
      const stage = GRADE_TO_STAGE[form.grade]||"middle";
      let r = await axios.get(`${API}/activities/competencies?subject=${encodeURIComponent(subNorm)}&grade=${encodeURIComponent(form.grade)}`);
      let data = r.data?.competencies || r.data || [];
      if (!data.length) {
        r = await axios.get(`${API}/activities/competencies?subject=${encodeURIComponent(subNorm)}&stage=${encodeURIComponent(stage)}`);
        data = r.data?.competencies || r.data || [];
      }
      setCompetencies(data);
    } catch { setCompetencies([]); }
  };

  const fetchMarksData = async () => {
    if (!selectedActivity) return;
    try {
      const r = await axios.get(`${API}/activities/${selectedActivity.id}/marks?academic_year=${academicYear}`);
      setMarksData(r.data);
      // Initialize localMarks from existing data
      const init: Record<string,Record<string,Record<string,number|null>>> = {};
      (r.data?.students || []).forEach((s:any) => {
        init[s.student.id] = {};
        const cm = s.assessment?.competency_marks || {};
        (r.data?.rubrics || []).forEach((rub:any) => {
          init[s.student.id][rub.competency_id] = {};
          (rub.rubric_items||[]).forEach((_:any, i:number) => {
            init[s.student.id][rub.competency_id][String(i)] = cm[rub.competency_id]?.[String(i)] ?? null;
          });
        });
      });
      setLocalMarks(init);
    } catch {}
  };

  const fetchTeacherCombined = async () => {
    try {
      const r = await axios.get(`${API}/activities/combined-marks/${encodeURIComponent(marksFilterGrade)}/${encodeURIComponent(marksFilterSection)}/${encodeURIComponent(marksFilterSubject)}?academic_year=${academicYear}`);
      setTeacherCombined(r.data);
      const init: Record<string,Record<string,Record<string,Record<string,number|null>>>> = {};
      (r.data?.students||[]).forEach((s:any)=>{
        init[s.student_id]={};
        (r.data?.activities||[]).forEach((act:any)=>{
          init[s.student_id][act.id]={};
          const cm=s.activity_data?.[act.id]?.competency_marks||{};
          Object.entries(cm).forEach(([cid,rm]:[string,any])=>{
            init[s.student_id][act.id][cid]={};
            Object.entries(rm||{}).forEach(([idx,val]:[string,any])=>{ init[s.student_id][act.id][cid][idx]=val; });
          });
        });
      });
      setTeacherLocalMarks(init);
      setTeacherViewModeSet(new Set());
    } catch { setTeacherCombined(null); }
  };

  const updateTeacherMark = (studentId:string, activityId:string, compId:string, rubricIdx:string, value:number|null) => {
    setTeacherLocalMarks(prev=>({...prev,[studentId]:{...(prev[studentId]||{}),[activityId]:{...(prev[studentId]?.[activityId]||{}),[compId]:{...(prev[studentId]?.[activityId]?.[compId]||{}),[rubricIdx]:value}}}}));
  };

  const saveTeacherActivityMarks = async (activityId:string) => {
    if (!teacherCombined) return;
    setSavingActivityId(activityId);
    try {
      const entries=(teacherCombined.students||[]).map((s:any)=>({student_id:s.student_id,student_name:s.student_name,competency_marks:teacherLocalMarks[s.student_id]?.[activityId]||{}}));
      await axios.post(`${API}/activities/${activityId}/marks`,{academic_year:academicYear,entries});
      setMsg("✅ Marks saved");
      setTeacherViewModeSet(prev=>{const n=new Set(prev);n.add(activityId);return n;});
      fetchTeacherCombined();
    } catch { setMsg("❌ Error saving"); }
    setSavingActivityId(null);
    setTimeout(()=>setMsg(""),3000);
  };

  const pctBg = (pct:number) => pct>=76?"bg-green-100 text-green-800":pct>=51?"bg-blue-100 text-blue-800":pct>=36?"bg-yellow-100 text-yellow-800":pct>0?"bg-red-100 text-red-800":"bg-gray-100 text-gray-400";

  const fetchCoverage = async () => {
    if (!coverageGrade) return;
    try {
      const sec = sectionsByGrade[coverageGrade]?.[0];
      if (!sec) { setCoverage(null); return; }
      const r = await axios.get(`${API}/activities/coverage/section/${encodeURIComponent(coverageGrade)}/${encodeURIComponent(sec)}?academic_year=${academicYear}`);
      setCoverage(r.data);
    } catch { setCoverage(null); }
  };

  const toggleComp = (id: string) => {
    setSelectedComps(prev => {
      if (prev.includes(id)) {
        const next = prev.filter(x=>x!==id);
        setRubrics(r => { const n={...r}; delete n[id]; return n; });
        return next;
      }
      // Add with default empty rubric
      const comp = competencies.find(c=>c.id===id);
      setRubrics(r => ({...r, [id]: { name: comp?.name||comp?.description||"", items:[{name:"",max_marks:0}] }}));
      return [...prev, id];
    });
  };

  const addRubricItem = (compId: string) => {
    setRubrics(r => ({...r, [compId]: {...r[compId], items:[...r[compId].items, {name:"",max_marks:0}]}}));
  };

  const removeRubricItem = (compId: string, idx: number) => {
    setRubrics(r => ({...r, [compId]: {...r[compId], items: r[compId].items.filter((_,i)=>i!==idx)}}));
  };

  const updateRubricItem = (compId: string, idx: number, field: "name"|"max_marks", value: any) => {
    setRubrics(r => {
      const items = [...r[compId].items];
      items[idx] = {...items[idx], [field]: field==="max_marks"?+value:value};
      return {...r, [compId]: {...r[compId], items}};
    });
  };

  const totalMaxMarks = selectedComps.reduce((sum, cid) => {
    return sum + (rubrics[cid]?.items||[]).reduce((s,item)=>s+(+item.max_marks||0),0);
  }, 0);

  const saveActivity = async () => {
    if (!form.name||!form.grade||!form.subject||!form.sections.length) {
      setMsg("❌ Name, Grade, Subject and at least one Section are required"); setTimeout(()=>setMsg(""),3000); return;
    }
    if (!selectedComps.length) {
      setMsg("❌ Select at least one competency"); setTimeout(()=>setMsg(""),3000); return;
    }
    // Validate rubrics - each selected competency needs at least one filled rubric
    for (const cid of selectedComps) {
      const rub = rubrics[cid];
      const filled=(rub?.items||[]).filter(item=>item.name.trim()&&+item.max_marks>0);
      if (!filled.length) { setMsg("❌ Each selected competency needs at least one rubric with a name and marks > 0"); setTimeout(()=>setMsg(""),3000); return; }
    }
    setSavingActivity(true);
    try {
      const stage = GRADE_TO_STAGE[form.grade]||"middle";
      const rubricsArr = selectedComps.map(cid => {
        const comp = competencies.find(c=>c.id===cid);
        return {
          competency_id: cid,
          competency_code: comp?.code||comp?.competency_code||"",
          competency_name: comp?.name||comp?.description||"",
          rubric_items: (rubrics[cid]?.items||[]).filter(item=>item.name.trim()||+item.max_marks>0),
        };
      });
      const res = await axios.post(`${API}/activities`, {
        ...form, stage, academic_year: academicYear, created_by: user?.id, teacher_name: user?.name, role: user?.role,
        sections: form.sections,
        competency_mappings: selectedComps,
        rubrics: rubricsArr,
      });
      const skipped = res.data?.skipped_sections || [];
      setMsg(skipped.length
        ? `✅ Created for ${res.data.created_count} section(s). ⚠️ Already exists in: ${skipped.join(", ")}`
        : `✅ Activity created for ${res.data.created_count} section(s)`);
      setShowForm(false);
      setSelectedComps([]); setRubrics({});
      setForm(p=>({...p, name:"", description:"", sections:[], }));
      fetchActivities();
    } catch { setMsg("❌ Error creating activity"); }
    setSavingActivity(false);
    setTimeout(()=>setMsg(""),3000);
  };

  const fetchReport = async (g: string, s: string) => {
    setLoadingReport(true); setReportData(null);
    try {
      const r = await axios.get(`${API}/activities/report/subject-wise/${encodeURIComponent(g)}/${encodeURIComponent(s)}?academic_year=${academicYear}`);
      setReportData(r.data);
    } catch {}
    setLoadingReport(false);
  };

    const deleteActivity = async (id: string) => {
    if (!confirm("Delete this activity?")) return;
    try { await axios.delete(`${API}/activities/${id}`); setMsg("✅ Deleted"); fetchActivities(); } catch { setMsg("❌ Error"); }
    setTimeout(()=>setMsg(""),3000);
  };

  const updateMark = (studentId: string, compId: string, rubricIdx: string, value: number|null) => {
    setLocalMarks(prev => ({
      ...prev,
      [studentId]: { ...(prev[studentId]||{}),
        [compId]: { ...(prev[studentId]?.[compId]||{}), [rubricIdx]: value }
      }
    }));
  };

  const calcStudentTotal = (studentId: string) => {
    if (!marksData?.rubrics) return { obtained: 0, max: 0, pct: 0 };
    let obtained = 0; let max = 0;
    marksData.rubrics.forEach((rub:any) => {
      (rub.rubric_items||[]).forEach((item:any, i:number) => {
        max += +(item.max_marks||0);
        obtained += +(localMarks[studentId]?.[rub.competency_id]?.[String(i)]||0);
      });
    });
    const pct = max > 0 ? +((obtained/max)*100).toFixed(1) : 0;
    return { obtained, max, pct };
  };

  const getLevel = (pct: number) => {
    if (pct>=95) return "Mastery";
    if (pct>=86) return "Advanced";
    if (pct>=76) return "Proficient";
    if (pct>=66) return "Exceeding";
    if (pct>=51) return "Meeting";
    if (pct>=36) return "Approaching";
    if (pct>=21) return "Developing";
    return "Beginning";
  };

  const saveMarks = async () => {
    if (!marksData||!selectedActivity) return;
    setSavingMarks(true);
    try {
      const entries = (marksData.students||[]).map((s:any) => ({
        student_id: s.student.id,
        student_name: s.student.name,
        competency_marks: localMarks[s.student.id] || {},
      }));
      await axios.post(`${API}/activities/${selectedActivity.id}/marks`, { academic_year: academicYear, entries });
      setMsg("✅ Marks saved!"); fetchMarksData();
      setMarksViewMode(true);
    } catch { setMsg("❌ Error saving marks"); }
    setSavingMarks(false);
    setTimeout(()=>setMsg(""),3000);
  };

  if (!allGrades.length) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">No subject assignments found. Contact admin.</div>;

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap overflow-x-auto pb-1">
        {[{id:"create",label:"📋 Activities"},{id:"marks",label:"✏️ Marks Entry"},{id:"report",label:"📑 Subject Report"},{id:"coverage",label:"📊 Coverage"},{id:"analysis",label:"📈 Analysis"}].map(t=>(
          <button key={t.id} onClick={()=>setSubTab(t.id as any)}
            className={`px-4 py-2 text-sm rounded-lg font-medium border ${subTab===t.id?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>{t.label}</button>
        ))}
      </div>
      {msg&&<div className={`px-4 py-2 rounded text-sm border ${msg.startsWith("✅")?"bg-green-50 border-green-300 text-green-800":"bg-red-50 border-red-300 text-red-800"}`}>{msg}</div>}

      {/* ── CREATE ── */}
      {subTab==="create"&&(
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={()=>setShowForm(!showForm)} className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 font-medium">
              {showForm?"✕ Cancel":"+ Create Activity"}
            </button>
          </div>
          {showForm&&(
            <div className="bg-white rounded-xl shadow border border-gray-200 p-5 space-y-5">
              <h3 className="text-sm font-bold text-gray-700">New Activity</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2"><label className="text-xs text-gray-500 block mb-1">Activity Name *</label>
                  <input value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))} placeholder="e.g. Story Writing" className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" /></div>
                <div><label className="text-xs text-gray-500 block mb-1">Grade *</label>
                  <select value={form.grade} onChange={e=>setForm(p=>({...p,grade:e.target.value}))} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                    {allGrades.map(g=><option key={g} value={g}>{g}</option>)}</select></div>
                <div><label className="text-xs text-gray-500 block mb-1">Subject *</label>
                  <select value={form.subject} onChange={e=>setForm(p=>({...p,subject:e.target.value,}))} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                    {allSubjects.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
                <div><label className="text-xs text-gray-500 block mb-1">Activity Type</label>
                  <select value={form.activity_type} onChange={e=>setForm(p=>({...p,activity_type:e.target.value}))} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                    {ACTIVITY_TYPES.map(t=><option key={t} value={t}>{t}</option>)}</select></div>
                <div><label className="text-xs text-gray-500 block mb-1">Date</label>
                  <input type="date" value={form.activity_date} onChange={e=>setForm(p=>({...p,activity_date:e.target.value}))} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" /></div>
              </div>

              {/* Sections */}
              <div>
                <label className="text-xs text-gray-500 block mb-1 font-semibold">
                  Sections * ({form.sections.length} selected)
                  <button onClick={()=>setForm(p=>({...p,sections:sectionsByGrade[form.grade]||[]}))} className="ml-2 text-indigo-600 hover:underline text-xs font-normal">All</button>
                  <button onClick={()=>setForm(p=>({...p,sections:[]}))} className="ml-2 text-gray-400 hover:underline text-xs font-normal">Clear</button>
                </label>
                <div className="flex flex-wrap gap-2">
                  {(sectionsByGrade[form.grade]||[]).map(s=>(
                    <button key={s} onClick={()=>setForm(p=>({...p,sections:p.sections.includes(s)?p.sections.filter(x=>x!==s):[...p.sections,s]}))}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${form.sections.includes(s)?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>{s}</button>
                  ))}
                </div>
              </div>

              {/* Competency & Rubric unified table */}
              {competencies.length===0
                ? <p className="text-xs text-gray-400 italic">No competencies found. Add them in Admin → Competency Registry.</p>
                : (() => {
                  const tcDomains=[...new Set(competencies.map((c:any)=>c.domain||"General"))] as string[];
                  const tcDomColor: Record<string,string>={};
                  const TC_COLORS=["#6366f1","#f59e0b","#10b981","#ef4444","#8b5cf6","#06b6d4","#f97316","#ec4899","#84cc16","#14b8a6"];
                  tcDomains.forEach((d,i)=>{tcDomColor[d]=TC_COLORS[i%TC_COLORS.length];});
                  const grandTotal=selectedComps.reduce((sum,cid)=>sum+(rubrics[cid]?.items||[]).reduce((s,item)=>s+(+item.max_marks||0),0),0);
                  return (
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-semibold text-gray-700">
                          Competency &amp; Rubric Setup
                          <span className="ml-2 text-gray-400 font-normal">({competencies.length} available)</span>
                        </label>
                        {selectedComps.length>0&&(
                          <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-200">
                            {selectedComps.length} selected · Total: {grandTotal} marks
                          </span>
                        )}
                      </div>
                      <div className="overflow-x-auto border border-gray-200 rounded-xl shadow-sm">
                        <table className="text-xs border-collapse w-full">
                          <thead>
                            <tr className="bg-indigo-700 text-white text-left">
                              <th className="px-2 py-2 w-8 text-center">✓</th>
                              <th className="px-3 py-2 min-w-[75px]">CG No.</th>
                              <th className="px-2 py-2 min-w-[100px]">Domain</th>
                              <th className="px-2 py-2 min-w-[220px]">Competency</th>
                              <th className="px-3 py-2 border-l border-indigo-600 min-w-[380px]">Rubrics (Name · /Max marks)</th>
                              <th className="px-2 py-2 text-center border-l border-indigo-600 min-w-[55px]">Total</th>
                              <th className="px-2 py-2 text-center min-w-[70px]">Coverage</th>
                            </tr>
                          </thead>
                          <tbody>
                            {competencies.map((c:any,idx:number)=>{
                              const checked=selectedComps.includes(c.id);
                              const rub=rubrics[c.id];
                              const items=rub?.items||[];
                              const compTotal=checked?items.reduce((s,item)=>s+(+item.max_marks||0),0):0;
                              const usedIn=activities.filter(a=>(a.rubrics||[]).some((r:any)=>r.competency_id===c.id)).length;
                              const domColor=tcDomColor[c.domain||"General"]||"#6366f1";
                              return (
                                <tr key={c.id} className={`border-b border-gray-100 align-top ${checked?"bg-indigo-50":idx%2===0?"bg-white":"bg-gray-50"} hover:bg-indigo-50 transition-colors`}>
                                  <td className="px-2 pt-3 text-center">
                                    <input type="checkbox" checked={checked} onChange={()=>toggleComp(c.id)} className="w-4 h-4 accent-indigo-600 cursor-pointer"/>
                                  </td>
                                  <td className="px-3 pt-3 font-mono font-bold text-indigo-700 whitespace-nowrap">{c.code||c.competency_code||"—"}</td>
                                  <td className="px-2 pt-3">
                                    <span className="px-1.5 py-0.5 rounded text-white font-medium leading-tight" style={{backgroundColor:domColor,fontSize:"10px",display:"inline-block"}}>
                                      {c.domain||"General"}
                                    </span>
                                  </td>
                                  <td className="px-2 py-2 text-gray-700">{c.name||c.description||""}</td>
                                  <td className="px-3 py-2 border-l border-gray-100">
                                    {checked ? (
                                      <div className="space-y-1.5">
                                        {items.map((item,i)=>(
                                          <div key={i} className="flex items-center gap-1.5">
                                            <span className="text-gray-400 w-5 shrink-0 text-right">{i+1}.</span>
                                            <input value={item.name}
                                              onChange={e=>{const its=[...items];its[i]={...its[i],name:e.target.value};setRubrics(r=>({...r,[c.id]:{...(r[c.id]||{name:"",items:[]}),items:its}}));}}
                                              placeholder="Rubric name"
                                              className="border border-gray-300 rounded px-2 py-0.5 text-xs flex-1 bg-white min-w-[140px]"/>
                                            <input type="number" min={0} value={item.max_marks||""}
                                              onChange={e=>{const its=[...items];its[i]={...its[i],max_marks:+e.target.value};setRubrics(r=>({...r,[c.id]:{...(r[c.id]||{name:"",items:[]}),items:its}}));}}
                                              placeholder="0"
                                              className="border border-gray-300 rounded px-1.5 py-0.5 text-xs w-14 text-center bg-white"/>
                                            <span className="text-gray-400 text-xs shrink-0">marks</span>
                                            {items.length>1&&(
                                              <button onClick={()=>{const its=items.filter((_,j)=>j!==i);setRubrics(r=>({...r,[c.id]:{...(r[c.id]||{name:"",items:[]}),items:its}}));}}
                                                className="text-red-400 hover:text-red-600 text-xs leading-none shrink-0">✕</button>
                                            )}
                                          </div>
                                        ))}
                                        <button onClick={()=>setRubrics(r=>({...r,[c.id]:{...(r[c.id]||{name:"",items:[]}),items:[...items,{name:"",max_marks:0}]}}))}
                                          className="text-xs text-indigo-600 hover:text-indigo-800 font-medium mt-0.5">+ Add Rubric</button>
                                      </div>
                                    ) : (
                                      <span className="text-gray-300 italic">— select to add rubrics —</span>
                                    )}
                                  </td>
                                  <td className={`px-2 pt-3 text-center font-bold border-l border-gray-100 ${checked?"text-indigo-700":"text-gray-300"}`}>
                                    {checked?compTotal:"—"}
                                  </td>
                                  <td className="px-2 pt-3 text-center">
                                    {usedIn>0
                                      ?<span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded-full font-medium" style={{fontSize:"10px"}}>{usedIn} act.</span>
                                      :<span className="text-gray-300">—</span>}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          {selectedComps.length>0&&(
                            <tfoot>
                              <tr className="bg-indigo-50 border-t-2 border-indigo-200">
                                <td colSpan={4} className="px-3 py-2 font-bold text-indigo-700 text-xs">{selectedComps.length} competency(ies) selected</td>
                                <td colSpan={3} className="px-3 py-2 font-bold text-indigo-700 text-xs text-right">Grand Total: {grandTotal} marks</td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </div>
                  );
                })()
              }

              <div><label className="text-xs text-gray-500 block mb-1">Description (optional)</label>
                <textarea value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))} rows={2} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" /></div>

              <div className="flex gap-2 pt-2 border-t border-gray-100">
                <button onClick={saveActivity} disabled={savingActivity} className="px-5 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 font-semibold disabled:opacity-50">
                  {savingActivity?"Saving...":"💾 Save Activity"}
                </button>
                <button onClick={()=>setShowForm(false)} className="px-4 py-2 border border-gray-300 text-gray-600 text-sm rounded-lg hover:bg-gray-50">Cancel</button>
              </div>
            </div>
          )}

          {/* Activities list — table grouped by subject */}
          <div className="bg-white rounded-xl shadow overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-700">Activities — {activities.length} total</h3>
              <div className="flex gap-2 text-xs text-gray-500">
                <span>{[...new Set(activities.map((a:any)=>a.grade))].join(", ")}</span>
              </div>
            </div>
            {activities.length===0
              ? <p className="text-sm text-gray-400 text-center py-8">No activities yet. Create one above.</p>
              : (() => {
                  // Group by subject
                  const bySubject: Record<string,any[]> = {};
                  activities.forEach((a:any) => {
                    const sub = a.subject||"General";
                    if (!bySubject[sub]) bySubject[sub] = [];
                    bySubject[sub].push(a);
                  });
                  return (
                    <div>
                      {Object.entries(bySubject).map(([subject, acts]:[string,any[]])=>(
                        <div key={subject}>
                          {/* Subject header */}
                          <div className="px-4 py-2 bg-indigo-50 border-y border-indigo-100 flex items-center justify-between">
                            <span className="text-xs font-bold text-indigo-700 uppercase tracking-wide">{subject}</span>
                            <span className="text-xs text-indigo-500">{acts.length} activities · {acts.reduce((s,a)=>(a.competency_mappings||[]).length+s,0)} competency mappings</span>
                          </div>
                          {/* Activities table */}
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-gray-50 text-gray-500 border-b border-gray-100">
                                <th className="px-4 py-2 text-left font-medium">Activity Name</th>
                                <th className="px-3 py-2 text-left font-medium">Grade · Section</th>
                                <th className="px-3 py-2 text-left font-medium">Type</th>
                                <th className="px-3 py-2 text-left font-medium">Date</th>
                                <th className="px-3 py-2 text-left font-medium">Competencies</th>
                                <th className="px-3 py-2 text-center font-medium">Max Marks</th>
                                <th className="px-3 py-2 text-center font-medium">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {acts.map((a:any, idx:number)=>(
                                <tr key={a.id} className={`border-b border-gray-50 ${idx%2===0?"bg-white":"bg-gray-50"} hover:bg-indigo-50 transition-colors`}>
                                  <td className="px-4 py-2.5 font-medium text-gray-800">{a.name}</td>
                                  <td className="px-3 py-2.5 text-gray-500">{a.grade} · {a.section}</td>
                                  <td className="px-3 py-2.5">
                                    <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-xs">{a.activity_type}</span>
                                  </td>
                                  <td className="px-3 py-2.5 text-gray-500">{a.activity_date||"-"}</td>
                                  <td className="px-3 py-2.5">
                                    <div className="flex flex-wrap gap-1">
                                      {((a.rubrics||[]) as any[]).slice(0,3).map((r:any)=>(
                                        <span key={r.competency_id} className="px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded text-xs border border-indigo-100">
                                          {r.competency_code}
                                        </span>
                                      ))}
                                      {(a.rubrics||[]).length>3&&(
                                        <span className="px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded text-xs">+{(a.rubrics||[]).length-3}</span>
                                      )}
                                      {!(a.rubrics||[]).length&&(a.competency_mappings||[]).length>0&&(
                                        <span className="text-xs text-gray-400">{(a.competency_mappings||[]).length} mapped</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5 text-center font-bold text-indigo-700">{a.total_max_marks||0}</td>
                                  <td className="px-3 py-2.5 text-center">
                                    <div className="flex gap-1 justify-center">
                                      <button onClick={()=>{setSelectedActivity(a);setSubTab("marks");}}
                                        className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded hover:bg-indigo-200 font-medium">✏️ Marks</button>
                                      <button onClick={()=>deleteActivity(a.id)}
                                        className="px-2 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200">🗑️</button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  );
                })()
            }
          </div>
        </div>
      )}

      {/* ── MARKS ENTRY ── */}
      {subTab==="marks"&&(
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4 flex gap-3 flex-wrap items-end">
            <div><label className="text-xs text-gray-500 block mb-1">Grade</label>
              <select value={marksFilterGrade} onChange={e=>{setMarksFilterGrade(e.target.value);setMarksFilterSection("");setMarksFilterSubject("");setTeacherCombined(null);}}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                <option value="">Select Grade</option>
                {allGrades.map(g=><option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-gray-500 block mb-1">Section</label>
              <select value={marksFilterSection} onChange={e=>{setMarksFilterSection(e.target.value);setTeacherCombined(null);}}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                <option value="">Select Section</option>
                {(sectionsByGrade[marksFilterGrade]||[]).map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-gray-500 block mb-1">Subject</label>
              <select value={marksFilterSubject} onChange={e=>setMarksFilterSubject(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                <option value="">Select Subject</option>
                {allSubjects.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          {teacherCombined&&(()=>{
            const sortedActs=[...(teacherCombined.activities||[])].filter((a:any)=>(a.rubrics||[]).length>0).sort((a:any,b:any)=>new Date(b.activity_date).getTime()-new Date(a.activity_date).getTime());
            if(!sortedActs.length) return <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No activities found for this grade/section/subject</div>;
            const actSpan=(a:any)=>(a.rubrics||[]).reduce((s:number,r:any)=>s+(r.rubric_items||[]).length+1,0)+1;
            return (
              <div className="space-y-4">
                {/* Combined marks table */}
                <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
                  <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-200">
                    <p className="text-sm font-bold text-indigo-800">Marks Entry — {marksFilterSubject} · {marksFilterGrade} · {marksFilterSection}</p>
                    <p className="text-xs text-indigo-600">{sortedActs.length} activities · {(teacherCombined.students||[]).length} students · Most recent first · Student name is frozen</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="text-xs border-collapse">
                      <thead className="sticky top-0 z-20">
                        <tr className="bg-indigo-700 text-white">
                          <th rowSpan={2} className="px-3 py-2 text-left sticky left-0 z-30 bg-indigo-700 min-w-[160px] border-r border-indigo-500">Student</th>
                          {sortedActs.map((activity:any)=>{
                            const isView=teacherViewModeSet.has(activity.id);
                            const isSaving=savingActivityId===activity.id;
                            return (
                              <th key={activity.id} colSpan={actSpan(activity)} className="px-2 py-1.5 border-l border-indigo-500 text-center">
                                <div className="flex items-center justify-between gap-2 flex-nowrap px-1">
                                  <span className="font-bold truncate max-w-[130px]">{activity.name}</span>
                                  <span className="text-indigo-300 whitespace-nowrap shrink-0">{activity.activity_date}</span>
                                  {isView?(
                                    <button onClick={()=>setTeacherViewModeSet(prev=>{const n=new Set(prev);n.delete(activity.id);return n;})}
                                      className="px-2 py-0.5 bg-indigo-500 hover:bg-indigo-400 rounded whitespace-nowrap shrink-0">✏️ Edit</button>
                                  ):(
                                    <button onClick={()=>saveTeacherActivityMarks(activity.id)} disabled={!!savingActivityId}
                                      className="px-2 py-0.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 rounded whitespace-nowrap shrink-0">{isSaving?"...":"💾 Save"}</button>
                                  )}
                                </div>
                              </th>
                            );
                          })}
                          <th rowSpan={2} className="px-2 py-2 text-center border-l border-indigo-400 bg-indigo-900 min-w-[60px]">Grand<br/>Total</th>
                          <th rowSpan={2} className="px-2 py-2 text-center bg-indigo-900 min-w-[48px]">%</th>
                          <th rowSpan={2} className="px-2 py-2 text-center bg-indigo-900 min-w-[80px]">Level</th>
                        </tr>
                        <tr className="bg-indigo-600 text-white">
                          {sortedActs.map((activity:any)=>(
                            <>
                              {(activity.rubrics||[]).map((rub:any)=>(
                                <>
                                  {(rub.rubric_items||[]).map((item:any,i:number)=>(
                                    <th key={`h-${activity.id}-${rub.competency_id}-${i}`} className="px-1.5 py-1 text-center border-l border-indigo-500 min-w-[62px]">
                                      <div className="text-indigo-300 whitespace-nowrap">[{rub.competency_code}]</div>
                                      <div className="truncate max-w-[80px]">{item.name}</div>
                                      <div className="text-indigo-300">/{item.max_marks}</div>
                                    </th>
                                  ))}
                                  <th key={`hs-${activity.id}-${rub.competency_id}`} className="px-1.5 py-1 text-center border-l border-indigo-400 bg-indigo-800 min-w-[42px]">
                                    /{(rub.rubric_items||[]).reduce((s:number,it:any)=>s+(+it.max_marks||0),0)}
                                  </th>
                                </>
                              ))}
                              <th key={`hat-${activity.id}`} className="px-1.5 py-1 text-center border-l border-indigo-300 bg-indigo-900 min-w-[48px]">/{activity.total_max_marks}</th>
                            </>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(teacherCombined.students||[]).map((s:any,idx:number)=>{
                          let grandObt=0,grandMax=0;
                          const actTotals: Record<string,{obt:number,max:number}> = {};
                          sortedActs.forEach((activity:any)=>{
                            let aObt=0,aMax=0;
                            (activity.rubrics||[]).forEach((rub:any)=>{(rub.rubric_items||[]).forEach((item:any,i:number)=>{aMax+=+(item.max_marks||0);aObt+=+(teacherLocalMarks[s.student_id]?.[activity.id]?.[rub.competency_id]?.[String(i)]||0);});});
                            actTotals[activity.id]={obt:aObt,max:aMax}; grandObt+=aObt; grandMax+=aMax;
                          });
                          const grandPct=grandMax>0?+((grandObt/grandMax)*100).toFixed(1):0;
                          const level=getLevel(grandPct);
                          return (
                            <tr key={s.student_id} className={idx%2===0?"bg-white":"bg-gray-50"}>
                              <td className="px-3 py-2 font-medium text-gray-800 sticky left-0 z-10 bg-inherit border-r border-gray-200 min-w-[160px] whitespace-nowrap">{s.student_name}</td>
                              {sortedActs.map((activity:any)=>{
                                const isView=teacherViewModeSet.has(activity.id);
                                const {obt:actObt,max:actMax}=actTotals[activity.id]||{obt:0,max:0};
                                return (
                                  <>
                                    {(activity.rubrics||[]).map((rub:any)=>{
                                      const co=(rub.rubric_items||[]).reduce((sum:number,_:any,i:number)=>sum+(+(teacherLocalMarks[s.student_id]?.[activity.id]?.[rub.competency_id]?.[String(i)]||0)),0);
                                      const cm=(rub.rubric_items||[]).reduce((sm:number,it:any)=>sm+(+it.max_marks||0),0);
                                      return (
                                        <>
                                          {(rub.rubric_items||[]).map((item:any,i:number)=>{
                                            const val=teacherLocalMarks[s.student_id]?.[activity.id]?.[rub.competency_id]?.[String(i)];
                                            const cellPct=item.max_marks>0?+((+(val??0)/item.max_marks)*100):0;
                                            return (
                                              <td key={`b-${activity.id}-${rub.competency_id}-${i}`} className="px-1.5 py-1 text-center border-l border-gray-100">
                                                {isView?(
                                                  <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${val!==null&&val!==undefined?pctBg(cellPct):"bg-gray-100 text-gray-400"}`}>{val!==null&&val!==undefined?val:"—"}</span>
                                                ):(
                                                  <input type="number" min={0} max={item.max_marks} value={val??""}
                                                    onChange={e=>{const v=e.target.value===""?null:Math.min(+e.target.value,item.max_marks);updateTeacherMark(s.student_id,activity.id,rub.competency_id,String(i),v);}}
                                                    className="border border-gray-200 rounded px-1 py-0.5 w-12 text-center text-xs"/>
                                                )}
                                              </td>
                                            );
                                          })}
                                          <td key={`bs-${activity.id}-${rub.competency_id}`} className="px-1.5 py-1 text-center border-l border-gray-200 font-bold text-indigo-700 bg-indigo-50">{co}/{cm}</td>
                                        </>
                                      );
                                    })}
                                    <td key={`bat-${activity.id}`} className="px-1.5 py-1 text-center border-l border-blue-200 bg-blue-50 font-bold text-blue-800">{actObt}/{actMax}</td>
                                  </>
                                );
                              })}
                              <td className="px-2 py-1 text-center border-l border-gray-300 font-bold text-gray-800">{grandObt}/{grandMax}</td>
                              <td className="px-2 py-1 text-center font-bold text-indigo-700">{grandPct>0?`${grandPct}%`:"-"}</td>
                              <td className="px-2 py-1 text-center">{grandPct>0&&<span className={`px-2 py-0.5 rounded-full text-xs font-bold ${LEVEL_COLOR[level]||""}`}>{level}</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Competency analysis across all activities */}
                {(()=>{
                  const compMap: Record<string,{code:string,name:string,obtained:number,max:number,actSet:Set<string>,atRisk:Set<string>}>={};
                  sortedActs.forEach((activity:any)=>{
                    (activity.rubrics||[]).forEach((rub:any)=>{
                      const cid=rub.competency_id;
                      if(!compMap[cid]) compMap[cid]={code:rub.competency_code||'',name:rub.competency_name||'',obtained:0,max:0,actSet:new Set(),atRisk:new Set()};
                      compMap[cid].actSet.add(activity.id);
                      const itemMax=(rub.rubric_items||[]).reduce((s:number,it:any)=>s+(+it.max_marks||0),0);
                      (teacherCombined.students||[]).forEach((s:any)=>{
                        const sObt=(rub.rubric_items||[]).reduce((sum:number,_:any,i:number)=>sum+(+(teacherLocalMarks[s.student_id]?.[activity.id]?.[cid]?.[String(i)]||0)),0);
                        compMap[cid].obtained+=sObt; compMap[cid].max+=itemMax;
                        if(itemMax>0&&sObt>0&&(sObt/itemMax)*100<50) compMap[cid].atRisk.add(s.student_id);
                      });
                    });
                  });
                  const rows=Object.entries(compMap).map(([id,c])=>({id,code:c.code,name:c.name,activities:c.actSet.size,avgPct:c.max>0?+((c.obtained/c.max)*100).toFixed(1):0,atRisk:c.atRisk.size})).sort((a,b)=>a.code.localeCompare(b.code));
                  if(!rows.length) return null;
                  return (
                    <div className="bg-white rounded-xl shadow border border-purple-200 overflow-hidden">
                      <div className="px-4 py-3 bg-purple-50 border-b border-purple-200">
                        <h3 className="text-sm font-bold text-purple-800">Competency Analysis — {marksFilterSubject} · {marksFilterGrade} · {marksFilterSection}</h3>
                        <p className="text-xs text-purple-600">Average % per competency across all activities</p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead><tr className="bg-purple-700 text-white">
                            <th className="px-3 py-2 text-left">CG No</th><th className="px-3 py-2 text-left">Competency</th>
                            <th className="px-2 py-2 text-center">Activities</th><th className="px-2 py-2 text-center w-24">Avg %</th>
                            <th className="px-2 py-2 text-center">Level</th><th className="px-2 py-2 text-center">At Risk (&lt;50%)</th>
                          </tr></thead>
                          <tbody>
                            {rows.map((row,ri)=>{
                              const level=getLevel(row.avgPct);
                              return (
                                <tr key={row.id} className={ri%2===0?"bg-white":"bg-gray-50"}>
                                  <td className="px-3 py-2 font-mono text-purple-700 font-bold whitespace-nowrap">{row.code}</td>
                                  <td className="px-3 py-2 text-gray-700">{row.name}</td>
                                  <td className="px-2 py-2 text-center text-gray-500">{row.activities}</td>
                                  <td className="px-2 py-2 text-center">{row.avgPct>0?<span className={`px-2 py-0.5 rounded-full font-bold ${pctBg(row.avgPct)}`}>{row.avgPct}%</span>:<span className="text-gray-300">—</span>}</td>
                                  <td className="px-2 py-2 text-center">{row.avgPct>0&&<span className={`px-2 py-0.5 rounded-full text-xs font-bold ${LEVEL_COLOR[level]||""}`}>{level}</span>}</td>
                                  <td className="px-2 py-2 text-center">{row.atRisk>0?<span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold">{row.atRisk} student{row.atRisk>1?"s":""}</span>:<span className="text-gray-300">—</span>}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })()}
        </div>
      )}

      {/* ── SUBJECT-WISE REPORT ── */}
      {subTab==="report"&&(
        <div className="space-y-4">
          {/* Grade + Section selectors */}
          <div className="bg-white rounded-xl shadow p-4 flex gap-4 flex-wrap items-end">
            <div><label className="text-xs text-gray-500 block mb-1">Grade</label>
              <select value={reportGrade} onChange={e=>{setReportGrade(e.target.value);setReportSection("");setReportData(null);}} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
                {allGrades.map(g=><option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-gray-500 block mb-1">Section</label>
              <select value={reportSection||(sectionsByGrade[reportGrade]||[])[0]||""} onChange={e=>{setReportSection(e.target.value);setReportData(null);}} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
                {(sectionsByGrade[reportGrade]||[]).map((s:string)=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <button onClick={()=>fetchReport(reportGrade,(reportSection||(sectionsByGrade[reportGrade]||[])[0]||""))}
              className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700">
              🔄 Refresh
            </button>
          </div>

          {loadingReport&&<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 animate-pulse">Loading report...</div>}

          {reportData&&!loadingReport&&(
            <div className="space-y-4">
              {/* Summary cards */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-white rounded-xl shadow p-4 border-l-4 border-indigo-500">
                  <p className="text-xs text-gray-500">Total Activities</p>
                  <p className="text-2xl font-bold text-gray-800">{reportData.report?.reduce((s:number,r:any)=>s+r.activities.length,0)||0}</p>
                </div>
                <div className="bg-white rounded-xl shadow p-4 border-l-4 border-green-500">
                  <p className="text-xs text-gray-500">Subjects Covered</p>
                  <p className="text-2xl font-bold text-gray-800">{reportData.report?.length||0}</p>
                </div>
                <div className="bg-white rounded-xl shadow p-4 border-l-4 border-orange-500">
                  <p className="text-xs text-gray-500">Total Competencies Mapped</p>
                  <p className="text-2xl font-bold text-gray-800">{reportData.report?.reduce((s:number,r:any)=>s+r.covered_competencies,0)||0}</p>
                </div>
              </div>

              {/* Subject-wise breakdown */}
              {(reportData.report||[]).map((subRep:any)=>(
                <div key={subRep.subject} className="bg-white rounded-xl shadow overflow-hidden">
                  {/* Subject header */}
                  <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-100 flex items-center justify-between">
                    <div>
                      <span className="text-sm font-bold text-indigo-800 uppercase">{subRep.subject}</span>
                      <span className="ml-3 text-xs text-indigo-600">{(subRep.activities||[]).length} activities</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-xs text-gray-500">Competency Coverage</p>
                        <p className="text-sm font-bold text-indigo-700">{subRep.covered_competencies}/{subRep.total_competencies} ({subRep.coverage_percent}%)</p>
                      </div>
                      <div className="w-20 bg-gray-200 rounded-full h-2">
                        <div className={`h-2 rounded-full ${subRep.coverage_percent>=80?"bg-green-500":subRep.coverage_percent>=50?"bg-yellow-500":"bg-red-500"}`}
                          style={{width:`${subRep.coverage_percent}%`}} />
                      </div>
                    </div>
                  </div>

                  {/* Activities table */}
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500 border-b border-gray-100">
                        <th className="px-4 py-2 text-left font-medium">Activity</th>
                        <th className="px-3 py-2 text-left font-medium">Type</th>
                        <th className="px-3 py-2 text-left font-medium">Date</th>
                        <th className="px-3 py-2 text-left font-medium">Competencies Mapped</th>
                        <th className="px-3 py-2 text-center font-medium">Max Marks</th>
                        <th className="px-3 py-2 text-center font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subRep.activities.map((act:any, i:number)=>(
                        <>
                          <tr key={act.id} className={`border-b border-gray-50 ${i%2===0?"bg-white":"bg-gray-50"}`}>
                            <td className="px-4 py-2.5 font-medium text-gray-800">{act.name}</td>
                            <td className="px-3 py-2.5"><span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full">{act.activity_type}</span></td>
                            <td className="px-3 py-2.5 text-gray-500">{act.activity_date||"-"}</td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {(act.rubrics||[]).map((r:any)=>(
                                  <span key={r.competency_id} className="px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded border border-indigo-100 text-xs">{r.competency_code}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center font-bold text-indigo-700">{act.total_max_marks||0}</td>
                            <td className="px-3 py-2.5 text-center">
                              <button onClick={()=>setExpandedActivity(expandedActivity===act.id?null:act.id)}
                                className="text-xs text-indigo-600 hover:underline">{expandedActivity===act.id?"Hide":"View"}</button>
                            </td>
                          </tr>
                          {expandedActivity===act.id&&(
                            <tr key={act.id+"_exp"} className="bg-indigo-50">
                              <td colSpan={6} className="px-4 py-3">
                                <p className="text-xs font-semibold text-gray-600 mb-2">Rubric Details:</p>
                                <div className="space-y-2">
                                  {(act.rubrics||[]).map((r:any)=>(
                                    <div key={r.competency_id} className="bg-white rounded-lg p-3 border border-indigo-100">
                                      <div className="flex items-center gap-2 mb-1">
                                        <span className="text-xs font-bold text-indigo-700">[{r.competency_code}]</span>
                                        <span className="text-xs text-gray-600">{r.competency_name}</span>
                                        <span className="ml-auto text-xs font-bold text-indigo-600">{r.max_marks} marks</span>
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {(r.rubric_items||[]).map((item:any,j:number)=>(
                                          <span key={j} className="text-xs bg-gray-50 border border-gray-200 rounded px-2 py-0.5">
                                            {item.name}: <strong>{item.max_marks}m</strong>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              {(reportData.report||[]).length===0&&(
                <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No activities found for this class.</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── COVERAGE ── */}
      {subTab==="coverage"&&(
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4">
            <div className="flex items-center gap-3 mb-4">
              <div><label className="text-xs text-gray-500 block mb-1">Grade</label>
                <select value={coverageGrade} onChange={e=>setCoverageGrade(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
                  <option value="">-- Select --</option>
                  {allGrades.map(g=><option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <button onClick={fetchCoverage} className="mt-4 px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700">Check Coverage</button>
            </div>
            {coverage&&(
              <div>
                {(()=>{
                  const tSubs=allSubjects.map((s:string)=>normalizeSubject(s));
                  const fByS=(coverage.bySubject||[]).filter((s:any)=>tSubs.length===0||tSubs.includes(normalizeSubject(s.subject||'')));
                  const tot=fByS.reduce((a:number,s:any)=>a+s.total,0);
                  const cov=fByS.reduce((a:number,s:any)=>a+s.covered,0);
                  const pct=tot>0?+((cov/tot)*100).toFixed(1):0;
                  const covComps=fByS.flatMap((s:any)=>s.covered_competencies||[]);
                  const uncovComps=fByS.flatMap((s:any)=>s.uncovered_competencies||[]);
                  return <>
                <div className="grid grid-cols-4 gap-3 mb-4">
                  {[{label:"Total",value:tot,color:"text-gray-700"},{label:"Covered",value:cov,color:"text-green-700"},{label:"Pending",value:tot-cov,color:"text-red-600"},{label:"Coverage %",value:pct+"%",color:pct>=80?"text-green-700":pct>=50?"text-yellow-600":"text-red-600"}].map(k=>(
                    <div key={k.label} className="bg-gray-50 rounded-lg p-3 text-center border border-gray-200">
                      <div className={`text-2xl font-bold ${k.color}`}>{k.value}</div>
                      <div className="text-xs text-gray-500 mt-0.5">{k.label}</div>
                    </div>
                  ))}
                </div>
                <div className="w-full bg-gray-200 rounded-full h-3 mb-4">
                  <div className={`h-3 rounded-full ${pct>=80?"bg-green-500":pct>=50?"bg-yellow-500":"bg-red-500"}`} style={{width:pct+"%"}} />
                </div>
                {covComps.length>0&&(
                  <div className="mb-3">
                    <div className="text-xs font-semibold text-green-700 mb-2">✅ Covered ({covComps.length})</div>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {covComps.map((c:any)=>(
                        <div key={c.id} className="flex items-center gap-2 px-3 py-1.5 bg-green-50 border border-green-200 rounded text-xs">
                          <span className="font-mono text-green-700 font-semibold">{c.competency_code}</span>
                          <span className="text-gray-600">{c.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {uncovComps.length>0&&(
                  <div>
                    <div className="text-xs font-semibold text-red-600 mb-2">⏳ Pending ({uncovComps.length})</div>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {uncovComps.map((c:any)=>(
                        <div key={c.id} className="flex items-center gap-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded text-xs">
                          <span className="font-mono text-red-600 font-semibold">{c.competency_code}</span>
                          <span className="text-gray-600">{c.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                  </>;
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ANALYSIS ── */}
      {subTab==="analysis"&&(
        <ActivityAnalysisPanel
          allGrades={allGrades}
          sectionsByGrade={sectionsByGrade}
          allSubjects={allSubjects}
          academicYear={academicYear}
          API={API}
          LEVEL_COLOR={LEVEL_COLOR}
          getLevel={getLevel}
        />
      )}
    </div>
  );
}


// ── ACTIVITY ANALYSIS PANEL ──
function ActivityAnalysisPanel({ allGrades, sectionsByGrade, allSubjects, academicYear, API, LEVEL_COLOR, getLevel }: any) {
  const DOMAIN_COLORS = ["#6366f1","#10b981","#f59e0b","#ef4444","#8b5cf6","#06b6d4","#f97316","#84cc16"];
  const pctBg = (v: number) => v>=76?"bg-green-100 text-green-800":v>=51?"bg-blue-100 text-blue-800":v>=36?"bg-yellow-100 text-yellow-800":v>0?"bg-red-100 text-red-800":"bg-gray-100 text-gray-400";
  const toP = (v: number) => +(v*25).toFixed(1); // convert 0-4 score to %

  if (!allGrades?.length) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">No grade assignments found.</div>;

  const [dashTab, setDashTab] = useState<"grade"|"section"|"student"|"alerts"|"coverage"|"competency">("grade");
  const [dashGrade, setDashGrade] = useState(allGrades[0]||"");
  const [dashSection, setDashSection] = useState("");
  const [gradeDash, setGradeDash] = useState<any>(null);
  const [sectionDash, setSectionDash] = useState<any>(null);
  const [studentDash, setStudentDash] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [coverageData, setCoverageData] = useState<any>(null);
  const [studentList, setStudentList] = useState<any[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [loading, setLoading] = useState(false);
  const [compFilter, setCompFilter] = useState<"all"|"weak"|"strong">("all");
  // Competency tab state
  const [compTabSubject, setCompTabSubject] = useState("");
  const [compTabCombined, setCompTabCombined] = useState<any>(null);
  const [compTabLocalMarks, setCompTabLocalMarks] = useState<Record<string,Record<string,Record<string,Record<string,number|null>>>>>({});
  const [loadingCompTab, setLoadingCompTab] = useState(false);

  const sectionsForGrade = sectionsByGrade[dashGrade]||[];

  useEffect(()=>{ if(sectionsForGrade.length&&!dashSection) setDashSection(sectionsForGrade[0]); },[dashGrade]);
  useEffect(()=>{
    if(dashTab==="grade"&&dashGrade) fetchGradeDash();
    if(dashTab==="section"&&dashGrade&&dashSection) fetchSectionDash();
    if(dashTab==="alerts") fetchAlerts();
    if(dashTab==="coverage"&&dashGrade&&dashSection) fetchCovDash();
  },[dashTab,dashGrade,dashSection,academicYear]);
  useEffect(()=>{ if(dashTab==="student"&&dashGrade&&dashSection) fetchStudentList(); },[dashSection,dashTab]);
  useEffect(()=>{ if(dashTab==="competency"&&dashGrade&&dashSection&&compTabSubject) fetchCompTabData(); },[dashTab,dashGrade,dashSection,compTabSubject,academicYear]);

  const fetchCompTabData=async()=>{
    setLoadingCompTab(true); setCompTabCombined(null);
    try{
      const r=await axios.get(`${API}/activities/combined-marks/${encodeURIComponent(dashGrade)}/${encodeURIComponent(dashSection)}/${encodeURIComponent(compTabSubject)}?academic_year=${academicYear}`);
      setCompTabCombined(r.data);
      // Build localMarks from saved data
      const init: Record<string,Record<string,Record<string,Record<string,number|null>>>>={};
      (r.data?.students||[]).forEach((s:any)=>{
        init[s.student_id]={};
        (r.data?.activities||[]).forEach((act:any)=>{
          init[s.student_id][act.id]={};
          const cm=s.activity_data?.[act.id]?.competency_marks||{};
          Object.entries(cm).forEach(([cid,rubricMarks]:[string,any])=>{
            init[s.student_id][act.id][cid]={};
            Object.entries(rubricMarks||{}).forEach(([idx,val]:[string,any])=>{ init[s.student_id][act.id][cid][idx]=val; });
          });
        });
      });
      setCompTabLocalMarks(init);
    }catch{} setLoadingCompTab(false);
  };

  const fetchGradeDash=async()=>{ setLoading(true); try{ const r=await axios.get(`${API}/activities/dashboard/grade/${encodeURIComponent(dashGrade)}?academic_year=${academicYear}`); setGradeDash(r.data); }catch{} setLoading(false); };
  const fetchSectionDash=async()=>{ setLoading(true); try{ const r=await axios.get(`${API}/activities/dashboard/section/${encodeURIComponent(dashGrade)}/${encodeURIComponent(dashSection)}?academic_year=${academicYear}`); setSectionDash(r.data); }catch{} setLoading(false); };
  const fetchAlerts=async()=>{ try{ const r=await axios.get(`${API}/activities/alerts/decline?academic_year=${academicYear}`); const allowed=new Set(Object.entries(sectionsByGrade).flatMap(([g,secs])=>(secs as string[]).map(s=>`${g.toLowerCase()}__${s.toLowerCase()}`))); setAlerts((r.data||[]).filter((a:any)=>allowed.has(`${(a.grade||"").toLowerCase()}__${(a.section||"").toLowerCase()}`))); }catch{ setAlerts([]); } };
  const fetchCovDash=async()=>{ try{ const r=await axios.get(`${API}/activities/coverage/section/${encodeURIComponent(dashGrade)}/${encodeURIComponent(dashSection)}?academic_year=${academicYear}`); setCoverageData(r.data); }catch{ setCoverageData(null); } };
  const fetchStudentList=async()=>{ try{ const r=await axios.get(`${API}/students?grade=${encodeURIComponent(dashGrade)}&section=${encodeURIComponent(dashSection)}`); setStudentList(r.data?.data||r.data||[]); }catch{} };
  const fetchStudentDash=async(id:string)=>{ setLoading(true); try{ const r=await axios.get(`${API}/activities/dashboard/student/${id}?academic_year=${academicYear}`); setStudentDash(r.data); }catch{} setLoading(false); };

  const filteredComps = (comps: any[]) => {
    if (compFilter==="weak") return comps.filter(c=>toP(c.avg)<60);
    if (compFilter==="strong") return comps.filter(c=>toP(c.avg)>=75);
    return comps;
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow p-4 flex gap-4 flex-wrap items-end">
        <div><label className="text-xs text-gray-500 block mb-1">Grade</label>
          <select value={dashGrade} onChange={e=>{setDashGrade(e.target.value);setDashSection("");setGradeDash(null);setSectionDash(null);setStudentDash(null);}} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
            {allGrades.map((g:string)=><option key={g} value={g}>{g}</option>)}</select>
        </div>
        {(dashTab==="section"||dashTab==="student"||dashTab==="coverage")&&(
          <div><label className="text-xs text-gray-500 block mb-1">Section</label>
            <select value={dashSection} onChange={e=>setDashSection(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
              {sectionsForGrade.map((s:string)=><option key={s} value={s}>{s}</option>)}</select>
          </div>
        )}
      </div>

      <div className="flex gap-2 flex-wrap overflow-x-auto pb-1">
        {[{id:"grade",label:"📊 Grade"},{id:"section",label:"🏫 Section"},{id:"student",label:"👤 Student"},{id:"alerts",label:"⚠️ Alerts"},{id:"coverage",label:"📋 Coverage"},{id:"competency",label:"🎯 Competency"}].map(t=>(
          <button key={t.id} onClick={()=>setDashTab(t.id as any)}
            className={`px-4 py-2 text-sm rounded-lg font-medium border ${dashTab===t.id?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>{t.label}</button>
        ))}
      </div>

      {loading&&<div className="bg-white rounded-xl shadow p-6 text-center text-gray-400 text-sm animate-pulse">Loading...</div>}

      {/* ── GRADE ── */}
      {!loading&&dashTab==="grade"&&(
        <div className="space-y-4">
          {gradeDash?(
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[{label:"Total Students",value:gradeDash.total_students,color:"border-indigo-500"},
                  {label:"Assessed",value:gradeDash.total_assessed,color:"border-green-500"},
                  {label:"Overall Avg %",value:gradeDash.overall_avg?toP(+gradeDash.overall_avg).toFixed(1)+"%":"-",color:"border-blue-500"},
                  {label:"Level",value:gradeDash.overall_avg?getLevel(toP(+gradeDash.overall_avg)):"-",color:"border-orange-500"}].map(s=>(
                  <div key={s.label} className={`bg-white rounded-xl shadow p-4 border-l-4 ${s.color}`}>
                    <p className="text-xs text-gray-500">{s.label}</p>
                    <p className="text-xl font-bold text-gray-800">{s.value}</p>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {gradeDash.sections?.length>0&&(
                  <div className="bg-white rounded-xl shadow p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Section-wise Avg %</h3>
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={gradeDash.sections.map((s:any)=>({name:s.section,avg:toP(s.avg)}))}>
                        <CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis domain={[0,100]} tick={{fontSize:10}}/>
                        <Tooltip formatter={(v:any)=>[`${v}%`,"Avg"]}/><Bar dataKey="avg" radius={[4,4,0,0]}>{gradeDash.sections.map((_:any,i:number)=><Cell key={i} fill={DOMAIN_COLORS[i%DOMAIN_COLORS.length]}/>)}</Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                {gradeDash.subjects?.length>0&&(
                  <div className="bg-white rounded-xl shadow p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Subject-wise Avg %</h3>
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={gradeDash.subjects.map((s:any)=>({name:s.subject,avg:toP(s.avg)}))}>
                        <CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis domain={[0,100]} tick={{fontSize:10}}/>
                        <Tooltip formatter={(v:any)=>[`${v}%`,"Avg"]}/><Bar dataKey="avg" radius={[4,4,0,0]}>{gradeDash.subjects.map((_:any,i:number)=><Cell key={i} fill={DOMAIN_COLORS[i%DOMAIN_COLORS.length]}/>)}</Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
              {gradeDash.domains?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Domain-wise Avg %</h3>
                  <ResponsiveContainer width="100%" height={Math.max(150,gradeDash.domains.length*32)}>
                    <BarChart data={gradeDash.domains.map((d:any)=>({name:d.domain,avg:toP(d.avg)}))} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3"/><XAxis type="number" domain={[0,100]} tick={{fontSize:10}}/><YAxis type="category" dataKey="name" tick={{fontSize:10}} width={120}/>
                      <Tooltip formatter={(v:any)=>[`${v}%`,"Avg"]}/><Bar dataKey="avg" radius={[0,4,4,0]}>{gradeDash.domains.map((d:any,i:number)=><Cell key={i} fill={toP(d.avg)>=76?"#10b981":toP(d.avg)>=51?"#6366f1":toP(d.avg)>=36?"#f59e0b":"#ef4444"}/>)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {gradeDash.competencies?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-700">Competency Averages</h3>
                    <div className="flex gap-2">
                      {["all","weak","strong"].map(f=>(
                        <button key={f} onClick={()=>setCompFilter(f as any)}
                          className={`px-2 py-0.5 rounded text-xs ${compFilter===f?"bg-indigo-600 text-white":"bg-gray-100 text-gray-600"}`}>
                          {f==="all"?"All":f==="weak"?"Below 60%":"Above 75%"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead><tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-left">Code</th><th className="px-3 py-2 text-left">Domain</th>
                        <th className="px-3 py-2 text-left">Subject</th><th className="px-3 py-2 text-center">Avg %</th><th className="px-3 py-2 text-center">Level</th>
                      </tr></thead>
                      <tbody>
                        {filteredComps(gradeDash.competencies).map((c:any,i:number)=>{const p=toP(c.avg);return(
                          <tr key={c.competency_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-1.5 font-medium text-indigo-700">{c.competency_code}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.domain}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.subject}</td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${pctBg(p)}`}>{p.toFixed(1)}%</span></td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded text-xs ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span></td>
                          </tr>
                        );})}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {gradeDash.studentRankings?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Student Rankings</h3>
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {gradeDash.studentRankings.map((s:any,i:number)=>{const p=toP(s.avg);return(
                      <div key={s.student_id} className="flex items-center justify-between p-2 rounded border border-gray-100 hover:bg-gray-50">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-gray-400 w-6">{i+1}.</span>
                          <span className="text-xs font-medium text-gray-800">{s.name}</span>
                          <span className="text-xs text-gray-400">{s.section}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctBg(p)}`}>{p.toFixed(1)}%</span>
                          <span className={`text-xs px-2 py-0.5 rounded ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span>
                        </div>
                      </div>
                    );})}
                  </div>
                </div>
              )}
            </>
          ):<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No data. Create activities and enter marks first.</div>}
        </div>
      )}

      {/* ── SECTION ── */}
      {!loading&&dashTab==="section"&&(
        <div className="space-y-4">
          {sectionDash?(
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[{label:"Total Students",value:sectionDash.total_students,color:"border-indigo-500"},
                  {label:"Overall Avg %",value:sectionDash.overall_avg?toP(+sectionDash.overall_avg).toFixed(1)+"%":"-",color:"border-green-500"},
                  {label:"Grade",value:sectionDash.grade,color:"border-blue-500"},
                  {label:"Section",value:sectionDash.section,color:"border-orange-500"}].map(s=>(
                  <div key={s.label} className={`bg-white rounded-xl shadow p-4 border-l-4 ${s.color}`}>
                    <p className="text-xs text-gray-500">{s.label}</p>
                    <p className="text-xl font-bold text-gray-800">{s.value}</p>
                  </div>
                ))}
              </div>
              {sectionDash.domains?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Domain-wise Avg %</h3>
                  <ResponsiveContainer width="100%" height={Math.max(150,sectionDash.domains.length*32)}>
                    <BarChart data={sectionDash.domains.map((d:any)=>({name:d.domain,avg:toP(d.avg)}))} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3"/><XAxis type="number" domain={[0,100]} tick={{fontSize:10}}/><YAxis type="category" dataKey="name" tick={{fontSize:10}} width={120}/>
                      <Tooltip formatter={(v:any)=>[`${v}%`,"Avg"]}/><Bar dataKey="avg" radius={[0,4,4,0]}>{sectionDash.domains.map((d:any,i:number)=><Cell key={i} fill={toP(d.avg)>=76?"#10b981":toP(d.avg)>=51?"#6366f1":"#ef4444"}/>)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {sectionDash.weakest?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">⚠️ Weakest Competencies (below 60%)</h3>
                  <div className="space-y-2">
                    {sectionDash.weakest.map((c:any)=>{const p=toP(c.avg);return(
                      <div key={c.competency_id} className="flex items-center justify-between p-2 bg-red-50 rounded border border-red-100">
                        <div>
                          <span className="text-xs font-bold text-red-700">{c.competency_code}</span>
                          <span className="text-xs text-gray-500 ml-2">{c.domain} · {c.subject}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctBg(p)}`}>{p.toFixed(1)}%</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span>
                        </div>
                      </div>
                    );})}
                  </div>
                </div>
              )}
              {sectionDash.competencyAvgs?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-700">All Competency Averages</h3>
                    <div className="flex gap-2">
                      {["all","weak","strong"].map(f=>(
                        <button key={f} onClick={()=>setCompFilter(f as any)}
                          className={`px-2 py-0.5 rounded text-xs ${compFilter===f?"bg-indigo-600 text-white":"bg-gray-100 text-gray-600"}`}>
                          {f==="all"?"All":f==="weak"?"Below 60%":"Above 75%"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead><tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-left">Code</th><th className="px-3 py-2 text-left">Domain</th>
                        <th className="px-3 py-2 text-left">Subject</th><th className="px-3 py-2 text-center">Avg %</th><th className="px-3 py-2 text-center">Level</th>
                      </tr></thead>
                      <tbody>
                        {filteredComps(sectionDash.competencyAvgs).map((c:any,i:number)=>{const p=toP(c.avg);return(
                          <tr key={c.competency_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-1.5 font-medium text-indigo-700">{c.competency_code}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.domain}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.subject}</td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${pctBg(p)}`}>{p.toFixed(1)}%</span></td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded text-xs ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span></td>
                          </tr>
                        );})}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {sectionDash.studentDomainBreakdown?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Student × Domain Breakdown</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-indigo-700 text-white">
                          <th className="px-3 py-2 text-left sticky left-0 bg-indigo-700 min-w-[160px]">Student</th>
                          {(sectionDash.domains||[]).map((d:any)=><th key={d.domain} className="px-3 py-2 text-center border-l border-indigo-600 min-w-[90px]">{d.domain}</th>)}
                          <th className="px-3 py-2 text-center border-l border-indigo-600 min-w-[80px]">Overall</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sectionDash.studentDomainBreakdown.map((s:any,i:number)=>{const op=toP(s.overall_avg);return(
                          <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-2 font-medium text-gray-800 sticky left-0 bg-inherit">{s.student_name}</td>
                            {(sectionDash.domains||[]).map((d:any)=>{const val=toP(s.domain_avgs?.[d.domain]||0);return(
                              <td key={d.domain} className="px-3 py-2 text-center border-l border-gray-100">
                                {val>0?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${pctBg(val)}`}>{val.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                              </td>
                            );})}
                            <td className="px-3 py-2 text-center border-l border-gray-200">
                              <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctBg(op)}`}>{op.toFixed(1)}%</span>
                            </td>
                          </tr>
                        );})}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ):<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No data for {dashGrade} — {dashSection}.</div>}
        </div>
      )}

      {/* ── STUDENT ── */}
      {!loading&&dashTab==="student"&&(
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4">
            <label className="text-xs text-gray-500 block mb-2">Select Student</label>
            <select value={selectedStudentId} onChange={e=>{setSelectedStudentId(e.target.value);if(e.target.value)fetchStudentDash(e.target.value);}}
              className="border border-gray-300 rounded px-3 py-2 text-sm w-full max-w-md">
              <option value="">-- Select student --</option>
              {studentList.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {studentDash&&(
            <div className="space-y-4">
              <div className="bg-white rounded-xl shadow p-4 border-l-4 border-indigo-500">
                <p className="text-lg font-bold text-gray-800">{studentDash.student?.name}</p>
                <p className="text-sm text-gray-500">{studentDash.student?.current_class} — {studentDash.student?.section}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {studentDash.subjectSummary?.length>0&&(
                  <div className="bg-white rounded-xl shadow p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Subject-wise Avg %</h3>
                    <div className="space-y-2">
                      {studentDash.subjectSummary.map((s:any)=>{const p=toP(s.avg);return(
                        <div key={s.subject} className="flex items-center justify-between p-2 rounded border border-gray-100">
                          <span className="text-xs font-medium text-gray-700">{s.subject}</span>
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctBg(p)}`}>{p.toFixed(1)}%</span>
                            <span className={`text-xs px-1.5 py-0.5 rounded ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span>
                          </div>
                        </div>
                      );})}
                    </div>
                  </div>
                )}
                {studentDash.domainSummary?.length>0&&(
                  <div className="bg-white rounded-xl shadow p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Domain-wise Avg %</h3>
                    <ResponsiveContainer width="100%" height={Math.max(150,studentDash.domainSummary.length*32)}>
                      <BarChart data={studentDash.domainSummary.map((d:any)=>({name:d.domain,avg:toP(d.avg)}))} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3"/><XAxis type="number" domain={[0,100]} tick={{fontSize:10}}/><YAxis type="category" dataKey="name" tick={{fontSize:9}} width={100}/>
                        <Tooltip formatter={(v:any)=>[`${v}%`,"Avg"]}/><Bar dataKey="avg" radius={[0,4,4,0]}>{studentDash.domainSummary.map((d:any,i:number)=><Cell key={i} fill={toP(d.avg)>=76?"#10b981":toP(d.avg)>=51?"#6366f1":"#ef4444"}/>)}</Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
              {studentDash.competencyScores?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-gray-700">Competency-wise Scores</h3>
                    <div className="flex gap-2">
                      {["all","weak","strong"].map(f=>(
                        <button key={f} onClick={()=>setCompFilter(f as any)}
                          className={`px-2 py-0.5 rounded text-xs ${compFilter===f?"bg-indigo-600 text-white":"bg-gray-100 text-gray-600"}`}>
                          {f==="all"?"All":f==="weak"?"Below 60%":"Above 75%"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead><tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-left">Code</th><th className="px-3 py-2 text-left">Description</th>
                        <th className="px-3 py-2 text-left">Domain</th><th className="px-3 py-2 text-left">Subject</th>
                        <th className="px-3 py-2 text-center">Avg %</th><th className="px-3 py-2 text-center">Level</th><th className="px-3 py-2 text-center">Attempts</th>
                      </tr></thead>
                      <tbody>
                        {filteredComps(studentDash.competencyScores.map((c:any)=>({...c,avg:c.avg}))).map((c:any,i:number)=>{const p=toP(c.avg);return(
                          <tr key={c.competency_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-1.5 font-medium text-indigo-700">{c.competency_code}</td>
                            <td className="px-3 py-1.5 text-gray-600 max-w-[180px] truncate">{c.description||c.competency_name}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.domain}</td>
                            <td className="px-3 py-1.5 text-gray-500">{c.subject}</td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${pctBg(p)}`}>{p.toFixed(1)}%</span></td>
                            <td className="px-3 py-1.5 text-center"><span className={`px-2 py-0.5 rounded text-xs ${LEVEL_COLOR[getLevel(p)]||""}`}>{getLevel(p)}</span></td>
                            <td className="px-3 py-1.5 text-center text-gray-400">{c.assessment_count}x</td>
                          </tr>
                        );})}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── ALERTS ── */}
      {!loading&&dashTab==="alerts"&&(
        <div className="space-y-4">
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
            <h3 className="text-sm font-bold text-yellow-800 mb-1">⚠️ Consecutive Decline Alert</h3>
            <p className="text-xs text-yellow-600">Students whose activity scores dropped in 3 consecutive activities.</p>
          </div>
          <div className="bg-white rounded-xl shadow p-4">
            {alerts.length===0
              ?<p className="text-sm text-gray-400 text-center py-4">No consecutive declines found in your sections.</p>
              :<div className="space-y-3">
                {alerts.map((s:any,i:number)=>(
                  <div key={i} className="bg-red-50 border border-red-200 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div><span className="text-sm font-bold text-red-800">{s.student_name}</span><span className="text-xs text-gray-500 ml-2">{s.grade} — {s.section}</span></div>
                      <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">Declining</span>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {s.scores?.map((sc:any,j:number)=>(
                        <div key={j} className={`text-center rounded px-2 py-1 text-xs border ${pctBg(toP(sc.avg))}`}>
                          <p className="font-bold">{toP(sc.avg).toFixed(1)}%</p>
                          <p className="text-gray-500 truncate max-w-[80px]">{sc.name}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            }
          </div>
        </div>
      )}

      {/* ── COVERAGE ── */}
      {!loading&&dashTab==="coverage"&&(
        <div className="space-y-4">
          {coverageData?(
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[{label:"Total Competencies",value:coverageData.total,color:"text-gray-700"},
                  {label:"Covered",value:coverageData.covered,color:"text-green-700"},
                  {label:"Pending",value:coverageData.uncovered,color:"text-red-600"},
                  {label:"Coverage %",value:`${coverageData.coverage_percent}%`,color:coverageData.coverage_percent>=80?"text-green-700":"text-yellow-600"}].map(k=>(
                  <div key={k.label} className="bg-white rounded-xl shadow p-4 text-center border border-gray-200">
                    <div className={`text-2xl font-bold ${k.color}`}>{k.value}</div>
                    <div className="text-xs text-gray-500 mt-0.5">{k.label}</div>
                  </div>
                ))}
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div className={`h-3 rounded-full ${coverageData.coverage_percent>=80?"bg-green-500":coverageData.coverage_percent>=50?"bg-yellow-500":"bg-red-500"}`} style={{width:`${coverageData.coverage_percent}%`}} />
              </div>
              {/* Subject-wise coverage */}
              {coverageData.bySubject?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">Subject-wise Coverage</h3>
                  {coverageData.bySubject.map((s:any)=>(
                    <div key={s.subject} className="mb-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-gray-700">{s.subject}</span>
                        <span className="text-xs text-gray-500">{s.covered}/{s.total} ({s.coverage_percent}%)</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-2">
                        <div className={`h-2 rounded-full ${s.coverage_percent>=80?"bg-green-500":s.coverage_percent>=50?"bg-yellow-500":"bg-red-500"}`} style={{width:`${s.coverage_percent}%`}} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {coverageData.covered_competencies?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-green-700 mb-2">✅ Covered ({coverageData.covered_competencies.length})</h3>
                  <div className="flex flex-wrap gap-1">
                    {coverageData.covered_competencies.map((c:any)=>(
                      <span key={c.id} className="px-2 py-1 bg-green-50 border border-green-200 rounded text-xs text-green-700">{c.competency_code}</span>
                    ))}
                  </div>
                </div>
              )}
              {coverageData.uncovered_competencies?.length>0&&(
                <div className="bg-white rounded-xl shadow p-4">
                  <h3 className="text-sm font-semibold text-red-600 mb-2">⏳ Pending ({coverageData.uncovered_competencies.length})</h3>
                  <div className="flex flex-wrap gap-1">
                    {coverageData.uncovered_competencies.map((c:any)=>(
                      <span key={c.id} className="px-2 py-1 bg-red-50 border border-red-200 rounded text-xs text-red-600">{c.competency_code}</span>
                    ))}
                  </div>
                </div>
              )}
            </>
          ):<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No coverage data. Add competencies to registry first.</div>}
        </div>
      )}

      {/* ── COMPETENCY TAB ── */}
      {!loading&&dashTab==="competency"&&(
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4 flex gap-3 flex-wrap items-end">
            <div><label className="text-xs text-gray-500 block mb-1">Section</label>
              <select value={dashSection} onChange={e=>{setDashSection(e.target.value);setCompTabCombined(null);}} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                {sectionsForGrade.map((s:string)=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-gray-500 block mb-1">Subject</label>
              <select value={compTabSubject} onChange={e=>setCompTabSubject(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
                <option value="">Select Subject</option>
                {allSubjects.map((s:string)=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          {loadingCompTab&&<div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm animate-pulse">Loading...</div>}

          {!loadingCompTab&&compTabCombined&&(()=>{
            const compMap: Record<string,{code:string,name:string,obtained:number,max:number,actSet:Set<string>,atRisk:Set<string>}>={};
            (compTabCombined.activities||[]).forEach((activity:any)=>{
              (activity.rubrics||[]).forEach((rub:any)=>{
                const cid=rub.competency_id;
                if(!compMap[cid]) compMap[cid]={code:rub.competency_code||'',name:rub.competency_name||'',obtained:0,max:0,actSet:new Set(),atRisk:new Set()};
                compMap[cid].actSet.add(activity.id);
                const itemMax=(rub.rubric_items||[]).reduce((s:number,it:any)=>s+(+it.max_marks||0),0);
                (compTabCombined.students||[]).forEach((s:any)=>{
                  const sObt=(rub.rubric_items||[]).reduce((sum:number,_:any,i:number)=>sum+(+(compTabLocalMarks[s.student_id]?.[activity.id]?.[cid]?.[String(i)]||0)),0);
                  compMap[cid].obtained+=sObt; compMap[cid].max+=itemMax;
                  const sPct=itemMax>0?(sObt/itemMax)*100:0;
                  if(sPct>0&&sPct<50) compMap[cid].atRisk.add(s.student_id);
                });
              });
            });
            const rows=Object.entries(compMap).map(([id,c])=>({
              id,code:c.code,name:c.name,activities:c.actSet.size,
              avgPct:c.max>0?+((c.obtained/c.max)*100).toFixed(1):0,
              atRisk:c.atRisk.size,
            })).sort((a,b)=>a.code.localeCompare(b.code));
            if(!rows.length) return <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">No marks data found for {compTabSubject} · {dashGrade} · {dashSection}</div>;
            return (
              <div className="bg-white rounded-xl shadow border border-purple-200 overflow-hidden">
                <div className="px-4 py-3 bg-purple-50 border-b border-purple-200 flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-purple-800">Competency-wise Analysis — {compTabSubject} · {dashGrade} · {dashSection}</h3>
                    <p className="text-xs text-purple-600">{rows.length} competencies · {(compTabCombined.activities||[]).length} activities · {(compTabCombined.students||[]).length} students</p>
                  </div>
                  <div className="flex gap-2">
                    {[
                      {v:"all",l:"All"},
                      {v:"weak",l:"Below 50%"},
                      {v:"strong",l:"Above 75%"},
                    ].map(f=>(
                      <button key={f.v} onClick={()=>setCompFilter(f.v as any)}
                        className={`px-2 py-0.5 rounded text-xs ${compFilter===f.v?"bg-purple-600 text-white":"bg-gray-100 text-gray-600"}`}>{f.l}</button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead><tr className="bg-purple-700 text-white">
                      <th className="px-3 py-2 text-left">CG No</th>
                      <th className="px-3 py-2 text-left">Competency</th>
                      <th className="px-2 py-2 text-center">Activities</th>
                      <th className="px-2 py-2 text-center w-24">Avg %</th>
                      <th className="px-2 py-2 text-center">Level</th>
                      <th className="px-2 py-2 text-center">At Risk (&lt;50%)</th>
                    </tr></thead>
                    <tbody>
                      {rows.filter(r=>compFilter==="all"||(compFilter==="weak"&&r.avgPct<50&&r.avgPct>0)||(compFilter==="strong"&&r.avgPct>=75)).map((row,idx)=>{
                        const level=getLevel(row.avgPct);
                        return (
                          <tr key={row.id} className={idx%2===0?"bg-white":"bg-gray-50"}>
                            <td className="px-3 py-2 font-mono text-purple-700 font-bold whitespace-nowrap">{row.code}</td>
                            <td className="px-3 py-2 text-gray-700">{row.name}</td>
                            <td className="px-2 py-2 text-center text-gray-500">{row.activities}</td>
                            <td className="px-2 py-2 text-center">
                              {row.avgPct>0?(<span className={`px-2 py-0.5 rounded-full font-bold ${pctBg(row.avgPct)}`}>{row.avgPct}%</span>):(<span className="text-gray-300">—</span>)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              {row.avgPct>0&&<span className={`px-2 py-0.5 rounded-full text-xs font-bold ${LEVEL_COLOR[level]||""}`}>{level}</span>}
                            </td>
                            <td className="px-2 py-2 text-center">
                              {row.atRisk>0?<span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold">{row.atRisk} student{row.atRisk>1?"s":""}</span>:<span className="text-gray-300">—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {!loadingCompTab&&!compTabCombined&&compTabSubject&&dashSection&&(
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">Select grade, section and subject to view competency analysis</div>
          )}
        </div>
      )}
    </div>
  );
}


function MarksEntryPanel({ activity, combinedMarks, localRatings, updateRating, saveActivityMarks, saving, RATING_COLORS, API, academicYear }: any) {
  const [students, setStudents] = useState<any[]>([]);
  const [competencies, setCompetencies] = useState<any[]>([]);
  const [ratings, setRatings] = useState<Record<string, Record<string, string>>>({});
  const [localSaving, setLocalSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!activity) return;
    fetchStudentsAndCompetencies();
  }, [activity]);

  const fetchStudentsAndCompetencies = async () => {
    try {
      // Fetch students directly
      const sr = await axios.get(`${API}/students?grade=${encodeURIComponent(activity.grade)}&section=${encodeURIComponent(activity.section)}`);
      const studentList = (sr.data?.data || sr.data || []).filter((s: any) => s.is_active !== false);
      setStudents(studentList);

      // Fetch ALL competencies (no filter) then match by mapped IDs
      // This ensures cross-curricular competencies are also found
      const mappedIds: string[] = activity.competency_mappings || [];
      if (mappedIds.length) {
        // Fetch competencies for the activity's grade AND without grade filter as fallback
        const [r1, r2] = await Promise.all([
          axios.get(`${API}/activities/competencies?grade=${encodeURIComponent(activity.grade)}`).catch(() => ({ data: [] })),
          axios.get(`${API}/activities/competencies`).catch(() => ({ data: [] })),
        ]);
        const all = [...(r1.data || []), ...(r2.data || [])];
        // Deduplicate by id
        const seen = new Set<string>();
        const unique = all.filter((c: any) => { if (seen.has(c.id)) return false; seen.add(c.id); return true; });
        // Keep only mapped ones, preserve order
        const mapped = mappedIds.map(id => unique.find((c: any) => c.id === id)).filter(Boolean);
        setCompetencies(mapped);
      } else {
        setCompetencies([]);
      }

      // Load existing marks if any
      try {
        const mr = await axios.get(`${API}/activities/${activity.id}/marks?academic_year=${academicYear}`);
        const existingRatings: Record<string, Record<string, string>> = {};
        (mr.data?.entries || mr.data || []).forEach((entry: any) => {
          existingRatings[entry.student_id] = entry.competency_ratings || {};
        });
        setRatings(existingRatings);
      } catch { setRatings({}); }
    } catch { setStudents([]); }
  };

  const updateLocalRating = (studentId: string, competencyId: string, value: string) => {
    setRatings(prev => ({ ...prev, [studentId]: { ...(prev[studentId]||{}), [competencyId]: value } }));
  };

  const saveMarks = async () => {
    setLocalSaving(true);
    try {
      const entries = students.map(s => ({
        student_id: s.id,
        student_name: s.name,
        competency_ratings: ratings[s.id] || {},
      }));
      await axios.post(`${API}/activities/${activity.id}/marks`, { academic_year: academicYear, entries });
      setMsg("✅ Marks saved successfully");
    } catch { setMsg("❌ Error saving marks"); }
    setLocalSaving(false);
    setTimeout(() => setMsg(""), 3000);
  };

  if (!students.length) return <div className="bg-white rounded-xl shadow p-6 text-center text-gray-400 text-sm">Loading students...</div>;

  return (
    <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-200">
        <div>
          <h3 className="text-sm font-bold text-gray-700">{activity.name} — {activity.grade} · {activity.section}</h3>
          <p className="text-xs text-gray-500 mt-0.5">{students.length} students · {competencies.length} competencies</p>
        </div>
        <button onClick={saveMarks} disabled={localSaving}
          className="px-5 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-semibold">
          {localSaving ? "Saving..." : "💾 Save Marks"}
        </button>
      </div>
      {msg && <div className={`px-4 py-2 text-sm ${msg.startsWith("✅") ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>{msg}</div>}
      {competencies.length === 0 ? (
        <div className="p-6 text-center text-gray-400 text-sm">No competencies mapped to this activity. Edit the activity to add competencies.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse" style={{ minWidth: `${200 + competencies.length * 130}px` }}>
            <thead>
              <tr className="bg-indigo-700 text-white">
                <th className="px-3 py-2 text-left sticky left-0 bg-indigo-700 min-w-[180px]">Student</th>
                {competencies.map((c: any) => (
                  <th key={c.id} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[140px]">
                    <div className="font-mono text-xs font-bold">{c.competency_code}</div>
                    <div className="text-indigo-200 text-xs font-normal" style={{fontSize:'10px', lineHeight:'1.2'}}>{c.description?.substring(0, 40)}{c.description?.length > 40 ? '...' : ''}</div>
                    {c.subject !== activity.subject && <div className="text-purple-300 text-xs">[{c.subject}]</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {students.map((student: any, i: number) => (
                <tr key={student.id} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                  <td className="px-3 py-2 font-medium text-gray-800 sticky left-0 bg-inherit">{student.name}</td>
                  {competencies.map((c: any) => {
                    const current = ratings[student.id]?.[c.id] || "";
                    return (
                      <td key={c.id} className="px-2 py-1 text-center border-l border-gray-100">
                        <select value={current} onChange={e => updateLocalRating(student.id, c.id, e.target.value)}
                          className={`text-xs rounded px-1 py-0.5 border w-full ${current ? RATING_COLORS[current] : "border-gray-200 bg-white"}`}>
                          <option value="">—</option>
                          <option value="beginning">Beginning</option>
                          <option value="approaching">Approaching</option>
                          <option value="meeting">Meeting</option>
                          <option value="exceeding">Exceeding</option>
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Sub-component: Analytics panel — class averages, level distribution, domain charts
function BaselineAnalyticsPanel({ sectionData, activeRoundIdx, LITERACY_DOMAINS, NUMERACY_DOMAINS, getLevel, calcAvg, grade, section }: any) {
  if (!sectionData?.students?.length || !sectionData?.rounds?.length) return null;

  const roundKey = sectionData.rounds[activeRoundIdx];
  const DOMAIN_COLORS = ["#2196F3","#E91E63","#9C27B0","#FF5722","#00BCD4","#8BC34A","#FF9800","#607D8B"];

  // Helper: get pct value for a domain from a round
  const getRndLitPct = (rnd: any, d: string) => rnd?.literacy_pct?.[d] ?? rnd?.literacy_scores?.[d] ?? 0;
  const getRndNumPct = (rnd: any, d: string) => rnd?.numeracy_pct?.[d] ?? rnd?.numeracy_scores?.[d] ?? 0;
  const getRndLitAvg = (rnd: any) => rnd?.literacy_total != null ? +rnd.literacy_total : 0;
  const getRndNumAvg = (rnd: any) => rnd?.numeracy_total != null ? +rnd.numeracy_total : 0;
  const getRndOverall = (rnd: any) => rnd?.overall != null ? +rnd.overall : 0;

  // Get dynamic domains from actual data
  const assessed = sectionData.students.filter((s: any) => s.rounds[activeRoundIdx]?.exists);
  if (!assessed.length) return null;

  const sampleRnd = assessed[0]?.rounds[activeRoundIdx];
  const litDomains = sampleRnd?.literacy_scores ? Object.keys(sampleRnd.literacy_scores) : LITERACY_DOMAINS;
  const numDomains = sampleRnd?.numeracy_scores ? Object.keys(sampleRnd.numeracy_scores) : NUMERACY_DOMAINS;
  const allDomains = [...litDomains, ...numDomains];

  const avg = (arr: number[]) => arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : 0;

  const litAvgs = assessed.map((s: any) => getRndLitAvg(s.rounds[activeRoundIdx]));
  const numAvgs = assessed.map((s: any) => getRndNumAvg(s.rounds[activeRoundIdx]));
  const overallAvgs = assessed.map((s: any) => getRndOverall(s.rounds[activeRoundIdx]));

  const classLitAvg = avg(litAvgs);
  const classNumAvg = avg(numAvgs);
  const classOverall = avg(overallAvgs);

  const levelDist: Record<string, number> = { "Exceeding":0, "Meeting":0, "Approaching":0, "Beginning":0 };
  overallAvgs.forEach(o => { const lv = getLevel(o); levelDist[lv.label] = (levelDist[lv.label]||0)+1; });

  const domainData = [
    ...litDomains.map((d: string, i: number) => ({ domain:d, avg: avg(assessed.map((s: any) => getRndLitPct(s.rounds[activeRoundIdx], d))), type:"literacy" })),
    ...numDomains.map((d: string, i: number) => ({ domain:d, avg: avg(assessed.map((s: any) => getRndNumPct(s.rounds[activeRoundIdx], d))), type:"numeracy" })),
  ];

  const progressData = sectionData.rounds.map((rk: string, i: number) => {
    const roundStudents = sectionData.students.filter((s: any) => s.rounds[i]?.exists);
    if (!roundStudents.length) return null;
    return {
      name: `Round ${i+1}`,
      overall: avg(roundStudents.map((s: any) => getRndOverall(s.rounds[i]))),
      literacy: avg(roundStudents.map((s: any) => getRndLitAvg(s.rounds[i]))),
      numeracy: avg(roundStudents.map((s: any) => getRndNumAvg(s.rounds[i]))),
    };
  }).filter(Boolean);

  const downloadReport = () => {
    const rows = assessed.map((s: any) => {
      const r = s.rounds[activeRoundIdx];
      return [s.student_name,
        ...litDomains.map((d: string) => r.literacy_scores?.[d]??0),
        getRndLitAvg(r).toFixed(1),
        ...numDomains.map((d: string) => r.numeracy_scores?.[d]??0),
        getRndNumAvg(r).toFixed(1),
        getRndOverall(r).toFixed(1),
        getLevel(getRndOverall(r)).label,
        r.promoted ? `Promoted → ${r.promoted_to_stage}` : "In progress"
      ].join(",");
    });
    const header = ["Student",...litDomains,"Lit%",...numDomains,"Num%","Overall%","Level","Status"].join(",");
    const csv = [header,...rows].join("\n");
    const blob = new Blob([csv],{type:"text/csv"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url;
    a.download=`Baseline_${grade}_${section}_Round${activeRoundIdx+1}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const downloadHTMLReport = () => {
    const rows = assessed.map((s: any) => {
      const r = s.rounds[activeRoundIdx];
      const lv = getLevel(getRndOverall(r));
      return `<tr>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;font-weight:600">${s.student_name}</td>
        ${litDomains.map((d: string) => `<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center">${r.literacy_scores?.[d]??0}</td>`).join("")}
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:700;color:#2563eb">${getRndLitAvg(r).toFixed(1)}%</td>
        ${numDomains.map((d: string) => `<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center">${r.numeracy_scores?.[d]??0}</td>`).join("")}
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:700;color:#d97706">${getRndNumAvg(r).toFixed(1)}%</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;font-weight:700">${getRndOverall(r).toFixed(1)}%</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center">${lv.label}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;color:${r.promoted?"#16a34a":"#6b7280"}">${r.promoted?"🎉 Promoted":"In progress"}</td>
      </tr>`;
    }).join("");

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Baseline Report — ${grade} ${section} Round ${activeRoundIdx+1}</title>
    <style>body{font-family:Arial,sans-serif;max-width:1100px;margin:30px auto;color:#111}
    h1{color:#4338ca}table{width:100%;border-collapse:collapse;font-size:13px}
    th{background:#4338ca;color:white;padding:10px 8px;text-align:center}
    tr:nth-child(even){background:#f9fafb}
    .kpi{display:flex;gap:16px;margin:20px 0}
    .kpi-card{flex:1;background:#f5f3ff;border-left:4px solid #6366f1;padding:12px 16px;border-radius:8px}
    .kpi-card .val{font-size:22px;font-weight:700;color:#4338ca}
    .kpi-card .lbl{font-size:12px;color:#6b7280}
    </style></head><body>
    <h1>Baseline Assessment Report</h1>
    <p style="color:#6b7280">${grade} — ${section} &nbsp;·&nbsp; Round ${activeRoundIdx+1} &nbsp;·&nbsp; ${new Date().toLocaleDateString()}</p>
    <div class="kpi">
      <div class="kpi-card"><div class="val">${assessed.length}</div><div class="lbl">Students Assessed</div></div>
      <div class="kpi-card"><div class="val">${classLitAvg}%</div><div class="lbl">Class Literacy Avg</div></div>
      <div class="kpi-card"><div class="val">${classNumAvg}%</div><div class="lbl">Class Numeracy Avg</div></div>
      <div class="kpi-card"><div class="val">${classOverall}%</div><div class="lbl">Class Overall Avg</div></div>
      <div class="kpi-card"><div class="val">${assessed.filter((s: any) => s.rounds[activeRoundIdx].promoted).length}</div><div class="lbl">Promoted (≥80%)</div></div>
    </div>
    <table><thead><tr>
      <th style="text-align:left">Student</th>
      ${litDomains.map((d: string) => `<th>${d.substring(0,5)}</th>`).join("")}<th>📖%</th>
      ${numDomains.map((d: string) => `<th>${d.substring(0,5)}</th>`).join("")}<th>🔢%</th>
      <th>Overall</th><th>Level</th><th>Status</th>
    </tr></thead><tbody>${rows}</tbody></table>
    <p style="margin-top:30px;color:#9ca3af;font-size:12px">Generated by Competence Based Assessment System — Wisdom School, Nanjangudu</p>
    </body></html>`;
    const blob = new Blob([html],{type:"text/html"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url;
    a.download=`Baseline_Report_${grade}_${section}_Round${activeRoundIdx+1}.html`; a.click(); URL.revokeObjectURL(url);
  };

  const LEVEL_COLORS: Record<string,string> = { "Exceeding":"#16a34a","Meeting":"#2563eb","Approaching":"#d97706","Beginning":"#dc2626" };

  return (
    <div className="space-y-4 mt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-700">📊 Analytics — Round {activeRoundIdx+1}</h3>
        <div className="flex gap-2">
          <button onClick={downloadReport} className="px-3 py-1.5 text-xs bg-green-100 text-green-700 rounded-lg hover:bg-green-200 font-medium">⬇️ CSV</button>
          <button onClick={downloadHTMLReport} className="px-3 py-1.5 text-xs bg-indigo-100 text-indigo-700 rounded-lg hover:bg-indigo-200 font-medium">⬇️ Report Card</button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-3">
        {[
          {label:"Assessed",value:assessed.length,color:"border-indigo-500"},
          {label:"Lit Avg",value:`${classLitAvg}%`,color:"border-blue-500"},
          {label:"Num Avg",value:`${classNumAvg}%`,color:"border-orange-500"},
          {label:"Overall Avg",value:`${classOverall}%`,color:"border-green-500"},
          {label:"Promoted",value:assessed.filter((s: any) => s.rounds[activeRoundIdx].promoted).length,color:"border-purple-500"},
        ].map(k => (
          <div key={k.label} className={`bg-white rounded-xl shadow p-3 border-l-4 ${k.color}`}>
            <p className="text-xs text-gray-500">{k.label}</p>
            <p className="text-lg font-bold text-gray-800">{k.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl shadow p-4">
          <h4 className="text-sm font-semibold text-gray-700 mb-3">Level Distribution</h4>
          <div className="space-y-2">
            {Object.entries(levelDist).map(([level, count]) => {
              const pct = assessed.length > 0 ? (count/assessed.length)*100 : 0;
              return (
                <div key={level}>
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-xs font-medium text-gray-600">{level}</span>
                    <span className="text-xs font-bold" style={{color:LEVEL_COLORS[level]}}>{count} ({pct.toFixed(0)}%)</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2.5">
                    <div className="h-2.5 rounded-full" style={{width:`${pct}%`,backgroundColor:LEVEL_COLORS[level]}} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-xl shadow p-4">
          <h4 className="text-sm font-semibold text-gray-700 mb-3">Domain Averages</h4>
          <div className="space-y-1.5">
            {domainData.map((d: any, i: number) => (
              <div key={d.domain} className="flex items-center gap-2">
                <span className="text-xs text-gray-600 w-24 shrink-0">{d.domain}</span>
                <div className="flex-1 bg-gray-200 rounded-full h-2.5">
                  <div className="h-2.5 rounded-full" style={{width:`${Math.min(d.avg,100)}%`,backgroundColor:DOMAIN_COLORS[i%8]}} />
                </div>
                <span className="text-xs font-bold w-12 text-right" style={{color:DOMAIN_COLORS[i%8]}}>{d.avg}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {progressData.length > 1 && (
        <div className="bg-white rounded-xl shadow p-4">
          <h4 className="text-sm font-semibold text-gray-700 mb-3">📈 Class Progress Across Rounds</h4>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={progressData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{fontSize:10}} />
              <YAxis domain={[0,100]} tick={{fontSize:10}} />
              <Tooltip formatter={(v: any) => [`${Number(v).toFixed(1)}%`]} />
              <Legend wrapperStyle={{fontSize:"11px"}} />
              <Line type="monotone" dataKey="overall" name="Overall" stroke="#6366f1" strokeWidth={3} dot={{r:5}} />
              <Line type="monotone" dataKey="literacy" name="Literacy" stroke="#3b82f6" strokeWidth={2} dot={{r:4}} />
              <Line type="monotone" dataKey="numeracy" name="Numeracy" stroke="#f59e0b" strokeWidth={2} dot={{r:4}} />
              <Line type="monotone" dataKey={() => 80} name="Target (80%)" stroke="#22c55e" strokeDasharray="5 5" strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="bg-white rounded-xl shadow p-4">
        <h4 className="text-sm font-semibold text-gray-700 mb-3">Student Rankings — Round {activeRoundIdx+1}</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-indigo-700 text-white">
                <th className="px-3 py-2 text-center w-10">Rank</th>
                <th className="px-3 py-2 text-left min-w-[150px]">Student</th>
                <th className="px-3 py-2 text-center">📖 Literacy</th>
                <th className="px-3 py-2 text-center">🔢 Numeracy</th>
                <th className="px-3 py-2 text-center">Overall</th>
                <th className="px-3 py-2 text-center">Level</th>
                <th className="px-3 py-2 text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...assessed]
                .sort((a: any, b: any) => getRndOverall(b.rounds[activeRoundIdx]) - getRndOverall(a.rounds[activeRoundIdx]))
                .map((s: any, i: number) => {
                  const r = s.rounds[activeRoundIdx];
                  const litA = getRndLitAvg(r);
                  const numA = getRndNumAvg(r);
                  const ov = getRndOverall(r);
                  const lv = getLevel(ov);
                  return (
                    <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                      <td className="px-3 py-2 text-center font-bold text-gray-400">{i+1}</td>
                      <td className="px-3 py-2 font-semibold text-gray-800">{s.student_name}</td>
                      <td className="px-3 py-2 text-center font-bold text-blue-700">{litA.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center font-bold text-orange-600">{numA.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lv.bg} ${lv.color}`}>{ov.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-2 text-center text-xs text-gray-600">{lv.label}</td>
                      <td className="px-3 py-2 text-center text-xs">
                        {r.promoted
                          ? <span className="text-green-600 font-bold">🎉 Promoted</span>
                          : <span className="text-gray-400">In progress</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// Sub-component: Read-only marks table for existing rounds (JSONB aware)
function MarksTable({ students, roundKey, roundIdx, isEditing, localMarks, updateMark, LITERACY_DOMAINS, NUMERACY_DOMAINS, calcAvg, getLevel, onStudentClick }: any) {
  // Detect actual domains from data
  const sampleRnd = students.find((s: any) => s.rounds[roundIdx]?.exists)?.rounds[roundIdx];
  const litDomains = sampleRnd?.literacy_scores ? Object.keys(sampleRnd.literacy_scores) : LITERACY_DOMAINS;
  const numDomains = sampleRnd?.numeracy_scores ? Object.keys(sampleRnd.numeracy_scores) : NUMERACY_DOMAINS;

  const getLitVal = (rnd: any, d: string) => rnd?.literacy_scores?.[d] ?? 0;
  const getNumVal = (rnd: any, d: string) => rnd?.numeracy_scores?.[d] ?? 0;
  const getLitAvg = (rnd: any) => rnd?.literacy_total != null ? +rnd.literacy_total : 0;
  const getNumAvg = (rnd: any) => rnd?.numeracy_total != null ? +rnd.numeracy_total : 0;
  const getOverall = (rnd: any) => rnd?.overall != null ? +rnd.overall : 0;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse" style={{ minWidth:`${300+(litDomains.length+numDomains.length)*70}px` }}>
        <thead>
          <tr className="bg-indigo-700 text-white">
            <th className="px-3 py-2 text-left sticky left-0 bg-indigo-700 min-w-[160px]">Student</th>
            {litDomains.map((d: string) => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[65px] bg-blue-700"><span className="text-blue-200">📖</span> {d.substring(0,5)}</th>)}
            <th className="px-2 py-2 text-center border-l border-indigo-500 bg-blue-800 min-w-[55px]">📖 Avg</th>
            {numDomains.map((d: string) => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[65px] bg-purple-700"><span className="text-orange-200">🔢</span> {d.substring(0,5)}</th>)}
            <th className="px-2 py-2 text-center border-l border-indigo-500 bg-purple-800 min-w-[55px]">🔢 Avg</th>
            <th className="px-2 py-2 text-center border-l border-indigo-500 min-w-[65px]">Overall</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s: any, i: number) => {
            const rnd = s.rounds[roundIdx];
            const litAvg = rnd?.exists ? getLitAvg(rnd) : 0;
            const numAvg = rnd?.exists ? getNumAvg(rnd) : 0;
            const overall = rnd?.exists ? getOverall(rnd) : 0;
            const lv = getLevel(overall);
            const bg = i % 2 === 0 ? "bg-white" : "bg-gray-50";
            return (
              <tr key={s.student_id} className={`border-b border-gray-100 ${bg}`}>
                <td className={`px-3 py-2 sticky left-0 ${bg}`}>
                  <button onClick={() => onStudentClick(s.student_id)} className="text-left hover:text-indigo-600">
                    <span className="font-bold text-gray-800">{s.student_name}</span>
                    <span className="ml-1 text-gray-400 text-xs">({s.rounds.filter((r: any) => r.exists).length} rounds)</span>
                  </button>
                </td>
                {litDomains.map((d: string) => (
                  <td key={d} className="px-2 py-1 text-center border-l border-gray-100">
                    <span className="text-gray-700">{rnd?.exists ? getLitVal(rnd,d) : "—"}</span>
                  </td>
                ))}
                <td className="px-2 py-2 text-center border-l border-blue-100 bg-blue-50">
                  <span className="font-bold text-blue-700">{litAvg.toFixed(1)}%</span>
                </td>
                {numDomains.map((d: string) => (
                  <td key={d} className="px-2 py-1 text-center border-l border-gray-100">
                    <span className="text-gray-700">{rnd?.exists ? getNumVal(rnd,d) : "—"}</span>
                  </td>
                ))}
                <td className="px-2 py-2 text-center border-l border-orange-100 bg-orange-50">
                  <span className="font-bold text-orange-700">{numAvg.toFixed(1)}%</span>
                </td>
                <td className="px-2 py-2 text-center border-l border-gray-100">
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lv.bg} ${lv.color}`}>{overall.toFixed(1)}%</span>
                  {rnd?.promoted && <div className="text-xs text-green-600 font-bold">🎉 Promoted</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Sub-component: New round entry table with number inputs
function NewRoundTable({ students, localMarks, updateMark, LITERACY_DOMAINS, NUMERACY_DOMAINS, calcAvg, getLevel, initMarks }: any) {
  useEffect(() => { if (Object.keys(localMarks).length === 0) initMarks(); }, [students]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse" style={{ minWidth: `${400 + (LITERACY_DOMAINS.length + NUMERACY_DOMAINS.length) * 70}px` }}>
        <thead>
          <tr className="bg-blue-700 text-white">
            <th className="px-3 py-2 text-left sticky left-0 bg-blue-700 min-w-[160px]">Student</th>
            {LITERACY_DOMAINS.map((d: string) => <th key={d} className="px-2 py-2 text-center border-l border-blue-600 min-w-[70px]">📖 {d.substring(0,5)}</th>)}
            <th className="px-2 py-2 text-center border-l border-blue-500 min-w-[55px]">📖%</th>
            {NUMERACY_DOMAINS.map((d: string) => <th key={d} className="px-2 py-2 text-center border-l border-blue-600 min-w-[70px]">🔢 {d.substring(0,5)}</th>)}
            <th className="px-2 py-2 text-center border-l border-blue-500 min-w-[55px]">🔢%</th>
            <th className="px-2 py-2 text-center border-l border-blue-500 min-w-[65px]">Overall</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s: any, i: number) => {
            const litVals = localMarks[s.student_id]?.literacy || Object.fromEntries(LITERACY_DOMAINS.map((d: string) => [d, 0]));
            const numVals = localMarks[s.student_id]?.numeracy || Object.fromEntries(NUMERACY_DOMAINS.map((d: string) => [d, 0]));
            const litAvg = calcAvg(litVals);
            const numAvg = calcAvg(numVals);
            const overall = (litAvg + numAvg) / 2;
            const lv = getLevel(overall);
            const bg = i % 2 === 0 ? "bg-white" : "bg-gray-50";
            return (
              <tr key={s.student_id} className={`border-b border-gray-100 ${bg}`}>
                <td className={`px-3 py-2 font-bold text-gray-800 sticky left-0 ${bg}`}>
                  {s.student_name}
                  <div className="text-gray-400 font-normal text-xs">{s.rounds.filter((r: any) => r.exists).length} prev rounds</div>
                </td>
                {LITERACY_DOMAINS.map((d: string) => (
                  <td key={d} className="px-1 py-1.5 border-l border-gray-100">
                    <input type="number" min={0} max={100} value={litVals[d] ?? 0}
                      onChange={e => updateMark(s.student_id, "literacy", d, Math.min(100, Math.max(0, +e.target.value)))}
                      className="w-full text-center border border-gray-300 rounded px-1 py-1 text-xs font-medium" />
                  </td>
                ))}
                <td className="px-2 py-2 text-center border-l border-blue-100 bg-blue-50">
                  <span className="font-bold text-blue-700">{litAvg.toFixed(0)}%</span>
                </td>
                {NUMERACY_DOMAINS.map((d: string) => (
                  <td key={d} className="px-1 py-1.5 border-l border-gray-100">
                    <input type="number" min={0} max={100} value={numVals[d] ?? 0}
                      onChange={e => updateMark(s.student_id, "numeracy", d, Math.min(100, Math.max(0, +e.target.value)))}
                      className="w-full text-center border border-gray-300 rounded px-1 py-1 text-xs font-medium" />
                  </td>
                ))}
                <td className="px-2 py-2 text-center border-l border-orange-100 bg-orange-50">
                  <span className="font-bold text-orange-700">{numAvg.toFixed(0)}%</span>
                </td>
                <td className="px-2 py-2 text-center border-l border-gray-100">
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lv.bg} ${lv.color}`}>{overall.toFixed(0)}%</span>
                  {overall >= 80 && <div className="text-xs text-green-600 font-bold">🎉 Will promote</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Sub-component: Student baseline profile with charts
function StudentBaselineProfile({ studentId, sectionData, onBack, getLevel, LITERACY_DOMAINS, NUMERACY_DOMAINS }: any) {
  const student = sectionData.students.find((s: any) => s.student_id === studentId);
  if (!student) return null;

  const DOMAIN_COLORS = ["#2196F3","#E91E63","#9C27B0","#FF5722","#00BCD4","#8BC34A","#FF9800","#607D8B"];
  const rounds = student.rounds.filter((r: any) => r.exists);

  // Compute strengths and weaknesses from rolling averages
  const domainAvgs: Record<string, number[]> = {};
  rounds.forEach((r: any) => {
    LITERACY_DOMAINS.forEach((d: string) => { domainAvgs[d] = domainAvgs[d] || []; domainAvgs[d].push(r.literacy_pct?.[d] ?? r.literacy_scores?.[d] ?? 0); });
    NUMERACY_DOMAINS.forEach((d: string) => { domainAvgs[d] = domainAvgs[d] || []; domainAvgs[d].push(r.numeracy_pct?.[d] ?? r.numeracy_scores?.[d] ?? 0); });
  });
  const strengths: string[] = [], weaknesses: string[] = [];
  Object.entries(domainAvgs).forEach(([d, vals]) => {
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (avg >= 80) strengths.push(`${d} — ${avg.toFixed(0)}%`);
    else if (avg < 60) weaknesses.push(`${d} — ${avg.toFixed(0)}%`);
  });

  const lastRound = rounds[rounds.length - 1];
  const litAvg = lastRound ? lastRound?.literacy_total != null ? +lastRound.literacy_total : 0 : 0;
  const numAvg = lastRound ? lastRound?.numeracy_total != null ? +lastRound.numeracy_total : 0 : 0;
  const overall = lastRound ? lastRound.overall : 0;
  const lv = getLevel(overall);

  // Chart data for overall trend
  const chartData = rounds.map((r: any, i: number) => ({
    name: `Round ${i + 1}`,
    overall: r.overall,
    literacy: (r.literacy_total != null ? +r.literacy_total : 0),
    numeracy: (r.numeracy_total != null ? +r.numeracy_total : 0),
  }));

  return (
    <div className="bg-white rounded-xl shadow border border-gray-200 p-4 space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="px-3 py-1.5 text-xs bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 font-medium">← Back</button>
        <h3 className="text-base font-bold text-gray-800">{student.student_name}</h3>
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lv.bg} ${lv.color}`}>{lv.label}</span>
        {lastRound?.promoted && <span className="text-xs text-green-600 font-bold bg-green-50 px-2 py-0.5 rounded-full">🎉 Promoted → {lastRound.promoted_to_stage}</span>}
      </div>

      {rounds.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-6">No assessment rounds yet.</p>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Rounds", value: rounds.length, color: "border-indigo-500" },
              { label: "📖 Literacy", value: `${litAvg.toFixed(1)}%`, color: "border-blue-500" },
              { label: "🔢 Numeracy", value: `${numAvg.toFixed(1)}%`, color: "border-orange-500" },
              { label: "Overall", value: `${overall.toFixed(1)}%`, color: "border-green-500" },
            ].map(k => (
              <div key={k.label} className={`bg-gray-50 rounded-xl p-3 border-l-4 ${k.color}`}>
                <p className="text-xs text-gray-500">{k.label}</p>
                <p className="text-lg font-bold text-gray-800">{k.value}</p>
              </div>
            ))}
          </div>

          {/* Progress charts */}
          {rounds.length > 1 && (
            <>
              <div className="bg-gray-50 rounded-xl p-4">
                <h4 className="text-sm font-semibold text-gray-700 mb-3">📈 Overall Progress</h4>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: any) => [`${Number(v).toFixed(1)}%`]} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Line type="monotone" dataKey="overall" name="Overall" stroke="#6366f1" strokeWidth={3} dot={{ r: 5 }} />
                    <Line type="monotone" dataKey="literacy" name="Literacy" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} />
                    <Line type="monotone" dataKey="numeracy" name="Numeracy" stroke="#f59e0b" strokeWidth={2} dot={{ r: 4 }} />
                    {/* Promotion threshold */}
                    <Line type="monotone" dataKey={() => 80} name="Target (80%)" stroke="#22c55e" strokeDasharray="5 5" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Domain charts */}
              {["literacy", "numeracy"].map(subj => {
                const domains = subj === "literacy" ? LITERACY_DOMAINS : NUMERACY_DOMAINS;
                const domData = rounds.map((r: any, i: number) => {
                  const row: any = { name: `Round ${i+1}` };
                  domains.forEach((d: string) => { row[d] = r[subj][d] || 0; });
                  return row;
                });
                return (
                  <div key={subj} className="bg-gray-50 rounded-xl p-4">
                    <h4 className="text-sm font-semibold text-gray-700 mb-3">{subj === "literacy" ? "📖 Literacy" : "🔢 Numeracy"} — Domain-wise</h4>
                    <ResponsiveContainer width="100%" height={200}>
                      <LineChart data={domData}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: "10px" }} />
                        {domains.map((d: string, i: number) => (
                          <Line key={d} type="monotone" dataKey={d} stroke={DOMAIN_COLORS[i % 8]} strokeWidth={2} dot={{ r: 3 }} />
                        ))}
                        <Line type="monotone" dataKey={() => 80} name="Target" stroke="#22c55e" strokeDasharray="4 4" strokeWidth={1} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                );
              })}
            </>
          )}

          {/* Strengths & Weaknesses */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-green-50 border border-green-200 rounded-xl p-4">
              <h4 className="text-sm font-semibold text-green-800 mb-2">✨ Strengths (≥80%)</h4>
              {strengths.length > 0 ? strengths.map((s, i) => (
                <div key={i} className="text-xs text-green-700 bg-white rounded-lg px-3 py-1.5 mb-1 border border-green-100">{s}</div>
              )) : <p className="text-xs text-green-600">Keep working — strengths will appear here!</p>}
            </div>
            <div className="bg-red-50 border border-red-200 rounded-xl p-4">
              <h4 className="text-sm font-semibold text-red-800 mb-2">📌 Needs Improvement (&lt;60%)</h4>
              {weaknesses.length > 0 ? weaknesses.map((w, i) => (
                <div key={i} className="text-xs text-red-700 bg-white rounded-lg px-3 py-1.5 mb-1 border border-red-100">{w}</div>
              )) : <div className="text-xs text-green-600 bg-white rounded-lg px-3 py-1.5 border border-green-100">No weak areas — great job! 🎉</div>}
            </div>
          </div>

          {/* Assessment history table */}
          <div>
            <h4 className="text-sm font-semibold text-gray-700 mb-2">📋 Assessment History</h4>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-indigo-700 text-white">
                  <th className="px-3 py-2">Round</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Stage</th>
                  <th className="px-3 py-2">📖 Literacy</th>
                  <th className="px-3 py-2">🔢 Numeracy</th>
                  <th className="px-3 py-2">Overall</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r: any, i: number) => {
                  const lv2 = getLevel(r.overall);
                  return (
                    <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                      <td className="px-3 py-2 text-center font-bold text-indigo-700">Round {i+1}</td>
                      <td className="px-3 py-2 text-center text-gray-500">{r.date}</td>
                      <td className="px-3 py-2 text-center capitalize text-gray-600">{r.stage}</td>
                      <td className="px-3 py-2 text-center font-bold text-blue-700">{(r.literacy_total != null ? +r.literacy_total : 0).toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center font-bold text-orange-600">{(r.numeracy_total != null ? +r.numeracy_total : 0).toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lv2.bg} ${lv2.color}`}>{r.overall?.toFixed(1)}%</span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {r.promoted ? <span className="text-green-600 font-bold text-xs">🎉 Promoted → {r.promoted_to_stage}</span> : <span className="text-gray-400 text-xs">In progress</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}


function SelfAITab({ user, academicYear }: any) {
  const GROQ_KEY2 = import.meta.env.VITE_GROQ_API_KEY || "";

  const STAGE_GRADE: Record<string,string> = { foundation:"Grade 2", preparatory:"Grade 5", middle:"Grade 8", secondary:"Grade 10" };
  const STAGE_LABELS: Record<string,string> = { foundation:"Foundation", preparatory:"Preparatory", middle:"Middle", secondary:"Secondary" };
  const STAGE_ORDER = ["foundation","preparatory","middle","secondary"];
  const LIT_DOMAINS = ["Listening","Speaking","Reading","Writing"];
  const NUM_DOMAINS = ["Operations","Base 10","Measurement","Geometry"];
  const ALL_DOMAINS = [...LIT_DOMAINS, ...NUM_DOMAINS];

  // ── Module hub state ──
  const [modules, setModules] = useState<any>(null);
  const [modLoading, setModLoading] = useState(true);
  const [activeModule, setActiveModule] = useState<{subject:string;stage:string;domain:string} | null>(null);
  const [activePracticeSubTab, setActivePracticeSubTab] = useState<"gap"|"custom">("gap");

  // ── Step interaction state ──
  const [reflectionText, setReflectionText] = useState("");
  const [savingStep, setSavingStep] = useState(false);
  const [stepMsg, setStepMsg] = useState("");

  // ── AI paper generation state (reused from original) ──
  const [ppMode, setPpMode] = useState<"practice"|"assessment">("practice");
  const [numQ, setNumQ] = useState(10);
  const [difficulty, setDifficulty] = useState("Mixed");
  const [qTypes, setQTypes] = useState(["MCQ","Short Answer","Case-Based"]);
  const [extraInstructions, setExtraInstructions] = useState("");
  const [totalMarks, setTotalMarks] = useState(50);
  const [generating, setGenerating] = useState(false);
  const [output, setOutput] = useState("");
  const [genMsg, setGenMsg] = useState("");
  const [custComps, setCustComps] = useState<any[]>([]);
  const [loadingComps, setLoadingComps] = useState(false);
  const [baselineData, setBaselineData] = useState<any>(null);
  const [baselineError, setBaselineError] = useState("");
  const [cgSubConcepts, setCgSubConcepts] = useState<Record<string, Array<{concept:string;youtube:string;google:string;diksha:string}>>>({});
  const [cgQueriesLoading, setCgQueriesLoading] = useState(false);

  useEffect(() => { fetchBaseline(); }, [academicYear]);
  useEffect(() => { loadModules(); }, [academicYear]);
  // When opening a module, reset paper output and load reflection
  useEffect(() => {
    if (!activeModule) return;
    setOutput(""); setGenMsg(""); setReflectionText("");
    setCgSubConcepts({});
    if (activeModule.subject === "numeracy" && !["literacy"].includes(activeModule.subject)) {
      // no-op — keep custDomain in sync with module domain when possible
    }
    const domData = getActiveDomainData();
    if (domData?.reflection_text) setReflectionText(domData.reflection_text);
  }, [activeModule]);

  const loadModules = async () => {
    setModLoading(true);
    try {
      const r = await axios.get(`${API}/learning-modules/teacher/${user.id}?academic_year=${academicYear}`);
      setModules(r.data);
    } catch { setModules(null); }
    setModLoading(false);
  };

  const fetchBaseline = async () => {
    setBaselineError("");
    try {
      const r = await axios.get(`${API}/baseline/teacher/${user.id}?academic_year=${academicYear}`);
      setBaselineData(r.data);
    } catch { setBaselineError("Could not load baseline data."); }
  };

  const getActiveDomainData = () => {
    if (!activeModule || !modules) return null;
    const sub = modules[activeModule.subject];
    const inCurrent = sub?.domains?.find((d: any) => d.domain === activeModule.domain);
    if (inCurrent) return inCurrent;
    return sub?.next_stage_domains?.find((d: any) => d.domain === activeModule.domain) ?? null;
  };

  const saveStep = async (fields: Record<string, any>) => {
    if (!activeModule) return;
    setSavingStep(true); setStepMsg("");
    try {
      await axios.post(`${API}/learning-modules/teacher/${user.id}/step`, {
        subject: activeModule.subject,
        stage: activeModule.stage,
        domain: activeModule.domain,
        academic_year: academicYear,
        ...fields,
      });
      await loadModules();
      setStepMsg("Saved!");
      setTimeout(() => setStepMsg(""), 2000);
    } catch { setStepMsg("Save failed."); }
    setSavingStep(false);
  };

  // Fetch competencies for the active module domain (for AI paper generation)
  const fetchDomainComps = async (subject: string, stage: string, domain: string) => {
    const grade = STAGE_GRADE[stage] || "Grade 2";
    setLoadingComps(true);
    setCgSubConcepts({});
    try {
      const apiSubj = subject === "literacy" ? "language" : subject;
      const r = await axios.get(`${API}/activities/competencies?subject=${apiSubj}&stage=${stage}&grade=${encodeURIComponent(grade)}`);
      const all = r.data?.competencies || [];
      const filtered = all.filter((c: any) => (c.domain || "").toLowerCase().includes(domain.toLowerCase()));
      const finalComps = filtered.length ? filtered : all.slice(0, 10);
      setCustComps(finalComps);
      translateCGsForTeachers(finalComps, subject, stage, domain);
    } catch { setCustComps([]); }
    setLoadingComps(false);
  };

  // Groq: for each CG, identify ALL distinct teachable sub-concepts and generate search queries per sub-concept.
  // Simple CGs get 1 entry; complex multi-topic CGs get as many as they actually contain.
  const translateCGsForTeachers = async (comps: any[], subject: string, stage: string, domain: string) => {
    if (!comps.length || !GROQ_KEY2) return;
    setCgQueriesLoading(true);
    const grade = STAGE_GRADE[stage] || "Grade 2";
    const subjectLabel = subject === "literacy" ? "English Language / Literacy" : "Mathematics / Numeracy";
    const cgLines = comps.slice(0, 8).map((c: any) =>
      `[${c.competency_code || "CG"}] ${(c.description || c.desc || "").trim()}`
    ).join("\n\n");

    const prompt = `You are analyzing school curriculum competency goals to help teachers learn HOW TO TEACH each one.

Context: A teacher is the learner. The app will automatically append "teacher training CBSE ${grade} NCERT" to every search query — so DO NOT include those words in your output. Return ONLY the natural-language topic phrase that makes each search unique.

Subject: ${subjectLabel}
Domain: ${domain}
Grade: ${grade}
Curriculum: CBSE India

For each CG:
1. Identify ALL distinct teachable sub-concepts it contains. Be exact — simple CGs have 1; complex CGs at higher grades may have 5, 6, 7 or more. Do not group unrelated ideas; do not create artificial splits.
2. For each sub-concept return a short natural-language phrase (4-8 words) for youtube, google, and diksha. Phrase it as a teacher/trainer would search — like "drawing nets cylinders cones", "total surface area formula derivation cylinder", "open box exposed surface identification". Do NOT include "teacher training", "CBSE", "NCERT", "India", or grade level — those are added automatically.

Competency Goals:
${cgLines}

Respond with ONLY a valid JSON object, no other text:
{
  "<cg_code>": [
    {
      "concept": "<3-7 word sub-concept label a teacher would recognise>",
      "youtube": "<4-8 word core topic phrase for YouTube — no CBSE/NCERT/grade/teacher training>",
      "google": "<4-8 word core topic phrase for Google — no CBSE/NCERT/grade/teacher training>",
      "diksha": "<3-6 word core topic phrase for DIKSHA — no CBSE/NCERT/grade/teacher training>"
    }
  ]
}`;

    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY2}` },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          max_tokens: 4000,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const raw: string = data.choices?.[0]?.message?.content || "{}";
      let parsed: any = {};
      try { parsed = JSON.parse(raw); } catch { /* malformed JSON — stay empty */ }

      const result: Record<string, Array<{concept:string;youtube:string;google:string;diksha:string}>> = {};
      for (const comp of comps.slice(0, 8)) {
        const code = comp.competency_code || "CG";
        const arr = parsed[code];
        if (Array.isArray(arr) && arr.length) {
          result[code] = arr.filter((s: any) => s.concept && (s.youtube || s.google || s.diksha));
        }
      }
      setCgSubConcepts(result);
    } catch { /* silent — UI shows fallback links */ }
    setCgQueriesLoading(false);
  };

  // Generate AI paper for the current module's domain
  const generateForModule = async () => {
    if (!activeModule) return;
    const { subject, stage, domain } = activeModule;
    if (!GROQ_KEY2) { setGenMsg("VITE_GROQ_API_KEY not set."); return; }
    setGenerating(true); setOutput(""); setGenMsg("");

    const grade = STAGE_GRADE[stage] || "Grade 2";
    const diffNote: Record<string,string> = {
      "Easy":"Recall and basic application only.",
      "Moderate":"Mix of recall, application and simple analysis.",
      "Challenging":"Prioritise analysis, evaluation and synthesis.",
      "Mixed":"40% easy, 40% moderate, 20% challenging.",
    };
    const marksNote = ppMode === "assessment" ? `\n- Total marks: ${totalMarks}. Distribute marks proportionally.` : "";
    const extraNote = extraInstructions ? `\n\nEXTRA INSTRUCTIONS:\n${extraInstructions}` : "";
    const compLines = custComps.length
      ? custComps.map((c: any) => `  - [${c.competency_code}]: ${c.description || c.desc || ""}`).join("\n")
      : "  - General competencies";
    const domData = getActiveDomainData();
    const scoreNote = domData?.latest_score !== null ? `Current baseline score: ${domData?.latest_score?.toFixed(1)}% — needs to reach 85% to complete this module.` : "No baseline score yet — use this paper to prepare for the upcoming assessment.";

    const prompt = `You are an expert educational assessor for teacher professional development in India (CBSE/NEP 2020).

Create a ${ppMode === "practice" ? "PRACTICE PAPER" : "ASSESSMENT PAPER"} for teacher ${user?.name} targeting the domain: ${domain.toUpperCase()} (${subject === "literacy" ? "Literacy" : "Numeracy"}).

TEACHER: ${user?.name}
Domain: ${domain} | Subject: ${subject === "literacy" ? "Literacy" : "Numeracy"} | Stage: ${STAGE_LABELS[stage] || stage} | Grade Level: ${grade}
${scoreNote}

COMPETENCIES TO ASSESS:
${compLines}

PAPER REQUIREMENTS:
- Exactly ${numQ} questions
- Question types: ${qTypes.join(", ")}
- Difficulty: ${difficulty} — ${diffNote[difficulty] || "Mixed difficulty"}
- Tag every question with its competency code [CODE]
- Test both THEORETICAL KNOWLEDGE and CLASSROOM APPLICATION
- Include complete Answer Key with explanations${marksNote}${extraNote}

QUESTION FORMAT:
[MCQ] 4 options A/B/C/D, mark correct with ✓, 1-line reason
[SA] Short Answer: model answer 2-3 sentences
[LA] Long Answer: model answer 5-8 sentences
[Case-Based] 4-5 line classroom scenario + question + model answer

Title: ${ppMode === "practice" ? "Practice" : "Assessment"} Paper — ${domain} (${subject === "literacy" ? "Literacy" : "Numeracy"}) — ${user?.name} — ${new Date().toLocaleDateString()}`;

    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY2}` },
        body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: prompt }], max_tokens: 3000 }),
      });
      const d = await res.json();
      if (!res.ok) setGenMsg(`AI Error: ${d.error?.message || res.status}`);
      else setOutput(d.choices?.[0]?.message?.content || "No response");
    } catch (e: any) { setGenMsg(`AI failed: ${(e as Error).message}`); }
    setGenerating(false);
  };

  // Fallback links for a CG when Groq sub-concepts are not yet loaded
  const cgFallbackLinks = (comp: any, subjectArg: string, stageArg: string) => {
    const desc = (comp.description || comp.desc || "").slice(0, 60);
    const grade = STAGE_GRADE[stageArg] || "";
    const dom = activeModule?.domain || "";
    const langTag = subjectArg === "literacy" ? " English" : "";
    return {
      youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to teach ${dom} ${desc}${langTag} ${grade} CBSE teacher training`)}`,
      google:  `https://www.google.com/search?q=${encodeURIComponent(`${dom} ${desc}${langTag} teacher training lesson plan ${grade} CBSE NCERT`)}`,
      diksha:  `https://diksha.gov.in/search?key=${encodeURIComponent(`${dom} ${desc} ${grade} CBSE teacher training`)}`,
    };
  };

  // ── Status helpers ──
  const statusColor = (status: string) => ({
    completed:   "bg-green-100 text-green-800 border-green-300",
    in_progress: "bg-blue-100 text-blue-800 border-blue-300",
    not_started: "bg-gray-100 text-gray-500 border-gray-200",
  }[status] || "bg-gray-100 text-gray-500 border-gray-200");

  const statusLabel = (status: string) => ({
    completed:   "Completed",
    in_progress: "In Progress",
    not_started: "Not Started",
  }[status] || status);

  const statusIcon = (status: string) => ({
    completed:   "✅",
    in_progress: "🔵",
    not_started: "⬜",
  }[status] || "⬜");

  // ── Render: Module Hub (no active module) ──
  const renderHub = () => {
    if (modLoading) return <div className="py-16 text-center text-gray-400 text-sm">Loading your learning modules...</div>;
    if (!modules) return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center">
        <p className="text-sm font-medium text-amber-700">No baseline data yet.</p>
        <p className="text-xs text-amber-600 mt-1">Your learning modules will appear once your AHM enters your first baseline assessment.</p>
      </div>
    );

    const renderSubjectSection = (subject: "literacy" | "numeracy") => {
      const data = modules[subject];
      if (!data) return null;
      const isLit = subject === "literacy";
      const stageIdx = STAGE_ORDER.indexOf(data.current_stage);
      const domains: any[] = data.domains || [];
      const nextDomains: any[] = data.next_stage_domains || [];
      const completedCount = domains.filter((d: any) => d.status === "completed").length;

      return (
        <div className={`bg-white rounded-xl shadow border-l-4 ${isLit ? "border-blue-500" : "border-purple-500"} overflow-hidden`}>
          {/* Subject header */}
          <div className={`px-4 py-3 ${isLit ? "bg-blue-50" : "bg-purple-50"} flex items-center justify-between`}>
            <div>
              <span className="text-sm font-bold text-gray-800">{isLit ? "📖 Literacy" : "🔢 Numeracy"}</span>
              <span className={`ml-2 text-xs font-medium px-2 py-0.5 rounded-full ${isLit ? "bg-blue-100 text-blue-700" : "bg-purple-100 text-purple-700"}`}>
                {STAGE_LABELS[data.current_stage]} Stage
              </span>
            </div>
            <span className="text-xs text-gray-500">{completedCount}/{domains.length} domains done</span>
          </div>

          {/* Stage progress bar */}
          <div className="px-4 pt-3 pb-1">
            <div className="flex items-center gap-1">
              {STAGE_ORDER.map((s, i) => (
                <div key={s} className="flex items-center gap-1">
                  <div className={`flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                    i < stageIdx ? "bg-green-100 text-green-700" :
                    i === stageIdx ? (isLit ? "bg-blue-600 text-white" : "bg-purple-600 text-white") :
                    data.next_stage_unlocked && i === stageIdx + 1 ? "bg-yellow-100 text-yellow-700" :
                    "bg-gray-100 text-gray-400"
                  }`}>
                    {i < stageIdx ? "✓" : i === stageIdx ? "→" : data.next_stage_unlocked && i === stageIdx + 1 ? "🔓" : "🔒"}
                    {" "}{STAGE_LABELS[s]}
                  </div>
                  {i < 3 && <span className="text-gray-300 text-xs">›</span>}
                </div>
              ))}
              {data.teaching_methodology_unlocked && <><span className="text-gray-300 text-xs">›</span><div className="px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700">🏆 Methodology</div></>}
            </div>
          </div>

          {/* Stage cleared banner */}
          {data.stage_cleared && (
            <div className="mx-4 mt-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 font-medium">
              🎉 {STAGE_LABELS[data.current_stage]} stage cleared! {data.next_stage ? `${STAGE_LABELS[data.next_stage]} modules unlocked.` : ""}
            </div>
          )}

          {/* Domain cards — current stage */}
          <div className="px-4 pb-4 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {domains.map((dom: any, idx: number) => (
              <button
                key={dom.domain}
                onClick={() => {
                  setActiveModule({ subject, stage: data.current_stage, domain: dom.domain });
                  setOutput(""); setCustComps([]);
                  const ref = dom.reflection_text || "";
                  setReflectionText(ref);
                  fetchDomainComps(subject, data.current_stage, dom.domain);
                }}
                className={`text-left p-3 rounded-lg border transition-all hover:shadow-md ${
                  dom.status === "completed" ? "border-green-300 bg-green-50" :
                  dom.status === "in_progress" ? "border-blue-300 bg-blue-50" :
                  "border-gray-200 bg-gray-50 hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-gray-700">Module {idx + 1}: {dom.domain}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded-full border font-medium ${statusColor(dom.status)}`}>
                    {statusIcon(dom.status)} {statusLabel(dom.status)}
                  </span>
                </div>
                {dom.priority && <span className="text-xs text-orange-600 font-medium">⚠️ Priority gap</span>}
                {dom.latest_score !== null ? (
                  <div className="mt-1.5">
                    <div className="flex justify-between text-xs text-gray-500 mb-0.5">
                      <span>Latest score</span><span className={dom.latest_score >= 85 ? "text-green-600 font-bold" : dom.latest_score >= 70 ? "text-blue-600" : "text-orange-600"}>{dom.latest_score.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${dom.latest_score >= 85 ? "bg-green-500" : dom.latest_score >= 70 ? "bg-blue-500" : "bg-orange-500"}`} style={{ width: `${dom.latest_score}%` }} />
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">Target: 85% to complete</p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 mt-1">Awaiting baseline assessment</p>
                )}
              </button>
            ))}
          </div>

          {/* Next stage section — if unlocked */}
          {data.next_stage_unlocked && nextDomains.length > 0 && (
            <div className="border-t border-dashed border-gray-200 px-4 pb-4 pt-3">
              <p className="text-xs font-semibold text-yellow-700 mb-2">🔓 {STAGE_LABELS[data.next_stage]} Modules (Unlocked)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {nextDomains.map((dom: any, idx: number) => (
                  <button
                    key={dom.domain}
                    onClick={() => {
                      setActiveModule({ subject, stage: data.next_stage, domain: dom.domain });
                      setOutput(""); setCustComps([]);
                      setReflectionText(dom.reflection_text || "");
                      fetchDomainComps(subject, data.next_stage, dom.domain);
                    }}
                    className="text-left p-3 rounded-lg border border-yellow-200 bg-yellow-50 hover:bg-yellow-100 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-gray-700">Module {idx + 1}: {dom.domain}</span>
                      <span className="text-xs text-yellow-700 font-medium">New Level</span>
                    </div>
                    <p className="text-xs text-gray-400">Awaiting {STAGE_LABELS[data.next_stage]} baseline</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Teaching Methodology — if unlocked */}
          {data.teaching_methodology_unlocked && data.teaching_methodology && (
            <div className="border-t border-amber-200 px-4 pb-4 pt-3 bg-amber-50">
              <p className="text-xs font-bold text-amber-800 mb-1">🏆 Teaching Methodology Module</p>
              <p className="text-xs text-amber-700">{data.teaching_methodology.summary}</p>
              <ul className="mt-2 space-y-0.5">
                {data.teaching_methodology.keySkills.map((s: string, i: number) => (
                  <li key={i} className="text-xs text-amber-600">• {s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    };

    return (
      <div className="space-y-5">
        <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-4">
          <h3 className="text-sm font-bold text-indigo-800 mb-1">My Learning Modules</h3>
          <p className="text-xs text-indigo-600">Your progress is based on AHM-entered baseline assessments. Complete all 4 domains in a subject to advance to the next stage.</p>
        </div>
        {renderSubjectSection("literacy")}
        {renderSubjectSection("numeracy")}
      </div>
    );
  };

  // ── Render: Module Detail ──
  const renderModuleDetail = () => {
    const domData = getActiveDomainData();
    if (!activeModule) return null;
    const { subject, stage, domain } = activeModule;
    const isLit = subject === "literacy";
    const score = domData?.latest_score;
    const completed = domData?.status === "completed";

    return (
      <div className="space-y-4">
        {/* Header + back */}
        <div className="flex items-center gap-3">
          <button onClick={() => setActiveModule(null)} className="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 text-sm">← Back</button>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-gray-800">{isLit ? "📖" : "🔢"} {domain} <span className="font-normal text-gray-400">· {subject === "literacy" ? "Literacy" : "Numeracy"} · {STAGE_LABELS[stage]}</span></h3>
          </div>
          <span className={`text-xs px-2 py-1 rounded-full border font-medium ${statusColor(domData?.status || "not_started")}`}>
            {statusIcon(domData?.status || "not_started")} {statusLabel(domData?.status || "not_started")}
          </span>
        </div>

        {/* Baseline score card */}
        <div className={`rounded-xl p-4 ${completed ? "bg-green-50 border border-green-200" : score !== null && score !== undefined ? "bg-orange-50 border border-orange-200" : "bg-gray-50 border border-gray-200"}`}>
          {score !== null && score !== undefined ? (
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-gray-700">Latest Baseline Score</span>
                <span className={`font-bold ${score >= 85 ? "text-green-600" : "text-orange-600"}`}>{score.toFixed(1)}%</span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${score >= 85 ? "bg-green-500" : "bg-orange-500"}`} style={{ width: `${Math.min(100, score)}%` }} />
              </div>
              {completed
                ? <p className="text-xs text-green-700 mt-1.5 font-medium">Module complete — score ≥ 85%</p>
                : <p className="text-xs text-orange-600 mt-1.5">Needs {(85 - score).toFixed(1)}% more to complete · prepare with the practice paper below</p>
              }
            </div>
          ) : (
            <p className="text-xs text-gray-500">No baseline score yet. Your AHM will enter this during the next assessment round.</p>
          )}
        </div>

        {/* Step 1: Learn */}
        <div className={`bg-white rounded-xl shadow border overflow-hidden ${domData?.step_learn_done ? "border-green-300" : "border-gray-200"}`}>
          <div className={`px-4 py-3 flex items-center justify-between ${domData?.step_learn_done ? "bg-green-50" : "bg-gray-50"}`}>
            <span className="text-xs font-bold text-gray-700">{domData?.step_learn_done ? "✅" : "1️⃣"} Learn — What to Know</span>
            {!domData?.step_learn_done && (
              <button onClick={() => saveStep({ step_learn_done: true })} disabled={savingStep}
                className="px-3 py-1 text-xs bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">
                Mark Read ✓
              </button>
            )}
          </div>
          <div className="px-4 py-3 space-y-2">
            {domData?.content ? (
              <>
                <p className="text-xs text-gray-600 leading-relaxed">{domData.content.summary}</p>
                <div className="mt-2">
                  <p className="text-xs font-semibold text-gray-700 mb-1">Key Skills:</p>
                  <ul className="space-y-0.5">
                    {domData.content.keySkills.map((s: string, i: number) => (
                      <li key={i} className="text-xs text-gray-600">• {s}</li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <p className="text-xs text-gray-400">Content not available for this domain.</p>
            )}
          </div>
        </div>

        {/* Step 2: Resources */}
        <div className={`bg-white rounded-xl shadow border overflow-hidden ${domData?.step_resources_done ? "border-green-300" : "border-gray-200"}`}>
          <div className={`px-4 py-3 flex items-center justify-between ${domData?.step_resources_done ? "bg-green-50" : "bg-gray-50"}`}>
            <span className="text-xs font-bold text-gray-700">{domData?.step_resources_done ? "✅" : "2️⃣"} Resources</span>
            {!domData?.step_resources_done && (
              <button onClick={() => saveStep({ step_resources_done: true })} disabled={savingStep}
                className="px-3 py-1 text-xs bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">
                Viewed ✓
              </button>
            )}
          </div>
          <div className="px-4 py-3 space-y-3">
            {/* Domain-level quick links */}
            <div className="bg-gray-50 rounded-lg p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-600 mb-2">Search by domain — {domain} ({subject === "literacy" ? "Literacy" : "Numeracy"}) · {STAGE_LABELS[stage]} · {STAGE_GRADE[stage]}</p>
              <div className="flex flex-wrap gap-2">
                <a href={`https://diksha.gov.in/search?key=${encodeURIComponent(`${domain} ${subject === "literacy" ? "English" : "Mathematics"} ${STAGE_GRADE[stage]} CBSE`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700">
                  🎓 DIKSHA — {domain}
                </a>
                <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${domain} ${subject === "literacy" ? "literacy English" : "numeracy maths"} ${STAGE_GRADE[stage]} CBSE India teaching`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-medium hover:bg-red-700">
                  ▶️ YouTube — {domain}
                </a>
                <a href={`https://www.google.com/search?q=${encodeURIComponent(`${domain} ${subject === "literacy" ? "English literacy" : "numeracy"} ${STAGE_GRADE[stage]} CBSE worksheet lesson plan India`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700">
                  🔍 Google — {domain} worksheets
                </a>
                <a href={`https://www.google.com/search?q=${encodeURIComponent(`site:ncert.nic.in OR site:cbseacademic.nic.in ${domain} ${STAGE_GRADE[stage]}`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-medium hover:bg-orange-700">
                  📚 NCERT/CBSE — {domain}
                </a>
              </div>
            </div>

            {/* Per-CG sub-concept resources */}
            {custComps.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-600">Resources by competency goal:</p>
                  {cgQueriesLoading && (
                    <span className="text-xs text-indigo-500 animate-pulse">✨ Analysing sub-concepts...</span>
                  )}
                  {!cgQueriesLoading && Object.keys(cgSubConcepts).length > 0 && (
                    <span className="text-xs text-green-600 font-medium">✨ Sub-concepts identified</span>
                  )}
                </div>
                {custComps.slice(0, 8).map((comp: any) => {
                  const code = comp.competency_code || "";
                  const desc = (comp.description || comp.desc || "").slice(0, 130);
                  const subConcepts = cgSubConcepts[code];
                  const fallback = cgFallbackLinks(comp, subject, stage);
                  const gr = STAGE_GRADE[stage] || "";
                  const langTag = subject === "literacy" ? " English" : "";
                  const ResourceBtns = ({ yt, gl, dk }: {yt:string;gl:string;dk:string}) => (
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      <a href={`https://diksha.gov.in/search?key=${encodeURIComponent(`${dk} ${gr} CBSE teacher training`)}`} target="_blank" rel="noopener noreferrer"
                        className="px-2 py-1 bg-green-50 border border-green-200 rounded text-xs text-green-700 font-medium hover:bg-green-100">🎓 DIKSHA</a>
                      <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`how to teach ${yt}${langTag} ${gr} CBSE teacher training`)}`} target="_blank" rel="noopener noreferrer"
                        className="px-2 py-1 bg-red-50 border border-red-200 rounded text-xs text-red-700 font-medium hover:bg-red-100">▶️ YouTube</a>
                      <a href={`https://www.google.com/search?q=${encodeURIComponent(`${gl}${langTag} teacher training lesson plan ${gr} CBSE NCERT`)}`} target="_blank" rel="noopener noreferrer"
                        className="px-2 py-1 bg-blue-50 border border-blue-200 rounded text-xs text-blue-700 font-medium hover:bg-blue-100">🔍 Google</a>
                    </div>
                  );
                  return (
                    <div key={code} className="border border-gray-200 rounded-lg bg-white overflow-hidden">
                      {/* CG header */}
                      <div className="px-3 py-2 bg-indigo-50 border-b border-indigo-100 flex items-start justify-between gap-2">
                        <p className="text-xs font-medium text-gray-800 leading-snug">
                          <span className="font-bold text-indigo-700 mr-1">[{code}]</span>{desc}
                        </p>
                        {subConcepts && (
                          <span className="shrink-0 text-xs px-1.5 py-0.5 bg-indigo-100 border border-indigo-300 rounded text-indigo-700 font-semibold whitespace-nowrap">
                            {subConcepts.length} concept{subConcepts.length !== 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                      {/* Sub-concept list */}
                      <div className="px-3 py-2 space-y-2">
                        {cgQueriesLoading && !subConcepts ? (
                          <div className="h-7 bg-gray-100 rounded animate-pulse" />
                        ) : subConcepts?.length ? (
                          subConcepts.map((sc, i) => (
                            <div key={i} className={`${subConcepts.length > 1 ? "border-l-2 border-indigo-200 pl-2 py-0.5" : ""}`}>
                              {subConcepts.length > 1 && (
                                <p className="text-xs font-semibold text-gray-700">📌 {sc.concept}</p>
                              )}
                              <ResourceBtns yt={sc.youtube} gl={sc.google} dk={sc.diksha} />
                            </div>
                          ))
                        ) : (
                          <ResourceBtns yt={fallback.youtube} gl={fallback.google} dk={fallback.diksha} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {custComps.length === 0 && !loadingComps && (
              <p className="text-xs text-gray-400">No competencies loaded yet for this domain.</p>
            )}
          </div>
        </div>

        {/* Step 3: Practice */}
        <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 flex items-center justify-between">
            <span className="text-xs font-bold text-gray-700">3️⃣ Practice Paper <span className="font-normal text-gray-400">(study tool — not assessed)</span></span>
          </div>
          <div className="px-4 py-3 space-y-3">
            {/* Paper type toggle */}
            <div className="flex gap-2">
              {[{id:"practice",label:"✍️ Practice"},{id:"assessment",label:"📋 Assessment"}].map(p=>(
                <button key={p.id} onClick={()=>setPpMode(p.id as any)}
                  className={`px-3 py-1.5 text-xs rounded-lg border font-medium ${ppMode===p.id?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Questions</label>
                <select value={numQ} onChange={e=>setNumQ(+e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  {[5,10,15,20].map(n=><option key={n}>{n}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Difficulty</label>
                <select value={difficulty} onChange={e=>setDifficulty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  {["Easy","Moderate","Challenging","Mixed"].map(d=><option key={d}>{d}</option>)}
                </select>
              </div>
              {ppMode==="assessment" && (
                <div>
                  <label className="text-xs text-gray-500 block mb-1">Total Marks</label>
                  <input type="number" min={10} max={200} value={totalMarks} onChange={e=>setTotalMarks(+e.target.value)}
                    className="border border-gray-300 rounded px-2 py-1.5 text-xs w-20" />
                </div>
              )}
            </div>

            <div>
              <label className="text-xs text-gray-500 block mb-1">Question Types</label>
              <div className="flex flex-wrap gap-1">
                {["MCQ","Short Answer","Long Answer","True/False","Case-Based"].map(qt=>(
                  <button key={qt} onClick={()=>setQTypes(prev=>prev.includes(qt)?prev.filter(x=>x!==qt):[...prev,qt])}
                    className={`px-2 py-0.5 rounded text-xs border ${qTypes.includes(qt)?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>
                    {qt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs text-gray-500 block mb-1">Extra instructions (optional)</label>
              <textarea value={extraInstructions} onChange={e=>setExtraInstructions(e.target.value)} rows={2}
                placeholder="e.g. include classroom scenarios, focus on foundation level..."
                className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full resize-none" />
            </div>

            {genMsg && <p className="text-xs text-red-600 bg-red-50 rounded p-2">{genMsg}</p>}
            {loadingComps && <p className="text-xs text-gray-400">Loading competencies for this domain...</p>}

            <button onClick={generateForModule} disabled={generating || !GROQ_KEY2}
              className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-xs font-bold rounded-xl hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50">
              {generating ? "⏳ Generating..." : `Generate ${ppMode==="practice"?"Practice":"Assessment"} Paper (${numQ} Qs)`}
            </button>
            {!GROQ_KEY2 && <p className="text-xs text-amber-600 text-center">⚠️ VITE_GROQ_API_KEY not set</p>}

            {output && (
              <div className="mt-2">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-gray-700">Generated Paper</h4>
                  <button onClick={()=>{const b=new Blob([output],{type:"text/plain"});const u=URL.createObjectURL(b);const a=document.createElement("a");a.href=u;a.download=`Paper_${domain}_${user?.name?.replace(/\s+/g,"_")}.txt`;a.click();URL.revokeObjectURL(u);}}
                    className="px-2.5 py-1 bg-indigo-600 text-white text-xs rounded hover:bg-indigo-700">📥 Download</button>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-800 whitespace-pre-wrap break-words font-mono leading-relaxed max-h-[500px] overflow-y-auto border border-gray-200">
                  {output}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Step 4: Reflection */}
        <div className={`bg-white rounded-xl shadow border overflow-hidden ${domData?.reflection_text ? "border-green-300" : "border-gray-200"}`}>
          <div className={`px-4 py-3 ${domData?.reflection_text ? "bg-green-50" : "bg-gray-50"}`}>
            <span className="text-xs font-bold text-gray-700">{domData?.reflection_text ? "✅" : "4️⃣"} Reflection</span>
            <p className="text-xs text-gray-400 mt-0.5">What will you do differently in your teaching after studying this domain?</p>
          </div>
          <div className="px-4 py-3 space-y-2">
            <textarea
              value={reflectionText}
              onChange={e => setReflectionText(e.target.value)}
              rows={4}
              placeholder="Write your reflection here — it will be saved to your portfolio..."
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs resize-none focus:outline-none focus:ring-1 focus:ring-indigo-400"
            />
            {stepMsg && <p className="text-xs text-green-600">{stepMsg}</p>}
            <button onClick={() => saveStep({ reflection_text: reflectionText })} disabled={savingStep || !reflectionText.trim()}
              className="px-4 py-2 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
              {savingStep ? "Saving..." : "Save Reflection"}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 w-full max-w-3xl">
      {baselineError && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{baselineError}</p>}
      {activeModule ? renderModuleDetail() : renderHub()}
    </div>
  );
}

// ── LEGACY SelfAITab helpers (unused stub — kept for tree-shaking) ──
function _legacySelfAITab({ user, academicYear }: any) {
  const GROQ_KEY2 = import.meta.env.VITE_GROQ_API_KEY || "";
  const STAGE_GRADE: Record<string,string> = { foundation:"Grade 2", preparatory:"Grade 5", middle:"Grade 8", secondary:"Grade 10" };
  const LIT_DOMAINS = ["Listening","Speaking","Reading","Writing"];
  const NUM_DOMAINS = ["Operations","Base 10","Measurement","Geometry"];

  const [selfSubTab, setSelfSubTab] = useState<"gap"|"custom"|"resources">("gap");
  const [baselineData, setBaselineData] = useState<any>(null);
  const [baselineError, setBaselineError] = useState("");
  const [mode, setMode] = useState<"gap"|"custom">("gap");
  const [ppMode, setPpMode] = useState<"practice"|"assessment">("practice");
  // Paper settings
  const [numQ, setNumQ] = useState(10);
  const [difficulty, setDifficulty] = useState("Mixed");
  const [qTypes, setQTypes] = useState(["MCQ","Short Answer","Case-Based"]);
  const [focusGap, setFocusGap] = useState("All my gaps");
  const [extraInstructions, setExtraInstructions] = useState("");
  const [totalMarks, setTotalMarks] = useState(50);
  // Custom topic settings
  const [custSubj, setCustSubj] = useState("literacy");
  const [custDomain, setCustDomain] = useState("Listening");
  const [custComps, setCustComps] = useState<any[]>([]);
  const [loadingComps, setLoadingComps] = useState(false);
  // Output
  const [generating, setGenerating] = useState(false);
  const [output, setOutput] = useState("");
  const [msg, setMsg] = useState("");
  // Resource competencies: keyed by "subject_domain"
  const [resourceComps, setResourceComps] = useState<Record<string, any[]>>({});
  const [resourceLoading, setResourceLoading] = useState(false);

  useEffect(() => { fetchBaseline(); }, [academicYear]);
  useEffect(() => { if (selfSubTab === "custom" || mode === "custom") fetchCustomComps(); }, [custSubj, custDomain, baselineData]);
  useEffect(() => { if (selfSubTab === "resources") { setResourceComps({}); loadResourceComps(); } }, [selfSubTab, baselineData]);

  const fetchBaseline = async () => {
    setBaselineError("");
    try {
      const r = await axios.get(`${API}/baseline/teacher/${user.id}?academic_year=${academicYear}`);
      setBaselineData(r.data);
    } catch {
      setBaselineError("Could not load baseline data. Please check your connection.");
    }
  };

  // Fetch competencies for custom mode
  const fetchCustomComps = async () => {
    if (!baselineData?.assessments?.length) return;
    const assessments = baselineData.assessments || [];
    const subjectRounds = assessments.filter((a:any) => a.subject === custSubj);
    const latest = subjectRounds[subjectRounds.length-1];
    const stage = latest?.stage || "foundation";
    const grade = STAGE_GRADE[stage];
    setLoadingComps(true);
    try {
      const apiSubj = custSubj === "literacy" ? "language" : custSubj;
      const r = await axios.get(`${API}/activities/competencies?subject=${apiSubj}&stage=${stage}&grade=${encodeURIComponent(grade)}`);
      const all = r.data?.competencies || [];
      const filtered = all.filter((c:any) => (c.domain||"").toLowerCase().includes(custDomain.toLowerCase()));
      setCustComps(filtered.length ? filtered : all.slice(0, 10));
    } catch { setCustComps([]); }
    setLoadingComps(false);
  };

  // Build gap list with competencies
  const buildGapContext = async () => {
    const assessments = baselineData?.assessments || [];
    const allRounds = [...assessments].sort((a:any,b:any) => a.round > b.round ? 1 : -1);
    const latest = allRounds[allRounds.length-1];

    const gaps: any[] = [];
    if (latest?.literacy_pct) {
      const litAvg = latest.literacy_total ? +latest.literacy_total : 0;
      Object.entries(latest.literacy_pct).forEach(([domain, pct]: [string, any]) => {
        const sc = +pct;
        if (sc < 60) gaps.push({ domain:"Literacy", sub:domain, score:sc, subject:"literacy", stage:latest.gaps?.lit_stage||latest.stage||"foundation", grade:STAGE_GRADE[latest.gaps?.lit_stage||latest.stage||"foundation"]||"Grade 2" });
      });
    }
    if (latest?.numeracy_pct) {
      const numAvg = latest.numeracy_total ? +latest.numeracy_total : 0;
      Object.entries(latest.numeracy_pct).forEach(([domain, pct]: [string, any]) => {
        const sc = +pct;
        if (sc < 60) gaps.push({ domain:"Numeracy", sub:domain, score:sc, subject:"numeracy", stage:latest.gaps?.num_stage||latest.stage||"foundation", grade:STAGE_GRADE[latest.gaps?.num_stage||latest.stage||"foundation"]||"Grade 2" });
      });
    }

    // Fetch ALL competencies for each gap domain
    const gapWithComps = await Promise.all(gaps.map(async (g:any) => {
      const grade = STAGE_GRADE[g.stage];
      try {
        const apiSubj = g.subject === "literacy" ? "language" : g.subject;
        const r = await axios.get(`${API}/activities/competencies?subject=${apiSubj}&stage=${g.stage}&grade=${encodeURIComponent(grade)}`);
        const comps = (r.data?.competencies || []).filter((c:any) =>
          (c.domain||"").toLowerCase().includes(g.sub.toLowerCase())
        );
        return { ...g, grade, competencies: comps };
      } catch { return { ...g, grade, competencies:[] }; }
    }));

    return gapWithComps;
  };

  const generate = async () => {
    if (!baselineData?.assessments?.length) { setMsg("❌ No baseline data found. Complete your assessment first."); return; }
    setGenerating(true); setOutput(""); setMsg("");
    try {
      const assessments = baselineData.assessments || [];
      const sortedRounds = [...assessments].sort((a:any,b:any)=>a.round>b.round?1:-1);
      const latestRound = sortedRounds[sortedRounds.length-1];
      const litAvg = latestRound?.literacy_total ? +latestRound.literacy_total : null;
      const numAvg = latestRound?.numeracy_total ? +latestRound.numeracy_total : null;
      const overallAvg = litAvg!==null&&numAvg!==null?(litAvg+numAvg)/2:litAvg??numAvg??0;

      const diffNote: Record<string,string> = {
        "Easy":"Recall and basic application only.",
        "Moderate":"Mix of recall, application and simple analysis.",
        "Challenging":"Prioritise analysis, evaluation and synthesis.",
        "Mixed":"40% easy, 40% moderate, 20% challenging."
      };
      const marksNote = ppMode === "assessment" ? `\n- Total marks: ${totalMarks}. Distribute marks proportionally across questions.` : "";
      const extraNote = extraInstructions ? `\n\nEXTRA INSTRUCTIONS:\n${extraInstructions}` : "";

      let prompt = "";

      if (selfSubTab === "gap") {
        const gaps = await buildGapContext();
        const selectedGaps = focusGap === "All my gaps" ? gaps : gaps.filter((g:any)=>`${g.domain} – ${g.sub}`===focusGap);

        const compBlock = selectedGaps.map((g:any) => {
          const compLines = g.competencies.length
            ? g.competencies.map((c:any)=>`  - [${c.competency_code}]: ${c.description||c.desc||""}`).join("\n")
            : "  - General competencies";
          return `DOMAIN: ${g.domain} – ${g.sub} | Stage: ${g.stage} | Grade: ${g.grade} | Score: ${g.score.toFixed(0)}%\nCompetencies:\n${compLines}`;
        }).join("\n\n");

        prompt = `You are an expert educational assessor for teacher professional development in India.

Create a ${ppMode === "practice" ? "PRACTICE PAPER" : "ASSESSMENT PAPER"} for teacher ${user?.name} targeting their competency gaps.

TEACHER: ${user?.name}
Overall: ${overallAvg.toFixed(1)}%
Literacy Stage: ${latestRound?.gaps?.lit_stage||latestRound?.stage||"—"} (Grade: ${STAGE_GRADE[latestRound?.gaps?.lit_stage||latestRound?.stage||"foundation"]||"—"})
Numeracy Stage: ${latestRound?.gaps?.num_stage||latestRound?.stage||"—"} (Grade: ${STAGE_GRADE[latestRound?.gaps?.num_stage||latestRound?.stage||"foundation"]||"—"})

FOCUS COMPETENCIES (from gap analysis):
${compBlock || "General competencies — no specific gaps identified; generate enrichment questions"}

PAPER REQUIREMENTS:
- Exactly ${numQ} questions
- Question types: ${qTypes.join(", ")}
- Difficulty: ${difficulty} — ${diffNote[difficulty]||"Mixed difficulty"}
- Tag every question with its competency code [CODE]
- Test both THEORETICAL KNOWLEDGE and CLASSROOM APPLICATION
- Include complete Answer Key with explanations${marksNote}${extraNote}

QUESTION FORMAT:
[MCQ] 4 options A/B/C/D, mark correct with ✓, 1-line reason
[SA] Short Answer: model answer 2-3 sentences
[LA] Long Answer: model answer 5-8 sentences
[TF] True/False: answer + explanation
[Case-Based] 4-5 line classroom scenario + question + model answer

Title: ${ppMode === "practice" ? "Practice" : "Assessment"} Paper — ${user?.name} — ${new Date().toLocaleDateString()}`;

      } else {
        // Custom topic mode
        const compLines = custComps.length
          ? custComps.map((c:any)=>`  - [${c.competency_code}]: ${c.description||c.desc||""}`).join("\n")
          : "  - General competencies";

        const subjectRounds = assessments.filter((a:any)=>a.subject===custSubj);
        const latest = subjectRounds[subjectRounds.length-1];
        const stage = latest?.stage || "foundation";
        const grade = STAGE_GRADE[stage];

        prompt = `You are an expert educational assessor for teacher professional development in India.

Create a ${ppMode === "practice" ? "PRACTICE PAPER" : "ASSESSMENT PAPER"} for teacher ${user?.name}.

TEACHER: ${user?.name}
Subject: ${custSubj === "literacy" ? "Literacy" : "Numeracy"}
Domain: ${custDomain}
Stage: ${stage} | Grade: ${grade}

COMPETENCIES TO ASSESS:
${compLines}

PAPER REQUIREMENTS:
- Exactly ${numQ} questions
- Question types: ${qTypes.join(", ")}
- Difficulty: ${difficulty} — ${diffNote[difficulty]||"Mixed difficulty"}
- Tag every question with its competency code [CODE]
- Test THEORETICAL KNOWLEDGE and CLASSROOM APPLICATION
- Include complete Answer Key${marksNote}${extraNote}

Title: ${ppMode === "practice" ? "Practice" : "Assessment"} Paper — ${user?.name} — ${custSubj} — ${custDomain} — ${new Date().toLocaleDateString()}`;
      }

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method:"POST",
        headers:{"Content-Type":"application/json","Authorization":`Bearer ${GROQ_KEY2}`},
        body: JSON.stringify({ model:"openai/gpt-oss-120b", messages:[{role:"user",content:prompt}], max_tokens:3000 }),
      });
      const d = await res.json();
      if (!res.ok) { setMsg(`❌ GROQ Error ${res.status}: ${d.error?.message||JSON.stringify(d)}`); }
      else setOutput(d.choices?.[0]?.message?.content || "No response from AI");
    } catch(e:any) { setMsg(`❌ AI failed: ${(e as Error).message}`); }
    setGenerating(false);
  };

  // Compute current gaps using latest-per-domain approach (same as Learning Resources logic)
  const getCurrentGaps = () => {
    if (!baselineData?.assessments?.length) return [];
    const allRounds = [...baselineData.assessments].sort((a:any,b:any) => a.round > b.round ? 1 : -1);
    const latestByDomain: Record<string,any> = {};
    allRounds.forEach((a:any) => {
      const litStage = (a.gaps as any)?.lit_stage || a.stage || "foundation";
      const numStage = (a.gaps as any)?.num_stage || a.stage || "foundation";
      if (a.literacy_pct) {
        Object.entries(a.literacy_pct).forEach(([domain, pct]: [string,any]) => {
          latestByDomain[`lit_${domain}`] = { subject:"literacy", domain, score:+pct, stage:litStage, grade:STAGE_GRADE[litStage]||"Grade 2" };
        });
      }
      if (a.numeracy_pct) {
        Object.entries(a.numeracy_pct).forEach(([domain, pct]: [string,any]) => {
          latestByDomain[`num_${domain}`] = { subject:"numeracy", domain, score:+pct, stage:numStage, grade:STAGE_GRADE[numStage]||"Grade 2" };
        });
      }
    });
    return Object.values(latestByDomain).filter((g:any) => g.score < 60);
  };

  // Fetch competencies for all gap domains and build resource map
  const loadResourceComps = async () => {
    const gaps = getCurrentGaps();
    if (!gaps.length) return;
    setResourceLoading(true);
    const map: Record<string, any[]> = {};
    for (const gap of gaps) {
      const key = `${gap.subject}_${gap.domain}`;
      const apiSubj = gap.subject === "literacy" ? "language" : gap.subject;
      try {
        const r = await axios.get(`${API}/activities/competencies?subject=${apiSubj}&stage=${gap.stage}&grade=${encodeURIComponent(gap.grade)}`);
        map[key] = (r.data?.competencies || []).filter((c:any) =>
          (c.domain||"").toLowerCase().includes(gap.domain.toLowerCase())
        );
      } catch { map[key] = []; }
    }
    setResourceComps(map);
    setResourceLoading(false);
  };

  // Per-competency search links — Google, YouTube, DIKSHA
  const getCompLinks = (comp: any, gap: any) => {
    const desc = (comp.description || comp.desc || "").slice(0, 100);
    const grade = gap.grade || "";
    const domainLabel = gap.domain || "";
    const subjectLabel = gap.subject === "literacy" ? "English literacy" : "numeracy mathematics";
    return {
      google: `https://www.google.com/search?q=${encodeURIComponent(`"${desc}" CBSE ${grade} worksheet lesson plan India`)}`,
      google2: `https://www.google.com/search?q=${encodeURIComponent(`${domainLabel} ${subjectLabel} ${grade} CBSE teaching activity worksheet India`)}`,
      youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${domainLabel} ${desc} ${grade} CBSE India teaching classroom activity`)}`,
      diksha: `https://diksha.gov.in/search?key=${encodeURIComponent(`${domainLabel} ${desc} ${grade}`)}`,
    };
  };

  const assessments = baselineData?.assessments || [];
  const latestA = [...assessments].sort((a:any,b:any)=>a.round>b.round?1:-1).slice(-1)[0];
  const gapList: string[] = [];
  if (latestA?.literacy_pct) Object.entries(latestA.literacy_pct).forEach(([d,v]:any) => { if (+v < 60) gapList.push(`Literacy – ${d}`); });
  if (latestA?.numeracy_pct) Object.entries(latestA.numeracy_pct).forEach(([d,v]:any) => { if (+v < 60) gapList.push(`Numeracy – ${d}`); });
  const custDomains = custSubj === "literacy" ? LIT_DOMAINS : NUM_DOMAINS;
  const resourceGaps = getCurrentGaps();

  const SELF_SUB_TABS = [
    { id:"gap",       label:"📌 Based on My Gaps",   desc:"Generate a practice or assessment paper targeting your specific competency gap areas" },
    { id:"custom",    label:"🎯 Custom Topic",         desc:"Generate questions for any literacy or numeracy domain of your choice" },
    { id:"resources", label:"📚 Learning Resources",  desc:"Search links for your current gap areas — Google, YouTube, Khan Academy" },
  ];

  return (
    <div className="space-y-4 w-full max-w-3xl">
      <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-4">
        <h3 className="text-sm font-bold text-indigo-800 mb-1">✨ My Learning</h3>
        <p className="text-xs text-indigo-600">AI-powered practice papers and learning resources based on your competency baseline.</p>
      </div>

      {/* Sub-tab bar */}
      <div className="flex gap-2 overflow-x-auto pb-1 flex-nowrap">
        {SELF_SUB_TABS.map(t=>(
          <button key={t.id} onClick={()=>setSelfSubTab(t.id as any)}
            className={`px-3 py-2 text-xs rounded-lg font-medium whitespace-nowrap flex-shrink-0 ${selfSubTab===t.id?"bg-purple-600 text-white":"bg-white border border-gray-300 text-gray-600 hover:bg-purple-50"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="bg-gray-50 rounded-lg px-4 py-2 text-xs text-gray-500 italic">
        {SELF_SUB_TABS.find(t=>t.id===selfSubTab)?.desc}
      </div>

      {baselineError && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{baselineError}</p>}

      {/* ── BASED ON MY GAPS ── */}
      {selfSubTab === "gap" && (
        <div className="space-y-4">
          {!assessments.length ? (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">No baseline data found for {academicYear}. Complete assessment first.</div>
          ) : (
            <>
              {/* Paper type */}
              <div className="bg-white rounded-xl shadow p-4 flex gap-2 flex-wrap">
                {[{id:"practice",label:"✍️ Practice Paper"},{id:"assessment",label:"📋 Assessment Paper"}].map(p=>(
                  <button key={p.id} onClick={()=>setPpMode(p.id as any)}
                    className={`px-4 py-2 text-xs rounded-lg border font-medium ${ppMode===p.id?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="bg-white rounded-xl shadow p-4 space-y-3">
                {gapList.length === 0 ? (
                  <div className="text-sm text-green-700 bg-green-50 rounded-lg p-3">🎉 No gaps found — above average in all domains! Paper will cover enrichment topics.</div>
                ) : (
                  <div>
                    <label className="text-xs text-gray-500 font-semibold block mb-1">Your Gap Areas (below 60%)</label>
                    <div className="flex flex-wrap gap-2 mb-3">
                      {gapList.map(g=><span key={g} className="px-2 py-1 bg-orange-100 text-orange-800 rounded-full text-xs">⚠️ {g}</span>)}
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">Focus on</label>
                      <select value={focusGap} onChange={e=>setFocusGap(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full max-w-xs">
                        <option>All my gaps</option>
                        {gapList.map(g=><option key={g}>{g}</option>)}
                      </select>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">No. of Questions</label>
                    <select value={numQ} onChange={e=>setNumQ(+e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                      {[5,10,15,20].map(n=><option key={n}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 block mb-1">Difficulty</label>
                    <select value={difficulty} onChange={e=>setDifficulty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                      {["Easy","Moderate","Challenging","Mixed"].map(d=><option key={d}>{d}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-xs text-gray-500 block mb-1">Question Types</label>
                    <div className="flex flex-wrap gap-1">
                      {["MCQ","Short Answer","Long Answer","True/False","Fill-in-Blank","Case-Based"].map(qt=>(
                        <button key={qt} onClick={()=>setQTypes(prev=>prev.includes(qt)?prev.filter(x=>x!==qt):[...prev,qt])}
                          className={`px-2 py-0.5 rounded text-xs border ${qTypes.includes(qt)?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>
                          {qt}
                        </button>
                      ))}
                    </div>
                  </div>
                  {ppMode === "assessment" && (
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">Total Marks</label>
                      <input type="number" min={10} max={200} value={totalMarks} onChange={e=>setTotalMarks(+e.target.value)}
                        className="border border-gray-300 rounded px-2 py-1.5 text-xs w-24" />
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label className="text-xs text-gray-500 block mb-1">Extra Instructions (optional)</label>
                    <textarea value={extraInstructions} onChange={e=>setExtraInstructions(e.target.value)}
                      rows={2} placeholder="e.g. include classroom application scenarios, focus on theory..."
                      className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full resize-none" />
                  </div>
                </div>
              </div>

              {msg && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{msg}</p>}
              <button onClick={generate} disabled={generating||!GROQ_KEY2}
                className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm font-bold rounded-xl hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50">
                {generating ? "⏳ Generating..." : `🎯 Generate ${ppMode==="practice"?"Practice":"Assessment"} Paper (${numQ} questions)`}
              </button>
              {!GROQ_KEY2 && <p className="text-xs text-amber-600 text-center">⚠️ VITE_GROQ_API_KEY not set in .env</p>}
            </>
          )}
        </div>
      )}

      {/* ── CUSTOM TOPIC ── */}
      {selfSubTab === "custom" && (
        <div className="space-y-4">
          {/* Paper type */}
          <div className="bg-white rounded-xl shadow p-4 flex gap-2 flex-wrap">
            {[{id:"practice",label:"✍️ Practice Paper"},{id:"assessment",label:"📋 Assessment Paper"}].map(p=>(
              <button key={p.id} onClick={()=>setPpMode(p.id as any)}
                className={`px-4 py-2 text-xs rounded-lg border font-medium ${ppMode===p.id?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
                {p.label}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-xl shadow p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Subject</label>
                <select value={custSubj} onChange={e=>{setCustSubj(e.target.value);setCustDomain(e.target.value==="literacy"?"Listening":"Operations");}} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  <option value="literacy">📖 Literacy</option>
                  <option value="numeracy">🔢 Numeracy</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Domain</label>
                <select value={custDomain} onChange={e=>setCustDomain(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  {custDomains.map(d=><option key={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">No. of Questions</label>
                <select value={numQ} onChange={e=>setNumQ(+e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  {[5,10,15,20].map(n=><option key={n}>{n}</option>)}
                </select>
              </div>
            </div>

            {loadingComps ? (
              <div className="text-xs text-gray-400">Loading competencies...</div>
            ) : custComps.length > 0 ? (
              <div className="bg-indigo-50 rounded-lg p-3">
                <p className="text-xs font-semibold text-indigo-800 mb-2">{custComps.length} competencies found</p>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {custComps.map((c:any,i:number)=>(
                    <div key={i} className="flex gap-2 text-xs">
                      <span className="font-mono text-indigo-600 font-bold shrink-0">[{c.competency_code}]</span>
                      <span className="text-gray-600 truncate">{c.description||c.desc}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs text-gray-400 bg-gray-50 rounded p-3">No competencies found for this selection. Questions will be general.</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Difficulty</label>
                <select value={difficulty} onChange={e=>setDifficulty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full">
                  {["Easy","Moderate","Challenging","Mixed"].map(d=><option key={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Question Types</label>
                <div className="flex flex-wrap gap-1">
                  {["MCQ","Short Answer","Long Answer","Case-Based"].map(qt=>(
                    <button key={qt} onClick={()=>setQTypes(prev=>prev.includes(qt)?prev.filter(x=>x!==qt):[...prev,qt])}
                      className={`px-2 py-0.5 rounded text-xs border ${qTypes.includes(qt)?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>
                      {qt}
                    </button>
                  ))}
                </div>
              </div>
              {ppMode === "assessment" && (
                <div>
                  <label className="text-xs text-gray-500 block mb-1">Total Marks</label>
                  <input type="number" min={10} max={200} value={totalMarks} onChange={e=>setTotalMarks(+e.target.value)}
                    className="border border-gray-300 rounded px-2 py-1.5 text-xs w-24" />
                </div>
              )}
              <div className="col-span-2">
                <label className="text-xs text-gray-500 block mb-1">Extra Instructions (optional)</label>
                <textarea value={extraInstructions} onChange={e=>setExtraInstructions(e.target.value)}
                  rows={2} placeholder="e.g. include classroom application scenarios, focus on theory..."
                  className="border border-gray-300 rounded px-2 py-1.5 text-xs w-full resize-none" />
              </div>
            </div>
          </div>

          {msg && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{msg}</p>}
          <button onClick={generate} disabled={generating||!GROQ_KEY2}
            className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm font-bold rounded-xl hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50">
            {generating ? "⏳ Generating..." : `🎯 Generate ${ppMode==="practice"?"Practice":"Assessment"} Paper (${numQ} questions)`}
          </button>
          {!GROQ_KEY2 && <p className="text-xs text-amber-600 text-center">⚠️ VITE_GROQ_API_KEY not set in .env</p>}
        </div>
      )}

      {/* ── LEARNING RESOURCES ── */}
      {selfSubTab === "resources" && (
        <div className="space-y-4">
          <div className="bg-purple-50 border border-purple-200 rounded-xl p-4">
            <h4 className="text-sm font-bold text-purple-800 mb-1">📚 Learning Resources for Your Gap Areas</h4>
            <p className="text-xs text-purple-600">Competency-level resources for each gap domain — every competency gets specific Google, YouTube and DIKSHA links.</p>
          </div>

          {!assessments.length ? (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">No baseline data found for {academicYear}. Complete assessment first.</div>
          ) : resourceLoading ? (
            <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Loading competency resources…</div>
          ) : resourceGaps.length === 0 ? (
            <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center">
              <p className="text-2xl mb-2">🎉</p>
              <p className="text-sm font-medium text-green-700">No current gap areas! All domains are above 60% in your latest assessment.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-gray-500 px-1">{resourceGaps.length} gap domain{resourceGaps.length!==1?"s":""} · click any link to open in a new tab</p>
              {resourceGaps.map((gap:any) => {
                const key = `${gap.subject}_${gap.domain}`;
                const comps: any[] = resourceComps[key] || [];
                const isLit = gap.subject === "literacy";
                return (
                  <div key={key} className={`bg-white rounded-xl shadow overflow-hidden border-l-4 ${isLit?"border-blue-500":"border-purple-500"}`}>
                    {/* Domain header */}
                    <div className={`px-4 py-3 ${isLit?"bg-blue-50":"bg-purple-50"}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-gray-800">{isLit?"📖":"🔢"} {isLit?"Literacy":"Numeracy"} — {gap.domain}</span>
                        <span className="text-xs text-gray-500">{gap.score.toFixed(0)}% · {gap.stage} · {gap.grade}</span>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">{comps.length} competenc{comps.length===1?"y":"ies"}</p>
                    </div>
                    {/* Domain-level quick links */}
                    <div className="px-4 pt-3 pb-1 flex flex-wrap gap-2">
                      <a href={`https://diksha.gov.in/search?key=${encodeURIComponent(`${gap.domain} ${gap.subject === "literacy" ? "English" : "Mathematics"} ${gap.grade} CBSE`)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-green-600 text-white rounded text-xs font-medium hover:bg-green-700">🎓 DIKSHA — {gap.domain}</a>
                      <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${gap.domain} ${gap.subject === "literacy" ? "literacy English" : "numeracy maths"} ${gap.grade} CBSE India teaching`)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-red-600 text-white rounded text-xs font-medium hover:bg-red-700">▶️ YouTube — {gap.domain}</a>
                      <a href={`https://www.google.com/search?q=${encodeURIComponent(`${gap.domain} ${gap.subject === "literacy" ? "English literacy" : "numeracy"} ${gap.grade} CBSE worksheet lesson plan India`)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700">🔍 Google — {gap.domain}</a>
                      <a href={`https://www.google.com/search?q=${encodeURIComponent(`site:ncert.nic.in OR site:cbseacademic.nic.in ${gap.domain} ${gap.grade}`)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-orange-600 text-white rounded text-xs font-medium hover:bg-orange-700">📚 NCERT/CBSE</a>
                    </div>
                    {/* Per-competency resource rows */}
                    <div className="px-4 py-3 space-y-3">
                      {comps.length === 0 ? (
                        <p className="text-xs text-gray-400 italic">No competencies found for this domain.</p>
                      ) : comps.map((comp:any) => {
                        const links = getCompLinks(comp, gap);
                        const desc = (comp.description || comp.desc || "").slice(0, 100);
                        return (
                          <div key={comp.competency_code} className="border border-gray-100 rounded-lg p-3 bg-gray-50">
                            <p className="text-xs font-medium text-gray-700 mb-2 leading-snug">
                              <span className={`font-bold mr-1 ${isLit?"text-blue-600":"text-purple-600"}`}>[{comp.competency_code}]</span>
                              {desc}
                            </p>
                            <div className="flex gap-1.5 flex-wrap">
                              <a href={links.diksha} target="_blank" rel="noopener noreferrer"
                                className="px-2 py-0.5 bg-green-50 hover:bg-green-100 border border-green-200 rounded text-xs text-green-700 font-medium">
                                🎓 DIKSHA
                              </a>
                              <a href={links.youtube} target="_blank" rel="noopener noreferrer"
                                className="px-2 py-0.5 bg-red-50 hover:bg-red-100 border border-red-200 rounded text-xs text-red-700 font-medium">
                                ▶️ YouTube
                              </a>
                              <a href={links.google} target="_blank" rel="noopener noreferrer"
                                className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded text-xs text-blue-700 font-medium">
                                🔍 Google (exact CG)
                              </a>
                              <a href={links.google2} target="_blank" rel="noopener noreferrer"
                                className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded text-xs text-indigo-700 font-medium">
                                🔍 Google (domain)
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Shared output — shown for gap & custom paper generation */}
      {(selfSubTab==="gap"||selfSubTab==="custom") && output && (
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-bold text-gray-800">Generated Paper</h4>
            <button onClick={()=>{const b=new Blob([output],{type:"text/plain"});const u=URL.createObjectURL(b);const a=document.createElement("a");a.href=u;a.download=`Paper_${user?.name?.replace(/\s+/g,"_")}_${new Date().toISOString().split("T")[0]}.txt`;a.click();URL.revokeObjectURL(u);}}
              className="px-3 py-1.5 bg-indigo-600 text-white text-xs rounded-lg hover:bg-indigo-700">
              📥 Download .txt
            </button>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-xs text-gray-800 whitespace-pre-wrap break-words font-mono leading-relaxed max-h-[600px] overflow-y-auto border border-gray-200">
            {output}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// PROMOTION TAB — class teacher only
// ─────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// FOR STUDENTS TAB  (merged AI Tools + AI Homework)
// Gap logic is preserved exactly:
//   PASA  → latestByCode: iterate examSummary chronologically, last write wins per competency_code
//   Baseline → sort rounds, take slice(-1)[0], check literacy_pct/numeracy_pct < 60%
// ─────────────────────────────────────────────────────────────────────────────
function AIToolsTab({ user, mappings, academicYear }: any) {
  const GROQ_KEY = import.meta.env.VITE_GROQ_API_KEY || "";

  const allMappings: any[] = mappings?.mappings || [];
  const teacherSubjects: string[] = [...new Set(allMappings.map((m:any) => m.subject).filter(Boolean))] as string[];
  const classGrade = mappings?.class_grade || allMappings[0]?.grade || "";
  const classSection = mappings?.class_section || allMappings[0]?.section || "";
  const isClassTeacher = !!(mappings?.is_class_teacher);

  const [subTab, setSubTab] = useState<"ame"|"practice"|"assessment"|"parent"|"history">("ame");
  const [selectedSubject, setSelectedSubject] = useState(teacherSubjects[0] || "");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [gapStatus, setGapStatus] = useState("");

  // AME
  const [competencies, setCompetencies] = useState<any[]>([]);
  const [selectedCompetency, setSelectedCompetency] = useState<any>(null);
  const [loadingComp, setLoadingComp] = useState(false);
  const [generatedAME, setGeneratedAME] = useState<{a:string;m:string;e:string}|null>(null);

  // Practice / Assessment — multi-student
  const [students, setStudents] = useState<any[]>([]);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [gapSource, setGapSource] = useState<"pasa"|"baseline">("pasa");
  const [numQ, setNumQ] = useState(10);
  const [difficulty, setDifficulty] = useState("Mixed");
  const [qTypes, setQTypes] = useState<string[]>(["Multiple Choice (MCQ)","Short Answer","Case-Based Short Answer"]);
  const [extraInstructions, setExtraInstructions] = useState("");
  const [totalMarks, setTotalMarks] = useState(50);
  const [practiceOutput, setPracticeOutput] = useState("");
  const [assessmentOutput, setAssessmentOutput] = useState("");
  const MAX_STUDENTS = 10;

  // Parent suggestions
  const [selectedParentStudent, setSelectedParentStudent] = useState<any>(null);
  const [parentContext, setParentContext] = useState("");
  const [parentOutput, setParentOutput] = useState("");

  // History
  const [history, setHistory] = useState<any[]>([]);
  const [historyFilter, setHistoryFilter] = useState("all");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [expandedRecord, setExpandedRecord] = useState<string|null>(null);

  // Auto-loads
  useEffect(() => { if (selectedSubject) fetchCompetencies(); }, [selectedSubject, classGrade]);
  useEffect(() => { if (allMappings.length > 0) fetchStudents(); }, [mappings]);
  useEffect(() => { if (subTab==="history") fetchHistory(); }, [subTab, historyFilter]);
  useEffect(() => { if (subTab==="parent" && selectedParentStudent) fetchActivityGaps(selectedParentStudent.id); }, [selectedParentStudent]);

  const fetchCompetencies = async () => {
    if (!selectedSubject) return;
    const normSubject = toCompetencySubject(selectedSubject);
    setLoadingComp(true);
    try {
      // Try with grade first, fallback to subject only
      let url = `${API}/activities/competencies?subject=${encodeURIComponent(normSubject)}`;
      if (classGrade) url += `&grade=${encodeURIComponent(classGrade)}`;
      let r = await axios.get(url);
      let comps = r.data?.competencies || [];
      // If no results with grade, try without grade filter
      if (comps.length === 0 && classGrade) {
        r = await axios.get(`${API}/activities/competencies?subject=${encodeURIComponent(normSubject)}`);
        comps = r.data?.competencies || [];
      }
      setCompetencies(comps);
    } catch {}
    setLoadingComp(false);
  };

  // Fetch activity gaps for a student - for parent suggestions
  const [activityGaps, setActivityGaps] = useState<any[]>([]);
  const [loadingActivityGaps, setLoadingActivityGaps] = useState(false);

  const fetchActivityGaps = async (studentId: string) => {
    setLoadingActivityGaps(true);
    setActivityGaps([]);
    try {
      const r = await axios.get(`${API}/activities/longitudinal/student/${studentId}`);
      const gaps: any[] = [];
      (r.data?.longitudinal || []).forEach((yr: any) => {
        (yr.subjects || []).forEach((sub: any) => {
          (sub.competencies || []).forEach((c: any) => {
            if (c.avg_score !== null && c.avg_score < 60) {
              gaps.push({ subject: sub.subject, competency_code: c.competency_code, competency_name: c.competency_name, avg_score: c.avg_score });
            }
          });
        });
      });
      setActivityGaps(gaps);
    } catch {}
    setLoadingActivityGaps(false);
  };

  const fetchStudents = async () => {
    try {
      let allStudents: any[] = [];
      if (classGrade && classSection) {
        // Class teacher - fetch from own class
        const r = await axios.get(`${API}/students?grade=${encodeURIComponent(classGrade)}&section=${encodeURIComponent(classSection)}`);
        allStudents = r.data?.data || r.data || [];
      } else {
        // Subject teacher - fetch from all assigned sections
        const seen = new Set<string>();
        for (const m of allMappings) {
          if (!m.grade || !m.section) continue;
          const key = `${m.grade}__${m.section}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const r = await axios.get(`${API}/students?grade=${encodeURIComponent(m.grade)}&section=${encodeURIComponent(m.section)}`);
          allStudents.push(...(r.data?.data || r.data || []));
        }
      }
      setStudents(allStudents.filter((s:any) => s.is_active !== false));
    } catch {}
  };

  // Fetch gaps for one student — returns formatted string for prompt building.
  // Gap logic is preserved exactly:
  //   PASA: latestByCode — iterates examSummary in order, last write per competency_code wins
  //   Baseline: sort by round, take slice(-1)[0], check literacy_pct/numeracy_pct < 60%
  const fetchGapsForOneStudent = async (studentId: string): Promise<string> => {
    try {
      if (gapSource === "pasa") {
        const r = await axios.get(`${API}/pasa/student/${studentId}/analysis?academic_year=${academicYear}`);
        if (!r.data) return "  no PASA data available";
        const latestByCode: Record<string, any> = {};
        (r.data.examSummary || []).forEach((exam: any) => {
          Object.entries(exam.subjects || {}).forEach(([sub, sd]: [string, any]) => {
            if (selectedSubject && sub.toLowerCase() !== selectedSubject.toLowerCase()) return;
            (sd.competency_scores || []).forEach((cs: any) => {
              if (cs.marks_obtained !== null && cs.max_marks > 0) {
                const pct = (cs.marks_obtained / cs.max_marks) * 100;
                latestByCode[cs.competency_code] = { code: cs.competency_code, name: cs.competency_name, pct };
              }
            });
          });
        });
        const gaps = Object.values(latestByCode).filter((c: any) => c.pct < 60);
        if (!gaps.length) return "  above 60% in all PA/SA competencies — generate enrichment questions";
        return gaps.map((c: any) => `  - [${c.code}] ${c.name}: ${c.pct.toFixed(0)}%`).join("\n");
      } else {
        const r = await axios.get(`${API}/baseline/student/${studentId}/portfolio`);
        const allA: any[] = r.data?.assessments || [];
        const latestA = allA.sort((a: any, b: any) => a.round > b.round ? 1 : -1).slice(-1)[0];
        if (!latestA) return "  no baseline data available";
        const SGRADE: Record<string,string> = { foundation:"Grade 2", preparatory:"Grade 5", middle:"Grade 8", secondary:"Grade 10" };
        const domainGaps: Array<{label:string; apiSubj:string; domain:string; score:number; stage:string; grade:string}> = [];
        if (latestA.literacy_pct) {
          const stage = latestA.gaps?.lit_stage || latestA.stage || "foundation";
          Object.entries(latestA.literacy_pct).forEach(([domain, score]: [string, any]) => {
            if (+score < 60) domainGaps.push({ label:"Literacy", apiSubj:"language", domain, score:+score, stage, grade:SGRADE[stage]||"Grade 2" });
          });
        }
        if (latestA.numeracy_pct) {
          const stage = latestA.gaps?.num_stage || latestA.stage || "foundation";
          Object.entries(latestA.numeracy_pct).forEach(([domain, score]: [string, any]) => {
            if (+score < 60) domainGaps.push({ label:"Numeracy", apiSubj:"numeracy", domain, score:+score, stage, grade:SGRADE[stage]||"Grade 2" });
          });
        }
        if (!domainGaps.length) return "  above 60% in all baseline domains — generate enrichment questions";
        const lines: string[] = [];
        for (const dg of domainGaps) {
          try {
            const cr = await axios.get(`${API}/activities/competencies?subject=${dg.apiSubj}&stage=${dg.stage}&grade=${encodeURIComponent(dg.grade)}`);
            const comps = (cr.data?.competencies || []).filter((c:any) => (c.domain||"").toLowerCase().includes(dg.domain.toLowerCase()));
            if (comps.length) {
              lines.push(`  ${dg.label} / ${dg.domain} (${dg.score.toFixed(0)}%) — all ${comps.length} competencies:`);
              comps.forEach((c:any) => lines.push(`    - [${c.competency_code}] ${c.description}`));
            } else {
              lines.push(`  - ${dg.label} / ${dg.domain}: ${dg.score.toFixed(0)}%`);
            }
          } catch {
            lines.push(`  - ${dg.label} / ${dg.domain}: ${dg.score.toFixed(0)}%`);
          }
        }
        return lines.join("\n");
      }
    } catch {
      return "  gap data unavailable — generate general subject questions";
    }
  };

  const callGroq = async (prompt: string, maxTokens = 2500): Promise<string> => {
    if (!GROQ_KEY) throw new Error("VITE_GROQ_API_KEY is not set — contact admin to configure the AI key.");
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
      body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: prompt }], max_tokens: maxTokens, temperature: 0.7 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || `Groq API error ${res.status}`);
    const content = data.choices?.[0]?.message?.content || "";
    if (!content) throw new Error("Groq returned an empty response — please try again.");
    return content;
  };

  // Generate AME homework
  const generateAME = async () => {
    if (!selectedCompetency) { setMsg("❌ Select a competency first"); return; }
    setGenerating(true); setGeneratedAME(null); setMsg("");
    try {
      const prompt = `You are an experienced teacher creating differentiated homework for ${selectedSubject}, Grade ${classGrade}.
Competency: [${selectedCompetency.code || ""}] ${selectedCompetency.name}

Create 3 sets of homework (5 questions each) for different learning levels.
Format EXACTLY as:
===A===
[5 challenging/extension questions for ABOVE AVERAGE students]
===M===
[5 standard questions for AVERAGE students]
===E===
[5 simple/foundational questions for EMERGING students]

Make each question clear, age-appropriate, directly testing the competency.`;
      const raw = await callGroq(prompt);
      const aMatch = raw.match(/===A===([\s\S]*?)===M===/);
      const mMatch = raw.match(/===M===([\s\S]*?)===E===/);
      const eMatch = raw.match(/===E===([\s\S]*)$/);
      setGeneratedAME({ a: aMatch?.[1]?.trim()||raw, m: mMatch?.[1]?.trim()||raw, e: eMatch?.[1]?.trim()||raw });
    } catch(err: any) { setMsg(`❌ ${err?.message || "Generation failed — check AI key."}`); }
    setGenerating(false);
  };

  // Generate Practice or Assessment paper — one student at a time to stay under TPM limit
  const generatePaper = async (type: "Practice"|"Assessment") => {
    if (!selectedStudents.length) { setMsg("❌ Select at least one student"); return; }
    setGenerating(true); setPracticeOutput(""); setAssessmentOutput(""); setMsg(""); setGapStatus("");
    const diffNote: Record<string,string> = {
      Easy:"All questions: recall and basic application only.",
      Moderate:"Mix of recall, application and simple analysis.",
      Challenging:"Focus on analysis, evaluation and synthesis.",
      Mixed:"Mix 40% easy, 40% moderate, 20% challenging.",
    };
    const marksNote = type === "Assessment" ? `\nTotal marks: ${totalMarks}. Distribute marks proportionally.` : "";
    const extraNote = extraInstructions ? `\nExtra instructions: ${extraInstructions}` : "";
    const outputs: string[] = [];
    try {
      for (let i = 0; i < selectedStudents.length; i++) {
        const id = selectedStudents[i];
        const student = students.find((s:any) => s.id === id);
        if (!student) continue;
        setGapStatus(`[${i+1}/${selectedStudents.length}] Fetching gaps for ${student.name}...`);
        const rawGaps = await fetchGapsForOneStudent(id);
        // Trim to top 5 gap lines to keep prompt small
        const trimmedGaps = rawGaps.split("\n").slice(0, 10).join("\n");
        setGapStatus(`[${i+1}/${selectedStudents.length}] Generating for ${student.name}...`);
        const prompt = `Create a ${type === "Practice" ? "Practice" : "Assessment"} Paper for ${student.name}, Grade ${classGrade}, Subject: ${selectedSubject||"Mixed"}.
Gap areas (below 60%):\n${trimmedGaps}
Requirements: ${numQ} questions | Types: ${qTypes.join(", ")} | Difficulty: ${difficulty} — ${diffNote[difficulty]||"Mixed"}${marksNote}${extraNote}
Tag each question [CODE]. Include Answer Key. Age-appropriate for Grade ${classGrade}.
Format: [MCQ] A/B/C/D with ✓ answer | [SA] 2-3 sentence answer | [FIB] with answer | [CBSA] scenario+answer`;
        const out = await callGroq(prompt, Math.min(600 + numQ * 80, 3000));
        outputs.push(`${"═".repeat(60)}\n${type.toUpperCase()} PAPER — ${student.name}\n${"═".repeat(60)}\n${out}`);
        // Small delay between students to avoid burst rate limiting
        if (i < selectedStudents.length - 1) await new Promise(r => setTimeout(r, 2000));
      }
      if (type === "Practice") setPracticeOutput(outputs.join("\n\n"));
      else setAssessmentOutput(outputs.join("\n\n"));
    } catch(err: any) { setMsg(`❌ ${err?.message || "Generation failed — check AI key."}`); }
    setGapStatus("");
    setGenerating(false);
  };

  // Generate gap-aware weekly homework
  // Generate parent suggestion
  const generateParent = async () => {
    if (!selectedParentStudent) { setMsg("❌ Select a student first"); return; }
    setGenerating(true); setParentOutput(""); setMsg("");
    try {
      const gapBlock = activityGaps.length > 0
        ? activityGaps.slice(0,6).map((g:any) =>
            `- ${g.subject}: [${g.competency_code}] ${g.competency_name} (avg: ${g.avg_score?.toFixed(0)}%)`
          ).join("\n")
        : parentContext || "general improvement needed";

      const prompt = `Write a warm, constructive message to the parent of ${selectedParentStudent.name} (Grade ${classGrade}).
${activityGaps.length > 0 ? `The child is struggling with these specific activity-based competencies:\n${gapBlock}` : `Context: ${gapBlock}`}

Write a friendly, encouraging message (180-220 words) that:
1. Warmly acknowledges the child's efforts and strengths
2. Gently explains the specific competency areas where the child needs support (mention them by name)
3. Gives 3-4 simple, practical activities parents can do at home to strengthen these exact areas
4. Suggests how to make it fun and low-pressure at home
5. Ends with encouragement and confidence in the child's progress

Keep tone warm, professional and supportive — never alarming or critical.`;
      setParentOutput(await callGroq(prompt));
    } catch(err: any) { setMsg(`❌ ${err?.message || "Generation failed — check AI key."}`); }
    setGenerating(false);
  };

  const saveRecord = async (type: string, extraData: any = {}) => {
    setSaving(true);
    try {
      await axios.post(`${API}/homework/save`, {
        teacher_id: user.id, teacher_name: user.name,
        grade: classGrade, section: classSection,
        subject: selectedSubject, academic_year: academicYear,
        type, competency_id: selectedCompetency?.id||null,
        competency_name: selectedCompetency?.name||null,
        ...extraData,
      });
      setMsg("✅ Saved!");
    } catch { setMsg("❌ Save failed."); }
    setSaving(false);
    setTimeout(()=>setMsg(""), 3000);
  };

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const tf = historyFilter !== "all" ? `&type=${historyFilter}` : "";
      const r = await axios.get(`${API}/homework/teacher/${user.id}?academic_year=${academicYear}${tf}`);
      setHistory(r.data?.records || []);
    } catch {}
    setLoadingHistory(false);
  };

  const deleteRecord = async (id: string) => {
    if (!confirm("Delete this record?")) return;
    await axios.delete(`${API}/homework/${id}`);
    fetchHistory();
  };

  const printContent = (text: string, title: string) => {
    const w = window.open("","_blank");
    if (!w) return;
    w.document.write(`<html><head><title>${title}</title><style>body{font-family:Arial;padding:20px;max-width:800px;margin:0 auto;}pre{white-space:pre-wrap;font-family:Arial;line-height:1.6;}</style></head><body><h2>${title}</h2><pre>${text}</pre></body></html>`);
    w.document.close(); w.print();
  };

  const SUB_TABS = [
    {id:"ame", label:"📚 AME Homework", desc:"Select competency → generate 3 differentiated sets (Above/Medium/Emerging) for the whole class"},
    {id:"practice", label:"📝 Practice Paper", desc:"Select student → loads their PA/SA or Baseline gaps → generates targeted practice questions"},
    {id:"assessment", label:"📋 Assessment Paper", desc:"Select student → loads their gaps → generates formal assessment with marks allocation"},
    {id:"parent", label:"👨‍👩‍👧 Parent Suggestions", desc:"Select student → auto-loads their activity learning gaps → generates targeted home support suggestions for parents"},
    {id:"history", label:"🕒 History", desc:"All AI-generated records for this year — view, print, delete"},
  ];

  const Q_TYPE_OPTIONS = ["Multiple Choice (MCQ)","Short Answer","Long Answer","True/False","Fill in the Blank","Case-Based Short Answer","Case-Based Long Answer"];

  return (
    <div className="space-y-4">
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
        <h2 className="text-sm font-bold text-indigo-800 mb-1">🤖 AI Tools</h2>
        <p className="text-xs text-indigo-600">All generated content is automatically saved to records and accessible in Student Portfolio.</p>
      </div>

      {!GROQ_KEY && (
        <div className="bg-red-50 border border-red-300 rounded-xl p-4 text-sm text-red-800">
          ⚠️ <strong>AI key not configured.</strong> VITE_GROQ_API_KEY is missing from the build. Contact admin to redeploy with the key set.
        </div>
      )}

      {msg && <div className={`px-4 py-2 rounded text-sm border ${msg.startsWith("✅")?"bg-green-50 border-green-300 text-green-800":"bg-red-50 border-red-300 text-red-800"}`}>{msg}</div>}

      {/* Sub-tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 flex-nowrap">
        {SUB_TABS.map(t => (
          <button key={t.id} onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-2 text-xs rounded-lg font-medium whitespace-nowrap flex-shrink-0 ${subTab===t.id?"bg-indigo-600 text-white":"bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="bg-gray-50 rounded-lg px-4 py-2 text-xs text-gray-500 italic">
        {SUB_TABS.find(t => t.id === subTab)?.desc}
      </div>

      {/* ── AME HOMEWORK ── */}
      {subTab === "ame" && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Subject</label>
              <select value={selectedSubject} onChange={e=>{setSelectedSubject(e.target.value);setSelectedCompetency(null);}}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                {teacherSubjects.map((s:string)=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Competency * {loadingComp && <span className="text-indigo-400">Loading...</span>}</label>
              <select value={selectedCompetency?.id||""} onChange={e=>setSelectedCompetency(competencies.find(c=>c.id===e.target.value)||null)}
                className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                <option value="">-- Select competency --</option>
                {competencies.map((c:any)=><option key={c.id} value={c.id}>[{c.code}] {c.name?.slice(0,60)}</option>)}
              </select>
            </div>
          </div>
          {selectedCompetency && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-4 py-2 text-xs text-indigo-700">
              Selected: <strong>[{selectedCompetency.code}]</strong> {selectedCompetency.name}
            </div>
          )}
          <button onClick={generateAME} disabled={generating||!selectedCompetency}
            className="px-5 py-2.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
            {generating?"Generating 3 sets...":"⚡ Generate AME Homework"}
          </button>
          {generatedAME && (
            <div className="space-y-3">
              {[{key:"a",label:"🌟 A — Above Average",color:"border-green-500 bg-green-50"},
                {key:"m",label:"📘 M — Medium / Average",color:"border-blue-500 bg-blue-50"},
                {key:"e",label:"🌱 E — Emerging",color:"border-orange-500 bg-orange-50"}].map(({key,label,color})=>(
                <div key={key} className={`rounded-xl border-l-4 ${color} p-4`}>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-bold text-gray-700">{label}</h3>
                    <button onClick={()=>printContent(generatedAME[key as "a"|"m"|"e"],label)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                  </div>
                  <pre className="text-xs text-gray-700 whitespace-pre-wrap break-words overflow-x-auto font-sans leading-relaxed">{generatedAME[key as "a"|"m"|"e"]}</pre>
                </div>
              ))}
              <button onClick={()=>saveRecord("AME",{content_a:generatedAME.a,content_m:generatedAME.m,content_e:generatedAME.e})} disabled={saving}
                className="px-4 py-2 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 disabled:opacity-50">
                {saving?"Saving...":"💾 Save to Records"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── PRACTICE / ASSESSMENT ── */}
      {(subTab==="practice"||subTab==="assessment") && (
        <div className="space-y-4">
          {/* Settings row */}
          <div className="bg-white rounded-xl shadow p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Subject Filter</label>
              <select value={selectedSubject} onChange={e=>setSelectedSubject(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                <option value="">All Subjects</option>
                {teacherSubjects.map((s:string)=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Gap Source</label>
              <select value={gapSource} onChange={e=>setGapSource(e.target.value as any)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                <option value="pasa">PA/SA Competency Gaps (current)</option>
                <option value="baseline">Baseline Gaps (current)</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">No. of Questions: {numQ}</label>
              <input type="range" min={5} max={30} step={1} value={numQ} onChange={e=>setNumQ(+e.target.value)}
                className="w-full accent-indigo-600" />
              <div className="flex justify-between text-xs text-gray-400 mt-0.5"><span>5</span><span>30</span></div>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Difficulty</label>
              <select value={difficulty} onChange={e=>setDifficulty(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                {["Easy","Moderate","Challenging","Mixed"].map(d=><option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          {/* Question types — both practice and assessment */}
          <div className="bg-white rounded-xl shadow p-4">
            <label className="text-xs text-gray-500 block mb-2">Question Types</label>
            <div className="flex flex-wrap gap-2">
              {Q_TYPE_OPTIONS.map(qt=>(
                <label key={qt} className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input type="checkbox" checked={qTypes.includes(qt)} onChange={e=>setQTypes(p=>e.target.checked?[...p,qt]:p.filter(q=>q!==qt))} className="accent-indigo-600" />
                  {qt}
                </label>
              ))}
            </div>
          </div>

          {/* Total marks — Assessment only */}
          {subTab==="assessment" && (
            <div className="bg-white rounded-xl shadow p-4">
              <label className="text-xs text-gray-500 block mb-1">Total Marks</label>
              <input type="number" min={10} max={200} value={totalMarks} onChange={e=>setTotalMarks(+e.target.value)}
                className="border border-gray-300 rounded px-3 py-1.5 text-sm w-32" />
              <span className="text-xs text-gray-400 ml-2">Marks distributed proportionally across questions</span>
            </div>
          )}

          {/* Extra instructions */}
          <div className="bg-white rounded-xl shadow p-4">
            <label className="text-xs text-gray-500 block mb-1">Extra Instructions (optional)</label>
            <textarea value={extraInstructions} onChange={e=>setExtraInstructions(e.target.value)}
              rows={2} placeholder="e.g. focus on diagrams, include real-world examples, avoid difficult vocabulary..."
              className="border border-gray-300 rounded px-3 py-2 text-sm w-full resize-none" />
          </div>

          {/* Student multi-select */}
          <div className="bg-white rounded-xl shadow p-4">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-gray-700">Select Students * <span className="font-normal text-gray-400">({selectedStudents.length}/{MAX_STUDENTS} selected — gaps fetched per student before generating)</span></label>
              {selectedStudents.length > 0 && (
                <button onClick={()=>setSelectedStudents([])} className="text-xs text-red-500 hover:underline">Clear all</button>
              )}
            </div>
            {selectedStudents.length >= MAX_STUDENTS && (
              <p className="text-xs text-amber-600 mb-2">Maximum {MAX_STUDENTS} students reached. Deselect one to add another.</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto">
              {students.map((s:any)=>{
                const isSelected = selectedStudents.includes(s.id);
                const isDisabled = !isSelected && selectedStudents.length >= MAX_STUDENTS;
                return (
                  <label key={s.id} className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-all ${isSelected?"bg-indigo-50 border-indigo-400 text-indigo-800":isDisabled?"bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed":"border-gray-200 hover:border-indigo-300 hover:bg-indigo-50"}`}>
                    <input type="checkbox" checked={isSelected} disabled={isDisabled}
                      onChange={e=>setSelectedStudents(p=>e.target.checked?[...p,s.id]:p.filter(id=>id!==s.id))}
                      className="accent-indigo-600 shrink-0" />
                    {s.name}
                  </label>
                );
              })}
            </div>
          </div>

          {gapStatus && <p className="text-xs text-indigo-600 animate-pulse px-1">{gapStatus}</p>}

          <button onClick={()=>generatePaper(subTab==="practice"?"Practice":"Assessment")}
            disabled={generating||!selectedStudents.length}
            className="px-5 py-2.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
            {generating?"Generating...":"⚡ Generate "+(subTab==="practice"?"Practice Paper":"Assessment Paper")+(selectedStudents.length>0?` (${selectedStudents.length} student${selectedStudents.length!==1?"s":""})`:" — select students")}
          </button>

          {(subTab==="practice" ? practiceOutput : assessmentOutput) && (() => {
            const output = subTab==="practice" ? practiceOutput : assessmentOutput;
            const label = subTab==="practice" ? "Practice" : "Assessment";
            return (
              <div className="bg-white rounded-xl shadow p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-gray-700">{label} Paper</h3>
                  <div className="flex gap-2">
                    <button onClick={()=>printContent(output,`${label} Paper — ${selectedSubject||"Mixed"}`)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                    <button onClick={()=>saveRecord(label,{content:output,student_name:students.filter((s:any)=>selectedStudents.includes(s.id)).map((s:any)=>s.name).join(", ")})} disabled={saving} className="text-xs text-green-600 hover:underline">{saving?"Saving...":"💾 Save"}</button>
                  </div>
                </div>
                <pre className="text-xs text-gray-700 whitespace-pre-wrap break-words overflow-x-auto font-sans leading-relaxed">{output}</pre>
              </div>
            );
          })()}
        </div>
      )}

      {/* ── PARENT SUGGESTIONS ── */}
      {subTab==="parent" && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Student *</label>
              <select value={selectedParentStudent?.id||""} onChange={e=>setSelectedParentStudent(students.find(s=>s.id===e.target.value)||null)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
                <option value="">-- Select student --</option>
                {students.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Additional Context (optional)</label>
              <input type="text" value={parentContext} onChange={e=>setParentContext(e.target.value)}
                placeholder="Any extra notes about the student..."
                className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full" />
            </div>
          </div>
          {/* Show activity gaps */}
          {selectedParentStudent && (
            <div className="bg-white rounded-xl shadow p-4">
              <p className="text-xs font-bold text-gray-600 mb-2">
                Activity Learning Gaps for {selectedParentStudent.name}
                {loadingActivityGaps && <span className="ml-2 text-indigo-400 font-normal animate-pulse">Loading...</span>}
              </p>
              {!loadingActivityGaps && activityGaps.length === 0 && (
                <p className="text-xs text-green-600">✅ No significant gaps found in activities. Suggestion will focus on general enrichment.</p>
              )}
              {!loadingActivityGaps && activityGaps.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {activityGaps.slice(0,8).map((g:any,i:number)=>(
                    <span key={i} className="px-2 py-1 bg-orange-50 border border-orange-200 rounded text-xs text-orange-700">
                      [{g.competency_code}] {g.subject} — {g.avg_score?.toFixed(0)}%
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <button onClick={generateParent} disabled={generating||!selectedParentStudent}
            className="px-5 py-2.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
            {generating?"Generating...":"⚡ Generate Parent Suggestion"}
          </button>
          {parentOutput && (
            <div className="bg-white rounded-xl shadow p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-gray-700">Parent Suggestion — {selectedParentStudent?.name}</h3>
                <div className="flex gap-2">
                  <button onClick={()=>printContent(parentOutput,`Parent Suggestion — ${selectedParentStudent?.name}`)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                  <button onClick={()=>saveRecord("ParentSuggestion",{content:parentOutput,student_id:selectedParentStudent?.id,student_name:selectedParentStudent?.name})} disabled={saving} className="text-xs text-green-600 hover:underline">{saving?"Saving...":"💾 Save"}</button>
                </div>
              </div>
              <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans leading-relaxed">{parentOutput}</pre>
            </div>
          )}
        </div>
      )}

      {/* ── HISTORY ── */}
      {subTab==="history" && (
        <div className="space-y-4">
          <div className="flex gap-3 items-center flex-wrap">
            <select value={historyFilter} onChange={e=>{setHistoryFilter(e.target.value);setTimeout(fetchHistory,100);}} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
              <option value="all">All Types</option>
              <option value="AME">AME Homework</option>
              <option value="Practice">Practice Paper</option>
              <option value="Assessment">Assessment Paper</option>
              <option value="Weekly">Weekly Homework</option>
              <option value="ParentSuggestion">Parent Suggestions</option>
            </select>
            <button onClick={fetchHistory} className="px-3 py-1.5 bg-white border border-gray-300 rounded text-sm text-gray-600 hover:bg-gray-50">🔄 Refresh</button>
          </div>
          {loadingHistory ? (
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Loading...</div>
          ) : history.length===0 ? (
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">
              <p className="text-2xl mb-2">📭</p>
              <p className="text-sm">No records yet. Generate content to see it here.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow overflow-hidden">
              <div className="px-4 py-3 bg-gray-50 border-b">
                <span className="text-sm font-semibold text-gray-700">{history.length} Records</span>
              </div>
              <div className="divide-y divide-gray-100">
                {history.map((r:any)=>(
                  <div key={r.id} className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.type==="AME"?"bg-green-100 text-green-700":r.type==="Practice"?"bg-blue-100 text-blue-700":r.type==="Assessment"?"bg-purple-100 text-purple-700":r.type==="Weekly"?"bg-orange-100 text-orange-700":"bg-pink-100 text-pink-700"}`}>{r.type}</span>
                          <span className="text-sm font-medium text-gray-800">{r.subject}</span>
                          {r.competency_name && <span className="text-xs text-gray-500">· {r.competency_name}</span>}
                          {r.student_name && <span className="text-xs text-gray-500">· {r.student_name}</span>}
                        </div>
                        <p className="text-xs text-gray-400 mt-1">{new Date(r.created_at).toLocaleDateString()} · {r.grade} {r.section}</p>
                      </div>
                      <div className="flex gap-2 ml-3">
                        <button onClick={()=>setExpandedRecord(expandedRecord===r.id?null:r.id)} className="text-xs text-indigo-600 hover:underline">{expandedRecord===r.id?"Hide":"View"}</button>
                        <button onClick={()=>deleteRecord(r.id)} className="text-xs text-red-500 hover:underline">Delete</button>
                      </div>
                    </div>
                    {expandedRecord===r.id && (
                      <div className="mt-3 space-y-2">
                        {r.type==="AME" ? (
                          <>
                            {[{key:"content_a",label:"🌟 Above Average"},{key:"content_m",label:"📘 Medium"},{key:"content_e",label:"🌱 Emerging"}].map(({key,label})=>r[key]&&(
                              <div key={key} className="bg-gray-50 rounded-lg p-3">
                                <div className="flex items-center justify-between mb-1">
                                  <p className="text-xs font-bold text-gray-600">{label}</p>
                                  <button onClick={()=>printContent(r[key],label)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                                </div>
                                <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans">{r[key]}</pre>
                              </div>
                            ))}
                          </>
                        ) : (
                          <div className="bg-gray-50 rounded-lg p-3">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-xs font-bold text-gray-600">Content</p>
                              <button onClick={()=>printContent(r.content,`${r.type} — ${r.subject}`)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                            </div>
                            <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans">{r.content}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


function AlertsTab({ user, mappings, academicYear }: any) {
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const allowedSections = new Set(
    (mappings?.mappings || [])
      .filter((m: any) => m.grade && m.section)
      .map((m: any) => `${(m.grade as string).toLowerCase()}__${(m.section as string).toLowerCase()}`)
  );

  useEffect(() => { fetchAlerts(); }, [academicYear]);

  const fetchAlerts = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/activities/alerts/decline?academic_year=${academicYear}`);
      const all = r.data || [];
      const filtered = allowedSections.size
        ? all.filter((a: any) => allowedSections.has(`${(a.grade || "").toLowerCase()}__${(a.section || "").toLowerCase()}`))
        : all;
      setAlerts(filtered);
    } catch { setAlerts([]); }
    setLoading(false);
  };

  const scoreBg = (v: number) => v >= 80 ? "bg-green-100 text-green-800" : v >= 60 ? "bg-blue-100 text-blue-800" : v >= 40 ? "bg-yellow-100 text-yellow-800" : "bg-red-100 text-red-800";

  return (
    <div className="space-y-4">
      <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
        <h3 className="text-sm font-bold text-yellow-800 mb-1">⚠️ Consecutive Decline Alert</h3>
        <p className="text-xs text-yellow-600">Students in your sections whose competency average dropped in 3 consecutive activities.</p>
      </div>
      <div className="bg-white rounded-xl shadow p-4">
        {loading ? (
          <p className="text-sm text-gray-400 text-center py-4">Loading...</p>
        ) : alerts.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-4">No students with consecutive declines in your sections. 🎉</p>
        ) : (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Students with Consecutive Decline ({alerts.length})</h3>
            {alerts.map((s: any, i: number) => (
              <div key={i} className="bg-red-50 border border-red-200 rounded-lg p-3">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="text-sm font-bold text-red-800">{s.student_name}</span>
                    <span className="text-xs text-gray-500 ml-2">{s.grade} — {s.section}</span>
                  </div>
                  <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">
                    Drop: {s.decline_from} → {s.decline_to} (-{s.drop})
                  </span>
                </div>
                <div className="flex gap-2 flex-wrap overflow-x-auto pb-1">
                  {(s.scores || []).map((sc: any, j: number) => (
                    <div key={j} className={`text-center rounded px-2 py-1 text-xs border ${scoreBg(sc.avg)}`}>
                      <p className="font-bold">{sc.avg?.toFixed(1)}%</p>
                      <p className="text-gray-500 text-xs truncate max-w-[80px]">{sc.name}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}



function HomeworkPortfolioSection({ student, grade, section, subject, isClassTeacher, API }: any) {
  const [records, setRecords] = useState<any>(null);
  const [parentSuggestions, setParentSuggestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string|null>(null);

  useEffect(() => {
    fetchRecords();
  }, [student]);

  const fetchRecords = async () => {
    setLoading(true);
    try {
      const [classRes, parentRes] = await Promise.all([
        axios.get(`${API}/homework/class/${encodeURIComponent(grade)}/${encodeURIComponent(section)}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`),
        axios.get(`${API}/homework/student/${student.id}/suggestions${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`),
      ]);
      setRecords(classRes.data?.byYear || {});
      setParentSuggestions(parentRes.data?.records || []);
    } catch { }
    setLoading(false);
  };

  const printContent = (content: string, title: string) => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<html><head><title>${title}</title><style>body{font-family:Arial;padding:20px;}pre{white-space:pre-wrap;}</style></head><body><h2>${title}</h2><pre>${content}</pre></body></html>`);
    w.document.close();
    w.print();
  };

  if (loading) return <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Loading homework records...</div>;

  const years = Object.keys(records || {}).sort();
  const totalRecords = Object.values(records || {}).reduce((t: number, r: any) => t + r.length, 0);

  return (
    <div className="space-y-4">
      {/* Parent Suggestions */}
      {parentSuggestions.length > 0 && (
        <div className="bg-pink-50 border border-pink-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-pink-700 text-white">
            <h3 className="text-sm font-bold">👨‍👩‍👧 Parent Suggestions for {student.name}</h3>
          </div>
          <div className="divide-y divide-pink-100">
            {parentSuggestions.map((r: any) => (
              <div key={r.id} className="p-4">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <span className="text-xs font-medium text-pink-700">{r.subject}</span>
                    <span className="text-xs text-gray-400 ml-2">{new Date(r.created_at).toLocaleDateString()} · {r.academic_year}</span>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setExpandedId(expandedId === r.id ? null : r.id)} className="text-xs text-indigo-600 hover:underline">
                      {expandedId === r.id ? "Hide" : "View"}
                    </button>
                    <button onClick={() => printContent(r.content, `Parent Suggestion — ${student.name}`)} className="text-xs text-gray-500 hover:underline">🖨 Print</button>
                  </div>
                </div>
                {expandedId === r.id && <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans mt-2 bg-white rounded p-3">{r.content}</pre>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Homework Records by Year */}
      {years.length === 0 && parentSuggestions.length === 0 ? (
        <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">
          <p className="text-2xl mb-2">📭</p>
          <p className="text-sm">No homework records found for this student's class.</p>
        </div>
      ) : years.map(year => (
        <div key={year} className="bg-white rounded-xl shadow overflow-hidden">
          <div className="px-4 py-3 bg-indigo-700 text-white flex items-center justify-between">
            <span className="font-bold text-sm">{year}</span>
            <span className="text-xs text-indigo-200">{records[year]?.length} records</span>
          </div>
          <div className="divide-y divide-gray-100">
            {records[year]?.map((r: any) => (
              <div key={r.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        r.type==="AME" ? "bg-green-100 text-green-700" :
                        r.type==="Practice" ? "bg-blue-100 text-blue-700" :
                        r.type==="Assessment" ? "bg-purple-100 text-purple-700" :
                        "bg-orange-100 text-orange-700"
                      }`}>{r.type}</span>
                      <span className="text-sm font-medium text-gray-800">{r.subject}</span>
                      {r.competency_name && <span className="text-xs text-gray-500">· {r.competency_name}</span>}
                      {r.topic && <span className="text-xs text-gray-500">· {r.topic}</span>}
                    </div>
                    <p className="text-xs text-gray-400 mt-1">{new Date(r.created_at).toLocaleDateString()} · by {r.teacher_name}</p>
                  </div>
                  <button onClick={() => setExpandedId(expandedId === r.id ? null : r.id)} className="text-xs text-indigo-600 hover:underline ml-3">
                    {expandedId === r.id ? "Hide" : "View"}
                  </button>
                </div>
                {expandedId === r.id && (
                  <div className="mt-3 space-y-2">
                    {r.type === "AME" ? (
                      [{key:"content_a",label:"🌟 Above Average"},{key:"content_m",label:"📘 Medium"},{key:"content_e",label:"🌱 Emerging"}].map(({key,label}) => r[key] && (
                        <div key={key} className="bg-gray-50 rounded p-3">
                          <div className="flex justify-between mb-1">
                            <p className="text-xs font-bold text-gray-600">{label}</p>
                            <button onClick={() => printContent(r[key], label)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                          </div>
                          <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans">{r[key]}</pre>
                        </div>
                      ))
                    ) : (
                      <div className="bg-gray-50 rounded p-3">
                        <div className="flex justify-between mb-1">
                          <p className="text-xs font-bold text-gray-600">Content</p>
                          <button onClick={() => printContent(r.content, `${r.type} — ${r.subject}`)} className="text-xs text-indigo-600 hover:underline">🖨 Print</button>
                        </div>
                        <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans">{r.content}</pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function PortfolioTab({ user, mappings, academicYear }: any) {

  // Determine teacher's subjects and type
  const isClassTeacher = !!(mappings?.is_class_teacher);
  const teacherSubjects: string[] = mappings?.subjects || user?.subjects || [];
  const isEnglishTeacher = teacherSubjects.some((s: string) => s.toLowerCase().includes("english") || s.toLowerCase().includes("literacy"));
  const isMathTeacher = teacherSubjects.some((s: string) => s.toLowerCase().includes("math") || s.toLowerCase().includes("numeracy") || s.toLowerCase().includes("maths"));

  // Students list
  const [students, setStudents] = useState<any[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [search, setSearch] = useState("");
  const [showAlumni, setShowAlumni] = useState(false);

  // Selected student portfolio
  const [selectedStudent, setSelectedStudent] = useState<any>(null);
  const [portfolio, setPortfolio] = useState<any>(null);
  const [loadingPortfolio, setLoadingPortfolio] = useState(false);
  const [portfolioTab, setPortfolioTab] = useState<"pasa"|"baseline"|"activities"|"homework">("pasa");

  useEffect(() => { fetchStudents(); }, [mappings, academicYear, showAlumni]);

  const fetchStudents = async () => {
    setLoadingStudents(true);
    try {
      let allStudents: any[] = [];
      const fallbackGrade = mappings?.class_grade;
      const fallbackSection = mappings?.class_section;
      if (showAlumni) {
        const r = await axios.get(`${API}/students?include_inactive=true`);
        allStudents = (r.data?.data || r.data || []).filter((s: any) => s.is_graduated);
      } else if (fallbackGrade && fallbackSection) {
        const r = await axios.get(`${API}/students?grade=${encodeURIComponent(fallbackGrade)}&section=${encodeURIComponent(fallbackSection)}`);
        allStudents = (r.data?.data || r.data || []).filter((s: any) => s.is_active !== false);
      } else if (mappings?.sections?.length > 0) {
        for (const sec of mappings.sections) {
          const r = await axios.get(`${API}/students?grade=${encodeURIComponent(sec.grade)}&section=${encodeURIComponent(sec.section)}`);
          const list = (r.data?.data || r.data || []).filter((s: any) => s.is_active !== false);
          allStudents.push(...list);
        }
        const seen = new Set();
        allStudents = allStudents.filter(s => { if (seen.has(s.id)) return false; seen.add(s.id); return true; });
      }
      setStudents(allStudents);
    } catch { }
    setLoadingStudents(false);
  };

  const openPortfolio = async (student: any) => {
    setSelectedStudent(student);
    setPortfolio(null);
    setLoadingPortfolio(true);
    try {
      const subjectsParam = isClassTeacher ? "" : teacherSubjects.join(",");
      const [pasaRes, baselineRes, activitiesRes] = await Promise.all([
        axios.get(`${API}/pasa/portfolio/student/${student.id}${subjectsParam ? `?subjects=${encodeURIComponent(subjectsParam)}` : ""}`),
        (isClassTeacher || isEnglishTeacher || isMathTeacher)
          ? axios.get(`${API}/baseline/student/${student.id}/portfolio`)
          : Promise.resolve({ data: { assessments: [] } }),
        axios.get(`${API}/activities/longitudinal/student/${student.id}`),
      ]);

      // Transform baseline assessments → years structure for portfolio display
      const baselineAssessments: any[] = baselineRes.data?.assessments || [];
      const byYear: Record<string, any[]> = {};
      baselineAssessments.forEach((a: any) => {
        if (!byYear[a.academic_year]) byYear[a.academic_year] = [];
        byYear[a.academic_year].push(a);
      });
      const baselineYears = Object.entries(byYear).sort(([a],[b]) => a > b ? 1 : -1).map(([year, recs]) => {
        const latest = recs[recs.length - 1];
        return {
          academic_year: year,
          grade: latest?.grade || "",
          rounds: recs.length,
          literacy: latest?.literacy_total != null ? {
            avg: +latest.literacy_total,
            stage: latest.stage,
            pct: latest.literacy_pct || {},
          } : null,
          numeracy: latest?.numeracy_total != null ? {
            avg: +latest.numeracy_total,
            stage: latest.stage,
            pct: latest.numeracy_pct || {},
          } : null,
          overall: latest?.overall_score != null ? +latest.overall_score : null,
          level: latest?.level || null,
        };
      });

      setPortfolio({
        pasa: pasaRes.data,
        baseline: { years: baselineYears },
        activities: activitiesRes.data,
      });
    } catch { }
    setLoadingPortfolio(false);
  };

  const filteredStudents = students.filter(s =>
    s.name?.toLowerCase().includes(search.toLowerCase()) ||
    s.admission_no?.toLowerCase().includes(search.toLowerCase())
  );

  // If a student is selected, show their portfolio
  if (selectedStudent) {
    return (
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center gap-3">
          <button onClick={() => { setSelectedStudent(null); setPortfolio(null); }}
            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm rounded-lg flex items-center gap-1">
            ← Back
          </button>
          <div>
            <h2 className="text-lg font-bold text-gray-800">📁 {selectedStudent.name}</h2>
            <p className="text-xs text-gray-500">{selectedStudent.admission_no} · Full history across all years</p>
          </div>
        </div>

        {loadingPortfolio ? (
          <div className="bg-white rounded-xl shadow p-10 text-center">
            <div className="inline-block w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-2"></div>
            <p className="text-sm text-gray-400">Loading portfolio...</p>
          </div>
        ) : portfolio ? (
          <div className="space-y-4">
            {/* Portfolio sub-tabs */}
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => setPortfolioTab("pasa")}
                className={`px-4 py-2 text-sm rounded-lg font-medium ${portfolioTab==="pasa" ? "bg-indigo-600 text-white" : "bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
                📊 PA/SA Marks
              </button>
              {(isClassTeacher || isEnglishTeacher || isMathTeacher) && (
                <button onClick={() => setPortfolioTab("baseline")}
                  className={`px-4 py-2 text-sm rounded-lg font-medium ${portfolioTab==="baseline" ? "bg-indigo-600 text-white" : "bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
                  📈 Baseline
                </button>
              )}
              <button onClick={() => setPortfolioTab("activities")}
                className={`px-4 py-2 text-sm rounded-lg font-medium ${portfolioTab==="activities" ? "bg-indigo-600 text-white" : "bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
                🎯 Activities
              </button>
              <button onClick={() => setPortfolioTab("homework")}
                className={`px-4 py-2 text-sm rounded-lg font-medium ${portfolioTab==="homework" ? "bg-indigo-600 text-white" : "bg-white border border-gray-300 text-gray-600 hover:bg-indigo-50"}`}>
                📝 Homework & AI Records
              </button>
            </div>

            {/* PASA Portfolio */}
            {portfolioTab === "pasa" && (
              <div className="space-y-4">
                {!portfolio.pasa?.years?.length ? (
                  <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">No PA/SA data found for this student.</div>
                ) : portfolio.pasa.years.map((yr: any) => (
                  <div key={yr.academic_year} className="bg-white rounded-xl shadow overflow-hidden">
                    <div className="px-4 py-3 bg-indigo-700 text-white flex items-center justify-between">
                      <span className="font-bold text-sm">{yr.academic_year}</span>
                      <span className="text-xs text-indigo-200">{yr.grade}</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-gray-50 border-b border-gray-200">
                            <th className="px-3 py-2 text-left text-gray-600">Exam</th>
                            {yr.subjects?.map((sub: string) => (
                              <th key={sub} className="px-3 py-2 text-center text-gray-600">{sub}</th>
                            ))}
                            <th className="px-3 py-2 text-center text-gray-600 font-bold">Overall %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {yr.exams?.map((exam: any, i: number) => (
                            <tr key={exam.exam} className={i%2===0?"bg-white":"bg-gray-50"}>
                              <td className="px-3 py-2 font-medium text-gray-700">{exam.exam}</td>
                              {yr.subjects?.map((sub: string) => {
                                const sd = exam.subjects?.[sub];
                                return (
                                  <td key={sub} className="px-3 py-2 text-center">
                                    {sd?.percentage !== null && sd?.percentage !== undefined
                                      ? <span className={`font-medium ${sd.percentage>=80?"text-green-600":sd.percentage>=60?"text-blue-600":sd.percentage>=40?"text-yellow-600":"text-red-600"}`}>
                                          {sd.percentage}%
                                        </span>
                                      : <span className="text-gray-300">—</span>}
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2 text-center font-bold">
                                {exam.grand_percentage !== null
                                  ? <span className={exam.grand_percentage>=80?"text-green-600":exam.grand_percentage>=60?"text-blue-600":exam.grand_percentage>=40?"text-yellow-600":"text-red-600"}>
                                      {exam.grand_percentage}%
                                    </span>
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Baseline Portfolio */}
            {portfolioTab === "baseline" && (
              <div className="space-y-4">
                {!portfolio.baseline?.years?.length ? (
                  <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">No baseline data found for this student.</div>
                ) : portfolio.baseline.years.map((yr: any) => (
                  <div key={yr.academic_year} className="bg-white rounded-xl shadow overflow-hidden">
                    <div className="px-4 py-3 bg-green-700 text-white flex items-center justify-between">
                      <span className="font-bold text-sm">{yr.academic_year}</span>
                      <span className="text-xs text-green-200">{yr.grade} · {yr.rounds} round(s)</span>
                    </div>
                    <div className="p-4 grid grid-cols-2 gap-4">
                      {(isClassTeacher || isEnglishTeacher) && yr.literacy && (
                        <div className="bg-blue-50 rounded-lg p-3">
                          <p className="text-xs font-bold text-blue-700 mb-1">📖 Literacy</p>
                          <p className="text-2xl font-bold text-blue-800">{yr.literacy.avg != null ? yr.literacy.avg.toFixed(1) : "—"}<span className="text-sm font-normal text-blue-500">%</span></p>
                          <p className="text-xs text-blue-600 mt-1">Stage: {yr.literacy.stage || "—"}</p>
                        </div>
                      )}
                      {(isClassTeacher || isMathTeacher) && yr.numeracy && (
                        <div className="bg-purple-50 rounded-lg p-3">
                          <p className="text-xs font-bold text-purple-700 mb-1">🔢 Numeracy</p>
                          <p className="text-2xl font-bold text-purple-800">{yr.numeracy.avg != null ? yr.numeracy.avg.toFixed(1) : "—"}<span className="text-sm font-normal text-purple-500">%</span></p>
                          <p className="text-xs text-purple-600 mt-1">Stage: {yr.numeracy.stage || "—"}</p>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Homework Portfolio */}
            {portfolioTab === "homework" && (
              <HomeworkPortfolioSection
                student={selectedStudent}
                grade={selectedStudent?.current_class}
                section={selectedStudent?.section}
                subject={isClassTeacher ? undefined : teacherSubjects[0]}
                isClassTeacher={isClassTeacher}
                API={API}
              />
            )}

            {/* Activities Portfolio */}
            {portfolioTab === "activities" && (
              <div className="space-y-4">
                {!portfolio.activities?.timeline?.length ? (
                  <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">No activities data found for this student.</div>
                ) : portfolio.activities.timeline.map((yr: any) => {
                  const subjects = portfolio.activities.subjects || [];
                  const filteredSubjects = isClassTeacher ? subjects : subjects.filter((sub: string) => teacherSubjects.some((ts: string) => ts.toLowerCase() === sub.toLowerCase()));
                  return (
                  <div key={yr.academic_year} className="bg-white rounded-xl shadow overflow-hidden">
                    <div className="px-4 py-3 bg-orange-700 text-white flex items-center justify-between">
                      <span className="font-bold text-sm">{yr.academic_year}</span>
                      <span className="text-xs text-orange-200">{yr.grade}</span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-center justify-between py-2 border-b border-gray-100">
                        <span className="text-sm font-bold text-gray-700">Overall</span>
                        <span className={`text-sm font-bold ${yr.overall>=80?"text-green-600":yr.overall>=60?"text-blue-600":yr.overall>=40?"text-yellow-600":"text-red-600"}`}>
                          {yr.overall?.toFixed(1) ?? "—"}%
                        </span>
                      </div>
                      {filteredSubjects.map((sub: string) => (
                        <div key={sub} className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0">
                          <span className="text-sm text-gray-700">{sub}</span>
                          <span className={`text-sm font-bold ${yr[sub]>=80?"text-green-600":yr[sub]>=60?"text-blue-600":yr[sub]>=40?"text-yellow-600":"text-red-600"}`}>
                            {yr[sub]?.toFixed(1) ?? "—"}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );})}
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  // Student list view
  return (
    <div className="space-y-4">
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
        <h2 className="text-sm font-bold text-indigo-800 mb-1">📁 Student Portfolio</h2>
        <p className="text-xs text-indigo-600">
          Click any student to view their complete history across all academic years.
          {isClassTeacher ? " As class teacher you can see all subjects." : ` As subject teacher you can see: ${teacherSubjects.join(", ")}.`}
        </p>
      </div>

      <div className="bg-white rounded-xl shadow p-4 flex gap-3 items-center">
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder={showAlumni ? "Search alumni by name or admission no..." : "Search student by name or admission no..."}
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500" />
        <button onClick={() => { setShowAlumni(v => !v); setSearch(""); }} className={`px-3 py-2 text-xs rounded-lg font-medium border transition-all whitespace-nowrap ${showAlumni ? "bg-purple-600 text-white border-purple-600" : "bg-white border-gray-300 text-gray-600 hover:bg-purple-50"}`}>{showAlumni ? "🎓 Alumni" : "🎓 Alumni Search"}</button>
      </div>

      {loadingStudents ? (
        <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Loading students...</div>
      ) : filteredStudents.length === 0 ? (
        <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">
          <p className="text-2xl mb-2">📭</p>
          <p className="text-sm">{showAlumni ? "No alumni found. Alumni must be graduates (graduated, not TC)." : "No students found in your current assignment."}</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
            <span className="text-sm font-semibold text-gray-700">{filteredStudents.length} {showAlumni ? "Alumni" : "Students"}</span>
          </div>
          <div className="divide-y divide-gray-100">
            {filteredStudents.map((s: any) => (
              <button key={s.id} onClick={() => openPortfolio(s)}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-indigo-50 transition-colors text-left">
                <div>
                  <p className="text-sm font-medium text-gray-800">{s.name}</p>
                  <p className="text-xs text-gray-400">{s.admission_no} · {s.current_class} {s.section}</p>
                </div>
                <span className="text-xs text-indigo-600 font-medium">View Portfolio →</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}



// ─────────────────────────────────────────────────────────────────
// LEARNING RESOURCES TAB — AI resources mapped to teacher's baseline gaps
// ─────────────────────────────────────────────────────────────────
function LearningResourcesTab({ user, academicYear }: any) {
  const GROQ_KEY = import.meta.env.VITE_GROQ_API_KEY || "";

  const RESOURCE_GRADE: Record<string,string> = {
    foundation:"Grade 2", preparatory:"Grade 5", middle:"Grade 8", secondary:"Grade 10",
  };
  const LIT_DOMAINS = ["Listening","Speaking","Reading","Writing"];
  const NUM_DOMAINS = ["Operations","Base 10","Measurement","Geometry"];

  const [baselineData, setBaselineData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [resources, setResources] = useState<Record<string,string>>({});
  const [generating, setGenerating] = useState<Record<string,boolean>>({});
  const [msg, setMsg] = useState("");

  useEffect(() => { fetchBaseline(); }, [academicYear]);

  const fetchBaseline = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/teacher/${user.id}?academic_year=${academicYear}`);
      setBaselineData(r.data);
    } catch {}
    setLoading(false);
  };

  // Compute current gaps — for each domain, take the LATEST round's score.
  // If the teacher improved to ≥60% in a later round, that domain is cleared.
  const getCurrentGaps = () => {
    if (!baselineData?.assessments?.length) return [];
    const allRounds = [...baselineData.assessments].sort((a:any,b:any) => a.round > b.round ? 1 : -1);
    const latestByDomain: Record<string, any> = {};
    allRounds.forEach((a: any) => {
      const litStage = (a.gaps as any)?.lit_stage || a.stage || "foundation";
      const numStage = (a.gaps as any)?.num_stage || a.stage || "foundation";
      if (a.literacy_pct) {
        Object.entries(a.literacy_pct).forEach(([domain, pct]: [string, any]) => {
          latestByDomain[`lit_${domain}`] = { subject:"literacy", domain, score:+pct, stage:litStage, grade:RESOURCE_GRADE[litStage]||"Grade 2" };
        });
      }
      if (a.numeracy_pct) {
        Object.entries(a.numeracy_pct).forEach(([domain, pct]: [string, any]) => {
          latestByDomain[`num_${domain}`] = { subject:"numeracy", domain, score:+pct, stage:numStage, grade:RESOURCE_GRADE[numStage]||"Grade 2" };
        });
      }
    });
    return Object.values(latestByDomain).filter((g: any) => g.score < 60);
  };

  const generateResources = async (gap: any) => {
    const key = `${gap.subject}_${gap.domain}`;
    if (resources[key]) return; // already cached
    setGenerating(p => ({ ...p, [key]: true }));
    try {
      const compRes = await axios.get(`${API}/activities/competencies?subject=${gap.subject}&grade=${encodeURIComponent(gap.grade)}`);
      const allComps = compRes.data?.competencies || compRes.data || [];
      const filtered = allComps.filter((c: any) => {
        const d = (c.domain || c.name || "").toLowerCase();
        return d.includes(gap.domain.toLowerCase()) || gap.domain.toLowerCase().includes(d.split(" ")[0]);
      }).slice(0, 5);
      const compList = filtered.map((c: any) => `- ${c.code || ""}: ${c.name || c.description || ""}`).join("\n");

      const prompt = `You are an expert educational resource curator for teacher professional development in India.

Teacher gap area:
- Subject: ${gap.subject} — ${gap.domain}
- Stage: ${gap.stage} | Target Grade: ${gap.grade}
- Current Score: ${gap.score.toFixed(0)}%

Competencies in this area:
${compList || "General competencies for " + gap.domain}

For EACH competency provide:
1. ONE TEXT resource (article/guide) — Title, real URL, 1-sentence relevance
2. ONE VIDEO resource (YouTube/Khan Academy) — Title, real URL, 1-sentence relevance

Use sources: readingrockets.org, edutopia.org, ncert.nic.in, khanacademy.org, mathigon.org, nrich.maths.org

Format exactly:
## [COMPETENCY_CODE or SHORT_NAME]
📄 TEXT: [Title] — [URL]
   ↳ [How it helps the teacher]
🎥 VIDEO: [Title] — [URL]
   ↳ [How it helps]`;

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
        body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: prompt }], max_tokens: 1500, temperature: 0.5 }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResources(p => ({ ...p, [key]: `⚠️ GROQ Error ${res.status}: ${data.error?.message || JSON.stringify(data)}` }));
      } else {
        const result = data.choices?.[0]?.message?.content || "Could not generate resources.";
        setResources(p => ({ ...p, [key]: result }));
      }
    } catch(e:any) { setResources(p => ({ ...p, [key]: `⚠️ Generation failed: ${e.message}` })); }
    setGenerating(p => ({ ...p, [key]: false }));
  };

  const downloadResource = (content: string, domain: string) => {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `Resources_${domain.replace(" ","_")}_${new Date().toISOString().slice(0,10)}.txt`;
    a.click(); URL.revokeObjectURL(url);
  };

  if (loading) return <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Loading baseline data...</div>;

  if (!baselineData?.assessments?.length) {
    return (
      <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">
        <p className="text-2xl mb-2">📊</p>
        <p className="text-sm">No baseline assessment found for {academicYear}. Your assessment needs to be completed first.</p>
      </div>
    );
  }

  // Current gaps: latest score per domain across all rounds. Cleared if teacher improved to ≥60%.
  const gaps = getCurrentGaps();

  return (
    <div className="space-y-4">
      <div className="bg-purple-50 border border-purple-200 rounded-xl p-4">
        <h2 className="text-sm font-bold text-purple-800 mb-1">📚 Learning Resources</h2>
        <p className="text-xs text-purple-600">AI-generated resources for your current gap areas — updated automatically as you improve across rounds.</p>
      </div>

      {gaps.length === 0 ? (
        <div className="bg-green-50 border border-green-200 rounded-xl p-6 text-center">
          <p className="text-2xl mb-2">🎉</p>
          <p className="text-sm font-medium text-green-700">No current gap areas! All domains are above 60% in your latest assessment.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-white rounded-xl shadow p-3">
            <p className="text-xs font-bold text-gray-700">{gaps.length} Current Gap Areas</p>
            <p className="text-xs text-gray-500 mt-0.5">Domains where your latest score is below 60%. Once you improve, they clear automatically. Click "Generate Resources" to load AI-curated materials.</p>
          </div>
          {gaps.map((gap: any) => {
            const key = `${gap.subject}_${gap.domain}`;
            const isGenerating = generating[key];
            const result = resources[key];
            const isLit = gap.subject === "literacy";
            return (
              <div key={key} className="bg-white rounded-xl shadow overflow-hidden">
                <div className={`px-4 py-3 flex items-center justify-between flex-wrap gap-2 ${isLit ? "bg-blue-700" : "bg-purple-700"} text-white`}>
                  <div>
                    <span className="text-sm font-bold">{isLit ? "📖" : "🔢"} {gap.subject === "literacy" ? "Literacy" : "Numeracy"} — {gap.domain}</span>
                    <span className="text-xs ml-2 opacity-75">Score: {gap.score.toFixed(0)}% · {gap.stage} · {gap.grade}</span>
                  </div>
                  {!result && (
                    <button onClick={() => generateResources(gap)} disabled={isGenerating}
                      className="px-3 py-1.5 bg-white text-indigo-700 text-xs rounded font-medium hover:bg-indigo-50 disabled:opacity-50">
                      {isGenerating ? "Loading..." : "🔍 Generate Resources"}
                    </button>
                  )}
                  {result && !result.startsWith("⚠️") && (
                    <button onClick={() => downloadResource(result, gap.domain)}
                      className="px-3 py-1.5 bg-white text-indigo-700 text-xs rounded font-medium hover:bg-indigo-50">
                      📥 Download
                    </button>
                  )}
                </div>
                {result && (
                  <div className="p-4">
                    <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans leading-relaxed">{result}</pre>
                  </div>
                )}
                {isGenerating && (
                  <div className="p-4 text-center">
                    <div className="inline-block w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin mb-1"></div>
                    <p className="text-xs text-gray-400">Loading resources for {gap.domain}...</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HomeworkTab({ user, mappings, academicYear }: any) {
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]); // IDs
  const [gapSource, setGapSource] = useState<"baseline" | "pasa" | "activities">("baseline");
  const [questionType, setQuestionType] = useState<"MCQ" | "Short" | "Fill" | "Mixed">("Mixed");
  const [numQuestions, setNumQuestions] = useState(10);
  const [subject, setSubject] = useState("");
  const [grade, setGrade] = useState("");
  const [generating, setGenerating] = useState(false);
  const [gapStatus, setGapStatus] = useState("");
  const [output, setOutput] = useState("");
  const [studentList, setStudentList] = useState<{ id: string; name: string }[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [error, setError] = useState("");
  const MAX_STUDENTS = 10;

  useEffect(() => {
    if (mappings?.mappings?.length) {
      const subs = [...new Set(mappings.mappings.map((m: any) => m.subject))] as string[];
      setSubjects(subs);
      if (subs.length) setSubject(subs[0]);
      setGrade(mappings.mappings[0]?.grade || "");
    }
  }, [mappings]);

  useEffect(() => {
    if (!grade || !mappings) return;
    const fetchStudents = async () => {
      try {
        const sections: string[] = [...new Set(
          (mappings?.mappings || [])
            .filter((m: any) => m.grade === grade && m.section)
            .map((m: any) => m.section as string)
        )];
        const seen = new Map<string, string>();
        const targets = sections.length
          ? sections.map(s => `${API}/students?grade=${encodeURIComponent(grade)}&section=${encodeURIComponent(s)}`)
          : [`${API}/students?grade=${encodeURIComponent(grade)}`];
        for (const url of targets) {
          const r = await axios.get(url);
          const st = r.data?.data || r.data || [];
          st.filter((s: any) => s.is_active !== false && s.id && s.name).forEach((s: any) => seen.set(s.id, s.name));
        }
        setStudentList([...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedStudents([]);
      } catch { }
    };
    fetchStudents();
  }, [grade, mappings]);

  const toggleStudent = (id: string) => {
    setSelectedStudents(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const fetchGapsForStudent = async (studentId: string): Promise<string> => {
    try {
      if (gapSource === "baseline") {
        const r = await axios.get(`${API}/baseline/student/${studentId}/portfolio`);
        const allA: any[] = r.data?.assessments || [];
        const latest = allA.sort((a: any, b: any) => (a.round > b.round ? 1 : -1)).slice(-1)[0];
        if (!latest) return "  no baseline data available";
        const gaps: string[] = [];
        if (latest.literacy_pct) Object.entries(latest.literacy_pct).forEach(([d, s]: [string, any]) => {
          if (+s < 60) gaps.push(`  - Literacy / ${d}: ${(+s).toFixed(0)}%`);
        });
        if (latest.numeracy_pct) Object.entries(latest.numeracy_pct).forEach(([d, s]: [string, any]) => {
          if (+s < 60) gaps.push(`  - Numeracy / ${d}: ${(+s).toFixed(0)}%`);
        });
        return gaps.length ? gaps.join("\n") : "  above 60% in all baseline domains — generate enrichment questions";
      } else if (gapSource === "pasa") {
        const r = await axios.get(`${API}/pasa/student/${studentId}/analysis?academic_year=${academicYear}`);
        // Latest score per competency — exams are chronological, last write wins
        const latestByCode: Record<string, any> = {};
        (r.data?.examSummary || []).forEach((exam: any) => {
          Object.entries(exam.subjects || {}).forEach(([sub, sd]: [string, any]) => {
            if (subject && sub.toLowerCase() !== subject.toLowerCase()) return;
            (sd.competency_scores || []).forEach((cs: any) => {
              if (cs.marks_obtained !== null && cs.max_marks > 0) {
                const pct = (cs.marks_obtained / cs.max_marks) * 100;
                latestByCode[cs.competency_code] = { code: cs.competency_code, name: cs.competency_name, pct };
              }
            });
          });
        });
        const gaps = Object.values(latestByCode)
          .filter((c: any) => c.pct < 60)
          .map((c: any) => `  - [${c.code}] ${c.name}: ${c.pct.toFixed(0)}%`);
        return gaps.length ? gaps.join("\n") : "  above 60% in all PA/SA assessments — generate enrichment questions";
      } else {
        const r = await axios.get(`${API}/activities/longitudinal/student/${studentId}`);
        const gaps: string[] = [];
        (r.data?.longitudinal || []).forEach((yr: any) => {
          (yr.subjects || []).forEach((sub: any) => {
            if (subject && sub.subject?.toLowerCase() !== subject.toLowerCase()) return;
            (sub.competencies || []).forEach((c: any) => {
              if (c.avg_score !== null && c.avg_score < 60)
                gaps.push(`  - [${c.competency_code}] ${c.competency_name}: ${c.avg_score?.toFixed(0)}%`);
            });
          });
        });
        return gaps.length ? gaps.join("\n") : "  no activity gaps below 60% — generate enrichment questions";
      }
    } catch {
      return "  gap data unavailable — generate general subject questions";
    }
  };

  const generate = async () => {
    if (!selectedStudents.length) { setError("Select at least one student."); return; }
    if (!subject) { setError("Select a subject."); return; }
    if (selectedStudents.length > MAX_STUDENTS) { setError(`Select at most ${MAX_STUDENTS} students per generation.`); return; }
    setError(""); setGenerating(true); setOutput(""); setGapStatus("");

    const studentGapBlocks: string[] = [];
    for (let i = 0; i < selectedStudents.length; i++) {
      const id = selectedStudents[i];
      const student = studentList.find(s => s.id === id);
      if (!student) continue;
      setGapStatus(`Fetching ${gapSource} gaps for ${student.name} (${i + 1}/${selectedStudents.length})...`);
      const gaps = await fetchGapsForStudent(id);
      studentGapBlocks.push(`**${student.name}**:\n${gaps}`);
    }
    setGapStatus("Generating personalized homework with AI...");

    const qtypeLabel = questionType === "Mixed" ? "Mix of MCQ, Short Answer, and Fill in the Blanks" : questionType;
    const prompt = `You are an expert teacher creating PERSONALIZED homework for each student based on their individual assessment gaps.

Subject: ${subject} | Grade: ${grade}
Question type: ${qtypeLabel}
Questions per student: ${numQuestions}
Gap source: ${gapSource} assessments (Year: ${academicYear})

INDIVIDUAL STUDENT LEARNING GAPS (below 60% = weak area needing practice; enrichment = performing well):
${studentGapBlocks.join("\n\n")}

TASK: For EACH student above, create exactly ${numQuestions} homework questions targeting their specific weak areas. If a student shows enrichment, create challenging extension questions instead.

FORMAT — repeat for every student (do not skip any):

## [Student Name] — Personalized ${subject} Homework
**Targeting:** [list the specific competencies or domains being addressed]

**Questions:**
[${numQuestions} numbered questions]

**Answer Key:**
[numbered answers]

---`;

    try {
      const res = await fetch(GROQ_API, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${GROQ_KEY}` },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages: [{ role: "user", content: prompt }],
          max_tokens: Math.min(600 + selectedStudents.length * numQuestions * 55, 6000),
          temperature: 0.7,
        }),
      });
      const data = await res.json();
      if (data.choices?.[0]?.message?.content) {
        setOutput(data.choices[0].message.content);
      } else {
        setError("No response from AI. Check API key.");
      }
    } catch { setError("Failed to connect to AI. Check your network."); }
    setGenerating(false);
    setGapStatus("");
  };

  const copyOutput = () => { navigator.clipboard.writeText(output); };
  const downloadOutput = () => {
    const blob = new Blob([output], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Homework_${subject}_${grade}_${new Date().toISOString().split("T")[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const printOutput = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<html><head><title>Homework</title><style>body{font-family:sans-serif;padding:2rem;max-width:800px;margin:0 auto}h2{color:#4338ca}h3{color:#374151}pre{white-space:pre-wrap}</style></head><body><pre>${output}</pre></body></html>`);
    w.document.close(); w.print();
  };

  return (
    <div className="space-y-4 w-full max-w-4xl">
      <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-4">
        <h3 className="text-sm font-bold text-indigo-800 mb-1">AI-Powered Personalized Homework Generator</h3>
        <p className="text-xs text-indigo-600">Fetches each student's real assessment gaps, then generates homework targeting their specific weak competencies.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl shadow p-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-700">Configuration</h3>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Grade</label>
            <select value={grade} onChange={e => { setGrade(e.target.value); setSelectedStudents([]); }} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
              {[...new Set(mappings?.mappings?.map((m: any) => m.grade) || [])].map((g: any) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Subject</label>
            <select value={subject} onChange={e => setSubject(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full">
              {subjects.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Gap Source</label>
            <div className="flex gap-2">
              {[{ id: "baseline", label: "Baseline" }, { id: "pasa", label: "PA/SA" }, { id: "activities", label: "Activities" }].map(o => (
                <button key={o.id} onClick={() => setGapSource(o.id as any)}
                  className={`flex-1 text-xs py-1.5 rounded-lg border font-medium ${gapSource === o.id ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300"}`}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Question Type</label>
            <div className="flex gap-1 flex-wrap">
              {["MCQ", "Short", "Fill", "Mixed"].map(qt => (
                <button key={qt} onClick={() => setQuestionType(qt as any)}
                  className={`px-3 py-1 text-xs rounded-lg border font-medium ${questionType === qt ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-600 border-gray-300"}`}>
                  {qt}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Questions per student: <strong>{numQuestions}</strong></label>
            <input type="range" min={5} max={20} step={5} value={numQuestions} onChange={e => setNumQuestions(+e.target.value)} className="w-full accent-indigo-600" />
            <div className="flex justify-between text-xs text-gray-400 mt-0.5"><span>5</span><span>20</span></div>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-1">
            Select Students
            <button onClick={() => setSelectedStudents(studentList.slice(0, MAX_STUDENTS).map(s => s.id))} className="ml-2 text-xs text-indigo-600 hover:underline">All</button>
            <button onClick={() => setSelectedStudents([])} className="ml-2 text-xs text-gray-400 hover:underline">Clear</button>
          </h3>
          <p className="text-xs text-gray-400 mb-2">{selectedStudents.length}/{MAX_STUDENTS} selected — gaps fetched per student before generating</p>
          {selectedStudents.length >= MAX_STUDENTS && (
            <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-2 py-1 mb-2">Max {MAX_STUDENTS} students per generation</p>
          )}
          <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
            {studentList.map(s => {
              const isSelected = selectedStudents.includes(s.id);
              const isDisabled = !isSelected && selectedStudents.length >= MAX_STUDENTS;
              return (
                <label key={s.id} className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer ${isSelected ? "bg-indigo-50" : isDisabled ? "opacity-40" : "hover:bg-gray-50"}`}>
                  <input type="checkbox" checked={isSelected} disabled={isDisabled} onChange={() => toggleStudent(s.id)} className="accent-indigo-600" />
                  <span className="text-xs text-gray-700">{s.name}</span>
                </label>
              );
            })}
            {!studentList.length && <p className="text-xs text-gray-400 text-center py-4">Select a grade to load students</p>}
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{error}</p>}
      {generating && gapStatus && (
        <div className="flex items-center gap-2 px-4 py-2 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-700">
          <div className="w-3 h-3 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin flex-shrink-0"></div>
          {gapStatus}
        </div>
      )}
      <button onClick={generate} disabled={generating || !selectedStudents.length}
        className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm font-semibold rounded-xl hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50 transition-all">
        {generating ? "Working..." : `Generate Personalized Homework (${selectedStudents.length} student${selectedStudents.length !== 1 ? "s" : ""})`}
      </button>

      {output && (
        <div className="bg-white rounded-xl shadow p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-700">Generated Homework</h3>
            <div className="flex gap-2">
              <button onClick={copyOutput} className="px-3 py-1.5 text-xs bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 font-medium">Copy</button>
              <button onClick={downloadOutput} className="px-3 py-1.5 text-xs bg-green-100 text-green-700 rounded-lg hover:bg-green-200 font-medium">Download</button>
              <button onClick={printOutput} className="px-3 py-1.5 text-xs bg-indigo-100 text-indigo-700 rounded-lg hover:bg-indigo-200 font-medium">Print</button>
            </div>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-xs text-gray-700 whitespace-pre-wrap font-mono leading-relaxed max-h-96 overflow-y-auto border border-gray-200">
            {output}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// BASELINE ENTRY TAB — matches Python app structure exactly
// Literacy: Listening, Speaking, Reading, Writing
// Numeracy: Operations, Base 10, Measurement, Geometry
// Unlimited rounds, stage progression, promotion at 80%
// ─────────────────────────────────────────────────────────────────
const LITERACY_DOMAINS = ["Listening", "Speaking", "Reading", "Writing"];
const NUMERACY_DOMAINS = ["Operations", "Base 10", "Measurement", "Geometry"];
const STAGES = ["foundation", "preparatory", "middle", "secondary"];
const STAGE_LABELS: Record<string, string> = { foundation: "Foundation", preparatory: "Preparatory", middle: "Middle", secondary: "Secondary" };
const GRADE_TO_STAGE: Record<string, string> = {
  "Pre-KG": "foundation", "LKG": "foundation", "UKG": "foundation",
  "Grade 1": "foundation", "Grade 2": "foundation",
  "Grade 3": "preparatory", "Grade 4": "preparatory", "Grade 5": "preparatory",
  "Grade 6": "middle", "Grade 7": "middle", "Grade 8": "middle",
  "Grade 9": "secondary", "Grade 10": "secondary",
};

function getLevel(score: number) {
  if (score >= 80) return { label: "Advanced", color: "#059669", bg: "bg-green-100 text-green-800" };
  if (score >= 60) return { label: "Proficient", color: "#0284C7", bg: "bg-blue-100 text-blue-800" };
  if (score >= 40) return { label: "Developing", color: "#D97706", bg: "bg-yellow-100 text-yellow-800" };
  return { label: "Beginning", color: "#DC2626", bg: "bg-red-100 text-red-800" };
}


function BaselineDashTab({ user, mappings, academicYear }: any) {
  const ROUNDS = [
    { value: "baseline_1", label: "Round 1" },
    { value: "baseline_2", label: "Round 2" },
    { value: "baseline_3", label: "Round 3" },
  ];

  // Prefer the is_class_teacher entry in mappings[] — its section is correctly cased to match DB
  const classMappingEntry = (mappings?.mappings || []).find((m: any) => m.is_class_teacher);
  const classGrade = classMappingEntry?.grade || mappings?.class_grade || (mappings?.mappings || [])[0]?.grade || "";
  const classSection = classMappingEntry?.section || mappings?.class_section || (mappings?.mappings || [])[0]?.section || "";
  const myGrades = [...new Set((mappings?.mappings || []).map((m: any) => m.grade).filter(Boolean))] as string[];

  const [dashTab, setDashTab] = useState<"section"|"grade"|"alerts">("section");
  const [round, setRound] = useState("baseline_1");
  const [sectionDash, setSectionDash] = useState<any>(null);
  const [gradeDash, setGradeDash] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const scoreBg = (v: number) => v >= 80 ? "bg-green-100 text-green-800" : v >= 60 ? "bg-blue-100 text-blue-800" : v >= 40 ? "bg-yellow-100 text-yellow-800" : "bg-red-100 text-red-800";

  useEffect(() => {
    if (dashTab === "section" && classGrade && classSection) fetchSectionDash();
    if (dashTab === "grade" && classGrade) fetchGradeDash();
    if (dashTab === "alerts") fetchAlerts();
  }, [dashTab, round, classGrade, classSection, academicYear]);

  const fetchSectionDash = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/section/rounds?grade=${encodeURIComponent(classGrade)}&section=${encodeURIComponent(classSection)}&academic_year=${academicYear}`);
      setSectionDash(r.data);
    } catch { setSectionDash(null); }
    setLoading(false);
  };

  const fetchGradeDash = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/dashboard/grade/${encodeURIComponent(classGrade)}?academic_year=${academicYear}&round=${round}`);
      setGradeDash(r.data);
    } catch { setGradeDash(null); }
    setLoading(false);
  };

  const fetchAlerts = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/alerts/students?academic_year=${academicYear}`);
      const all = r.data || [];
      const myGradesLower = myGrades.map(g => g.toLowerCase());
      const filtered = myGrades.length
        ? all.filter((a: any) => myGradesLower.includes((a.grade||"").toLowerCase()))
        : all;
      setAlerts(filtered);
    } catch { setAlerts([]); }
    setLoading(false);
  };

  const DASH_TABS = [
    { id: "section", label: "🏫 My Section" },
    { id: "grade",   label: "📊 My Grade" },
    { id: "alerts",  label: "⚠️ Alerts" },
  ];

  // Compute section stats from rounds data — JSONB aware
  const computeSectionStats = () => {
    if (!sectionDash?.students?.length) return null;
    const students = sectionDash.students;
    const latestRound = sectionDash.rounds?.[sectionDash.rounds.length - 1];
    if (!latestRound) return null;

    const studentStats = students.map((s: any) => {
      const rnd = s.rounds?.find((r: any) => r.round === latestRound);
      if (!rnd?.exists) return null;
      const lit = rnd.literacy_total ? +rnd.literacy_total : null;
      const num = rnd.numeracy_total ? +rnd.numeracy_total : null;
      const overall = rnd.overall ? +rnd.overall : (lit !== null && num !== null ? (lit+num)/2 : lit ?? num ?? null);
      if (overall === null) return null;
      const level = overall >= 80 ? "L4" : overall >= 60 ? "L3" : overall >= 40 ? "L2" : "L1";
      return { name: s.student_name, lit, num, overall, level };
    }).filter(Boolean);

    if (!studentStats.length) return null;
    const avg = (arr: (number|null)[]) => { const v = arr.filter(x => x !== null) as number[]; return v.length ? v.reduce((a,b)=>a+b,0)/v.length : 0; };
    const litAvg = avg(studentStats.map((s: any) => s.lit));
    const numAvg = avg(studentStats.map((s: any) => s.num));
    const overallAvg = avg(studentStats.map((s: any) => s.overall));
    const levelDist = { L4:0, L3:0, L2:0, L1:0 } as Record<string,number>;
    studentStats.forEach((s: any) => levelDist[s.level] = (levelDist[s.level]||0)+1);
    return { studentStats, litAvg, numAvg, overallAvg, levelDist, total: studentStats.length };
  };

  const stats = dashTab === "section" ? computeSectionStats() : null;

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="bg-white rounded-xl shadow p-4 flex gap-4 items-end flex-wrap">
        <div>
          <label className="text-xs text-gray-500 block mb-1">Round</label>
          <select value={round} onChange={e => setRound(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
            {ROUNDS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <div className="text-xs text-gray-500">
          Class: <span className="font-bold text-indigo-700">{classGrade} · {classSection}</span>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-2">
        {DASH_TABS.map(t => (
          <button key={t.id} onClick={() => setDashTab(t.id as any)}
            className={`px-4 py-2 text-sm rounded-lg font-medium border ${dashTab === t.id ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300 hover:bg-indigo-50"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading && <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">Loading...</div>}

      {/* ── MY SECTION ── */}
      {!loading && dashTab === "section" && (
        <div className="space-y-4">
          {stats ? (
            <>
              {/* KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Students Assessed", value: stats.total, color: "border-indigo-500" },
                  { label: "Literacy Avg", value: `${stats.litAvg.toFixed(1)}%`, color: "border-blue-500" },
                  { label: "Numeracy Avg", value: `${stats.numAvg.toFixed(1)}%`, color: "border-purple-500" },
                  { label: "Overall Avg", value: `${stats.overallAvg.toFixed(1)}%`, color: "border-green-500" },
                ].map(s => (
                  <div key={s.label} className={`bg-white rounded-xl shadow p-4 border-l-4 ${s.color}`}>
                    <p className="text-xs text-gray-500">{s.label}</p>
                    <p className="text-2xl font-bold text-gray-800">{s.value}</p>
                  </div>
                ))}
              </div>

              {/* Level Distribution */}
              <div className="bg-white rounded-xl shadow p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Level Distribution — {classGrade} · {classSection}</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { key: "L4", label: "Level 4 – Exceeding", color: "#10b981", bg: "bg-green-50 border-green-200" },
                    { key: "L3", label: "Level 3 – Meeting",   color: "#6366f1", bg: "bg-blue-50 border-blue-200" },
                    { key: "L2", label: "Level 2 – Approaching", color: "#f59e0b", bg: "bg-yellow-50 border-yellow-200" },
                    { key: "L1", label: "Level 1 – Beginning", color: "#ef4444", bg: "bg-red-50 border-red-200" },
                  ].map(l => (
                    <div key={l.key} className={`rounded-xl p-4 text-center border ${l.bg}`}>
                      <p className="text-xs font-medium mb-1" style={{ color: l.color }}>{l.label}</p>
                      <p className="text-3xl font-bold text-gray-800">{stats.levelDist[l.key] || 0}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {stats.total > 0 ? (((stats.levelDist[l.key]||0) / stats.total) * 100).toFixed(1) : 0}%
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Student breakdown table */}
              <div className="bg-white rounded-xl shadow overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
                  <h3 className="text-sm font-semibold text-gray-700">Student Breakdown — {classGrade} · {classSection}</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-indigo-700 text-white">
                        <th className="px-3 py-2 text-left">Student</th>
                        <th className="px-3 py-2 text-center">Literacy Avg</th>
                        <th className="px-3 py-2 text-center">Numeracy Avg</th>
                        <th className="px-3 py-2 text-center">Overall Avg</th>
                        <th className="px-3 py-2 text-center">Level</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.studentStats
                        .sort((a: any, b: any) => b.overall - a.overall)
                        .map((s: any, i: number) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                          <td className="px-3 py-2 font-medium text-gray-800">{s.name}</td>
                          <td className="px-3 py-2 text-center">{s.lit != null ? <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.lit)}`}>{s.lit.toFixed(1)}%</span> : <span className="text-gray-300">—</span>}</td>
                          <td className="px-3 py-2 text-center">{s.num != null ? <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.num)}`}>{s.num.toFixed(1)}%</span> : <span className="text-gray-300">—</span>}</td>
                          <td className="px-3 py-2 text-center"><span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.overall)}`}>{s.overall.toFixed(1)}%</span></td>
                          <td className="px-3 py-2 text-center">
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.overall)}`}>{s.level}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">
              No baseline data for {classGrade} · {classSection}. Enter baseline data first.
            </div>
          )}
        </div>
      )}

      {/* ── MY GRADE ── */}
      {!loading && dashTab === "grade" && (
        <div className="space-y-4">
          {gradeDash ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Assessed", value: gradeDash.totalAssessed, color: "border-indigo-500" },
                  { label: "Literacy Avg", value: `${gradeDash.literacyAvg}%`, color: "border-blue-500" },
                  { label: "Numeracy Avg", value: `${gradeDash.numeracyAvg}%`, color: "border-purple-500" },
                  { label: "Overall Avg", value: `${gradeDash.overallAvg}%`, color: "border-green-500" },
                ].map(s => (
                  <div key={s.label} className={`bg-white rounded-xl shadow p-4 border-l-4 ${s.color}`}>
                    <p className="text-xs text-gray-500">{s.label}</p>
                    <p className="text-2xl font-bold text-gray-800">{s.value}</p>
                  </div>
                ))}
              </div>

              {/* Section comparison bar chart */}
              <div className="bg-white rounded-xl shadow p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Section-wise Overall Average — {classGrade}</h3>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={(gradeDash.sections || []).map((s: any) => ({ name: s.section, overall: s.overallAvg, lit: s.literacyAvg, num: s.numeracyAvg, atRisk: s.atRisk, count: s.count }))}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(v: any, _, p) => [`${v}% (${p.payload.count} students)`, p.payload.name]} />
                    <Bar dataKey="overall" radius={[4,4,0,0]}>
                      {(gradeDash.sections||[]).map((s: any, i: number) => (
                        <Cell key={i} fill={s.section.toLowerCase() === classSection.toLowerCase() ? "#4f46e5" : s.overallAvg >= 60 ? "#6366f1" : s.overallAvg >= 40 ? "#f59e0b" : "#ef4444"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <p className="text-xs text-indigo-600 mt-1">Dark bar = your section ({classSection})</p>
              </div>

              {/* Section details table */}
              <div className="bg-white rounded-xl shadow p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Section Details</h3>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-indigo-700 text-white">
                      <th className="px-3 py-2 text-left">Section</th>
                      <th className="px-3 py-2 text-center">Students</th>
                      <th className="px-3 py-2 text-center">Literacy Avg</th>
                      <th className="px-3 py-2 text-center">Numeracy Avg</th>
                      <th className="px-3 py-2 text-center">Overall Avg</th>
                      <th className="px-3 py-2 text-center">At Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(gradeDash.sections||[]).map((s: any, i: number) => (
                      <tr key={s.section} className={`${i % 2 === 0 ? "bg-white" : "bg-gray-50"} ${s.section.toLowerCase() === classSection.toLowerCase() ? "ring-2 ring-indigo-400" : ""}`}>
                        <td className="px-3 py-2 font-semibold text-gray-800">
                          {s.section} {s.section.toLowerCase() === classSection.toLowerCase() && <span className="text-indigo-600 text-xs ml-1">(My Section)</span>}
                        </td>
                        <td className="px-3 py-2 text-center">{s.count}</td>
                        <td className="px-3 py-2 text-center"><span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.literacyAvg)}`}>{s.literacyAvg}%</span></td>
                        <td className="px-3 py-2 text-center"><span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.numeracyAvg)}`}>{s.numeracyAvg}%</span></td>
                        <td className="px-3 py-2 text-center"><span className={`text-xs font-bold px-2 py-0.5 rounded-full ${scoreBg(s.overallAvg)}`}>{s.overallAvg}%</span></td>
                        <td className="px-3 py-2 text-center">
                          {s.atRisk > 0 ? <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">{s.atRisk} ⚠️</span> : <span className="text-gray-400">0</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400 text-sm">
              No baseline data for {classGrade}. Enter student baseline data first.
            </div>
          )}
        </div>
      )}

      {/* ── ALERTS ── */}
      {!loading && dashTab === "alerts" && (
        <div className="space-y-4">
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
            <h3 className="text-sm font-bold text-yellow-800 mb-1">⚠️ Consecutive Decline Alert</h3>
            <p className="text-xs text-yellow-600">Students in your sections whose baseline scores declined consecutively.</p>
          </div>
          <div className="bg-white rounded-xl shadow p-4">
            {alerts.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">No consecutive decline alerts in your sections. 🎉</p>
            ) : (
              <div className="space-y-2">
                {alerts.map((a: any, i: number) => (
                  <div key={i} className="flex items-center justify-between px-4 py-3 bg-red-50 rounded-lg border border-red-100">
                    <div>
                      <p className="text-sm font-bold text-gray-800">{a.entity_name || a.student_name}</p>
                      <p className="text-xs text-gray-500">{a.grade} · {a.section}</p>
                      <p className="text-xs text-red-600 mt-0.5">
                        {(a.scores||[]).map((s: any) => `${s.round}: ${s.overall?.toFixed(1)}%`).join(" → ")}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-red-600">▼ {a.drop?.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function BaselineEntryTab({ user, academicYear, grade: classGrade, section: classSection, onSaved }: any) {
  const GRADE_TO_STAGE: Record<string, string> = {
    "Pre-KG":"foundation","LKG":"foundation","UKG":"foundation",
    "Grade 1":"foundation","Grade 2":"foundation",
    "Grade 3":"preparatory","Grade 4":"preparatory","Grade 5":"preparatory",
    "Grade 6":"middle","Grade 7":"middle","Grade 8":"middle",
    "Grade 9":"secondary","Grade 10":"secondary",
  };
  const stage = GRADE_TO_STAGE[classGrade] || "foundation";

  const [sectionData, setSectionData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [activeRoundIdx, setActiveRoundIdx] = useState(0);
  const [newRoundOpen, setNewRoundOpen] = useState(false);
  const [editingRound, setEditingRound] = useState<string|null>(null);
  const [assessmentDate, setAssessmentDate] = useState(new Date().toISOString().split("T")[0]);

  // Configurable domains
  const [litDomains, setLitDomains] = useState(["Listening","Speaking","Reading","Writing"]);
  const [numDomains, setNumDomains] = useState(["Operations","Base 10","Measurement","Geometry"]);
  const [newLitDomain, setNewLitDomain] = useState("");
  const [newNumDomain, setNewNumDomain] = useState("");
  const [maxMarks, setMaxMarks] = useState<Record<string,string>>({});
  const [scores, setScores] = useState<Record<string,Record<string,string>>>({});

  // Excel import
  const xlFileRef = useRef<HTMLInputElement>(null);
  const [xlParsing, setXlParsing] = useState(false);

  useEffect(() => { if (classGrade && classSection) fetchRounds(); }, [classGrade, classSection, academicYear]);

  const fetchRounds = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/baseline/section/rounds?grade=${encodeURIComponent(classGrade)}&section=${encodeURIComponent(classSection)}&academic_year=${academicYear}`);
      setSectionData(r.data);
      setNewRoundOpen(!r.data?.total_rounds);
      setActiveRoundIdx(Math.max(0, (r.data?.total_rounds||1) - 1));
      const students = r.data?.students || [];
      const anyRound = students[0]?.rounds?.find((rnd: any) => rnd.exists);
      if (anyRound) {
        if (anyRound.literacy_scores && Object.keys(anyRound.literacy_scores).length) setLitDomains(Object.keys(anyRound.literacy_scores));
        if (anyRound.numeracy_scores && Object.keys(anyRound.numeracy_scores).length) setNumDomains(Object.keys(anyRound.numeracy_scores));
        if (anyRound.max_marks) {
          const mm: Record<string,string> = {};
          Object.entries(anyRound.max_marks).forEach(([d,v]) => { mm[d] = String(v); });
          setMaxMarks(mm);
        }
      }
    } catch { setSectionData(null); }
    setLoading(false);
  };

  const getLvl = (s: number) => s >= 80 ? {label:"Exceeding",bg:"bg-green-100 text-green-800"} : s >= 60 ? {label:"Meeting",bg:"bg-blue-100 text-blue-800"} : s >= 40 ? {label:"Approaching",bg:"bg-yellow-100 text-yellow-800"} : {label:"Beginning",bg:"bg-red-100 text-red-800"};

  const calcPct = (domain: string, raw: string) => {
    const v = parseFloat(raw); if (isNaN(v) || v < 0) return null;
    if (v === 0) return 0;
    const max = parseFloat(maxMarks[domain]||"0");
    const pct = max > 0 ? (v/max)*100 : v;
    return Math.min(100, pct);
  };

  const calcAvgPct = (studentId: string, domains: string[]) => {
    const sc = scores[studentId] || {};
    const vals = domains.map(d => calcPct(d, sc[d]||"")).filter(v => v !== null) as number[];
    return vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
  };

  const scoreCellBg = (val: string, domain: string) => {
    const raw = parseFloat(val);
    if (isNaN(raw) || val === "") return "border-gray-200";
    const max = parseFloat(maxMarks[domain]||"0");
    if (max > 0 && raw > max) return "border-orange-500 bg-orange-50"; // exceeds max — data entry error
    const pct = max > 0 ? (raw/max)*100 : raw;
    if (pct >= 80) return "border-green-400 bg-green-50";
    if (pct >= 60) return "border-blue-300 bg-blue-50";
    if (pct >= 40) return "border-yellow-400 bg-yellow-50";
    return "border-red-400 bg-red-50";
  };

  const initScoresForRound = (roundKey?: string) => {
    const newScores: Record<string,Record<string,string>> = {};
    (sectionData?.students||[]).forEach((s: any) => {
      if (roundKey) {
        const rnd = s.rounds?.find((r: any) => r.round === roundKey);
        if (rnd?.exists) {
          const sc: Record<string,string> = {};
          if (rnd.literacy_scores) Object.entries(rnd.literacy_scores).forEach(([d,v]) => { sc[d] = String(v); });
          if (rnd.numeracy_scores) Object.entries(rnd.numeracy_scores).forEach(([d,v]) => { sc[d] = String(v); });
          if (rnd.literacy_scores && Object.keys(rnd.literacy_scores).length) setLitDomains(Object.keys(rnd.literacy_scores));
          if (rnd.numeracy_scores && Object.keys(rnd.numeracy_scores).length) setNumDomains(Object.keys(rnd.numeracy_scores));
          if (rnd.max_marks) {
            const mm: Record<string,string> = {};
            Object.entries(rnd.max_marks).forEach(([d,v]) => { mm[d] = String(v); });
            setMaxMarks(mm);
          }
          newScores[s.student_id] = sc;
          return;
        }
      }
      newScores[s.student_id] = {};
    });
    setScores(newScores);
  };

  const saveRound = async (roundKey: string) => {
    setSaving(true);
    try {
      const entries = (sectionData?.students||[]).map((s: any) => {
        const sc = scores[s.student_id] || {};
        const litScores: Record<string,number> = {};
        const numScores: Record<string,number> = {};
        const mm: Record<string,number> = {};
        litDomains.forEach(d => { const v = parseFloat(sc[d]||""); if (!isNaN(v)) { litScores[d] = v; mm[d] = parseFloat(maxMarks[d]||"0")||0; } });
        numDomains.forEach(d => { const v = parseFloat(sc[d]||""); if (!isNaN(v)) { numScores[d] = v; mm[d] = parseFloat(maxMarks[d]||"0")||0; } });
        const hasAny = Object.keys(litScores).length > 0 || Object.keys(numScores).length > 0;
        if (!hasAny) return null;
        return { student_id: s.student_id, student_name: s.student_name, literacy_scores: litScores, numeracy_scores: numScores, max_marks: mm };
      }).filter(Boolean);
      if (!entries.length) { setMsg("❌ No scores entered to save"); setSaving(false); setTimeout(()=>setMsg(""),3000); return; }
      await axios.post(`${API}/baseline/section/round`, {
        grade: classGrade, section: classSection, academic_year: academicYear,
        round: roundKey, stage, assessment_date: assessmentDate, entries,
      });
      setMsg(`✅ Round saved — ${entries.length} students`); fetchRounds(); setNewRoundOpen(false); setEditingRound(null); onSaved?.();
    } catch { setMsg("❌ Error saving"); }
    setSaving(false); setTimeout(() => setMsg(""), 3000);
  };

  const handleXlUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setXlParsing(true);
    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer);
      const students = sectionData?.students || [];

      let targetSheet = wb.SheetNames[0];
      const gradeNums: Record<string,string> = {"1":"Grade 1","2":"Grade 2","3":"Grade 3","4":"Grade 4","5":"Grade 5","6":"Grade 6","7":"Grade 7","8":"Grade 8","9":"Grade 9","10":"Grade 10"};
      for (const sn of wb.SheetNames) {
        const m = sn.trim().match(/[Gg](\d{1,2})\s+(.+)/);
        if (m && gradeNums[m[1]]?.toLowerCase() === classGrade.toLowerCase()) { targetSheet = sn; break; }
      }

      const ws = wb.Sheets[targetSheet];
      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header:1, defval:null });
      if (rows.length < 2) { setMsg("❌ No data in Excel"); setXlParsing(false); return; }

      let hdrIdx = 1;
      for (let i = 0; i < Math.min(5, rows.length); i++) {
        if (rows[i]?.some((c:any) => typeof c === "string" && c.toLowerCase().includes("listen"))) { hdrIdx = i; break; }
      }
      const hdr = rows[hdrIdx] || [];
      const grpRow = rows[0] || [];
      let litStart = -1, numStart = -1;
      grpRow.forEach((c:any, ci:number) => {
        if (typeof c === "string") {
          if (c.toLowerCase().includes("literacy")) litStart = ci;
          if (c.toLowerCase().includes("numeracy")) numStart = ci;
        }
      });
      const litCols: Array<{name:string;col:number}> = [];
      const numCols: Array<{name:string;col:number}> = [];
      hdr.forEach((c:any, ci:number) => {
        if (!c || typeof c !== "string" || ci === 0) return;
        const clean = c.trim().replace(/\s*\([^)]*\)/g,"").replace(/\d+marks?/gi,"").trim();
        if (!clean) return;
        if (numStart > 0 && ci >= numStart) { if (!clean.toLowerCase().includes("student")) numCols.push({name:clean,col:ci}); }
        else if (litStart >= 0 && ci >= litStart) { if (!clean.toLowerCase().includes("student")) litCols.push({name:clean,col:ci}); }
        else {
          const l = clean.toLowerCase();
          if (l.includes("listen")||l.includes("speak")||l.includes("read")||l.includes("writ")) litCols.push({name:clean,col:ci});
          else if (l.includes("operat")||l.includes("base")||l.includes("measur")||l.includes("geom")) numCols.push({name:clean,col:ci});
        }
      });

      if (litCols.length) setLitDomains(litCols.map(c=>c.name));
      if (numCols.length) setNumDomains(numCols.map(c=>c.name));

      const parseVal = (raw:any) => {
        if (raw===null||raw===undefined) return null;
        const s = String(raw).trim().toLowerCase();
        if (!s||s==="ab"||s==="abs"||s==="absent"||s==="-") return null;
        const n = parseFloat(s); return isNaN(n)?null:n;
      };

      const newScores = {...scores};
      let matched = 0;
      for (let i = hdrIdx+1; i < rows.length; i++) {
        const row = rows[i];
        if (!row||!row[0]) continue;
        const excelName = String(row[0]).trim().toUpperCase().replace(/\s+/g," ");
        if (!excelName||excelName==="TOTAL"||excelName==="AVERAGE") continue;
        const match = students.find((s:any) => {
          const dbName = s.student_name.toUpperCase().replace(/\s+/g," ");
          return dbName===excelName || dbName.split(" ").sort().join(" ")===excelName.split(" ").sort().join(" ");
        });
        if (!match) continue;
        const sc: Record<string,string> = {};
        [...litCols,...numCols].forEach(({name:d,col}) => { const v=parseVal(row[col]); if(v!==null) sc[d]=String(v); });
        newScores[match.student_id] = sc;
        matched++;
      }
      setScores(newScores);
      setMsg(`✅ Excel imported — ${matched} students matched`);
    } catch (err:any) { setMsg("❌ Excel import failed: "+err.message); }
    setXlParsing(false);
    if (xlFileRef.current) xlFileRef.current.value = "";
    setTimeout(()=>setMsg(""),4000);
  };

  if (!classGrade || !classSection) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">No class assigned. Only class teachers can enter baseline data.</div>;
  if (loading) return <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400 text-sm">Loading...</div>;

  const rounds = sectionData?.rounds || [];
  const students = sectionData?.students || [];
  const nextRound = `baseline_${rounds.length + 1}`;
  const allDomains = [...litDomains, ...numDomains];
  const isEntryOpen = newRoundOpen || !!editingRound;
  const activeRoundKey = editingRound || nextRound;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-xl shadow p-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-sm font-bold text-indigo-800">{classGrade} — {classSection}</h2>
          <p className="text-xs text-gray-500 mt-0.5">Stage: {stage.charAt(0).toUpperCase()+stage.slice(1)} · {students.length} students · {rounds.length} round(s) completed</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input ref={xlFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleXlUpload} />
          <button onClick={() => xlFileRef.current?.click()} disabled={xlParsing}
            className="px-3 py-2 bg-green-600 text-white text-xs rounded-lg hover:bg-green-700 disabled:opacity-50 font-medium flex items-center gap-1.5">
            {xlParsing ? <><span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin inline-block"/>Parsing...</> : "📂 Import Excel"}
          </button>
          <button onClick={() => { setNewRoundOpen(true); setEditingRound(null); initScoresForRound(); }}
            className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 font-medium">
            + New Round
          </button>
        </div>
      </div>

      {msg && <div className={`px-4 py-2 rounded text-sm border ${msg.startsWith("✅")?"bg-green-50 border-green-300 text-green-800":"bg-red-50 border-red-300 text-red-800"}`}>{msg}</div>}

      {/* Domain configuration */}
      <div className="bg-white rounded-xl shadow border border-indigo-100 p-4">
        <h3 className="text-xs font-bold text-indigo-800 mb-3">⚙️ Domain Configuration — {classGrade} · {classSection}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-semibold text-blue-700 mb-2">📚 Literacy Domains</p>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {litDomains.map((d, i) => (
                <span key={d} className="flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-700 text-xs px-2 py-0.5 rounded-full">
                  {d}
                  <button onClick={() => setLitDomains(prev => prev.filter((_,j) => j !== i))} className="text-blue-400 hover:text-red-500 ml-0.5">✕</button>
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              <input value={newLitDomain} onChange={e => setNewLitDomain(e.target.value)}
                onKeyDown={e => { if(e.key==="Enter"&&newLitDomain.trim()){setLitDomains(p=>[...p,newLitDomain.trim()]);setNewLitDomain("");}}}
                placeholder="Add domain (Enter)" className="border border-gray-300 rounded px-2 py-1 text-xs flex-1" />
              <button onClick={() => {if(newLitDomain.trim()){setLitDomains(p=>[...p,newLitDomain.trim()]);setNewLitDomain("");}}}
                className="px-2 py-1 bg-blue-600 text-white text-xs rounded">+</button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-purple-700 mb-2">🔢 Numeracy Domains</p>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {numDomains.map((d, i) => (
                <span key={d} className="flex items-center gap-1 bg-purple-50 border border-purple-200 text-purple-700 text-xs px-2 py-0.5 rounded-full">
                  {d}
                  <button onClick={() => setNumDomains(prev => prev.filter((_,j) => j !== i))} className="text-purple-400 hover:text-red-500 ml-0.5">✕</button>
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              <input value={newNumDomain} onChange={e => setNewNumDomain(e.target.value)}
                onKeyDown={e => { if(e.key==="Enter"&&newNumDomain.trim()){setNumDomains(p=>[...p,newNumDomain.trim()]);setNewNumDomain("");}}}
                placeholder="Add domain (Enter)" className="border border-gray-300 rounded px-2 py-1 text-xs flex-1" />
              <button onClick={() => {if(newNumDomain.trim()){setNumDomains(p=>[...p,newNumDomain.trim()]);setNewNumDomain("");}}}
                className="px-2 py-1 bg-purple-600 text-white text-xs rounded">+</button>
            </div>
          </div>
        </div>
      </div>

      {/* Round tabs */}
      {rounds.length > 0 && (
        <div className="flex gap-2 flex-wrap overflow-x-auto pb-1">
          {rounds.map((rk: string, i: number) => (
            <button key={rk} onClick={() => { setActiveRoundIdx(i); setNewRoundOpen(false); setEditingRound(null); }}
              className={`px-4 py-2 text-sm rounded-lg font-medium border ${activeRoundIdx===i && !isEntryOpen?"bg-indigo-600 text-white border-indigo-600":"bg-white text-gray-600 border-gray-300"}`}>
              Round {i+1}
            </button>
          ))}
        </div>
      )}

      {/* Entry form (new round or editing existing) */}
      {isEntryOpen && (
        <div className="bg-white rounded-xl shadow border border-indigo-200 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-indigo-50 border-b border-indigo-200 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-indigo-800">
              {editingRound ? `✏️ Editing Round ${rounds.indexOf(editingRound)+1}` : `+ Round ${rounds.length+1}`} — {classGrade} {classSection}
            </h3>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <label className="text-xs text-gray-500">Date:</label>
                <input type="date" value={assessmentDate} onChange={e => setAssessmentDate(e.target.value)}
                  className="border border-gray-300 rounded px-2 py-1 text-xs" />
              </div>
              <button onClick={() => saveRound(activeRoundKey)} disabled={saving}
                className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium">
                {saving ? "Saving..." : "💾 Save"}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse" style={{ minWidth:`${300+(litDomains.length+numDomains.length)*75+220}px` }}>
              <thead>
                <tr className="bg-indigo-700 text-white">
                  <th className="px-3 py-2 text-left sticky left-0 bg-indigo-700 min-w-[180px]">Student</th>
                  {litDomains.map(d => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[75px] bg-blue-700">{d}</th>)}
                  <th className="px-2 py-2 text-center border-l border-indigo-500 bg-blue-800 min-w-[60px]">Lit%</th>
                  {numDomains.map(d => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 min-w-[75px] bg-purple-700">{d}</th>)}
                  <th className="px-2 py-2 text-center border-l border-indigo-500 bg-purple-800 min-w-[60px]">Num%</th>
                  <th className="px-2 py-2 text-center border-l border-indigo-500 min-w-[65px]">Overall</th>
                  <th className="px-2 py-2 text-center min-w-[65px]">Level</th>
                  <th className="px-2 py-2 text-left min-w-[120px]">Gaps</th>
                </tr>
                <tr className="bg-amber-50 border-b-2 border-amber-300">
                  <td className="px-3 py-1 text-xs font-bold text-amber-800 sticky left-0 bg-amber-50">📐 Max Marks</td>
                  {litDomains.map(d => (
                    <td key={`litmax-${d}`} className="px-1 py-1 text-center border-l border-amber-200">
                      <input type="number" min={1} step={1} value={maxMarks[d]||""} placeholder="max"
                        onChange={e => setMaxMarks(p => ({...p,[d]:e.target.value}))}
                        className="w-14 text-center text-xs border border-amber-300 bg-amber-50 rounded px-1 py-0.5 font-bold text-amber-800" />
                    </td>
                  ))}
                  <td className="px-1 py-1 text-center text-xs text-amber-400 border-l border-amber-200">—</td>
                  {numDomains.map(d => (
                    <td key={`nummax-${d}`} className="px-1 py-1 text-center border-l border-amber-200">
                      <input type="number" min={1} step={1} value={maxMarks[d]||""} placeholder="max"
                        onChange={e => setMaxMarks(p => ({...p,[d]:e.target.value}))}
                        className="w-14 text-center text-xs border border-amber-300 bg-amber-50 rounded px-1 py-0.5 font-bold text-amber-800" />
                    </td>
                  ))}
                  <td className="px-1 py-1 text-center text-xs text-amber-400 border-l border-amber-200">—</td>
                  <td className="px-1 py-1 text-center text-xs text-amber-400 border-l border-amber-200">—</td>
                  <td className="px-1 py-1 text-center text-xs text-amber-400">—</td>
                  <td className="px-1 py-1 text-xs text-amber-400 italic">Enter max per domain</td>
                </tr>
              </thead>
              <tbody>
                {students.map((s: any, i: number) => {
                  const sc = scores[s.student_id] || {};
                  const litAvg = calcAvgPct(s.student_id, litDomains);
                  const numAvg = calcAvgPct(s.student_id, numDomains);
                  const overall = litAvg !== null && numAvg !== null ? (litAvg+numAvg)/2 : litAvg ?? numAvg;
                  const bg = i%2===0?"bg-white":"bg-gray-50";
                  const gaps: string[] = [];
                  allDomains.forEach(d => {
                    const raw = parseFloat(sc[d]||"");
                    const max = parseFloat(maxMarks[d]||"0");
                    if (!isNaN(raw) && raw >= 0) { const pct = max > 0 ? (raw/max)*100 : raw; if (pct < 60) gaps.push(d); }
                  });
                  return (
                    <tr key={s.student_id} className={`border-b border-gray-100 ${bg}`}>
                      <td className={`px-3 py-1.5 font-medium text-gray-800 sticky left-0 bg-inherit border-r border-gray-200`}>{s.student_name}</td>
                      {litDomains.map(d => (
                        <td key={d} className="px-1 py-1 text-center border-l border-gray-100">
                          <input type="number" min={0} step={0.5} value={sc[d]??""} placeholder="—"
                            onChange={e => setScores(p => ({...p,[s.student_id]:{...(p[s.student_id]||{}),[d]:e.target.value}}))}
                            className={`w-14 text-center text-xs border rounded px-1 py-0.5 ${scoreCellBg(sc[d]||"",d)}`} />
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-center border-l border-gray-200">
                        {litAvg!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(litAvg).bg}`}>{litAvg.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                      </td>
                      {numDomains.map(d => (
                        <td key={d} className="px-1 py-1 text-center border-l border-gray-100">
                          <input type="number" min={0} step={0.5} value={sc[d]??""} placeholder="—"
                            onChange={e => setScores(p => ({...p,[s.student_id]:{...(p[s.student_id]||{}),[d]:e.target.value}}))}
                            className={`w-14 text-center text-xs border rounded px-1 py-0.5 ${scoreCellBg(sc[d]||"",d)}`} />
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-center border-l border-gray-200">
                        {numAvg!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(numAvg).bg}`}>{numAvg.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-2 py-1.5 text-center border-l border-gray-200">
                        {overall!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(overall).bg}`}>{overall.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {overall!==null?<span className={`text-xs px-1.5 py-0.5 rounded ${getLvl(overall).bg}`}>{getLvl(overall).label}</span>:<span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-2 py-1.5">
                        {gaps.length>0
                          ? <div className="flex flex-wrap gap-1">{gaps.map(g=><span key={g} className="text-xs bg-red-100 text-red-700 px-1.5 py-0.5 rounded">⚠️ {g}</span>)}</div>
                          : overall!==null?<span className="text-xs text-green-600">✅ No gaps</span>:null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Previous round view (read-only with Edit button) */}
      {!isEntryOpen && rounds.length > 0 && (() => {
        const roundKey = rounds[activeRoundIdx];
        const rndLitDomains = new Set<string>();
        const rndNumDomains = new Set<string>();
        students.forEach((s: any) => {
          const rnd = s.rounds?.find((r: any) => r.round === roundKey);
          if (rnd?.exists) {
            Object.keys(rnd.literacy_scores||{}).forEach((d:string) => rndLitDomains.add(d));
            Object.keys(rnd.numeracy_scores||{}).forEach((d:string) => rndNumDomains.add(d));
          }
        });
        const litD = rndLitDomains.size ? [...rndLitDomains] : litDomains;
        const numD = rndNumDomains.size ? [...rndNumDomains] : numDomains;

        return (
          <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-700">Round {activeRoundIdx+1} Results — {classGrade} {classSection}</h3>
              <button onClick={() => { setEditingRound(roundKey); setNewRoundOpen(false); initScoresForRound(roundKey); }}
                className="px-3 py-1.5 bg-indigo-100 text-indigo-700 text-xs rounded-lg hover:bg-indigo-200 font-medium border border-indigo-200">
                ✏️ Edit Round
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse" style={{ minWidth:`${300+(litD.length+numD.length)*70}px` }}>
                <thead>
                  <tr className="bg-indigo-700 text-white">
                    <th className="px-3 py-2 text-left min-w-[180px]">Student</th>
                    {litD.map(d => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 bg-blue-700">{d.substring(0,6)}</th>)}
                    <th className="px-2 py-2 text-center border-l border-indigo-500 bg-blue-800">Lit%</th>
                    {numD.map(d => <th key={d} className="px-2 py-2 text-center border-l border-indigo-600 bg-purple-700">{d.substring(0,6)}</th>)}
                    <th className="px-2 py-2 text-center border-l border-indigo-500 bg-purple-800">Num%</th>
                    <th className="px-2 py-2 text-center border-l border-indigo-500">Overall</th>
                    <th className="px-2 py-2 text-center">Level</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s: any, i: number) => {
                    const rnd = s.rounds?.find((r: any) => r.round === roundKey);
                    if (!rnd?.exists) return (
                      <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                        <td className="px-3 py-2 text-gray-400">{s.student_name}</td>
                        <td colSpan={litD.length+numD.length+3} className="px-2 py-2 text-gray-300 text-center">No data</td>
                      </tr>
                    );
                    const litPct = rnd.literacy_pct || {};
                    const numPct = rnd.numeracy_pct || {};
                    const litAvg = rnd.literacy_total ? +rnd.literacy_total : null;
                    const numAvg = rnd.numeracy_total ? +rnd.numeracy_total : null;
                    const overall = rnd.overall ? +rnd.overall : null;
                    return (
                      <tr key={s.student_id} className={i%2===0?"bg-white":"bg-gray-50"}>
                        <td className="px-3 py-2 font-medium text-gray-800">{s.student_name}</td>
                        {litD.map(d => (
                          <td key={d} className="px-2 py-2 text-center border-l border-gray-100">
                            <span className="text-gray-700">{rnd.literacy_scores?.[d]??<span className="text-gray-300">—</span>}</span>
                            {litPct[d]!==undefined && <span className="text-gray-400 ml-1">({litPct[d].toFixed(0)}%)</span>}
                          </td>
                        ))}
                        <td className="px-2 py-2 text-center border-l border-gray-200">
                          {litAvg!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(litAvg).bg}`}>{litAvg.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                        </td>
                        {numD.map(d => (
                          <td key={d} className="px-2 py-2 text-center border-l border-gray-100">
                            <span className="text-gray-700">{rnd.numeracy_scores?.[d]??<span className="text-gray-300">—</span>}</span>
                            {numPct[d]!==undefined && <span className="text-gray-400 ml-1">({numPct[d].toFixed(0)}%)</span>}
                          </td>
                        ))}
                        <td className="px-2 py-2 text-center border-l border-gray-200">
                          {numAvg!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(numAvg).bg}`}>{numAvg.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {overall!==null?<span className={`text-xs font-bold px-1.5 py-0.5 rounded ${getLvl(overall).bg}`}>{overall.toFixed(1)}%</span>:<span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {overall!==null?<span className={`text-xs px-1.5 py-0.5 rounded ${getLvl(overall).bg}`}>{getLvl(overall).label}</span>:<span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// TAB: MY OBSERVATIONS (shared class observations)
// ─────────────────────────────────────────────────────────────────
const OBS_CRITERIA = [
  { key: "preparation", label: "Prep", color: "#6366f1" },
  { key: "purposeful_class", label: "Purpose", color: "#f59e0b" },
  { key: "action", label: "Action", color: "#10b981" },
  { key: "analysis", label: "Analysis", color: "#ef4444" },
  { key: "application", label: "Apply", color: "#8b5cf6" },
  { key: "assessment", label: "Assess", color: "#06b6d4" },
  { key: "super_teacher", label: "Super", color: "#f97316" },
  { key: "high_energy", label: "Energy", color: "#ec4899" },
];
const OBS_SCORE_LABELS: Record<string, string> = {
  not_done: "Not Done", attempted: "Attempted", done: "Done", well_done: "Well Done",
};
const OBS_SCORE_VAL: Record<string, number> = {
  not_done: 0, attempted: 1, done: 2, well_done: 3,
};

function ObservationsTab({ user, academicYear }: { user: any; academicYear: string }) {
  const [obs, setObs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => { fetchObs(); }, [academicYear]);

  const fetchObs = async () => {
    setLoading(true);
    try {
      const id = user?.id || "";
      if (!id) { setObs([]); setLoading(false); return; }
      const r = await axios.get(`${API}/observation/mine?teacher_id=${encodeURIComponent(id)}&academic_year=${academicYear}`);
      setObs(Array.isArray(r.data) ? r.data : []);
    } catch { setObs([]); }
    setLoading(false);
  };

  if (loading) return (
    <div className="bg-white rounded-xl shadow p-10 text-center text-gray-400">
      <p className="text-sm">Loading observations...</p>
    </div>
  );

  if (obs.length === 0) return (
    <div className="bg-white rounded-xl shadow p-10 text-center">
      <p className="text-4xl mb-3">🔍</p>
      <p className="text-sm font-semibold text-gray-600">No observations recorded yet</p>
      <p className="text-xs text-gray-400 mt-1">Observations entered by admin or AHM will appear here.</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow p-4 border-l-4 border-indigo-500">
        <h2 className="text-sm font-bold text-gray-700 mb-1">My Class Observations</h2>
        <p className="text-xs text-gray-400">{obs.length} observation{obs.length !== 1 ? "s" : ""} · {academicYear}</p>
      </div>

      {obs.map((o: any) => {
        const total = OBS_CRITERIA.reduce((sum, c) => sum + (OBS_SCORE_VAL[o[c.key]] || 0), 0);
        const pct = +((total / 24) * 100).toFixed(1);
        const isExpanded = expanded === o.id;
        const pctBg = pct >= 80 ? "bg-green-100 text-green-800" : pct >= 60 ? "bg-blue-100 text-blue-800" : pct >= 40 ? "bg-yellow-100 text-yellow-800" : "bg-red-100 text-red-800";
        const pctColor = pct >= 80 ? "text-green-600" : pct >= 60 ? "text-blue-600" : pct >= 40 ? "text-yellow-600" : "text-red-500";

        return (
          <div key={o.id} className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
            <button
              onClick={() => setExpanded(isExpanded ? null : o.id)}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-gray-50 transition-colors text-left">
              <div className="flex items-center gap-4 flex-wrap">
                <div>
                  <p className="text-sm font-semibold text-gray-800">{o.observation_date || "—"}</p>
                  <p className="text-xs text-gray-500">{o.grade_observed} · {o.subject_observed}</p>
                </div>
                <div className="text-xs text-gray-500">Observer: <span className="font-medium text-gray-700">{o.observed_by || "—"}</span></div>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pctBg}`}>{pct}%</span>
                <span className={`text-sm font-bold ${pctColor}`}>{total}/24</span>
              </div>
              <span className="text-gray-400 text-sm ml-2">{isExpanded ? "▲" : "▼"}</span>
            </button>

            {isExpanded && (
              <div className="border-t border-gray-100 px-5 pb-5 pt-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {OBS_CRITERIA.map(c => {
                    const val = o[c.key] || "not_done";
                    const score = OBS_SCORE_VAL[val];
                    const bg = score === 0 ? "bg-red-50 border-red-200" : score === 1 ? "bg-orange-50 border-orange-200" : score === 2 ? "bg-blue-50 border-blue-200" : "bg-green-50 border-green-200";
                    const textCol = score === 0 ? "text-red-700" : score === 1 ? "text-orange-700" : score === 2 ? "text-blue-700" : "text-green-700";
                    return (
                      <div key={c.key} className={`rounded-lg border p-3 ${bg}`}>
                        <p className="text-xs font-semibold" style={{ color: c.color }}>{c.label}</p>
                        <p className={`text-sm font-bold mt-1 ${textCol}`}>{score}/3</p>
                        <p className="text-xs text-gray-500">{OBS_SCORE_LABELS[val]}</p>
                      </div>
                    );
                  })}
                </div>

                {(o.what_went_well || o.what_could_be_better || o.action_steps) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                    {o.what_went_well && (
                      <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                        <p className="text-xs font-bold text-green-700 mb-1">What Went Well</p>
                        <p className="text-xs text-gray-700">{o.what_went_well}</p>
                      </div>
                    )}
                    {o.what_could_be_better && (
                      <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                        <p className="text-xs font-bold text-red-700 mb-1">What Could Be Better</p>
                        <p className="text-xs text-gray-700">{o.what_could_be_better}</p>
                      </div>
                    )}
                    {o.action_steps && (
                      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                        <p className="text-xs font-bold text-blue-700 mb-1">Action Steps</p>
                        <p className="text-xs text-gray-700">{o.action_steps}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// MEMOS TAB
// ─────────────────────────────────────────────────────────────────
function MemoCard({ m, user, onMarkRead }: { m: any; user: any; onMarkRead: (id: string, reply: string) => Promise<void> }) {
  const [expanded, setExpanded] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [marking, setMarking] = useState(false);

  const handleConfirm = async () => {
    setMarking(true);
    await onMarkRead(m.id, replyText);
    setMarking(false);
    setReplyOpen(false);
    setReplyText("");
  };

  return (
    <div className={`rounded-xl border p-4 mb-3 transition-all ${!m.is_read ? "bg-amber-50 border-amber-300" : "bg-white border-gray-200"}`}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            {!m.is_read && <span className="text-xs bg-amber-400 text-white px-2 py-0.5 rounded-full font-semibold">New</span>}
            <span className="text-sm font-bold text-gray-800">{m.title}</span>
          </div>
          <p className="text-xs text-gray-400 mb-2">{new Date(m.created_at).toLocaleString("en-IN")}</p>
          {expanded
            ? <p className="text-sm text-gray-700 whitespace-pre-wrap">{m.content}</p>
            : <p className="text-sm text-gray-600 line-clamp-2">{m.content}</p>
          }
          {m.content.length > 120 && (
            <button onClick={() => setExpanded(e => !e)} className="text-xs text-indigo-600 hover:text-indigo-800 mt-1 font-medium">
              {expanded ? "Show less" : "Read more"}
            </button>
          )}
          {m.is_read && m.reply && (
            <p className="text-xs text-gray-500 mt-2 italic border-l-2 border-gray-300 pl-2">Your reply: {m.reply}</p>
          )}
        </div>

        {/* Right side: action area */}
        <div className="flex-shrink-0">
          {m.is_read && (
            <span className="text-xs text-green-600 font-medium flex items-center gap-1"><span>✓</span> Read</span>
          )}
          {!m.is_read && !replyOpen && (
            <button onClick={() => setReplyOpen(true)}
              className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg font-medium transition-all">
              Mark Read
            </button>
          )}
        </div>
      </div>

      {/* Inline reply form */}
      {!m.is_read && replyOpen && (
        <div className="mt-3 pt-3 border-t border-amber-200">
          <label className="text-xs text-gray-500 font-medium mb-1 block">Reply (optional)</label>
          <textarea
            value={replyText}
            onChange={e => setReplyText(e.target.value)}
            placeholder="Add a reply or acknowledgement..."
            rows={2}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none mb-2"
          />
          <div className="flex gap-2">
            <button onClick={handleConfirm} disabled={marking}
              className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-lg font-medium disabled:opacity-60">
              {marking ? "..." : "Confirm"}
            </button>
            <button onClick={() => { setReplyOpen(false); setReplyText(""); }}
              className="text-xs text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MemosTab({ user, academicYear }: { user: any; academicYear: string }) {
  const [memos, setMemos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    setLoading(true);
    axios.get(`${API}/memos/teacher?teacher_id=${user.id}&academic_year=${encodeURIComponent(academicYear)}`)
      .then(r => setMemos(r.data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user?.id, academicYear]);

  const handleMarkRead = async (memo_id: string, reply: string) => {
    try {
      await axios.post(`${API}/memos/${memo_id}/read`, { teacher_id: user.id, teacher_name: user.name, reply: reply || null });
      setMemos(prev => prev.map(m => m.id === memo_id ? { ...m, is_read: true, reply: reply || null } : m));
    } catch {}
  };

  const unread = memos.filter(m => !m.is_read);
  const read = memos.filter(m => m.is_read);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (memos.length === 0) {
    return (
      <div className="text-center py-16 text-gray-400">
        <div className="text-4xl mb-3">📩</div>
        <p className="text-sm">No memos for {academicYear}</p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      {unread.length > 0 && (
        <div className="mb-5">
          <p className="text-xs font-bold text-amber-600 uppercase tracking-wider mb-2">Unread ({unread.length})</p>
          {unread.map(m => <MemoCard key={m.id} m={m} user={user} onMarkRead={handleMarkRead} />)}
        </div>
      )}
      {read.length > 0 && (
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Read ({read.length})</p>
          {read.map(m => <MemoCard key={m.id} m={m} user={user} onMarkRead={handleMarkRead} />)}
        </div>
      )}
    </div>
  );
}
