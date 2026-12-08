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
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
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

import "./TeacherAssignActivityPage.css";

type AssignmentMode =
  | "learner"
  | "section";

interface Learner {
  id: string;

  firstName: string;
  lastName: string;
  suffix: string;
  storedFullName: string;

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

interface RegistrySection {
  grade: SupportedGrade;

  name: string;
  schoolYear: string;

  identity: string;
}

function fullName(
  learner: Learner
): string {
  return (
    learner.storedFullName.trim() ||
    [
      learner.firstName,
      learner.lastName,
      learner.suffix,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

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

function activityReady(
  activity: Activity
): boolean {
  return (
    normalizeStatus(
      activity.status
    ) ===
      "active" &&
    !activity.trashed &&
    activity.libraryVisible &&
    activity.questionCount >=
      5 &&
    activity.questionCount <=
      100 &&
    activity.savedQuestionsCount ===
      activity.questionCount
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
  learner: Learner,
  section: {
    grade: SupportedGrade;
    name: string;
    schoolYear: string;
  }
): boolean {
  return (
    normalizeGrade(
      learner.grade
    ) ===
      section.grade &&
    cleanSectionName(
      learner.section
    ).toLowerCase() ===
      cleanSectionName(
        section.name
      ).toLowerCase() &&
    learner.schoolYear ===
      section.schoolYear
  );
}

function activityMatchesGrade(
  activity: Activity,
  grade:
    SupportedGrade
): boolean {
  const activityGrade =
    normalizeGrade(
      activity.grade
    );

  /*
   * Legacy activities with no valid grade
   * remain assignable instead of being
   * silently reclassified.
   */
  return (
    activityGrade ===
      null ||
    activityGrade ===
      grade
  );
}

class AssignmentSkipError extends Error {
  constructor(
    message: string
  ) {
    super(
      message
    );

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
    selectedSchoolYear,
    setSelectedSchoolYear,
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
    selectedSectionIdentity,
    setSelectedSectionIdentity,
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
    sectionConfirmOpen,
    setSectionConfirmOpen,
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

          setLoading(
            true
          );

          /*
           * LEARNERS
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

                          suffix:
                            String(
                              data.suffix ??
                                ""
                            ),

                          storedFullName:
                            String(
                              data.fullName ??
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

          /*
           * ACTIVITIES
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
                  nextActivities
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

          /*
           * ASSIGNMENTS
           *
           * Used only for UI preview.
           * The transaction rechecks these.
           */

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
                )
              ),

              (
                snapshot
              ) => {
                setAssignments(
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
                  )
                );
              },

              (
                snapshotError
              ) => {
                console.error(
                  "Could not load assignments:",
                  snapshotError
                );
              }
            );

          /*
           * SECTIONS
           *
           * Default subscription returns
           * active sections only.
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
   * ACTIVE / ELIGIBLE LEARNERS
   * =========================
   */

  const eligibleLearners =
    useMemo(
      () =>
        learners.filter(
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
              !validSchoolYear(
                learner.schoolYear
              )
            ) {
              return false;
            }

            return sections.some(
              (
                section
              ) =>
                learnerMatchesSection(
                  learner,
                  section
                )
            );
          }
        ),
      [
        learners,
        sections,
      ]
    );

  /*
   * =========================
   * SELECTED VALUES
   * =========================
   */

  const selectedLearner =
    useMemo(
      () =>
        eligibleLearners.find(
          (
            learner
          ) =>
            learner.id ===
            selectedLearnerId
        ) ??
        null,
      [
        eligibleLearners,
        selectedLearnerId,
      ]
    );

  const selectedSection =
    useMemo(
      () =>
        sections.find(
          (
            section
          ) =>
            section.identity ===
            selectedSectionIdentity
        ) ??
        null,
      [
        sections,
        selectedSectionIdentity,
      ]
    );

  /*
   * =========================
   * SECTION FILTERS
   * =========================
   */

  const schoolYears =
    useMemo(
      () =>
        Array.from(
          new Set(
            sections.map(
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


  /* AUTO-SELECT NEWEST SCHOOL YEAR */
  useEffect(
    () => {
      if (
        schoolYears.length ===
        0
      ) {
        return;
      }

      if (
        !selectedSchoolYear ||
        !schoolYears.includes(
          selectedSchoolYear
        )
      ) {
        setSelectedSchoolYear(
          schoolYears[0]
        );
      }
    },
    [
      schoolYears,
      selectedSchoolYear,
    ]
  );

  const availableGrades =
    useMemo(
      () =>
        Array.from(
          new Set(
            sections
              .filter(
                (
                  section
                ) =>
                  section.schoolYear ===
                  selectedSchoolYear
              )
              .map(
                (
                  section
                ) =>
                  section.grade
              )
          )
        ).sort(),
      [
        sections,
        selectedSchoolYear,
      ]
    );

  const availableSections =
    useMemo(
      () =>
        sections
          .filter(
            (
              section
            ) =>
              section.schoolYear ===
                selectedSchoolYear &&
              section.grade ===
                selectedGrade
          )
          .sort(
            (
              first,
              second
            ) =>
              first.name.localeCompare(
                second.name,
                undefined,
                {
                  numeric:
                    true,

                  sensitivity:
                    "base",
                }
              )
          ),
      [
        sections,
        selectedSchoolYear,
        selectedGrade,
      ]
    );

  /*
   * =========================
   * ACTIVITY OPTIONS
   * =========================
   */

  const individualActivities =
    useMemo(
      () => {
        if (
          !selectedLearner
        ) {
          return activities;
        }

        const learnerGrade =
          normalizeGrade(
            selectedLearner.grade
          );

        if (
          !learnerGrade
        ) {
          return [];
        }

        return activities.filter(
          (
            activity
          ) => {
            if (
              !activityMatchesGrade(
                activity,
                learnerGrade
              )
            ) {
              return false;
            }

            /*
             * Recommended activities belong
             * only to their intended learner.
             */
            if (
              activity.recommendationHistoryId
            ) {
              return (
                activity.recommendationLearnerId ===
                selectedLearner.id
              );
            }

            return true;
          }
        );
      },
      [
        activities,
        selectedLearner,
      ]
    );

  const sectionActivities =
    useMemo(
      () => {
        if (
          !selectedGrade
        ) {
          return activities.filter(
            (
              activity
            ) =>
              !activity.recommendationHistoryId
          );
        }

        return activities.filter(
          (
            activity
          ) =>
            !activity.recommendationHistoryId &&
            activityMatchesGrade(
              activity,
              selectedGrade
            )
        );
      },
      [
        activities,
        selectedGrade,
      ]
    );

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

  /*
   * =========================
   * GROUPED OPTIONS
   * =========================
   */

  const learnerGroups =
    useMemo(
      () => {
        const groups =
          new Map<
            string,
            Learner[]
          >();

        eligibleLearners.forEach(
          (
            learner
          ) => {
            const key =
              `${learner.schoolYear} · Grade ${
                normalizeGrade(
                  learner.grade
                ) ??
                learner.grade
              } · ${learner.section}`;

            const group =
              groups.get(
                key
              ) ??
              [];

            group.push(
              learner
            );

            groups.set(
              key,
              group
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
        eligibleLearners,
      ]
    );

  const groupActivitiesByTopic = (
    source:
      Activity[]
  ) => {
    const groups =
      new Map<
        string,
        Activity[]
      >();

    source.forEach(
      (
        activity
      ) => {
        const topic =
          activity.topic ||
          "Other";

        const group =
          groups.get(
            topic
          ) ??
          [];

        group.push(
          activity
        );

        groups.set(
          topic,
          group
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
  };

  const individualActivityGroups =
    useMemo(
      () =>
        groupActivitiesByTopic(
          individualActivities
        ),
      [
        individualActivities,
      ]
    );

  const sectionActivityGroups =
    useMemo(
      () =>
        groupActivitiesByTopic(
          sectionActivities
        ),
      [
        sectionActivities,
      ]
    );

  /*
   * =========================
   * SECTION MEMBERS
   * =========================
   */

  const sectionLearners =
    useMemo(
      () => {
        if (
          !selectedSection
        ) {
          return [];
        }

        return learners.filter(
          (
            learner
          ) =>
            learnerMatchesSection(
              learner,
              selectedSection
            )
        );
      },
      [
        learners,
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
      (): ReviewLearner[] =>
        sectionLearners.map(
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

            if (
              learner.sectionArchiveId
            ) {
              return {
                learner,

                eligible:
                  false,

                reason:
                  "Learner is archived",
              };
            }

            if (
              !selectedSection ||
              !learnerMatchesSection(
                learner,
                selectedSection
              )
            ) {
              return {
                learner,

                eligible:
                  false,

                reason:
                  "Learner placement changed",
              };
            }

            const currentUnfinished =
              unfinishedAssignmentForLearner(
                learner.id
              );

            if (
              currentUnfinished ||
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
        ),
      [
        sectionLearners,
        selectedSection,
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
   * RESET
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

    setSelectedSectionIdentity(
      ""
    );

    clearReview();
  };

  /*
   * =========================
   * SECTION RUN ID
   * =========================
   */

  const sectionStorageKey =
    () => {
      if (
        !teacherId ||
        !selectedActivityId ||
        !selectedSection
      ) {
        return "";
      }

      return [
        "mathalino",
        "section-assignment",
        teacherId,
        selectedActivityId,
        selectedSection.identity,
      ].join(
        ":"
      );
    };

  const getSectionRunId =
    (): string => {
      const storageKey =
        sectionStorageKey();

      if (
        !storageKey
      ) {
        return "";
      }

      const existing =
        window.sessionStorage.getItem(
          storageKey
        );

      if (
        existing
      ) {
        return existing;
      }

      /*
       * Receipt path uses runId as a
       * Firestore document ID.
       */
      const next =
        typeof crypto.randomUUID ===
        "function"
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random()
              .toString(
                36
              )
              .slice(
                2
              )}`;

      const safe =
        next.replace(
          /[^a-zA-Z0-9_-]/g,
          "_"
        );

      window.sessionStorage.setItem(
        storageKey,
        safe
      );

      return safe;
    };

  const clearSectionRunId =
    () => {
      const storageKey =
        sectionStorageKey();

      if (
        storageKey
      ) {
        window.sessionStorage.removeItem(
          storageKey
        );
      }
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

      options?: {
        runId: string;
        section: TeacherSection;
      }
    ): Promise<
      "success" |
      "already-created"
    > => {
      const user =
        auth.currentUser;

      if (
        !user
      ) {
        throw new Error(
          "Your session has expired."
        );
      }

      const runId =
        options?.runId ??
        "";

      /*
       * Firebase rules require:
       *
       * assignmentId =
       * runId + "_" + learnerId
       */
      const assignmentReference =
        runId
          ? doc(
              db,
              "assignments",
              `${runId}_${learner.id}`
            )
          : doc(
              collection(
                db,
                "assignments"
              )
            );

      const receiptReference =
        runId
          ? doc(
              db,
              "assignmentReceipts",
              user.uid,
              "runs",
              runId,
              "learners",
              learner.id
            )
          : null;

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

      const sectionRegistryReference =
        doc(
          db,
          "teacherSections",
          user.uid
        );

      return runTransaction(
        db,
        async (
          transaction
        ) => {
          if (
            auth.currentUser?.uid !==
            user.uid
          ) {
            throw new Error(
              "Teacher account changed."
            );
          }

          /*
           * =========================
           * BASE READS
           * =========================
           */

          const currentLearner =
            await transaction.get(
              learnerReference
            );

          const currentActivity =
            await transaction.get(
              activityReference
            );

          const currentAssignment =
            await transaction.get(
              assignmentReference
            );

          const registry =
            await transaction.get(
              sectionRegistryReference
            );

          const receipt =
            receiptReference
              ? await transaction.get(
                  receiptReference
                )
              : null;

          /*
           * =========================
           * RECEIPT RETRY
           * =========================
           */

          if (
            receiptReference &&
            receipt?.exists()
          ) {
            const receiptData =
              receipt.data();

            if (
              String(
                receiptData.assignmentId ??
                  ""
              ) !==
                assignmentReference.id ||
              String(
                receiptData.activityId ??
                  ""
              ) !==
                activity.id
            ) {
              throw new Error(
                "Section assignment receipt does not match this assignment."
              );
            }

            if (
              !currentAssignment.exists()
            ) {
              throw new Error(
                "Assignment receipt exists but its assignment is missing."
              );
            }

            const existing =
              currentAssignment.data();

            if (
              String(
                existing.teacherId ??
                  ""
              ) !==
                user.uid ||
              String(
                existing.learnerId ??
                  ""
              ) !==
                learner.id ||
              String(
                existing.activityId ??
                  ""
              ) !==
                activity.id
            ) {
              throw new Error(
                "Existing section assignment does not match this retry."
              );
            }

            return "already-created";
          }

          if (
            currentAssignment.exists()
          ) {
            throw new Error(
              "Assignment record already exists without its expected receipt."
            );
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

          if (
            !registry.exists()
          ) {
            throw new AssignmentSkipError(
              "Section registry is unavailable"
            );
          }

          const learnerData =
            currentLearner.data();

          const activityData =
            currentActivity.data();

          /*
           * =========================
           * OWNERSHIP
           * =========================
           */

          if (
            String(
              learnerData.teacherId ??
                ""
            ) !==
            user.uid
          ) {
            throw new AssignmentSkipError(
              "Learner ownership changed"
            );
          }

          if (
            String(
              activityData.teacherId ??
                ""
            ) !==
            user.uid
          ) {
            throw new Error(
              "Activity ownership changed."
            );
          }

          /*
           * =========================
           * LEARNER ELIGIBILITY
           * =========================
           */

          if (
            normalizeStatus(
              learnerData.status
            ) !==
            "active"
          ) {
            throw new AssignmentSkipError(
              "Inactive learner"
            );
          }

          if (
            typeof learnerData.sectionArchiveId ===
              "string" &&
            learnerData.sectionArchiveId.trim()
          ) {
            throw new AssignmentSkipError(
              "Learner is archived"
            );
          }

          const currentGrade =
            normalizeGrade(
              learnerData.grade
            );

          const currentSectionName =
            cleanSectionName(
              String(
                learnerData.section ??
                  ""
              )
            );

          const currentSchoolYear =
            String(
              learnerData.schoolYear ??
                ""
            ).trim();

          if (
            !currentGrade ||
            !currentSectionName ||
            !validSchoolYear(
              currentSchoolYear
            )
          ) {
            throw new AssignmentSkipError(
              "Learner placement is incomplete"
            );
          }

          const currentSections =
            registrySections(
              registry.data()
                .sections
            );

          const activePlacement =
            currentSections.find(
              (
                section
              ) =>
                section.identity ===
                sectionIdentity(
                  currentSchoolYear,
                  currentGrade,
                  currentSectionName
                )
            );

          if (
            !activePlacement
          ) {
            throw new AssignmentSkipError(
              "Learner no longer belongs to an active registered section"
            );
          }

          /*
           * Whole-section assignment must
           * still target the exact reviewed
           * school year + grade + section.
           */

          if (
            options
          ) {
            const reviewed =
              currentSections.find(
                (
                  section
                ) =>
                  section.identity ===
                  options.section.identity
              );

            if (
              !reviewed
            ) {
              throw new AssignmentSkipError(
                "Section changed or was archived"
              );
            }

            if (
              activePlacement.identity !==
              reviewed.identity
            ) {
              throw new AssignmentSkipError(
                "Learner moved to another section"
              );
            }
          }

          /*
           * =========================
           * ACTIVITY ELIGIBILITY
           * =========================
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
            !Number.isInteger(
              questionCount
            ) ||
            questionCount <
              5 ||
            questionCount >
              100 ||
            savedQuestions.length !==
              questionCount
          ) {
            throw new Error(
              "The activity does not have a complete saved question set."
            );
          }

          const activityGrade =
            normalizeGrade(
              activityData.grade
            );

          if (
            activityGrade &&
            activityGrade !==
              currentGrade
          ) {
            throw new AssignmentSkipError(
              "Activity grade does not match learner grade"
            );
          }

          /*
           * Recommended activities remain
           * learner-specific.
           */

          const recommendationHistoryId =
            typeof activityData.recommendationHistoryId ===
              "string"
              ? activityData.recommendationHistoryId
              : "";

          if (
            recommendationHistoryId &&
            String(
              activityData.recommendationLearnerId ??
                ""
            ) !==
              learner.id
          ) {
            throw new AssignmentSkipError(
              "Recommended activity belongs to another learner"
            );
          }

          /*
           * =========================
           * EXISTING ACTIVE WORK
           * =========================
           */

          const previousId =
            typeof learnerData.activeAssignmentId ===
              "string" &&
            learnerData.activeAssignmentId.trim()
              ? learnerData.activeAssignmentId
              : "";

          const previousAssignment =
            previousId
              ? await transaction.get(
                  doc(
                    db,
                    "assignments",
                    previousId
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
            throw new AssignmentSkipError(
              "Has an unfinished assignment"
            );
          }

          if (
            typeof learnerData.activeSessionId ===
              "string" &&
            learnerData.activeSessionId.trim()
          ) {
            throw new AssignmentSkipError(
              "Has an active learning session"
            );
          }

          /*
           * =========================
           * RECOMMENDATION HISTORY
           * =========================
           */

          const historyReference =
            recommendationHistoryId
              ? doc(
                  db,
                  "recommendations",
                  learner.id,
                  "history",
                  recommendationHistoryId
                )
              : null;

          const history =
            historyReference
              ? await transaction.get(
                  historyReference
                )
              : null;

          if (
            historyReference
          ) {
            if (
              !history?.exists() ||
              String(
                history.data()
                  .teacherId ??
                  ""
              ) !==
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

          /*
           * =========================
           * ALL READS COMPLETE
           * =========================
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
                activity.id,

              activityTitle:
                String(
                  activityData.title ??
                    activity.title
                ),

              topic:
                String(
                  activityData.topic ??
                    activity.topic
                ),

              difficulty:
                String(
                  activityData.difficulty ??
                    activity.difficulty
                ),

              minNumber:
                Number(
                  activityData.minNumber ??
                    activity.minNumber
                ),

              maxNumber:
                Number(
                  activityData.maxNumber ??
                    activity.maxNumber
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

              assignedAt:
                serverTimestamp(),

              completedAt:
                null,

              updatedAt:
                serverTimestamp(),

              assignmentSource:
                options
                  ? "section"
                  : "individual",
            };

          if (
            recommendationHistoryId
          ) {
            assignmentData.recommendationHistoryId =
              recommendationHistoryId;
          }

          if (
            options
          ) {
            assignmentData.sectionAssignmentOperationId =
              options.runId;

            assignmentData.sectionGrade =
              options.section.grade;

            assignmentData.sectionName =
              options.section.name;

            assignmentData.schoolYear =
              options.section.schoolYear;
          }

          /*
           * CREATE ASSIGNMENT
           */

          transaction.set(
            assignmentReference,
            assignmentData
          );

          /*
           * CLAIM LEARNER
           */

          transaction.update(
            learnerReference,
            {
              activeAssignmentId:
                assignmentReference.id,

              updatedAt:
                serverTimestamp(),
            }
          );

          /*
           * ACTIVITY REVISION
           */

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

          /*
           * IMMUTABLE RECEIPT
           *
           * assignmentReceipts/
           * teacherId/runs/runId/
           * learners/learnerId
           */

          if (
            receiptReference &&
            options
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
   * INDIVIDUAL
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
        !activityMatchesGrade(
          selectedActivity,
          normalizeGrade(
            selectedLearner.grade
          ) as SupportedGrade
        )
      ) {
        setError(
          "The selected activity does not match the learner's grade."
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

      if (
        selectedLearner.activeSessionId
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
        !selectedSection
      ) {
        setError(
          "Select an activity and section."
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
        !activityMatchesGrade(
          selectedActivity,
          selectedSection.grade
        )
      ) {
        setError(
          "The selected activity does not match the section grade."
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
   * WHOLE SECTION
   * =========================
   */

  const handleSectionAssign =
    async (
      confirmed = false
    ) => {
      if (
        !selectedActivity ||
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

      if (
        !confirmed
      ) {
        setSectionConfirmOpen(
          true
        );

        return;
      }

      setSectionConfirmOpen(
        false
      );

      const runId =
        getSectionRunId();

      if (
        !runId
      ) {
        setError(
          "Could not create the section assignment run."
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

        /*
         * Each learner receives its own
         * transaction so one conflict
         * does not roll back the class.
         */
        for (
          const review
          of eligibleSectionLearners
        ) {
          const learner =
            review.learner;

          try {
            const status =
              await assignOneLearner(
                learner,
                selectedActivity,
                {
                  runId,

                  section:
                    selectedSection,
                }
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
                  ? "Already created during this assignment run"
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

        /*
         * Keep the same run ID while
         * failures remain so retry reads
         * the same receipts.
         */
        if (
          nextResult.failed.length ===
          0
        ) {
          clearSectionRunId();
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

      {/* MODE */}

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

      {/* =========================
          INDIVIDUAL
          ========================= */}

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
              Only active learners in registered school-year sections can receive new work.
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

                  setSelectedActivityId(
                    ""
                  );

                  clearReview();
                }}
              >

                <option value="">
                  Select learner
                </option>

                {learnerGroups.map(
                  (
                    [
                      label,
                      group,
                    ]
                  ) => (
                    <optgroup
                      key={
                        label
                      }
                      label={
                        label
                      }
                    >

                      {group.map(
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
                            )}
                          </option>
                        )
                      )}

                    </optgroup>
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
                  assigning ||
                  !selectedLearner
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
                  {!selectedLearner
                    ? "Select learner first"
                    : "Select activity"}
                </option>

                {individualActivityGroups.map(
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
                {
                  selectedLearner.schoolYear
                }
                {" · Grade "}
                {
                  normalizeGrade(
                    selectedLearner.grade
                  ) ??
                  selectedLearner.grade
                }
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

              {selectedLearner.activeSessionId && (
                <div className="teacher-assign-warning">
                  This learner currently has an active learning session.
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

      {/* =========================
          WHOLE SECTION
          ========================= */}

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

            <div
              className="teacher-assign-field"
              style={{
                maxWidth: "360px",
                marginBottom: "16px",
              }}
            >

                <label htmlFor="section-school-year">
                  SCHOOL YEAR
                </label>

                <select
                  id="section-school-year"
                  value={
                    selectedSchoolYear
                  }
                  disabled={
                    assigning
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedSchoolYear(
                      event.target.value
                    );

                    setSelectedGrade(
                      ""
                    );

                    setSelectedSectionIdentity(
                      ""
                    );

                    setSelectedActivityId(
                      ""
                    );

                    clearReview();
                  }}
                >

                  <option value="">
                    Select school year
                  </option>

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
                        {
                          schoolYear
                        }
                      </option>
                    )
                  )}

                </select>

                <small>
                  Newest school year is selected automatically. Change only if needed.
                </small>

              </div>

            <div className="teacher-assign-section-grid">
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
                    assigning ||
                    !selectedSchoolYear
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedGrade(
                      event.target.value as
                        | SupportedGrade
                        | ""
                    );

                    setSelectedSectionIdentity(
                      ""
                    );

                    setSelectedActivityId(
                      ""
                    );

                    clearReview();
                  }}
                >

                  <option value="">
                    {!selectedSchoolYear
                      ? "Select school year first"
                      : "Select grade"}
                  </option>

                  {availableGrades.map(
                    (
                      grade
                    ) => (
                      <option
                        key={
                          grade
                        }
                        value={
                          grade
                        }
                      >
                        Grade {grade}
                      </option>
                    )
                  )}

                </select>

              </div>

              <div className="teacher-assign-field">

                <label htmlFor="section-name">
                  SECTION
                </label>

                <select
                  id="section-name"
                  value={
                    selectedSectionIdentity
                  }
                  disabled={
                    assigning ||
                    !selectedGrade
                  }
                  onChange={(
                    event
                  ) => {
                    setSelectedSectionIdentity(
                      event.target.value
                    );

                    setSelectedActivityId(
                      ""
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
                          section.identity
                        }
                        value={
                          section.identity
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
                    assigning ||
                    !selectedSection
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
                    {!selectedSection
                      ? "Select section first"
                      : "Select activity"}
                  </option>

                  {sectionActivityGroups.map(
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

              </div>

            </div>

            {selectedSection && (
              <div className="teacher-assign-selected-card">

                <span>
                  SELECTED CLASS
                </span>

                <strong>
                  Grade {selectedSection.grade} · {selectedSection.name}
                </strong>

                <p>
                  {
                    selectedSection.schoolYear
                  }
                </p>

              </div>
            )}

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

          {/* REVIEW */}

          {reviewVisible &&
            selectedSection && (
            <section className="teacher-assign-review-card">

              <div className="teacher-assign-review-heading">

                <div>

                  <span className="teacher-assign-section-label">
                    REVIEW
                  </span>

                  <h3>
                    Grade{" "}
                    {
                      selectedSection.grade
                    }{" "}
                    —{" "}
                    {
                      selectedSection.name
                    }
                  </h3>

                  <p>
                    {selectedSection.schoolYear} · Check who will receive the assignment before confirming.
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
                          {
                            review.learner.schoolYear
                          }
                          {" · Grade "}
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

      {/* =========================
          RESULTS
          ========================= */}

      {sectionConfirmOpen &&
        selectedActivity &&
        selectedSection && (
        <div
          className="teacher-assign-confirm-backdrop"
          role="presentation"
          onMouseDown={() => {
            if (
              !assigning
            ) {
              setSectionConfirmOpen(
                false
              );
            }
          }}
        >
          <div
            className="teacher-assign-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="teacher-section-assign-confirm-title"
            onMouseDown={(
              event
            ) =>
              event.stopPropagation()
            }
          >
            <div className="teacher-assign-confirm-icon">
              ✓
            </div>

            <span className="teacher-assign-confirm-eyebrow">
              CONFIRM ASSIGNMENT
            </span>

            <h3 id="teacher-section-assign-confirm-title">
              Assign to this section?
            </h3>

            <p>
              <strong>
                {selectedActivity.title}
              </strong>{" "}
              will be assigned to{" "}
              <strong>
                {
                  eligibleSectionLearners.length
                }
              </strong>{" "}
              eligible learner{
                eligibleSectionLearners.length ===
                1
                  ? ""
                  : "s"
              }.
            </p>

            <div className="teacher-assign-confirm-note">
              {selectedSection.schoolYear} · Grade {selectedSection.grade} · {selectedSection.name}
            </div>

            <div className="teacher-assign-confirm-actions">

              <button
                type="button"
                className="teacher-assign-confirm-cancel"
                disabled={
                  assigning
                }
                onClick={() =>
                  setSectionConfirmOpen(
                    false
                  )
                }
              >
                Go Back
              </button>

              <button
                type="button"
                className="teacher-assign-confirm-primary"
                disabled={
                  assigning
                }
                onClick={() => {
                  void handleSectionAssign(
                    true
                  );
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
          </div>
        </div>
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
                You can press Confirm again to safely retry failed learners. Existing receipt-backed assignments will not be duplicated.
              </p>

            </div>
          )}

        </section>
      )}

    </TeacherLayout>
  );
}

export default TeacherAssignActivityPage;