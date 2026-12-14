export type GalleryErrorCode =
  | "GALLERY_APP_NOT_FOUND"
  | "GALLERY_DEPENDENCY_MISSING"
  | "GALLERY_HAS_DEPENDENTS"
  | "GALLERY_PURGE_CONFIRMATION_MISMATCH"
  | "GALLERY_APP_UNINSTALLED"
  | "GALLERY_INVALID_INPUT";

export class GalleryError extends Error {
  readonly code: GalleryErrorCode;
  readonly statusCode: number;

  constructor(code: GalleryErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "GalleryError";
    this.code = code;
    this.statusCode = statusCode;
  }
}
