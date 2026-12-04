import { execFile } from 'node:child_process';
import { open, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
export class InvalidMedia extends Error {}
export type MediaKind = 'photo' | 'video';

const compressionPresets = {
  balanced: { photo: [3, 7, 13, 24], video: 'veryfast' },
  compact: { photo: [7, 13, 24], video: 'fast' },
  detail: { photo: [2, 3, 7, 13, 24], video: 'fast' },
} as const;

export interface MediaPolicy {
  compressionPreset?: keyof typeof compressionPresets;
  minVideos?: number;
  minPhotos: number;
  maxPhotos: number;
  maxVideos: number;
  maxItems: number;
  photoOriginalMax: number;
  videoOriginalMax: number;
  photoTargetMin: number;
  photoTargetMax: number;
  videoTargetMin: number;
  videoTargetMax: number;
  photoMaxSide: number;
  photoShortSide: number;
  videoMaxSide: number;
  videoShortSide: number;
  minDurationMs: number;
  maxDurationMs: number;
  uploadSeconds: number;
  photoTypes: string[];
  videoTypes: string[];
}

interface VideoStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  disposition?: { attached_pic?: number };
}

async function signature(path: string, mime: string): Promise<string> {
  const fd = await open(path, 'r');
  const bytes = Buffer.alloc(12);
  try {
    if ((await fd.read(bytes)).bytesRead !== bytes.length)
      throw new InvalidMedia();
  } finally {
    await fd.close();
  }
  if (
    mime === 'image/jpeg' &&
    bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
  )
    return 'jpeg_pipe';
  if (
    mime === 'image/png' &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'png_pipe';
  if (
    mime === 'image/webp' &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8) === 'WEBP'
  )
    return 'webp_pipe';
  if (
    (mime === 'video/mp4' || mime === 'video/quicktime') &&
    bytes.toString('ascii', 4, 8) === 'ftyp'
  )
    return 'mov';
  throw new InvalidMedia();
}

async function mediaCommand(
  executable: 'ffmpeg' | 'ffprobe',
  parameters: string[],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  try {
    return await runFile(executable, parameters, {
      signal,
      windowsHide: true,
      maxBuffer: 64_000,
    });
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof Error && 'code' in error && error.code === 'ENOENT')
    )
      throw error;
    throw new InvalidMedia();
  }
}

async function inspect(
  file: string,
  demuxer: string,
  kind: MediaKind,
  policy: MediaPolicy,
  signal: AbortSignal,
) {
  const { stdout } = await mediaCommand(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-f',
      demuxer,
      ...(demuxer === 'mov'
        ? ['-enable_drefs', '0', '-use_absolute_path', '0']
        : []),
      '-show_entries',
      'format=duration:stream=codec_type,codec_name,width,height:stream_disposition=attached_pic',
      '-of',
      'json',
      file,
    ],
    signal,
  );
  const media = JSON.parse(stdout) as {
    streams?: VideoStream[];
    format?: { duration?: string };
  };
  const video =
    media.streams?.filter((stream) => stream.codec_type === 'video') ?? [];
  const audio =
    media.streams?.filter((stream) => stream.codec_type === 'audio') ?? [];
  const first = video[0];
  const width = first?.width ?? 0;
  const height = first?.height ?? 0;
  const durationMs =
    kind === 'video' ? Math.round(Number(media.format?.duration) * 1000) : null;
  if (
    video.length !== 1 ||
    !first ||
    first.disposition?.attached_pic ||
    audio.length > (kind === 'photo' ? 0 : 1) ||
    media.streams?.length !== video.length + audio.length ||
    width < 1 ||
    height < 1 ||
    width > 12000 ||
    height > 12000 ||
    width * height > 48_000_000 ||
    (kind === 'video' &&
      !['h264', 'hevc', 'av1', 'vp9'].includes(first.codec_name ?? '')) ||
    (durationMs !== null &&
      (!Number.isFinite(durationMs) ||
        durationMs < policy.minDurationMs ||
        durationMs > policy.maxDurationMs))
  )
    throw new InvalidMedia();
  return { width, height, durationMs };
}

function scale(maxSide: number, shortSide: number, even: boolean) {
  return `scale='min(iw,if(gte(iw,ih),${maxSide},${shortSide}))':'min(ih,if(gte(iw,ih),${shortSide},${maxSide}))':force_original_aspect_ratio=decrease:force_divisible_by=${even ? 2 : 1}`;
}

export async function processMedia(
  input: string,
  output: string,
  mime: string,
  kind: MediaKind,
  policy: MediaPolicy,
  signal: AbortSignal,
) {
  const demuxer = await signature(input, mime);
  const original = await inspect(input, demuxer, kind, policy, signal);
  const clean = [
    '-v',
    'error',
    '-xerror',
    '-nostdin',
    '-y',
    '-protocol_whitelist',
    'file,pipe',
    '-threads',
    '1',
    '-filter_threads',
    '1',
    '-f',
    demuxer,
    ...(demuxer === 'mov'
      ? ['-enable_drefs', '0', '-use_absolute_path', '0']
      : []),
    '-i',
    input,
    '-map',
    '0:v:0',
    '-map_metadata',
    '-1',
    '-map_metadata:s',
    '-1',
    '-map_chapters',
    '-1',
  ];
  const compression =
    compressionPresets[policy.compressionPreset ?? 'balanced'];
  if (kind === 'photo') {
    for (const quality of compression.photo) {
      await mediaCommand(
        'ffmpeg',
        [
          ...clean,
          '-vf',
          scale(policy.photoMaxSide, policy.photoShortSide, false),
          '-frames:v',
          '1',
          '-c:v',
          'mjpeg',
          '-threads',
          '1',
          '-q:v',
          String(quality),
          output,
        ],
        signal,
      );
      if ((await stat(output)).size <= policy.photoTargetMax) break;
    }
  } else {
    const seconds = (original.durationMs ?? policy.maxDurationMs) / 1000;
    const kilobits =
      Math.floor(
        (((policy.videoTargetMin + policy.videoTargetMax) / 2) * 8) /
          seconds /
          1000,
      ) - 120;
    await mediaCommand(
      'ffmpeg',
      [
        ...clean,
        '-map',
        '0:a:0?',
        '-vf',
        scale(policy.videoMaxSide, policy.videoShortSide, true),
        '-c:v',
        'libx264',
        '-preset',
        compression.video,
        '-threads',
        '1',
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        `${kilobits}k`,
        '-maxrate',
        `${kilobits}k`,
        '-bufsize',
        `${kilobits}k`,
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        output,
      ],
      signal,
    );
  }
  const bytes = (await stat(output)).size;
  if (
    bytes < 1 ||
    bytes > (kind === 'photo' ? policy.photoTargetMax : policy.videoTargetMax)
  )
    throw new InvalidMedia();
  const metadata = await inspect(
    output,
    kind === 'photo' ? 'jpeg_pipe' : 'mov',
    kind,
    policy,
    signal,
  );
  return { ...metadata, bytes };
}
