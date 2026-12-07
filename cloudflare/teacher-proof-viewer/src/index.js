const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "https://mathalino-5f329.web.app",
  "https://mathalino-5f329.firebaseapp.com",
];

function jsonResponse(
  body,
  status,
  origin,
  env
) {
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...corsHeaders(origin, env),
        "Cache-Control": "no-store",
      },
    }
  );
}

function allowedOrigins(env) {
  const configured =
    String(
      env.ALLOWED_ORIGINS ?? ""
    )
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);

  return configured.length
    ? configured
    : DEFAULT_ALLOWED_ORIGINS;
}

function corsHeaders(origin, env) {
  const allowed =
    allowedOrigins(env);

  if (
    !origin ||
    !allowed.includes(origin)
  ) {
    return {
      Vary: "Origin",
    };
  }

  return {
    "Access-Control-Allow-Origin":
      origin,
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type",
    "Access-Control-Allow-Methods":
      "GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function decodeBase64Url(value) {
  const normalized =
    value
      .replace(/-/g, "+")
      .replace(/_/g, "/");

  const padded =
    normalized.padEnd(
      Math.ceil(
        normalized.length / 4
      ) * 4,
      "="
    );

  return atob(padded);
}

function tokenUid(token) {
  try {
    const parts = token.split(".");

    if (parts.length !== 3) {
      return "";
    }

    const payload =
      JSON.parse(
        decodeBase64Url(
          parts[1]
        )
      );

    return String(
      payload.sub ??
        payload.user_id ??
        ""
    );
  } catch {
    return "";
  }
}

function firestoreString(
  document,
  fieldName
) {
  return String(
    document?.fields?.[fieldName]
      ?.stringValue ?? ""
  );
}

async function firestoreDocument(
  env,
  idToken,
  collection,
  documentId
) {
  const projectId =
    env.FIREBASE_PROJECT_ID;

  if (!projectId) {
    throw new Error(
      "FIREBASE_PROJECT_ID is not configured."
    );
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/${encodeURIComponent(collection)}` +
    `/${encodeURIComponent(documentId)}`;

  return await fetch(
    url,
    {
      headers: {
        Authorization:
          `Bearer ${idToken}`,
        Accept: "application/json",
      },
    }
  );
}

async function sha1Hex(value) {
  const bytes =
    new TextEncoder().encode(value);

  const digest =
    await crypto.subtle.digest(
      "SHA-1",
      bytes
    );

  return Array.from(
    new Uint8Array(digest)
  )
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}

async function cloudinaryDownload(
  env,
  assetId
) {
  const cloudName =
    String(
      env.CLOUDINARY_CLOUD_NAME ?? ""
    ).trim();

  const apiKey =
    String(
      env.CLOUDINARY_API_KEY ?? ""
    ).trim();

  const apiSecret =
    String(
      env.CLOUDINARY_API_SECRET ?? ""
    ).trim();

  if (
    !cloudName ||
    !apiKey ||
    !apiSecret
  ) {
    throw new Error(
      "Cloudinary credentials are not configured."
    );
  }

  const timestamp =
    Math.floor(Date.now() / 1000);

  const stringToSign =
    `asset_id=${assetId}&timestamp=${timestamp}`;

  const signature =
    await sha1Hex(
      `${stringToSign}${apiSecret}`
    );

  const endpoint =
    new URL(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/asset/download`
    );

  endpoint.searchParams.set(
    "asset_id",
    assetId
  );

  endpoint.searchParams.set(
    "timestamp",
    String(timestamp)
  );

  endpoint.searchParams.set(
    "api_key",
    apiKey
  );

  endpoint.searchParams.set(
    "signature",
    signature
  );

  return await fetch(
    endpoint.toString(),
    {
      method: "GET",
      headers: {
        Accept:
          "image/*,application/pdf,application/octet-stream",
      },
    }
  );
}

export default {
  async fetch(request, env) {
    const origin =
      request.headers.get(
        "Origin"
      ) ?? "";

    if (
      origin &&
      !allowedOrigins(env).includes(
        origin
      )
    ) {
      return jsonResponse(
        {
          error:
            "This website origin is not allowed to use the proof viewer.",
        },
        403,
        origin,
        env
      );
    }

    if (
      request.method === "OPTIONS"
    ) {
      return new Response(null, {
        status: 204,
        headers:
          corsHeaders(
            origin,
            env
          ),
      });
    }

    const url =
      new URL(request.url);

    if (
      request.method !== "GET" ||
      url.pathname !==
        "/teacher-proof"
    ) {
      return jsonResponse(
        { error: "Not found." },
        404,
        origin,
        env
      );
    }

    const authorization =
      request.headers.get(
        "Authorization"
      ) ?? "";

    const tokenMatch =
      authorization.match(
        /^Bearer\s+(.+)$/i
      );

    if (!tokenMatch) {
      return jsonResponse(
        {
          error:
            "Administrator authentication is required.",
        },
        401,
        origin,
        env
      );
    }

    const idToken =
      tokenMatch[1];
    const adminUid =
      tokenUid(idToken);

    if (!adminUid) {
      return jsonResponse(
        {
          error:
            "Administrator authentication is invalid.",
        },
        401,
        origin,
        env
      );
    }

    const teacherId =
      String(
        url.searchParams.get(
          "teacherId"
        ) ?? ""
      ).trim();

    if (!teacherId) {
      return jsonResponse(
        {
          error:
            "Teacher ID was not provided.",
        },
        400,
        origin,
        env
      );
    }

    const adminResponse =
      await firestoreDocument(
        env,
        idToken,
        "users",
        adminUid
      );

    if (!adminResponse.ok) {
      return jsonResponse(
        {
          error:
            "Administrator authentication could not be verified.",
        },
        adminResponse.status === 401
          ? 401
          : 403,
        origin,
        env
      );
    }

    const adminDocument =
      await adminResponse.json();

    if (
      firestoreString(
        adminDocument,
        "role"
      ).toLowerCase() !== "admin"
    ) {
      return jsonResponse(
        {
          error:
            "Only Mathalino administrators can view teacher verification documents.",
        },
        403,
        origin,
        env
      );
    }

    const applicationResponse =
      await firestoreDocument(
        env,
        idToken,
        "teacherApplications",
        teacherId
      );

    if (
      applicationResponse.status ===
      404
    ) {
      return jsonResponse(
        {
          error:
            "Teacher application was not found.",
        },
        404,
        origin,
        env
      );
    }

    if (!applicationResponse.ok) {
      return jsonResponse(
        {
          error:
            "The teacher application could not be read.",
        },
        403,
        origin,
        env
      );
    }

    const applicationDocument =
      await applicationResponse.json();

    const applicationTeacherId =
      firestoreString(
        applicationDocument,
        "teacherId"
      );
    const assetId =
      firestoreString(
        applicationDocument,
        "assetId"
      );

    if (
      applicationTeacherId !==
        teacherId ||
      !assetId
    ) {
      return jsonResponse(
        {
          error:
            "Teacher proof metadata is incomplete.",
        },
        409,
        origin,
        env
      );
    }

    let cloudinaryResponse;

    try {
      cloudinaryResponse =
        await cloudinaryDownload(
          env,
          assetId
        );
    } catch (error) {
      return jsonResponse(
        {
          error:
            error instanceof Error
              ? error.message
              : "Teacher proof delivery is not configured.",
        },
        500,
        origin,
        env
      );
    }

    if (!cloudinaryResponse.ok) {
      const diagnostic =
        await cloudinaryResponse
          .clone()
          .text();

      console.error(
        "Cloudinary download failed:",
        cloudinaryResponse.status,
        diagnostic.slice(0, 1000)
      );

      return jsonResponse(
        {
          error:
            "The protected teacher document could not be retrieved from Cloudinary.",
        },
        cloudinaryResponse.status ===
        404
          ? 404
          : 502,
        origin,
        env
      );
    }

    const headers =
      new Headers();

    headers.set(
      "Content-Type",
      cloudinaryResponse.headers.get(
        "Content-Type"
      ) ??
        "application/octet-stream"
    );
    headers.set(
      "Content-Disposition",
      "inline; filename=teacher-verification-document"
    );
    headers.set(
      "Cache-Control",
      "private, no-store, max-age=0"
    );
    headers.set(
      "X-Content-Type-Options",
      "nosniff"
    );

    for (
      const [name, value] of
        Object.entries(
          corsHeaders(
            origin,
            env
          )
        )
    ) {
      headers.set(name, value);
    }

    return new Response(
      cloudinaryResponse.body,
      {
        status: 200,
        headers,
      }
    );
  },
};
