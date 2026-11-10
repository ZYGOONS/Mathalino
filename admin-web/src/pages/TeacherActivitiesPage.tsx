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
   * TRASH / RESTORE
   * =========================
   */

  const handleTrashChange =
    async (
      activity:
        Activity,
      trash: boolean
    ) => {
      const confirmed =
        window.confirm(
          trash
            ? `Move "${activity.title}" to Trash?\n\nThe activity will no longer be available for new assignments. Existing completed results and history will remain.`
            : `Restore "${activity.title}" to the Activity Library?`
        );

      if (
        !confirmed
      ) {
        return;
      }

      try {
        setBusyActivityId(
          activity.id
        );

        setError(
          ""
        );

        await setActivityTrashed(
          activity.id,
          trash
        );
      } catch (
        trashError
      ) {
        console.error(
          "Could not update activity:",
          trashError
        );

        setError(
          trashError instanceof
          Error
            ? trashError.message
            : "Could not update activity."
        );
      } finally {
        setBusyActivityId(
          null
        );
      }
    };

  /*
   * =========================
   * REMOVE PERMANENTLY
   * =========================
   */

  const handlePermanentDelete =
    async (
      activity:
        Activity
    ) => {
      const confirmed =
        window.confirm(
          `Remove "${activity.title}" permanently?\n\nThe activity document will be removed and cannot be restored. Existing completed assignments, results, sessions, and history will remain saved.`
        );

      if (
        !confirmed
      ) {
        return;
      }

      try {
        setBusyActivityId(
          activity.id
        );

        setError(
          ""
        );

        await permanentlyDeleteActivity(
          activity.id
        );
      } catch (
        deleteError
      ) {
        console.error(
          "Could not permanently remove activity:",
          deleteError
        );

        setError(
          deleteError instanceof
          Error
            ? deleteError.message
            : "Could not permanently remove activity."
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
    };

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
              SELECT A TOPIC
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

                          {/* No repeated topic heading here. */}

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
                                    void handleTrashChange(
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
                                    void handleTrashChange(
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
                                    void handlePermanentDelete(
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