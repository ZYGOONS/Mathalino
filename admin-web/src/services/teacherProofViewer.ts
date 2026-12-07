import {
  auth,
} from "../firebase/firebase";

const configuredViewerUrl =
  String(
    import.meta.env
      .VITE_TEACHER_PROOF_VIEWER_URL ??
      ""
  ).trim();

const viewerBaseUrl =
  configuredViewerUrl ||
  (import.meta.env.DEV
    ? "http://localhost:8787"
    : "");

function friendlyViewerError(
  status: number,
  fallback: string
): string {
  if (status === 401) {
    return "Your administrator session expired. Please sign in again.";
  }

  if (status === 403) {
    return "Only Mathalino administrators can view teacher verification documents.";
  }

  if (status === 404) {
    return "The teacher verification document could not be found.";
  }

  return fallback;
}

export async function fetchTeacherProof(
  teacherId: string
): Promise<Blob> {
  const currentUser =
    auth.currentUser;

  if (!currentUser) {
    throw new Error(
      "Sign in as an administrator before viewing the document."
    );
  }

  if (!viewerBaseUrl) {
    throw new Error(
      "Teacher proof viewing is not configured for this website."
    );
  }

  const idToken =
    await currentUser.getIdToken();

  const endpoint =
    new URL(
      "/teacher-proof",
      viewerBaseUrl
    );

  endpoint.searchParams.set(
    "teacherId",
    teacherId
  );

  const response =
    await fetch(
      endpoint.toString(),
      {
        method: "GET",
        headers: {
          Authorization:
            `Bearer ${idToken}`,
          Accept:
            "image/*,application/pdf,application/octet-stream",
        },
        cache: "no-store",
      }
    );

  if (!response.ok) {
    let message =
      "Unable to open the teacher verification document.";

    try {
      const payload =
        (await response.json()) as {
          error?: unknown;
        };

      if (
        typeof payload.error ===
          "string" &&
        payload.error.trim()
      ) {
        message =
          payload.error.trim();
      }
    } catch {
      // Keep the safe fallback message.
    }

    throw new Error(
      friendlyViewerError(
        response.status,
        message
      )
    );
  }

  return await response.blob();
}
