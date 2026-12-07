import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  type DocumentData,
} from "firebase/firestore";

import {
  db,
} from "../firebase/firebase";

export const TEACHER_PROOF_MAX_BYTES =
  5_242_880;

export const TEACHER_DOCUMENT_TYPES = [
  "Teacher ID",
  "Employment certificate",
] as const;

export type TeacherDocumentType =
  (typeof TEACHER_DOCUMENT_TYPES)[number];

export type TeacherApplicationStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "";

export interface TeacherProofAsset {
  assetId: string;
  publicId: string;
  resourceType: string;
  deliveryType: string;
  format: string;
  bytes: number;
  version: number;
  cloudName: string;
}

export interface TeacherApplication {
  teacherId: string;
  schoolName: string;
  documentType: string;
  assetId: string;
  publicId: string;
  resourceType: string;
  deliveryType: string;
  format: string;
  bytes: number;
  version: number;
  cloudName: string;
  status: TeacherApplicationStatus;
  submittedAt: unknown;
  submissionNumber: number;
  reviewedAt: unknown;
  reviewedBy: string | null;
  rejectionReason: string;
}

const CLOUD_NAME =
  "dvbumydsb";

const UPLOAD_PRESET =
  "mathalino_teacher_proof";

const CLOUDINARY_UPLOAD_ENDPOINT =
  `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`;

function storedDocumentType(
  value: TeacherDocumentType
): string {
  return value === "Teacher ID"
    ? "teacher_id"
    : "employment_certificate";
}

function displayDocumentType(
  value: unknown
): string {
  const normalized =
    String(value ?? "").trim();

  if (normalized === "teacher_id") {
    return "Teacher ID";
  }

  if (
    normalized ===
    "employment_certificate"
  ) {
    return "Employment certificate";
  }

  return normalized;
}

function normalizeStatus(
  value: unknown
): TeacherApplicationStatus {
  const status = String(
    value ?? ""
  )
    .trim()
    .toLowerCase();

  if (
    status === "pending" ||
    status === "approved" ||
    status === "rejected"
  ) {
    return status;
  }

  return "";
}

function applicationFromData(
  data: DocumentData
): TeacherApplication {
  return {
    teacherId:
      String(data.teacherId ?? ""),
    schoolName:
      String(data.schoolName ?? ""),
    documentType:
      displayDocumentType(
        data.documentType
      ),
    assetId:
      String(data.assetId ?? ""),
    publicId:
      String(data.publicId ?? ""),
    resourceType:
      String(data.resourceType ?? ""),
    deliveryType:
      String(data.deliveryType ?? ""),
    format:
      String(data.format ?? ""),
    bytes:
      Number(data.bytes ?? 0),
    version:
      Number(data.version ?? 0),
    cloudName:
      String(data.cloudName ?? ""),
    status:
      normalizeStatus(data.status),
    submittedAt:
      data.submittedAt ?? null,
    submissionNumber:
      Number(data.submissionNumber ?? 0),
    reviewedAt:
      data.reviewedAt ?? null,
    reviewedBy:
      typeof data.reviewedBy === "string"
        ? data.reviewedBy
        : null,
    rejectionReason:
      String(data.rejectionReason ?? ""),
  };
}

async function readHeader(
  file: File,
  byteCount: number
): Promise<number[]> {
  const bytes =
    new Uint8Array(
      await file
        .slice(0, byteCount)
        .arrayBuffer()
    );

  return Array.from(bytes);
}

function startsWithBytes(
  bytes: number[],
  signature: number[]
): boolean {
  return signature.every(
    (value, index) =>
      bytes[index] === value
  );
}

export async function validateTeacherProofFile(
  file: File
): Promise<string | null> {
  if (
    file.size <= 0
  ) {
    return "Choose a non-empty proof document.";
  }

  if (
    file.size >
    TEACHER_PROOF_MAX_BYTES
  ) {
    return "Proof document must be 5 MB or smaller.";
  }

  const header =
    await readHeader(file, 8);

  const isJpeg =
    startsWithBytes(
      header,
      [0xff, 0xd8, 0xff]
    );

  const isPng =
    startsWithBytes(
      header,
      [
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
      ]
    );

  const isPdf =
    startsWithBytes(
      header,
      [0x25, 0x50, 0x44, 0x46, 0x2d]
    );

  if (
    !isJpeg &&
    !isPng &&
    !isPdf
  ) {
    return "Use a JPG, JPEG, PNG, or PDF proof document.";
  }

  return null;
}

export async function uploadTeacherProof(
  file: File
): Promise<TeacherProofAsset> {
  const validationError =
    await validateTeacherProofFile(
      file
    );

  if (validationError) {
    throw new Error(
      validationError
    );
  }

  const formData =
    new FormData();

  formData.append(
    "file",
    file
  );

  formData.append(
    "upload_preset",
    UPLOAD_PRESET
  );

  formData.append(
    "filename_override",
    "teacher-proof"
  );

  const response =
    await fetch(
      CLOUDINARY_UPLOAD_ENDPOINT,
      {
        method: "POST",
        body: formData,
      }
    );

  let data: Record<string, unknown> = {};

  try {
    data =
      (await response.json()) as Record<
        string,
        unknown
      >;
  } catch {
    // The status code below remains authoritative.
  }

  if (!response.ok) {
    const cloudinaryMessage =
      data.error &&
      typeof data.error === "object" &&
      "message" in data.error
        ? String(
            (
              data.error as {
                message?: unknown;
              }
            ).message ?? ""
          )
        : "";

    throw new Error(
      cloudinaryMessage ||
        "Unable to upload the proof document."
    );
  }

  const asset: TeacherProofAsset = {
    assetId:
      String(data.asset_id ?? ""),
    publicId:
      String(data.public_id ?? ""),
    resourceType:
      String(data.resource_type ?? ""),
    deliveryType:
      String(data.type ?? ""),
    format:
      String(data.format ?? ""),
    bytes:
      Number(data.bytes ?? 0),
    version:
      Number(data.version ?? 0),
    cloudName:
      CLOUD_NAME,
  };

  if (
    !asset.assetId ||
    !asset.publicId ||
    !asset.resourceType ||
    !asset.deliveryType ||
    !asset.format ||
    !Number.isFinite(asset.bytes) ||
    asset.bytes <= 0 ||
    asset.bytes > TEACHER_PROOF_MAX_BYTES ||
    !Number.isFinite(asset.version) ||
    !asset.cloudName
  ) {
    throw new Error(
      "The uploaded proof response was incomplete. Please retry."
    );
  }

  if (
    asset.cloudName !== CLOUD_NAME ||
    asset.deliveryType !== "authenticated"
  ) {
    throw new Error(
      "The proof upload did not use the required protected delivery settings."
    );
  }

  return asset;
}

export async function getTeacherApplication(
  teacherId: string
): Promise<TeacherApplication | null> {
  const snapshot =
    await getDoc(
      doc(
        db,
        "teacherApplications",
        teacherId
      )
    );

  return snapshot.exists()
    ? applicationFromData(
        snapshot.data()
      )
    : null;
}

export async function createInitialTeacherApplication(
  teacherId: string,
  schoolName: string,
  documentType: TeacherDocumentType,
  asset: TeacherProofAsset
): Promise<void> {
  await runTransaction(
    db,
    async (transaction) => {
      const applicationReference =
        doc(
          db,
          "teacherApplications",
          teacherId
        );

      const existing =
        await transaction.get(
          applicationReference
        );

      if (existing.exists()) {
        throw new Error(
          "APPLICATION_ALREADY_EXISTS"
        );
      }

      transaction.set(
        applicationReference,
        {
          teacherId,
          schoolName,
          documentType:
            storedDocumentType(
              documentType
            ),
          ...asset,
          status: "pending",
          submittedAt:
            serverTimestamp(),
          submissionNumber: 1,
          reviewedAt: null,
          reviewedBy: null,
          rejectionReason: "",
        }
      );
    }
  );
}

export async function replaceRejectedTeacherProof(
  teacherId: string,
  documentType: TeacherDocumentType,
  asset: TeacherProofAsset
): Promise<void> {
  await runTransaction(
    db,
    async (transaction) => {
      const applicationReference =
        doc(
          db,
          "teacherApplications",
          teacherId
        );

      const existing =
        await transaction.get(
          applicationReference
        );

      if (!existing.exists()) {
        throw new Error(
          "APPLICATION_NOT_FOUND"
        );
      }

      const current =
        applicationFromData(
          existing.data()
        );

      if (
        current.teacherId !== teacherId ||
        current.status !== "rejected"
      ) {
        throw new Error(
          "APPLICATION_NOT_REJECTED"
        );
      }

      transaction.set(
        applicationReference,
        {
          teacherId,
          schoolName:
            current.schoolName,
          documentType:
            storedDocumentType(
              documentType
            ),
          ...asset,
          status: "pending",
          submittedAt:
            serverTimestamp(),
          submissionNumber:
            Math.max(
              1,
              current.submissionNumber
            ) + 1,
          reviewedAt: null,
          reviewedBy: null,
          rejectionReason: "",
        }
      );
    }
  );
}
