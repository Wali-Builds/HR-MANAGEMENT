import { CalendarDays, ClipboardList, House, LogOut, UserRound } from "lucide-react";
import { NavLink, Navigate, Outlet, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { normalizeApiError } from "../../api/api-error";
import { useAuthStore } from "../../app/store/auth.store";
import { logoutRequest } from "../auth/api/auth.api";
import { usePermissions } from "../../hooks/usePermissions";
import "./employee-pwa.css";

const tabs = [
  { to: "/my-work", label: "Home", icon: House, end: true },
  { to: "/my-work/attendance", label: "Attendance", icon: CalendarDays },
  { to: "/my-work/leave", label: "Leave", icon: ClipboardList },
  { to: "/my-work/profile", label: "Profile", icon: UserRound },
];

export function EmployeePwaLayout() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const clearSession = useAuthStore((state) => state.clearSession);
  const { hasPermission } = usePermissions();

  // This app is only for signed-in users linked to an employee self-service record.
  if (!user?.employeeId || !hasPermission("employee.view_self") || user.isPlatformAdmin) {
    return <Navigate to="/unauthorized" replace />;
  }

  async function logout() {
    try {
      await logoutRequest();
    } catch (error) {
      toast.error(normalizeApiError(error).message);
    } finally {
      clearSession();
      navigate("/login", { replace: true });
    }
  }

  return (
    <div className="employee-pwa-shell">
      <header className="employee-pwa-header">
        <div className="employee-pwa-brand-mark" aria-hidden="true">HR</div>
        <div className="employee-pwa-brand-copy">
          <span>Employee space</span>
          <strong>{user.username}</strong>
        </div>
        <button className="employee-pwa-logout" type="button" onClick={() => void logout()} aria-label="Log out" title="Log out">
          <LogOut size={18} />
        </button>
      </header>
      <main className="employee-pwa-content"><Outlet /></main>
      <nav className="employee-pwa-nav" aria-label="Employee app">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `employee-pwa-nav-link${isActive ? " is-active" : ""}`}>
            <Icon size={20} strokeWidth={2} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function EmployeePwaHomePage() {
  const user = useAuthStore((state) => state.user);
  return (
    <section className="employee-pwa-home">
      <p className="employee-pwa-eyebrow">Your workday</p>
      <h1>Hello{user?.username ? `, ${user.username.split(" ")[0]}` : ""}</h1>
      <p className="employee-pwa-intro">Attendance and leave, together in one place.</p>
      <div className="employee-pwa-home-cards">
        <NavLink to="/my-work/attendance" className="employee-pwa-home-card employee-pwa-home-card--attendance">
          <span className="employee-pwa-card-icon"><CalendarDays size={22} /></span>
          <span><strong>Attendance</strong><small>Check in, check out, and view your records</small></span>
          <span className="employee-pwa-card-arrow" aria-hidden="true">›</span>
        </NavLink>
        <NavLink to="/my-work/leave" className="employee-pwa-home-card">
          <span className="employee-pwa-card-icon"><ClipboardList size={22} /></span>
          <span><strong>Leave requests</strong><small>Request time off and follow its status</small></span>
          <span className="employee-pwa-card-arrow" aria-hidden="true">›</span>
        </NavLink>
      </div>
    </section>
  );
}
