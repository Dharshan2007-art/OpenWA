import { Injectable, BadRequestException, PayloadTooLargeException, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import { randomUUID } from 'crypto';
import { UploadedMedia } from './entities/uploaded-media.entity';
import { StorageService } from '../../common/storage/storage.service';
import { positiveIntFromEnv } from '../../common/utils/env-int';
import { MediaKind, sniffMedia } from './media-sniff.util';
import { sweepOldFiles } from './upload-cleanup.util';
import * as path from 'path';

const MIB = 1024 * 1024;
const DEFAULT_UPLOAD_MAX_BYTES = 75 * MIB;
const UPLOAD_EXPIRY_MS = 24 * 60 * 60 * 1000;
const SNIFF_BYTES = 512;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const TEMP_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const UPLOAD_TEMP_DIR = path.join(process.cwd(), 'data', 'tmp', 'media-uploads');

/**
 * Largest file of each kind, never above the upload cap. Image, video and audio default to 16 MiB, the
 * documented WhatsApp Cloud API limits; Baileys itself enforces none, so a deployment can raise them with
 * MEDIA_MAX_BYTES_IMAGE / _VIDEO / _AUDIO / _DOCUMENT. A file over its kind's cap can still go as a document.
 */
export function mediaKindMaxBytes(kind: MediaKind): number {
  const uploadMax = positiveIntFromEnv('MEDIA_UPLOAD_MAX_BYTES', DEFAULT_UPLOAD_MAX_BYTES);
  const fallback = kind === 'document' ? uploadMax : 16 * MIB;
  return Math.min(positiveIntFromEnv('MEDIA_MAX_BYTES_' + kind.toUpperCase(), fallback), uploadMax);
}

export function assertWithinKindCap(kind: MediaKind, sizeBytes: number): void {
  const cap = mediaKindMaxBytes(kind);
  if (sizeBytes <= cap) return;
  const mb = (n: number): string => `${Number((n / MIB).toFixed(1))} MB`;
  throw new PayloadTooLargeException(
    `A ${kind} can be at most ${mb(cap)} (this file is ${mb(sizeBytes)}).` +
      (kind === 'document' ? '' : ' Send it as a document instead.'),
  );
}

@Injectable()
export class UploadedMediaService implements OnModuleInit, OnModuleDestroy {
  constructor(
    @InjectRepository(UploadedMedia, 'data')
    private readonly mediaRepository: Repository<UploadedMedia>,
    private readonly storage: StorageService,
  ) {}

  private readonly logger = new Logger(UploadedMediaService.name);
  private cleanupTimer?: NodeJS.Timeout;

  onModuleInit(): void {
    void this.cleanup();
    this.cleanupTimer = setInterval(() => void this.cleanup(), CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  /** Remove stale temp files and expired uploads (file and row). Never throws. */
  async cleanup(): Promise<void> {
    try {
      const removedTemp = await sweepOldFiles(UPLOAD_TEMP_DIR, TEMP_MAX_AGE_MS);
      const now = Date.now();
      const rows = await this.mediaRepository.find({ take: 2000 });
      let removedUploads = 0;
      for (const record of rows) {
        if (record.expiresAt.getTime() > now) continue;
        try {
          await this.storage.deleteFile(record.storageKey);
        } catch (error) {
          this.logger.warn(`Could not delete expired upload file ${record.storageKey}: ${String(error)}`);
        }
        await this.mediaRepository.delete({ id: record.id });
        removedUploads++;
      }
      if (removedTemp || removedUploads) {
        this.logger.log(`Upload cleanup removed ${removedTemp} stale temp file(s) and ${removedUploads} expired upload(s)`);
      }
    } catch (error) {
      this.logger.warn(`Upload cleanup failed: ${String(error)}`);
    }
  }

  private async detectMedia(filePath: string, originalName: string): Promise<{ mimetype: string; kind: MediaKind }> {
    const handle = await fs.promises.open(filePath, 'r');
    try {
      const buffer = Buffer.alloc(SNIFF_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, SNIFF_BYTES, 0);
      const found = sniffMedia(buffer.subarray(0, bytesRead), originalName);
      if (!found) {
        throw new BadRequestException(
          'Unsupported file. Send an image, video, audio, PDF, Word/Excel/PowerPoint, text/CSV or zip file. ' +
            'Executables and scripts are not allowed.',
        );
      }
      return found;
    } finally {
      await handle.close();
    }
  }

  async getForSend(
    id: string,
    apiKeyId: string,
    sessionId: string,
  ): Promise<{ data: Buffer; filename: string; mimetype: string; sizeBytes: number }> {
    const record = await this.mediaRepository.findOne({ where: { id, apiKeyId, sessionId } });
    if (!record || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Uploaded media is invalid or expired.');
    }
    const data = await this.storage.getFile(record.storageKey);
    return { data, filename: record.filename, mimetype: record.mimetype, sizeBytes: record.sizeBytes };
  }

  async validateOwnership(id: string, apiKeyId: string, sessionId: string, type?: string): Promise<void> {
    await this.assertOwned(id, apiKeyId, sessionId);
    if (!type) return;
    const record = await this.mediaRepository.findOne({ where: { id, apiKeyId, sessionId } });
    if (!record) return;
    if (type === 'image' || type === 'video' || type === 'audio' || type === 'document') {
      if (type !== 'document' && !record.mimetype.startsWith(type + '/')) {
        throw new BadRequestException(
          'This file is ' + record.mimetype + '; send it as a document, not as ' + type + '.',
        );
      }
      assertWithinKindCap(type, record.sizeBytes);
    }
  }

  private async assertOwned(id: string, apiKeyId: string, sessionId: string): Promise<void> {
    const record = await this.mediaRepository.findOne({ where: { id, apiKeyId, sessionId } });
    if (!record || record.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Uploaded media is invalid, expired, or not owned by this API key.');
    }
  }

  async upload(
    filePath: string,
    originalName: string,
    apiKeyId: string,
    sessionId: string,
  ): Promise<{
    id: string;
    filename: string;
    mimetype: string;
    kind: MediaKind;
    sizeBytes: number;
    expiresAt: Date;
  }> {
    let storageKey: string | undefined;
    try {
      const stats = await fs.promises.stat(filePath);
      if (!stats.isFile() || stats.size <= 0) {
        throw new BadRequestException('Uploaded file is empty or invalid.');
      }
      const maxBytes = positiveIntFromEnv('MEDIA_UPLOAD_MAX_BYTES', DEFAULT_UPLOAD_MAX_BYTES);
      if (stats.size > maxBytes) {
        throw new PayloadTooLargeException(`Media exceeds the ${maxBytes}-byte upload limit.`);
      }

      const filename =
        (originalName || 'upload')
          .replace(/^.*[\\/]/, '')
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .trim()
          .slice(0, 255) || 'upload';
      const { mimetype, kind } = await this.detectMedia(filePath, filename);

      const id = randomUUID();
      storageKey = `uploaded-media/${id}`;
      await this.storage.putStream(storageKey, fs.createReadStream(filePath), stats.size);

      const expiresAt = new Date(Date.now() + UPLOAD_EXPIRY_MS);
      const record = this.mediaRepository.create({
        id,
        apiKeyId,
        sessionId,
        storageKey,
        filename,
        mimetype,
        sizeBytes: stats.size,
        expiresAt,
      });
      await this.mediaRepository.save(record);

      return { id: record.id, filename: record.filename, mimetype: record.mimetype, kind, sizeBytes: record.sizeBytes, expiresAt: record.expiresAt };
    } catch (error) {
      if (storageKey) {
        try {
          await this.storage.deleteFile(storageKey);
        } catch {
          // Preserve the original error.
        }
      }
      throw error;
    } finally {
      try {
        await fs.promises.unlink(filePath);
      } catch {
        // Temporary file may already be removed.
      }
    }
  }
}