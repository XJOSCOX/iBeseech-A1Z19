import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';

export interface SignedUpload {
  url: string;
  headers: Record<string, string>;
}
export interface MediaStorage {
  uploadGrant(
    path: string,
    mime: string,
    bytes: number,
    seconds: number,
  ): Promise<SignedUpload>;
  readGrant(path: string, mime: string, seconds: number): Promise<string>;
  readDerivative(
    path: string,
    range: string | undefined,
    signal: AbortSignal,
  ): Promise<{
    stream: Readable;
    bytes?: number;
    contentRange?: string;
  } | null>;
  fetchOriginal(
    path: string,
    bytes: number,
    signal: AbortSignal,
  ): Promise<Readable | null>;
  writeDerivative(
    path: string,
    file: string,
    mime: string,
    signal: AbortSignal,
  ): Promise<void>;
  delete(path: string, signal?: AbortSignal): Promise<void>;
  close?(): void;
}

export class S3MediaStorage implements MediaStorage {
  private readonly s3: S3Client;
  constructor(options: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
  }) {
    this.bucket = options.bucket;
    this.s3 = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 1,
    });
  }

  private readonly bucket: string;

  async uploadGrant(
    path: string,
    mime: string,
    bytes: number,
    seconds: number,
  ) {
    const url = await getSignedUrl(
      this.s3,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: path,
        ContentType: mime,
        ContentLength: bytes,
        CacheControl: 'private, no-store',
      }),
      {
        expiresIn: seconds,
        signableHeaders: new Set([
          'content-type',
          'content-length',
          'cache-control',
        ]),
      },
    );
    return {
      url,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(bytes),
        'Cache-Control': 'private, no-store',
      },
    };
  }

  readGrant(path: string, mime: string, seconds: number) {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: path,
        ResponseContentType: mime,
        ResponseCacheControl: 'private, no-store',
      }),
      { expiresIn: seconds },
    );
  }

  async readDerivative(
    path: string,
    range: string | undefined,
    signal: AbortSignal,
  ) {
    try {
      const result = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: path, Range: range }),
        { abortSignal: signal },
      );
      if (!result.Body) return null;
      return {
        stream: result.Body as Readable,
        bytes: result.ContentLength,
        contentRange: result.ContentRange,
      };
    } catch (error) {
      if (
        error instanceof Error &&
        ['NotFound', 'NoSuchKey', 'InvalidRange'].includes(error.name)
      )
        return null;
      throw error;
    }
  }

  async fetchOriginal(path: string, bytes: number, signal: AbortSignal) {
    try {
      const { ContentLength } = await this.s3.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: path }),
        { abortSignal: signal },
      );
      if (ContentLength !== bytes) return null;
      signal.throwIfAborted();
      const response = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: path }),
        { abortSignal: signal },
      );
      if (!response.Body) return null;
      return response.Body as Readable;
    } catch (error) {
      if (
        error instanceof Error &&
        ['NotFound', 'NoSuchKey'].includes(error.name)
      )
        return null;
      throw error;
    }
  }

  async writeDerivative(
    path: string,
    file: string,
    mime: string,
    signal: AbortSignal,
  ) {
    const { size } = await stat(file);
    signal.throwIfAborted();
    const source = createReadStream(file);
    const settled = finished(source, { cleanup: true }).catch(() => undefined);
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: path,
          Body: source,
          ContentType: mime,
          ContentLength: size,
          CacheControl: 'private, no-store',
        }),
        { abortSignal: signal },
      );
    } finally {
      source.destroy();
      await settled;
    }
  }

  async delete(path: string, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(6_000);
    await this.s3.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: path }),
      {
        abortSignal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      },
    );
  }
  close() {
    this.s3.destroy();
  }
}
