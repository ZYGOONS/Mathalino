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
  ensureSectionsFromExistingLearners,
  gradeLabel,
  normalizeGrade,
  normalizeSectionName,
  renameTeacherSection,
  subscribeTeacherSections,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherSectionsPage.css";

interface LearnerSummary {
  id: string;

  grade:
    SupportedGrade | null;

  section: string;

  status: string;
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
    >(
      []
    );

  const [
    learners,
    setLearners,
  ] =
    useState<
      LearnerSummary[]
    >(
      []
    );

  const [
    selectedGrade,
    setSelectedGrade,
  ] =
    useState<
      SupportedGrade
    >(
      "1"
    );

  const [
    sectionName,
    setSectionName,
  ] =
    useState("");

  const [
    editingId,
    setEditingId,
  ] =
    useState<
      string | null
    >(
      null
    );

  const [
    editingName,
    setEditingName,
  ] =
    useState("");

  const [
    busyId,
    setBusyId,
  ] =
    useState<
      string | null
    >(
      null
    );

  const [
    creating,
    setCreating,
  ] =
    useState(false);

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

  useEffect(
    () => {
      let unsubscribeSections:
        | (() => void)
        | undefined;

      let unsubscribeLearners:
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

            setLoading(
              true
            );

            setError(
              ""
            );

            /*
             * Adds section metadata for
             * existing Grade 1 / Grade 2
             * learner sections.
             *
             * Existing learner documents
             * are not changed.
             */
            try {
              await ensureSectionsFromExistingLearners(
                user.uid
              );
            } catch (
              bootstrapError
            ) {
              console.error(
                "Could not prepare existing sections:",
                bootstrapError
              );

              setError(
                "Sections could not be prepared. Firestore access may need to be updated."
              );
            }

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

                () => {
                  setError(
                    "Could not load sections."
                  );

                  setLoading(
                    false
                  );
                }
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

                          status:
                            String(
                              data.status ??
                                "active"
                            ),
                        };
                      }
                    );

                  setLearners(
                    nextLearners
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
    },
    [
      navigate,
    ]
  );

  const gradeOneSections =
    useMemo(
      () =>
        sections.filter(
          (
            section
          ) =>
            section.grade ===
            "1"
        ),
      [
        sections,
      ]
    );

  const gradeTwoSections =
    useMemo(
      () =>
        sections.filter(
          (
            section
          ) =>
            section.grade ===
            "2"
        ),
      [
        sections,
      ]
    );

  const learnerCounts =
    useMemo(
      () => {
        const counts =
          new Map<
            string,
            {
              total: number;
              active: number;
            }
          >();

        learners.forEach(
          (
            learner
          ) => {
            if (
              !learner.grade ||
              !learner.section.trim()
            ) {
              return;
            }

            const key =
              `${learner.grade}::${normalizeSectionName(
                learner.section
              )}`;

            const current =
              counts.get(
                key
              ) ?? {
                total: 0,
                active: 0,
              };

            current.total +=
              1;

            if (
              learner.status ===
              "active"
            ) {
              current.active +=
                1;
            }

            counts.set(
              key,
              current
            );
          }
        );

        return counts;
      },
      [
        learners,
      ]
    );

  const getCounts = (
    section:
      TeacherSection
  ) => {
    const key =
      `${section.grade}::${normalizeSectionName(
        section.name
      )}`;

    return (
      learnerCounts.get(
        key
      ) ?? {
        total: 0,
        active: 0,
      }
    );
  };

  const handleCreate =
    async () => {
      if (
        !teacherId
      ) {
        return;
      }

      try {
        setCreating(
          true
        );

        setError(
          ""
        );

        setSuccess(
          ""
        );

        await createTeacherSection(
          teacherId,
          selectedGrade,
          sectionName
        );

        setSectionName(
          ""
        );

        setSuccess(
          `${gradeLabel(
            selectedGrade
          )} section created successfully.`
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

  const startRename = (
    section:
      TeacherSection
  ) => {
    setEditingId(
      section.id
    );

    setEditingName(
      section.name
    );

    setError(
      ""
    );

    setSuccess(
      ""
    );
  };

  const cancelRename =
    () => {
      setEditingId(
        null
      );

      setEditingName(
        ""
      );
    };

  const handleRename =
    async (
      section:
        TeacherSection
    ) => {
      if (
        !teacherId
      ) {
        return;
      }

      try {
        setBusyId(
          section.id
        );

        setError(
          ""
        );

        setSuccess(
          ""
        );

        const updatedLearners =
          await renameTeacherSection(
            teacherId,
            section.id,
            editingName
          );

        setEditingId(
          null
        );

        setEditingName(
          ""
        );

        setSuccess(
          updatedLearners >
          0
            ? `Section renamed. ${updatedLearners} learner${
                updatedLearners ===
                1
                  ? ""
                  : "s"
              } updated.`
            : "Section renamed successfully."
        );
      } catch (
        renameError
      ) {
        console.error(
          "Could not rename section:",
          renameError
        );

        setError(
          renameError instanceof
          Error
            ? renameError.message
            : "Could not rename section."
        );
      } finally {
        setBusyId(
          null
        );
      }
    };

  const handleDelete =
    async (
      section:
        TeacherSection
    ) => {
      if (
        !teacherId
      ) {
        return;
      }

      const counts =
        getCounts(
          section
        );

      if (
        counts.total >
        0
      ) {
        setError(
          `${section.name} cannot be deleted because it still contains ${counts.total} learner${
            counts.total ===
            1
              ? ""
              : "s"
          }.`
        );

        return;
      }

      const confirmed =
        window.confirm(
          `Delete ${gradeLabel(
            section.grade
          )} - ${section.name}?\n\nThis section has no learners and can be safely removed.`
        );

      if (
        !confirmed
      ) {
        return;
      }

      try {
        setBusyId(
          section.id
        );

        setError(
          ""
        );

        setSuccess(
          ""
        );

        await deleteTeacherSection(
          teacherId,
          section.id
        );

        setSuccess(
          "Section deleted successfully."
        );
      } catch (
        deleteError
      ) {
        console.error(
          "Could not delete section:",
          deleteError
        );

        setError(
          deleteError instanceof
          Error
            ? deleteError.message
            : "Could not delete section."
        );
      } finally {
        setBusyId(
          null
        );
      }
    };

  const renderSectionList = (
    grade:
      SupportedGrade,
    gradeSections:
      TeacherSection[]
  ) => (
    <section className="teacher-sections-grade-card">

      <div className="teacher-sections-grade-heading">

        <div>

          <span>
            {gradeLabel(
              grade
            ).toUpperCase()}
          </span>

          <h3>
            {gradeLabel(
              grade
            )} Sections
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
            No sections yet
          </strong>

          <p>
            Create a section for{" "}
            {gradeLabel(
              grade
            )}.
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
                      <input
                        className="teacher-section-rename-input"
                        type="text"
                        maxLength={
                          50
                        }
                        value={
                          editingName
                        }
                        autoFocus
                        disabled={
                          busy
                        }
                        onChange={(
                          event
                        ) =>
                          setEditingName(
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
                            void handleRename(
                              section
                            );
                          }

                          if (
                            event.key ===
                            "Escape"
                          ) {
                            cancelRename();
                          }
                        }}
                      />
                    ) : (
                      <>

                        <strong>
                          {
                            section.name
                          }
                        </strong>

                        <span>
                          {
                            counts.active
                          }{" "}
                          active{" "}
                          {
                            counts.active ===
                            1
                              ? "learner"
                              : "learners"
                          }

                          {counts.total !==
                            counts.active &&
                            ` · ${counts.total} total`}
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
                            cancelRename
                          }
                        >
                          Cancel
                        </button>

                        <button
                          type="button"
                          className="teacher-section-action primary"
                          disabled={
                            busy ||
                            !editingName.trim()
                          }
                          onClick={() => {
                            void handleRename(
                              section
                            );
                          }}
                        >
                          {busy
                            ? "Saving..."
                            : "Save"}
                        </button>

                      </>
                    ) : (
                      <>

                        <button
                          type="button"
                          className="teacher-section-action secondary"
                          disabled={
                            busy
                          }
                          onClick={() =>
                            startRename(
                              section
                            )
                          }
                        >
                          Rename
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
                              ? "Move learners out of this section before deleting it."
                              : "Delete section"
                          }
                          onClick={() => {
                            void handleDelete(
                              section
                            );
                          }}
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

  return (
    <TeacherLayout>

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
          Create and organize Grade 1 and Grade 2 sections.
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

      <section className="teacher-sections-create-card">

        <div className="teacher-sections-create-heading">

          <span>
            NEW SECTION
          </span>

          <h3>
            Create Section
          </h3>

          <p>
            The same section name can be used in different grades.
          </p>

        </div>

        <div className="teacher-sections-create-grid">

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
                50
              }
              value={
                sectionName
              }
              disabled={
                creating
              }
              placeholder="Example: A"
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
              !sectionName.trim()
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

      <div className="teacher-sections-grade-grid">

        {renderSectionList(
          "1",
          gradeOneSections
        )}

        {renderSectionList(
          "2",
          gradeTwoSections
        )}

      </div>

    </TeacherLayout>
  );
}

export default TeacherSectionsPage;