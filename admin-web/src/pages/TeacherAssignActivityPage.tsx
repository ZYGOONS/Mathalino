import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { onAuthStateChanged } from "firebase/auth";
import {
  collection,
  doc,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";

import { auth, db } from "../firebase/firebase";
import TeacherLayout from "../components/TeacherLayout";

import {
  normalizeGrade,
  normalizeSectionName,
  subscribeTeacherSections,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherAssignActivityPage.css";

type AssignmentMode =
  | "learner"
  | "section";

interface Learner {
  id: string;
  firstName: string;
  lastName: string;
  grade: string;
  section: string;
  status: string;
  activeAssignmentId:
    | string
    | null;
  activeSessionId:
    | string
    | null;
}

interface Activity {
  id: string;
  teacherId: string;
  title: string;
  topic: string;
  grade: string;
  difficulty: string;
  minNumber: number;
  maxNumber: number;
  questionCount: number;
  savedQuestionsCount: number;
  status: string;
  trashed: boolean;
  libraryVisible: boolean;
  recommendationHistoryId:
    | string
    | null;
  recommendationLearnerId:
    | string
    | null;
}

interface ExistingAssignment {
  id: string;
  learnerId: string;
  activityId: string;
  status: string;
}

interface ReviewLearner {
  learner: Learner;
  eligible: boolean;
  reason:
    | string
    | null;
}

interface AssignmentResultItem {
  learnerId: string;
  learnerName: string;
  reason?: string;
}

interface AssignmentResult {
  successful:
    AssignmentResultItem[];
  skipped:
    AssignmentResultItem[];
  failed:
    AssignmentResultItem[];
}

function fullName(
  learner: Learner
): string {
  return [
    learner.firstName,
    learner.lastName,
  ]
    .filter(Boolean)
    .join(" ");
}

function unfinished(
  status: string
): boolean {
  return (
    status === "assigned" ||
    status === "in_progress"
  );
}

function activityReady(
  activity: Activity
): boolean {
  return (
    activity.status === "active" &&
    !activity.trashed &&
    activity.libraryVisible &&
    activity.questionCount > 0 &&
    activity.savedQuestionsCount >=
      activity.questionCount
  );
}

function normalizeStatus(
  value: string
): string {
  return value
    .trim()
    .toLowerCase();
}

class AssignmentSkipError extends Error {
  constructor(
    message: string
  ) {
    super(message);

    this.name =
      "AssignmentSkipError";
  }
}

function TeacherAssignActivityPage() {
  const navigate =
    useNavigate();

  const [
    teacherId,
    setTeacherId,
  ] =
    useState("");

  const [
    mode,
    setMode,
  ] =
    useState<AssignmentMode>(
      "learner"
    );

  const [
    learners,
    setLearners,
  ] =
    useState<
      Learner[]
    >([]);

  const [
    activities,
    setActivities,
  ] =
    useState<
      Activity[]
    >([]);

  const [
    assignments,
    setAssignments,
  ] =
    useState<
      ExistingAssignment[]
    >([]);

  const [
    sections,
    setSections,
  ] =
    useState<
      TeacherSection[]
    >([]);

  const [
    selectedActivityId,
    setSelectedActivityId,
  ] =
    useState("");

  const [
    selectedLearnerId,
    setSelectedLearnerId,
  ] =
    useState("");

  const [
    selectedGrade,
    setSelectedGrade,
  ] =
    useState<
      SupportedGrade | ""
    >("");

  const [
    selectedSection,
    setSelectedSection,
  ] =
    useState("");

  const [
    reviewVisible,
    setReviewVisible,
  ] =
    useState(false);

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    assigning,
    setAssigning,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    result,
    setResult,
  ] =
    useState<
      AssignmentResult | null
    >(
      null
    );

  /*
   * =========================
   * LOAD DATA
   * =========================
   */

  useEffect(() => {
    let unsubscribeLearners:
      | (() => void)
      | undefined;

    let unsubscribeActivities:
      | (() => void)
      | undefined;

    let unsubscribeAssignments:
      | (() => void)
      | undefined;

    let unsubscribeSections:
      | (() => void)
      | undefined;

    const unsubscribeAuth =
      onAuthStateChanged(
        auth,
        (
          user
        ) => {
          if (!user) {
            navigate(
              "/"
            );

            return;
          }

          setTeacherId(
            user.uid
          );

          setLoading(
            true
          );

          const learnersQuery =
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
            );

          unsubscribeLearners =
            onSnapshot(
              learnersQuery,

              (
                snapshot
              ) => {
                const nextLearners =
                  snapshot.docs
                    .map(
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

                          status:
                            String(
                              data.status ??
                                "active"
                            ),

                          activeAssignmentId:
                            typeof data.activeAssignmentId ===
                            "string"
                              ? data.activeAssignmentId
                              : null,

                          activeSessionId:
                            typeof data.activeSessionId ===
                            "string"
                              ? data.activeSessionId
                              : null,
                        };
                      }
                    )
                    .sort(
                      (
                        first,
                        second
                      ) =>
                        fullName(
                          first
                        ).localeCompare(
                          fullName(
                            second
                          ),
                          undefined,
                          {
                            sensitivity:
                              "base",
                          }
                        )
                    );

                setLearners(
                  nextLearners
                );

                setLoading(
                  false
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load learners:",
                  snapshotError
                );

                setError(
                  "Could not load learners."
                );

                setLoading(
                  false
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
                const nextActivities =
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
                                "easy"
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

                          savedQuestionsCount:
                            Array.isArray(
                              data.savedQuestions
                            )
                              ? data.savedQuestions.length
                              : 0,

                          status:
                            String(
                              data.status ??
                                ""
                            ),

                          trashed:
                            data.trashed ===
                            true,

                          libraryVisible:
                            data.libraryVisible !==
                            false,

                          recommendationHistoryId:
                            typeof data.recommendationHistoryId ===
                            "string"
                              ? data.recommendationHistoryId
                              : null,

                          recommendationLearnerId:
                            typeof data.recommendationLearnerId ===
                            "string"
                              ? data.recommendationLearnerId
                              : null,
                        };
                      }
                    )
                    .filter(
                      activityReady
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
                  nextActivities
                );
              }
            );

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
              )
            );

          unsubscribeAssignments =
            onSnapshot(
              assignmentsQuery,

              (
                snapshot
              ) => {
                const nextAssignments =
                  snapshot.docs.map(
                    (
                      assignmentDocument
                    ): ExistingAssignment => {
                      const data =
                        assignmentDocument.data();

                      return {
                        id:
                          assignmentDocument.id,

                        learnerId:
                          String(
                            data.learnerId ??
                              ""
                          ),

                        activityId:
                          String(
                            data.activityId ??
                              ""
                          ),

                        status:
                          String(
                            data.status ??
                              ""
                          ),
                      };
                    }
                  );

                setAssignments(
                  nextAssignments
                );
              }
            );

          unsubscribeSections =
            subscribeTeacherSections(
              user.uid,

              (
                nextSections
              ) => {
                setSections(
                  nextSections
                );
              },

              (
                sectionError
              ) => {
                console.error(
                  "Could not load sections:",
                  sectionError
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeLearners?.();
      unsubscribeActivities?.();
      unsubscribeAssignments?.();
      unsubscribeSections?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * DERIVED DATA
   * =========================
   */

  const selectedActivity =
    useMemo(
      () =>
        activities.find(
          (
            activity
          ) =>
            activity.id ===
            selectedActivityId
        ) ??
        null,
      [
        activities,
        selectedActivityId,
      ]
    );

  const selectedLearner =
    useMemo(
      () =>
        learners.find(
          (
            learner
          ) =>
            learner.id ===
            selectedLearnerId
        ) ??
        null,
      [
        learners,
        selectedLearnerId,
      ]
    );

  const availableSections =
    useMemo(
      () => {
        if (
          !selectedGrade
        ) {
          return [];
        }

        return sections.filter(
          (
            section
          ) =>
            section.grade ===
            selectedGrade
        );
      },
      [
        sections,
        selectedGrade,
      ]
    );

  const generalActivities =
    useMemo(
      () =>
        activities.filter(
          (
            activity
          ) =>
            !activity.recommendationHistoryId
        ),
      [
        activities,
      ]
    );

  const sectionLearners =
    useMemo(
      () => {
        if (
          !selectedGrade ||
          !selectedSection
        ) {
          return [];
        }

        const normalizedSection =
          normalizeSectionName(
            selectedSection
          );

        return learners.filter(
          (
            learner
          ) =>
            normalizeGrade(
              learner.grade
            ) ===
              selectedGrade &&
            normalizeSectionName(
              learner.section
            ) ===
              normalizedSection
        );
      },
      [
        learners,
        selectedGrade,
        selectedSection,
      ]
    );

  const unfinishedAssignmentForLearner =
    (
      learnerId: string
    ) =>
      assignments.find(
        (
          assignment
        ) =>
          assignment.learnerId ===
            learnerId &&
          unfinished(
            assignment.status
          )
      ) ??
      null;

  const sectionReview =
    useMemo(
      (): ReviewLearner[] => {
        return sectionLearners.map(
          (
            learner
          ) => {
            if (
              normalizeStatus(
                learner.status
              ) !==
              "active"
            ) {
              return {
                learner,

                eligible:
                  false,

                reason:
                  "Inactive learner",
              };
            }

            const unfinishedAssignment =
              assignments.find(
                (
                  assignment
                ) =>
                  assignment.learnerId ===
                    learner.id &&
                  unfinished(
                    assignment.status
                  )
              );

            if (
              unfinishedAssignment ||
              learner.activeAssignmentId
            ) {
              return {
                learner,

                eligible:
                  false,

                reason:
                  "Has an unfinished assignment",
              };
            }

            if (
              learner.activeSessionId
            ) {
              return {
                learner,

                eligible:
                  false,

                reason:
                  "Has an active learning session",
              };
            }

            return {
              learner,

              eligible:
                true,

              reason:
                null,
            };
          }
        );
      },
      [
        sectionLearners,
        assignments,
      ]
    );

  const eligibleSectionLearners =
    sectionReview.filter(
      (
        review
      ) =>
        review.eligible
    );

  const skippedSectionLearners =
    sectionReview.filter(
      (
        review
      ) =>
        !review.eligible
    );

  /*
   * =========================
   * RESET REVIEW
   * =========================
   */

  const clearReview =
    () => {
      setReviewVisible(
        false
      );

      setResult(
        null
      );

      setError(
        ""
      );
    };

  const changeMode = (
    nextMode:
      AssignmentMode
  ) => {
    setMode(
      nextMode
    );

    setSelectedLearnerId(
      ""
    );

    setSelectedActivityId(
      ""
    );

    setSelectedGrade(
      ""
    );

    setSelectedSection(
      ""
    );

    clearReview();
  };

  /*
   * =========================
   * ASSIGN ONE LEARNER
   * =========================
   */

  const assignOneLearner =
    async (
      learner:
        Learner,
      activity:
        Activity,
      assignmentId?:
        string,
      operationId?:
        string
    ): Promise<
      "success" |
      "already-created"
    > => {
      const user =
        auth.currentUser;

      if (!user) {
        throw new Error(
          "Your session has expired."
        );
      }

      const assignmentReference =
        assignmentId
          ? doc(
              db,
              "assignments",
              assignmentId
            )
          : doc(
              collection(
                db,
                "assignments"
              )
            );

      return runTransaction(
        db,
        async (
          transaction
        ) => {
          const learnerReference =
            doc(
              db,
              "learners",
              learner.id
            );

          const activityReference =
            doc(
              db,
              "activities",
              activity.id
            );

          const receiptReference =
            operationId &&
            assignmentId
              ? doc(
                  db,
                  "assignmentReceipts",
                  user.uid,
                  "runs",
                  operationId,
                  "learners",
                  learner.id
                )
              : null;

          const [
            currentLearner,
            currentActivity,
          ] =
            await Promise.all([
              transaction.get(
                learnerReference
              ),

              transaction.get(
                activityReference
              ),
            ]);

          if (
            receiptReference
          ) {
            const currentReceipt =
              await transaction.get(
                receiptReference
              );

            if (
              currentReceipt.exists()
            ) {
              const receiptData =
                currentReceipt.data();

              if (
                receiptData.assignmentId ===
                  assignmentReference.id &&
                receiptData.activityId ===
                  activity.id
              ) {
                return "already-created";
              }

              throw new Error(
                "Assignment retry record does not match this learner and activity."
              );
            }
          }

          if (
            !currentLearner.exists()
          ) {
            throw new AssignmentSkipError(
              "Learner no longer exists"
            );
          }

          if (
            !currentActivity.exists()
          ) {
            throw new Error(
              "Activity no longer exists."
            );
          }

          const learnerData =
            currentLearner.data();

          const activityData =
            currentActivity.data();

          if (
            learnerData.teacherId !==
            user.uid
          ) {
            throw new AssignmentSkipError(
              "Learner ownership changed"
            );
          }

          if (
            normalizeStatus(
              String(
                learnerData.status ??
                  ""
              )
            ) !==
            "active"
          ) {
            throw new AssignmentSkipError(
              "Inactive learner"
            );
          }

          if (
            activityData.teacherId !==
              user.uid ||
            activityData.status !==
              "active" ||
            activityData.trashed ===
              true ||
            activityData.libraryVisible ===
              false
          ) {
            throw new Error(
              "Activity is no longer available."
            );
          }

          const savedQuestions =
            Array.isArray(
              activityData.savedQuestions
            )
              ? activityData.savedQuestions
              : [];

          const questionCount =
            Number(
              activityData.questionCount ??
                0
            );

          if (
            questionCount <= 0 ||
            savedQuestions.length <
              questionCount
          ) {
            throw new Error(
              "The activity does not have a complete saved question set."
            );
          }

          const previousId =
            typeof learnerData.activeAssignmentId ===
            "string"
              ? learnerData.activeAssignmentId
              : "";

          if (
            previousId
          ) {
            const previousReference =
              doc(
                db,
                "assignments",
                previousId
              );

            const previous =
              await transaction.get(
                previousReference
              );

            if (
              previous.exists() &&
              unfinished(
                String(
                  previous.data()
                    .status ??
                    ""
                )
              )
            ) {
              throw new AssignmentSkipError(
                "Has an unfinished assignment"
              );
            }
          }

          if (
            learnerData.activeSessionId
          ) {
            throw new AssignmentSkipError(
              "Has an active learning session"
            );
          }

          const recommendationHistoryId =
            typeof activityData.recommendationHistoryId ===
            "string"
              ? activityData.recommendationHistoryId
              : "";

          if (
            recommendationHistoryId
          ) {
            if (
              activityData.recommendationLearnerId !==
              learner.id
            ) {
              throw new AssignmentSkipError(
                "Recommended activity belongs to another learner"
              );
            }

            const historyReference =
              doc(
                db,
                "recommendations",
                learner.id,
                "history",
                recommendationHistoryId
              );

            const history =
              await transaction.get(
                historyReference
              );

            if (
              !history.exists() ||
              history.data()
                .teacherId !==
                user.uid ||
              ![
                "approved",
                "adjusted",
              ].includes(
                String(
                  history.data()
                    .status ??
                    ""
                )
              )
            ) {
              throw new Error(
                "Approved recommendation history is unavailable."
              );
            }
          }

          const assignmentData:
            Record<
              string,
              unknown
            > = {
              teacherId:
                user.uid,

              learnerId:
                learner.id,

              activityId:
                activity.id,

              activityTitle:
                activity.title,

              topic:
                activity.topic,

              difficulty:
                activity.difficulty,

              minNumber:
                activity.minNumber,

              maxNumber:
                activity.maxNumber,

              status:
                "assigned",

              hasStarted:
                false,

              currentSessionId:
                null,

              score:
                null,

              totalQuestions:
                activity.questionCount,

              masteryPercent:
                null,

              assignedAt:
                serverTimestamp(),

              completedAt:
                null,

              updatedAt:
                serverTimestamp(),
            };

          if (
            recommendationHistoryId
          ) {
            assignmentData.recommendationHistoryId =
              recommendationHistoryId;
          }

          if (
            operationId
          ) {
            assignmentData.assignmentSource =
              "section";

            assignmentData.sectionAssignmentOperationId =
              operationId;

            assignmentData.sectionGrade =
              normalizeGrade(
                learner.grade
              );

            assignmentData.sectionName =
              learner.section;
          } else {
            assignmentData.assignmentSource =
              "individual";
          }

          transaction.set(
            assignmentReference,
            assignmentData
          );

          transaction.update(
            learnerReference,
            {
              activeAssignmentId:
                assignmentReference.id,

              updatedAt:
                serverTimestamp(),
            }
          );

          transaction.update(
            activityReference,
            {
              assignmentRevision:
                increment(
                  1
                ),

              updatedAt:
                serverTimestamp(),
            }
          );

          if (
            receiptReference
          ) {
            transaction.set(
              receiptReference,
              {
                assignmentId:
                  assignmentReference.id,

                activityId:
                  activity.id,

                createdAt:
                  serverTimestamp(),
              }
            );
          }

          return "success";
        }
      );
    };

  /*
   * =========================
   * INDIVIDUAL ASSIGNMENT
   * =========================
   */

  const handleIndividualAssign =
    async () => {
      if (
        !selectedLearner ||
        !selectedActivity
      ) {
        setError(
          "Select a learner and an activity."
        );

        return;
      }

      if (
        normalizeStatus(
          selectedLearner.status
        ) !==
        "active"
      ) {
        setError(
          "Inactive learners cannot receive a new assignment."
        );

        return;
      }

      const currentUnfinished =
        unfinishedAssignmentForLearner(
          selectedLearner.id
        );

      if (
        currentUnfinished ||
        selectedLearner.activeAssignmentId
      ) {
        setError(
          "This learner already has an unfinished assignment."
        );

        return;
      }

      try {
        setAssigning(
          true
        );

        setError(
          ""
        );

        await assignOneLearner(
          selectedLearner,
          selectedActivity
        );

        navigate(
          `/teacher/learners/${selectedLearner.id}/assignments`
        );
      } catch (
        assignError
      ) {
        console.error(
          "Could not assign activity:",
          assignError
        );

        setError(
          assignError instanceof
          Error
            ? assignError.message
            : "Could not assign activity."
        );
      } finally {
        setAssigning(
          false
        );
      }
    };

  /*
   * =========================
   * REVIEW SECTION
   * =========================
   */

  const handleReviewSection =
    () => {
      setError(
        ""
      );

      setResult(
        null
      );

      if (
        !selectedActivity ||
        !selectedGrade ||
        !selectedSection
      ) {
        setError(
          "Select an activity, grade, and section."
        );

        return;
      }

      if (
        selectedActivity.recommendationHistoryId
      ) {
        setError(
          "Learner-specific recommended activities cannot be assigned to a whole section."
        );

        return;
      }

      if (
        sectionLearners.length ===
        0
      ) {
        setError(
          "This section does not contain any learners."
        );

        return;
      }

      setReviewVisible(
        true
      );
    };

  /*
   * =========================
   * SECTION OPERATION ID
   * =========================
   */

  const getSectionOperationId =
    (): string => {
      if (
        !teacherId ||
        !selectedActivityId ||
        !selectedGrade ||
        !selectedSection
      ) {
        return "";
      }

      const storageKey =
        [
          "mathalino",
          "section-assignment",
          teacherId,
          selectedActivityId,
          selectedGrade,
          normalizeSectionName(
            selectedSection
          ),
        ].join(
          ":"
        );

      const existing =
        window.sessionStorage.getItem(
          storageKey
        );

      if (
        existing
      ) {
        return existing;
      }

      const next =
        typeof crypto.randomUUID ===
        "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()
              .toString(
                36
              )
              .slice(
                2
              )}`;

      window.sessionStorage.setItem(
        storageKey,
        next
      );

      return next;
    };

  const clearSectionOperationId =
    () => {
      if (
        !teacherId ||
        !selectedActivityId ||
        !selectedGrade ||
        !selectedSection
      ) {
        return;
      }

      const storageKey =
        [
          "mathalino",
          "section-assignment",
          teacherId,
          selectedActivityId,
          selectedGrade,
          normalizeSectionName(
            selectedSection
          ),
        ].join(
          ":"
        );

      window.sessionStorage.removeItem(
        storageKey
      );
    };

  /*
   * =========================
   * WHOLE SECTION ASSIGNMENT
   * =========================
   */

  const handleSectionAssign =
    async () => {
      if (
        !selectedActivity ||
        !selectedGrade ||
        !selectedSection
      ) {
        return;
      }

      if (
        eligibleSectionLearners.length ===
        0
      ) {
        setError(
          "There are no eligible learners in this section."
        );

        return;
      }

      const confirmed =
        window.confirm(
          `Assign "${selectedActivity.title}" to ${eligibleSectionLearners.length} eligible learner${
            eligibleSectionLearners.length ===
            1
              ? ""
              : "s"
          } in Grade ${selectedGrade} - ${selectedSection}?`
        );

      if (
        !confirmed
      ) {
        return;
      }

      const operationId =
        getSectionOperationId();

      if (
        !operationId
      ) {
        setError(
          "Could not create the section assignment operation."
        );

        return;
      }

      const nextResult:
        AssignmentResult = {
        successful:
          [],

        skipped:
          skippedSectionLearners.map(
            (
              item
            ) => ({
              learnerId:
                item.learner.id,

              learnerName:
                fullName(
                  item.learner
                ),

              reason:
                item.reason ??
                "Skipped",
            })
          ),

        failed:
          [],
      };

      try {
        setAssigning(
          true
        );

        setError(
          ""
        );

        setResult(
          null
        );

        for (
          const review of
          eligibleSectionLearners
        ) {
          const learner =
            review.learner;

          const safeOperationId =
            operationId.replace(
              /[^a-zA-Z0-9_-]/g,
              ""
            );

          const runId =
            `section_${safeOperationId}`;

          const assignmentId =
            `${runId}_${learner.id}`;

          try {
            const status =
              await assignOneLearner(
                learner,
                selectedActivity,
                assignmentId,
                runId
              );

            nextResult.successful.push({
              learnerId:
                learner.id,

              learnerName:
                fullName(
                  learner
                ),

              reason:
                status ===
                "already-created"
                  ? "Already created during this assignment operation"
                  : undefined,
            });
          } catch (
            learnerError
          ) {
            if (
              learnerError instanceof
              AssignmentSkipError
            ) {
              nextResult.skipped.push({
                learnerId:
                  learner.id,

                learnerName:
                  fullName(
                    learner
                  ),

                reason:
                  learnerError.message,
              });

              continue;
            }

            console.error(
              `Could not assign activity to ${learner.id}:`,
              learnerError
            );

            nextResult.failed.push({
              learnerId:
                learner.id,

              learnerName:
                fullName(
                  learner
                ),

              reason:
                learnerError instanceof
                Error
                  ? learnerError.message
                  : "Unknown assignment error",
            });
          }
        }

        setResult(
          nextResult
        );

        if (
          nextResult.failed.length ===
          0
        ) {
          clearSectionOperationId();
        }
      } finally {
        setAssigning(
          false
        );
      }
    };

  /*
   * =========================
   * UI
   * =========================
   */

  if (
    loading
  ) {
    return (
      <TeacherLayout>

        <div className="teacher-assign-page-loading">
          Loading assignment tools...
        </div>

      </TeacherLayout>
    );
  }

  return (
    <TeacherLayout>

      <div className="teacher-assign-page-heading">

        <span className="teacher-assign-page-eyebrow">
          TEACHING TOOLS
        </span>

        <h2>
          Assign Activity
        </h2>

        <p>
          Assign an activity to one learner or an entire section.
        </p>

      </div>

      {error && (
        <div
          className="teacher-assign-page-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <section className="teacher-assign-mode-card">

        <span className="teacher-assign-section-label">
          ASSIGNMENT TYPE
        </span>

        <div className="teacher-assign-mode-buttons">

          <button
            type="button"
            className={
              mode ===
              "learner"
                ? "active"
                : ""
            }
            disabled={
              assigning
            }
            onClick={() =>
              changeMode(
                "learner"
              )
            }
          >
            Individual Learner
          </button>

          <button
            type="button"
            className={
              mode ===
              "section"
                ? "active"
                : ""
            }
            disabled={
              assigning
            }
            onClick={() =>
              changeMode(
                "section"
              )
            }
          >
            Whole Section
          </button>

        </div>

      </section>

      {mode ===
        "learner" && (
        <section className="teacher-assign-form-card">

          <div className="teacher-assign-form-heading">

            <span className="teacher-assign-section-label">
              INDIVIDUAL ASSIGNMENT
            </span>

            <h3>
              Select Learner & Activity
            </h3>

            <p>
              The learner must be active and have no unfinished assignment.
            </p>

          </div>

          <div className="teacher-assign-form-grid">

            <div className="teacher-assign-field">

              <label htmlFor="assign-learner">
                LEARNER
              </label>

              <select
                id="assign-learner"
                value={
                  selectedLearnerId
                }
                disabled={
                  assigning
                }
                onChange={(
                  event
                ) => {
                  setSelectedLearnerId(
                    event.target.value
                  );

                  clearReview();
                }}
              >

                <option value="">
                  Select learner
                </option>

                {learners.map(
                  (
                    learner
                  ) => (
                    <option
                      key={
                        learner.id
                      }
                      value={
                        learner.id
                      }
                    >
                      {fullName(
                        learner
                      )}{" "}
                      — Grade{" "}
                      {normalizeGrade(
                        learner.grade
                      ) ??
                        learner.grade}
                      {" / "}
                      {
                        learner.section
                      }
                    </option>
                  )
                )}

              </select>

            </div>

            <div className="teacher-assign-field">

              <label htmlFor="assign-individual-activity">
                ACTIVITY
              </label>

              <select
                id="assign-individual-activity"
                value={
                  selectedActivityId
                }
                disabled={
                  assigning
                }
                onChange={(
                  event
                ) => {
                  setSelectedActivityId(
                    event.target.value
                  );

                  clearReview();
                }}
              >

                <option value="">
                  Select activity
                </option>

                {activities.map(
                  (
                    activity
                  ) => (
                    <option
                      key={
                        activity.id
                      }
                      value={
                        activity.id
                      }
                    >
                      {
                        activity.title
                      }
                    </option>
                  )
                )}

              </select>

            </div>

          </div>

          {selectedLearner && (
            <div className="teacher-assign-selected-card">

              <span>
                SELECTED LEARNER
              </span>

              <strong>
                {fullName(
                  selectedLearner
                )}
              </strong>

              <p>
                Grade{" "}
                {normalizeGrade(
                  selectedLearner.grade
                ) ??
                  selectedLearner.grade}
                {" · "}
                {
                  selectedLearner.section
                }
                {" · "}
                {
                  selectedLearner.status
                }
              </p>

              {unfinishedAssignmentForLearner(
                selectedLearner.id
              ) && (
                <div className="teacher-assign-warning">
                  This learner already has an unfinished assignment.
                </div>
              )}

            </div>
          )}

          {selectedActivity && (
            <div className="teacher-assign-activity-preview">

              <span>
                SELECTED ACTIVITY
              </span>

              <strong>
                {
                  selectedActivity.title
                }
              </strong>

              <p>
                {
                  selectedActivity.topic
                }
                {" · "}
                {
                  selectedActivity.questionCount
                }{" "}
                questions
                {" · "}
                {
                  selectedActivity.difficulty
                }
              </p>

            </div>
          )}

          <div className="teacher-assign-actions">

            <button
              type="button"
              className="teacher-assign-secondary"
              disabled={
                assigning
              }
              onClick={() =>
                navigate(
                  "/teacher-dashboard"
                )
              }
            >
              Cancel
            </button>

            <button
              type="button"
              className="teacher-assign-primary"
              disabled={
                assigning ||
                !selectedLearner ||
                !selectedActivity
              }
              onClick={() => {
                void handleIndividualAssign();
              }}
            >
              {assigning
                ? "Assigning..."
                : "Assign Activity"}
            </button>

          </div>

        </section>
      )}

      {mode ===
        "section" && (
        <>

          <section className="teacher-assign-form-card">

            <div className="teacher-assign-form-heading">

              <span className="teacher-assign-section-label">
                WHOLE-SECTION ASSIGNMENT
              </span>

              <h3>
                Select Activity & Class
              </h3>

              <p>
                Review eligible and skipped learners before confirming.
              </p>

            </div>

            <div className="teacher-assign-section-grid">

              <div className="teacher-assign-field">

                <label htmlFor="section-activity">
                  ACTIVITY
                </label>

                <select
                  id="section-activity"
                  value={
                    selectedActivityId
                  }
                  disabled={
                    assigning
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedActivityId(
                      event.target.value
                    );

                    clearReview();
                  }}
                >

                  <option value="">
                    Select activity
                  </option>

                  {generalActivities.map(
                    (
                      activity
                    ) => (
                      <option
                        key={
                          activity.id
                        }
                        value={
                          activity.id
                        }
                      >
                        {
                          activity.title
                        }
                      </option>
                    )
                  )}

                </select>

              </div>

              <div className="teacher-assign-field">

                <label htmlFor="section-grade">
                  GRADE
                </label>

                <select
                  id="section-grade"
                  value={
                    selectedGrade
                  }
                  disabled={
                    assigning
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedGrade(
                      event.target.value as
                        | SupportedGrade
                        | ""
                    );

                    setSelectedSection(
                      ""
                    );

                    clearReview();
                  }}
                >

                  <option value="">
                    Select grade
                  </option>

                  <option value="1">
                    Grade 1
                  </option>

                  <option value="2">
                    Grade 2
                  </option>

                </select>

              </div>

              <div className="teacher-assign-field">

                <label htmlFor="section-name">
                  SECTION
                </label>

                <select
                  id="section-name"
                  value={
                    selectedSection
                  }
                  disabled={
                    assigning ||
                    !selectedGrade
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedSection(
                      event.target.value
                    );

                    clearReview();
                  }}
                >

                  <option value="">
                    {!selectedGrade
                      ? "Select grade first"
                      : availableSections.length ===
                          0
                        ? "No sections available"
                        : "Select section"}
                  </option>

                  {availableSections.map(
                    (
                      section
                    ) => (
                      <option
                        key={
                          section.id
                        }
                        value={
                          section.name
                        }
                      >
                        {
                          section.name
                        }
                      </option>
                    )
                  )}

                </select>

              </div>

            </div>

            {selectedActivity && (
              <div className="teacher-assign-activity-preview">

                <span>
                  ACTIVITY
                </span>

                <strong>
                  {
                    selectedActivity.title
                  }
                </strong>

                <p>
                  {
                    selectedActivity.topic
                  }
                  {" · "}
                  {
                    selectedActivity.questionCount
                  }{" "}
                  questions
                  {" · "}
                  {
                    selectedActivity.difficulty
                  }
                </p>

              </div>
            )}

            <div className="teacher-assign-actions">

              <button
                type="button"
                className="teacher-assign-secondary"
                disabled={
                  assigning
                }
                onClick={() =>
                  navigate(
                    "/teacher-dashboard"
                  )
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="teacher-assign-primary"
                disabled={
                  assigning ||
                  !selectedActivity ||
                  !selectedGrade ||
                  !selectedSection
                }
                onClick={
                  handleReviewSection
                }
              >
                Review Assignment
              </button>

            </div>

          </section>

          {reviewVisible && (
            <section className="teacher-assign-review-card">

              <div className="teacher-assign-review-heading">

                <div>

                  <span className="teacher-assign-section-label">
                    REVIEW
                  </span>

                  <h3>
                    Grade{" "}
                    {
                      selectedGrade
                    }{" "}
                    —{" "}
                    {
                      selectedSection
                    }
                  </h3>

                  <p>
                    Check who will receive the assignment before confirming.
                  </p>

                </div>

                <div className="teacher-assign-review-counts">

                  <div>

                    <strong>
                      {
                        eligibleSectionLearners.length
                      }
                    </strong>

                    <span>
                      Eligible
                    </span>

                  </div>

                  <div>

                    <strong>
                      {
                        skippedSectionLearners.length
                      }
                    </strong>

                    <span>
                      Skipped
                    </span>

                  </div>

                </div>

              </div>

              <div className="teacher-assign-review-list">

                {sectionReview.map(
                  (
                    review
                  ) => (
                    <div
                      key={
                        review.learner.id
                      }
                      className={
                        review.eligible
                          ? "teacher-assign-review-row eligible"
                          : "teacher-assign-review-row skipped"
                      }
                    >

                      <div>

                        <strong>
                          {fullName(
                            review.learner
                          )}
                        </strong>

                        <span>
                          Grade{" "}
                          {normalizeGrade(
                            review.learner.grade
                          ) ??
                            review.learner.grade}
                          {" · "}
                          {
                            review.learner.section
                          }
                        </span>

                      </div>

                      {review.eligible ? (
                        <span className="teacher-assign-review-status eligible">
                          Eligible
                        </span>
                      ) : (
                        <div className="teacher-assign-skip-reason">

                          <span className="teacher-assign-review-status skipped">
                            Skipped
                          </span>

                          <small>
                            {
                              review.reason
                            }
                          </small>

                        </div>
                      )}

                    </div>
                  )
                )}

              </div>

              <div className="teacher-assign-actions">

                <button
                  type="button"
                  className="teacher-assign-secondary"
                  disabled={
                    assigning
                  }
                  onClick={() =>
                    setReviewVisible(
                      false
                    )
                  }
                >
                  Back
                </button>

                <button
                  type="button"
                  className="teacher-assign-primary"
                  disabled={
                    assigning ||
                    eligibleSectionLearners.length ===
                      0
                  }
                  onClick={() => {
                    void handleSectionAssign();
                  }}
                >
                  {assigning
                    ? "Assigning..."
                    : `Confirm ${eligibleSectionLearners.length} Assignment${
                        eligibleSectionLearners.length ===
                        1
                          ? ""
                          : "s"
                      }`}
                </button>

              </div>

            </section>
          )}

        </>
      )}

      {result && (
        <section className="teacher-assign-results-card">

          <span className="teacher-assign-section-label">
            ASSIGNMENT RESULT
          </span>

          <h3>
            Section assignment completed
          </h3>

          <div className="teacher-assign-result-summary">

            <div>

              <strong>
                {
                  result.successful.length
                }
              </strong>

              <span>
                Successful
              </span>

            </div>

            <div>

              <strong>
                {
                  result.skipped.length
                }
              </strong>

              <span>
                Skipped
              </span>

            </div>

            <div>

              <strong>
                {
                  result.failed.length
                }
              </strong>

              <span>
                Failed
              </span>

            </div>

          </div>

          {result.successful.length >
            0 && (
            <div className="teacher-assign-result-group success">

              <h4>
                Successful
              </h4>

              {result.successful.map(
                (
                  item
                ) => (
                  <div
                    key={
                      item.learnerId
                    }
                  >
                    <strong>
                      {
                        item.learnerName
                      }
                    </strong>

                    {item.reason && (
                      <span>
                        {
                          item.reason
                        }
                      </span>
                    )}
                  </div>
                )
              )}

            </div>
          )}

          {result.skipped.length >
            0 && (
            <div className="teacher-assign-result-group skipped">

              <h4>
                Skipped
              </h4>

              {result.skipped.map(
                (
                  item
                ) => (
                  <div
                    key={
                      item.learnerId
                    }
                  >
                    <strong>
                      {
                        item.learnerName
                      }
                    </strong>

                    <span>
                      {
                        item.reason
                      }
                    </span>
                  </div>
                )
              )}

            </div>
          )}

          {result.failed.length >
            0 && (
            <div className="teacher-assign-result-group failed">

              <h4>
                Failed
              </h4>

              {result.failed.map(
                (
                  item
                ) => (
                  <div
                    key={
                      item.learnerId
                    }
                  >
                    <strong>
                      {
                        item.learnerName
                      }
                    </strong>

                    <span>
                      {
                        item.reason
                      }
                    </span>
                  </div>
                )
              )}

              <p>
                You can press Confirm again to safely retry failed learners. Successful assignments will not be duplicated.
              </p>

            </div>
          )}

        </section>
      )}

    </TeacherLayout>
  );
}

export default TeacherAssignActivityPage;