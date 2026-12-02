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
  onSnapshot,
  query,
  where,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  cleanupExpiredTrashedActivities,
  permanentlyDeleteActivity,
  setActivityTrashed,
} from "../services/activityTrash";

import "./TeacherActivitiesPage.css";

type TopicKey =
  | "addition"
  | "subtraction"
  | "numberSense";

interface Activity {
  id: string;

  teacherId: string;

  title: string;

  description: string;

  topic: string;

  grade: string;

  difficulty: string;

  minNumber: number;
  maxNumber: number;

  questionCount: number;

  status: string;

  libraryVisible: boolean;

  trashed: boolean;

  createdAt:
    | Timestamp
    | null;

  trashedAt:
    | Timestamp
    | null;
}

interface TopicDefinition {
  key: TopicKey;

  title: string;

  symbol: string;

  description: string;
}

type ActivityConfirmationAction =
  | "trash"
  | "restore"
  | "delete";

interface ActivityConfirmationState {
  activity: Activity;

  action:
    ActivityConfirmationAction;
}

const TOPICS:
  TopicDefinition[] = [
    {
      key:
        "addition",

      title:
        "Addition",

      symbol:
        "+",

      description:
        "Addition activities and number combinations.",
    },

    {
      key:
        "subtraction",

      title:
        "Subtraction",

      symbol:
        "−",

      description:
        "Subtraction activities and number differences.",
    },

    {
      key:
        "numberSense",

      title:
        "Number Sense",

      symbol:
        "123",

      description:
        "Number recognition, comparison, before and after.",
    },
  ];

function normalizeTopic(
  topic: string
): TopicKey | null {
  const normalized =
    topic
      .trim()
      .toLowerCase()
      .replace(
        /[^a-z]/g,
        ""
      );

  if (
    normalized ===
    "addition"
  ) {
    return "addition";
  }

  if (
    normalized ===
    "subtraction"
  ) {
    return "subtraction";
  }

  if (
    normalized ===
    "numbersense"
  ) {
    return "numberSense";
  }

  return null;
}

function difficultyLabel(
  difficulty: string
): string {
  switch (
    difficulty
      .trim()
      .toLowerCase()
  ) {
    case "easy":
      return "Easy";

    case "average":
      return "Average";

    case "difficult":
      return "Difficult";

    default:
      return (
        difficulty ||
        "—"
      );
  }
}

function gradeLabel(
  grade: string
): string {
  const normalized =
    grade
      .trim()
      .toLowerCase();

  if (
    normalized ===
      "1" ||
    normalized ===
      "grade 1"
  ) {
    return "Grade 1";
  }

  if (
    normalized ===
      "2" ||
    normalized ===
      "grade 2"
  ) {
    return "Grade 2";
  }

  return (
    grade ||
    "—"
  );
}

function formatDate(
  timestamp:
    | Timestamp
    | null
): string {
  if (!timestamp) {
    return "Date unavailable";
  }

  return timestamp
    .toDate()
    .toLocaleDateString(
      "en-US",
      {
        month:
          "short",

        day:
          "numeric",

        year:
          "numeric",
      }
    );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M3 6h18" />

      <path d="M8 6V4h8v2" />

      <path d="M19 6 18 20H6L5 6" />

      <path d="M10 10v6" />

      <path d="M14 10v6" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />

      <path d="M3 4v6h6" />

      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function TeacherActivitiesPage() {
  const navigate =
    useNavigate();

  const [
    activities,
    setActivities,
  ] =
    useState<
      Activity[]
    >([]);

  const [
    search,
    setSearch,
  ] =
    useState("");

  const [
    selectedTopic,
    setSelectedTopic,
  ] =
    useState<
      TopicKey | null
    >(
      null
    );

  const [
    showingTrash,
    setShowingTrash,
  ] =
    useState(false);

  const [
    busyActivityId,
    setBusyActivityId,
  ] =
    useState<
      string | null
    >(
      null
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    confirmation,
    setConfirmation,
  ] =
    useState<
      ActivityConfirmationState | null
    >(
      null
    );

  /*
   * =========================
   * LOAD + APP CLEANUP
   * =========================
   */

  useEffect(() => {
    let unsubscribeActivities:
      | (() => void)
      | undefined;

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,
        (
          user
        ) => {
          if (!user) {
            navigate("/");

            return;
          }

          setLoading(
            true
          );

          /*
           * App-triggered cleanup.
           *
           * No scheduled job,
           * Cloud Function, or Blaze
           * service is used.
           */
          void cleanupExpiredTrashedActivities(
            user.uid
          ).catch(
            (
              cleanupError
            ) => {
              console.error(
                "Trash cleanup could not run:",
                cleanupError
              );
            }
          );

          const activitiesQuery =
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
            );

          unsubscribeActivities =
            onSnapshot(
              activitiesQuery,

              (
                snapshot
              ) => {
                const list =
                  snapshot.docs
                    .map(
                      (
                        activityDocument
                      ): Activity => {
                        const data =
                          activityDocument.data();

                        return {
                          id:
                            activityDocument.id,

                          teacherId:
                            String(
                              data.teacherId ??
                                ""
                            ),

                          title:
                            String(
                              data.title ??
                                ""
                            ),

                          description:
                            String(
                              data.description ??
                                ""
                            ),

                          topic:
                            String(
                              data.topic ??
                                ""
                            ),

                          grade:
                            String(
                              data.grade ??
                                ""
                            ),

                          difficulty:
                            String(
                              data.difficulty ??
                                ""
                            ),

                          minNumber:
                            Number(
                              data.minNumber ??
                                0
                            ),

                          maxNumber:
                            Number(
                              data.maxNumber ??
                                0
                            ),

                          questionCount:
                            Number(
                              data.questionCount ??
                                0
                            ),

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

                          createdAt:
                            data.createdAt ??
                            null,

                          trashedAt:
                            data.trashedAt ??
                            null,
                        };
                      }
                    )
                    .filter(
                      (
                        activity
                      ) =>
                        activity.libraryVisible
                    )
                    .sort(
                      (
                        first,
                        second
                      ) =>
                        first.title.localeCompare(
                          second.title,
                          undefined,
                          {
                            sensitivity:
                              "base",
                          }
                        )
                    );

                setActivities(
                  list
                );

                setLoading(
                  false
                );

                setError(
                  ""
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load activities:",
                  snapshotError
                );

                setError(
                  "Could not load activities."
                );

                setLoading(
                  false
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeActivities?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * LIBRARY / TRASH
   * =========================
   */

  const visibleActivities =
    useMemo(
      () =>
        activities.filter(
          (
            activity
          ) =>
            activity.trashed ===
            showingTrash
        ),
      [
        activities,
        showingTrash,
      ]
    );

  const trashCount =
    useMemo(
      () =>
        activities.filter(
          (
            activity
          ) =>
            activity.trashed
        ).length,
      [
        activities,
      ]
    );

  const selectedTopicDefinition =
    useMemo(
      () =>
        TOPICS.find(
          (
            topic
          ) =>
            topic.key ===
            selectedTopic
        ) ??
        null,
      [
        selectedTopic,
      ]
    );

  /*
   * =========================
   * TOPIC COUNTS
   * =========================
   */

  const topicCount = (
    topic:
      TopicKey
  ) =>
    visibleActivities.filter(
      (
        activity
      ) =>
        normalizeTopic(
          activity.topic
        ) ===
        topic
    ).length;

  /*
   * =========================
   * SELECTED TOPIC
   * =========================
   */

  const selectedActivities =
    useMemo(
      () => {
        if (
          !selectedTopic
        ) {
          return [];
        }

        const normalizedSearch =
          search
            .trim()
            .toLowerCase();

        return visibleActivities.filter(
          (
            activity
          ) => {
            if (
              normalizeTopic(
                activity.topic
              ) !==
              selectedTopic
            ) {
              return false;
            }

            if (
              !normalizedSearch
            ) {
              return true;
            }

            return [
              activity.title,
              activity.description,
              activity.grade,
              activity.difficulty,
            ]
              .join(" ")
              .toLowerCase()
              .includes(
                normalizedSearch
              );
          }
        );
      },
      [
        visibleActivities,
        selectedTopic,
        search,
      ]
    );

  /*
   * =========================
   * OPEN CONFIRMATION
   * =========================
   */

  const handleTrashChange =
    (
      activity:
        Activity,
      trash: boolean
    ) => {
      setError(
        ""
      );

      setConfirmation({
        activity,

        action:
          trash
            ? "trash"
            : "restore",
      });
    };

  const handlePermanentDelete =
    (
      activity:
        Activity
    ) => {
      setError(
        ""
      );

      setConfirmation({
        activity,

        action:
          "delete",
      });
    };

  /*
   * =========================
   * CLOSE CONFIRMATION
   * =========================
   */

  const closeConfirmation =
    () => {
      if (
        confirmation &&
        busyActivityId ===
          confirmation.activity.id
      ) {
        return;
      }

      setConfirmation(
        null
      );
    };

  /*
   * =========================
   * EXECUTE CONFIRMATION
   * =========================
   */

  const executeConfirmation =
    async () => {
      if (
        !confirmation
      ) {
        return;
      }

      const {
        activity,
        action,
      } =
        confirmation;

      try {
        setBusyActivityId(
          activity.id
        );

        setError(
          ""
        );

        if (
          action ===
          "trash"
        ) {
          await setActivityTrashed(
            activity.id,
            true
          );
        }

        if (
          action ===
          "restore"
        ) {
          await setActivityTrashed(
            activity.id,
            false
          );
        }

        if (
          action ===
          "delete"
        ) {
          await permanentlyDeleteActivity(
            activity.id
          );
        }

        setConfirmation(
          null
        );
      } catch (
        actionError
      ) {
        console.error(
          action ===
          "delete"
            ? "Could not permanently remove activity:"
            : "Could not update activity:",
          actionError
        );

        setError(
          actionError instanceof
          Error
            ? actionError.message
            : action ===
                "delete"
              ? "Could not permanently remove activity."
              : "Could not update activity."
        );

        setConfirmation(
          null
        );
      } finally {
        setBusyActivityId(
          null
        );
      }
    };

  /*
   * =========================
   * SWITCH LIBRARY / TRASH
   * =========================
   */

  const toggleTrash =
    () => {
      setShowingTrash(
        (
          current
        ) =>
          !current
      );

      setSelectedTopic(
        null
      );

      setSearch(
        ""
      );

      setError(
        ""
      );

      setConfirmation(
        null
      );
    };

  /*
   * =========================
   * MODAL CONTENT
   * =========================
   */

  const confirmationContent =
    confirmation
      ? (() => {
          const activityTitle =
            confirmation.activity.title.trim() ||
            "Untitled Activity";

          if (
            confirmation.action ===
            "trash"
          ) {
            return {
              variant:
                "danger",

              icon:
                <TrashIcon />,

              eyebrow:
                "MOVE TO TRASH",

              title:
                `Move "${activityTitle}" to Trash?`,

              description:
                "The activity will no longer be available for new assignments.",

              note:
                "Existing completed results and history will remain saved. You can restore this activity from Trash.",

              cancelLabel:
                "Keep Activity",

              confirmLabel:
                "Move to Trash",
            };
          }

          if (
            confirmation.action ===
            "restore"
          ) {
            return {
              variant:
                "restore",

              icon:
                <RestoreIcon />,

              eyebrow:
                "RESTORE ACTIVITY",

              title:
                `Restore "${activityTitle}"?`,

              description:
                "This activity will return to the Activity Library.",

              note:
                "Teachers will be able to use it for new assignments again. Existing results and history remain unchanged.",

              cancelLabel:
                "Keep in Trash",

              confirmLabel:
                "Restore Activity",
            };
          }

          return {
            variant:
              "danger",

            icon:
              <TrashIcon />,

            eyebrow:
              "REMOVE PERMANENTLY",

            title:
              `Remove "${activityTitle}" permanently?`,

            description:
              "This activity will be removed and cannot be restored.",

            note:
              "Existing completed assignments, results, sessions, and history will remain saved.",

            cancelLabel:
              "Keep Activity",

            confirmLabel:
              "Remove Permanently",
          };
        })()
      : null;

  return (
    <TeacherLayout>

      {/* =========================
          HEADER
          ========================= */}

      <div className="teacher-activities-heading">

        <div>

          <span className="teacher-activities-eyebrow">
            ACTIVITY MANAGEMENT
          </span>

          <h2>
            {showingTrash
              ? "Activity Trash"
              : "Activity Library"}
          </h2>

          <p>
            {showingTrash
              ? "Restore activities or remove old activities permanently."
              : "Choose a mathematics topic to manage its activities."}
          </p>

        </div>

        <div className="teacher-activities-heading-actions">

          <button
            type="button"
            className="teacher-activities-trash-toggle"
            onClick={
              toggleTrash
            }
          >
            {showingTrash
              ? "← Back to Library"
              : `Trash (${trashCount})`}
          </button>

          {!showingTrash && (
            <button
              type="button"
              className="teacher-activities-create"
              onClick={() =>
                navigate(
                  "/teacher/activities/create"
                )
              }
            >
              + Create Activity
            </button>
          )}

        </div>

      </div>

      {error && (
        <div
          className="teacher-activities-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="teacher-activities-loading">
          Loading activities...
        </div>
      )}

      {!loading && (
        <>

          {/* =========================
              TOPIC CARDS
              ========================= */}

          <section className="teacher-activities-topic-section">

            <div className="teacher-activities-topic-heading">

              <div>

                <span>
                  TOPICS
                </span>

                <h3>
                  Choose a Topic
                </h3>

                <p>
                  Select a topic to view its activities.
                </p>

              </div>

            </div>

            <div className="teacher-activities-topic-grid">

              {TOPICS.map(
                (
                  topic
                ) => {
                  const count =
                    topicCount(
                      topic.key
                    );

                  const active =
                    selectedTopic ===
                    topic.key;

                  return (
                    <button
                      key={
                        topic.key
                      }
                      type="button"
                      className={
                        active
                          ? "teacher-activities-topic-card active"
                          : "teacher-activities-topic-card"
                      }
                      onClick={() => {
                        setSelectedTopic(
                          topic.key
                        );

                        setSearch(
                          ""
                        );

                        setError(
                          ""
                        );
                      }}
                    >

                      <div className="teacher-activities-topic-symbol">
                        {
                          topic.symbol
                        }
                      </div>

                      <div className="teacher-activities-topic-content">

                        <h4>
                          {
                            topic.title
                          }
                        </h4>

                        <p>
                          {
                            topic.description
                          }
                        </p>

                      </div>

                      <div className="teacher-activities-topic-count">

                        <strong>
                          {
                            count
                          }
                        </strong>

                        <span>
                          {showingTrash
                            ? "in trash"
                            : count ===
                                1
                              ? "activity"
                              : "activities"}
                        </span>

                      </div>

                    </button>
                  );
                }
              )}

            </div>

          </section>

          {/* =========================
              SELECT TOPIC EMPTY STATE
              ========================= */}

          {!selectedTopic && (
            <section className="teacher-activities-select-topic">

              <div className="teacher-activities-select-topic-icon">
                ∑
              </div>

              <h3>
                Select a topic
              </h3>

              <p>
                Choose Addition, Subtraction, or Number Sense above.
              </p>

            </section>
          )}

          {/* =========================
              SELECTED TOPIC
              ========================= */}

          {selectedTopic &&
            selectedTopicDefinition && (
            <section className="teacher-activities-list-section">

              <div className="teacher-activities-list-heading">

                <div>

                  <button
                    type="button"
                    className="teacher-activities-topic-back"
                    onClick={() => {
                      setSelectedTopic(
                        null
                      );

                      setSearch(
                        ""
                      );
                    }}
                  >
                    ← All Topics
                  </button>

                  <span>
                    {showingTrash
                      ? "TRASH"
                      : "ACTIVITY LIBRARY"}
                  </span>

                  <h3>
                    {
                      selectedTopicDefinition.title
                    }{" "}
                    Activities
                  </h3>

                  <p>
                    {showingTrash
                      ? `Activities from ${selectedTopicDefinition.title} currently in Trash.`
                      : `Manage ${selectedTopicDefinition.title.toLowerCase()} activities.`}
                  </p>

                </div>

                <div className="teacher-activities-search">

                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <circle
                      cx="11"
                      cy="11"
                      r="7"
                    />

                    <path d="m20 20-3.6-3.6" />
                  </svg>

                  <input
                    type="search"
                    placeholder="Search activities..."
                    value={
                      search
                    }
                    onChange={(
                      event
                    ) =>
                      setSearch(
                        event.target.value
                      )
                    }
                  />

                </div>

              </div>

              {/* =========================
                  EMPTY TOPIC
                  ========================= */}

              {selectedActivities.length ===
                0 && (
                <div className="teacher-activities-empty">

                  <h4>
                    {search
                      ? "No matching activities"
                      : showingTrash
                        ? "No activities in Trash"
                        : "No activities yet"}
                  </h4>

                  <p>
                    {search
                      ? "Try another search."
                      : showingTrash
                        ? `There are no ${selectedTopicDefinition.title} activities in Trash.`
                        : `Create your first ${selectedTopicDefinition.title} activity.`}
                  </p>

                  {!showingTrash &&
                    !search && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          "/teacher/activities/create"
                        )
                      }
                    >
                      Create Activity
                    </button>
                  )}

                </div>
              )}

              {/* =========================
                  ACTIVITY CARDS
                  ========================= */}

              {selectedActivities.length >
                0 && (
                <div className="teacher-activities-grid">

                  {selectedActivities.map(
                    (
                      activity
                    ) => {
                      const busy =
                        busyActivityId ===
                        activity.id;

                      return (
                        <article
                          key={
                            activity.id
                          }
                          className="teacher-activity-card"
                        >

                          <div className="teacher-activity-card-header">

                            <div>

                              <h4>
                                {
                                  activity.title ||
                                  "Untitled Activity"
                                }
                              </h4>

                              {activity.description && (
                                <p>
                                  {
                                    activity.description
                                  }
                                </p>
                              )}

                            </div>

                            <span
                              className={`teacher-activity-status ${
                                showingTrash
                                  ? "trash"
                                  : normalizeStatus(
                                      activity.status
                                    )
                              }`}
                            >
                              {showingTrash
                                ? "In Trash"
                                : normalizeStatus(
                                      activity.status
                                    ) ===
                                    "active"
                                  ? "Active"
                                  : activity.status}
                            </span>

                          </div>

                          <div className="teacher-activity-meta">

                            <div>

                              <span>
                                GRADE
                              </span>

                              <strong>
                                {gradeLabel(
                                  activity.grade
                                )}
                              </strong>

                            </div>

                            <div>

                              <span>
                                DIFFICULTY
                              </span>

                              <strong>
                                {difficultyLabel(
                                  activity.difficulty
                                )}
                              </strong>

                            </div>

                            <div>

                              <span>
                                RANGE
                              </span>

                              <strong>
                                {
                                  activity.minNumber
                                }
                                –
                                {
                                  activity.maxNumber
                                }
                              </strong>

                            </div>

                            <div>

                              <span>
                                QUESTIONS
                              </span>

                              <strong>
                                {
                                  activity.questionCount
                                }
                              </strong>

                            </div>

                          </div>

                          <div className="teacher-activity-card-footer">

                            <span>
                              {showingTrash
                                ? activity.trashedAt
                                  ? `Moved to Trash ${formatDate(
                                      activity.trashedAt
                                    )}`
                                  : "Trash retention date initializing"
                                : `Created ${formatDate(
                                    activity.createdAt
                                  )}`}
                            </span>

                            {!showingTrash ? (
                              <div className="teacher-activity-actions">

                                <button
                                  type="button"
                                  disabled={
                                    busy
                                  }
                                  onClick={() =>
                                    navigate(
                                      `/teacher/activities/${activity.id}`
                                    )
                                  }
                                >
                                  Manage
                                </button>

                                <button
                                  type="button"
                                  className="danger"
                                  disabled={
                                    busy
                                  }
                                  onClick={() => {
                                    handleTrashChange(
                                      activity,
                                      true
                                    );
                                  }}
                                >
                                  {busy
                                    ? "Updating..."
                                    : "Move to Trash"}
                                </button>

                              </div>
                            ) : (
                              <div className="teacher-activity-actions">

                                <button
                                  type="button"
                                  className="restore"
                                  disabled={
                                    busy
                                  }
                                  onClick={() => {
                                    handleTrashChange(
                                      activity,
                                      false
                                    );
                                  }}
                                >
                                  {busy
                                    ? "Updating..."
                                    : "Restore"}
                                </button>

                                <button
                                  type="button"
                                  className="danger"
                                  disabled={
                                    busy
                                  }
                                  onClick={() => {
                                    handlePermanentDelete(
                                      activity
                                    );
                                  }}
                                >
                                  {busy
                                    ? "Removing..."
                                    : "Remove permanently"}
                                </button>

                              </div>
                            )}

                          </div>

                        </article>
                      );
                    }
                  )}

                </div>
              )}

            </section>
          )}

        </>
      )}

      {/* =========================
          CUSTOM ACTIVITY MODAL
          ========================= */}

      {confirmation &&
        confirmationContent && (
        <div
          className="teacher-activity-modal-backdrop"
          role="presentation"
          onMouseDown={(
            event
          ) => {
            if (
              event.target ===
              event.currentTarget
            ) {
              closeConfirmation();
            }
          }}
        >

          <div
            className={`teacher-activity-modal ${confirmationContent.variant}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="activity-confirmation-title"
          >

            <div className="teacher-activity-modal-icon">
              {
                confirmationContent.icon
              }
            </div>

            <span className="teacher-activity-modal-eyebrow">
              {
                confirmationContent.eyebrow
              }
            </span>

            <h3 id="activity-confirmation-title">
              {
                confirmationContent.title
              }
            </h3>

            <p className="teacher-activity-modal-description">
              {
                confirmationContent.description
              }
            </p>

            <div className="teacher-activity-modal-note">
              {
                confirmationContent.note
              }
            </div>

            <div className="teacher-activity-modal-actions">

              <button
                type="button"
                className="teacher-activity-modal-cancel"
                disabled={
                  busyActivityId ===
                  confirmation.activity.id
                }
                onClick={
                  closeConfirmation
                }
              >
                {
                  confirmationContent.cancelLabel
                }
              </button>

              <button
                type="button"
                className={`teacher-activity-modal-confirm ${confirmationContent.variant}`}
                disabled={
                  busyActivityId ===
                  confirmation.activity.id
                }
                onClick={() => {
                  void executeConfirmation();
                }}
              >
                {busyActivityId ===
                confirmation.activity.id
                  ? confirmation.action ===
                      "delete"
                    ? "Removing..."
                    : "Updating..."
                  : confirmationContent.confirmLabel}
              </button>

            </div>

          </div>

        </div>
      )}

    </TeacherLayout>
  );
}

function normalizeStatus(
  value: string
): string {
  return value
    .trim()
    .toLowerCase();
}

export default TeacherActivitiesPage;