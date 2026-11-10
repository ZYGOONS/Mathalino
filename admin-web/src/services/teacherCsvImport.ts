import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";

import {
  db,
} from "../firebase/firebase";

import {
  cleanSectionName,
  normalizeGrade,
  normalizeSectionName,
  type SupportedGrade,
} from "./teacherSections";

export interface CsvPreviewRow {
  rowNumber: number;

  firstName: string;
  lastName: string;

  grade:
    | SupportedGrade
    | "";

  section: string;

  age: string;

  signature: string;

  errors: string[];

  duplicateReason:
    | string
    | null;

  selected: boolean;
}

export interface CsvImportResult {
  imported: number;
  skipped: number;
  failed: number;

  failedRows: number[];
}

interface ExistingLearner {
  firstName: string;
  lastName: string;
  grade: unknown;
  section: string;
  age: unknown;
}

interface RequiredColumnIndexes {
  firstName: number;
  lastName: number;
  grade: number;
  section: number;
  age: number;
}

function cleanText(
  value: string
): string {
  return value
    .trim()
    .replace(
      /\s+/g,
      " "
    );
}

function normalizeText(
  value: string
): string {
  return cleanText(
    value
  ).toLocaleLowerCase();
}

function normalizeHeader(
  value: string
): string {
  return value
    .replace(
      /^\uFEFF/,
      ""
    )
    .trim()
    .toLowerCase()
    .replace(
      /[^a-z0-9]/g,
      ""
    );
}

function buildSignature(
  firstName: string,
  lastName: string,
  grade: string,
  section: string,
  age: string
): string {
  return [
    normalizeText(
      firstName
    ),

    normalizeText(
      lastName
    ),

    grade.trim(),

    normalizeSectionName(
      section
    ),

    age.trim(),
  ].join(
    "::"
  );
}

function existingLearnerSignature(
  learner:
    ExistingLearner
): string | null {
  const grade =
    normalizeGrade(
      learner.grade
    );

  const firstName =
    cleanText(
      learner.firstName
    );

  const lastName =
    cleanText(
      learner.lastName
    );

  const section =
    cleanSectionName(
      learner.section
    );

  const age =
    Number(
      learner.age
    );

  if (
    !grade ||
    !firstName ||
    !lastName ||
    !section ||
    !Number.isInteger(
      age
    )
  ) {
    return null;
  }

  return buildSignature(
    firstName,
    lastName,
    grade,
    section,
    String(
      age
    )
  );
}

/*
 * Basic RFC-style CSV parser.
 *
 * Supports:
 * - commas
 * - quoted values
 * - escaped quotes
 * - CRLF / LF
 * - newlines inside quoted values
 */
function parseCsvRecords(
  text: string
): string[][] {
  const records:
    string[][] = [];

  let currentRecord:
    string[] = [];

  let currentValue =
    "";

  let quoted =
    false;

  for (
    let index = 0;
    index <
    text.length;
    index += 1
  ) {
    const character =
      text[index];

    if (
      quoted
    ) {
      if (
        character ===
        "\""
      ) {
        const nextCharacter =
          text[
            index +
              1
          ];

        if (
          nextCharacter ===
          "\""
        ) {
          currentValue +=
            "\"";

          index +=
            1;
        } else {
          quoted =
            false;
        }
      } else {
        currentValue +=
          character;
      }

      continue;
    }

    if (
      character ===
      "\""
    ) {
      quoted =
        true;

      continue;
    }

    if (
      character ===
      ","
    ) {
      currentRecord.push(
        currentValue
      );

      currentValue =
        "";

      continue;
    }

    if (
      character ===
      "\n"
    ) {
      currentRecord.push(
        currentValue
      );

      records.push(
        currentRecord
      );

      currentRecord =
        [];

      currentValue =
        "";

      continue;
    }

    if (
      character ===
      "\r"
    ) {
      if (
        text[
          index +
            1
        ] ===
        "\n"
      ) {
        continue;
      }

      currentRecord.push(
        currentValue
      );

      records.push(
        currentRecord
      );

      currentRecord =
        [];

      currentValue =
        "";

      continue;
    }

    currentValue +=
      character;
  }

  if (
    currentValue.length >
      0 ||
    currentRecord.length >
      0
  ) {
    currentRecord.push(
      currentValue
    );

    records.push(
      currentRecord
    );
  }

  return records.filter(
    (
      record
    ) =>
      record.some(
        (
          value
        ) =>
          value.trim()
            .length >
          0
      )
  );
}

function findRequiredColumns(
  header:
    string[]
): RequiredColumnIndexes {
  const normalizedHeaders =
    header.map(
      normalizeHeader
    );

  const aliases = {
    firstName: [
      "firstname",
      "first",
      "givenname",
    ],

    lastName: [
      "lastname",
      "last",
      "surname",
      "familyname",
    ],

    grade: [
      "grade",
      "gradelevel",
      "level",
    ],

    section: [
      "section",
      "classname",
      "classsection",
    ],

    age: [
      "age",
      "learnerage",
    ],
  };

  const findColumn = (
    values:
      string[]
  ) =>
    normalizedHeaders.findIndex(
      (
        headerName
      ) =>
        values.includes(
          headerName
        )
    );

  const indexes:
    RequiredColumnIndexes = {
    firstName:
      findColumn(
        aliases.firstName
      ),

    lastName:
      findColumn(
        aliases.lastName
      ),

    grade:
      findColumn(
        aliases.grade
      ),

    section:
      findColumn(
        aliases.section
      ),

    age:
      findColumn(
        aliases.age
      ),
  };

  const missing:
    string[] = [];

  if (
    indexes.firstName ===
    -1
  ) {
    missing.push(
      "First Name"
    );
  }

  if (
    indexes.lastName ===
    -1
  ) {
    missing.push(
      "Last Name"
    );
  }

  if (
    indexes.grade ===
    -1
  ) {
    missing.push(
      "Grade"
    );
  }

  if (
    indexes.section ===
    -1
  ) {
    missing.push(
      "Section"
    );
  }

  if (
    indexes.age ===
    -1
  ) {
    missing.push(
      "Age"
    );
  }

  if (
    missing.length >
    0
  ) {
    throw new Error(
      `Missing required CSV column${
        missing.length ===
        1
          ? ""
          : "s"
      }: ${missing.join(
        ", "
      )}.`
    );
  }

  return indexes;
}

async function loadExistingSignatures(
  teacherId: string
): Promise<
  Set<string>
> {
  const snapshot =
    await getDocs(
      query(
        collection(
          db,
          "learners"
        ),

        where(
          "teacherId",
          "==",
          teacherId
        )
      )
    );

  const signatures =
    new Set<string>();

  snapshot.docs.forEach(
    (
      learnerDocument
    ) => {
      const data =
        learnerDocument.data();

      const signature =
        existingLearnerSignature({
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
            data.grade,

          section:
            String(
              data.section ??
                ""
            ),

          age:
            data.age,
        });

      if (
        signature
      ) {
        signatures.add(
          signature
        );
      }
    }
  );

  return signatures;
}

export async function parseLearnerCsv(
  teacherId: string,
  text: string
): Promise<
  CsvPreviewRow[]
> {
  const records =
    parseCsvRecords(
      text
    );

  if (
    records.length ===
    0
  ) {
    throw new Error(
      "The CSV file is empty."
    );
  }

  if (
    records.length ===
    1
  ) {
    throw new Error(
      "The CSV contains headers but no learner rows."
    );
  }

  const header =
    records[0];

  const indexes =
    findRequiredColumns(
      header
    );

  const dataRows =
    records.slice(
      1
    );

  if (
    dataRows.length >
    200
  ) {
    throw new Error(
      "You can import a maximum of 200 learners at a time."
    );
  }

  const existingSignatures =
    await loadExistingSignatures(
      teacherId
    );

  const seenInFile =
    new Set<string>();

  const previewRows:
    CsvPreviewRow[] =
    [];

  dataRows.forEach(
    (
      record,
      index
    ) => {
      const rowNumber =
        index +
        2;

      const firstName =
        cleanText(
          record[
            indexes.firstName
          ] ??
            ""
        );

      const lastName =
        cleanText(
          record[
            indexes.lastName
          ] ??
            ""
        );

      const rawGrade =
        record[
          indexes.grade
        ] ??
        "";

      const section =
        cleanSectionName(
          record[
            indexes.section
          ] ??
            ""
        );

      const ageText =
        cleanText(
          record[
            indexes.age
          ] ??
            ""
        );

      const grade =
        normalizeGrade(
          rawGrade
        );

      const errors:
        string[] = [];

      if (
        !firstName
      ) {
        errors.push(
          "First name is required."
        );
      }

      if (
        !lastName
      ) {
        errors.push(
          "Last name is required."
        );
      }

      if (
        !grade
      ) {
        errors.push(
          "Grade must be Grade 1 or Grade 2."
        );
      }

      if (
        !section
      ) {
        errors.push(
          "Section is required."
        );
      }

      const age =
        Number(
          ageText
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
        errors.push(
          "Age must be a whole number from 3 to 25."
        );
      }

      const signature =
        grade &&
        firstName &&
        lastName &&
        section &&
        Number.isInteger(
          age
        )
          ? buildSignature(
              firstName,
              lastName,
              grade,
              section,
              String(
                age
              )
            )
          : "";

      let duplicateReason:
        | string
        | null =
        null;

      if (
        signature
      ) {
        if (
          existingSignatures.has(
            signature
          )
        ) {
          duplicateReason =
            "Possible duplicate of an existing learner.";
        } else if (
          seenInFile.has(
            signature
          )
        ) {
          duplicateReason =
            "Duplicate row in this CSV.";
        }

        seenInFile.add(
          signature
        );
      }

      const selectable =
        errors.length ===
          0 &&
        !duplicateReason;

      previewRows.push({
        rowNumber,

        firstName,
        lastName,

        grade:
          grade ??
          "",

        section,

        age:
          ageText,

        signature,

        errors,

        duplicateReason,

        selected:
          selectable,
      });
    }
  );

  return previewRows;
}

async function sha256Hex(
  value: string
): Promise<string> {
  const bytes =
    new TextEncoder()
      .encode(
        value
      );

  const hash =
    await window.crypto.subtle.digest(
      "SHA-256",
      bytes
    );

  return Array.from(
    new Uint8Array(
      hash
    )
  )
    .map(
      (
        byte
      ) =>
        byte
          .toString(
            16
          )
          .padStart(
            2,
            "0"
          )
    )
    .join("");
}

export function uniqueMissingSections(
  rows:
    CsvPreviewRow[],
  existingSections:
    {
      grade:
        SupportedGrade;

      name:
        string;
    }[]
): {
  grade:
    SupportedGrade;

  name:
    string;
}[] {
  const existing =
    new Set(
      existingSections.map(
        (
          section
        ) =>
          `${section.grade}::${normalizeSectionName(
            section.name
          )}`
      )
    );

  const missing =
    new Map<
      string,
      {
        grade:
          SupportedGrade;

        name:
          string;
      }
    >();

  rows
    .filter(
      (
        row
      ) =>
        row.selected &&
        row.grade
    )
    .forEach(
      (
        row
      ) => {
        if (
          !row.grade
        ) {
          return;
        }

        const key =
          `${row.grade}::${normalizeSectionName(
            row.section
          )}`;

        if (
          !existing.has(
            key
          ) &&
          !missing.has(
            key
          )
        ) {
          missing.set(
            key,
            {
              grade:
                row.grade,

              name:
                row.section,
            }
          );
        }
      }
    );

  return Array.from(
    missing.values()
  );
}

export async function importSelectedLearners(
  teacherId: string,
  rows:
    CsvPreviewRow[]
): Promise<CsvImportResult> {
  const selectedRows =
    rows.filter(
      (
        row
      ) =>
        row.selected &&
        row.errors.length ===
          0 &&
        !row.duplicateReason &&
        row.grade
    );

  const result:
    CsvImportResult = {
    imported:
      0,

    skipped:
      rows.length -
      selectedRows.length,

    failed:
      0,

    failedRows:
      [],
  };

  if (
    selectedRows.length ===
    0
  ) {
    return result;
  }

  const batch =
    writeBatch(
      db
    );

  let pendingWrites =
    0;

  for (
    const row of
    selectedRows
  ) {
    try {
      if (
        !row.grade
      ) {
        result.skipped +=
          1;

        continue;
      }

      const importKey =
        await sha256Hex(
          `${teacherId}::${row.signature}`
        );

      const learnerReference =
        doc(
          db,
          "learners",
          `csv_${importKey}`
        );

      /*
       * Retry protection.
       *
       * If this exact imported learner
       * already exists, do not overwrite
       * any work that may have happened
       * after the original import.
       */
      const existing =
        await getDoc(
          learnerReference
        );

      if (
        existing.exists()
      ) {
        result.skipped +=
          1;

        continue;
      }

      batch.set(
        learnerReference,
        {
          teacherId,

          firstName:
            row.firstName,

          lastName:
            row.lastName,

          grade:
            row.grade,

          section:
            row.section,

          age:
            Number(
              row.age
            ),

          status:
            "active",

          rfidUid:
            null,

          guardianIds:
            [],

          importKey,

          importSource:
            "csv",

          createdAt:
            serverTimestamp(),

          updatedAt:
            serverTimestamp(),
        }
      );

      pendingWrites +=
        1;
    } catch (
      rowError
    ) {
      console.error(
        `Could not prepare CSV row ${row.rowNumber}:`,
        rowError
      );

      result.failed +=
        1;

      result.failedRows.push(
        row.rowNumber
      );
    }
  }

  if (
    pendingWrites ===
    0
  ) {
    return result;
  }

  try {
    await batch.commit();

    result.imported =
      pendingWrites;
  } catch (
    importError
  ) {
    console.error(
      "CSV learner import failed:",
      importError
    );

    result.failed +=
      pendingWrites;

    result.failedRows.push(
      ...selectedRows
        .map(
          (
            row
          ) =>
            row.rowNumber
        )
        .filter(
          (
            rowNumber
          ) =>
            !result.failedRows.includes(
              rowNumber
            )
        )
    );
  }

  return result;
}