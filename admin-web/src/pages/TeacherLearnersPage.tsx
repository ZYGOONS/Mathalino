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
  onAuthStateChanged,
} from "firebase/auth";

import {
  collection,
  onSnapshot,
  query,
  Timestamp,
  where,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  normalizeGrade,
  normalizeSectionName,
  type SupportedGrade,
} from "../services/teacherSections";

import "./TeacherLearnersPage.css";

interface Learner {
  id: string;

  firstName: string;
  lastName: string;
  suffix: string;
  storedFullName: string;

  grade: string;
  section: string;
  schoolYear: string;

  sectionArchiveId:
    | string
    | null;

  age: number | null;

  status: string;

  rfidUid:
    | string
    | null;

  createdAt:
    | Timestamp
    | null;
}

interface SectionGroup {
  key: string;
  name: string;

  activeCount: number;

  learners:
    Learner[];
}

interface GradeGroup {
  key: string;

  grade:
    | SupportedGrade
    | "other";

  label: string;

  activeCount: number;
  totalCount: number;

  sections:
    SectionGroup[];
}

function fullName(
  learner:
    Learner
): string {
  if (
    learner.storedFullName.trim()
  ) {
    return learner.storedFullName.trim();
  }

  return [
    learner.firstName,
    learner.lastName,
    learner.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function isActiveLearner(
  learner:
    Learner
): boolean {
  return (
    learner.status
      .trim()
      .toLowerCase() ===
    "active"
  );
}

function formatRegisteredDate(
  value:
    | Timestamp
    | null
): string {
  if (!value) {
    return "Not recorded";
  }

  return value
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

function TeacherLearnersPage() {
  const navigate =
    useNavigate();

  const [
    searchParams,
    setSearchParams,
  ] =
    useSearchParams();

  const filterSchoolYear =
    (
      searchParams.get(
        "schoolYear"
      ) ?? ""
    ).trim();

  const filterGrade =
    normalizeGrade(
      searchParams.get(
        "grade"
      ) ?? ""
    );

  const filterSection =
    (
      searchParams.get(
        "section"
      ) ?? ""
    ).trim();

  const hasSectionFilter =
    Boolean(
      filterSchoolYear &&
      filterGrade &&
      filterSection
    );

  const [
    learners,
    setLearners,
  ] =
    useState<
      Learner[]
    >([]);

  const [
    search,
    setSearch,
  ] =
    useState("");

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
   * LOAD TEACHER LEARNERS
   * =========================
   */

  useEffect(() => {
    let unsubscribeLearners:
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

          setLoading(
            true
          );

          setError(
            ""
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

                          sectionArchiveId:
                            typeof data.sectionArchiveId ===
                              "string" &&
                            data.sectionArchiveId.trim()
                              ? data.sectionArchiveId
                              : null,

                          age:
                            typeof data.age ===
                            "number"
                              ? data.age
                              : null,

                          status:
                            String(
                              data.status ??
                                "active"
                            ),

                          rfidUid:
                            typeof data.rfidUid ===
                            "string" &&
                            data.rfidUid.trim()
                              ? data.rfidUid
                              : null,

                          createdAt:
                            data.createdAt instanceof
                            Timestamp
                              ? data.createdAt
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
                learnerError
              ) => {
                console.error(
                  "Could not load learners:",
                  learnerError
                );

                setError(
                  "Could not load your learners."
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

      unsubscribeLearners?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * SEARCH
   * =========================
   */

  const filteredLearners =
    useMemo(
      () => {
        const normalizedSearch =
          search
            .trim()
            .toLowerCase();

        const sectionFiltered =
          hasSectionFilter
            ? learners.filter(
                (
                  learner
                ) =>
                  learner.schoolYear ===
                    filterSchoolYear &&
                  normalizeGrade(
                    learner.grade
                  ) ===
                    filterGrade &&
                  normalizeSectionName(
                    learner.section
                  ) ===
                    normalizeSectionName(
                      filterSection
                    )
              )
            : learners;

        if (
          !normalizedSearch
        ) {
          return sectionFiltered;
        }

        return sectionFiltered.filter(
          (
            learner
          ) => {
            const normalizedGrade =
              normalizeGrade(
                learner.grade
              );

            const gradeText =
              normalizedGrade
                ? `grade ${normalizedGrade}`
                : learner.grade;

            const searchable =
              [
                learner.firstName,
                learner.lastName,
                fullName(
                  learner
                ),
                learner.section,
                learner.schoolYear,
                learner.grade,
                gradeText,
                learner.status,
              ]
                .join(" ")
                .toLowerCase();

            return searchable.includes(
              normalizedSearch
            );
          }
        );
      },
      [
        learners,
        search,
        hasSectionFilter,
        filterSchoolYear,
        filterGrade,
        filterSection,
      ]
    );

  /*
   * =========================
   * GROUP BY GRADE + SECTION
   * =========================
   */

  const gradeGroups =
    useMemo(
      (): GradeGroup[] => {
        const gradeMap =
          new Map<
            string,
            {
              grade:
                | SupportedGrade
                | "other";

              label:
                string;

              learners:
                Learner[];
            }
          >();

        filteredLearners.forEach(
          (
            learner
          ) => {
            const normalizedGrade =
              normalizeGrade(
                learner.grade
              );

            const gradeKey =
              normalizedGrade
                ? normalizedGrade
                : "other";

            const gradeLabel =
              normalizedGrade
                ? `Grade ${normalizedGrade}`
                : "Other Existing Records";

            const current =
              gradeMap.get(
                gradeKey
              ) ?? {
                grade:
                  normalizedGrade ??
                  "other",

                label:
                  gradeLabel,

                learners:
                  [],
              };

            current.learners.push(
              learner
            );

            gradeMap.set(
              gradeKey,
              current
            );
          }
        );

        const groups:
          GradeGroup[] =
          [];

        gradeMap.forEach(
          (
            gradeData,
            gradeKey
          ) => {
            const sectionMap =
              new Map<
                string,
                {
                  name:
                    string;

                  learners:
                    Learner[];
                }
              >();

            gradeData.learners.forEach(
              (
                learner
              ) => {
                const cleanSection =
                  learner.section.trim();

                const sectionName =
                  cleanSection ||
                  "Unassigned Section";

                const sectionKey =
                  cleanSection
                    ? normalizeSectionName(
                        cleanSection
                      )
                    : "__unassigned__";

                const currentSection =
                  sectionMap.get(
                    sectionKey
                  ) ?? {
                    name:
                      sectionName,

                    learners:
                      [],
                  };

                currentSection.learners.push(
                  learner
                );

                sectionMap.set(
                  sectionKey,
                  currentSection
                );
              }
            );

            const sections =
              Array.from(
                sectionMap.entries()
              )
                .map(
                  ([
                    sectionKey,
                    sectionData,
                  ]): SectionGroup => ({
                    key:
                      `${gradeKey}::${sectionKey}`,

                    name:
                      sectionData.name,

                    learners:
                      sectionData.learners,

                    activeCount:
                      sectionData.learners.filter(
                        isActiveLearner
                      ).length,
                  })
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
                );

            groups.push({
              key:
                gradeKey,

              grade:
                gradeData.grade,

              label:
                gradeData.label,

              activeCount:
                gradeData.learners.filter(
                  isActiveLearner
                ).length,

              totalCount:
                gradeData.learners.length,

              sections,
            });
          }
        );

        return groups.sort(
          (
            first,
            second
          ) => {
            const order = {
              "1": 1,
              "2": 2,
              other: 3,
            };

            return (
              order[
                first.grade
              ] -
              order[
                second.grade
              ]
            );
          }
        );
      },
      [
        filteredLearners,
      ]
    );

  const activeLearnerCount =
    useMemo(
      () =>
        learners.filter(
          isActiveLearner
        ).length,
      [
        learners,
      ]
    );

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

        <div className="teacher-learners-loading">
          Loading learners...
        </div>

      </TeacherLayout>
    );
  }

  return (
    <TeacherLayout>

      {/* =========================
          PAGE HEADER
          ========================= */}

      <div className="teacher-learners-heading">

        <div>

          <span className="teacher-learners-eyebrow">
            LEARNER MANAGEMENT
          </span>

          <h2>
            My Learners
          </h2>

          <p>
            View your class by grade and section.
          </p>

        </div>

        <div className="teacher-learners-heading-actions">

          <div className="teacher-learners-total">

            <span>
              TOTAL LEARNERS
            </span>

            <strong>
              {
                learners.length
              }
            </strong>

          </div>

          <button
            type="button"
            className="teacher-learners-import"
            onClick={() =>
              navigate(
                "/teacher/learners/import"
              )
            }
          >
            Import CSV
          </button>

          <button
            type="button"
            className="teacher-learners-create"
            onClick={() =>
              navigate(
                "/teacher/learners/create"
              )
            }
          >
            + Create Learner
          </button>

        </div>

      </div>

      {error && (
        <div
          className="teacher-learners-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* =========================
          CLASS SUMMARY
          ========================= */}

      <section className="teacher-learners-summary">

        <div>

          <span>
            ACTIVE LEARNERS
          </span>

          <strong>
            {
              activeLearnerCount
            }
          </strong>

          <small>
            Currently active
          </small>

        </div>

        <div>

          <span>
            GRADE 1
          </span>

          <strong>
            {
              learners.filter(
                (
                  learner
                ) =>
                  normalizeGrade(
                    learner.grade
                  ) ===
                  "1"
              ).length
            }
          </strong>

          <small>
            Registered learners
          </small>

        </div>

        <div>

          <span>
            GRADE 2
          </span>

          <strong>
            {
              learners.filter(
                (
                  learner
                ) =>
                  normalizeGrade(
                    learner.grade
                  ) ===
                  "2"
              ).length
            }
          </strong>

          <small>
            Registered learners
          </small>

        </div>

      </section>

      {/* =========================
          SEARCH
          ========================= */}

      {hasSectionFilter && (
        <section className="teacher-learners-section-filter">

          <div>

            <span>
              VIEWING SECTION
            </span>

            <strong>
              {filterSchoolYear} · Grade {filterGrade} · {filterSection}
            </strong>

            <p>
              Showing learners who belong to this section.
            </p>

          </div>

          <button
            type="button"
            onClick={() => {
              setSearchParams(
                {}
              );

              setSearch(
                ""
              );
            }}
          >
            View All Learners
          </button>

        </section>
      )}

      <section className="teacher-learners-search-card">

        <div>

          <span>
            MY CLASS
          </span>

          <h3>
            Learners by Grade & Section
          </h3>

          <p>
            Search by learner name, grade, section, or status.
          </p>

        </div>

        <div className="teacher-learners-search">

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
            placeholder="Search learners..."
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

      </section>

      {/* =========================
          EMPTY
          ========================= */}

      {learners.length ===
        0 && (
        <section className="teacher-learners-empty">

          <h3>
            No learners yet
          </h3>

          <p>
            Create your first learner to start building your class.
          </p>

          <button
            type="button"
            onClick={() =>
              navigate(
                "/teacher/learners/create"
              )
            }
          >
            Create Learner
          </button>

        </section>
      )}

      {learners.length >
        0 &&
        filteredLearners.length ===
          0 && (
          <section className="teacher-learners-empty">

            <h3>
              No matching learners
            </h3>

            <p>
              Try a different learner name, grade, or section.
            </p>

          </section>
        )}

      {/* =========================
          GRADE GROUPS
          ========================= */}

      <div className="teacher-learners-grade-list">

        {gradeGroups.map(
          (
            gradeGroup
          ) => (
            <section
              key={
                gradeGroup.key
              }
              className="teacher-learners-grade-card"
            >

              <div className="teacher-learners-grade-header">

                <div>

                  <span>
                    CLASS GROUP
                  </span>

                  <h3>
                    {
                      gradeGroup.label
                    }
                  </h3>

                </div>

                <div className="teacher-learners-grade-count">

                  <strong>
                    {
                      gradeGroup.activeCount
                    }
                  </strong>

                  <span>
                    active of{" "}
                    {
                      gradeGroup.totalCount
                    }
                  </span>

                </div>

              </div>

              <div className="teacher-learners-sections">

                {gradeGroup.sections.map(
                  (
                    section
                  ) => (
                    <div
                      key={
                        section.key
                      }
                      className="teacher-learners-section"
                    >

                      <div className="teacher-learners-section-header">

                        <div>

                          <span>
                            SECTION
                          </span>

                          <h4>
                            {
                              section.name
                            }
                          </h4>

                        </div>

                        <div className="teacher-learners-section-count">

                          <strong>
                            {
                              section.activeCount
                            }
                          </strong>

                          <span>
                            active{" "}
                            {
                              section.learners.length !==
                                section.activeCount &&
                              `· ${section.learners.length} total`
                            }
                          </span>

                        </div>

                      </div>

                      <div className="teacher-learners-section-list">

                        {section.learners.map(
                          (
                            learner
                          ) => (
                            <article
                              key={
                                learner.id
                              }
                              className="teacher-learner-row"
                            >

                              <div className="teacher-learner-avatar">
                                {
                                  (
                                    learner.firstName.charAt(
                                      0
                                    ) ||
                                    learner.lastName.charAt(
                                      0
                                    ) ||
                                    "L"
                                  ).toUpperCase()
                                }
                              </div>

                              <div className="teacher-learner-primary">

                                <strong>
                                  {
                                    fullName(
                                      learner
                                    ) ||
                                    "Unnamed Learner"
                                  }
                                </strong>

                                <span>
                                  {normalizeGrade(
                                    learner.grade
                                  )
                                    ? `Grade ${normalizeGrade(
                                        learner.grade
                                      )}`
                                    : learner.grade ||
                                      "Grade not set"}

                                  {" · "}

                                  {
                                    learner.section ||
                                    "No section"
                                  }
                                </span>

                              </div>

                              <div className="teacher-learner-info">

                                <span>
                                  STATUS
                                </span>

                                <strong
                                  className={
                                    isActiveLearner(
                                      learner
                                    )
                                      ? "active"
                                      : "inactive"
                                  }
                                >
                                  {
                                    learner.status ||
                                    "Active"
                                  }
                                </strong>

                              </div>

                              <div className="teacher-learner-info">

                                <span>
                                  RFID
                                </span>

                                <strong
                                  className={
                                    learner.rfidUid
                                      ? "linked"
                                      : ""
                                  }
                                >
                                  {learner.rfidUid
                                    ? "Linked"
                                    : "Not linked"}
                                </strong>

                              </div>

                              <div className="teacher-learner-info registered">

                                <span>
                                  REGISTERED
                                </span>

                                <strong>
                                  {
                                    formatRegisteredDate(
                                      learner.createdAt
                                    )
                                  }
                                </strong>

                              </div>

                              <button
                                type="button"
                                className="teacher-learner-details"
                                onClick={() =>
                                  navigate(
                                    `/teacher/learners/${learner.id}`
                                  )
                                }
                              >
                                View Details
                              </button>

                            </article>
                          )
                        )}

                      </div>

                    </div>
                  )
                )}

              </div>

            </section>
          )
        )}

      </div>

    </TeacherLayout>
  );
}

export default TeacherLearnersPage;