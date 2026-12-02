import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";

import {
  onAuthStateChanged,
} from "firebase/auth";

import {
  collection,
  doc,
  getDoc,
  getDocs,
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

  firstAttemptPercent:
    | number
    | null;

  completedAt:
    | Timestamp
    | null;
}

interface SessionResponse {
  questionNumber: number;

  attemptCount: number;

  isCorrect:
    | boolean
    | null;
}

type TopicMasteryStatus =
  | "Not started"
  | "Practicing"
  | "Mastered";

interface TopicPerformance {
  topic: string;

  percentage:
    | number
    | null;

  completedCount: number;

  level: string;

  masteryStatus:
    TopicMasteryStatus;

  masteryDetail: string;
}

const SUPPORTED_TOPICS = [
  "Number Sense",
  "Addition",
  "Subtraction",
];

function normalizeStatus(
  value: string
): string {
  return value
    .trim()
    .toLowerCase();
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
  if (
    !learner
  ) {
    return "";
  }

  return [
    learner.firstName,
    learner.lastName,
  ]
    .filter(
      Boolean
    )
    .join(
      " "
    );
}

function formatDate(
  timestamp:
    Timestamp | null
): string {
  if (
    !timestamp
  ) {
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

function timestampCompare(
  first:
    Timestamp | null,
  second:
    Timestamp | null
): number {
  const firstSeconds =
    first?.seconds ??
    0;

  const secondSeconds =
    second?.seconds ??
    0;

  if (
    firstSeconds !==
    secondSeconds
  ) {
    return (
      firstSeconds -
      secondSeconds
    );
  }

  const firstNanoseconds =
    first?.nanoseconds ??
    0;

  const secondNanoseconds =
    second?.nanoseconds ??
    0;

  return (
    firstNanoseconds -
    secondNanoseconds
  );
}

function capitalized(
  value: string
): string {
  if (
    !value
  ) {
    return "—";
  }

  return (
    value
      .charAt(
        0
      )
      .toUpperCase() +
    value.slice(
      1
    )
  );
}

function nullableNumber(
  value: unknown
):
  | number
  | null {
  if (
    value ===
      null ||
    value ===
      undefined
  ) {
    return null;
  }

  const parsed =
    Number(
      value
    );

  return Number.isFinite(
    parsed
  )
    ? parsed
    : null;
}

function validFirstAttemptPercent(
  value:
    number | null
): value is number {
  return (
    value !==
      null &&
    Number.isInteger(
      value
    ) &&
    value >=
      0 &&
    value <=
      100
  );
}

function validCompletedScore(
  assignment:
    Assignment
): boolean {
  return (
    assignment.score !==
      null &&
    assignment.totalQuestions !==
      null &&
    Number.isInteger(
      assignment.score
    ) &&
    Number.isInteger(
      assignment.totalQuestions
    ) &&
    assignment.totalQuestions >
      0 &&
    assignment.score >=
      0 &&
    assignment.score <=
      assignment.totalQuestions
  );
}

function recommendationStatus(
  status: string
): string {
  switch (
    status
  ) {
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

function supportedTopicFromQuery(
  value:
    string | null
):
  | string
  | null {
  if (
    !value
  ) {
    return null;
  }

  const normalized =
    value
      .trim()
      .toLowerCase();

  return (
    SUPPORTED_TOPICS.find(
      (
        topic
      ) =>
        topic.toLowerCase() ===
        normalized
    ) ??
    null
  );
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

/*
 * =========================
 * FIRST-TRY EVIDENCE
 * =========================
 */

function validResponses(
  responses:
    SessionResponse[],
  totalQuestions: number
): boolean {
  if (
    totalQuestions <=
      0 ||
    responses.length !==
      totalQuestions
  ) {
    return false;
  }

  const questionNumbers =
    new Set(
      responses.map(
        (
          response
        ) =>
          response.questionNumber
      )
    );

  if (
    questionNumbers.size !==
    responses.length
  ) {
    return false;
  }

  return responses.every(
    (
      response
    ) =>
      Number.isInteger(
        response.questionNumber
      ) &&
      response.questionNumber >=
        1 &&
      response.questionNumber <=
        totalQuestions &&
      Number.isInteger(
        response.attemptCount
      ) &&
      response.attemptCount >=
        1 &&
      response.attemptCount <=
        3 &&
      typeof response.isCorrect ===
        "boolean"
  );
}

function calculateFirstAttemptPercent(
  responses:
    SessionResponse[],
  totalQuestions: number
):
  | number
  | null {
  if (
    !validResponses(
      responses,
      totalQuestions
    )
  ) {
    return null;
  }

  const firstAttemptCorrect =
    responses.filter(
      (
        response
      ) =>
        response.attemptCount ===
          1 &&
        response.isCorrect ===
          true
    ).length;

  return Math.floor(
    (
      firstAttemptCorrect *
      100
    ) /
      totalQuestions
  );
}

/*
 * =========================
 * TOPIC MASTERY
 * =========================
 */

function topicMastery(
  topic: string,
  assignments:
    Assignment[],
  firstAttemptByAssignment:
    Record<
      string,
      number | null
    >,
  evidenceLoading:
    boolean
): {
  status:
    TopicMasteryStatus;

  detail: string;
} {
  const topicAssignments =
    assignments.filter(
      (
        assignment
      ) =>
        assignment.topic
          .trim()
          .toLowerCase() ===
        topic
          .trim()
          .toLowerCase()
    );

  const started =
    topicAssignments.some(
      (
        assignment
      ) => {
        const status =
          normalizeStatus(
            assignment.status
          );

        return (
          status ===
            "in_progress" ||
          status ===
            "completed"
        );
      }
    );

  if (
    !started
  ) {
    return {
      status:
        "Not started",

      detail:
        "No started or completed activity yet.",
    };
  }

  const difficultCompleted =
    topicAssignments
      .filter(
        (
          assignment
        ) =>
          normalizeStatus(
            assignment.status
          ) ===
            "completed" &&
          normalizeDifficulty(
            assignment.difficulty
          ) ===
            "difficult"
      )
      .sort(
        (
          first,
          second
        ) => {
          const timestampResult =
            timestampCompare(
              second.completedAt,
              first.completedAt
            );

          if (
            timestampResult !==
            0
          ) {
            return timestampResult;
          }

          return second.id.localeCompare(
            first.id
          );
        }
      );

  if (
    difficultCompleted.length <
    2
  ) {
    return {
      status:
        "Practicing",

      detail:
        "Complete at least two Difficult activities to qualify for mastery.",
    };
  }

  const latestTwo =
    difficultCompleted.slice(
      0,
      2
    );

  if (
    evidenceLoading &&
    latestTwo.some(
      (
        assignment
      ) =>
        firstAttemptByAssignment[
          assignment.id
        ] === undefined
    )
  ) {
    return {
      status:
        "Practicing",

      detail:
        "Checking first-try evidence for the latest Difficult activities.",
    };
  }

  const validScores =
    latestTwo.every(
      (
        assignment
      ) =>
        validCompletedScore(
          assignment
        )
    );

  if (
    !validScores
  ) {
    return {
      status:
        "Practicing",

      detail:
        "The latest two Difficult activities must each have a valid recorded score.",
    };
  }

  const enoughQuestions =
    latestTwo.every(
      (
        assignment
      ) =>
        (
          assignment.totalQuestions ??
          0
        ) >=
        5
    );

  if (
    !enoughQuestions
  ) {
    return {
      status:
        "Practicing",

      detail:
        "The latest two Difficult activities must each contain at least 5 questions.",
    };
  }

  const firstTryValues =
    latestTwo.map(
      (
        assignment
      ) =>
        firstAttemptByAssignment[
          assignment.id
        ] ??
        null
    );

  if (
    firstTryValues.some(
      (
        percentage
      ) =>
        !validFirstAttemptPercent(
          percentage
        )
    )
  ) {
    return {
      status:
        "Practicing",

      detail:
        "Complete first-try evidence is required for both latest Difficult activities.",
    };
  }

  const meetsThreshold =
    firstTryValues.every(
      (
        percentage
      ) =>
        percentage !==
          null &&
        percentage >=
          80 &&
        percentage <=
          100
    );

  if (
    !meetsThreshold
  ) {
    return {
      status:
        "Practicing",

      detail:
        "The latest two Difficult activities must each reach at least 80% first-try accuracy.",
    };
  }

  return {
    status:
      "Mastered",

    detail:
      "The latest two Difficult activities meet the mastery requirements.",
  };
}

/*
 * =========================
 * RECOMMENDATION WORDING
 * =========================
 */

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
        normalizeStatus(
          assignment.status
        ) ===
          "completed" &&
        assignment.topic
          .toLowerCase() ===
          topic.toLowerCase() &&
        validCompletedScore(
          assignment
        )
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

  const totalQuestions =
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

  return `${correct} of ${totalQuestions} correct across ${scored.length} ${
    scored.length === 1
      ? "activity"
      : "activities"
  }, including retries.`;
}

function recommendationFirstTryText(
  recommendation:
    AdaptiveRecommendation,
  firstAttemptByAssignment:
    Record<
      string,
      number | null
    >
): string {
  const percentage =
    firstAttemptByAssignment[
      recommendation.sourceAssignmentId
    ];

  if (
    !validFirstAttemptPercent(
      percentage ??
        null
    )
  ) {
    return "First-try results are unavailable.";
  }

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
        normalizeStatus(
          assignment.status
        ) ===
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
        validCompletedScore(
          assignment
        )
    );

  const totalQuestions =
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

  const source =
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
    totalQuestions >=
      10 &&
    (
      source?.totalQuestions ??
      0
    ) >=
      5
  );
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

  const recommended =
    difficultyRank(
      recommendation.recommendedDifficulty
    );

  if (
    recommended >
    current
  ) {
    return "Ready for a harder level.";
  }

  if (
    recommended <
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

function masteryBadgeStyle(
  status:
    TopicMasteryStatus
) {
  if (
    status ===
    "Mastered"
  ) {
    return {
      display:
        "inline-flex",

      alignItems:
        "center",

      marginTop:
        "6px",

      padding:
        "4px 8px",

      border:
        "1px solid #9ed8c3",

      borderRadius:
        "999px",

      background:
        "#edf9f4",

      color:
        "#0f7652",

      fontSize:
        "8px",

      fontWeight:
        800,
    };
  }

  if (
    status ===
    "Practicing"
  ) {
    return {
      display:
        "inline-flex",

      alignItems:
        "center",

      marginTop:
        "6px",

      padding:
        "4px 8px",

      border:
        "1px solid #d7cda3",

      borderRadius:
        "999px",

      background:
        "#fff9e9",

      color:
        "#80651d",

      fontSize:
        "8px",

      fontWeight:
        800,
    };
  }

  return {
    display:
      "inline-flex",

    alignItems:
      "center",

    marginTop:
      "6px",

    padding:
      "4px 8px",

    border:
      "1px solid #d7e2df",

    borderRadius:
      "999px",

    background:
      "#f4f7f6",

    color:
      "#6d8085",

    fontSize:
      "8px",

    fontWeight:
      800,
  };
}

/*
 * =========================
 * PAGE
 * =========================
 */

function TeacherLearnerPerformancePage() {
  const navigate =
    useNavigate();

  const [
    searchParams,
    setSearchParams,
  ] =
    useSearchParams();

  const {
    learnerId,
  } =
    useParams<{
      learnerId: string;
    }>();

  const requestedTopic =
    searchParams.get(
      "topic"
    );

  const [
    teacherId,
    setTeacherId,
  ] =
    useState(
      ""
    );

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
    firstAttemptByAssignment,
    setFirstAttemptByAssignment,
  ] =
    useState<
      Record<
        string,
        number | null
      >
    >({});

  const [
    evidenceLoading,
    setEvidenceLoading,
  ] =
    useState(
      false
    );

  const [
    evidenceReadFailed,
    setEvidenceReadFailed,
  ] =
    useState(
      false
    );

  const [
    selectedTopic,
    setSelectedTopic,
  ] =
    useState(
      () =>
        supportedTopicFromQuery(
          requestedTopic
        ) ??
        "Addition"
    );

  const [
    previewOpen,
    setPreviewOpen,
  ] =
    useState(
      false
    );

  const [
    whyOpen,
    setWhyOpen,
  ] =
    useState(
      false
    );

  const [
    loading,
    setLoading,
  ] =
    useState(
      true
    );

  const [
    reviewing,
    setReviewing,
  ] =
    useState(
      false
    );

  const [
    error,
    setError,
  ] =
    useState(
      ""
    );

  const [
    success,
    setSuccess,
  ] =
    useState(
      ""
    );

  /*
   * =========================
   * QUERY TOPIC
   * =========================
   */

  useEffect(
    () => {
      const topic =
        supportedTopicFromQuery(
          requestedTopic
        );

      if (
        topic &&
        topic !==
          selectedTopic
      ) {
        setSelectedTopic(
          topic
        );
      }
    },
    [
      requestedTopic,
      selectedTopic,
    ]
  );

  const handleTopicChange = (
    topic: string
  ) => {
    setSelectedTopic(
      topic
    );

    const nextSearchParams =
      new URLSearchParams(
        searchParams
      );

    nextSearchParams.set(
      "topic",
      topic
    );

    setSearchParams(
      nextSearchParams,
      {
        replace:
          true,
      }
    );
  };

  /*
   * =========================
   * LOAD LEARNER + RESULTS
   * =========================
   */

  useEffect(
    () => {
      if (
        !learnerId
      ) {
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
                  String(
                    learnerData.firstName ??
                      ""
                  ),

                lastName:
                  String(
                    learnerData.lastName ??
                      ""
                  ),

                grade:
                  String(
                    learnerData.grade ??
                      ""
                  ),

                section:
                  String(
                    learnerData.section ??
                      ""
                  ),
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
                              String(
                                data.teacherId ??
                                  ""
                              ),

                            learnerId:
                              String(
                                data.learnerId ??
                                  ""
                              ),

                            activityTitle:
                              String(
                                data.activityTitle ??
                                  ""
                              ),

                            topic:
                              String(
                                data.topic ??
                                  ""
                              ),

                            difficulty:
                              String(
                                data.difficulty ??
                                  "easy"
                              ),

                            status:
                              String(
                                data.status ??
                                  ""
                              ),

                            score:
                              nullableNumber(
                                data.score
                              ),

                            totalQuestions:
                              nullableNumber(
                                data.totalQuestions
                              ),

                            masteryPercent:
                              nullableNumber(
                                data.masteryPercent
                              ),

                            firstAttemptPercent:
                              nullableNumber(
                                data.firstAttemptPercent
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
    },
    [
      learnerId,
      navigate,
    ]
  );

  /*
   * =========================
   * COMPLETED ASSIGNMENTS
   * =========================
   */

  const completedAssignments =
    useMemo(
      () =>
        assignments
          .filter(
            (
              assignment
            ) =>
              normalizeStatus(
                assignment.status
              ) ===
              "completed"
          )
          .sort(
            (
              first,
              second
            ) => {
              const timeResult =
                timestampCompare(
                  second.completedAt,
                  first.completedAt
                );

              if (
                timeResult !==
                0
              ) {
                return timeResult;
              }

              return second.id.localeCompare(
                first.id
              );
            }
          ),
      [
        assignments,
      ]
    );

  /*
   * Only load session evidence needed for:
   *
   * 1. Latest two Difficult activities
   *    in each topic.
   *
   * 2. Current recommendation sources.
   */

  const evidenceAssignmentIds =
    useMemo(
      () => {
        const ids =
          new Set<string>();

        for (
          const topic
          of SUPPORTED_TOPICS
        ) {
          completedAssignments
            .filter(
              (
                assignment
              ) =>
                assignment.topic
                  .toLowerCase() ===
                  topic.toLowerCase() &&
                normalizeDifficulty(
                  assignment.difficulty
                ) ===
                  "difficult"
            )
            .slice(
              0,
              2
            )
            .forEach(
              (
                assignment
              ) =>
                ids.add(
                  assignment.id
                )
            );
        }

        recommendations.forEach(
          (
            recommendation
          ) => {
            if (
              recommendation.sourceAssignmentId
            ) {
              ids.add(
                recommendation.sourceAssignmentId
              );
            }
          }
        );

        return Array.from(
          ids
        ).sort();
      },
      [
        completedAssignments,
        recommendations,
      ]
    );

  const evidenceKey =
    evidenceAssignmentIds.join(
      "|"
    );

  /*
   * =========================
   * FIRST-TRY SESSION EVIDENCE
   * =========================
   */

  useEffect(
    () => {
      if (
        !teacherId ||
        !learnerId ||
        !evidenceKey
      ) {
        setFirstAttemptByAssignment(
          {}
        );

        setEvidenceLoading(
          false
        );

        setEvidenceReadFailed(
          false
        );

        return;
      }

      const neededIds =
        new Set(
          evidenceAssignmentIds
        );

      const neededAssignments =
        assignments.filter(
          (
            assignment
          ) =>
            neededIds.has(
              assignment.id
            )
        );

      const storedEvidence:
        Record<
          string,
          number | null
        > =
        {};

      for (
        const assignment
        of neededAssignments
      ) {
        if (
          validFirstAttemptPercent(
            assignment.firstAttemptPercent
          )
        ) {
          storedEvidence[
            assignment.id
          ] =
            assignment.firstAttemptPercent;
        }
      }

      const missingAssignments =
        neededAssignments.filter(
          (
            assignment
          ) =>
            storedEvidence[
              assignment.id
            ] === undefined
        );

      if (
        missingAssignments.length ===
        0
      ) {
        setFirstAttemptByAssignment(
          storedEvidence
        );

        setEvidenceLoading(
          false
        );

        setEvidenceReadFailed(
          false
        );

        return;
      }

      let cancelled =
        false;

      setEvidenceLoading(
        true
      );

      setEvidenceReadFailed(
        false
      );

      const sessionsQuery =
        query(
          collection(
            db,
            "liveSessions"
          ),

          where(
            "teacherId",
            "==",
            teacherId
          )
        );

      const unsubscribe =
        onSnapshot(
          sessionsQuery,

          (
            sessionSnapshot
          ) => {
            void (
              async () => {
                const nextEvidence:
                  Record<
                    string,
                    number | null
                  > =
                  {
                    ...storedEvidence,
                  };

                let hadReadFailure =
                  false;

                await Promise.all(
                  missingAssignments.map(
                    async (
                      assignment
                    ) => {
                      try {
                        const sessions =
                          sessionSnapshot.docs
                            .filter(
                              (
                                sessionDocument
                              ) => {
                                const data =
                                  sessionDocument.data();

                                return (
                                  String(
                                    data.learnerId ??
                                      ""
                                  ) ===
                                    learnerId &&
                                  String(
                                    data.assignmentId ??
                                      ""
                                  ) ===
                                    assignment.id &&
                                  normalizeStatus(
                                    String(
                                      data.status ??
                                        ""
                                    )
                                  ) ===
                                    "completed"
                                );
                              }
                            )
                            .sort(
                              (
                                first,
                                second
                              ) => {
                                const firstData =
                                  first.data();

                                const secondData =
                                  second.data();

                                const timeResult =
                                  timestampCompare(
                                    secondData.endedAt ??
                                      null,
                                    firstData.endedAt ??
                                      null
                                  );

                                if (
                                  timeResult !==
                                  0
                                ) {
                                  return timeResult;
                                }

                                return second.id.localeCompare(
                                  first.id
                                );
                              }
                            );

                        const latestSession =
                          sessions[0];

                        if (
                          !latestSession
                        ) {
                          nextEvidence[
                            assignment.id
                          ] =
                            null;

                          return;
                        }

                        const sessionData =
                          latestSession.data();

                        const storedFirstTry =
                          nullableNumber(
                            sessionData.firstAttemptPercent
                          );

                        if (
                          validFirstAttemptPercent(
                            storedFirstTry
                          )
                        ) {
                          nextEvidence[
                            assignment.id
                          ] =
                            storedFirstTry;

                          return;
                        }

                        const totalQuestions =
                          Number(
                            sessionData.totalQuestions ??
                              assignment.totalQuestions ??
                              0
                          );

                        if (
                          !Number.isInteger(
                            totalQuestions
                          ) ||
                          totalQuestions <=
                            0
                        ) {
                          nextEvidence[
                            assignment.id
                          ] =
                            null;

                          return;
                        }

                        const responsesSnapshot =
                          await getDocs(
                            collection(
                              db,
                              "liveSessions",
                              latestSession.id,
                              "responses"
                            )
                          );

                        const responses:
                          SessionResponse[] =
                          responsesSnapshot.docs.map(
                            (
                              responseDocument
                            ) => {
                              const data =
                                responseDocument.data();

                              return {
                                questionNumber:
                                  Number(
                                    data.questionNumber ??
                                      0
                                  ),

                                attemptCount:
                                  Number(
                                    data.attemptCount ??
                                      0
                                  ),

                                isCorrect:
                                  typeof data.isCorrect ===
                                  "boolean"
                                    ? data.isCorrect
                                    : null,
                              };
                            }
                          );

                        nextEvidence[
                          assignment.id
                        ] =
                          calculateFirstAttemptPercent(
                            responses,
                            totalQuestions
                          );
                      } catch (
                        evidenceError
                      ) {
                        console.error(
                          `Could not load first-try evidence for assignment ${assignment.id}:`,
                          evidenceError
                        );

                        hadReadFailure =
                          true;

                        nextEvidence[
                          assignment.id
                        ] =
                          null;
                      }
                    }
                  )
                );

                if (
                  cancelled
                ) {
                  return;
                }

                setFirstAttemptByAssignment(
                  nextEvidence
                );

                setEvidenceReadFailed(
                  hadReadFailure
                );

                setEvidenceLoading(
                  false
                );
              }
            )();
          },

          (
            sessionError
          ) => {
            console.error(
              "Could not load first-try session evidence:",
              sessionError
            );

            if (
              cancelled
            ) {
              return;
            }

            setFirstAttemptByAssignment(
              storedEvidence
            );

            setEvidenceReadFailed(
              true
            );

            setEvidenceLoading(
              false
            );
          }
        );

      return () => {
        cancelled =
          true;

        unsubscribe();
      };
    },
    [
      teacherId,
      learnerId,
      evidenceKey,
      assignments,
    ]
  );

  /*
   * =========================
   * TOPIC PERFORMANCE
   * =========================
   */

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

            const mastery =
              topicMastery(
                topic,
                assignments,
                firstAttemptByAssignment,
                evidenceLoading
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

              masteryStatus:
                mastery.status,

              masteryDetail:
                mastery.detail,
            };
          }
        ),
      [
        assignments,
        completedAssignments,
        firstAttemptByAssignment,
        evidenceLoading,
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

  const masteredTopics =
    topics.filter(
      (
        topic
      ) =>
        topic.masteryStatus ===
        "Mastered"
    );

  const allTopicsMastered =
    masteredTopics.length ===
    SUPPORTED_TOPICS.length;

  const firstUnmasteredTopic =
    topics.find(
      (
        topic
      ) =>
        topic.masteryStatus !==
        "Mastered"
    ) ??
    null;

  /*
   * =========================
   * CURRENT RECOMMENDATION
   * =========================
   */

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
        normalizeStatus(
          recommendation.status
        ) ===
        "pending"
    ).length;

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
          firstAttemptByAssignment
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

  /*
   * =========================
   * TOPIC CHANGE
   * =========================
   */

  useEffect(
    () => {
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
    },
    [
      selectedTopic,
    ]
  );

  /*
   * =========================
   * REVIEW
   * =========================
   */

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

        setSuccess(
          decision ===
            "approved"
            ? "Approved and assigned."
            : "Recommendation dismissed."
        );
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

  /*
   * =========================
   * LOADING
   * =========================
   */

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

  /*
   * =========================
   * UI
   * =========================
   */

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

      {evidenceReadFailed && (
        <div
          className="teacher-performance-error"
          role="status"
        >
          Some first-try evidence could not be loaded. Mastery will not be assumed when evidence is unavailable.
        </div>
      )}

      {/* =====================
          OVERALL PERFORMANCE
          ===================== */}

      <section className="teacher-performance-overall">

        <span>
          OVERALL PERFORMANCE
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
            ? "Complete an activity to see performance."
            : `${overallLevel} · ${attemptedTopics} of ${SUPPORTED_TOPICS.length} topics attempted`}
        </p>

      </section>

      {/* =====================
          ALL-TOPIC COMPLETION
          ===================== */}

      <section
        className="teacher-performance-empty-card"
        style={{
          marginTop:
            "14px",

          textAlign:
            "left",
        }}
      >

        <strong>
          {allTopicsMastered
            ? "All topics mastered"
            : `${masteredTopics.length} of ${SUPPORTED_TOPICS.length} topics mastered`}
        </strong>

        <p>
          {allTopicsMastered
            ? "Number Sense, Addition, and Subtraction all meet the Difficult-level mastery requirements."
            : firstUnmasteredTopic
              ? `Next completion target: ${firstUnmasteredTopic.topic}. ${firstUnmasteredTopic.masteryDetail}`
              : "Continue completing activities to build mastery."}
        </p>

      </section>

      {/* =====================
          HISTORY / RESULTS
          ===================== */}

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

      {/* =====================
          TOPIC RESULTS
          ===================== */}

      <div className="teacher-performance-section-heading">

        <h3>
          Results
        </h3>

        <p>
          Topic percentage and mastery are calculated separately.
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

                <span
                  style={masteryBadgeStyle(
                    topic.masteryStatus
                  )}
                  title={
                    topic.masteryDetail
                  }
                >
                  {
                    topic.masteryStatus
                  }
                </span>

              </div>

              <div className="teacher-performance-topic-result">

                {topic.percentage ===
                null
                  ? "No percentage yet"
                  : `${topic.percentage}% · ${topic.level}`}

              </div>

            </div>
          )
        )}

      </section>

      {/* =====================
          RECOMMENDATION
          ===================== */}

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
            handleTopicChange(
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

          {/* PREVIEW */}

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

          {/* WHY */}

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
                  Recommendation score:{" "}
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

          {/* REVIEW */}

          {normalizeStatus(
            currentRecommendation.status
          ) ===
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

      {/* =====================
          HISTORY
          ===================== */}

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