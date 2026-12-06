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

import "./TeacherCreateLearnerPage.css";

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

  padding: "0 12px",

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

function TeacherCreateLearnerPage() {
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
    sectionsReady,
    setSectionsReady,
  ] =
    useState(false);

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
    errors,
    setErrors,
  ] =
    useState<FormErrors>(
      {}
    );

  const [
    loadingAuth,
    setLoadingAuth,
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

  /*
   * =========================
   * AUTH + SECTIONS
   * =========================
   */

  useEffect(() => {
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

                setSectionsReady(
                  true
                );

                setLoadingAuth(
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
                  "Could not load your registered sections."
                );

                setSectionsReady(
                  false
                );

                setLoadingAuth(
                  false
                );
              }
            );
        }
      );

    return () => {
      unsubscribeAuth();

      unsubscribeSections?.();
    };
  }, [
    navigate,
  ]);

  /*
   * =========================
   * SECTION OPTIONS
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

      const firstName =
        form.firstName.trim();

      const lastName =
        form.lastName.trim();

      const suffix =
        form.suffix.trim();

      const age =
        Number(
          form.age
        );

      if (
        !firstName
      ) {
        nextErrors.firstName =
          "First name is required.";
      }

      if (
        !lastName
      ) {
        nextErrors.lastName =
          "Last name is required.";
      }

      if (
        !validSuffix(
          suffix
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
          "Choose a registered section.";
      }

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
          "Enter a valid age from 3 to 25.";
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
    async () => {
      if (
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
            collection(
              db,
              "learners"
            )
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

            const registrySnapshot =
              await transaction.get(
                registryReference
              );

            if (
              !registrySnapshot.exists()
            ) {
              throw new Error(
                "Load your sections before creating a learner."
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
                "Section changed. Reopen this page and choose the section again."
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
                "Section placement changed. Reopen this page and choose the section again."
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

            transaction.set(
              learnerReference,
              {
                teacherId,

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

                status:
                  "active",

                rfidUid:
                  null,

                guardianIds:
                  [],

                activeAssignmentId:
                  null,

                activeSessionId:
                  null,

                sectionArchiveId:
                  null,

                preArchiveStatus:
                  null,

                createdAt:
                  serverTimestamp(),

                updatedAt:
                  serverTimestamp(),
              }
            );
          }
        );

        navigate(
          "/teacher/learners"
        );
      } catch (
        saveError
      ) {
        console.error(
          "Could not create learner:",
          saveError
        );

        setError(
          saveError instanceof
          Error
            ? saveError.message
            : "Could not create learner."
        );
      } finally {
        setSaving(
          false
        );
      }
    };

  if (
    loadingAuth
  ) {
    return (
      <TeacherLayout>

        <div className="teacher-create-learner-loading">
          Loading...
        </div>

      </TeacherLayout>
    );
  }

  return (
    <TeacherLayout>

      <div className="teacher-create-learner-heading">

        <button
          type="button"
          className="teacher-create-learner-back"
          onClick={() =>
            navigate(
              "/teacher/learners"
            )
          }
        >
          ← My Learners
        </button>

        <span className="teacher-create-learner-eyebrow">
          LEARNER MANAGEMENT
        </span>

        <h2>
          Create Learner
        </h2>

        <p>
          Add a learner to your
          Mathalino teacher account.
        </p>

      </div>

      {error && (
        <div
          className="teacher-create-learner-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {!sectionsReady ||
      sections.length ===
        0 ? (
        <section className="teacher-create-learner-card">

          <div className="teacher-create-learner-section-heading">

            <span>
              CLASS PLACEMENT
            </span>

            <h3>
              No available sections
            </h3>

            <p>
              Create an active section with a valid school year before adding learners.
            </p>

          </div>

          <div className="teacher-create-learner-actions">

            <button
              type="button"
              className="teacher-create-learner-save"
              onClick={() =>
                navigate(
                  "/teacher/sections"
                )
              }
            >
              Manage Sections
            </button>

          </div>

        </section>
      ) : (
        <section className="teacher-create-learner-card">

          <div className="teacher-create-learner-section-heading">

            <span>
              LEARNER INFORMATION
            </span>

            <h3>
              Learner Profile
            </h3>

            <p>
              Enter the learner's basic classroom information.
            </p>

          </div>

          <div className="teacher-create-learner-grid">

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-first-name">
                FIRST NAME
              </label>

              <input
                id="learner-first-name"
                type="text"
                autoComplete="off"
                placeholder="First name"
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
                <small className="error">
                  {
                    errors.firstName
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-last-name">
                LAST NAME
              </label>

              <input
                id="learner-last-name"
                type="text"
                autoComplete="off"
                placeholder="Last name"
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
                <small className="error">
                  {
                    errors.lastName
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-suffix">
                SUFFIX (OPTIONAL)
              </label>

              <input
                id="learner-suffix"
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
                <small className="error">
                  {
                    errors.suffix
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-school-year">
                SCHOOL YEAR
              </label>

              <select
                id="learner-school-year"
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
                <small className="error">
                  {
                    errors.schoolYear
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-grade">
                GRADE
              </label>

              <select
                id="learner-grade"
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
                <small className="error">
                  {
                    errors.grade
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-section">
                SECTION
              </label>

              <select
                id="learner-section"
                style={
                  selectStyle
                }
                value={
                  form.sectionIdentity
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
                <small className="error">
                  {
                    errors.section
                  }
                </small>
              )}

            </div>

            <div className="teacher-create-learner-field">

              <label htmlFor="learner-age">
                AGE
              </label>

              <input
                id="learner-age"
                type="number"
                min="3"
                max="25"
                placeholder="Age"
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

              {errors.age ? (
                <small className="error">
                  {
                    errors.age
                  }
                </small>
              ) : (
                <small>
                  Valid age: 3–25
                </small>
              )}

            </div>

          </div>

          <div className="teacher-create-learner-initial">

            <span>
              INITIAL LEARNER SETTINGS
            </span>

            <div className="teacher-create-learner-initial-grid">

              <div>

                <small>
                  STATUS
                </small>

                <strong>
                  Active
                </strong>

              </div>

              <div>

                <small>
                  RFID CARD
                </small>

                <strong>
                  Not linked
                </strong>

              </div>

              <div>

                <small>
                  GUARDIAN ACCESS
                </small>

                <strong>
                  None
                </strong>

              </div>

            </div>

            {selectedSection && (
              <p>
                Placement: {selectedSection.schoolYear} · Grade {selectedSection.grade} · {selectedSection.name}
              </p>
            )}

          </div>

          <div className="teacher-create-learner-actions">

            <button
              type="button"
              className="teacher-create-learner-cancel"
              disabled={
                saving
              }
              onClick={() =>
                navigate(
                  "/teacher/learners"
                )
              }
            >
              Cancel
            </button>

            <button
              type="button"
              className="teacher-create-learner-save"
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
                : "Save Learner"}
            </button>

          </div>

        </section>
      )}

    </TeacherLayout>
  );
}

export default TeacherCreateLearnerPage;