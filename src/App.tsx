import { useState, useEffect } from 'react';
import axios from 'axios';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { currentAcademicYear } from './utils/academicYear';

import MainLayout from './layouts/MainLayout';
import { getAPI, getSchoolName } from './utils/api';
const API = getAPI();
import LoginPage from './pages/LoginPage';
import UserManagementPage from './pages/UserManagementPage';
import StudentManagementPage from './pages/StudentManagementPage';
import AppraisalPage from './pages/AppraisalPage';
import BaselinePage from './pages/BaselinePage';
import CompetencyManagementPage from './pages/CompetencyManagementPage';
import PASAPage from './pages/PASAPage';
import ClassObservationPage from "./pages/ClassObservationPage";
import TeacherDashboardPage from "./pages/TeacherDashboardPage";
import MemosPage from "./pages/MemosPage";
import SuperDashboardPage from "./pages/SuperDashboardPage";
import AuditLogPage from "./pages/AuditLogPage";
import SubstitutionPage from "./pages/SubstitutionPage";
import AcademicCalendarPage from "./pages/AcademicCalendarPage";
import SOWPage from "./pages/SOWPage";
import AHMStageOverviewPage from "./pages/AHMStageOverviewPage";
import PriorMarksUploadPage from "./pages/PriorMarksUploadPage";
import GoalTrackerPage from "./pages/GoalTrackerPage";
import HRPage from "./pages/HRPage";
import InductionPage from "./pages/InductionPage";
import DemoEvaluationPage from "./pages/DemoEvaluationPage";
import UniformDistributionPage from "./pages/UniformDistributionPage";
import UniformAdditionalPage from "./pages/UniformAdditionalPage";
import UniformExchangePage from "./pages/UniformExchangePage";
import UniformStockPage from "./pages/UniformStockPage";
import { deriveAHMStage } from "./utils/stage";

const CLASS_TABS = (isClassTeacher: boolean) => [
  { id: 'students',       label: 'My Students',        show: true },
  { id: 'pasa',           label: 'PA/SA Marks',        show: true },
  { id: 'ai_tools',       label: 'AI Tools',           show: true },
  { id: 'alerts',         label: 'Alerts',             show: true },
  { id: 'promotion',      label: 'Promotion',          show: isClassTeacher },
  { id: 'portfolio',      label: 'Student Portfolio',  show: true },
];

const SELF_TABS = [
  { id: 'my_mappings',   label: 'My Teaching Assignments', show: true },
  { id: 'insights',      label: 'Class Insights',      show: true },
  { id: 'profile',       label: 'My Profile',         show: true },
  { id: 'self_baseline', label: 'My Baseline',        show: true },
  { id: 'appraisal',     label: 'My Appraisal',       show: true },
  { id: 'observations',  label: 'My Observations',    show: true },
  { id: 'self_ai',       label: 'My AI',              show: true },
  { id: 'memos',         label: 'Memos',              show: true },
  { id: 'calendar',     label: 'Academic Calendar',  show: true },
  { id: 'sow',            label: 'Scheme of Work',     show: true },
];

const SELF_TAB_IDS = new Set(SELF_TABS.map(t => t.id));

const AHM_TOOL_TABS = [
  { id: 'ahm_stage',        label: 'Stage Overview' },
  { id: 'ahm_baseline',     label: 'Baseline Entry' },
  { id: 'ahm_pasa',         label: 'PA/SA Marks' },
  { id: 'ahm_competencies', label: 'Competency Registry' },
  { id: 'ahm_observation',  label: 'Class Observation' },
  { id: 'ahm_substitution', label: 'Substitution' },
  { id: 'ahm_calendar',     label: 'Academic Calendar' },
  { id: 'ahm_sow',          label: 'Scheme of Work' },
  { id: 'ahm_prior_marks',  label: 'Prior Year Marks' },
  { id: 'ahm_goal_tracker', label: 'Goal Tracker' },
];
const AHM_TOOL_TAB_IDS = new Set(AHM_TOOL_TABS.map(t => t.id));

function TeacherLayout({ user, onLogout }: { user: any; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<string>('students');
  const [academicYear, setAcademicYearRaw] = useState(currentAcademicYear);
  const [mappings, setMappings] = useState<any>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Demo evaluations assigned to this teacher by HR/Chairman (feature 9) — shows up
  // as an extra nav item only while something's pending, and disappears again once
  // submitted. Independent of the self-mapping lock below.
  const [pendingDemos, setPendingDemos] = useState<any[]>([]);
  const loadPendingDemos = () => {
    if (!user?.id) return;
    axios.get(`${API}/hr/interviews/demo-assigned/${user.id}`).then(r => setPendingDemos(r.data || [])).catch(() => {});
  };
  useEffect(loadPendingDemos, [user?.id]);
  useEffect(() => { if (activeTab === 'demo_evaluation' && pendingDemos.length === 0) setActiveTab('students'); }, [pendingDemos, activeTab]);

  // Dedicated check, always against the CURRENT academic year regardless of whichever
  // year the dashboard's own year selector is showing — so a teacher can't dodge the
  // "map yourself first" requirement by switching the dashboard to a past year.
  const [currentYearMappings, setCurrentYearMappings] = useState<any>(null);
  const [currentYearChecked, setCurrentYearChecked] = useState(false);
  const fetchCurrentYearMappings = () => {
    if (!user?.id) return;
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${currentAcademicYear()}`)
      .then(r => { setCurrentYearMappings(r.data); setCurrentYearChecked(true); })
      .catch(() => setCurrentYearChecked(true));
  };
  useEffect(fetchCurrentYearMappings, [user?.id]);
  const mustSelfMap = currentYearChecked && !(currentYearMappings?.mappings?.length > 0);
  useEffect(() => { if (mustSelfMap) setActiveTab('my_mappings'); }, [mustSelfMap]);
  // While locked, the dashboard's year selector is frozen on the current year too.
  const setAcademicYear = (y: string) => { if (!mustSelfMap) setAcademicYearRaw(y); };

  useEffect(() => {
    if (!user?.id) return;
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${academicYear}`)
      .then(r => setMappings(r.data))
      .catch(() => {});
  }, [academicYear, user?.id]);

  // Called by the self-mapping screen right after a successful save, so the lock
  // (and the rest of the dashboard, if it's showing the same year) lifts immediately.
  const handleMappingsSaved = () => {
    fetchCurrentYearMappings();
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${academicYear}`)
      .then(r => setMappings(r.data)).catch(() => {});
  };

  const isClassTeacher = !!(mappings?.is_class_teacher);
  const activeGroup: 'class' | 'self' = SELF_TAB_IDS.has(activeTab) ? 'self' : 'class';
  const classTabs = CLASS_TABS(isClassTeacher);

  const navButtonClass = (id: string, activeColor: string) => {
    const locked = mustSelfMap && id !== 'my_mappings';
    return `w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
      activeTab === id
        ? `${activeColor} text-white shadow`
        : locked
          ? 'text-indigo-500 opacity-40 cursor-not-allowed'
          : 'text-indigo-200 hover:bg-indigo-800 hover:text-white'
    }`;
  };
  const goToTab = (id: string) => {
    if (mustSelfMap && id !== 'my_mappings' && id !== 'demo_evaluation') return;
    setActiveTab(id); setSidebarOpen(false);
  };

  const SidebarContent = () => (
    <>
      {mustSelfMap && (
        <div className="mx-2 mt-2 mb-1 px-2.5 py-2 bg-amber-500/20 border border-amber-400/40 rounded-lg">
          <p className="text-amber-200 text-xs font-semibold">Set up your classes first</p>
          <p className="text-amber-200/80 text-[11px] mt-0.5">Save at least one grade/section below to unlock the rest of the portal.</p>
        </div>
      )}
      {pendingDemos.length > 0 && (
        <div className="px-2 pt-2">
          <button onClick={() => goToTab('demo_evaluation')} className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'demo_evaluation' ? 'bg-amber-500 text-white shadow' : 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
          }`}>
            🎥 Demo Evaluation ({pendingDemos.length})
          </button>
        </div>
      )}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        <p className="text-indigo-400 text-xs font-semibold uppercase tracking-wider px-2 pt-1 pb-1.5">
          Class Management
        </p>
        {classTabs.filter(t => t.show).map(t => (
          <button key={t.id} onClick={() => goToTab(t.id)} className={navButtonClass(t.id, 'bg-indigo-600')}>
            {t.label}
          </button>
        ))}
        <p className="text-indigo-400 text-xs font-semibold uppercase tracking-wider px-2 pt-4 pb-1.5">
          Self Management
        </p>
        {SELF_TABS.filter(t => t.show).map(t => (
          <button key={t.id} onClick={() => goToTab(t.id)} className={navButtonClass(t.id, 'bg-purple-600')}>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="border-t border-indigo-700 p-4">
        <div className="flex items-center gap-3 mb-3">
          {user?.photo ? (
            <img src={user.photo} alt="" className="w-8 h-8 rounded-full object-cover border-2 border-indigo-400" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold">
              {user?.name?.[0]?.toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-white text-xs font-semibold truncate">{user?.name}</p>
            <p className="text-indigo-300 text-xs capitalize">{user?.role}</p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 bg-indigo-700 hover:bg-red-600 text-white text-xs py-2 rounded-lg transition-all font-medium"
        >
          <span>🚪</span> Sign Out
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-gray-100">

      {/* ── DESKTOP SIDEBAR ── */}
      <div className="hidden md:flex w-64 bg-indigo-900 flex-col flex-shrink-0">
        <div className="px-4 py-5 border-b border-indigo-700">
          <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
          <p className="text-indigo-300 text-xs mt-0.5">Teacher Portal</p>
        </div>
        <SidebarContent />
      </div>

      {/* ── MOBILE OVERLAY ── */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── MOBILE DRAWER ── */}
      <div className={`fixed top-0 left-0 h-full w-72 bg-indigo-900 z-50 flex flex-col transform transition-transform duration-300 md:hidden ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-4 py-4 border-b border-indigo-700 flex items-center justify-between">
          <div>
            <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
            <p className="text-indigo-300 text-xs mt-0.5">Teacher Portal</p>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="text-indigo-300 hover:text-white text-xl p-1">✕</button>
        </div>
        <SidebarContent />
      </div>

      {/* ── MAIN CONTENT ── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Mobile top bar */}
        <div className="md:hidden flex items-center justify-between bg-indigo-900 px-4 py-3 flex-shrink-0">
          <button onClick={() => setSidebarOpen(true)} className="text-white p-1">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="text-center">
            <p className="text-white text-xs font-bold">{getSchoolName()}</p>
            <p className="text-indigo-300 text-xs">Teacher Portal</p>
          </div>
          <button onClick={onLogout} className="text-indigo-300 hover:text-red-400 text-xs p-1">
            🚪
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {activeTab === 'demo_evaluation' ? (
            <DemoEvaluationPage assignments={pendingDemos} onSubmitted={loadPendingDemos} />
          ) : (
            <TeacherDashboardPage
              user={user}
              mappings={mappings}
              activeTab={activeTab}
              activeGroup={activeGroup}
              academicYear={academicYear}
              setAcademicYear={setAcademicYear}
              lockYearSelector={mustSelfMap}
              onMappingsSaved={handleMappingsSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function AHMLayout({ user, onLogout }: { user: any; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<string>('ahm_stage');
  const [academicYear, setAcademicYearRaw] = useState(currentAcademicYear);
  const [mappings, setMappings] = useState<any>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Same dedicated, always-current-year check as TeacherLayout — see comment there.
  const [currentYearMappings, setCurrentYearMappings] = useState<any>(null);
  const [currentYearChecked, setCurrentYearChecked] = useState(false);
  const fetchCurrentYearMappings = () => {
    if (!user?.id) return;
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${currentAcademicYear()}`)
      .then(r => { setCurrentYearMappings(r.data); setCurrentYearChecked(true); })
      .catch(() => setCurrentYearChecked(true));
  };
  useEffect(fetchCurrentYearMappings, [user?.id]);
  const mustSelfMap = currentYearChecked && !(currentYearMappings?.mappings?.length > 0);
  useEffect(() => { if (mustSelfMap) setActiveTab('my_mappings'); }, [mustSelfMap]);
  const setAcademicYear = (y: string) => { if (!mustSelfMap) setAcademicYearRaw(y); };

  useEffect(() => {
    if (!user?.id) return;
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${academicYear}`)
      .then(r => setMappings(r.data))
      .catch(() => {});
  }, [academicYear, user?.id]);

  const handleMappingsSaved = () => {
    fetchCurrentYearMappings();
    axios.get(`${API}/mappings/teacher/${user.id}/dashboard?academic_year=${academicYear}`)
      .then(r => setMappings(r.data)).catch(() => {});
  };

  const isClassTeacher = !!(mappings?.is_class_teacher);
  const AHM_SELF_TABS = SELF_TABS.filter(t => t.id !== 'appraisal');
  const AHM_SELF_TAB_IDS = new Set(AHM_SELF_TABS.map(t => t.id));
  const activeGroup: 'class' | 'self' = AHM_SELF_TAB_IDS.has(activeTab) ? 'self' : 'class';
  const classTabs = CLASS_TABS(isClassTeacher);
  const stageInfo = mappings ? deriveAHMStage(mappings) : null;
  const allowedGrades = stageInfo?.grades;

  const renderContent = () => {
    if (mustSelfMap) {
      return (
        <TeacherDashboardPage
          user={user}
          mappings={mappings}
          activeTab="my_mappings"
          activeGroup="self"
          academicYear={academicYear}
          setAcademicYear={setAcademicYear}
          lockYearSelector={mustSelfMap}
          onMappingsSaved={handleMappingsSaved}
        />
      );
    }
    if (activeTab === 'ahm_stage')        return <AHMStageOverviewPage user={user} mappings={mappings} academicYear={academicYear} />;
    if (activeTab === 'ahm_baseline')     return <BaselinePage allowedGrades={allowedGrades} />;
    if (activeTab === 'ahm_pasa')         return <PASAPage allowedGrades={allowedGrades} />;
    if (activeTab === 'ahm_competencies') return <CompetencyManagementPage />;
    if (activeTab === 'ahm_observation')  return <ClassObservationPage allowedGrades={allowedGrades} />;
    if (activeTab === 'ahm_substitution') return <SubstitutionPage />;
    if (activeTab === 'ahm_calendar')     return <AcademicCalendarPage />;
    if (activeTab === 'ahm_sow')           return <SOWPage user={user} allowedGrades={allowedGrades} />;
    if (activeTab === 'ahm_prior_marks') return <PriorMarksUploadPage allowedGrades={allowedGrades} />;
    if (activeTab === 'ahm_goal_tracker') return (
      <GoalTrackerPage
        restrictToGrades={stageInfo?.grades}
        title={stageInfo ? `Goal Tracker — ${stageInfo.stage} Stage` : "Goal Tracker"}
        subtitle={stageInfo ? undefined : "Map your own classes first (My Teaching Assignments) so your stage can be identified"}
      />
    );
    return (
      <TeacherDashboardPage
        user={user}
        mappings={mappings}
        activeTab={activeTab}
        activeGroup={activeGroup}
        academicYear={academicYear}
        setAcademicYear={setAcademicYear}
        lockYearSelector={mustSelfMap}
        onMappingsSaved={handleMappingsSaved}
      />
    );
  };

  const navButtonClass = (id: string, activeColor: string) => {
    const locked = mustSelfMap && id !== 'my_mappings';
    return `w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
      activeTab === id
        ? `${activeColor} text-white shadow`
        : locked
          ? 'text-indigo-500 opacity-40 cursor-not-allowed'
          : 'text-indigo-200 hover:bg-indigo-800 hover:text-white'
    }`;
  };
  const goToTab = (id: string) => {
    if (mustSelfMap && id !== 'my_mappings') return;
    setActiveTab(id); setSidebarOpen(false);
  };

  const SidebarContent = () => (
    <>
      {mustSelfMap && (
        <div className="mx-2 mt-2 mb-1 px-2.5 py-2 bg-amber-500/20 border border-amber-400/40 rounded-lg">
          <p className="text-amber-200 text-xs font-semibold">Set up your classes first</p>
          <p className="text-amber-200/80 text-[11px] mt-0.5">Save at least one grade/section below to unlock the rest of the portal.</p>
        </div>
      )}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        <p className="text-indigo-400 text-xs font-semibold uppercase tracking-wider px-2 pt-1 pb-1.5">
          Class Management
        </p>
        {classTabs.filter(t => t.show).map(t => (
          <button key={t.id} onClick={() => goToTab(t.id)} className={navButtonClass(t.id, 'bg-indigo-600')}>
            {t.label}
          </button>
        ))}
        <p className="text-indigo-400 text-xs font-semibold uppercase tracking-wider px-2 pt-4 pb-1.5">
          Self Management
        </p>
        {AHM_SELF_TABS.filter(t => t.show).map(t => (
          <button key={t.id} onClick={() => goToTab(t.id)} className={navButtonClass(t.id, 'bg-purple-600')}>
            {t.label}
          </button>
        ))}
        <p className="text-indigo-400 text-xs font-semibold uppercase tracking-wider px-2 pt-4 pb-1.5">
          AHM Tools
        </p>
        {AHM_TOOL_TABS.map(t => {
          const locked = mustSelfMap;
          return (
            <button
              key={t.id}
              onClick={() => { if (!locked) { setActiveTab(t.id); setSidebarOpen(false); } }}
              className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                AHM_TOOL_TAB_IDS.has(activeTab) && activeTab === t.id
                  ? 'bg-teal-600 text-white shadow'
                  : locked
                    ? 'text-indigo-500 opacity-40 cursor-not-allowed'
                    : 'text-indigo-200 hover:bg-indigo-800 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>
      <div className="border-t border-indigo-700 p-4">
        <div className="flex items-center gap-3 mb-3">
          {user?.photo ? (
            <img src={user.photo} alt="" className="w-8 h-8 rounded-full object-cover border-2 border-indigo-400" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold">
              {user?.name?.[0]?.toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-white text-xs font-semibold truncate">{user?.name}</p>
            <p className="text-indigo-300 text-xs capitalize">{user?.role}</p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 bg-indigo-700 hover:bg-red-600 text-white text-xs py-2 rounded-lg transition-all font-medium"
        >
          <span>🚪</span> Sign Out
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-gray-100">
      <div className="hidden md:flex w-64 bg-indigo-900 flex-col flex-shrink-0">
        <div className="px-4 py-5 border-b border-indigo-700">
          <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
          <p className="text-indigo-300 text-xs mt-0.5">AHM Portal</p>
        </div>
        <SidebarContent />
      </div>

      {sidebarOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-40 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <div className={`fixed top-0 left-0 h-full w-72 bg-indigo-900 z-50 flex flex-col transform transition-transform duration-300 md:hidden ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-4 py-4 border-b border-indigo-700 flex items-center justify-between">
          <div>
            <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
            <p className="text-indigo-300 text-xs mt-0.5">AHM Portal</p>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="text-indigo-300 hover:text-white text-xl p-1">✕</button>
        </div>
        <SidebarContent />
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="md:hidden flex items-center justify-between bg-indigo-900 px-4 py-3 flex-shrink-0">
          <button onClick={() => setSidebarOpen(true)} className="text-white p-1">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="text-center">
            <p className="text-white text-xs font-bold">{getSchoolName()}</p>
            <p className="text-indigo-300 text-xs">AHM Portal</p>
          </div>
          <button onClick={onLogout} className="text-indigo-300 hover:text-red-400 text-xs p-1">🚪</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {renderContent()}
        </div>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<any>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem("cbas_user");
    if (!stored) { setChecking(false); return; }
    let parsed: any = null;
    try { parsed = JSON.parse(stored); } catch { localStorage.removeItem("cbas_user"); setChecking(false); return; }
    setUser(parsed);

    // Refresh from DB so section re-assignments are immediately visible without re-login
    if (parsed?.email && parsed.role !== 'principal') {
      axios.get(`${API}/users/me?email=${encodeURIComponent(parsed.email)}`)
        .then(res => {
          const fresh = res.data;
          const merged = { ...parsed, ...fresh };
          localStorage.setItem("cbas_user", JSON.stringify(merged));
          setUser(merged);
        })
        .catch(() => { /* silently keep cached version on network error */ })
        .finally(() => setChecking(false));
    } else {
      setChecking(false);
    }
  }, []);

  const handleLogin = (userData: any) => {
    setUser(userData);
  };

  const handleLogout = () => {
    const stored = localStorage.getItem("cbas_user");
    if (stored) {
      try {
        const u = JSON.parse(stored);
        axios.post(`${API}/users/logout`, { user_name: u.name, user_id: u.id, user_role: u.role }).catch(() => {});
      } catch {}
    }
    localStorage.removeItem("cbas_user");
    setUser(null);
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-indigo-900 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-white border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  // A newly-selected candidate: locked to induction videos only until HR marks
  // them hired (is_inducting flips false), regardless of their eventual role.
  if (user.is_inducting) {
    return <InductionPage user={user} onLogout={handleLogout} />;
  }

  // Teachers get their own dedicated dashboard with sidebar navigation
  if (user.role === "teacher") {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/*" element={<TeacherLayout user={user} onLogout={handleLogout} />} />
        </Routes>
      </BrowserRouter>
    );
  }

  // AHM: dual role — teacher tabs + AHM admin tools; no appraisal
  if (user.role === "ahm") {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/*" element={<AHMLayout user={user} onLogout={handleLogout} />} />
        </Routes>
      </BrowserRouter>
    );
  }

  // HR: a dedicated login that lands straight in the shared HR module (hiring for
  // both campuses from here) — no sidebar, no access to anything else.
  if (user.role === "hr") {
    return (
      <div className="min-h-screen bg-gray-100">
        <div className="sticky top-0 z-40 bg-indigo-900 px-4 py-3 flex items-center justify-between shadow">
          <div>
            <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
            <p className="text-indigo-300 text-xs">HR</p>
          </div>
          <button onClick={handleLogout} className="text-indigo-200 hover:text-white text-xs px-3 py-1.5 border border-indigo-600 rounded-lg hover:bg-indigo-800">
            🚪 Sign Out
          </button>
        </div>
        <HRPage />
      </div>
    );
  }

  // Uniform module: 4 dedicated logins, each landing straight on their own narrow
  // counter screen — no sidebar, no access to anything else (same pattern as HR).
  const UNIFORM_ROLE_PAGES: Record<string, { label: string; Page: React.ComponentType<any> }> = {
    uniform_distribution: { label: "Books & Uniform Distribution", Page: UniformDistributionPage },
    uniform_additional: { label: "Additional Uniform", Page: UniformAdditionalPage },
    uniform_exchange: { label: "Uniform Exchange", Page: UniformExchangePage },
    uniform_stock: { label: "Uniform Stock Manager", Page: UniformStockPage },
  };
  if (UNIFORM_ROLE_PAGES[user.role]) {
    const { label, Page } = UNIFORM_ROLE_PAGES[user.role];
    return (
      <div className="min-h-screen bg-gray-100">
        <div className="sticky top-0 z-40 bg-indigo-900 px-4 py-3 flex items-center justify-between shadow">
          <div>
            <h1 className="text-white text-sm font-bold leading-tight">{getSchoolName()}</h1>
            <p className="text-indigo-300 text-xs">{label}</p>
          </div>
          <button onClick={handleLogout} className="text-indigo-200 hover:text-white text-xs px-3 py-1.5 border border-indigo-600 rounded-lg hover:bg-indigo-800">
            🚪 Sign Out
          </button>
        </div>
        <Page user={user} />
      </div>
    );
  }

  // Office: user management, student management, calendar with full create/edit access
  if (user.role === "office") {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<MainLayout user={user} onLogout={handleLogout} officeOnly />}>
            <Route index element={<Navigate to="/users" replace />} />
            <Route path="users" element={<UserManagementPage />} />
            <Route path="students" element={<StudentManagementPage />} />
            <Route path="calendar" element={<AcademicCalendarPage />} />
            <Route path="*" element={<Navigate to="/users" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    );
  }

  // Principal / Admin get the full admin app
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MainLayout user={user} onLogout={handleLogout} />}>
          <Route index element={<Navigate to="/super-dashboard" replace />} />
          <Route path="super-dashboard" element={<SuperDashboardPage />} />
          <Route path="users" element={<UserManagementPage />} />
          <Route path="students" element={<StudentManagementPage />} />
          <Route path="appraisal" element={<AppraisalPage />} />
          <Route path="baseline" element={<BaselinePage />} />
          <Route path="competencies" element={<CompetencyManagementPage />} />
          <Route path="pasa" element={<PASAPage />} />
          <Route path="observation" element={<ClassObservationPage />} />
          <Route path="memos" element={<MemosPage />} />
          <Route path="audit-log" element={<AuditLogPage />} />
          <Route path="substitution" element={<SubstitutionPage />} />
          <Route path="calendar" element={<AcademicCalendarPage />} />
          <Route path="sow" element={<SOWPage user={user} />} />
          <Route path="prior-marks" element={<PriorMarksUploadPage />} />
          <Route path="goal-tracker" element={<GoalTrackerPage />} />
          <Route path="hr" element={<HRPage />} />
          <Route path="*" element={<Navigate to="/super-dashboard" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;

