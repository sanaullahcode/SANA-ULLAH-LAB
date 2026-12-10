declare module 'jpeg-js' {
  export interface RawImageData<T> {
    width: number;
    height: number;
    data: T;
  }
  export function decode(
    jpegData: Uint8Array | Buffer,
    opts?: { useTArray?: boolean; formatAsRGBA?: boolean; tolerantDecoding?: boolean; maxMemoryUsageInMB?: number }
  ): RawImageData<Uint8Array>;
  export function encode(
    imgData: RawImageData<Uint8Array | Buffer>,
    quality?: number
  ): { data: Buffer; width: number; height: number };
}

declare module 'exif-parser' {
  export interface ExifParseResult {
    tags?: Record<string, unknown>;
    imageSize?: { width?: number; height?: number };
    hasThumbnail?: (type?: number) => boolean;
  }
  export function create(buffer: Buffer): {
    parse(): ExifParseResult;
  };
}
