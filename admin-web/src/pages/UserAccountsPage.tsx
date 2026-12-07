import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
  useSearchParams,
} from "react-router";

import {
  collection,
  getDocs,
  query,
  where,
  type DocumentData,
  type Timestamp,
} from "firebase/firestore";

import {
  db,
} from "../firebase/firebase";

import "./UserAccountsPage.css";

type UserTab =
  | "Learners"
  | "Teachers"
  | "Guardians";

type SortOption =
  | "newest"
  | "oldest"
  | "name-asc"
  | "name-desc"
  | "active-first"
  | "inactive-first";

interface AccountRow {
  id: string;

  name: string;

  email: string;

  school: string;

  status: string;

  registered: string;

  registeredAtMillis: number;
}

/* =========================
   TIMESTAMP
   ========================= */

function formatTimestamp(
  value: unknown
): string {
  if (
    !value
  ) {
    return "—";
  }

  const timestamp =
    value as Timestamp;

  if (
    typeof timestamp?.toDate ===
    "function"
  ) {
    return timestamp
      .toDate()
      .toLocaleDateString(
        "en-US",
        {
          year:
            "numeric",

          month:
            "short",

          day:
            "numeric",
        }
      );
  }

  return "—";
}

function timestampMillis(
  value: unknown
): number {
  if (
    !value
  ) {
    return 0;
  }

  const timestamp =
    value as Timestamp;

  if (
    typeof timestamp?.toMillis ===
    "function"
  ) {
    return timestamp.toMillis();
  }

  if (
    typeof timestamp?.toDate ===
    "function"
  ) {
    return timestamp
      .toDate()
      .getTime();
  }

  return 0;
}

/* =========================
   DISPLAY NAME
   ========================= */

function getDisplayName(
  data: DocumentData
): string {
  if (
    typeof data.fullName ===
      "string" &&
    data.fullName.trim()
  ) {
    return data.fullName.trim();
  }

  if (
    typeof data.displayName ===
      "string" &&
    data.displayName.trim()
  ) {
    return data.displayName.trim();
  }

  const name =
    [
      data.firstName,
      data.middleInitial,
      data.lastName,
      data.suffix,
    ]
      .filter(
        Boolean
      )
      .join(
        " "
      )
      .trim();

  return (
    name ||
    "Unnamed User"
  );
}

/* =========================
   STATUS
   ========================= */

function normalizeStatus(
  value: unknown
): string {
  return String(
    value ?? ""
  )
    .trim()
    .toLowerCase();
}

function renderStatus(
  status: string
) {
  const normalizedStatus =
    normalizeStatus(
      status
    );

  if (
    normalizedStatus ===
    "active"
  ) {
    return (
      <span className="account-status account-status-active">
        Active
      </span>
    );
  }

  if (
    normalizedStatus ===
    "inactive"
  ) {
    return (
      <span className="account-status account-status-inactive">
        Inactive
      </span>
    );
  }

  if (
    normalizedStatus ===
    "pending"
  ) {
    return (
      <span className="account-status account-status-pending">
        Pending approval
      </span>
    );
  }

  if (
    normalizedStatus ===
    "approved"
  ) {
    return (
      <span className="account-status account-status-active">
        Approved
      </span>
    );
  }

  if (
    normalizedStatus ===
    "rejected"
  ) {
    return (
      <span className="account-status account-status-rejected">
        Rejected
      </span>
    );
  }

  if (
    normalizedStatus ===
    "not submitted"
  ) {
    return (
      <span className="account-status account-status-inactive">
        No application
      </span>
    );
  }

  return (
    <span className="account-muted">
      —
    </span>
  );
}

/* =========================
   PAGE
   ========================= */

function UserAccountsPage() {
  const navigate =
    useNavigate();

  const [searchParams] =
    useSearchParams();

  const requestedTab =
    searchParams
      .get("tab")
      ?.trim()
      .toLowerCase();

  const [
    activeTab,
    setActiveTab,
  ] =
    useState<UserTab>(
      requestedTab === "teachers"
        ? "Teachers"
        : requestedTab === "guardians"
          ? "Guardians"
          : "Learners"
    );

  const [
    accounts,
    setAccounts,
  ] =
    useState<
      AccountRow[]
    >([]);

  const [
    searchQuery,
    setSearchQuery,
  ] =
    useState("");

  const [
    sortBy,
    setSortBy,
  ] =
    useState<SortOption>(
      "newest"
    );

  const [
    loading,
    setLoading,
  ] =
    useState(
      true
    );

  const [
    error,
    setError,
  ] =
    useState("");

  /* =========================
     LOAD ACCOUNTS
     ========================= */

  useEffect(
    () => {
      let active =
        true;

      const loadAccounts =
        async () => {
          try {
            setLoading(
              true
            );

            setError(
              ""
            );

            let snapshot;

            const teacherApplicationStatuses =
              new Map<string, string>();

            if (
              activeTab ===
              "Teachers"
            ) {
              const [
                teacherSnapshot,
                applicationSnapshot,
              ] =
                await Promise.all([
                  getDocs(
                    query(
                      collection(
                        db,
                        "users"
                      ),
                      where(
                        "role",
                        "==",
                        "teacher"
                      )
                    )
                  ),
                  getDocs(
                    collection(
                      db,
                      "teacherApplications"
                    )
                  ),
                ]);

              snapshot =
                teacherSnapshot;

              applicationSnapshot.docs.forEach(
                (applicationDocument) => {
                  teacherApplicationStatuses.set(
                    applicationDocument.id,
                    normalizeStatus(
                      applicationDocument.data().status
                    )
                  );
                }
              );
            } else if (
              activeTab ===
              "Guardians"
            ) {
              snapshot =
                await getDocs(
                  query(
                    collection(
                      db,
                      "users"
                    ),

                    where(
                      "role",
                      "==",
                      "guardian"
                    )
                  )
                );
            } else {
              snapshot =
                await getDocs(
                  collection(
                    db,
                    "learners"
                  )
                );
            }

            if (
              !active
            ) {
              return;
            }

            const accountList:
              AccountRow[] =
              snapshot.docs.map(
                (
                  document
                ) => {
                  const data =
                    document.data();

                  const createdAt =
                    data.createdAt ??
                    data.dateRegistered ??
                    data.registeredAt ??
                    null;

                  return {
                    id:
                      document.id,

                    name:
                      getDisplayName(
                        data
                      ),

                    email:
                      data.email ??
                      data.username ??
                      "—",

                    school:
                      data.school ??
                      data.schoolName ??
                      "—",

                    status:
                      activeTab ===
                      "Teachers"
                        ? teacherApplicationStatuses.get(
                            document.id
                          ) ||
                          "not submitted"
                        : data.status ??
                          data.accountStatus ??
                          "—",

                    registered:
                      formatTimestamp(
                        createdAt
                      ),

                    registeredAtMillis:
                      timestampMillis(
                        createdAt
                      ),
                  };
                }
              );

            setAccounts(
              accountList
            );
          } catch (
            err
          ) {
            console.error(
              "Error loading Firestore accounts:",
              err
            );

            if (
              active
            ) {
              setError(
                "Unable to load user accounts."
              );
            }
          } finally {
            if (
              active
            ) {
              setLoading(
                false
              );
            }
          }
        };

      void loadAccounts();

      return () => {
        active =
          false;
      };
    },
    [
      activeTab,
    ]
  );

  /* =========================
     RESET SEARCH WHEN TAB CHANGES
     ========================= */

  useEffect(
    () => {
      setSearchQuery(
        ""
      );

      setSortBy(
        "newest"
      );
    },
    [
      activeTab,
    ]
  );

  /* =========================
     FILTER + SORT
     ========================= */

  const visibleAccounts =
    useMemo(
      () => {
        const normalizedQuery =
          searchQuery
            .trim()
            .toLowerCase();

        const filtered =
          accounts.filter(
            (
              account
            ) => {
              if (
                !normalizedQuery
              ) {
                return true;
              }

              const searchableText =
                [
                  account.name,
                  account.email,
                  account.school,
                  account.status,
                ]
                  .join(
                    " "
                  )
                  .toLowerCase();

              return searchableText.includes(
                normalizedQuery
              );
            }
          );

        return [
          ...filtered,
        ].sort(
          (
            first,
            second
          ) => {
            switch (
              sortBy
            ) {
              case "oldest":
                return (
                  first.registeredAtMillis -
                  second.registeredAtMillis
                );

              case "name-asc":
                return first.name.localeCompare(
                  second.name,
                  undefined,
                  {
                    sensitivity:
                      "base",
                  }
                );

              case "name-desc":
                return second.name.localeCompare(
                  first.name,
                  undefined,
                  {
                    sensitivity:
                      "base",
                  }
                );

              case "active-first": {
                const firstStatus =
                  normalizeStatus(
                    first.status
                  );

                const secondStatus =
                  normalizeStatus(
                    second.status
                  );

                if (
                  firstStatus ===
                    secondStatus
                ) {
                  return first.name.localeCompare(
                    second.name,
                    undefined,
                    {
                      sensitivity:
                        "base",
                    }
                  );
                }

                if (
                  firstStatus ===
                  "active"
                ) {
                  return -1;
                }

                if (
                  secondStatus ===
                  "active"
                ) {
                  return 1;
                }

                return firstStatus.localeCompare(
                  secondStatus
                );
              }

              case "inactive-first": {
                const firstStatus =
                  normalizeStatus(
                    first.status
                  );

                const secondStatus =
                  normalizeStatus(
                    second.status
                  );

                if (
                  firstStatus ===
                    secondStatus
                ) {
                  return first.name.localeCompare(
                    second.name,
                    undefined,
                    {
                      sensitivity:
                        "base",
                    }
                  );
                }

                if (
                  firstStatus ===
                  "inactive"
                ) {
                  return -1;
                }

                if (
                  secondStatus ===
                  "inactive"
                ) {
                  return 1;
                }

                return firstStatus.localeCompare(
                  secondStatus
                );
              }

              case "newest":
              default:
                return (
                  second.registeredAtMillis -
                  first.registeredAtMillis
                );
            }
          }
        );
      },
      [
        accounts,
        searchQuery,
        sortBy,
      ]
    );

  /* =========================
     EMPTY STATE
     ========================= */

  const renderEmptyState =
    () => (
      <tr>
        <td
          colSpan={
            activeTab === "Teachers"
              ? 6
              : 5
          }
          className="accounts-empty"
        >
          {searchQuery.trim()
            ? `No ${activeTab.toLowerCase()} match your search.`
            : `No ${activeTab.toLowerCase()} found.`}
        </td>
      </tr>
    );

  /* =========================
     LEARNERS
     ========================= */

  const renderLearners =
    () => (
      <table className="accounts-table">
        <thead>
          <tr>
            <th>
              Name
            </th>

            <th>
              Role
            </th>

            <th>
              Account Status
            </th>

            <th>
              Registered
            </th>

            <th>
            </th>
          </tr>
        </thead>

        <tbody>
          {visibleAccounts.length ===
          0
            ? renderEmptyState()
            : visibleAccounts.map(
                (
                  account
                ) => (
                  <tr
                    key={
                      account.id
                    }
                  >
                    <td className="account-name">
                      {
                        account.name
                      }
                    </td>

                    <td>
                      Learner
                    </td>

                    <td>
                      {renderStatus(
                        account.status
                      )}
                    </td>

                    <td>
                      {
                        account.registered
                      }
                    </td>

                    <td>
                      <button
                        type="button"
                        className="account-details-button"
                        onClick={() =>
                          navigate(
                            `/users/${account.id}`
                          )
                        }
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                )
              )}
        </tbody>
      </table>
    );

  /* =========================
     TEACHERS
     ========================= */

  const renderTeachers =
    () => (
      <table className="accounts-table">
        <thead>
          <tr>
            <th>
              Name
            </th>

            <th>
              Email
            </th>

            <th>
              School
            </th>

            <th>
              Application Status
            </th>

            <th>
              Registered
            </th>

            <th>
            </th>
          </tr>
        </thead>

        <tbody>
          {visibleAccounts.length ===
          0
            ? renderEmptyState()
            : visibleAccounts.map(
                (
                  account
                ) => (
                  <tr
                    key={
                      account.id
                    }
                  >
                    <td className="account-name">
                      {
                        account.name
                      }
                    </td>

                    <td>
                      {
                        account.email
                      }
                    </td>

                    <td>
                      {
                        account.school
                      }
                    </td>

                    <td>
                      {renderStatus(
                        account.status
                      )}
                    </td>

                    <td>
                      {
                        account.registered
                      }
                    </td>

                    <td>
                      <button
                        type="button"
                        className="account-details-button"
                        onClick={() =>
                          navigate(
                            `/users/${account.id}`
                          )
                        }
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                )
              )}
        </tbody>
      </table>
    );

  /* =========================
     GUARDIANS
     ========================= */

  const renderGuardians =
    () => (
      <table className="accounts-table">
        <thead>
          <tr>
            <th>
              Name
            </th>

            <th>
              Role
            </th>

            <th>
              Email
            </th>

            <th>
              Registered
            </th>

            <th>
            </th>
          </tr>
        </thead>

        <tbody>
          {visibleAccounts.length ===
          0
            ? renderEmptyState()
            : visibleAccounts.map(
                (
                  account
                ) => (
                  <tr
                    key={
                      account.id
                    }
                  >
                    <td className="account-name">
                      {
                        account.name
                      }
                    </td>

                    <td>
                      Guardian
                    </td>

                    <td>
                      {
                        account.email
                      }
                    </td>

                    <td>
                      {
                        account.registered
                      }
                    </td>

                    <td>
                      <button
                        type="button"
                        className="account-details-button"
                        onClick={() =>
                          navigate(
                            `/users/${account.id}`
                          )
                        }
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                )
              )}
        </tbody>
      </table>
    );

  /* =========================
     TABLE
     ========================= */

  const renderTable =
    () => {
      if (
        activeTab ===
        "Learners"
      ) {
        return renderLearners();
      }

      if (
        activeTab ===
        "Teachers"
      ) {
        return renderTeachers();
      }

      return renderGuardians();
    };

  /* =========================
     UI
     ========================= */

  return (
    <div className="accounts-page">

      <div className="accounts-shell">

        <div className="accounts-card">

          {/* HEADER */}

          <div className="accounts-header">

            <button
              type="button"
              className="accounts-back-button"
              onClick={() =>
                navigate(
                  "/dashboard"
                )
              }
            >
              <span
                className="accounts-back-arrow"
                aria-hidden="true"
              >
                ←
              </span>

              Dashboard
            </button>

            <span className="accounts-eyebrow">
              ADMINISTRATOR · ACCOUNT MANAGEMENT
            </span>

            <h1>
              User accounts
            </h1>

            <p className="accounts-description">
              Browse registered Mathalino
              accounts, review information,
              and process teacher registrations.
            </p>

          </div>

          {/* TABS */}

          <div
            className="accounts-tabs"
            role="tablist"
            aria-label="User account type"
          >
            {(
              [
                "Learners",
                "Teachers",
                "Guardians",
              ] as UserTab[]
            ).map(
              (
                tab
              ) => (
                <button
                  key={
                    tab
                  }
                  type="button"
                  role="tab"
                  aria-selected={
                    activeTab ===
                    tab
                  }
                  className={
                    activeTab ===
                    tab
                      ? "accounts-tab accounts-tab-active"
                      : "accounts-tab"
                  }
                  onClick={() =>
                    setActiveTab(
                      tab
                    )
                  }
                >
                  {
                    tab
                  }
                </button>
              )
            )}
          </div>

          {/* TOOLS */}

          <div className="accounts-tools">

            <div className="accounts-search">

              <svg
                className="accounts-search-icon"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="11"
                  cy="11"
                  r="6.5"
                />

                <path
                  d="M16 16L21 21"
                />
              </svg>

              <input
                type="search"
                value={
                  searchQuery
                }
                placeholder={`Search ${activeTab.toLowerCase()}...`}
                aria-label={`Search ${activeTab.toLowerCase()}`}
                onChange={(
                  event
                ) =>
                  setSearchQuery(
                    event.target.value
                  )
                }
              />

              {searchQuery && (
                <button
                  type="button"
                  className="accounts-search-clear"
                  aria-label="Clear search"
                  onClick={() =>
                    setSearchQuery(
                      ""
                    )
                  }
                >
                  ×
                </button>
              )}

            </div>

            <div className="accounts-sort">

              <label htmlFor="accounts-sort">
                Sort by
              </label>

              <div className="accounts-sort-select-wrapper">

                <select
                  id="accounts-sort"
                  value={
                    sortBy
                  }
                  onChange={(
                    event
                  ) =>
                    setSortBy(
                      event.target.value as
                        SortOption
                    )
                  }
                >
                  <option value="newest">
                    Newest first
                  </option>

                  <option value="oldest">
                    Oldest first
                  </option>

                  <option value="name-asc">
                    Name A–Z
                  </option>

                  <option value="name-desc">
                    Name Z–A
                  </option>

                  <option value="active-first">
                    Active first
                  </option>

                  <option value="inactive-first">
                    Inactive first
                  </option>
                </select>

                <svg
                  viewBox="0 0 24 24"
                  className="accounts-sort-chevron"
                  aria-hidden="true"
                >
                  <path
                    d="M7 10L12 15L17 10"
                  />
                </svg>

              </div>

            </div>

          </div>

          {/* RESULT INFORMATION */}

          {!loading &&
            !error && (
              <div className="accounts-results-summary">

                <span>
                  {searchQuery.trim()
                    ? `${visibleAccounts.length} of ${accounts.length}`
                    : accounts.length}{" "}
                  {activeTab.toLowerCase()}
                </span>

                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      setSearchQuery(
                        ""
                      )
                    }
                  >
                    Clear search
                  </button>
                )}

              </div>
            )}

          {/* TABLE */}

          <div className="accounts-table-wrapper">

            {loading && (
              <div className="accounts-message">
                Loading{" "}
                {activeTab.toLowerCase()}
                ...
              </div>
            )}

            {!loading &&
              error && (
                <div className="accounts-message accounts-error">
                  {
                    error
                  }
                </div>
              )}

            {!loading &&
              !error &&
              renderTable()}

          </div>

        </div>

      </div>

    </div>
  );
}

export default UserAccountsPage;