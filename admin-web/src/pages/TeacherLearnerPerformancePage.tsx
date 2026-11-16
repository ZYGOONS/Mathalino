import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
  useParams,
} from "react-router";

import {
  onAuthStateChanged,
} from "firebase/auth";

import {
  collection,
  doc,
  getDoc,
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
  reviewRecommendation,
  type AdaptiveRecommendation,
  type RecommendationQuestion,
} from "../services/recommendationReview";

import "./TeacherLearnerPerformancePage.css";

interface Learner {
  id: string;

  firstName: string;
  lastName: string;

  grade: string;
  section: string;
}

interface Assignment {
  id: string;

  teacherId: string;
  learnerId: string;

  activityTitle: string;

  topic: string;
  difficulty: string;

  status: string;

  score:
    | number
    | null;

  totalQuestions:
    | number
    | null;

  masteryPercent:
    | number
    | null;

  completedAt:
    | Timestamp
    | null;
}

interface TopicPerformance {
  topic: string;

  percentage:
    | number
    | null;

  completedCount: number;

  level: string;
}

const SUPPORTED_TOPICS = [
  "Number Sense",
  "Addition",
  "Subtraction",
];

function masteryLevel(
  percentage: number
): string {
  if (
    percentage <
    60
  ) {
    return "Low";
  }

  if (
    percentage <
    80
  ) {
    return "Developing";
  }

  return "High";
}

function roundedAverage(
  values: number[]
):
  | number
  | null {
  if (
    values.length ===
    0
  ) {
    return null;
  }

  return Math.round(
    values.reduce(
      (
        total,
        value
      ) =>
        total +
        value,
      0
    ) /
      values.length
  );
}

function fullName(
  learner:
    Learner | null
): string {
  if (!learner) {
    return "";
  }

  return [
    learner.firstName,
    learner.lastName,
  ]
    .filter(Boolean)
    .join(" ");
}

function formatDate(
  timestamp:
    Timestamp | null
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

function capitalized(
  value: string
): string {
  if (!value) {
    return "—";
  }

  return (
    value
      .charAt(0)
      .toUpperCase() +
    value.slice(1)
  );
}

function recommendationStatus(
  status: string
): string {
  switch (status) {
    case "approved":
      return "APPROVED";

    case "adjusted":
      return "ADJUSTED AND APPROVED";

    case "dismissed":
      return "DISMISSED";

    default:
      return "PENDING REVIEW";
  }
}

function normalizeDifficulty(
  value: string
): string {
  switch (
    value
      .trim()
      .toLowerCase()
  ) {
    case "average":
      return "average";

    case "difficult":
      return "difficult";

    default:
      return "easy";
  }
}

function difficultyRank(
  value: string
): number {
  switch (
    normalizeDifficulty(
      value
    )
  ) {
    case "average":
      return 1;

    case "difficult":
      return 2;

    default:
      return 0;
  }
}

function recommendationResultSummary(
  assignments:
    Assignment[],
  topic: string
): string {
  const scored =
    assignments.filter(
      (
        assignment
      ) =>
        assignment.status
          .toLowerCase() ===
          "completed" &&
        assignment.topic
          .toLowerCase() ===
          topic.toLowerCase() &&
        assignment.score !==
          null &&
        assignment.totalQuestions !==
          null &&
        assignment.totalQuestions >
          0 &&
        assignment.score >=
          0 &&
        assignment.score <=
          assignment.totalQuestions
    );

  if (
    scored.length ===
    0
  ) {
    return "Scored results are unavailable.";
  }

  const correct =
    scored.reduce(
      (
        total,
        assignment
      ) =>
        total +
        (
          assignment.score ??
          0
        ),
      0
    );

  const questions =
    scored.reduce(
      (
        total,
        assignment
      ) =>
        total +
        (
          assignment.totalQuestions ??
          0
        ),
      0
    );

  return `${correct} of ${questions} correct across ${scored.length} ${scored.length === 1 ? "activity" : "activities"}, including retries.`;
}

function recommendationFirstTryText(
  recommendation:
    AdaptiveRecommendation,
  sourceAssignment:
    Assignment | null
): string {
  if (
    !sourceAssignment ||
    sourceAssignment.totalQuestions ===
      null ||
    sourceAssignment.totalQuestions <=
      0
  ) {
    return "First-try results are unavailable.";
  }

  const match =
    recommendation.evidence.match(
      /(?:^|;)\s*(\d+)\s+were correct on the first attempt\./i
    );

  if (
    !match
  ) {
    return "First-try results are unavailable.";
  }

  const firstTryCorrect =
    Number(
      match[1]
    );

  if (
    !Number.isInteger(
      firstTryCorrect
    ) ||
    firstTryCorrect <
      0 ||
    firstTryCorrect >
      sourceAssignment.totalQuestions
  ) {
    return "First-try results are unavailable.";
  }

  const percentage =
    Math.trunc(
      (
        firstTryCorrect *
        100
      ) /
        sourceAssignment.totalQuestions
    );

  return `${percentage}% correct on the first try.`;
}

function recommendationHasEnoughPractice(
  recommendation:
    AdaptiveRecommendation,
  assignments:
    Assignment[]
): boolean {
  const evidence =
    assignments.filter(
      (
        assignment
      ) =>
        assignment.status
          .toLowerCase() ===
          "completed" &&
        assignment.topic
          .toLowerCase() ===
          recommendation.topic
            .toLowerCase() &&
        normalizeDifficulty(
          assignment.difficulty
        ) ===
          normalizeDifficulty(
            recommendation.currentDifficulty
          ) &&
        assignment.score !==
          null &&
        assignment.totalQuestions !==
          null &&
        assignment.totalQuestions >
          0 &&
        assignment.score >=
          0 &&
        assignment.score <=
          assignment.totalQuestions
    );

  const evidenceQuestions =
    evidence.reduce(
      (
        total,
        assignment
      ) =>
        total +
        (
          assignment.totalQuestions ??
          0
        ),
      0
    );

  const sourceAssignment =
    assignments.find(
      (
        assignment
      ) =>
        assignment.id ===
        recommendation.sourceAssignmentId
    ) ??
    null;

  return (
    evidence.length >=
      2 &&
    evidenceQuestions >=
      10 &&
    (
      sourceAssignment
        ?.totalQuestions ??
      0
    ) >=
      5
  );
}

function recommendationNextStep(
  recommendation:
    AdaptiveRecommendation,
  enoughPractice:
    boolean
): string {
  const current =
    difficultyRank(
      recommendation.currentDifficulty
    );

  const next =
    difficultyRank(
      recommendation.recommendedDifficulty
    );

  if (
    next >
    current
  ) {
    return "Ready for a harder level.";
  }

  if (
    next <
    current
  ) {
    return "Try an easier level to build basic skills.";
  }

  if (
    recommendation.masteryPercent >=
      80 &&
    !enoughPractice
  ) {
    return "Complete more activities before changing levels.";
  }

  return "Keep this level and practice more.";
}

function recommendationFromData(
  id: string,
  data:
    Record<
      string,
      unknown
    >
): AdaptiveRecommendation {
  return {
    id,

    teacherId:
      String(
        data.teacherId ??
          ""
      ),

    learnerId:
      String(
        data.learnerId ??
          ""
      ),

    sourceAssignmentId:
      String(
        data.sourceAssignmentId ??
          ""
      ),

    topic:
      String(
        data.topic ??
          ""
      ),

    masteryPercent:
      Number(
        data.masteryPercent ??
          0
      ),

    masteryLevel:
      String(
        data.masteryLevel ??
          ""
      ),

    currentDifficulty:
      String(
        data.currentDifficulty ??
          "easy"
      ),

    currentMinNumber:
      Number(
        data.currentMinNumber ??
          0
      ),

    currentMaxNumber:
      Number(
        data.currentMaxNumber ??
          10
      ),

    recommendedDifficulty:
      String(
        data.recommendedDifficulty ??
          "easy"
      ),

    recommendedMinNumber:
      Number(
        data.recommendedMinNumber ??
          0
      ),

    recommendedMaxNumber:
      Number(
        data.recommendedMaxNumber ??
          10
      ),

    questionCount:
      Number(
        data.questionCount ??
          0
      ),

    previewQuestions:
      Array.isArray(
        data.previewQuestions
      )
        ? data.previewQuestions as
            RecommendationQuestion[]
        : [],

    activityId:
      String(
        data.activityId ??
          ""
      ),

    assignmentId:
      String(
        data.assignmentId ??
          ""
      ),

    reason:
      String(
        data.reason ??
          ""
      ),

    evidence:
      String(
        data.evidence ??
          ""
      ),

    status:
      String(
        data.status ??
          "pending"
      ),
  };
}

function TeacherLearnerPerformancePage() {
  const navigate =
    useNavigate();

  const {
    learnerId,
  } =
    useParams<{
      learnerId: string;
    }>();

  const [
    learner,
    setLearner,
  ] =
    useState<Learner | null>(
      null
    );

  const [
    assignments,
    setAssignments,
  ] =
    useState<
      Assignment[]
    >([]);

  const [
    recommendations,
    setRecommendations,
  ] =
    useState<
      AdaptiveRecommendation[]
    >([]);

  const [
    selectedTopic,
    setSelectedTopic,
  ] =
    useState(
      "Addition"
    );

  const [
    previewOpen,
    setPreviewOpen,
  ] =
    useState(false);

  const [
    whyOpen,
    setWhyOpen,
  ] =
    useState(false);

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    reviewing,
    setReviewing,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    success,
    setSuccess,
  ] =
    useState("");

  useEffect(() => {
    if (!learnerId) {
      navigate(
        "/teacher/learners"
      );

      return;
    }

    let unsubscribeAssignments:
      | (() => void)
      | undefined;

    let unsubscribeRecommendations:
      | (() => void)
      | undefined;

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,
        async (
          user
        ) => {
          if (!user) {
            navigate("/");

            return;
          }

          try {
            setLoading(
              true
            );

            const learnerSnapshot =
              await getDoc(
                doc(
                  db,
                  "learners",
                  learnerId
                )
              );

            if (
              !learnerSnapshot.exists()
            ) {
              throw new Error(
                "Learner was not found."
              );
            }

            const learnerData =
              learnerSnapshot.data();

            if (
              learnerData.teacherId !==
              user.uid
            ) {
              throw new Error(
                "This learner does not belong to your account."
              );
            }

            setLearner({
              id:
                learnerSnapshot.id,

              firstName:
                learnerData.firstName ??
                "",

              lastName:
                learnerData.lastName ??
                "",

              grade:
                learnerData.grade ??
                "",

              section:
                learnerData.section ??
                "",
            });

            const assignmentsQuery =
              query(
                collection(
                  db,
                  "assignments"
                ),

                where(
                  "teacherId",
                  "==",
                  user.uid
                ),

                where(
                  "learnerId",
                  "==",
                  learnerId
                )
              );

            unsubscribeAssignments =
              onSnapshot(
                assignmentsQuery,
                (
                  snapshot
                ) => {
                  const list =
                    snapshot.docs.map(
                      (
                        assignmentDocument
                      ): Assignment => {
                        const data =
                          assignmentDocument.data();

                        return {
                          id:
                            assignmentDocument.id,

                          teacherId:
                            data.teacherId ??
                            "",

                          learnerId:
                            data.learnerId ??
                            "",

                          activityTitle:
                            data.activityTitle ??
                            "",

                          topic:
                            data.topic ??
                            "",

                          difficulty:
                            data.difficulty ??
                            "easy",

                          status:
                            data.status ??
                            "",

                          score:
                            data.score ===
                              null ||
                            data.score ===
                              undefined
                              ? null
                              : Number(
                                  data.score
                                ),

                          totalQuestions:
                            data.totalQuestions ===
                              null ||
                            data.totalQuestions ===
                              undefined
                              ? null
                              : Number(
                                  data.totalQuestions
                                ),

                          masteryPercent:
                            data.masteryPercent ===
                              null ||
                            data.masteryPercent ===
                              undefined
                              ? null
                              : Number(
                                  data.masteryPercent
                                ),

                          completedAt:
                            data.completedAt ??
                            null,
                        };
                      }
                    );

                  setAssignments(
                    list
                  );

                  setLoading(
                    false
                  );
                },
                (
                  assignmentError
                ) => {
                  console.error(
                    "Could not load learner performance:",
                    assignmentError
                  );

                  setError(
                    "Could not load learner performance."
                  );

                  setLoading(
                    false
                  );
                }
              );

            unsubscribeRecommendations =
              onSnapshot(
                collection(
                  db,
                  "recommendations",
                  learnerId,
                  "topics"
                ),
                (
                  snapshot
                ) => {
                  const list =
                    snapshot.docs
                      .map(
                        (
                          recommendationDocument
                        ) =>
                          recommendationFromData(
                            recommendationDocument.id,
                            recommendationDocument.data()
                          )
                      )
                      .filter(
                        (
                          recommendation
                        ) =>
                          recommendation.teacherId ===
                            user.uid &&
                          recommendation.learnerId ===
                            learnerId
                      );

                  setRecommendations(
                    list
                  );
                },
                (
                  recommendationError
                ) => {
                  console.error(
                    "Could not load recommendations:",
                    recommendationError
                  );

                  setError(
                    "Results loaded, but recommendations could not be loaded."
                  );
                }
              );
          } catch (
            loadError
          ) {
            console.error(
              "Could not load learner performance:",
              loadError
            );

            setError(
              loadError instanceof
              Error
                ? loadError.message
                : "Could not load learner performance."
            );

            setLoading(
              false
            );
          }
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeAssignments?.();

      unsubscribeRecommendations?.();
    };
  }, [
    learnerId,
    navigate,
  ]);

  useEffect(() => {
    setPreviewOpen(
      false
    );

    setWhyOpen(
      false
    );

    setError(
      ""
    );

    setSuccess(
      ""
    );
  }, [
    selectedTopic,
  ]);

  const completedAssignments =
    useMemo(
      () =>
        assignments
          .filter(
            (
              assignment
            ) =>
              assignment.status
                .toLowerCase() ===
                "completed"
          )
          .sort(
            (
              first,
              second
            ) =>
              (
                second.completedAt
                  ?.seconds ??
                0
              ) -
              (
                first.completedAt
                  ?.seconds ??
                0
              )
          ),
      [
        assignments,
      ]
    );

  const topics =
    useMemo<
      TopicPerformance[]
    >(
      () =>
        SUPPORTED_TOPICS.map(
          (
            topic
          ) => {
            const records =
              completedAssignments.filter(
                (
                  assignment
                ) =>
                  assignment.topic
                    .toLowerCase() ===
                  topic.toLowerCase()
              );

            const percentages =
              records
                .map(
                  (
                    assignment
                  ) =>
                    assignment.masteryPercent
                )
                .filter(
                  (
                    value
                  ): value is number =>
                    value !==
                    null
                );

            const percentage =
              roundedAverage(
                percentages
              );

            return {
              topic,

              percentage,

              completedCount:
                records.length,

              level:
                percentage ===
                null
                  ? "Not started"
                  : masteryLevel(
                      percentage
                    ),
            };
          }
        ),
      [
        completedAssignments,
      ]
    );

  const attemptedTopicPercentages =
    topics
      .map(
        (
          topic
        ) =>
          topic.percentage
      )
      .filter(
        (
          percentage
        ): percentage is number =>
          percentage !==
          null
      );

  const overallPercentage =
    roundedAverage(
      attemptedTopicPercentages
    );

  const overallLevel =
    overallPercentage ===
    null
      ? "Not started"
      : masteryLevel(
          overallPercentage
        );

  const attemptedTopics =
    attemptedTopicPercentages.length;

  const currentRecommendation =
    recommendations.find(
      (
        recommendation
      ) =>
        recommendation.topic ===
        selectedTopic
    ) ??
    null;

  const pendingRecommendations =
    recommendations.filter(
      (
        recommendation
      ) =>
        recommendation.status ===
        "pending"
    ).length;

  const recommendationSourceAssignment =
    currentRecommendation
      ? completedAssignments.find(
          (
            assignment
          ) =>
            assignment.id ===
            currentRecommendation.sourceAssignmentId
        ) ??
        null
      : null;

  const recommendationSummary =
    currentRecommendation
      ? recommendationResultSummary(
          completedAssignments,
          currentRecommendation.topic
        )
      : "";

  const recommendationFirstTry =
    currentRecommendation
      ? recommendationFirstTryText(
          currentRecommendation,
          recommendationSourceAssignment
        )
      : "";

  const recommendationEnoughPractice =
    currentRecommendation
      ? recommendationHasEnoughPractice(
          currentRecommendation,
          completedAssignments
        )
      : false;

  const recommendationStep =
    currentRecommendation
      ? recommendationNextStep(
          currentRecommendation,
          recommendationEnoughPractice
        )
      : "";

  const handleReview =
    async (
      decision:
        | "approved"
        | "dismissed"
    ) => {
      if (
        !currentRecommendation
      ) {
        return;
      }

      if (
        decision ===
          "approved" &&
        !previewOpen
      ) {
        setError(
          "Preview the questions before approving."
        );

        return;
      }

      try {
        setReviewing(
          true
        );

        setError(
          ""
        );

        setSuccess(
          ""
        );

        await reviewRecommendation(
          currentRecommendation,
          decision
        );

        if (
          decision ===
          "approved"
        ) {
          setSuccess(
            "Approved and assigned."
          );
        } else {
          setSuccess(
            "Recommendation dismissed."
          );
        }
      } catch (
        reviewError
      ) {
        console.error(
          "Could not review recommendation:",
          reviewError
        );

        setError(
          reviewError instanceof
          Error
            ? reviewError.message
            : "Could not review recommendation."
        );
      } finally {
        setReviewing(
          false
        );
      }
    };

  if (
    loading
  ) {
    return (
      <TeacherLayout>

        <div className="teacher-performance-loading">
          Loading performance...
        </div>

      </TeacherLayout>
    );
  }

  return (
    <TeacherLayout>

      <div className="teacher-performance-heading">

        <button
          type="button"
          className="teacher-performance-back"
          onClick={() =>
            navigate(
              `/teacher/learners/${learnerId}`
            )
          }
        >
          ← Learner Details
        </button>

        <span className="teacher-performance-eyebrow">
          LEARNER PERFORMANCE
        </span>

        <h2>
          {learner
            ? fullName(
                learner
              )
            : "Learner Performance"}
        </h2>

        {learner && (
          <p>
            {learner.grade ||
              "Grade not set"}

            {learner.section
              ? ` · Section ${learner.section}`
              : ""}
          </p>
        )}

      </div>

      {error && (
        <div
          className="teacher-performance-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          className="teacher-performance-success"
          role="status"
        >
          {success}
        </div>
      )}

      <section className="teacher-performance-overall">

        <span>
          OVERALL MASTERY
        </span>

        <strong>
          {overallPercentage ===
          null
            ? "Not started"
            : `${overallPercentage}%`}
        </strong>

        <p>
          {overallPercentage ===
          null
            ? "Complete an activity to see mastery."
            : `${overallLevel} · ${attemptedTopics} of ${SUPPORTED_TOPICS.length} topics attempted`}
        </p>

      </section>

      <div
        style={{
          marginTop:
            "18px",
        }}
      >

        <button
          type="button"
          className="teacher-performance-detailed-results"
          onClick={() =>
            navigate(
              `/teacher/learners/${learnerId}/recommendation-history`
            )
          }
        >
          Recommendation history
        </button>

        <button
          type="button"
          className="teacher-performance-detailed-results"
          onClick={() =>
            navigate(
              `/teacher/learners/${learnerId}/results`
            )
          }
        >
          View results
        </button>

      </div>

      <div className="teacher-performance-section-heading">

        <h3>
          Results
        </h3>

        <p>
          Average across completed activities.
        </p>

      </div>

      <section className="teacher-performance-topics">

        {topics.map(
          (
            topic
          ) => (
            <div
              key={
                topic.topic
              }
              className="teacher-performance-topic"
            >

              <div>

                <strong>
                  {
                    topic.topic
                  }
                </strong>

                <span>
                  {
                    topic.completedCount
                  }{" "}
                  completed{" "}
                  {topic.completedCount ===
                  1
                    ? "activity"
                    : "activities"}
                </span>

              </div>

              <div className="teacher-performance-topic-result">

                {topic.percentage ===
                null
                  ? "Not started"
                  : `${topic.percentage}% · ${topic.level}`}

              </div>

            </div>
          )
        )}

      </section>

      <div className="teacher-performance-section-heading recommendation">

        <div>

          <h3>
            Next step
          </h3>

          <p>
            {pendingRecommendations}{" "}
            pending{" "}
            {pendingRecommendations ===
            1
              ? "review"
              : "reviews"}
          </p>

        </div>

        <select
          value={
            selectedTopic
          }
          onChange={(
            event
          ) =>
            setSelectedTopic(
              event.target.value
            )
          }
        >
          {SUPPORTED_TOPICS.map(
            (
              topic
            ) => (
              <option
                key={
                  topic
                }
                value={
                  topic
                }
              >
                {topic}
              </option>
            )
          )}
        </select>

      </div>

      {!currentRecommendation && (
        <section className="teacher-performance-empty-card">

          No next step for {selectedTopic} yet.

        </section>
      )}

      {currentRecommendation && (
        <section className="teacher-performance-recommendation">

          <span
            className={`teacher-performance-recommendation-status ${currentRecommendation.status}`}
          >
            {recommendationStatus(
              currentRecommendation.status
            )}
          </span>

          <h4>
            {
              currentRecommendation.topic
            }
            {" · "}
            {capitalized(
              currentRecommendation.recommendedDifficulty
            )}
            {" · "}
            {
              currentRecommendation.recommendedMinNumber
            }
            –
            {
              currentRecommendation.recommendedMaxNumber
            }
          </h4>

          <p className="teacher-performance-recommendation-summary">
            {
              recommendationSummary
            }
          </p>

          <p className="teacher-performance-recommendation-reason">
            {
              recommendationFirstTry
            }
          </p>

          <p className="teacher-performance-recommendation-reason">
            Next step:{" "}
            {
              recommendationStep
            }
          </p>

          {currentRecommendation.status ===
            "approved" && (
            <div className="teacher-performance-assigned-notice">

              Approved and assigned.

            </div>
          )}

          {currentRecommendation.status ===
            "dismissed" && (
            <div className="teacher-performance-assigned-notice">

              Dismissed.

            </div>
          )}

          <div className="teacher-performance-disclosure">

            <button
              type="button"
              onClick={() =>
                setPreviewOpen(
                  !previewOpen
                )
              }
            >
              {previewOpen
                ? "Hide questions"
                : "Preview questions"}
            </button>

            {previewOpen && (
              <>

                {currentRecommendation.previewQuestions.length ===
                  0 && (
                  <div className="teacher-performance-preview-missing">

                    Question preview unavailable.

                  </div>
                )}

                {currentRecommendation.previewQuestions.length >
                  0 && (
                  <div className="teacher-performance-preview-list">

                    {currentRecommendation.previewQuestions.map(
                      (
                        question
                      ) => (
                        <div
                          key={
                            question.number
                          }
                          className="teacher-performance-preview-question"
                        >

                          <strong>
                            Question{" "}
                            {
                              question.number
                            }
                            :{" "}
                            {
                              question.prompt
                            }
                          </strong>

                          <span>
                            Answer:{" "}
                            {
                              question.correctAnswer
                            }
                          </span>

                        </div>
                      )
                    )}

                  </div>
                )}

              </>
            )}

          </div>

          <div className="teacher-performance-disclosure">

            <button
              type="button"
              onClick={() =>
                setWhyOpen(
                  !whyOpen
                )
              }
            >
              {whyOpen
                ? "Hide why"
                : "Why?"}
            </button>

            {whyOpen && (
              <div className="teacher-performance-evidence">

                <p>
                  {
                    currentRecommendation.reason
                  }
                </p>

                <p>
                  {
                    currentRecommendation.evidence
                  }
                </p>

                <p>
                  Mastery:{" "}
                  {
                    currentRecommendation.masteryPercent
                  }
                  % ·{" "}
                  {
                    currentRecommendation.masteryLevel
                  }
                </p>

                <p>
                  Current:{" "}
                  {capitalized(
                    currentRecommendation.currentDifficulty
                  )}
                  {" · "}
                  {
                    currentRecommendation.currentMinNumber
                  }
                  –
                  {
                    currentRecommendation.currentMaxNumber
                  }
                </p>

                <p>
                  Recommended:{" "}
                  {capitalized(
                    currentRecommendation.recommendedDifficulty
                  )}
                  {" · "}
                  {
                    currentRecommendation.recommendedMinNumber
                  }
                  –
                  {
                    currentRecommendation.recommendedMaxNumber
                  }
                  {" · "}
                  {
                    currentRecommendation.questionCount
                  }{" "}
                  questions
                </p>

              </div>
            )}

          </div>

          {currentRecommendation.status ===
            "pending" && (
            <div className="teacher-performance-review-actions">

              <button
                type="button"
                className="teacher-performance-dismiss"
                disabled={
                  reviewing
                }
                onClick={() => {
                  void handleReview(
                    "dismissed"
                  );
                }}
              >
                {reviewing
                  ? "Processing..."
                  : "Dismiss"}
              </button>

              <button
                type="button"
                className="teacher-performance-approve"
                disabled={
                  reviewing
                }
                onClick={() => {
                  void handleReview(
                    "approved"
                  );
                }}
              >
                {reviewing
                  ? "Processing..."
                  : "Approve & Assign"}
              </button>

            </div>
          )}

        </section>
      )}

      <div className="teacher-performance-section-heading history">

        <h3>
          History
        </h3>

        <p>
          {
            completedAssignments.length
          }{" "}
          completed{" "}
          {completedAssignments.length ===
          1
            ? "activity"
            : "activities"}
        </p>

      </div>

      {completedAssignments.length ===
        0 && (
        <section className="teacher-performance-empty-card">

          No completed activities yet.

        </section>
      )}

      {completedAssignments.length >
        0 && (
        <div className="teacher-performance-history">

          {completedAssignments.map(
            (
              assignment
            ) => (
              <button
                key={
                  assignment.id
                }
                type="button"
                className="teacher-performance-history-card"
                onClick={() =>
                  navigate(
                    `/teacher/learners/${learnerId}/results?assignmentId=${encodeURIComponent(
                      assignment.id
                    )}`
                  )
                }
              >

                <div>

                  <strong>
                    {assignment.activityTitle ||
                      "Completed Activity"}
                  </strong>

                  <p>
                    {assignment.topic ||
                      "Topic unavailable"}

                    {assignment.score !==
                      null &&
                    assignment.totalQuestions !==
                      null
                      ? ` · ${assignment.score} of ${assignment.totalQuestions} correct`
                      : ""}

                    {assignment.masteryPercent !==
                    null
                      ? ` · ${assignment.masteryPercent}% · ${masteryLevel(
                          assignment.masteryPercent
                        )}`
                      : ""}
                  </p>

                </div>

                <span>
                  {formatDate(
                    assignment.completedAt
                  )}
                </span>

              </button>
            )
          )}

        </div>
      )}

    </TeacherLayout>
  );
}

export default TeacherLearnerPerformancePage;