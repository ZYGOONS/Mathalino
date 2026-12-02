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
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Timestamp,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  cleanSectionName,
  normalizeGrade,
  sectionIdentity,
  subscribeTeacherSections,
  validSchoolYear,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherLearnerAssignmentsPage.css";

/* =========================
   TYPES
   ========================= */

interface Learner {
  id: string;

  teacherId: string;

  firstName: string;
  lastName: string;

  grade: string;
  section: string;
  schoolYear: string;

  status: string;

  sectionArchiveId:
    | string
    | null;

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

  questionCount: number;
  savedQuestionsCount: number;

  minNumber: number;
  maxNumber: number;

  status: string;

  libraryVisible: boolean;
  trashed: boolean;

  recommendationHistoryId:
    | string
    | null;

  recommendationLearnerId:
    | string
    | null;
}

interface Assignment {
  id: string;

  teacherId: string;
  learnerId: string;

  activityId: string;
  activityTitle: string;

  topic: string;
  difficulty: string;

  totalQuestions:
    | number
    | null;

  status: string;

  hasStarted: boolean;

  currentSessionId:
    | string
    | null;

  assignedAt:
    | Timestamp
    | null;

  recommendationHistoryId:
    | string
    | null;
}

interface RegistrySection {
  grade: SupportedGrade;

  name: string;
  schoolYear: string;

  identity: string;
}

/* =========================
   HELPERS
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

function unfinished(
  status: unknown
): boolean {
  const normalized =
    normalizeStatus(
      status
    );

  return (
    normalized ===
      "assigned" ||
    normalized ===
      "in_progress"
  );
}

function cancellable(
  assignment: Assignment
): boolean {
  return (
    normalizeStatus(
      assignment.status
    ) ===
      "assigned" &&
    !assignment.hasStarted &&
    !assignment.currentSessionId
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
    .filter(Boolean)
    .join(" ");
}

function formatAssignedDate(
  value:
    Timestamp | null
): string {
  if (
    !value
  ) {
    return "Not recorded";
  }

  return value
    .toDate()
    .toLocaleString(
      "en-US",
      {
        month:
          "short",

        day:
          "numeric",

        year:
          "numeric",

        hour:
          "numeric",

        minute:
          "2-digit",
      }
    );
}

function registrySections(
  value: unknown
): RegistrySection[] {
  if (
    !Array.isArray(
      value
    )
  ) {
    return [];
  }

  return value
    .map(
      (
        raw
      ): RegistrySection | null => {
        if (
          !raw ||
          typeof raw !==
            "object"
        ) {
          return null;
        }

        const data =
          raw as Record<
            string,
            unknown
          >;

        if (
          data.archived ===
          true
        ) {
          return null;
        }

        const grade =
          normalizeGrade(
            data.grade
          );

        const name =
          cleanSectionName(
            String(
              data.name ??
                ""
            )
          );

        const schoolYear =
          String(
            data.schoolYear ??
              ""
          ).trim();

        if (
          !grade ||
          !name ||
          !validSchoolYear(
            schoolYear
          )
        ) {
          return null;
        }

        return {
          grade,

          name,

          schoolYear,

          identity:
            sectionIdentity(
              schoolYear,
              grade,
              name
            ),
        };
      }
    )
    .filter(
      (
        section
      ): section is RegistrySection =>
        section !==
        null
    );
}

function learnerMatchesSection(
  learner: {
    grade: unknown;
    section: unknown;
    schoolYear: unknown;
  },
  section: {
    grade: SupportedGrade;
    name: string;
    schoolYear: string;
  }
): boolean {
  const learnerGrade =
    normalizeGrade(
      learner.grade
    );

  const learnerSection =
    cleanSectionName(
      String(
        learner.section ??
          ""
      )
    );

  const learnerYear =
    String(
      learner.schoolYear ??
        ""
    ).trim();

  return (
    learnerGrade ===
      section.grade &&
    learnerSection.toLowerCase() ===
      cleanSectionName(
        section.name
      ).toLowerCase() &&
    learnerYear ===
      section.schoolYear
  );
}

function activityMatchesGrade(
  activityGrade: unknown,
  learnerGrade:
    SupportedGrade
): boolean {
  const normalizedActivityGrade =
    normalizeGrade(
      activityGrade
    );

  /*
   * Keep legacy/missing-grade activities
   * visible rather than inventing a grade.
   */
  return (
    normalizedActivityGrade ===
      null ||
    normalizedActivityGrade ===
      learnerGrade
  );
}

/* =========================
   PAGE
   ========================= */

function TeacherLearnerAssignmentsPage() {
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
    assignments,
    setAssignments,
  ] =
    useState<Assignment[]>(
      []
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
    assignDialogOpen,
    setAssignDialogOpen,
  ] =
    useState(false);

  const [
    selectedActivityId,
    setSelectedActivityId,
  ] =
    useState("");

  const [
    assigning,
    setAssigning,
  ] =
    useState(false);

  const [
    cancellingId,
    setCancellingId,
  ] =
    useState<
      string | null
    >(
      null
    );

  /* =========================
     LOAD
     ========================= */

  useEffect(() => {
    if (
      !learnerId
    ) {
      navigate(
        "/teacher/learners"
      );

      return;
    }

    let unsubscribeLearner:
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
          if (
            !user
          ) {
            navigate(
              "/"
            );

            return;
          }

          setLoading(
            true
          );

          setError(
            ""
          );

          /* LEARNER */

          unsubscribeLearner =
            onSnapshot(
              doc(
                db,
                "learners",
                learnerId
              ),

              (
                snapshot
              ) => {
                if (
                  !snapshot.exists() ||
                  snapshot.data()
                    .teacherId !==
                    user.uid
                ) {
                  setLearner(
                    null
                  );

                  setError(
                    "Learner is unavailable."
                  );

                  setLoading(
                    false
                  );

                  return;
                }

                const data =
                  snapshot.data();

                setLearner({
                  id:
                    snapshot.id,

                  teacherId:
                    String(
                      data.teacherId ??
                        ""
                    ),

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

                  schoolYear:
                    String(
                      data.schoolYear ??
                        ""
                    ),

                  status:
                    String(
                      data.status ??
                        "active"
                    ),

                  sectionArchiveId:
                    typeof data.sectionArchiveId ===
                      "string" &&
                    data.sectionArchiveId.trim()
                      ? data.sectionArchiveId
                      : null,

                  activeAssignmentId:
                    typeof data.activeAssignmentId ===
                      "string" &&
                    data.activeAssignmentId.trim()
                      ? data.activeAssignmentId
                      : null,

                  activeSessionId:
                    typeof data.activeSessionId ===
                      "string" &&
                    data.activeSessionId.trim()
                      ? data.activeSessionId
                      : null,
                });

                setLoading(
                  false
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load learner:",
                  snapshotError
                );

                setError(
                  "Could not load learner."
                );

                setLoading(
                  false
                );
              }
            );

          /* SECTIONS */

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
              },

              (
                sectionError
              ) => {
                console.error(
                  "Could not load sections:",
                  sectionError
                );

                setError(
                  "Could not load registered sections."
                );
              }
            );

          /* ACTIVITIES */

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

                          minNumber:
                            Number(
                              data.minNumber ??
                                0
                            ),

                          maxNumber:
                            Number(
                              data.maxNumber ??
                                10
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
                      (
                        activity
                      ) =>
                        normalizeStatus(
                          activity.status
                        ) ===
                          "active" &&
                        activity.libraryVisible &&
                        !activity.trashed &&
                        Number.isInteger(
                          activity.questionCount
                        ) &&
                        activity.questionCount >=
                          1 &&
                        activity.questionCount <=
                          100 &&
                        activity.savedQuestionsCount >=
                          activity.questionCount
                    )
                    .sort(
                      (
                        first,
                        second
                      ) => {
                        const topicComparison =
                          first.topic.localeCompare(
                            second.topic,
                            undefined,
                            {
                              sensitivity:
                                "base",
                            }
                          );

                        if (
                          topicComparison !==
                          0
                        ) {
                          return topicComparison;
                        }

                        return first.title.localeCompare(
                          second.title,
                          undefined,
                          {
                            sensitivity:
                              "base",
                          }
                        );
                      }
                    );

                setActivities(
                  list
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
              }
            );

          /* ASSIGNMENTS */

          unsubscribeAssignments =
            onSnapshot(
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
              ),

              (
                snapshot
              ) => {
                const list =
                  snapshot.docs
                    .map(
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

                          activityId:
                            String(
                              data.activityId ??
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

                          totalQuestions:
                            data.totalQuestions ===
                              null ||
                            data.totalQuestions ===
                              undefined
                              ? null
                              : Number(
                                  data.totalQuestions
                                ),

                          status:
                            String(
                              data.status ??
                                ""
                            ),

                          hasStarted:
                            data.hasStarted ===
                            true,

                          currentSessionId:
                            typeof data.currentSessionId ===
                              "string" &&
                            data.currentSessionId.trim()
                              ? data.currentSessionId
                              : null,

                          assignedAt:
                            data.assignedAt ??
                            null,

                          recommendationHistoryId:
                            typeof data.recommendationHistoryId ===
                              "string"
                              ? data.recommendationHistoryId
                              : null,
                        };
                      }
                    )
                    .sort(
                      (
                        first,
                        second
                      ) =>
                        (
                          second.assignedAt
                            ?.seconds ??
                          0
                        ) -
                        (
                          first.assignedAt
                            ?.seconds ??
                          0
                        )
                    );

                setAssignments(
                  list
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load assignments:",
                  snapshotError
                );

                setError(
                  "Could not load assignments."
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeLearner?.();
      unsubscribeActivities?.();
      unsubscribeAssignments?.();
      unsubscribeSections?.();
    };
  }, [
    learnerId,
    navigate,
  ]);

  /* =========================
     ELIGIBILITY
     ========================= */

  const learnerSection =
    useMemo(
      () => {
        if (
          !learner
        ) {
          return null;
        }

        return (
          sections.find(
            (
              section
            ) =>
              learnerMatchesSection(
                learner,
                section
              )
          ) ??
          null
        );
      },
      [
        learner,
        sections,
      ]
    );

  const learnerEligible =
    Boolean(
      learner &&
      normalizeStatus(
        learner.status
      ) ===
        "active" &&
      !learner.sectionArchiveId &&
      validSchoolYear(
        learner.schoolYear
      ) &&
      learnerSection
    );

  const unfinishedAssignment =
    useMemo(
      () =>
        assignments.find(
          (
            assignment
          ) =>
            unfinished(
              assignment.status
            )
        ) ??
        null,
      [
        assignments,
      ]
    );

  const availableActivities =
    useMemo(
      () => {
        if (
          !learner ||
          !learnerEligible
        ) {
          return [];
        }

        const grade =
          normalizeGrade(
            learner.grade
          );

        if (
          !grade
        ) {
          return [];
        }

        return activities.filter(
          (
            activity
          ) => {
            if (
              !activityMatchesGrade(
                activity.grade,
                grade
              )
            ) {
              return false;
            }

            if (
              activity.recommendationHistoryId
            ) {
              return (
                activity.recommendationLearnerId ===
                learner.id
              );
            }

            return true;
          }
        );
      },
      [
        activities,
        learner,
        learnerEligible,
      ]
    );

  const activityGroups =
    useMemo(
      () => {
        const groups =
          new Map<
            string,
            Activity[]
          >();

        availableActivities.forEach(
          (
            activity
          ) => {
            const topic =
              activity.topic ||
              "Other";

            const current =
              groups.get(
                topic
              ) ??
              [];

            current.push(
              activity
            );

            groups.set(
              topic,
              current
            );
          }
        );

        return Array.from(
          groups.entries()
        ).sort(
          (
            [
              first,
            ],
            [
              second,
            ]
          ) =>
            first.localeCompare(
              second
            )
        );
      },
      [
        availableActivities,
      ]
    );

  const selectedActivity =
    availableActivities.find(
      (
        activity
      ) =>
        activity.id ===
        selectedActivityId
    ) ??
    null;

  /* =========================
     ASSIGN
     ========================= */

  const handleAssign =
    async () => {
      if (
        !learner ||
        !learnerId ||
        !selectedActivity ||
        !learnerEligible
      ) {
        setError(
          "This learner is not currently eligible for a new assignment."
        );

        return;
      }

      const user =
        auth.currentUser;

      if (
        !user
      ) {
        navigate(
          "/"
        );

        return;
      }

      if (
        unfinishedAssignment
      ) {
        setError(
          `This learner already has an unfinished activity: ${unfinishedAssignment.activityTitle}. Finish or cancel it first.`
        );

        return;
      }

      if (
        learner.activeSessionId
      ) {
        setError(
          "This learner currently has an active learning session."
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

        const assignmentReference =
          doc(
            collection(
              db,
              "assignments"
            )
          );

        const activityReference =
          doc(
            db,
            "activities",
            selectedActivity.id
          );

        const learnerReference =
          doc(
            db,
            "learners",
            learner.id
          );

        const registryReference =
          doc(
            db,
            "teacherSections",
            user.uid
          );

        await runTransaction(
          db,
          async (
            transaction
          ) => {
            if (
              auth.currentUser?.uid !==
              user.uid
            ) {
              throw new Error(
                "Teacher account changed. Reopen this page."
              );
            }

            /*
             * READ CURRENT RECORDS
             */

            const currentActivity =
              await transaction.get(
                activityReference
              );

            const currentLearner =
              await transaction.get(
                learnerReference
              );

            const currentRegistry =
              await transaction.get(
                registryReference
              );

            if (
              !currentActivity.exists() ||
              !currentLearner.exists() ||
              !currentRegistry.exists()
            ) {
              throw new Error(
                "Activity, learner, or section information is no longer available."
              );
            }

            const activityData =
              currentActivity.data();

            const learnerData =
              currentLearner.data();

            /*
             * OWNERSHIP
             */

            if (
              String(
                activityData.teacherId ??
                  ""
              ) !==
                user.uid ||
              String(
                learnerData.teacherId ??
                  ""
              ) !==
                user.uid
            ) {
              throw new Error(
                "Activity or learner ownership changed."
              );
            }

            /*
             * LEARNER PLACEMENT
             */

            if (
              normalizeStatus(
                learnerData.status
              ) !==
              "active"
            ) {
              throw new Error(
                "Inactive learners cannot receive a new assignment."
              );
            }

            if (
              typeof learnerData.sectionArchiveId ===
                "string" &&
              learnerData.sectionArchiveId.trim()
            ) {
              throw new Error(
                "Archived learners cannot receive a new assignment."
              );
            }

            const learnerGrade =
              normalizeGrade(
                learnerData.grade
              );

            const learnerSectionName =
              cleanSectionName(
                String(
                  learnerData.section ??
                    ""
                )
              );

            const learnerSchoolYear =
              String(
                learnerData.schoolYear ??
                  ""
              ).trim();

            if (
              !learnerGrade ||
              !learnerSectionName ||
              !validSchoolYear(
                learnerSchoolYear
              )
            ) {
              throw new Error(
                "The learner's section placement is incomplete."
              );
            }

            const currentSections =
              registrySections(
                currentRegistry.data()
                  .sections
              );

            const placementIdentity =
              sectionIdentity(
                learnerSchoolYear,
                learnerGrade,
                learnerSectionName
              );

            const activePlacement =
              currentSections.find(
                (
                  section
                ) =>
                  section.identity ===
                  placementIdentity
              );

            if (
              !activePlacement
            ) {
              throw new Error(
                "The learner no longer belongs to an active registered section."
              );
            }

            /*
             * ACTIVITY
             */

            if (
              normalizeStatus(
                activityData.status
              ) !==
                "active" ||
              activityData.trashed ===
                true ||
              activityData.libraryVisible ===
                false
            ) {
              throw new Error(
                "This activity is no longer available."
              );
            }

            const questionCount =
              Number(
                activityData.questionCount ??
                  0
              );

            const savedQuestions =
              Array.isArray(
                activityData.savedQuestions
              )
                ? activityData.savedQuestions
                : [];

            if (
              !Number.isInteger(
                questionCount
              ) ||
              questionCount <
                1 ||
              questionCount >
                100 ||
              savedQuestions.length <
                questionCount
            ) {
              throw new Error(
                "The activity does not have a complete saved question set."
              );
            }

            if (
              !activityMatchesGrade(
                activityData.grade,
                learnerGrade
              )
            ) {
              throw new Error(
                "The activity grade does not match this learner."
              );
            }

            /*
             * ACTIVE ASSIGNMENT
             */

            const previousAssignmentId =
              typeof learnerData.activeAssignmentId ===
                "string" &&
              learnerData.activeAssignmentId.trim()
                ? learnerData.activeAssignmentId
                : "";

            const previousAssignment =
              previousAssignmentId
                ? await transaction.get(
                    doc(
                      db,
                      "assignments",
                      previousAssignmentId
                    )
                  )
                : null;

            if (
              previousAssignment?.exists() &&
              unfinished(
                previousAssignment.data()
                  .status
              )
            ) {
              throw new Error(
                "This learner already has an unfinished activity."
              );
            }

            /*
             * ACTIVE SESSION
             */

            const activeSessionId =
              typeof learnerData.activeSessionId ===
                "string" &&
              learnerData.activeSessionId.trim()
                ? learnerData.activeSessionId
                : "";

            const activeSession =
              activeSessionId
                ? await transaction.get(
                    doc(
                      db,
                      "liveSessions",
                      activeSessionId
                    )
                  )
                : null;

            if (
              activeSession?.exists() &&
              normalizeStatus(
                activeSession.data()
                  .status
              ) ===
                "active"
            ) {
              throw new Error(
                "This learner currently has an active learning session."
              );
            }

            /*
             * RECOMMENDATION HISTORY
             */

            const recommendationHistoryId =
              typeof activityData.recommendationHistoryId ===
                "string" &&
              activityData.recommendationHistoryId.trim()
                ? activityData.recommendationHistoryId
                : "";

            const recommendationHistory =
              recommendationHistoryId
                ? await transaction.get(
                    doc(
                      db,
                      "recommendations",
                      learner.id,
                      "history",
                      recommendationHistoryId
                    )
                  )
                : null;

            if (
              recommendationHistoryId
            ) {
              if (
                String(
                  activityData.recommendationLearnerId ??
                    ""
                ) !==
                learner.id
              ) {
                throw new Error(
                  "This recommended activity belongs to another learner."
                );
              }

              if (
                !recommendationHistory?.exists() ||
                String(
                  recommendationHistory.data()
                    .teacherId ??
                    ""
                ) !==
                  user.uid ||
                ![
                  "approved",
                  "adjusted",
                ].includes(
                  normalizeStatus(
                    recommendationHistory.data()
                      .status
                  )
                )
              ) {
                throw new Error(
                  "Approved recommendation history is unavailable."
                );
              }
            }

            /*
             * ALL READS COMPLETE
             */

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
                  currentActivity.id,

                activityTitle:
                  String(
                    activityData.title ??
                      selectedActivity.title
                  ),

                topic:
                  String(
                    activityData.topic ??
                      selectedActivity.topic
                  ),

                difficulty:
                  String(
                    activityData.difficulty ??
                      selectedActivity.difficulty
                  ),

                minNumber:
                  Number(
                    activityData.minNumber ??
                      selectedActivity.minNumber
                  ),

                maxNumber:
                  Number(
                    activityData.maxNumber ??
                      selectedActivity.maxNumber
                  ),

                status:
                  "assigned",

                hasStarted:
                  false,

                currentSessionId:
                  null,

                score:
                  null,

                totalQuestions:
                  questionCount,

                masteryPercent:
                  null,

                firstAttemptPercent:
                  null,

                assignmentSource:
                  "individual",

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
          }
        );

        setAssignDialogOpen(
          false
        );

        setSelectedActivityId(
          ""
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

  /* =========================
     CANCEL
     ========================= */

  const handleCancel =
    async (
      assignment:
        Assignment
    ) => {
      if (
        !cancellable(
          assignment
        )
      ) {
        setError(
          "Only an assignment that has not started can be cancelled."
        );

        return;
      }

      const user =
        auth.currentUser;

      if (
        !user
      ) {
        navigate(
          "/"
        );

        return;
      }

      try {
        setCancellingId(
          assignment.id
        );

        setError(
          ""
        );

        await runTransaction(
          db,
          async (
            transaction
          ) => {
            if (
              auth.currentUser?.uid !==
              user.uid
            ) {
              throw new Error(
                "Teacher account changed. Reopen this page."
              );
            }

            const assignmentReference =
              doc(
                db,
                "assignments",
                assignment.id
              );

            /*
             * READ ASSIGNMENT
             */

            const currentAssignment =
              await transaction.get(
                assignmentReference
              );

            if (
              !currentAssignment.exists()
            ) {
              throw new Error(
                "Assignment is unavailable."
              );
            }

            const assignmentData =
              currentAssignment.data();

            if (
              String(
                assignmentData.teacherId ??
                  ""
              ) !==
                user.uid ||
              String(
                assignmentData.learnerId ??
                  ""
              ) !==
                learnerId
            ) {
              throw new Error(
                "Assignment ownership changed."
              );
            }

            /*
             * START GUARDS
             */

            if (
              normalizeStatus(
                assignmentData.status
              ) !==
              "assigned"
            ) {
              throw new Error(
                "Only an assignment waiting to start can be cancelled."
              );
            }

            if (
              assignmentData.hasStarted ===
              true
            ) {
              throw new Error(
                "This assignment has already started and can no longer be cancelled here."
              );
            }

            if (
              typeof assignmentData.currentSessionId ===
                "string" &&
              assignmentData.currentSessionId.trim()
            ) {
              throw new Error(
                "This assignment is connected to a learning session."
              );
            }

            const learnerReference =
              doc(
                db,
                "learners",
                String(
                  assignmentData.learnerId ??
                    ""
                )
              );

            const currentLearner =
              await transaction.get(
                learnerReference
              );

            if (
              !currentLearner.exists() ||
              String(
                currentLearner.data()
                  .teacherId ??
                  ""
              ) !==
                user.uid
            ) {
              throw new Error(
                "Learner is unavailable."
              );
            }

            const learnerData =
              currentLearner.data();

            /*
             * The assignment being cancelled
             * must still be the learner's
             * claimed unfinished work.
             */

            if (
              String(
                learnerData.activeAssignmentId ??
                  ""
              ) !==
              assignment.id
            ) {
              throw new Error(
                "The learner's active assignment changed. Refresh this page."
              );
            }

            /*
             * ACTIVE SESSION GUARD
             */

            const activeSessionId =
              typeof learnerData.activeSessionId ===
                "string" &&
              learnerData.activeSessionId.trim()
                ? learnerData.activeSessionId
                : "";

            const activeSession =
              activeSessionId
                ? await transaction.get(
                    doc(
                      db,
                      "liveSessions",
                      activeSessionId
                    )
                  )
                : null;

            if (
              activeSession?.exists() &&
              normalizeStatus(
                activeSession.data()
                  .status
              ) ===
                "active"
            ) {
              throw new Error(
                "Stop the learner's live session before cancelling this assignment."
              );
            }

            /*
             * ALL READS COMPLETE
             */

            transaction.update(
              assignmentReference,
              {
                status:
                  "cancelled",

                cancelledAt:
                  serverTimestamp(),

                updatedAt:
                  serverTimestamp(),
              }
            );

            transaction.update(
              learnerReference,
              {
                activeAssignmentId:
                  null,

                updatedAt:
                  serverTimestamp(),
              }
            );
          }
        );
      } catch (
        cancelError
      ) {
        console.error(
          "Could not cancel assignment:",
          cancelError
        );

        setError(
          cancelError instanceof
          Error
            ? cancelError.message
            : "Could not cancel assignment."
        );
      } finally {
        setCancellingId(
          null
        );
      }
    };

  /* =========================
     UI
     ========================= */

  return (
    <TeacherLayout>

      <div className="teacher-assignments-heading">

        <div>

          <button
            type="button"
            className="teacher-assignments-back"
            onClick={() =>
              navigate(
                `/teacher/learners/${learnerId}`
              )
            }
          >
            ← Learner Details
          </button>

          <span className="teacher-assignments-eyebrow">
            LEARNER ACTIVITIES
          </span>

          <h2>
            Assigned Activities
          </h2>

          <p>
            {learner
              ? `Manage activities assigned to ${fullName(
                  learner
                )}.`
              : "Manage learner activities."}
          </p>

        </div>

        <button
          type="button"
          className="teacher-assign-button"
          disabled={
            !learnerEligible ||
            Boolean(
              unfinishedAssignment
            ) ||
            Boolean(
              learner?.activeSessionId
            )
          }
          onClick={() => {
            setError(
              ""
            );

            setSelectedActivityId(
              ""
            );

            setAssignDialogOpen(
              true
            );
          }}
        >
          + Assign Activity
        </button>

      </div>

      {error && (
        <div
          className="teacher-assignments-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="teacher-assignments-loading">
          Loading assignments...
        </div>
      )}

      {!loading &&
        learner &&
        !learnerEligible && (
          <div
            className="teacher-assignments-error"
            role="status"
          >
            This learner is not currently in an active registered school-year section. Update the learner or section before assigning new work.
          </div>
        )}

      {!loading &&
        learner &&
        unfinishedAssignment && (
          <section className="teacher-assignment-current">

            <div className="teacher-assignment-status-line">

              <span
                className={
                  normalizeStatus(
                    unfinishedAssignment.status
                  ) ===
                  "in_progress"
                    ? "teacher-assignment-status progress"
                    : "teacher-assignment-status ready"
                }
              >
                {normalizeStatus(
                  unfinishedAssignment.status
                ) ===
                "in_progress"
                  ? "IN PROGRESS"
                  : "READY TO START"}
              </span>

            </div>

            <h3>
              {
                unfinishedAssignment.activityTitle
              }
            </h3>

            <div className="teacher-assignment-meta">

              <span>
                {
                  unfinishedAssignment.topic
                }
              </span>

              <span>
                {unfinishedAssignment.totalQuestions ??
                  "—"}{" "}
                questions
              </span>

              <span>
                {unfinishedAssignment.difficulty
                  .charAt(
                    0
                  )
                  .toUpperCase() +
                  unfinishedAssignment.difficulty.slice(
                    1
                  )}
              </span>

            </div>

            {unfinishedAssignment.recommendationHistoryId && (
              <p className="teacher-assignment-recommendation">
                From an approved recommendation
              </p>
            )}

            <p className="teacher-assignment-date">
              Assigned:{" "}
              {formatAssignedDate(
                unfinishedAssignment.assignedAt
              )}
            </p>

            <div className="teacher-assignment-instruction">

              {normalizeStatus(
                unfinishedAssignment.status
              ) ===
              "assigned"
                ? "Tap the learner's card on an available Smart Board to begin."
                : "Learning now · follow along in Live Sessions."}

            </div>

            {cancellable(
              unfinishedAssignment
            ) && (
              <button
                type="button"
                className="teacher-assignment-cancel"
                disabled={
                  cancellingId ===
                  unfinishedAssignment.id
                }
                onClick={() => {
                  void handleCancel(
                    unfinishedAssignment
                  );
                }}
              >
                {cancellingId ===
                unfinishedAssignment.id
                  ? "Cancelling..."
                  : "Cancel Assignment"}
              </button>
            )}

            {!cancellable(
              unfinishedAssignment
            ) &&
              normalizeStatus(
                unfinishedAssignment.status
              ) ===
                "assigned" && (
              <div className="teacher-assignment-instruction">
                This assignment has already started or is connected to a session and can no longer be cancelled from this screen.
              </div>
            )}

          </section>
        )}

      {!loading &&
        learner &&
        !unfinishedAssignment && (
          <section className="teacher-assignments-empty">

            <h3>
              No activity assigned
            </h3>

            <p>
              {learnerEligible
                ? "Ready for the next activity. Assign one from the teacher's activity library."
                : "This learner must belong to an active registered section before receiving new work."}
            </p>

            <button
              type="button"
              disabled={
                !learnerEligible ||
                Boolean(
                  learner.activeSessionId
                )
              }
              onClick={() => {
                setSelectedActivityId(
                  ""
                );

                setAssignDialogOpen(
                  true
                );
              }}
            >
              Assign an Activity
            </button>

          </section>
        )}

      {/* =========================
          ASSIGN MODAL
          ========================= */}

      {assignDialogOpen && (
        <div className="teacher-assignment-modal-backdrop">

          <div className="teacher-assignment-modal">

            <span className="teacher-assignment-modal-label">
              NEW ASSIGNMENT
            </span>

            <h3>
              Assign Activity
            </h3>

            <p>
              Choose an active activity for{" "}
              <strong>
                {fullName(
                  learner
                )}
              </strong>
              .
            </p>

            {learner &&
              learnerSection && (
              <div className="teacher-assignment-preview">

                <strong>
                  Current Class
                </strong>

                <span>
                  {
                    learner.schoolYear
                  }
                </span>

                <span>
                  Grade{" "}
                  {
                    learnerSection.grade
                  }
                </span>

                <span>
                  {
                    learnerSection.name
                  }
                </span>

              </div>
            )}

            <label htmlFor="activity-select">
              ACTIVITY
            </label>

            <select
              id="activity-select"
              value={
                selectedActivityId
              }
              disabled={
                assigning
              }
              onChange={(
                event
              ) =>
                setSelectedActivityId(
                  event.target.value
                )
              }
            >

              <option value="">
                Select activity
              </option>

              {activityGroups.map(
                (
                  [
                    topic,
                    group,
                  ]
                ) => (
                  <optgroup
                    key={
                      topic
                    }
                    label={
                      topic
                    }
                  >

                    {group.map(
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

                  </optgroup>
                )
              )}

            </select>

            {selectedActivity && (
              <div className="teacher-assignment-preview">

                <strong>
                  {
                    selectedActivity.title
                  }
                </strong>

                <span>
                  {
                    selectedActivity.topic
                  }
                </span>

                <span>
                  {
                    selectedActivity.questionCount
                  }{" "}
                  questions
                </span>

                <span>
                  {
                    selectedActivity.difficulty
                  }
                </span>

                <span>
                  Range:{" "}
                  {
                    selectedActivity.minNumber
                  }
                  –
                  {
                    selectedActivity.maxNumber
                  }
                </span>

              </div>
            )}

            {availableActivities.length ===
              0 && (
              <div className="teacher-assignment-no-activities">
                No compatible active activities are available for this learner.
              </div>
            )}

            <div className="teacher-assignment-modal-actions">

              <button
                type="button"
                className="teacher-assignment-modal-cancel"
                disabled={
                  assigning
                }
                onClick={() => {
                  setAssignDialogOpen(
                    false
                  );

                  setSelectedActivityId(
                    ""
                  );
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                className="teacher-assignment-modal-confirm"
                disabled={
                  assigning ||
                  !selectedActivity ||
                  !learnerEligible
                }
                onClick={() => {
                  void handleAssign();
                }}
              >
                {assigning
                  ? "Assigning..."
                  : "Confirm Assignment"}
              </button>

            </div>

          </div>

        </div>
      )}

    </TeacherLayout>
  );
}

export default TeacherLearnerAssignmentsPage;