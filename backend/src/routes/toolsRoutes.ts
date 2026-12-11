import express, { Router } from 'express';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AuthService } from '../services/authService.js';
import { createAuthMiddleware } from '../security/authMiddleware.js';

const execFileAsync = promisify(execFile);

const OUTPUT_DIR = path.join(os.tmpdir(), 'mika-youtube-edits');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

type YoutubeEditMode = 'shorts_9_16' | 'trim' | 'speed_1_5x' | 'compress_yt' | 'extract_mp3';

async function checkFfmpeg(): Promise<{ available: boolean; version: string }> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    const firstLine = (stdout.split(/\r?\n/)[0] || '').trim();
    return { available: true, version: firstLine || 'ffmpeg detected' };
  } catch {
    return {
      available: false,
      version: 'FFmpeg not found in PATH. Install with: winget install Gyan.FFmpeg'
    };
  }
}

function sanitizeDownloadId(raw: string): string | null {
  return /^[a-zA-Z0-9._-]+$/.test(raw) ? raw : null;
}

export function createToolsRoutes(authService: AuthService): Router {
  const router = Router();

  router.get('/status', async (_req, res) => {
    const ff = await checkFfmpeg();
    res.json({
      ffmpegAvailable: ff.available,
      ffmpegVersion: ff.version,
      supportedModes: ['shorts_9_16', 'trim', 'speed_1_5x', 'compress_yt', 'extract_mp3']
    });
  });

  router.post(
    '/youtube/edit',
    createAuthMiddleware(authService),
    express.raw({ type: ['application/octet-stream', 'video/*'], limit: '150mb' }),
    async (req, res) => {
      const ff = await checkFfmpeg();
      if (!ff.available) {
        res.status(503).json({
          error: {
            code: 'FFMPEG_MISSING',
            message: 'FFmpeg is not installed on the backend PC yet. Run `winget install Gyan.FFmpeg` in PowerShell, restart backend, and try again.'
          }
        });
        return;
      }

      const bodyBuf = req.body;
      if (!Buffer.isBuffer(bodyBuf) || bodyBuf.length === 0) {
        res.status(400).json({ error: { code: 'EMPTY_VIDEO', message: 'No video file data received.' } });
        return;
      }

      const mode = String(req.query.mode || 'shorts_9_16') as YoutubeEditMode;
      const startSec = Math.max(0, Number(req.query.startSec || 0) || 0);
      const durationSec = Math.max(0, Math.min(3600, Number(req.query.durationSec || 0) || 0));

      const jobId = crypto.randomBytes(6).toString('hex');
      const inPath = path.join(OUTPUT_DIR, `in_${jobId}.mp4`);
      const isAudio = mode === 'extract_mp3';
      const outFileName = `mika_yt_${mode}_${jobId}.${isAudio ? 'mp3' : 'mp4'}`;
      const outPath = path.join(OUTPUT_DIR, outFileName);

      try {
        fs.writeFileSync(inPath, bodyBuf);

        const args: string[] = ['-y'];
        if (startSec > 0) {
          args.push('-ss', String(startSec));
        }
        args.push('-i', inPath);
        if (durationSec > 0) {
          args.push('-t', String(durationSec));
        }

        switch (mode) {
          case 'shorts_9_16':
            args.push(
              '-vf',
              'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920',
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              '22',
              '-c:a',
              'aac',
              '-b:a',
              '160k',
              '-movflags',
              '+faststart'
            );
            break;
          case 'trim':
            args.push(
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              '21',
              '-c:a',
              'aac',
              '-movflags',
              '+faststart'
            );
            break;
          case 'speed_1_5x':
            args.push(
              '-filter_complex',
              '[0:v]setpts=0.6667*PTS[v];[0:a]atempo=1.5[a]',
              '-map',
              '[v]',
              '-map',
              '[a]',
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              '22',
              '-c:a',
              'aac',
              '-movflags',
              '+faststart'
            );
            break;
          case 'compress_yt':
            args.push(
              '-vf',
              "scale='min(1920,iw)':-2",
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              '24',
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-movflags',
              '+faststart'
            );
            break;
          case 'extract_mp3':
            args.push('-vn', '-c:a', 'libmp3lame', '-b:a', '192k');
            break;
          default:
            res.status(400).json({ error: { code: 'INVALID_MODE', message: `Unsupported edit mode: ${mode}` } });
            return;
        }

        args.push(outPath);
        await execFileAsync('ffmpeg', args, { timeout: 180000 });

        const stat = fs.statSync(outPath);
        res.json({
          fileName: outFileName,
          mode,
          sizeBytes: stat.size,
          downloadPath: `/api/v1/tools/youtube/download/${encodeURIComponent(outFileName)}`
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 220) : 'FFmpeg processing failed.';
        res.status(500).json({ error: { code: 'FFMPEG_FAILED', message: `Video edit failed: ${msg}` } });
      } finally {
        try {
          if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
        } catch {
          // Ignore temp cleanup error
        }
      }
    }
  );

  router.get('/youtube/download/:fileName', (req, res) => {
    const safeName = sanitizeDownloadId(String(req.params.fileName || ''));
    if (!safeName) {
      res.status(400).json({ error: { code: 'INVALID_FILE', message: 'Invalid file name.' } });
      return;
    }
    const fullPath = path.join(OUTPUT_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rendered video file not found or expired.' } });
      return;
    }
    res.download(fullPath, safeName);
  });

  return router;
}
