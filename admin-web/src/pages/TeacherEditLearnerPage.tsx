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
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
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

import "./TeacherEditLearnerPage.css";

interface LearnerForm {
  firstName: string;
  lastName: string;
  suffix: string;

  schoolYear: string;
  grade: string;
  sectionIdentity: string;

  age: string;
}

interface FormErrors {
  firstName?: string;
  lastName?: string;
  suffix?: string;

  schoolYear?: string;
  grade?: string;
  section?: string;

  age?: string;
}

interface RegistrySection {
  grade: SupportedGrade;
  name: string;
  schoolYear: string;
  identity: string;
}

const selectStyle = {
  width: "100%",
  height: "44px",
  boxSizing: "border-box" as const,

  padding:
    "0 12px",

  border:
    "1px solid #cbd9d6",

  borderRadius:
    "11px",

  outline:
    "none",

  background:
    "#ffffff",

  color:
    "#153844",

  font:
    "inherit",

  fontSize:
    "12px",
};

function registrySections(
  raw: unknown
): RegistrySection[] {
  if (
    !Array.isArray(
      raw
    )
  ) {
    return [];
  }

  return raw
    .map(
      (
        item
      ): RegistrySection | null => {
        if (
          !item ||
          typeof item !==
            "object"
        ) {
          return null;
        }

        const data =
          item as Record<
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

function validSuffix(
  value: string
): boolean {
  const suffix =
    value.trim();

  return suffix.length <= 20 &&
    !/[\u0000-\u001F\u007F]/.test(
      suffix
    );
}

function learnerFullName(
  firstName: string,
  lastName: string,
  suffix: string
): string {
  return [
    firstName.trim(),
    lastName.trim(),
    suffix.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}

function TeacherEditLearnerPage() {
  const navigate =
    useNavigate();

  const {
    learnerId,
  } =
    useParams<{
      learnerId: string;
    }>();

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
    form,
    setForm,
  ] =
    useState<LearnerForm>({
      firstName:
        "",

      lastName:
        "",

      suffix:
        "",

      schoolYear:
        "",

      grade:
        "",

      sectionIdentity:
        "",

      age:
        "",
    });

  const [
    originalArchiveId,
    setOriginalArchiveId,
  ] =
    useState<
      string | null
    >(
      null
    );

  const [
    originalPlacementLabel,
    setOriginalPlacementLabel,
  ] =
    useState("");

  const [
    errors,
    setErrors,
  ] =
    useState<FormErrors>(
      {}
    );

  const [
    loading,
    setLoading,
  ] =
    useState(true);

  const [
    saving,
    setSaving,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  const [
    placementWarning,
    setPlacementWarning,
  ] =
    useState("");

  const [
    archiveMoveConfirmOpen,
    setArchiveMoveConfirmOpen,
  ] =
    useState(false);

  /*
   * =========================
   * LOAD
   * =========================
   */

  useEffect(() => {
    if (
      !learnerId
    ) {
      navigate(
        "/teacher/learners"
      );

      return;
    }

    let active =
      true;

    let unsubscribeSections:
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

          unsubscribeSections =
            subscribeTeacherSections(
              user.uid,

              (
                nextSections
              ) => {
                if (
                  !active
                ) {
                  return;
                }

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

                if (
                  active
                ) {
                  setError(
                    "Could not load your registered sections."
                  );
                }
              }
            );

          try {
            setLoading(
              true
            );

            setError(
              ""
            );

            const learnerReference =
              doc(
                db,
                "learners",
                learnerId
              );

            const snapshot =
              await getDoc(
                learnerReference
              );

            if (
              !snapshot.exists()
            ) {
              throw new Error(
                "Learner was not found."
              );
            }

            const data =
              snapshot.data();

            if (
              data.teacherId !==
              user.uid
            ) {
              throw new Error(
                "This learner does not belong to your account."
              );
            }

            const grade =
              normalizeGrade(
                data.grade
              ) ??
              "";

            const section =
              cleanSectionName(
                String(
                  data.section ??
                    ""
                )
              );

            const schoolYear =
              String(
                data.schoolYear ??
                  ""
              ).trim();

            const identity =
              grade &&
              section
                ? sectionIdentity(
                    schoolYear,
                    grade,
                    section
                  )
                : "";

            if (
              !active
            ) {
              return;
            }

            setForm({
              firstName:
                data.firstName ??
                "",

              lastName:
                data.lastName ??
                "",

              suffix:
                String(
                  data.suffix ??
                    ""
                ).trim(),

              schoolYear,

              grade,

              sectionIdentity:
                identity,

              age:
                String(
                  data.age ??
                    ""
                ),
            });

            setOriginalArchiveId(
              typeof data.sectionArchiveId ===
                "string" &&
              data.sectionArchiveId.trim()
                ? data.sectionArchiveId
                : null
            );

            setOriginalPlacementLabel(
              `${schoolYear || "School year not set"} · ${grade ? `Grade ${grade}` : "Grade not set"} · ${section || "Section not set"}`
            );

            if (
              !validSchoolYear(
                schoolYear
              )
            ) {
              setPlacementWarning(
                "This learner has no valid school year. Choose an active registered section before saving."
              );
            } else if (
              data.sectionArchiveId
            ) {
              setPlacementWarning(
                "This learner belongs to an archived section. Choose an active section to explicitly move the learner."
              );
            }
          } catch (
            loadError
          ) {
            console.error(
              "Could not load learner:",
              loadError
            );

            if (
              active
            ) {
              setError(
                loadError instanceof
                Error
                  ? loadError.message
                  : "Could not load learner."
              );
            }
          } finally {
            if (
              active
            ) {
              setLoading(
                false
              );
            }
          }
        }
      );

    return () => {
      active =
        false;

      unsubscribeAuth();

      unsubscribeSections?.();
    };
  }, [
    learnerId,
    navigate,
  ]);

  /*
   * =========================
   * OPTIONS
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
                  form.schoolYear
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
        form.schoolYear,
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
                form.schoolYear &&
              section.grade ===
                form.grade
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
        form.schoolYear,
        form.grade,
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
            form.sectionIdentity
        ) ??
        null,
      [
        sections,
        form.sectionIdentity,
      ]
    );

  /*
   * =========================
   * INPUT
   * =========================
   */

  const handleChange = (
    field:
      keyof LearnerForm,
    value: string
  ) => {
    setForm(
      (
        current
      ) => ({
        ...current,

        [field]:
          value,
      })
    );

    setErrors(
      (
        current
      ) => ({
        ...current,

        [field]:
          undefined,
      })
    );

    setError(
      ""
    );
  };

  const handleSchoolYearChange = (
    value: string
  ) => {
    setForm(
      (
        current
      ) => ({
        ...current,

        schoolYear:
          value,

        grade:
          "",

        sectionIdentity:
          "",
      })
    );

    setErrors(
      (
        current
      ) => ({
        ...current,

        schoolYear:
          undefined,

        grade:
          undefined,

        section:
          undefined,
      })
    );

    setPlacementWarning(
      ""
    );

    setError(
      ""
    );
  };

  const handleGradeChange = (
    value: string
  ) => {
    setForm(
      (
        current
      ) => ({
        ...current,

        grade:
          value,

        sectionIdentity:
          "",
      })
    );

    setErrors(
      (
        current
      ) => ({
        ...current,

        grade:
          undefined,

        section:
          undefined,
      })
    );

    setPlacementWarning(
      ""
    );

    setError(
      ""
    );
  };

  /*
   * =========================
   * VALIDATION
   * =========================
   */

  const validate =
    (): boolean => {
      const nextErrors:
        FormErrors = {};

      if (
        !form.firstName.trim()
      ) {
        nextErrors.firstName =
          "Required";
      }

      if (
        !form.lastName.trim()
      ) {
        nextErrors.lastName =
          "Required";
      }

      if (
        !validSuffix(
          form.suffix
        )
      ) {
        nextErrors.suffix =
          "Use 20 characters or less without control characters.";
      }

      if (
        !validSchoolYear(
          form.schoolYear
        )
      ) {
        nextErrors.schoolYear =
          "Choose a school year.";
      }

      if (
        !normalizeGrade(
          form.grade
        )
      ) {
        nextErrors.grade =
          "Choose a grade.";
      }

      if (
        !selectedSection
      ) {
        nextErrors.section =
          "Choose an active registered section.";
      }

      const age =
        Number(
          form.age
        );

      if (
        !Number.isInteger(
          age
        ) ||
        age <
          3 ||
        age >
          25
      ) {
        nextErrors.age =
          "Enter a valid age from 3 to 25";
      }

      setErrors(
        nextErrors
      );

      return (
        Object.keys(
          nextErrors
        ).length ===
        0
      );
    };

  /*
   * =========================
   * SAVE
   * =========================
   */

  const handleSave =
    async (
      archivedMoveConfirmed =
        false
    ) => {
      if (
        !learnerId ||
        !teacherId ||
        !validate() ||
        !selectedSection
      ) {
        return;
      }

      const user =
        auth.currentUser;

      if (
        !user ||
        user.uid !==
          teacherId
      ) {
        navigate(
          "/"
        );

        return;
      }

      if (
        originalArchiveId &&
        !archivedMoveConfirmed
      ) {
        setArchiveMoveConfirmOpen(
          true
        );

        return;
      }

      const allowArchivedMove =
        Boolean(
          originalArchiveId &&
            archivedMoveConfirmed
        );

      try {
        setSaving(
          true
        );

        setError(
          ""
        );

        const registryReference =
          doc(
            db,
            "teacherSections",
            teacherId
          );

        const learnerReference =
          doc(
            db,
            "learners",
            learnerId
          );

        await runTransaction(
          db,
          async (
            transaction
          ) => {
            if (
              auth.currentUser?.uid !==
              teacherId
            ) {
              throw new Error(
                "Account changed. Reopen this page."
              );
            }

            /*
             * All reads first.
             */
            const registrySnapshot =
              await transaction.get(
                registryReference
              );

            const learnerSnapshot =
              await transaction.get(
                learnerReference
              );

            if (
              !registrySnapshot.exists()
            ) {
              throw new Error(
                "Load your sections before editing this learner."
              );
            }

            if (
              !learnerSnapshot.exists()
            ) {
              throw new Error(
                "Learner was not found."
              );
            }

            const previous =
              learnerSnapshot.data();

            if (
              previous.teacherId !==
              teacherId
            ) {
              throw new Error(
                "This learner does not belong to your account."
              );
            }

            const registryData =
              registrySnapshot.data();

            const currentSections =
              registrySections(
                registryData.sections
              );

            const currentSection =
              currentSections.find(
                (
                  section
                ) =>
                  section.identity ===
                  form.sectionIdentity
              );

            if (
              !currentSection
            ) {
              throw new Error(
                "Section changed or was archived. Reopen this page and choose the section again."
              );
            }

            if (
              currentSection.schoolYear !==
                form.schoolYear ||
              currentSection.grade !==
                normalizeGrade(
                  form.grade
                )
            ) {
              throw new Error(
                "School year or section changed. Reopen this page and choose the section again."
              );
            }

            const previousArchiveId =
              typeof previous.sectionArchiveId ===
                "string" &&
              previous.sectionArchiveId.trim()
                ? previous.sectionArchiveId
                : null;

            if (
              previousArchiveId &&
              !allowArchivedMove
            ) {
              throw new Error(
                "This learner was archived. Reopen this page to confirm moving them."
              );
            }

            const revision =
              Number(
                registryData.revision ??
                  0
              );

            if (
              !Number.isInteger(
                revision
              ) ||
              revision <
                0
            ) {
              throw new Error(
                "Section registry is invalid."
              );
            }

            transaction.update(
              registryReference,
              {
                revision:
                  revision +
                  1,

                updatedAt:
                  serverTimestamp(),
              }
            );

            const updates:
              Record<
                string,
                unknown
              > =
              {
                firstName:
                  form.firstName.trim(),

                lastName:
                  form.lastName.trim(),

                suffix:
                  form.suffix.trim(),

                fullName:
                  learnerFullName(
                    form.firstName,
                    form.lastName,
                    form.suffix
                  ),

                grade:
                  currentSection.grade,

                section:
                  currentSection.name,

                schoolYear:
                  currentSection.schoolYear,

                age:
                  Number(
                    form.age
                  ),

                updatedAt:
                  serverTimestamp(),
              };

            /*
             * Explicit move out of an archived
             * section restores the learner's
             * own previous status.
             */
            if (
              previousArchiveId
            ) {
              updates.status =
                String(
                  previous.preArchiveStatus ??
                    "active"
                );

              updates.sectionArchiveId =
                null;

              updates.preArchiveStatus =
                null;
            }

            transaction.update(
              learnerReference,
              updates
            );
          }
        );

        navigate(
          `/teacher/learners/${learnerId}`
        );
      } catch (
        saveError
      ) {
        console.error(
          "Could not update learner:",
          saveError
        );

        setError(
          saveError instanceof
          Error
            ? saveError.message
            : "Could not update learner."
        );
      } finally {
        setSaving(
          false
        );
      }
    };

  return (
    <TeacherLayout>

      <div className="teacher-edit-learner-heading">

        <button
          type="button"
          className="teacher-edit-learner-back"
          onClick={() =>
            navigate(
              `/teacher/learners/${learnerId}`
            )
          }
        >
          ← Learner Details
        </button>

        <span className="teacher-edit-learner-eyebrow">
          LEARNER MANAGEMENT
        </span>

        <h2>
          Edit Learner
        </h2>

        <p>
          Update this learner's profile information.
        </p>

      </div>

      {error && (
        <div
          className="teacher-edit-learner-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {placementWarning && (
        <div
          className="teacher-edit-learner-error"
          role="status"
        >
          {placementWarning}
        </div>
      )}

      {loading && (
        <div className="teacher-edit-learner-loading">
          Loading learner...
        </div>
      )}

      {!loading &&
        !error && (
          <section className="teacher-edit-learner-card">

            <div className="teacher-edit-learner-section-title">

              <span>
                PERSONAL INFORMATION
              </span>

              <h3>
                Learner Profile
              </h3>

              {originalPlacementLabel && (
                <p>
                  Current placement: {originalPlacementLabel}
                </p>
              )}

            </div>

            <div className="teacher-edit-learner-grid">

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-first-name">
                  FIRST NAME
                </label>

                <input
                  id="edit-learner-first-name"
                  type="text"
                  value={
                    form.firstName
                  }
                  disabled={
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "firstName",
                      event.target.value
                    )
                  }
                />

                {errors.firstName && (
                  <small>
                    {
                      errors.firstName
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-last-name">
                  LAST NAME
                </label>

                <input
                  id="edit-learner-last-name"
                  type="text"
                  value={
                    form.lastName
                  }
                  disabled={
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "lastName",
                      event.target.value
                    )
                  }
                />

                {errors.lastName && (
                  <small>
                    {
                      errors.lastName
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-suffix">
                  SUFFIX (OPTIONAL)
                </label>

                <input
                  id="edit-learner-suffix"
                  type="text"
                  autoComplete="honorific-suffix"
                  placeholder="e.g. Jr., Sr., II, III"
                  maxLength={20}
                  value={
                    form.suffix
                  }
                  disabled={
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "suffix",
                      event.target.value
                    )
                  }
                />

                {errors.suffix && (
                  <small>
                    {
                      errors.suffix
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-school-year">
                  SCHOOL YEAR
                </label>

                <select
                  id="edit-learner-school-year"
                  style={
                    selectStyle
                  }
                  value={
                    form.schoolYear
                  }
                  disabled={
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleSchoolYearChange(
                      event.target.value
                    )
                  }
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
                        {schoolYear}
                      </option>
                    )
                  )}
                </select>

                {errors.schoolYear && (
                  <small>
                    {
                      errors.schoolYear
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-grade">
                  GRADE
                </label>

                <select
                  id="edit-learner-grade"
                  style={
                    selectStyle
                  }
                  value={
                    form.grade
                  }
                  disabled={
                    saving ||
                    !form.schoolYear
                  }
                  onChange={(
                    event
                  ) =>
                    handleGradeChange(
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    Select grade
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

                {errors.grade && (
                  <small>
                    {
                      errors.grade
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-section">
                  SECTION
                </label>

                <select
                  id="edit-learner-section"
                  style={
                    selectStyle
                  }
                  value={
                    selectedSection
                      ? form.sectionIdentity
                      : ""
                  }
                  disabled={
                    saving ||
                    !form.grade
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "sectionIdentity",
                      event.target.value
                    )
                  }
                >
                  <option value="">
                    Select section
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
                        {section.name}
                      </option>
                    )
                  )}
                </select>

                {errors.section && (
                  <small>
                    {
                      errors.section
                    }
                  </small>
                )}

              </div>

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-age">
                  AGE
                </label>

                <input
                  id="edit-learner-age"
                  type="number"
                  min="3"
                  max="25"
                  value={
                    form.age
                  }
                  disabled={
                    saving
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "age",
                      event.target.value
                    )
                  }
                />

                {errors.age && (
                  <small>
                    {
                      errors.age
                    }
                  </small>
                )}

              </div>

            </div>

            {selectedSection && (
              <p
                style={{
                  margin:
                    "16px 0 0",

                  color:
                    "#71838b",

                  fontSize:
                    "11px",
                }}
              >
                New placement: {selectedSection.schoolYear} · Grade {selectedSection.grade} · {selectedSection.name}
              </p>
            )}

            <div className="teacher-edit-learner-actions">

              <button
                type="button"
                className="teacher-edit-learner-cancel"
                disabled={
                  saving
                }
                onClick={() =>
                  navigate(
                    `/teacher/learners/${learnerId}`
                  )
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="teacher-edit-learner-save"
                disabled={
                  saving ||
                  !selectedSection
                }
                onClick={() => {
                  void handleSave();
                }}
              >
                {saving
                  ? "Saving..."
                  : "Save Changes"}
              </button>

            </div>

          </section>
        )}

      {archiveMoveConfirmOpen &&
        selectedSection && (
          <div
            className="teacher-edit-learner-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (
                event.target ===
                event.currentTarget
              ) {
                setArchiveMoveConfirmOpen(
                  false
                );
              }
            }}
          >
            <div
              className="teacher-edit-learner-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="teacher-edit-learner-restore-title"
              aria-describedby="teacher-edit-learner-restore-description"
            >
              <div className="teacher-edit-learner-modal-icon">
                !
              </div>

              <div className="teacher-edit-learner-modal-copy">
                <span>
                  ARCHIVED LEARNER
                </span>

                <h3 id="teacher-edit-learner-restore-title">
                  Restore and move this learner?
                </h3>

                <p id="teacher-edit-learner-restore-description">
                  This learner is currently archived. Saving will move them to {selectedSection.schoolYear} · Grade {selectedSection.grade} · {selectedSection.name} and restore their previous active or inactive status.
                </p>
              </div>

              <div className="teacher-edit-learner-modal-actions">
                <button
                  type="button"
                  className="teacher-edit-learner-modal-cancel"
                  onClick={() =>
                    setArchiveMoveConfirmOpen(
                      false
                    )
                  }
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="teacher-edit-learner-modal-confirm"
                  onClick={() => {
                    setArchiveMoveConfirmOpen(
                      false
                    );

                    void handleSave(
                      true
                    );
                  }}
                >
                  Restore & Move
                </button>
              </div>
            </div>
          </div>
        )}

    </TeacherLayout>
  );
}

export default TeacherEditLearnerPage;