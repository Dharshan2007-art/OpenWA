import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Session } from '../session/entities/session.entity';
import { Message, MessageDirection } from '../message/entities/message.entity';
import { MessageBatch } from '../message/entities/message-batch.entity';
import { MisQueryDto } from './dto/mis-query.dto';

const MEDIA_TYPES = ['image', 'video', 'audio', 'ptt', 'voice', 'document', 'sticker'];
const TEXT_TYPES = ['text', 'chat'];
const DAY_MS = 24 * 60 * 60 * 1000;
const ID_CHUNK = 400;

export interface Totals {
  attempted: number;
  submitted: number;
  submittedOnly: number;
  delivered: number;
  read: number;
  failed: number;
  pending: number;
  recipients: number;
}

@Injectable()
export class MisService {
  constructor(
    @InjectRepository(Session, 'data') private readonly sessionRepo: Repository<Session>,
    @InjectRepository(Message, 'data') private readonly messageRepo: Repository<Message>,
    @InjectRepository(MessageBatch, 'data') private readonly batchRepo: Repository<MessageBatch>,
    private readonly config: ConfigService,
  ) {}

  private get dbType(): string {
    return this.messageRepo.manager?.dataSource?.options?.type ?? this.config.get<string>('dataDatabase.type', 'sqlite');
  }

  /** Same boundary formatting as StatsService: SQLite stores UTC text, Postgres takes a Date. */
  private boundary(date: Date): Date | string {
    if (this.dbType === 'postgres') return date;
    const p2 = (n: number): string => String(n).padStart(2, '0');
    return (
      `${date.getUTCFullYear()}-${p2(date.getUTCMonth() + 1)}-${p2(date.getUTCDate())} ` +
      `${p2(date.getUTCHours())}:${p2(date.getUTCMinutes())}:${p2(date.getUTCSeconds())}`
    );
  }

  private range(q: MisQueryDto): { from: Date; to: Date } {
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
    return { from, to };
  }

  private bucketSql(kind: 'day' | 'month', tz: number): string {
    const off = Math.trunc(Number.isFinite(tz) ? tz : 0);
    if (this.dbType === 'postgres') {
      const fmt = kind === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
      return `to_char(m."createdAt" + (${off} * interval '1 minute'), '${fmt}')`;
    }
    const fmt = kind === 'day' ? '%Y-%m-%d' : '%Y-%m';
    const sign = off >= 0 ? '+' : '-';
    return `strftime('${fmt}', m.createdAt, '${sign}${Math.abs(off)} minutes')`;
  }

  private filtered(q: MisQueryDto): SelectQueryBuilder<Message> {
    const { from, to } = this.range(q);
    const qb = this.messageRepo
      .createQueryBuilder('m')
      .where('m.direction = :dir', { dir: MessageDirection.OUTGOING })
      .andWhere('m.createdAt >= :from', { from: this.boundary(from) })
      .andWhere('m.createdAt < :to', { to: this.boundary(to) });
    if (q.sessionId) qb.andWhere('m.sessionId = :sid', { sid: q.sessionId });
    if (q.type) qb.andWhere('m.type = :type', { type: q.type });
    if (q.status) qb.andWhere('m.status = :status', { status: q.status });
    return qb;
  }

  private addStatusColumns(qb: SelectQueryBuilder<Message>): SelectQueryBuilder<Message> {
    return qb
      .addSelect('COUNT(*)', 'attempted')
      .addSelect(`SUM(CASE WHEN m.status IN ('sent','delivered','read') THEN 1 ELSE 0 END)`, 'submitted')
      .addSelect(`SUM(CASE WHEN m.status = 'sent' THEN 1 ELSE 0 END)`, 'submittedOnly')
      .addSelect(`SUM(CASE WHEN m.status IN ('delivered','read') THEN 1 ELSE 0 END)`, 'delivered')
      .addSelect(`SUM(CASE WHEN m.status = 'read' THEN 1 ELSE 0 END)`, 'read')
      .addSelect(`SUM(CASE WHEN m.status = 'failed' THEN 1 ELSE 0 END)`, 'failed')
      .addSelect(`SUM(CASE WHEN m.status = 'pending' THEN 1 ELSE 0 END)`, 'pending');
  }

  private num(v: unknown): number {
    return Number(v ?? 0) || 0;
  }

  private toCounts(r: Record<string, unknown>): Omit<Totals, 'recipients'> {
    return {
      attempted: this.num(r.attempted),
      submitted: this.num(r.submitted),
      submittedOnly: this.num(r.submittedOnly),
      delivered: this.num(r.delivered),
      read: this.num(r.read),
      failed: this.num(r.failed),
      pending: this.num(r.pending),
    };
  }

  /**
   * The stored outgoing messages behind a report count. It uses the SAME filtered() query as getSummary
   * (date range, session, status, outgoing only), so a clicked count and the rows listed always agree.
   * `type` is matched here so the report's "unknown" bucket also finds rows whose type is empty.
   */
  async getMessages(q: MisQueryDto) {
    const qb = this.filtered({ ...q, type: undefined });
    if (q.type === 'unknown') qb.andWhere(`(m.type IS NULL OR m.type = '' OR m.type = 'unknown')`);
    else if (q.type) qb.andWhere('m.type = :type', { type: q.type });
    const search = q.search?.trim();
    if (search) {
      const like = this.dbType === 'postgres' ? 'ILIKE' : 'LIKE';
      const term = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(
        `(m.body ${like} :term ESCAPE '\\' OR m.chatId ${like} :term ESCAPE '\\' OR m.type ${like} :term ESCAPE '\\' OR m.status ${like} :term ESCAPE '\\')`,
        { term },
      );
    }
    const total = await qb.getCount();
    const limit = q.limit ?? 25;
    const offset = q.offset ?? 0;
    const rows = await qb.orderBy('m.createdAt', 'DESC').addOrderBy('m.id', 'DESC').skip(offset).take(limit).getMany();
    const names = new Map((await this.sessionRepo.find()).map(s => [s.id, s.name]));
    const data = rows.map(m => {
      const meta = (m.metadata ?? {}) as Record<string, unknown>;
      const fileName = m.mediaPath ? (m.mediaPath.split(/[\\/]/).pop() ?? null) : null;
      return {
        id: m.id,
        createdAt: m.createdAt,
        sessionId: m.sessionId,
        sessionName: names.get(m.sessionId) ?? 'Unknown',
        chatId: m.chatId,
        type: m.type || 'unknown',
        body: m.body ?? '',
        status: m.status,
        mediaMimetype: m.mediaMimetype ?? null,
        fileName,
        hasMedia: Boolean(m.mediaPath || m.mediaMimetype),
        campaignId: typeof meta.batchId === 'string' ? meta.batchId : null,
        messageId: m.waMessageId ?? null,
      };
    });
    return { total, limit, offset, data };
  }

  async getSummary(q: MisQueryDto) {
    const tz = q.tzOffsetMinutes ?? 0;

    const totalsRaw = await this.addStatusColumns(this.filtered(q).select('COUNT(DISTINCT m.chatId)', 'recipients')).getRawOne();
    const totals: Totals = { ...this.toCounts(totalsRaw ?? {}), recipients: this.num(totalsRaw?.recipients) };

    const typeRows = await this.filtered(q)
      .select('m.type', 'type')
      .addSelect('COUNT(*)', 'count')
      .groupBy('m.type')
      .getRawMany<{ type: string; count: string }>();
    const byType: Record<string, number> = {};
    for (const r of typeRows) byType[r.type || 'unknown'] = this.num(r.count);
    const sumOf = (types: string[]): number => types.reduce((s, t) => s + (byType[t] ?? 0), 0);

    const sessionRows = await this.addStatusColumns(this.filtered(q).select('m.sessionId', 'sessionId'))
      .groupBy('m.sessionId')
      .getRawMany<Record<string, unknown>>();
    const names = new Map((await this.sessionRepo.find()).map(s => [s.id, s.name]));
    const bySession = sessionRows.map(r => ({
      sessionId: String(r.sessionId),
      name: names.get(String(r.sessionId)) ?? 'Unknown',
      ...this.toCounts(r),
    }));

    const series = async (kind: 'day' | 'month') =>
      (
        await this.addStatusColumns(this.filtered(q).select(this.bucketSql(kind, tz), 'bucket'))
          .groupBy('bucket')
          .orderBy('bucket', 'ASC')
          .getRawMany<Record<string, unknown>>()
      ).map(r => ({ period: String(r.bucket), ...this.toCounts(r) }));

    const { from, to } = this.range(q);
    return {
      range: { from: from.toISOString(), to: to.toISOString(), tzOffsetMinutes: tz },
      totals,
      messageTypes: {
        media: sumOf(MEDIA_TYPES),
        text: sumOf(TEXT_TYPES),
        other: totals.attempted - sumOf(MEDIA_TYPES) - sumOf(TEXT_TYPES),
        templates: null, // not countable yet: the messages table has no template marker
      },
      byType,
      bySession,
      daily: await series('day'),
      monthly: await series('month'),
      notes: [
        'Submitted means OpenWA handed the message to WhatsApp. It is not proof of delivery.',
        'Delivered and Read count only receipts that were stored; receipts for some @lid chats are dropped, so these are minimums.',
      ],
    };
  }

  async getRecipients(q: MisQueryDto) {
    const limit = Math.min(q.limit ?? 100, 200);
    const offset = q.offset ?? 0;
    const rows = await this.addStatusColumns(this.filtered(q).select('m.chatId', 'chatId'))
      .addSelect('MAX(m.createdAt)', 'lastAt')
      .groupBy('m.chatId')
      .orderBy('COUNT(*)', 'DESC')
      .addOrderBy('m.chatId', 'ASC')
      .limit(limit)
      .offset(offset)
      .getRawMany<Record<string, unknown>>();
    const total = this.num(
      (await this.filtered(q).select('COUNT(DISTINCT m.chatId)', 'n').getRawOne<{ n: string }>())?.n,
    );
    return {
      total,
      limit,
      offset,
      data: rows.map(r => ({ chatId: String(r.chatId), lastAt: r.lastAt, ...this.toCounts(r) })),
    };
  }

  async getCampaigns(q: MisQueryDto) {
    const limit = Math.min(q.limit ?? 50, 50);
    const offset = q.offset ?? 0;
    const { from, to } = this.range(q);

    const base = (): SelectQueryBuilder<MessageBatch> => {
      const qb = this.batchRepo
        .createQueryBuilder('b')
        .where('b.createdAt >= :from', { from: this.boundary(from) })
        .andWhere('b.createdAt < :to', { to: this.boundary(to) });
      if (q.sessionId) qb.andWhere('b.sessionId = :sid', { sid: q.sessionId });
      return qb;
    };

    const statusRows = await base()
      .select('b.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('b.status')
      .getRawMany<{ status: string; count: string }>();
    const byStatus: Record<string, number> = {};
    for (const r of statusRows) byStatus[r.status] = this.num(r.count);

    const batches = await base()
      .select(['b.id', 'b.batchId', 'b.sessionId', 'b.status', 'b.progress', 'b.results', 'b.createdAt', 'b.startedAt', 'b.completedAt'])
      .orderBy('b.createdAt', 'DESC')
      .take(limit)
      .skip(offset)
      .getMany();

    const names = new Map((await this.sessionRepo.find()).map(s => [s.id, s.name]));
    const data = [];
    let successful = 0;
    let withFailures = 0;
    let failedCampaigns = 0;
    for (const b of batches) {
      const results = Array.isArray(b.results) ? b.results : [];
      const total = b.progress?.total ?? results.length;
      const sent = b.progress?.sent ?? results.filter(r => r.status === 'sent').length;
      const failed = b.progress?.failed ?? results.filter(r => r.status === 'failed').length;
      const ids = results.filter(r => r.status === 'sent' && r.messageId).map(r => r.messageId as string);
      let delivered = 0;
      let read = 0;
      for (let i = 0; i < ids.length; i += ID_CHUNK) {
        const rows = await this.messageRepo
          .createQueryBuilder('m')
          .select('m.status', 'status')
          .addSelect('COUNT(*)', 'count')
          .where('m.sessionId = :sid', { sid: b.sessionId })
          .andWhere('m.waMessageId IN (:...ids)', { ids: ids.slice(i, i + ID_CHUNK) })
          .groupBy('m.status')
          .getRawMany<{ status: string; count: string }>();
        for (const r of rows) {
          if (r.status === 'delivered' || r.status === 'read') delivered += this.num(r.count);
          if (r.status === 'read') read += this.num(r.count);
        }
      }
      const outcome =
        b.status === 'failed' || (total > 0 && sent === 0 && failed > 0)
          ? 'failed'
          : b.status === 'completed' && failed === 0
            ? 'successful'
            : b.status === 'completed'
              ? 'completed_with_failures'
              : b.status;
      if (outcome === 'successful') successful++;
      else if (outcome === 'completed_with_failures') withFailures++;
      else if (outcome === 'failed') failedCampaigns++;
      data.push({
        batchId: b.batchId,
        sessionId: b.sessionId,
        sessionName: names.get(b.sessionId) ?? 'Unknown',
        status: b.status,
        outcome,
        createdAt: b.createdAt,
        completedAt: b.completedAt,
        recipients: total,
        submitted: sent,
        delivered,
        read,
        failed,
        pending: b.progress?.pending ?? 0,
      });
    }
    return {
      totalCampaigns: Object.values(byStatus).reduce((s, n) => s + n, 0),
      byStatus,
      pageOutcomes: { successful, completedWithFailures: withFailures, failed: failedCampaigns },
      limit,
      offset,
      data,
    };
  }
}