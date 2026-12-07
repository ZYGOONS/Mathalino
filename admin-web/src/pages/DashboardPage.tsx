import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";

import {
  useNavigate,
} from "react-router";

import {
  onAuthStateChanged,
  signOut,
} from "firebase/auth";

import {
  collection,
  doc,
  onSnapshot,
  type DocumentData,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import mathalinoLogo from "../assets/mathalino-logo.png";

import "./DashboardPage.css";

type AccountRole =
  | "teacher"
  | "guardian"
  | "learner";

interface AccountRecord {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  status: string;
  createdAt: unknown;
}

function getAccountName(
  data: DocumentData,
  fallback = "Mathalino User"
): string {
  if (
    typeof data.fullName === "string" &&
    data.fullName.trim()
  ) {
    return data.fullName.trim();
  }

  if (
    typeof data.displayName === "string" &&
    data.displayName.trim()
  ) {
    return data.displayName.trim();
  }

  if (
    typeof data.name === "string" &&
    data.name.trim()
  ) {
    return data.name.trim();
  }

  const composedName = [
    data.firstName,
    data.middleInitial,
    data.lastName,
    data.suffix,
  ]
    .filter(
      (value) =>
        typeof value === "string" &&
        value.trim()
    )
    .map((value) =>
      String(value).trim()
    )
    .join(" ");

  return composedName || fallback;
}

function normalizeStatus(
  value: unknown
): string {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return "active";
  }

  return value.trim().toLowerCase();
}

function timestampMillis(
  value: unknown
): number {
  if (!value) {
    return 0;
  }

  const timestamp = value as Timestamp;

  if (
    typeof timestamp?.toMillis ===
    "function"
  ) {
    return timestamp.toMillis();
  }

  if (
    typeof timestamp?.toDate === "function"
  ) {
    return timestamp.toDate().getTime();
  }

  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    const parsed = new Date(value).getTime();

    return Number.isNaN(parsed)
      ? 0
      : parsed;
  }

  return 0;
}

function formatDate(
  value: unknown
): string {
  if (!value) {
    return "—";
  }

  const timestamp = value as Timestamp;

  let date: Date | null = null;

  if (
    typeof timestamp?.toDate === "function"
  ) {
    date = timestamp.toDate();
  } else if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    const parsed = new Date(value);

    if (
      !Number.isNaN(parsed.getTime())
    ) {
      date = parsed;
    }
  }

  if (!date) {
    return "—";
  }

  return date.toLocaleDateString(
    "en-US",
    {
      month: "short",
      day: "numeric",
      year: "numeric",
    }
  );
}

function roleLabel(
  role: AccountRole
): string {
  if (role === "teacher") {
    return "Teacher";
  }

  if (role === "guardian") {
    return "Guardian";
  }

  return "Learner";
}

function DashboardIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="3"
        width="7"
        height="7"
        rx="1.5"
      />
      <rect
        x="14"
        y="3"
        width="7"
        height="7"
        rx="1.5"
      />
      <rect
        x="3"
        y="14"
        width="7"
        height="7"
        rx="1.5"
      />
      <rect
        x="14"
        y="14"
        width="7"
        height="7"
        rx="1.5"
      />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle
        cx="9"
        cy="7"
        r="4"
      />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function SchoolIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 21h18" />
      <path d="M5 21V8l7-4 7 4v13" />
      <path d="M9 21v-5h6v5" />
      <path d="M8 11h.01" />
      <path d="M12 11h.01" />
      <path d="M16 11h.01" />
    </svg>
  );
}

function TeacherIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 5h18" />
      <path d="M5 5v12h14V5" />
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M8 10h3" />
      <path d="M8 13h7" />
    </svg>
  );
}

function GuardianIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3 4.5 6v5.5c0 4.8 3.1 8 7.5 9.5 4.4-1.5 7.5-4.7 7.5-9.5V6L12 3Z" />
      <circle
        cx="12"
        cy="10"
        r="2.2"
      />
      <path d="M8.7 16c.7-1.5 1.8-2.3 3.3-2.3s2.6.8 3.3 2.3" />
    </svg>
  );
}

function LearnerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3 10 9-5 9 5-9 5-9-5Z" />
      <path d="M7 12.2V17c2.7 2.1 7.3 2.1 10 0v-4.8" />
      <path d="M21 10v6" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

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

function EyeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
      <circle
        cx="12"
        cy="12"
        r="2.5"
      />
    </svg>
  );
}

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

function DashboardPage() {
  const navigate = useNavigate();

  const [
    adminName,
    setAdminName,
  ] = useState("Administrator");

  const [
    userAccounts,
    setUserAccounts,
  ] = useState<AccountRecord[]>([]);

  const [
    learnerAccounts,
    setLearnerAccounts,
  ] = useState<AccountRecord[]>([]);

  const [
    usersLoaded,
    setUsersLoaded,
  ] = useState(false);

  const [
    learnersLoaded,
    setLearnersLoaded,
  ] = useState(false);

  const [
    applicationsLoaded,
    setApplicationsLoaded,
  ] = useState(false);

  const [
    pendingTeacherCount,
    setPendingTeacherCount,
  ] = useState(0);

  const [
    error,
    setError,
  ] = useState("");

  const [
    logoutDialogOpen,
    setLogoutDialogOpen,
  ] = useState(false);

  const [
    loggingOut,
    setLoggingOut,
  ] = useState(false);

  useEffect(() => {
    let unsubscribeAdmin:
      | (() => void)
      | null = null;

    let unsubscribeUsers:
      | (() => void)
      | null = null;

    let unsubscribeLearners:
      | (() => void)
      | null = null;

    let unsubscribeApplications:
      | (() => void)
      | null = null;

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,
        (user) => {
          if (unsubscribeAdmin) {
            unsubscribeAdmin();
            unsubscribeAdmin = null;
          }

          if (unsubscribeUsers) {
            unsubscribeUsers();
            unsubscribeUsers = null;
          }

          if (unsubscribeLearners) {
            unsubscribeLearners();
            unsubscribeLearners = null;
          }

          if (unsubscribeApplications) {
            unsubscribeApplications();
            unsubscribeApplications = null;
          }

          if (!user) {
            navigate("/", {
              replace: true,
            });

            return;
          }

          unsubscribeAdmin = onSnapshot(
            doc(db, "users", user.uid),
            (snapshot) => {
              if (!snapshot.exists()) {
                return;
              }

              const data =
                snapshot.data();

              const role = String(
                data.role ?? ""
              )
                .trim()
                .toLowerCase();

              if (role !== "admin") {
                navigate("/", {
                  replace: true,
                });

                return;
              }

              setAdminName(
                getAccountName(
                  data,
                  "Administrator"
                )
              );
            },
            (profileError) => {
              console.error(
                "Unable to load administrator profile:",
                profileError
              );
            }
          );

          unsubscribeUsers = onSnapshot(
            collection(db, "users"),
            (snapshot) => {
              const accounts: AccountRecord[] =
                [];

              snapshot.docs.forEach(
                (document) => {
                  const data =
                    document.data();

                  const role = String(
                    data.role ?? ""
                  )
                    .trim()
                    .toLowerCase();

                  if (
                    role !== "teacher" &&
                    role !== "guardian"
                  ) {
                    return;
                  }

                  accounts.push({
                    id: document.id,
                    name:
                      getAccountName(data),
                    email:
                      typeof data.email ===
                      "string"
                        ? data.email
                        : "",
                    role:
                      role as AccountRole,
                    status:
                      normalizeStatus(
                        data.status
                      ),
                    createdAt:
                      data.createdAt ??
                      null,
                  });
                }
              );

              setUserAccounts(accounts);
              setUsersLoaded(true);
              setError("");
            },
            (snapshotError) => {
              console.error(
                "Unable to load Mathalino users:",
                snapshotError
              );

              setUsersLoaded(true);

              setError(
                "Some account information could not be loaded."
              );
            }
          );

          unsubscribeApplications =
            onSnapshot(
              collection(
                db,
                "teacherApplications"
              ),
              (snapshot) => {
                const pendingCount =
                  snapshot.docs.filter(
                    (document) =>
                      normalizeStatus(
                        document.data().status
                      ) ===
                      "pending"
                  ).length;

                setPendingTeacherCount(
                  pendingCount
                );
                setApplicationsLoaded(
                  true
                );
              },
              (snapshotError) => {
                console.error(
                  "Unable to load teacher applications:",
                  snapshotError
                );

                setApplicationsLoaded(
                  true
                );

                setError(
                  "Some teacher application information could not be loaded."
                );
              }
            );

          unsubscribeLearners =
            onSnapshot(
              collection(
                db,
                "learners"
              ),
              (snapshot) => {
                const learners: AccountRecord[] =
                  snapshot.docs.map(
                    (document) => {
                      const data =
                        document.data();

                      return {
                        id: document.id,
                        name:
                          getAccountName(
                            data,
                            "Learner"
                          ),
                        email:
                          typeof data.email ===
                          "string"
                            ? data.email
                            : "",
                        role: "learner",
                        status:
                          normalizeStatus(
                            data.status
                          ),
                        createdAt:
                          data.createdAt ??
                          null,
                      };
                    }
                  );

                setLearnerAccounts(
                  learners
                );

                setLearnersLoaded(true);
              },
              (snapshotError) => {
                console.error(
                  "Unable to load Mathalino learners:",
                  snapshotError
                );

                setLearnersLoaded(true);

                setError(
                  "Some account information could not be loaded."
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      if (unsubscribeAdmin) {
        unsubscribeAdmin();
      }

      if (unsubscribeUsers) {
        unsubscribeUsers();
      }

      if (unsubscribeLearners) {
        unsubscribeLearners();
      }

      if (unsubscribeApplications) {
        unsubscribeApplications();
      }
    };
  }, [navigate]);

  const teacherCount = useMemo(
    () =>
      userAccounts.filter(
        (account) =>
          account.role === "teacher"
      ).length,
    [userAccounts]
  );

  const guardianCount = useMemo(
    () =>
      userAccounts.filter(
        (account) =>
          account.role === "guardian"
      ).length,
    [userAccounts]
  );


  const learnerCount =
    learnerAccounts.length;

  const totalAccounts =
    teacherCount +
    guardianCount +
    learnerCount;

  const recentAccounts = useMemo(
    () =>
      [
        ...userAccounts,
        ...learnerAccounts,
      ]
        .sort(
          (
            first,
            second
          ) =>
            timestampMillis(
              second.createdAt
            ) -
            timestampMillis(
              first.createdAt
            )
        )
        .slice(0, 5),
    [
      userAccounts,
      learnerAccounts,
    ]
  );

  const loading =
    !usersLoaded ||
    !learnersLoaded ||
    !applicationsLoaded;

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
          "Administrator logout failed:",
          logoutError
        );

        setLoggingOut(false);
        setLogoutDialogOpen(false);
      }
    };

  return (
    <div className="admin-dashboard-page">
      <div className="admin-dashboard-layout">
        <aside className="admin-dashboard-sidebar">
          <div>
            <div className="admin-dashboard-brand">
              <img
                src={mathalinoLogo}
                alt="Mathalino Logo"
                className="admin-dashboard-logo"
              />

              <div>
                <h1>Mathalino</h1>
                <p>LEARN BY DOING</p>
              </div>
            </div>

            <nav className="admin-dashboard-nav">
              <button
                type="button"
                className="admin-dashboard-nav-item active"
                onClick={() =>
                  navigate("/dashboard")
                }
              >
                <span className="admin-dashboard-nav-icon">
                  <DashboardIcon />
                </span>

                <span>Dashboard</span>
              </button>

              <button
                type="button"
                className="admin-dashboard-nav-item"
                onClick={() =>
                  navigate("/users")
                }
              >
                <span className="admin-dashboard-nav-icon">
                  <UsersIcon />
                </span>

                <span>
                  User Accounts
                </span>
              </button>

              <button
                type="button"
                className="admin-dashboard-nav-item"
                onClick={() =>
                  navigate(
                    "/users?tab=teachers"
                  )
                }
              >
                <span className="admin-dashboard-nav-icon">
                  <TeacherIcon />
                </span>

                <span>
                  Teacher Approvals
                </span>

                <span className="admin-dashboard-nav-badge">
                  {loading
                    ? "—"
                    : pendingTeacherCount}
                </span>
              </button>

              <button
                type="button"
                className="admin-dashboard-nav-item"
                onClick={() =>
                  navigate("/schools")
                }
              >
                <span className="admin-dashboard-nav-icon">
                  <SchoolIcon />
                </span>

                <span>
                  Schools
                </span>
              </button>
            </nav>
          </div>

          <div className="admin-dashboard-sidebar-bottom">
            <div className="admin-dashboard-access-note">
              <div className="admin-dashboard-access-icon">
                <EyeIcon />
              </div>

              <div>
                <strong>
                  Administrator
                </strong>

                <span>
                  Account and school
                  administration
                </span>
              </div>
            </div>

            <button
              type="button"
              className="admin-dashboard-logout"
              disabled={loggingOut}
              onClick={() =>
                setLogoutDialogOpen(true)
              }
            >
              <LogoutIcon />
              <span>Log out</span>
            </button>
          </div>
        </aside>

        <main className="admin-dashboard-main">
          <header className="admin-dashboard-header">
            <div>
              <span className="admin-dashboard-eyebrow">
                ADMINISTRATOR PORTAL
              </span>

              <h2>
                Welcome back, {adminName}.
              </h2>

              <p>
                View registered
                Mathalino accounts and
                monitor the
                platform&apos;s user
                directory.
              </p>
            </div>

            <div className="admin-dashboard-readonly">
              <EyeIcon />
              <span>
                Administrative access
              </span>
            </div>
          </header>

          {error && (
            <div
              className="admin-dashboard-alert"
              role="alert"
            >
              {error}
            </div>
          )}

          <section className="admin-dashboard-section">
            <div className="admin-dashboard-section-heading">
              <div>
                <span>OVERVIEW</span>
                <h3>
                  Account summary
                </h3>
              </div>

              <p>
                Real-time registered
                account totals.
              </p>
            </div>

            <div className="admin-dashboard-stats">
              <div className="admin-dashboard-stat-card">
                <div className="admin-dashboard-stat-top">
                  <div className="admin-dashboard-stat-icon total">
                    <UsersIcon />
                  </div>

                  <span className="admin-dashboard-stat-label">
                    Total accounts
                  </span>
                </div>

                <strong>
                  {loading
                    ? "—"
                    : totalAccounts}
                </strong>

                <p>
                  Teachers, guardians
                  and learners
                </p>
              </div>

              <div className="admin-dashboard-stat-card">
                <div className="admin-dashboard-stat-top">
                  <div className="admin-dashboard-stat-icon teacher">
                    <TeacherIcon />
                  </div>

                  <span className="admin-dashboard-stat-label">
                    Teachers
                  </span>
                </div>

                <strong>
                  {loading
                    ? "—"
                    : teacherCount}
                </strong>

                <p>
                  Registered teacher
                  accounts
                </p>
              </div>

              <div className="admin-dashboard-stat-card">
                <div className="admin-dashboard-stat-top">
                  <div className="admin-dashboard-stat-icon guardian">
                    <GuardianIcon />
                  </div>

                  <span className="admin-dashboard-stat-label">
                    Guardians
                  </span>
                </div>

                <strong>
                  {loading
                    ? "—"
                    : guardianCount}
                </strong>

                <p>
                  Registered guardian
                  accounts
                </p>
              </div>

              <div className="admin-dashboard-stat-card">
                <div className="admin-dashboard-stat-top">
                  <div className="admin-dashboard-stat-icon learner">
                    <LearnerIcon />
                  </div>

                  <span className="admin-dashboard-stat-label">
                    Learners
                  </span>
                </div>

                <strong>
                  {loading
                    ? "—"
                    : learnerCount}
                </strong>

                <p>
                  Teacher-created
                  learner profiles
                </p>
              </div>
            </div>
          </section>

          <section className="admin-dashboard-section">
            <div className="admin-dashboard-section-heading">
              <div>
                <span>
                  QUICK ACCESS
                </span>

                <h3>
                  Administration
                </h3>
              </div>
            </div>

            <div className="admin-dashboard-quick-grid">
              <button
                type="button"
                className="admin-dashboard-quick-card primary"
                onClick={() =>
                  navigate("/users")
                }
              >
                <div className="admin-dashboard-quick-icon">
                  <UsersIcon />
                </div>

                <div className="admin-dashboard-quick-content">
                  <span>
                    ACCOUNT DIRECTORY
                  </span>

                  <h4>
                    User Accounts
                  </h4>

                  <p>
                    Browse registered
                    learners, teachers
                    and guardians and
                    review their
                    account details.
                  </p>
                </div>

                <div className="admin-dashboard-quick-arrow">
                  <ArrowIcon />
                </div>
              </button>

              <button
                type="button"
                className="admin-dashboard-quick-card"
                onClick={() =>
                  navigate("/schools")
                }
              >
                <div className="admin-dashboard-quick-icon">
                  <SchoolIcon />
                </div>

                <div className="admin-dashboard-quick-content">
                  <span>
                    REGISTRATION SETTINGS
                  </span>

                  <h4>
                    School Management
                  </h4>

                  <p>
                    Add, rename, deactivate, or reactivate schools available to new teacher accounts.
                  </p>
                </div>

                <div className="admin-dashboard-quick-arrow">
                  <ArrowIcon />
                </div>
              </button>

              <button
                type="button"
                className="admin-dashboard-quick-card"
                onClick={() =>
                  navigate(
                    "/users?tab=teachers"
                  )
                }
              >
                <div className="admin-dashboard-quick-icon">
                  <TeacherIcon />
                </div>

                <div className="admin-dashboard-quick-content">
                  <span>
                    REGISTRATION REVIEW
                  </span>

                  <h4>
                    Teacher Approvals
                  </h4>

                  <p>
                    {loading
                      ? "Loading teacher registration requests..."
                      : pendingTeacherCount === 1
                        ? "1 teacher registration is waiting for administrator approval."
                        : `${pendingTeacherCount} teacher registrations are waiting for administrator approval.`}
                  </p>
                </div>

                <div className="admin-dashboard-quick-arrow">
                  <ArrowIcon />
                </div>
              </button>

              <div className="admin-dashboard-scope-card">
                <div className="admin-dashboard-scope-heading">
                  <div className="admin-dashboard-scope-icon">
                    <EyeIcon />
                  </div>

                  <div>
                    <span>
                      ACCESS SCOPE
                    </span>

                    <h4>
                      Account oversight
                    </h4>
                  </div>
                </div>

                <p>
                  Administrator access includes
                  account oversight, teacher
                  approval, and registration
                  school management.
                </p>

                <div className="admin-dashboard-scope-list">
                  <div>
                    <span className="admin-dashboard-check">
                      ✓
                    </span>
                    Review teacher
                    accounts
                  </div>

                  <div>
                    <span className="admin-dashboard-check">
                      ✓
                    </span>
                    View guardian
                    accounts
                  </div>

                  <div>
                    <span className="admin-dashboard-check">
                      ✓
                    </span>
                    View learner
                    accounts
                  </div>

                  <div>
                    <span className="admin-dashboard-check">
                      ✓
                    </span>
                    Approve teacher
                    registrations
                  </div>

                  <div>
                    <span className="admin-dashboard-check">
                      ✓
                    </span>
                    Manage registration
                    schools
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="admin-dashboard-section">
            <div className="admin-dashboard-section-heading recent-heading">
              <div>
                <span>
                  RECENT RECORDS
                </span>

                <h3>
                  Recently registered
                </h3>
              </div>

              <button
                type="button"
                className="admin-dashboard-view-all"
                onClick={() =>
                  navigate("/users")
                }
              >
                View all accounts
                <ArrowIcon />
              </button>
            </div>

            <div className="admin-dashboard-recent-card">
              {loading && (
                <div className="admin-dashboard-empty">
                  Loading account
                  records...
                </div>
              )}

              {!loading &&
                recentAccounts.length ===
                  0 && (
                  <div className="admin-dashboard-empty">
                    No account records
                    are available yet.
                  </div>
                )}

              {!loading &&
                recentAccounts.length >
                  0 && (
                  <div className="admin-dashboard-table-wrapper">
                    <table className="admin-dashboard-table">
                      <thead>
                        <tr>
                          <th>
                            Account
                          </th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Added</th>
                        </tr>
                      </thead>

                      <tbody>
                        {recentAccounts.map(
                          (
                            account
                          ) => (
                            <tr
                              key={`${account.role}-${account.id}`}
                            >
                              <td>
                                <div className="admin-dashboard-account-cell">
                                  <div
                                    className={`admin-dashboard-account-avatar ${account.role}`}
                                  >
                                    {account.name
                                      .charAt(
                                        0
                                      )
                                      .toUpperCase()}
                                  </div>

                                  <div>
                                    <strong>
                                      {
                                        account.name
                                      }
                                    </strong>

                                    <span>
                                      {account.email ||
                                        "No email listed"}
                                    </span>
                                  </div>
                                </div>
                              </td>

                              <td>
                                <span
                                  className={`admin-dashboard-role-badge ${account.role}`}
                                >
                                  {roleLabel(
                                    account.role
                                  )}
                                </span>
                              </td>

                              <td>
                                <span
                                  className={`admin-dashboard-status ${account.status}`}
                                >
                                  <span />
                                  {
                                    account.status
                                  }
                                </span>
                              </td>

                              <td>
                                {formatDate(
                                  account.createdAt
                                )}
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>
          </section>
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
            aria-labelledby="admin-logout-title"
            aria-describedby="admin-logout-description"
          >
            <div style={logoutIconWrapStyle}>
              <LogoutIcon />
            </div>

            <h3
              id="admin-logout-title"
              style={logoutTitleStyle}
            >
              Log out?
            </h3>

            <p
              id="admin-logout-description"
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

export default DashboardPage;