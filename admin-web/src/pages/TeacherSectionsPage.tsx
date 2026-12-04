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
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  createTeacherSection,
  deleteTeacherSection,
  normalizeGrade,
  renameTeacherSection,
  sectionContains,
  setTeacherSectionArchived,
  subscribeTeacherSections,
  validSchoolYear,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherSectionsPage.css";

interface LearnerSummary {
  id: string;

  grade:
    | SupportedGrade
    | null;

  section: string;
  schoolYear: string;

  status: string;

  sectionArchiveId:
    | string
    | null;
}

interface SectionCounts {
  total: number;
  active: number;
}

type SectionView =
  | "active"
  | "archived";

type ConfirmationKind =
  | "archive"
  | "restore"
  | "delete";

interface ConfirmationState {
  kind:
    ConfirmationKind;

  section:
    TeacherSection;

  counts:
    SectionCounts;
}

function suggestedSchoolYear(): string {
  const year =
    new Date().getFullYear();

  return `${year}-${year + 1}`;
}

function schoolYearLabel(
  schoolYear: string
): string {
  return schoolYear.trim() ||
    "School year not set";
}

function pluralLearner(
  count: number
): string {
  return count === 1
    ? "learner"
    : "learners";
}

function ArchiveIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M4 7h16" />

      <path d="M6 7v12h12V7" />

      <path d="M9 11h6" />

      <path d="M5 3h14l1 4H4l1-4Z" />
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

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function TeacherSectionsPage() {
  const navigate =
    useNavigate();

  const [
    teacherId,
    setTeacherId,
  ] =
    useState("");

  const [
    sections,
    setSections,
  ] =
    useState<
      TeacherSection[]
    >([]);

  const [
    learners,
    setLearners,
  ] =
    useState<
      LearnerSummary[]
    >([]);

  const [
    currentView,
    setCurrentView,
  ] =
    useState<SectionView>(
      "active"
    );

  /*
   * =========================
   * CREATE
   * =========================
   */

  const [
    createSchoolYear,
    setCreateSchoolYear,
  ] =
    useState(
      suggestedSchoolYear()
    );

  const [
    selectedGrade,
    setSelectedGrade,
  ] =
    useState<SupportedGrade>(
      "1"
    );

  const [
    sectionName,
    setSectionName,
  ] =
    useState("");

  const [
    creating,
    setCreating,
  ] =
    useState(false);

  /*
   * =========================
   * EDIT
   * =========================
   */

  const [
    editingId,
    setEditingId,
  ] =
    useState<
      string | null
    >(null);

  const [
    editingName,
    setEditingName,
  ] =
    useState("");

  const [
    editingSchoolYear,
    setEditingSchoolYear,
  ] =
    useState("");

  /*
   * =========================
   * DROPDOWN
   * =========================
   */

  const [
    yearMenuFor,
    setYearMenuFor,
  ] =
    useState<
      string | null
    >(null);

  /*
   * =========================
   * BUSY / MESSAGES
   * =========================
   */

  const [
    busyId,
    setBusyId,
  ] =
    useState<
      string | null
    >(null);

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
    success,
    setSuccess,
  ] =
    useState("");

  /*
   * =========================
   * CONFIRMATION MODAL
   * =========================
   */

  const [
    confirmation,
    setConfirmation,
  ] =
    useState<
      ConfirmationState | null
    >(null);

  /*
   * =========================
   * LOAD
   * =========================
   */

  useEffect(() => {
    let unsubscribeSections:
      | (() => void)
      | undefined;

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
            navigate("/");

            return;
          }

          setTeacherId(
            user.uid
          );

          setLoading(
            true
          );

          setError("");

          /*
           * Include archived sections.
           */
          unsubscribeSections =
            subscribeTeacherSections(
              user.uid,

              (
                nextSections
              ) => {
                setSections(
                  nextSections
                );

                setLoading(
                  false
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
                  "Could not load sections."
                );

                setLoading(
                  false
                );
              },

              true
            );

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
                    ): LearnerSummary => {
                      const data =
                        learnerDocument.data();

                      return {
                        id:
                          learnerDocument.id,

                        grade:
                          normalizeGrade(
                            data.grade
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
                      };
                    }
                  )
                );
              },

              (
                learnerError
              ) => {
                console.error(
                  "Could not load learners for sections:",
                  learnerError
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeSections?.();

      unsubscribeLearners?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * SCHOOL YEAR OPTIONS
   * =========================
   */

  const schoolYearOptions =
    useMemo(
      () => {
        const current =
          new Date().getFullYear();

        const values =
          new Set<string>();

        [
          `${current - 1}-${current}`,
          `${current}-${current + 1}`,
          `${current + 1}-${current + 2}`,
          `${current + 2}-${current + 3}`,
        ].forEach(
          (
            value
          ) =>
            values.add(
              value
            )
        );

        sections.forEach(
          (
            section
          ) => {
            if (
              validSchoolYear(
                section.schoolYear
              )
            ) {
              values.add(
                section.schoolYear
              );
            }
          }
        );

        return Array.from(
          values
        ).sort(
          (
            first,
            second
          ) =>
            second.localeCompare(
              first
            )
        );
      },
      [
        sections,
      ]
    );

  /*
   * =========================
   * SECTION GROUPS
   * =========================
   */

  const activeSections =
    useMemo(
      () =>
        sections.filter(
          (
            section
          ) =>
            !section.archived
        ),
      [
        sections,
      ]
    );

  const archivedSections =
    useMemo(
      () =>
        sections.filter(
          (
            section
          ) =>
            section.archived
        ),
      [
        sections,
      ]
    );

  const visibleSections =
    currentView ===
    "active"
      ? activeSections
      : archivedSections;

  const groupedSections =
    useMemo(
      () => {
        const groups =
          new Map<
            string,
            TeacherSection[]
          >();

        visibleSections.forEach(
          (
            section
          ) => {
            const key =
              section.schoolYear ??
              "";

            const group =
              groups.get(
                key
              ) ??
              [];

            group.push(
              section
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
              firstYear,
            ],
            [
              secondYear,
            ]
          ) => {
            if (
              !firstYear &&
              secondYear
            ) {
              return 1;
            }

            if (
              firstYear &&
              !secondYear
            ) {
              return -1;
            }

            return secondYear.localeCompare(
              firstYear
            );
          }
        );
      },
      [
        visibleSections,
      ]
    );

  /*
   * =========================
   * COUNTS
   * =========================
   */

  const getCounts = (
    section:
      TeacherSection
  ): SectionCounts => {
    if (
      section.archived
    ) {
      const archivedIds =
        new Set(
          section.archivedLearnerIds
        );

      const archivedMembers =
        learners.filter(
          (
            learner
          ) =>
            learner.sectionArchiveId ===
              section.identity ||
            archivedIds.has(
              learner.id
            )
        );

      return {
        total:
          archivedMembers.length,

        active:
          0,
      };
    }

    const members =
      learners.filter(
        (
          learner
        ) =>
          sectionContains(
            section,
            learner.grade ??
              "",
            learner.section,
            learner.schoolYear
          ) &&
          !learner.sectionArchiveId
      );

    return {
      total:
        members.length,

      active:
        members.filter(
          (
            learner
          ) =>
            learner.status ===
            "active"
        ).length,
    };
  };

  /*
   * =========================
   * CREATE
   * =========================
   */

  const handleCreate =
    async () => {
      if (
        !teacherId
      ) {
        return;
      }

      const cleanName =
        sectionName.trim();

      const cleanYear =
        createSchoolYear.trim();

      if (!cleanName) {
        setError(
          "Enter a section name."
        );

        return;
      }

      if (
        !validSchoolYear(
          cleanYear
        )
      ) {
        setError(
          "Use a valid school year such as 2026-2027."
        );

        return;
      }

      try {
        setCreating(
          true
        );

        setError("");

        setSuccess("");

        await createTeacherSection(
          teacherId,
          selectedGrade,
          cleanName,
          cleanYear
        );

        setSectionName("");

        setYearMenuFor(
          null
        );

        setSuccess(
          `Grade ${selectedGrade} - ${cleanName} created for ${cleanYear}.`
        );
      } catch (
        createError
      ) {
        console.error(
          "Could not create section:",
          createError
        );

        setError(
          createError instanceof
          Error
            ? createError.message
            : "Could not create section."
        );
      } finally {
        setCreating(
          false
        );
      }
    };

  /*
   * =========================
   * EDIT
   * =========================
   */

  const startEdit = (
    section:
      TeacherSection
  ) => {
    setEditingId(
      section.id
    );

    setEditingName(
      section.name
    );

    setEditingSchoolYear(
      section.schoolYear
    );

    setYearMenuFor(
      null
    );

    setError("");

    setSuccess("");
  };

  const cancelEdit =
    () => {
      setEditingId(
        null
      );

      setEditingName("");

      setEditingSchoolYear("");

      setYearMenuFor(
        null
      );
    };

  const handleEdit =
    async (
      section:
        TeacherSection
    ) => {
      if (
        !teacherId
      ) {
        return;
      }

      const cleanName =
        editingName.trim();

      const cleanYear =
        editingSchoolYear.trim();

      if (!cleanName) {
        setError(
          "Enter a section name."
        );

        return;
      }

      if (
        !validSchoolYear(
          cleanYear
        )
      ) {
        setError(
          "Use a valid school year such as 2026-2027."
        );

        return;
      }

      try {
        setBusyId(
          section.id
        );

        setError("");

        setSuccess("");

        const updatedLearners =
          await renameTeacherSection(
            teacherId,
            section.id,
            cleanName,
            cleanYear
          );

        cancelEdit();

        setSuccess(
          updatedLearners >
          0
            ? `Section updated. ${updatedLearners} ${pluralLearner(
                updatedLearners
              )} updated.`
            : "Section updated successfully."
        );
      } catch (
        editError
      ) {
        console.error(
          "Could not update section:",
          editError
        );

        setError(
          editError instanceof
          Error
            ? editError.message
            : "Could not update section."
        );
      } finally {
        setBusyId(
          null
        );
      }
    };

  /*
   * =========================
   * CONFIRMATIONS
   * =========================
   */

  const openConfirmation = (
    kind:
      ConfirmationKind,
    section:
      TeacherSection
  ) => {
    const counts =
      getCounts(
        section
      );

    if (
      kind ===
        "delete" &&
      counts.total >
        0
    ) {
      setError(
        `${section.name} cannot be deleted because it still contains ${counts.total} ${pluralLearner(
          counts.total
        )}.`
      );

      return;
    }

    setError("");

    setSuccess("");

    setConfirmation({
      kind,
      section,
      counts,
    });
  };

  const closeConfirmation =
    () => {
      if (
        confirmation &&
        busyId ===
          confirmation.section.id
      ) {
        return;
      }

      setConfirmation(
        null
      );
    };

  const executeConfirmation =
    async () => {
      if (
        !teacherId ||
        !confirmation
      ) {
        return;
      }

      const {
        kind,
        section,
      } =
        confirmation;

      try {
        setBusyId(
          section.id
        );

        setError("");

        setSuccess("");

        if (
          kind ===
          "delete"
        ) {
          await deleteTeacherSection(
            teacherId,
            section.id
          );

          setSuccess(
            "Section deleted successfully."
          );
        }

        if (
          kind ===
          "archive"
        ) {
          const affected =
            await setTeacherSectionArchived(
              teacherId,
              section.id,
              true
            );

          setSuccess(
            affected >
            0
              ? `Section archived. ${affected} ${pluralLearner(
                  affected
                )} archived.`
              : "Section archived successfully."
          );
        }

        if (
          kind ===
          "restore"
        ) {
          const restored =
            await setTeacherSectionArchived(
              teacherId,
              section.id,
              false
            );

          setSuccess(
            `Restore complete. ${restored} ${pluralLearner(
              restored
            )} restored.`
          );
        }

        setConfirmation(
          null
        );

        setEditingId(
          null
        );
      } catch (
        actionError
      ) {
        console.error(
          "Could not update section:",
          actionError
        );

        setError(
          actionError instanceof
          Error
            ? actionError.message
            : "Could not update section."
        );

        setConfirmation(
          null
        );
      } finally {
        setBusyId(
          null
        );
      }
    };

  /*
   * =========================
   * SCHOOL YEAR CONTROL
   * =========================
   */

  const renderSchoolYearControl = (
    controlId: string,
    value: string,
    onChange: (
      value: string
    ) => void,
    disabled = false
  ) => {
    const open =
      yearMenuFor ===
      controlId;

    return (
      <div className="teacher-sections-year-combo">

        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="2026-2027"
          maxLength={
            9
          }
          value={
            value
          }
          disabled={
            disabled
          }
          onFocus={() =>
            setYearMenuFor(
              controlId
            )
          }
          onChange={(
            event
          ) => {
            onChange(
              event.target.value
            );

            setYearMenuFor(
              controlId
            );
          }}
        />

        <button
          type="button"
          className="teacher-sections-year-toggle"
          aria-label="Show school year options"
          aria-expanded={
            open
          }
          disabled={
            disabled
          }
          onMouseDown={(
            event
          ) =>
            event.preventDefault()
          }
          onClick={() =>
            setYearMenuFor(
              open
                ? null
                : controlId
            )
          }
        >
          <ChevronIcon />
        </button>

        {open && (
          <div className="teacher-sections-year-menu">

            <span>
              SCHOOL YEAR OPTIONS
            </span>

            {schoolYearOptions.map(
              (
                schoolYear
              ) => (
                <button
                  key={
                    schoolYear
                  }
                  type="button"
                  className={
                    value ===
                    schoolYear
                      ? "selected"
                      : ""
                  }
                  onMouseDown={(
                    event
                  ) =>
                    event.preventDefault()
                  }
                  onClick={() => {
                    onChange(
                      schoolYear
                    );

                    setYearMenuFor(
                      null
                    );
                  }}
                >
                  {schoolYear}

                  {value ===
                    schoolYear && (
                    <strong>
                      ✓
                    </strong>
                  )}

                </button>
              )
            )}

            <p>
              You can also type a different valid year.
            </p>

          </div>
        )}

      </div>
    );
  };

  /*
   * =========================
   * GRADE CARD
   * =========================
   */

  const renderGradeCard = (
    grade:
      SupportedGrade,
    yearSections:
      TeacherSection[]
  ) => {
    const gradeSections =
      yearSections.filter(
        (
          section
        ) =>
          section.grade ===
          grade
      );

    return (
      <section className="teacher-sections-grade-card">

        <div className="teacher-sections-grade-heading">

          <div>

            <span>
              GRADE {grade}
            </span>

            <h3>
              Grade {grade} Sections
            </h3>

          </div>

          <strong>
            {
              gradeSections.length
            }{" "}
            {
              gradeSections.length ===
              1
                ? "section"
                : "sections"
            }
          </strong>

        </div>

        {gradeSections.length ===
          0 ? (
          <div className="teacher-sections-empty">

            <strong>
              No sections
            </strong>

            <p>
              No{" "}
              {currentView ===
              "active"
                ? "active"
                : "archived"}{" "}
              Grade {grade} sections in this school year.
            </p>

          </div>
        ) : (
          <div className="teacher-sections-list">

            {gradeSections.map(
              (
                section
              ) => {
                const counts =
                  getCounts(
                    section
                  );

                const editing =
                  editingId ===
                  section.id;

                const busy =
                  busyId ===
                  section.id;

                return (
                  <article
                    key={
                      section.id
                    }
                    className="teacher-section-row"
                  >

                    <div className="teacher-section-main">

                      {editing ? (
                        <div className="teacher-section-edit-grid">

                          <div className="teacher-sections-field">

                            <label>
                              SECTION NAME
                            </label>

                            <input
                              type="text"
                              maxLength={
                                100
                              }
                              value={
                                editingName
                              }
                              disabled={
                                busy
                              }
                              autoFocus
                              onChange={(
                                event
                              ) =>
                                setEditingName(
                                  event.target.value
                                )
                              }
                            />

                          </div>

                          <div className="teacher-sections-field">

                            <label>
                              SCHOOL YEAR
                            </label>

                            {renderSchoolYearControl(
                              `edit-${section.id}`,
                              editingSchoolYear,
                              setEditingSchoolYear,
                              busy
                            )}

                          </div>

                        </div>
                      ) : (
                        <>

                          <button
                            type="button"
                            className="teacher-section-name-button"
                            title={`View learners in ${section.name}`}
                            onClick={() =>
                              navigate(
                                `/teacher/learners?schoolYear=${encodeURIComponent(
                                  section.schoolYear
                                )}&grade=${encodeURIComponent(
                                  section.grade
                                )}&section=${encodeURIComponent(
                                  section.name
                                )}`
                              )
                            }
                          >
                            {
                              section.name
                            }
                          </button>

                          <span>
                            {section.archived ? (
                              <>
                                {
                                  counts.total
                                }{" "}
                                archived{" "}
                                {pluralLearner(
                                  counts.total
                                )}
                              </>
                            ) : (
                              <>
                                {
                                  counts.active
                                }{" "}
                                active{" "}
                                {pluralLearner(
                                  counts.active
                                )}

                                {counts.total !==
                                  counts.active &&
                                  ` · ${counts.total} total`}
                              </>
                            )}
                          </span>

                        </>
                      )}

                    </div>

                    <div className="teacher-section-actions">

                      {editing ? (
                        <>

                          <button
                            type="button"
                            className="teacher-section-action secondary"
                            disabled={
                              busy
                            }
                            onClick={
                              cancelEdit
                            }
                          >
                            Cancel
                          </button>

                          <button
                            type="button"
                            className="teacher-section-action primary"
                            disabled={
                              busy ||
                              !editingName.trim() ||
                              !validSchoolYear(
                                editingSchoolYear.trim()
                              )
                            }
                            onClick={() => {
                              void handleEdit(
                                section
                              );
                            }}
                          >
                            {busy
                              ? "Saving..."
                              : "Save"}
                          </button>

                        </>
                      ) : section.archived ? (
                        <button
                          type="button"
                          className="teacher-section-action restore"
                          disabled={
                            busy
                          }
                          onClick={() =>
                            openConfirmation(
                              "restore",
                              section
                            )
                          }
                        >
                          Restore
                        </button>
                      ) : (
                        <>

                          <button
                            type="button"
                            className="teacher-section-action secondary"
                            disabled={
                              busy
                            }
                            onClick={() =>
                              startEdit(
                                section
                              )
                            }
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            className="teacher-section-action archive"
                            disabled={
                              busy
                            }
                            onClick={() =>
                              openConfirmation(
                                "archive",
                                section
                              )
                            }
                          >
                            Archive
                          </button>

                          <button
                            type="button"
                            className="teacher-section-action danger"
                            disabled={
                              busy ||
                              counts.total >
                                0
                            }
                            title={
                              counts.total >
                              0
                                ? "Move all learners out before deleting this section."
                                : "Delete section"
                            }
                            onClick={() =>
                              openConfirmation(
                                "delete",
                                section
                              )
                            }
                          >
                            Delete
                          </button>

                        </>
                      )}

                    </div>

                  </article>
                );
              }
            )}

          </div>
        )}

      </section>
    );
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

        <div className="teacher-sections-loading">
          Loading sections...
        </div>

      </TeacherLayout>
    );
  }

  /*
   * =========================
   * CONFIRMATION CONTENT
   * =========================
   */

  const confirmationContent =
    confirmation
      ? (() => {
          const {
            kind,
            section,
            counts,
          } =
            confirmation;

          const sectionLabel =
            `Grade ${section.grade} - ${section.name}`;

          if (
            kind ===
            "delete"
          ) {
            return {
              icon:
                <TrashIcon />,

              variant:
                "danger",

              eyebrow:
                "DELETE SECTION",

              title:
                `Delete ${sectionLabel}?`,

              description:
                "This section has no learners and can be safely removed.",

              note:
                "This action removes the section from your class registry and cannot be undone.",

              cancelLabel:
                "Keep Section",

              confirmLabel:
                "Delete Section",
            };
          }

          if (
            kind ===
            "archive"
          ) {
            return {
              icon:
                <ArchiveIcon />,

              variant:
                "archive",

              eyebrow:
                "ARCHIVE SECTION",

              title:
                `Archive ${sectionLabel}?`,

              description:
                counts.total ===
                0
                  ? "No learners currently belong to this section."
                  : `${counts.total} ${pluralLearner(
                      counts.total
                    )} currently ${
                      counts.total ===
                      1
                        ? "belongs"
                        : "belong"
                    } to this section.`,

              note:
                "Learners will be archived with the class and their previous active or inactive status will be saved. Unfinished activities or active sessions must be resolved first.",

              cancelLabel:
                "Keep Active",

              confirmLabel:
                "Archive Section",
            };
          }

          return {
            icon:
              <RestoreIcon />,

            variant:
              "restore",

            eyebrow:
              "RESTORE SECTION",

            title:
              `Restore ${sectionLabel}?`,

            description:
              counts.total ===
              0
                ? "No archived learners are currently attached to this section."
                : `${counts.total} archived ${pluralLearner(
                    counts.total
                  )} ${
                    counts.total ===
                    1
                      ? "is"
                      : "are"
                  } associated with this section.`,

            note:
              "Eligible learners will return to their previous active or inactive status. Learners who have already moved elsewhere will not be pulled back.",

            cancelLabel:
              "Cancel",

            confirmLabel:
              "Restore Section",
          };
        })()
      : null;

  return (
    <TeacherLayout>

      {/* =========================
          HEADING
          ========================= */}

      <div className="teacher-sections-heading">

        <button
          type="button"
          className="teacher-sections-back"
          onClick={() =>
            navigate(
              "/teacher/learners"
            )
          }
        >
          ← My Learners
        </button>

        <span className="teacher-sections-eyebrow">
          CLASS MANAGEMENT
        </span>

        <h2>
          Manage Sections
        </h2>

        <p>
          Organize sections by school year and grade. Archive old classes without deleting learner history.
        </p>

      </div>

      {error && (
        <div
          className="teacher-sections-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          className="teacher-sections-success"
          role="status"
        >
          {success}
        </div>
      )}

      {/* =========================
          CREATE SECTION
          ========================= */}

      <section className="teacher-sections-create-card">

        <div className="teacher-sections-create-heading">

          <span>
            NEW SECTION
          </span>

          <h3>
            Create Section
          </h3>

          <p>
            A grade and section name may only have one active school year at a time.
          </p>

        </div>

        <div className="teacher-sections-create-grid">

          <div className="teacher-sections-field">

            <label>
              SCHOOL YEAR
            </label>

            {renderSchoolYearControl(
              "create",
              createSchoolYear,
              setCreateSchoolYear,
              creating
            )}

            <small>
              Choose a suggested year or type one using YYYY-YYYY.
            </small>

          </div>

          <div className="teacher-sections-field">

            <label htmlFor="section-grade">
              GRADE
            </label>

            <select
              id="section-grade"
              value={
                selectedGrade
              }
              disabled={
                creating
              }
              onChange={(
                event
              ) =>
                setSelectedGrade(
                  event.target.value as
                    SupportedGrade
                )
              }
            >
              <option value="1">
                Grade 1
              </option>

              <option value="2">
                Grade 2
              </option>
            </select>

          </div>

          <div className="teacher-sections-field">

            <label htmlFor="section-name">
              SECTION NAME
            </label>

            <input
              id="section-name"
              type="text"
              maxLength={
                100
              }
              value={
                sectionName
              }
              disabled={
                creating
              }
              placeholder="Example: Mango"
              onChange={(
                event
              ) =>
                setSectionName(
                  event.target.value
                )
              }
              onKeyDown={(
                event
              ) => {
                if (
                  event.key ===
                  "Enter"
                ) {
                  void handleCreate();
                }
              }}
            />

          </div>

          <button
            type="button"
            className="teacher-sections-create-button"
            disabled={
              creating ||
              !sectionName.trim() ||
              !validSchoolYear(
                createSchoolYear.trim()
              )
            }
            onClick={() => {
              void handleCreate();
            }}
          >
            {creating
              ? "Creating..."
              : "Create Section"}
          </button>

        </div>

      </section>

      {/* =========================
          VIEW SWITCHER
          ========================= */}

      <section className="teacher-sections-toolbar">

        <div className="teacher-sections-tabs">

          <button
            type="button"
            className={
              currentView ===
              "active"
                ? "active"
                : ""
            }
            onClick={() =>
              setCurrentView(
                "active"
              )
            }
          >
            Active sections

            <span>
              {
                activeSections.length
              }
            </span>
          </button>

          <button
            type="button"
            className={
              currentView ===
              "archived"
                ? "active"
                : ""
            }
            onClick={() =>
              setCurrentView(
                "archived"
              )
            }
          >
            Archived sections

            <span>
              {
                archivedSections.length
              }
            </span>
          </button>

        </div>

        <p>
          {currentView ===
          "active"
            ? "Edit the school year or name, archive completed classes, or delete empty sections."
            : "Restore archived classes when you need to use them again."}
        </p>

      </section>

      {/* =========================
          SECTION GROUPS
          ========================= */}

      {groupedSections.length ===
        0 ? (
        <section className="teacher-sections-no-groups">

          <strong>
            {currentView ===
            "active"
              ? "No active sections"
              : "No archived sections"}
          </strong>

          <p>
            {currentView ===
            "active"
              ? "Create your first section above."
              : "Archived sections will appear here."}
          </p>

        </section>
      ) : (
        <div className="teacher-sections-year-stack">

          {groupedSections.map(
            (
              [
                schoolYear,
                yearSections,
              ]
            ) => (
              <section
                key={
                  schoolYear ||
                  "legacy"
                }
                className="teacher-sections-year-card"
              >

                <div className="teacher-sections-year-heading">

                  <span>
                    SCHOOL YEAR
                  </span>

                  <h3>
                    {schoolYearLabel(
                      schoolYear
                    )}
                  </h3>

                </div>

                <div className="teacher-sections-grade-grid">

                  {renderGradeCard(
                    "1",
                    yearSections
                  )}

                  {renderGradeCard(
                    "2",
                    yearSections
                  )}

                </div>

              </section>
            )
          )}

        </div>
      )}

      {/* =========================
          CUSTOM CONFIRMATION
          ========================= */}

      {confirmation &&
        confirmationContent && (
        <div
          className="teacher-section-modal-backdrop"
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
            className={`teacher-section-modal ${confirmationContent.variant}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="section-confirmation-title"
          >

            <div className="teacher-section-modal-icon">
              {
                confirmationContent.icon
              }
            </div>

            <span className="teacher-section-modal-eyebrow">
              {
                confirmationContent.eyebrow
              }
            </span>

            <h3 id="section-confirmation-title">
              {
                confirmationContent.title
              }
            </h3>

            <p className="teacher-section-modal-description">
              {
                confirmationContent.description
              }
            </p>

            <div className="teacher-section-modal-note">
              {
                confirmationContent.note
              }
            </div>

            <div className="teacher-section-modal-actions">

              <button
                type="button"
                className="teacher-section-modal-cancel"
                disabled={
                  busyId ===
                  confirmation.section.id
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
                className={`teacher-section-modal-confirm ${confirmationContent.variant}`}
                disabled={
                  busyId ===
                  confirmation.section.id
                }
                onClick={() => {
                  void executeConfirmation();
                }}
              >
                {busyId ===
                confirmation.section.id
                  ? "Processing..."
                  : confirmationContent.confirmLabel}
              </button>

            </div>

          </div>

        </div>
      )}

    </TeacherLayout>
  );
}

export default TeacherSectionsPage;