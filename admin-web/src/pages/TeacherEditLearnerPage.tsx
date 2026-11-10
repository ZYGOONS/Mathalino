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
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";

import {
  auth,
  db,
} from "../firebase/firebase";

import TeacherLayout from "../components/TeacherLayout";

import {
  ensureSectionsFromExistingLearners,
  normalizeGrade,
  subscribeTeacherSections,
  type SupportedGrade,
  type TeacherSection,
} from "../services/teacherSections";

import "./TeacherEditLearnerPage.css";

interface LearnerForm {
  firstName: string;
  lastName: string;

  grade:
    | SupportedGrade
    | "";

  section: string;

  age: string;
}

interface FormErrors {
  firstName?: string;
  lastName?: string;
  grade?: string;
  section?: string;
  age?: string;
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
    form,
    setForm,
  ] =
    useState<LearnerForm>({
      firstName: "",
      lastName: "",
      grade: "",
      section: "",
      age: "",
    });

  const [
    sections,
    setSections,
  ] =
    useState<
      TeacherSection[]
    >([]);

  const [
    sectionsLoading,
    setSectionsLoading,
  ] =
    useState(true);

  const [
    errors,
    setErrors,
  ] =
    useState<FormErrors>({});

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

  /*
   * =========================
   * FILTERED SECTIONS
   * =========================
   */

  const filteredSections =
    useMemo(
      () => {
        if (
          !form.grade
        ) {
          return [];
        }

        return sections.filter(
          (
            section
          ) =>
            section.grade ===
            form.grade
        );
      },
      [
        sections,
        form.grade,
      ]
    );

  /*
   * =========================
   * LOAD LEARNER + SECTIONS
   * =========================
   */

  useEffect(() => {
    if (!learnerId) {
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

    const loadLearner =
      async (
        teacherId: string
      ) => {
        try {
          setLoading(
            true
          );

          setError(
            ""
          );

          /*
           * Create section metadata
           * for existing learner
           * sections if needed.
           *
           * Existing learner records
           * are not changed.
           */
          await ensureSectionsFromExistingLearners(
            teacherId
          );

          if (!active) {
            return;
          }

          unsubscribeSections =
            subscribeTeacherSections(
              teacherId,

              (
                nextSections
              ) => {
                if (!active) {
                  return;
                }

                setSections(
                  nextSections
                );

                setSectionsLoading(
                  false
                );
              },

              () => {
                if (!active) {
                  return;
                }

                setSectionsLoading(
                  false
                );

                setError(
                  "Could not load your sections."
                );
              }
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
            teacherId
          ) {
            throw new Error(
              "This learner does not belong to your account."
            );
          }

          if (!active) {
            return;
          }

          const normalizedGrade =
            normalizeGrade(
              data.grade
            );

          setForm({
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
              normalizedGrade ??
              "",

            section:
              String(
                data.section ??
                  ""
              ),

            age:
              String(
                data.age ??
                  ""
              ),
          });
        } catch (
          loadError
        ) {
          console.error(
            "Could not load learner:",
            loadError
          );

          if (active) {
            setError(
              loadError instanceof
              Error
                ? loadError.message
                : "Could not load learner."
            );

            setSectionsLoading(
              false
            );
          }
        } finally {
          if (active) {
            setLoading(
              false
            );
          }
        }
      };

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

          void loadLearner(
            user.uid
          );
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
   * INPUT
   * =========================
   */

  const handleChange = (
    field:
      keyof LearnerForm,
    value: string
  ) => {
    if (
      field ===
      "grade"
    ) {
      setForm(
        (
          current
        ) => ({
          ...current,

          grade:
            value as
              | SupportedGrade
              | "",

          /*
           * Changing grade clears
           * the previous section.
           */
          section:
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

      return;
    }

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

      const section =
        form.section.trim();

      const age =
        Number(
          form.age
        );

      if (!firstName) {
        nextErrors.firstName =
          "First name is required.";
      }

      if (!lastName) {
        nextErrors.lastName =
          "Last name is required.";
      }

      if (
        form.grade !==
          "1" &&
        form.grade !==
          "2"
      ) {
        nextErrors.grade =
          "Select Grade 1 or Grade 2.";
      }

      if (!section) {
        nextErrors.section =
          "Select a section.";
      }

      if (
        form.grade &&
        section
      ) {
        const validSection =
          filteredSections.some(
            (
              availableSection
            ) =>
              availableSection.name ===
              section
          );

        if (
          !validSection
        ) {
          nextErrors.section =
            "Select a valid section for this grade.";
        }
      }

      if (
        !Number.isInteger(
          age
        ) ||
        age < 3 ||
        age > 25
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
   * SAVE CHANGES
   * =========================
   */

  const handleSave =
    async () => {
      if (
        !learnerId ||
        !validate()
      ) {
        return;
      }

      const user =
        auth.currentUser;

      if (!user) {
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

        const learnerReference =
          doc(
            db,
            "learners",
            learnerId
          );

        /*
         * Re-read ownership before
         * updating.
         */
        const currentLearner =
          await getDoc(
            learnerReference
          );

        if (
          !currentLearner.exists()
        ) {
          throw new Error(
            "Learner was not found."
          );
        }

        if (
          currentLearner.data()
            .teacherId !==
          user.uid
        ) {
          throw new Error(
            "This learner does not belong to your account."
          );
        }

        /*
         * Verify the selected section
         * still belongs to the selected
         * grade before saving.
         */
        const selectedSection =
          filteredSections.find(
            (
              section
            ) =>
              section.name ===
              form.section
          );

        if (
          !selectedSection ||
          selectedSection.teacherId !==
            user.uid ||
          selectedSection.grade !==
            form.grade
        ) {
          throw new Error(
            "The selected section is no longer available."
          );
        }

        await updateDoc(
          learnerReference,
          {
            firstName:
              form.firstName.trim(),

            lastName:
              form.lastName.trim(),

            grade:
              form.grade,

            section:
              form.section.trim(),

            age:
              Number(
                form.age
              ),

            updatedAt:
              serverTimestamp(),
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

              <p>
                Update the learner's classroom information.
              </p>

            </div>

            <div className="teacher-edit-learner-grid">

              {/* FIRST NAME */}

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-first-name">
                  FIRST NAME
                </label>

                <input
                  id="edit-learner-first-name"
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

              {/* LAST NAME */}

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-last-name">
                  LAST NAME
                </label>

                <input
                  id="edit-learner-last-name"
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

              {/* GRADE */}

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-grade">
                  GRADE
                </label>

                <select
                  id="edit-learner-grade"
                  value={
                    form.grade
                  }
                  disabled={
                    saving ||
                    sectionsLoading
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "grade",
                      event.target.value
                    )
                  }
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

                {errors.grade ? (
                  <small className="error">
                    {
                      errors.grade
                    }
                  </small>
                ) : (
                  <small>
                    Grade 1 and Grade 2 only.
                  </small>
                )}

              </div>

              {/* SECTION */}

              <div className="teacher-edit-learner-field">

                <label htmlFor="edit-learner-section">
                  SECTION
                </label>

                <select
                  id="edit-learner-section"
                  value={
                    form.section
                  }
                  disabled={
                    saving ||
                    sectionsLoading ||
                    !form.grade ||
                    filteredSections.length ===
                      0
                  }
                  onChange={(
                    event
                  ) =>
                    handleChange(
                      "section",
                      event.target.value
                    )
                  }
                >

                  <option value="">
                    {sectionsLoading
                      ? "Loading sections..."
                      : !form.grade
                        ? "Select grade first"
                        : filteredSections.length ===
                            0
                          ? "No sections available"
                          : "Select section"}
                  </option>

                  {filteredSections.map(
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

                {errors.section ? (
                  <small className="error">
                    {
                      errors.section
                    }
                  </small>
                ) : (
                  <small>
                    {form.grade &&
                    filteredSections.length ===
                      0 &&
                    !sectionsLoading
                      ? "No sections are available for this grade."
                      : "Sections are filtered by grade."}
                  </small>
                )}

                {form.grade &&
                  filteredSections.length ===
                    0 &&
                  !sectionsLoading && (
                    <button
                      type="button"
                      className="teacher-edit-learner-manage-sections"
                      onClick={() =>
                        navigate(
                          "/teacher/sections"
                        )
                      }
                    >
                      Manage Sections
                    </button>
                  )}

              </div>

              {/* AGE */}

              <div className="teacher-edit-learner-field full">

                <label htmlFor="edit-learner-age">
                  AGE
                </label>

                <input
                  id="edit-learner-age"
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
                  sectionsLoading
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

    </TeacherLayout>
  );
}

export default TeacherEditLearnerPage;