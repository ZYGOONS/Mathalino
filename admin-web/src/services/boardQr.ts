import jsQR from "jsqr";

export interface BoardQrPayload {
  pairingCode: string;

  boardId:
    | string
    | null;
}

interface BarcodeResult {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect(
    source:
      CanvasImageSource
  ): Promise<
    BarcodeResult[]
  >;
}

interface BarcodeDetectorConstructor {
  new (
    options: {
      formats: string[];
    }
  ): BarcodeDetectorInstance;
}

function normalizePairingCode(
  value: string
): string {
  return value
    .trim()
    .toUpperCase()
    .replace(
      /[^A-Z0-9]/g,
      ""
    );
}

function validPairingCode(
  value: string
): boolean {
  /*
   * Existing and current Mathalino
   * board credentials are hexadecimal.
   *
   * Support 16–64 characters so the
   * physical board QR can be reused.
   */
  return /^[A-F0-9]{16,64}$/.test(
    value
  );
}

function cleanBoardId(
  value: unknown
):
  | string
  | null {
  if (
    typeof value !==
    "string"
  ) {
    return null;
  }

  const boardId =
    value
      .trim()
      .toUpperCase();

  if (
    !boardId
  ) {
    return null;
  }

  if (
    !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
      boardId
    )
  ) {
    return null;
  }

  return boardId;
}

/*
 * =========================
 * MATHALINO PHYSICAL QR
 * =========================
 *
 * Example:
 *
 * MATHALINO:BOARD:1:SAB-01:<PAIRING_CREDENTIAL>
 */

function parseMathalinoPhysicalQr(
  raw: string
):
  | BoardQrPayload
  | null {
  const parts =
    raw
      .trim()
      .split(":")
      .map(
        (
          part
        ) =>
          part.trim()
      );

  if (
    parts.length <
    5
  ) {
    return null;
  }

  if (
    parts[0]
      .toUpperCase() !==
      "MATHALINO" ||
    parts[1]
      .toUpperCase() !==
      "BOARD"
  ) {
    return null;
  }

  const boardId =
    cleanBoardId(
      parts[3]
    );

  const pairingCode =
    normalizePairingCode(
      parts
        .slice(
          4
        )
        .join("")
    );

  if (
    !boardId ||
    !validPairingCode(
      pairingCode
    )
  ) {
    return null;
  }

  return {
    boardId,
    pairingCode,
  };
}

/*
 * =========================
 * JSON QR
 * =========================
 */

function parseJsonPayload(
  raw: string
):
  | BoardQrPayload
  | null {
  try {
    const parsed =
      JSON.parse(
        raw
      ) as Record<
        string,
        unknown
      >;

    const rawCode =
      parsed.pairingCode ??
      parsed.pairing_code ??
      parsed.code ??
      parsed.credential;

    if (
      typeof rawCode !==
      "string"
    ) {
      return null;
    }

    const pairingCode =
      normalizePairingCode(
        rawCode
      );

    if (
      !validPairingCode(
        pairingCode
      )
    ) {
      return null;
    }

    return {
      pairingCode,

      boardId:
        cleanBoardId(
          parsed.boardId ??
          parsed.board_id
        ),
    };
  } catch {
    return null;
  }
}

/*
 * =========================
 * URL QR
 * =========================
 */

function parseUrlPayload(
  raw: string
):
  | BoardQrPayload
  | null {
  try {
    const url =
      new URL(
        raw
      );

    const rawCode =
      url.searchParams.get(
        "pairingCode"
      ) ??
      url.searchParams.get(
        "pairing_code"
      ) ??
      url.searchParams.get(
        "code"
      ) ??
      url.searchParams.get(
        "credential"
      );

    if (
      !rawCode
    ) {
      return null;
    }

    const pairingCode =
      normalizePairingCode(
        rawCode
      );

    if (
      !validPairingCode(
        pairingCode
      )
    ) {
      return null;
    }

    return {
      pairingCode,

      boardId:
        cleanBoardId(
          url.searchParams.get(
            "boardId"
          ) ??
          url.searchParams.get(
            "board_id"
          )
        ),
    };
  } catch {
    return null;
  }
}

/*
 * =========================
 * PIPE FORMAT
 * =========================
 */

function parseDelimitedPayload(
  raw: string
):
  | BoardQrPayload
  | null {
  const parts =
    raw
      .split("|")
      .map(
        (
          part
        ) =>
          part.trim()
      )
      .filter(
        Boolean
      );

  if (
    parts.length <
    2
  ) {
    return null;
  }

  const possibleCode =
    normalizePairingCode(
      parts[
        parts.length -
          1
      ]
    );

  if (
    !validPairingCode(
      possibleCode
    )
  ) {
    return null;
  }

  const possibleBoard =
    parts.length >=
      3
      ? parts[
          parts.length -
            2
        ]
      : parts[0];

  const boardId =
    cleanBoardId(
      possibleBoard
    );

  return {
    pairingCode:
      possibleCode,

    boardId,
  };
}

/*
 * =========================
 * PARSE DECODED TEXT
 * =========================
 */

export function parseBoardQrText(
  rawText: string
): BoardQrPayload {
  const raw =
    rawText.trim();

  if (
    !raw
  ) {
    throw new Error(
      "The QR code is empty."
    );
  }

  const physicalPayload =
    parseMathalinoPhysicalQr(
      raw
    );

  if (
    physicalPayload
  ) {
    return physicalPayload;
  }

  const jsonPayload =
    parseJsonPayload(
      raw
    );

  if (
    jsonPayload
  ) {
    return jsonPayload;
  }

  const urlPayload =
    parseUrlPayload(
      raw
    );

  if (
    urlPayload
  ) {
    return urlPayload;
  }

  const delimitedPayload =
    parseDelimitedPayload(
      raw
    );

  if (
    delimitedPayload
  ) {
    return delimitedPayload;
  }

  /*
   * Also support a QR containing
   * only the pairing credential.
   */
  const rawCode =
    normalizePairingCode(
      raw
    );

  if (
    validPairingCode(
      rawCode
    )
  ) {
    return {
      pairingCode:
        rawCode,

      boardId:
        null,
    };
  }

  throw new Error(
    "The QR code was read, but it is not a valid Mathalino Smart Board QR."
  );
}

/*
 * =========================
 * IMAGE LOADING
 * =========================
 */

function loadImage(
  file: File
): Promise<HTMLImageElement> {
  return new Promise(
    (
      resolve,
      reject
    ) => {
      const objectUrl =
        URL.createObjectURL(
          file
        );

      const image =
        new Image();

      image.onload =
        () => {
          URL.revokeObjectURL(
            objectUrl
          );

          resolve(
            image
          );
        };

      image.onerror =
        () => {
          URL.revokeObjectURL(
            objectUrl
          );

          reject(
            new Error(
              "Could not read the uploaded image."
            )
          );
        };

      image.src =
        objectUrl;
    }
  );
}

/*
 * =========================
 * BARCODE DETECTOR
 * =========================
 */

async function tryBarcodeDetector(
  file: File
):
  Promise<
    string | null
  > {
  const browserWindow =
    window as typeof window & {
      BarcodeDetector?:
        BarcodeDetectorConstructor;
    };

  const BarcodeDetectorClass =
    browserWindow.BarcodeDetector;

  if (
    !BarcodeDetectorClass
  ) {
    return null;
  }

  let bitmap:
    ImageBitmap | null =
    null;

  try {
    bitmap =
      await createImageBitmap(
        file
      );

    const detector =
      new BarcodeDetectorClass({
        formats: [
          "qr_code",
        ],
      });

    const results =
      await detector.detect(
        bitmap
      );

    const rawValue =
      results.find(
        (
          result
        ) =>
          typeof result.rawValue ===
            "string" &&
          result.rawValue.trim()
      )?.rawValue;

    return rawValue?.trim() ??
      null;
  } catch (
    detectorError
  ) {
    console.warn(
      "Browser QR detector could not read image:",
      detectorError
    );

    return null;
  } finally {
    bitmap?.close();
  }
}

/*
 * =========================
 * CANVAS
 * =========================
 */

function createQrCanvas(
  image:
    HTMLImageElement,
  maxDimension:
    number,
  padding:
    number
): HTMLCanvasElement {
  const scale =
    Math.min(
      1,
      maxDimension /
        Math.max(
          image.naturalWidth,
          image.naturalHeight
        )
    );

  const imageWidth =
    Math.max(
      1,
      Math.round(
        image.naturalWidth *
          scale
      )
    );

  const imageHeight =
    Math.max(
      1,
      Math.round(
        image.naturalHeight *
          scale
      )
    );

  const canvas =
    document.createElement(
      "canvas"
    );

  canvas.width =
    imageWidth +
    padding *
      2;

  canvas.height =
    imageHeight +
    padding *
      2;

  const context =
    canvas.getContext(
      "2d",
      {
        willReadFrequently:
          true,
      }
    );

  if (
    !context
  ) {
    throw new Error(
      "Your browser could not process the QR image."
    );
  }

  /*
   * Add a clean white quiet zone
   * around photographed QR codes.
   */
  context.fillStyle =
    "#ffffff";

  context.fillRect(
    0,
    0,
    canvas.width,
    canvas.height
  );

  context.drawImage(
    image,
    padding,
    padding,
    imageWidth,
    imageHeight
  );

  return canvas;
}

/*
 * =========================
 * JSQR NORMAL PASS
 * =========================
 */

function tryJsQr(
  canvas:
    HTMLCanvasElement
):
  | string
  | null {
  const context =
    canvas.getContext(
      "2d",
      {
        willReadFrequently:
          true,
      }
    );

  if (
    !context
  ) {
    return null;
  }

  const imageData =
    context.getImageData(
      0,
      0,
      canvas.width,
      canvas.height
    );

  const qr =
    jsQR(
      imageData.data,
      imageData.width,
      imageData.height,
      {
        inversionAttempts:
          "attemptBoth",
      }
    );

  return qr?.data?.trim() ||
    null;
}

/*
 * =========================
 * CONTRAST PASS
 * =========================
 */

function createContrastCanvas(
  source:
    HTMLCanvasElement,
  threshold:
    number
): HTMLCanvasElement {
  const output =
    document.createElement(
      "canvas"
    );

  output.width =
    source.width;

  output.height =
    source.height;

  const sourceContext =
    source.getContext(
      "2d",
      {
        willReadFrequently:
          true,
      }
    );

  const outputContext =
    output.getContext(
      "2d",
      {
        willReadFrequently:
          true,
      }
    );

  if (
    !sourceContext ||
    !outputContext
  ) {
    return output;
  }

  const imageData =
    sourceContext.getImageData(
      0,
      0,
      source.width,
      source.height
    );

  const pixels =
    imageData.data;

  for (
    let index = 0;
    index <
    pixels.length;
    index +=
      4
  ) {
    const red =
      pixels[index];

    const green =
      pixels[
        index +
          1
      ];

    const blue =
      pixels[
        index +
          2
      ];

    const gray =
      red *
        0.299 +
      green *
        0.587 +
      blue *
        0.114;

    const value =
      gray <
      threshold
        ? 0
        : 255;

    pixels[index] =
      value;

    pixels[
      index +
        1
    ] =
      value;

    pixels[
      index +
        2
    ] =
      value;

    pixels[
      index +
        3
    ] =
      255;
  }

  outputContext.putImageData(
    imageData,
    0,
    0
  );

  return output;
}

/*
 * =========================
 * JSQR MULTI-PASS
 * =========================
 */

async function tryJsQrMultiplePasses(
  file: File
):
  Promise<
    string | null
  > {
  const image =
    await loadImage(
      file
    );

  /*
   * Keep substantially more detail
   * than the previous 1800px limit.
   *
   * This is useful for camera photos
   * with slight blur or perspective.
   */
  const canvases = [
    createQrCanvas(
      image,
      2600,
      80
    ),

    createQrCanvas(
      image,
      1800,
      60
    ),

    createQrCanvas(
      image,
      1200,
      45
    ),
  ];

  /*
   * Normal decoder attempts first.
   */
  for (
    const canvas of
    canvases
  ) {
    const result =
      tryJsQr(
        canvas
      );

    if (
      result
    ) {
      return result;
    }
  }

  /*
   * Camera photos can have uneven
   * lighting. Try several clean
   * black/white contrast passes.
   */
  const thresholds = [
    90,
    110,
    130,
    150,
    170,
    190,
    210,
  ];

  for (
    const canvas of
    canvases
  ) {
    for (
      const threshold of
      thresholds
    ) {
      const contrastCanvas =
        createContrastCanvas(
          canvas,
          threshold
        );

      const result =
        tryJsQr(
          contrastCanvas
        );

      if (
        result
      ) {
        return result;
      }
    }
  }

  return null;
}

/*
 * =========================
 * MAIN DECODER
 * =========================
 */

export async function decodeBoardQrImage(
  file: File
): Promise<BoardQrPayload> {
  if (
    !file.type.startsWith(
      "image/"
    )
  ) {
    throw new Error(
      "Please upload an image containing the Smart Board QR code."
    );
  }

  const maxBytes =
    12 *
    1024 *
    1024;

  if (
    file.size >
    maxBytes
  ) {
    throw new Error(
      "QR image must be smaller than 12 MB."
    );
  }

  /*
   * Chrome's native detector handles
   * photographed and perspective QR
   * codes very well when available.
   */
  const browserResult =
    await tryBarcodeDetector(
      file
    );

  if (
    browserResult
  ) {
    return parseBoardQrText(
      browserResult
    );
  }

  /*
   * Free local JS fallback.
   */
  const jsQrResult =
    await tryJsQrMultiplePasses(
      file
    );

  if (
    jsQrResult
  ) {
    return parseBoardQrText(
      jsQrResult
    );
  }

  throw new Error(
    "No QR code was detected. Try cropping the photo around the QR card or use a clearer image."
  );
}