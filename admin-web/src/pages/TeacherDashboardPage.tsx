import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
} from "react-router";

import {
  onAuthStateChanged,
} from "firebase/auth";

import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  sectionContains,
  subscribeTeacherSections,
  validSchoolYear,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherDashboardPage.css";

interface TeacherProfile {
  firstName: string;
  middleInitial: string;
  lastName: string;
  school: string;
}

interface Learner {
  id: string;

  firstName: string;
  lastName: string;

  status: string;

  grade: string;
  section: string;
  schoolYear: string;

  sectionArchiveId:
    | string
    | null;
}

interface Activity {
  status: string;

  libraryVisible: boolean;
  trashed: boolean;
}

interface BoardRecord {
  status: string;
}

interface GuardianRequest {
  status: string;
}

interface LiveSession {
  status: string;
}

interface PendingRecommendation {
  learnerId: string;
  learnerName: string;

  topic: string;

  status: string;
}

function normalizeStatus(
  value: string
): string {
  return value
    .trim()
    .toLowerCase();
}

function teacherName(
  profile: TeacherProfile
): string {
  return [
    profile.firstName,

    profile.middleInitial
      ? `${profile.middleInitial}.`
      : "",

    profile.lastName,
  ]
    .filter(Boolean)
    .join(" ");
}

function learnerName(
  learner: Learner
): string {
  return [
    learner.firstName,
    learner.lastName,
  ]
    .filter(Boolean)
    .join(" ") ||
    "Learner";
}

function UsersIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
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

function UserPlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />

      <circle
        cx="8"
        cy="7"
        r="4"
      />

      <path d="M19 8v6" />

      <path d="M16 11h6" />
    </svg>
  );
}

function AssignmentIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="3"
        width="16"
        height="18"
        rx="2"
      />

      <path d="M8 7h8" />

      <path d="M8 11h5" />

      <path d="M8 15h4" />

      <path d="m15 16 2 2 4-4" />
    </svg>
  );
}

function BoardIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="4"
        width="18"
        height="13"
        rx="2"
      />

      <path d="M8 21h8" />

      <path d="M12 17v4" />

      <path d="M8 10h8" />
    </svg>
  );
}

function PulseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M3 12h4l2-5 4 10 2-5h6" />
    </svg>
  );
}

function SectionsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="4"
        width="8"
        height="7"
        rx="1"
      />

      <rect
        x="13"
        y="4"
        width="8"
        height="7"
        rx="1"
      />

      <rect
        x="3"
        y="13"
        width="8"
        height="7"
        rx="1"
      />

      <rect
        x="13"
        y="13"
        width="8"
        height="7"
        rx="1"
      />
    </svg>
  );
}

function GuardianIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />

      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M5 12h14" />

      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

function TeacherDashboardPage() {
  const navigate =
    useNavigate();

  const [
    teacherId,
    setTeacherId,
  ] =
    useState("");

  const [
    profile,
    setProfile,
  ] =
    useState<TeacherProfile>({
      firstName: "",
      middleInitial: "",
      lastName: "",
      school: "",
    });

  const [
    learners,
    setLearners,
  ] =
    useState<Learner[]>(
      []
    );

  const [
    sections,
    setSections,
  ] =
    useState<
      TeacherSection[]
    >([]);

  const [
    activities,
    setActivities,
  ] =
    useState<Activity[]>(
      []
    );

  const [
    boards,
    setBoards,
  ] =
    useState<BoardRecord[]>(
      []
    );

  const [
    guardianRequests,
    setGuardianRequests,
  ] =
    useState<
      GuardianRequest[]
    >([]);

  const [
    liveSessions,
    setLiveSessions,
  ] =
    useState<
      LiveSession[]
    >([]);

  const [
    recommendations,
    setRecommendations,
  ] =
    useState<
      PendingRecommendation[]
    >([]);

  const [
    selectedSchoolYear,
    setSelectedSchoolYear,
  ] =
    useState("");

  const [
    learnersLoaded,
    setLearnersLoaded,
  ] =
    useState(false);

  const [
    learnersFailed,
    setLearnersFailed,
  ] =
    useState(false);

  const [
    sectionsLoaded,
    setSectionsLoaded,
  ] =
    useState(false);

  const [
    sectionsFailed,
    setSectionsFailed,
  ] =
    useState(false);

  const [
    recommendationsLoaded,
    setRecommendationsLoaded,
  ] =
    useState(false);

  const [
    recommendationsFailed,
    setRecommendationsFailed,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  /*
   * =========================
   * REAL-TIME DASHBOARD DATA
   * =========================
   */

  useEffect(() => {
    let unsubscribeProfile:
      | (() => void)
      | undefined;

    let unsubscribeLearners:
      | (() => void)
      | undefined;

    let unsubscribeSections:
      | (() => void)
      | undefined;

    let unsubscribeActivities:
      | (() => void)
      | undefined;

    let unsubscribeBoards:
      | (() => void)
      | undefined;

    let unsubscribeGuardianRequests:
      | (() => void)
      | undefined;

    let unsubscribeLiveSessions:
      | (() => void)
      | undefined;

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,
        (
          user
        ) => {
          unsubscribeProfile?.();
          unsubscribeLearners?.();
          unsubscribeSections?.();
          unsubscribeActivities?.();
          unsubscribeBoards?.();
          unsubscribeGuardianRequests?.();
          unsubscribeLiveSessions?.();

          if (
            !user
          ) {
            navigate(
              "/"
            );

            return;
          }

          setTeacherId(
            user.uid
          );

          setError(
            ""
          );

          setLearnersLoaded(
            false
          );

          setLearnersFailed(
            false
          );

          setSectionsLoaded(
            false
          );

          setSectionsFailed(
            false
          );

          /*
           * =========================
           * TEACHER PROFILE
           * =========================
           */

          unsubscribeProfile =
            onSnapshot(
              doc(
                db,
                "users",
                user.uid
              ),

              (
                snapshot
              ) => {
                if (
                  !snapshot.exists()
                ) {
                  return;
                }

                const data =
                  snapshot.data();

                setProfile({
                  firstName:
                    String(
                      data.firstName ??
                        ""
                    ),

                  middleInitial:
                    String(
                      data.middleInitial ??
                        ""
                    ),

                  lastName:
                    String(
                      data.lastName ??
                        ""
                    ),

                  school:
                    String(
                      data.school ??
                        ""
                    ),
                });
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load teacher profile:",
                  snapshotError
                );
              }
            );

          /*
           * =========================
           * LEARNERS
           * =========================
           */

          unsubscribeLearners =
            onSnapshot(
              query(
                collection(
                  db,
                  "learners"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                )
              ),

              (
                snapshot
              ) => {
                setLearners(
                  snapshot.docs.map(
                    (
                      learnerDocument
                    ): Learner => {
                      const data =
                        learnerDocument.data();

                      return {
                        id:
                          learnerDocument.id,

                        firstName:
                          String(
                            data.firstName ??
                              ""
                          ),

                        lastName:
                          String(
                            data.lastName ??
                              ""
                          ),

                        status:
                          String(
                            data.status ??
                              "active"
                          ),

                        grade:
                          String(
                            data.grade ??
                              ""
                          ),

                        section:
                          String(
                            data.section ??
                              ""
                          ),

                        schoolYear:
                          String(
                            data.schoolYear ??
                              ""
                          ),

                        sectionArchiveId:
                          typeof data.sectionArchiveId ===
                            "string" &&
                          data.sectionArchiveId.trim()
                            ? data.sectionArchiveId
                            : null,
                      };
                    }
                  )
                );

                setLearnersFailed(
                  false
                );

                setLearnersLoaded(
                  true
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load learners:",
                  snapshotError
                );

                setLearners(
                  []
                );

                setLearnersFailed(
                  true
                );

                setLearnersLoaded(
                  true
                );

                setError(
                  "Some dashboard information could not be loaded. Unavailable counts are shown as —."
                );
              }
            );

          /*
           * =========================
           * SECTIONS
           * =========================
           */

          unsubscribeSections =
            subscribeTeacherSections(
              user.uid,

              (
                nextSections
              ) => {
                setSections(
                  nextSections.filter(
                    (
                      section
                    ) =>
                      !section.archived &&
                      validSchoolYear(
                        section.schoolYear
                      )
                  )
                );

                setSectionsFailed(
                  false
                );

                setSectionsLoaded(
                  true
                );
              },

              (
                sectionError
              ) => {
                console.error(
                  "Could not load teacher sections:",
                  sectionError
                );

                setSections(
                  []
                );

                setSectionsFailed(
                  true
                );

                setSectionsLoaded(
                  true
                );

                setError(
                  "Some dashboard information could not be loaded. Unavailable counts are shown as —."
                );
              }
            );

          /*
           * =========================
           * ACTIVITIES
           * =========================
           */

          unsubscribeActivities =
            onSnapshot(
              query(
                collection(
                  db,
                  "activities"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                )
              ),

              (
                snapshot
              ) => {
                setActivities(
                  snapshot.docs.map(
                    (
                      activityDocument
                    ): Activity => {
                      const data =
                        activityDocument.data();

                      return {
                        status:
                          String(
                            data.status ??
                              "active"
                          ),

                        libraryVisible:
                          data.libraryVisible !==
                          false,

                        trashed:
                          data.trashed ===
                          true,
                      };
                    }
                  )
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load activities:",
                  snapshotError
                );
              }
            );

          /*
           * =========================
           * SMART BOARDS
           * =========================
           */

          unsubscribeBoards =
            onSnapshot(
              query(
                collection(
                  db,
                  "boards"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                )
              ),

              (
                snapshot
              ) => {
                setBoards(
                  snapshot.docs.map(
                    (
                      boardDocument
                    ): BoardRecord => {
                      const data =
                        boardDocument.data();

                      return {
                        status:
                          String(
                            data.status ??
                              ""
                          ),
                      };
                    }
                  )
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load boards:",
                  snapshotError
                );
              }
            );

          /*
           * =========================
           * GUARDIAN REQUESTS
           * =========================
           */

          unsubscribeGuardianRequests =
            onSnapshot(
              query(
                collection(
                  db,
                  "guardianRequests"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                )
              ),

              (
                snapshot
              ) => {
                setGuardianRequests(
                  snapshot.docs.map(
                    (
                      requestDocument
                    ): GuardianRequest => {
                      const data =
                        requestDocument.data();

                      return {
                        status:
                          String(
                            data.status ??
                              ""
                          ),
                      };
                    }
                  )
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load guardian requests:",
                  snapshotError
                );
              }
            );

          /*
           * =========================
           * LIVE SESSIONS
           * =========================
           */

          unsubscribeLiveSessions =
            onSnapshot(
              query(
                collection(
                  db,
                  "liveSessions"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                )
              ),

              (
                snapshot
              ) => {
                setLiveSessions(
                  snapshot.docs.map(
                    (
                      sessionDocument
                    ): LiveSession => {
                      const data =
                        sessionDocument.data();

                      return {
                        status:
                          String(
                            data.status ??
                              ""
                          ),
                      };
                    }
                  )
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load live sessions:",
                  snapshotError
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeProfile?.();
      unsubscribeLearners?.();
      unsubscribeSections?.();
      unsubscribeActivities?.();
      unsubscribeBoards?.();
      unsubscribeGuardianRequests?.();
      unsubscribeLiveSessions?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * SCHOOL YEARS
   * =========================
   */

  const schoolYears =
    useMemo(
      () =>
        Array.from(
          new Set(
            sections
              .filter(
                (
                  section
                ) =>
                  validSchoolYear(
                    section.schoolYear
                  )
              )
              .map(
                (
                  section
                ) =>
                  section.schoolYear
              )
          )
        ).sort(
          (
            first,
            second
          ) =>
            second.localeCompare(
              first
            )
        ),
      [
        sections,
      ]
    );

  useEffect(() => {
    if (
      schoolYears.length ===
      0
    ) {
      setSelectedSchoolYear(
        ""
      );

      return;
    }

    if (
      selectedSchoolYear &&
      schoolYears.includes(
        selectedSchoolYear
      )
    ) {
      return;
    }

    setSelectedSchoolYear(
      schoolYears[0]
    );
  }, [
    schoolYears,
    selectedSchoolYear,
  ]);

  /*
   * =========================
   * ACTIVE SECTIONS
   * =========================
   */

  const selectedYearSections =
    useMemo(
      () =>
        sections.filter(
          (
            section
          ) =>
            !section.archived &&
            section.schoolYear ===
              selectedSchoolYear
        ),
      [
        sections,
        selectedSchoolYear,
      ]
    );

  /*
   * =========================
   * ELIGIBLE LEARNERS
   * =========================
   */

  const eligibleLearners =
    useMemo(
      () => {
        if (
          !selectedSchoolYear
        ) {
          return [];
        }

        return learners.filter(
          (
            learner
          ) => {
            if (
              normalizeStatus(
                learner.status
              ) !==
              "active"
            ) {
              return false;
            }

            if (
              learner.sectionArchiveId
            ) {
              return false;
            }

            if (
              learner.schoolYear !==
              selectedSchoolYear
            ) {
              return false;
            }

            return selectedYearSections.some(
              (
                section
              ) =>
                sectionContains(
                  section,
                  learner.grade,
                  learner.section,
                  learner.schoolYear
                )
            );
          }
        );
      },
      [
        learners,
        selectedSchoolYear,
        selectedYearSections,
      ]
    );

  /*
   * =========================
   * CURRENT PENDING
   * RECOMMENDATIONS
   * =========================
   *
   * Read only:
   *
   * recommendations/{learnerId}/topics
   *
   * History is intentionally excluded.
   * =========================
   */

  useEffect(() => {
    setRecommendations(
      []
    );

    setRecommendationsLoaded(
      false
    );

    setRecommendationsFailed(
      false
    );

    if (
      !teacherId ||
      !learnersLoaded ||
      !sectionsLoaded
    ) {
      return;
    }

    if (
      learnersFailed ||
      sectionsFailed
    ) {
      setRecommendationsFailed(
        true
      );

      setRecommendationsLoaded(
        true
      );

      return;
    }

    if (
      eligibleLearners.length ===
      0
    ) {
      setRecommendationsLoaded(
        true
      );

      return;
    }

    const snapshots =
      new Map<
        string,
        PendingRecommendation[]
      >();

    const loadedLearners =
      new Set<string>();

    let readFailed =
      false;

    const publish =
      () => {
        if (
          readFailed
        ) {
          return;
        }

        const combined =
          Array.from(
            snapshots.values()
          )
            .flat()
            .filter(
              (
                recommendation
              ) =>
                normalizeStatus(
                  recommendation.status
                ) ===
                "pending"
            )
            .sort(
              (
                first,
                second
              ) => {
                const learnerComparison =
                  first.learnerName.localeCompare(
                    second.learnerName,
                    undefined,
                    {
                      sensitivity:
                        "base",
                    }
                  );

                if (
                  learnerComparison !==
                  0
                ) {
                  return learnerComparison;
                }

                return first.topic.localeCompare(
                  second.topic
                );
              }
            );

        setRecommendations(
          combined
        );

        if (
          loadedLearners.size ===
          eligibleLearners.length
        ) {
          setRecommendationsLoaded(
            true
          );
        }
      };

    const unsubscribeRecommendations =
      eligibleLearners.map(
        (
          learner
        ) => {
          const reference =
            collection(
              db,
              "recommendations",
              learner.id,
              "topics"
            );

          return onSnapshot(
            reference,

            (
              snapshot
            ) => {
              if (
                auth.currentUser?.uid !==
                teacherId
              ) {
                return;
              }

              const list =
                snapshot.docs
                  .map(
                    (
                      recommendationDocument
                    ): PendingRecommendation => {
                      const data =
                        recommendationDocument.data();

                      return {
                        learnerId:
                          learner.id,

                        learnerName:
                          learnerName(
                            learner
                          ),

                        topic:
                          String(
                            data.topic ??
                              ""
                          ),

                        status:
                          String(
                            data.status ??
                              ""
                          ),
                      };
                    }
                  )
                  .filter(
                    (
                      recommendation
                    ) =>
                      recommendation.topic.trim()
                        .length >
                      0
                  );

              snapshots.set(
                learner.id,
                list
              );

              loadedLearners.add(
                learner.id
              );

              publish();
            },

            (
              recommendationError
            ) => {
              console.error(
                `Could not load recommendations for ${learner.id}:`,
                recommendationError
              );

              readFailed =
                true;

              setRecommendations(
                []
              );

              setRecommendationsFailed(
                true
              );

              setRecommendationsLoaded(
                true
              );

              setError(
                "Some dashboard information could not be loaded. Unavailable counts are shown as —."
              );
            }
          );
        }
      );

    return () => {
      unsubscribeRecommendations.forEach(
        (
          unsubscribe
        ) =>
          unsubscribe()
      );
    };
  }, [
    teacherId,
    eligibleLearners,
    learnersLoaded,
    learnersFailed,
    sectionsLoaded,
    sectionsFailed,
  ]);

  /*
   * =========================
   * OTHER COUNTS
   * =========================
   */

  const activeActivityCount =
    useMemo(
      () =>
        activities.filter(
          (
            activity
          ) =>
            normalizeStatus(
              activity.status
            ) ===
              "active" &&
            activity.libraryVisible &&
            !activity.trashed
        ).length,
      [
        activities,
      ]
    );

  const pendingGuardianCount =
    useMemo(
      () =>
        guardianRequests.filter(
          (
            request
          ) =>
            normalizeStatus(
              request.status
            ) ===
            "pending"
        ).length,
      [
        guardianRequests,
      ]
    );

  const activeSessionCount =
    useMemo(
      () =>
        liveSessions.filter(
          (
            session
          ) =>
            normalizeStatus(
              session.status
            ) ===
            "active"
        ).length,
      [
        liveSessions,
      ]
    );

  /*
   * =========================
   * DISPLAY VALUES
   * =========================
   */

  const classReadAvailable =
    learnersLoaded &&
    sectionsLoaded &&
    !learnersFailed &&
    !sectionsFailed;

  const activeLearnerCount:
    number | null =
    classReadAvailable
      ? eligibleLearners.length
      : null;

  const activeSectionCount:
    number | null =
    sectionsLoaded &&
    !sectionsFailed
      ? selectedYearSections.length
      : null;

  const pendingRecommendationCount:
    number | null =
    recommendationsLoaded &&
    !recommendationsFailed
      ? recommendations.length
      : null;

  const firstPendingRecommendation =
    recommendations[0] ??
    null;

  const displayName =
    teacherName(
      profile
    ) ||
    "Teacher";

  const initial =
    (
      profile.firstName.charAt(
        0
      ) ||
      profile.lastName.charAt(
        0
      ) ||
      "T"
    ).toUpperCase();

  const openRecommendation = (
    recommendation:
      PendingRecommendation
  ) => {
    navigate(
      `/teacher/learners/${recommendation.learnerId}/performance?topic=${encodeURIComponent(
        recommendation.topic
      )}`
    );
  };

  return (
    <TeacherLayout>

      {/* =========================
          HEADER
          ========================= */}

      <header className="teacher-dashboard-header">

        <div>

          <span className="teacher-dashboard-eyebrow">
            TEACHER PORTAL
          </span>

          <h2>
            Welcome back,{" "}
            {displayName}.
          </h2>

          <p>
            Manage your learners and classroom tools from one place.
          </p>

        </div>

        <button
          type="button"
          className="teacher-dashboard-profile"
          onClick={() =>
            navigate(
              "/teacher/account"
            )
          }
        >

          <div className="teacher-dashboard-profile-avatar">
            {initial}
          </div>

          <div>

            <strong>
              {displayName}
            </strong>

            <span>
              {profile.school ||
                "Mathalino Teacher"}
            </span>

          </div>

        </button>

      </header>

      {error && (
        <div
          className="teacher-dashboard-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* =========================
          MY CLASS
          ========================= */}

      <section className="teacher-dashboard-class-card">

        <div className="teacher-dashboard-class-top">

          <div>

            <span className="teacher-dashboard-class-eyebrow">
              MY CLASS
            </span>

            <h3>
              Classroom Overview
            </h3>

            <p>
              View active learners, sections, and recommendations for one school year.
            </p>

          </div>

          <div className="teacher-dashboard-year-field">

            <label htmlFor="dashboard-school-year">
              SCHOOL YEAR
            </label>

            <select
              id="dashboard-school-year"
              value={
                selectedSchoolYear
              }
              disabled={
                !sectionsLoaded ||
                sectionsFailed ||
                schoolYears.length ===
                  0
              }
              onChange={(
                event
              ) =>
                setSelectedSchoolYear(
                  event.target.value
                )
              }
            >

              {schoolYears.length ===
                0 && (
                <option value="">
                  No school year set
                </option>
              )}

              {schoolYears.map(
                (
                  schoolYear
                ) => (
                  <option
                    key={
                      schoolYear
                    }
                    value={
                      schoolYear
                    }
                  >
                    {schoolYear}
                  </option>
                )
              )}

            </select>

          </div>

        </div>

        <div className="teacher-dashboard-class-stats">

          <button
            type="button"
            className="teacher-dashboard-class-stat"
            onClick={() =>
              navigate(
                "/teacher/learners"
              )
            }
          >

            <span>
              ACTIVE LEARNERS
            </span>

            <strong>
              {activeLearnerCount ===
              null
                ? "—"
                : activeLearnerCount}
            </strong>

            <p>
              {activeLearnerCount ===
              null
                ? "Unavailable"
                : selectedSchoolYear
                  ? `Eligible in ${selectedSchoolYear}`
                  : "No school year selected"}
            </p>

          </button>

          <button
            type="button"
            className="teacher-dashboard-class-stat"
            onClick={() =>
              navigate(
                "/teacher/sections"
              )
            }
          >

            <span>
              ACTIVE SECTIONS
            </span>

            <strong>
              {activeSectionCount ===
              null
                ? "—"
                : activeSectionCount}
            </strong>

            <p>
              {activeSectionCount ===
              null
                ? "Unavailable"
                : selectedSchoolYear
                  ? `Registered in ${selectedSchoolYear}`
                  : "No school year selected"}
            </p>

          </button>

          <button
            type="button"
            className="teacher-dashboard-class-stat recommendation"
            disabled={
              pendingRecommendationCount ===
                null ||
              pendingRecommendationCount ===
                0 ||
              !firstPendingRecommendation
            }
            onClick={() => {
              if (
                firstPendingRecommendation
              ) {
                openRecommendation(
                  firstPendingRecommendation
                );
              }
            }}
          >

            <span>
              RECOMMENDATIONS
            </span>

            <strong>
              {pendingRecommendationCount ===
              null
                ? "—"
                : pendingRecommendationCount}
            </strong>

            <p>
              {pendingRecommendationCount ===
              null
                ? "Unavailable"
                : pendingRecommendationCount >
                    0
                  ? "Pending teacher review"
                  : "No pending reviews"}
            </p>

          </button>

        </div>

        {sectionsLoaded &&
          !sectionsFailed &&
          schoolYears.length ===
            0 && (
          <div className="teacher-dashboard-class-note">

            No active section currently has a valid school year. Open Manage Sections to set one.

          </div>
        )}

        {pendingRecommendationCount !==
          null &&
          pendingRecommendationCount >
            0 && (
          <div className="teacher-dashboard-recommendations">

            <span className="teacher-dashboard-recommendations-label">
              PENDING REVIEWS
            </span>

            <div className="teacher-dashboard-recommendation-list">

              {recommendations
                .slice(
                  0,
                  3
                )
                .map(
                  (
                    recommendation,
                    index
                  ) => (
                    <button
                      key={`${recommendation.learnerId}-${recommendation.topic}-${index}`}
                      type="button"
                      onClick={() =>
                        openRecommendation(
                          recommendation
                        )
                      }
                    >

                      <div>

                        <strong>
                          {
                            recommendation.learnerName
                          }
                        </strong>

                        <span>
                          {
                            recommendation.topic
                          }
                        </span>

                      </div>

                      <ArrowIcon />

                    </button>
                  )
                )}

            </div>

            {recommendations.length >
              3 && (
              <p className="teacher-dashboard-recommendations-more">
                +{" "}
                {recommendations.length -
                  3}{" "}
                more pending{" "}
                {recommendations.length -
                  3 ===
                1
                  ? "recommendation"
                  : "recommendations"}
              </p>
            )}

          </div>
        )}

      </section>

      {/* =========================
          OVERVIEW
          ========================= */}

      <section className="teacher-dashboard-overview">

        <div className="teacher-dashboard-stat-card">

          <span>
            ACTIVE LEARNERS
          </span>

          <strong>
            {activeLearnerCount ===
            null
              ? "—"
              : activeLearnerCount}
          </strong>

          <p>
            {selectedSchoolYear
              ? selectedSchoolYear
              : "School year not set"}
          </p>

        </div>

        <div className="teacher-dashboard-stat-card">

          <span>
            ACTIVE ACTIVITIES
          </span>

          <strong>
            {
              activeActivityCount
            }
          </strong>

          <p>
            Available in library
          </p>

        </div>

        <div className="teacher-dashboard-stat-card">

          <span>
            SMART BOARDS
          </span>

          <strong>
            {
              boards.length
            }
          </strong>

          <p>
            Linked to your account
          </p>

        </div>

        <div className="teacher-dashboard-stat-card">

          <span>
            GUARDIAN REQUESTS
          </span>

          <strong>
            {
              pendingGuardianCount
            }
          </strong>

          <p>
            Pending review
          </p>

        </div>

      </section>

      {/* =========================
          MY LEARNERS
          ========================= */}

      <section className="teacher-dashboard-section">

        <div className="teacher-dashboard-section-heading">

          <div>

            <span>
              LEARNER MANAGEMENT
            </span>

            <h3>
              My Learners
            </h3>

            <p>
              Manage learner profiles, grades, sections, RFID cards, and progress.
            </p>

          </div>

          <div className="teacher-dashboard-learner-count">

            <strong>
              {activeLearnerCount ===
              null
                ? "—"
                : activeLearnerCount}
            </strong>

            <span>
              eligible
            </span>

          </div>

        </div>

        <div className="teacher-dashboard-learner-actions">

          <button
            type="button"
            className="teacher-dashboard-main-action"
            onClick={() =>
              navigate(
                "/teacher/learners"
              )
            }
          >

            <div className="teacher-dashboard-action-icon">
              <UsersIcon />
            </div>

            <div>

              <strong>
                My Learners
              </strong>

              <span>
                Open your complete class list.
              </span>

            </div>

            <div className="teacher-dashboard-action-arrow">
              <ArrowIcon />
            </div>

          </button>

          <button
            type="button"
            className="teacher-dashboard-add-action"
            onClick={() =>
              navigate(
                "/teacher/learners/create"
              )
            }
          >

            <div className="teacher-dashboard-action-icon">
              <UserPlusIcon />
            </div>

            <div>

              <strong>
                Add Learner
              </strong>

              <span>
                Create a new learner profile.
              </span>

            </div>

          </button>

        </div>

      </section>

      {/* =========================
          TEACHING TOOLS
          ========================= */}

      <section className="teacher-dashboard-section">

        <div className="teacher-dashboard-section-heading">

          <div>

            <span>
              QUICK ACCESS
            </span>

            <h3>
              Teaching Tools
            </h3>

            <p>
              Access the tools used during classroom activities.
            </p>

          </div>

        </div>

        <div className="teacher-dashboard-tools-grid">

          {/* ASSIGN ACTIVITY */}

          <button
            type="button"
            className="teacher-dashboard-tool-card"
            onClick={() =>
              navigate(
                "/teacher/assign-activity"
              )
            }
          >

            <div className="teacher-dashboard-tool-icon">
              <AssignmentIcon />
            </div>

            <div>

              <strong>
                Assign Activity
              </strong>

              <span>
                Assign to one learner or a whole section.
              </span>

            </div>

            <ArrowIcon />

          </button>

          {/* LINK BOARD */}

          <button
            type="button"
            className="teacher-dashboard-tool-card"
            onClick={() =>
              navigate(
                "/teacher/boards"
              )
            }
          >

            <div className="teacher-dashboard-tool-icon">
              <BoardIcon />
            </div>

            <div>

              <strong>
                Link Smart Board
              </strong>

              <span>
                Link and manage Smart Analyzer Boards.
              </span>

            </div>

            <ArrowIcon />

          </button>

          {/* LIVE SESSION */}

          <button
            type="button"
            className="teacher-dashboard-tool-card"
            onClick={() =>
              navigate(
                "/teacher/live-sessions"
              )
            }
          >

            <div className="teacher-dashboard-tool-icon">
              <PulseIcon />
            </div>

            <div>

              <strong>
                Monitor Live Session
              </strong>

              <span>
                {activeSessionCount >
                0
                  ? `${activeSessionCount} active session${
                      activeSessionCount ===
                      1
                        ? ""
                        : "s"
                    } now.`
                  : "View current Smart Board learning sessions."}
              </span>

            </div>

            <ArrowIcon />

          </button>

          {/* SECTIONS */}

          <button
            type="button"
            className="teacher-dashboard-tool-card"
            onClick={() =>
              navigate(
                "/teacher/sections"
              )
            }
          >

            <div className="teacher-dashboard-tool-icon">
              <SectionsIcon />
            </div>

            <div>

              <strong>
                Manage Sections
              </strong>

              <span>
                Organize school years, Grade 1 and Grade 2 sections.
              </span>

            </div>

            <ArrowIcon />

          </button>

          {/* GUARDIAN REQUESTS */}

          <button
            type="button"
            className="teacher-dashboard-tool-card"
            onClick={() =>
              navigate(
                "/teacher/guardian-requests"
              )
            }
          >

            <div className="teacher-dashboard-tool-icon">
              <GuardianIcon />
            </div>

            <div>

              <strong>
                Guardian Requests
              </strong>

              <span>
                {pendingGuardianCount >
                0
                  ? `${pendingGuardianCount} request${
                      pendingGuardianCount ===
                      1
                        ? ""
                        : "s"
                    } waiting for review.`
                  : "Review learner access requests."}
              </span>

            </div>

            <ArrowIcon />

          </button>

        </div>

      </section>

    </TeacherLayout>
  );
}

export default TeacherDashboardPage;