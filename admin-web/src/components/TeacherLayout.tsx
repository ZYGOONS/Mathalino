import {
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  useLocation,
  useNavigate,
} from "react-router";

import {
  signOut,
} from "firebase/auth";

import {
  auth,
} from "../firebase/firebase";

import mathalinoLogo from "../assets/mathalino-logo.png";

import {
  useRfidAutoStart,
} from "../hooks/useRfidAutoStart";

import {
  useAnswerSubmissionProcessing,
} from "../hooks/useAnswerSubmissionProcessing";

import {
  useResultSynchronization,
} from "../hooks/useResultSynchronization";

import "./TeacherLayout.css";

interface TeacherLayoutProps {
  children: ReactNode;
}

interface NavigationItem {
  label: string;
  path: string;
}

const NAVIGATION_ITEMS: NavigationItem[] = [
  {
    label: "Dashboard",
    path: "/teacher-dashboard",
  },
  {
    label: "My Learners",
    path: "/teacher/learners",
  },
  {
    label: "Assign Activity",
    path: "/teacher/assign-activity",
  },
  {
    label: "Activities",
    path: "/teacher/activities",
  },
  {
    label: "Guardian Requests",
    path: "/teacher/guardian-requests",
  },
  {
    label: "Smart Boards",
    path: "/teacher/boards",
  },
  {
    label: "Live Sessions",
    path: "/teacher/live-sessions",
  },
  {
    label: "Account",
    path: "/teacher/account",
  },
];

const logoutBackdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 2000,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "20px",
  background: "rgba(16, 45, 60, 0.38)",
  backdropFilter: "blur(3px)",
  WebkitBackdropFilter: "blur(3px)",
};

const logoutModalStyle: CSSProperties = {
  width: "100%",
  maxWidth: "420px",
  boxSizing: "border-box",
  padding: "30px 28px 26px",
  border: "1px solid #d4e0dd",
  borderRadius: "20px",
  background: "#ffffff",
  boxShadow: "0 22px 65px rgba(15, 23, 42, 0.18)",
  textAlign: "center",
};

const logoutIconWrapStyle: CSSProperties = {
  width: "52px",
  height: "52px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  margin: "0 auto 18px",
  borderRadius: "50%",
  background: "#e4f4f0",
  color: "#007d72",
};

const logoutTitleStyle: CSSProperties = {
  margin: 0,
  color: "#153844",
  fontSize: "22px",
  fontWeight: 750,
  lineHeight: 1.25,
};

const logoutDescriptionStyle: CSSProperties = {
  margin: "10px auto 0",
  color: "#677b81",
  fontSize: "13px",
  lineHeight: 1.6,
};

const logoutActionsStyle: CSSProperties = {
  display: "flex",
  justifyContent: "center",
  gap: "10px",
  marginTop: "25px",
};

const logoutCancelStyle: CSSProperties = {
  minWidth: "105px",
  minHeight: "40px",
  padding: "0 19px",
  border: "1px solid #cbd9d6",
  borderRadius: "21px",
  background: "#ffffff",
  color: "#53666b",
  font: "inherit",
  fontSize: "12px",
  fontWeight: 700,
  cursor: "pointer",
};

const logoutConfirmStyle: CSSProperties = {
  minWidth: "105px",
  minHeight: "40px",
  padding: "0 19px",
  border: "1px solid #007d72",
  borderRadius: "21px",
  background: "#007d72",
  color: "#ffffff",
  font: "inherit",
  fontSize: "12px",
  fontWeight: 700,
  cursor: "pointer",
};

function LogoutIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="23"
      height="23"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

function TeacherLayout({
  children,
}: TeacherLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const [
    logoutDialogOpen,
    setLogoutDialogOpen,
  ] = useState(false);

  const [
    loggingOut,
    setLoggingOut,
  ] = useState(false);

  useRfidAutoStart();
  useAnswerSubmissionProcessing();
  useResultSynchronization();

  const handleLogout =
    async () => {
      if (loggingOut) {
        return;
      }

      try {
        setLoggingOut(true);

        await signOut(auth);

        navigate("/", {
          replace: true,
        });
      } catch (logoutError) {
        console.error(
          "Teacher logout failed:",
          logoutError
        );

        setLoggingOut(false);
        setLogoutDialogOpen(false);
      }
    };

  return (
    <div className="teacher-layout-page">
      <div className="teacher-layout-container">
        <aside className="teacher-layout-sidebar">
          <div>
            <button
              type="button"
              className="teacher-layout-brand"
              onClick={() =>
                navigate("/teacher-dashboard")
              }
            >
              <img
                src={mathalinoLogo}
                alt=""
                className="teacher-layout-logo"
              />

              <div className="teacher-layout-brand-text">
                <h1>Mathalino</h1>
                <p>LEARN BY DOING</p>
              </div>
            </button>

            <nav className="teacher-layout-nav">
              {NAVIGATION_ITEMS.map((item) => {
                const active =
                  location.pathname === item.path;

                return (
                  <button
                    key={item.path}
                    type="button"
                    className={
                      active
                        ? "teacher-layout-nav-item active"
                        : "teacher-layout-nav-item"
                    }
                    onClick={() =>
                      navigate(item.path)
                    }
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <button
            type="button"
            className="teacher-layout-logout"
            disabled={loggingOut}
            onClick={() =>
              setLogoutDialogOpen(true)
            }
          >
            Log out
          </button>
        </aside>

        <main className="teacher-layout-content">
          {children}
        </main>
      </div>

      {logoutDialogOpen && (
        <div
          style={logoutBackdropStyle}
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target ===
                event.currentTarget &&
              !loggingOut
            ) {
              setLogoutDialogOpen(false);
            }
          }}
        >
          <div
            style={logoutModalStyle}
            role="dialog"
            aria-modal="true"
            aria-labelledby="teacher-logout-title"
            aria-describedby="teacher-logout-description"
          >
            <div style={logoutIconWrapStyle}>
              <LogoutIcon />
            </div>

            <h3
              id="teacher-logout-title"
              style={logoutTitleStyle}
            >
              Log out?
            </h3>

            <p
              id="teacher-logout-description"
              style={logoutDescriptionStyle}
            >
              Are you sure you want to log out?
            </p>

            <div style={logoutActionsStyle}>
              <button
                type="button"
                style={{
                  ...logoutCancelStyle,
                  opacity: loggingOut ? 0.55 : 1,
                  cursor: loggingOut
                    ? "not-allowed"
                    : "pointer",
                }}
                disabled={loggingOut}
                onClick={() =>
                  setLogoutDialogOpen(false)
                }
              >
                Cancel
              </button>

              <button
                type="button"
                style={{
                  ...logoutConfirmStyle,
                  opacity: loggingOut ? 0.7 : 1,
                  cursor: loggingOut
                    ? "not-allowed"
                    : "pointer",
                }}
                disabled={loggingOut}
                onClick={() => {
                  void handleLogout();
                }}
              >
                {loggingOut
                  ? "Logging out..."
                  : "Log out"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default TeacherLayout;