import { fmtDate, fmtTime } from '../utils/time';
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowUpDown, ChevronDown, Info, Loader2 } from 'lucide-react';
import { misApi } from '../services/api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { escapeCsvCell } from '../utils/csv';
import './MIS.css';

type Counts = {
  attempted: number;
  submitted: number;
  submittedOnly: number;
  delivered: number;
  read: number;
  failed: number;
  pending: number;
};
type Summary = {
  range: { from: string; to: string };
  totals: Counts & { recipients: number };
  messageTypes: { media: number; text: number; other: number; templates: number | null };
  byType: Record<string, number>;
  bySession: Array<Counts & { sessionId: string; name: string }>;
  daily: Array<Counts & { period: string }>;
  monthly: Array<Counts & { period: string }>;
  notes: string[];
};
type Campaigns = {
  totalCampaigns: number;
  byStatus: Record<string, number>;
  data: Array<{
    batchId: string;
    sessionName: string;
    status: string;
    outcome: string;
    createdAt: string;
    recipients: number;
    submitted: number;
    delivered: number;
    read: number;
    failed: number;
    pending: number;
  }>;
};
type Recipients = { total: number; data: Array<Counts & { chatId: string; lastAt: string }> };

type Row = Record<string, string | number>;
type DetailRow = {
  id: string;
  createdAt: string;
  sessionId: string;
  sessionName: string;
  chatId: string;
  type: string;
  body: string;
  status: string;
  mediaMimetype: string | null;
  fileName: string | null;
  hasMedia: boolean;
  campaignId: string | null;
  messageId: string | null;
};
type Col = { h: string; k: string };
type Report = { title: string; cols: Col[]; rows: Row[]; sums: string[]; total?: number };
type ReportId = 'daily' | 'monthly' | 'types' | 'status' | 'sessions' | 'campaigns' | 'recipients';
type Quick = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'custom';
type Filters = { start: string; end: string; sessionId: string; type: string; status: string };

const GROUPS: Array<{ label: string; items: Array<[ReportId, string]> }> = [
  { label: 'Messages', items: [['daily', 'Daily'], ['monthly', 'Monthly']] },
  { label: 'Type', items: [['types', 'By message type']] },
  { label: 'Status', items: [['status', 'By status']] },
  { label: 'Sessions', items: [['sessions', 'By session']] },
  { label: 'Campaigns', items: [['campaigns', 'Campaign list']] },
  { label: 'Recipients', items: [['recipients', 'Recipient list']] },
];

const OUTCOME: Record<string, string> = {
  successful: 'Completed (all submitted)',
  completed_with_failures: 'Completed with failures',
  failed: 'Failed',
  paused: 'Paused',
};

const COUNT_COLS: Col[] = [
  { h: 'Attempted', k: 'attempted' },
  { h: 'Submitted', k: 'submitted' },
  { h: 'Submitted only (no receipt)', k: 'submittedOnly' },
  { h: 'Delivered*', k: 'delivered' },
  { h: 'Read*', k: 'read' },
  { h: 'Failed', k: 'failed' },
  { h: 'Pending', k: 'pending' },
];
const COUNT_SUMS = ['submitted', 'delivered', 'failed'];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 200];

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
};
const toRows = (a: object[] | undefined): Row[] => (a ?? []).map(x => ({ ...x }) as unknown as Row);

/** Display-only date conversion. Never touches the underlying value used for sorting, export data, or API calls. */
function dmy(ymdStr: string): string {
  const parts = ymdStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : ymdStr;
}

/** Display-only cell formatter: converts a YYYY-MM-DD or YYYY-MM 'period' value to DD/MM/YYYY or MM/YYYY.
 *  Every other column is returned unchanged. Used identically on screen, in CSV and in Excel export, so
 *  what the person sees matches what they export and print. */
function formatCell(key: string, value: string | number): string | number {
  if (key !== 'period') return value;
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, mo, d] = s.split('-');
    return `${d}/${mo}/${y}`;
  }
  if (/^\d{4}-\d{2}$/.test(s)) {
    const [y, mo] = s.split('-');
    return `${mo}/${y}`;
  }
  return value;
}

function quickDates(p: Quick): [string, string] {
  const n = new Date();
  const y = n.getFullYear();
  const m = n.getMonth();
  const d = n.getDate();
  const today = new Date(y, m, d);
  switch (p) {
    case 'today': return [ymd(today), ymd(today)];
    case 'yesterday': { const v = new Date(y, m, d - 1); return [ymd(v), ymd(v)]; }
    case '7d': return [ymd(new Date(y, m, d - 6)), ymd(today)];
    case 'month': return [ymd(new Date(y, m, 1)), ymd(today)];
    case 'lastMonth': return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
    default: return [ymd(new Date(y, m, d - 29)), ymd(today)];
  }
}

const INITIAL = quickDates('30d');

export function MIS() {
  useDocumentTitle('MIS Reports');
  const [quick, setQuick] = useState<Quick>('30d');
  const [draft, setDraft] = useState<Filters>({ start: INITIAL[0], end: INITIAL[1], sessionId: '', type: '', status: '' });
  const [applied, setApplied] = useState<Filters>(draft);
  const [report, setReport] = useState<ReportId>('daily');
  const [openGroup, setOpenGroup] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [detailType, setDetailType] = useState<string | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [detailSize, setDetailSize] = useState(25);
  const [detailSearch, setDetailSearch] = useState('');
  const [detailQuery, setDetailQuery] = useState('');
  const [detail, setDetail] = useState<{ total: number; data: DetailRow[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [viewRow, setViewRow] = useState<DetailRow | null>(null);
  const detailTotal = detail?.total ?? 0;
  const detailPages = Math.max(1, Math.ceil(detailTotal / detailSize));
  const detailSafePage = Math.min(detailPage, detailPages);

  const openDetail = (type: string) => {
    setDetail(null);
    setDetailError('');
    setDetailSearch('');
    setDetailQuery('');
    setDetailPage(1);
    setDetailType(type);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDetailQuery(detailSearch.trim());
      setDetailPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [detailSearch]);

  useEffect(() => {
    if (detailType === null) return;
    let cancelled = false;
    setDetailLoading(true);
    setDetailError('');
    const [ey, em, ed] = applied.end.split('-').map(Number);
    misApi
      .get<{ total: number; data: DetailRow[] }>('messages', {
        from: new Date(applied.start + 'T00:00:00').toISOString(),
        to: new Date(ey, em - 1, ed + 1).toISOString(),
        sessionId: applied.sessionId,
        status: applied.status,
        type: detailType,
        search: detailQuery,
        limit: detailSize,
        offset: (detailPage - 1) * detailSize,
      })
      .then(res => {
        if (!cancelled) setDetail(res);
      })
      .catch(err => {
        if (!cancelled) setDetailError(err instanceof Error ? err.message : 'Failed to load messages');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailType, detailPage, detailSize, detailQuery, applied]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [campaigns, setCampaigns] = useState<Campaigns | null>(null);
  const [recipients, setRecipients] = useState<Recipients | null>(null);
  const [sessionOpts, setSessionOpts] = useState<Array<{ id: string; name: string }>>([]);
  const [, setTypeOpts] = useState<string[]>([]);

  const upd = (p: Partial<Filters>) => setDraft(d => ({ ...d, ...p }));

  const load = useCallback(async () => {
    const f = applied;
    if (!f.start || !f.end || f.start > f.end) {
      setError('Choose a valid start and end date.');
      setLoading(false);
      return;
    }
    const [ey, em, ed] = f.end.split('-').map(Number);
    const from = new Date(f.start + 'T00:00:00');
    const to = new Date(ey, em - 1, ed + 1);
    const base = {
      from: from.toISOString(),
      to: to.toISOString(),
      sessionId: f.sessionId,
      tzOffsetMinutes: -new Date().getTimezoneOffset(),
    };
    setLoading(true);
    setError('');
    try {
      const [s, c, r] = await Promise.all([
        misApi.get<Summary>('summary', { ...base, type: f.type, status: f.status }),
        misApi.get<Campaigns>('campaigns', base),
        misApi.get<Recipients>('recipients', { ...base, type: f.type, status: f.status, limit: 100 }),
      ]);
      setSummary(s);
      setCampaigns(c);
      setRecipients(r);
      if (!f.sessionId) setSessionOpts(s.bySession.map(x => ({ id: x.sessionId, name: x.name })));
      if (!f.type) setTypeOpts(Object.keys(s.byType));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the report');
    } finally {
      setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!openGroup) return;
    const close = () => setOpenGroup('');
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [openGroup]);

  const t = summary?.totals;
  const statusRows: Array<[string, number, string]> = t
    ? [
        ['Attempted', t.attempted, ''],
        ['Submitted to WhatsApp', t.submitted, 'Handed to WhatsApp. Not proof of delivery.'],
        ['Submitted only', t.submittedOnly, 'No delivery receipt stored.'],
        ['Delivered*', t.delivered, 'Stored receipts only; a minimum.'],
        ['Read*', t.read, 'Stored receipts only; a minimum.'],
        ['Failed', t.failed, ''],
        ['Pending', t.pending, ''],
      ]
    : [];

  const reports: Record<ReportId, Report> = {
    daily: { title: 'Daily Messages', cols: [{ h: 'Date', k: 'period' }, ...COUNT_COLS], rows: toRows(summary?.daily), sums: COUNT_SUMS },
    monthly: { title: 'Monthly Messages', cols: [{ h: 'Month', k: 'period' }, ...COUNT_COLS], rows: toRows(summary?.monthly), sums: COUNT_SUMS },
    types: {
      title: 'Messages by Type',
      cols: [{ h: 'Message type', k: 'type' }, { h: 'Messages', k: 'count' }],
      rows: Object.entries(summary?.byType ?? {}).map(([type, count]) => ({ type, count })),
      sums: ['count'],
    },
    status: {
      title: 'Messages by Status',
      cols: [{ h: 'Status', k: 'label' }, { h: 'Count', k: 'value' }, { h: 'Note', k: 'hint' }],
      rows: statusRows.map(([label, value, hint]) => ({ label, value, hint })),
      sums: ['value'],
    },
    sessions: { title: 'Messages by Session', cols: [{ h: 'Session', k: 'name' }, ...COUNT_COLS], rows: toRows(summary?.bySession), sums: COUNT_SUMS },
    campaigns: {
      title: 'Campaigns',
      cols: [
        { h: 'Campaign', k: 'batchId' },
        { h: 'Session', k: 'sessionName' },
        { h: 'Created', k: 'created' },
        { h: 'Result', k: 'result' },
        { h: 'Recipients', k: 'recipients' },
        { h: 'Submitted', k: 'submitted' },
        { h: 'Delivered*', k: 'delivered' },
        { h: 'Read*', k: 'read' },
        { h: 'Failed', k: 'failed' },
        { h: 'Pending', k: 'pending' },
      ],
      rows: toRows((campaigns?.data ?? []).map(c => ({ ...c, created: stamp(c.createdAt), result: OUTCOME[c.outcome] ?? c.outcome }))),
      sums: ['recipients', 'submitted', 'failed'],
    },
    recipients: {
      title: 'Recipients',
      cols: [{ h: 'Recipient', k: 'chatId' }, { h: 'Last message', k: 'last' }, ...COUNT_COLS],
      rows: toRows((recipients?.data ?? []).map(r => ({ ...r, last: stamp(r.lastAt) }))),
      sums: COUNT_SUMS,
      total: recipients?.total,
    },
  };

  const cur = reports[report];
  const q = search.trim().toLowerCase();
  const filtered = cur.rows.filter(r => !q || cur.cols.some(c => String(r[c.k]).toLowerCase().includes(q)));
  const sorted = [...filtered].sort((a, b) => {
    if (!sort) return 0;
    const va = a[sort.k];
    const vb = b[sort.k];
    const d = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
    return d * sort.dir;
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const view = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const chips: Array<[string, number]> = [['Records', cur.total ?? cur.rows.length]];
  for (const key of cur.sums) {
    const col = cur.cols.find(c => c.k === key);
    if (col) chips.push([col.h, cur.rows.reduce((s, r) => s + (Number(r[key]) || 0), 0)]);
  }

  const pickReport = (id: ReportId) => {
    setDetailType(null);
    setReport(id);
    setSearch('');
    setSort(null);
    setPage(1);
    setOpenGroup('');
  };
  const onSort = (k: string) => {
    setSort(s => (s && s.k === k ? { k, dir: s.dir === 1 ? -1 : 1 } : { k, dir: 1 }));
    setPage(1);
  };
  const onSearch = (v: string) => {
    setSearch(v);
    setPage(1);
  };
  const onPageSize = (n: number) => {
    setPageSize(n);
    setPage(1);
  };

  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const day = ymd(new Date());
  const exportCsv = () => {
    const lines = [cur.cols.map(c => escapeCsvCell(c.h)).join(',')];
    for (const r of sorted) lines.push(cur.cols.map(c => escapeCsvCell(formatCell(c.k, r[c.k]))).join(','));
    download(new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), `mis-${report}-${day}.csv`);
  };
  const exportXlsx = async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    (Object.keys(reports) as ReportId[]).forEach(id => {
      const rp = reports[id];
      const aoa = [rp.cols.map(c => c.h), ...rp.rows.map(r => rp.cols.map(c => formatCell(c.k, r[c.k])))];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), rp.title);
    });
    XLSX.writeFile(wb, `mis-report-${day}.xlsx`);
  };

  const infoText = summary
    ? `${summary.notes.join(' ')} Type and status filters apply to message figures; campaign figures use the dates and session only. Campaigns show the latest 50.`
    : '';

  return (
    <div className="mis-page">
      <h1 className="mis-title">MIS Reports</h1>
      <div className="mis-print-only mis-print-filters">
        <div>Period: {dmy(applied.start)}{' \u2013 '}{dmy(applied.end)}</div>
        {applied.sessionId && <div>Session: {sessionOpts.find(s => s.id === applied.sessionId)?.name ?? applied.sessionId}</div>}
        <div>Printed: {stamp(new Date().toISOString())}</div>
      </div>

      <div className="mis-filters">
        <label className="mis-field">
          <span>Session</span>
          <select value={draft.sessionId} onChange={e => upd({ sessionId: e.target.value })}>
            <option value="">All sessions</option>
            {sessionOpts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="mis-field">
          <span>Start</span>
          <input type="date" value={draft.start} onChange={e => { setQuick('custom'); upd({ start: e.target.value }); }} />
        </label>
        <label className="mis-field">
          <span>Quick</span>
          <select
            value={quick}
            onChange={e => {
              const v = e.target.value as Quick;
              setQuick(v);
              if (v !== 'custom') {
                const [s, en] = quickDates(v);
                upd({ start: s, end: en });
              }
            }}
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="month">Current month</option>
            <option value="lastMonth">Previous month</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        <label className="mis-field">
          <span>End</span>
          <input type="date" value={draft.end} onChange={e => { setQuick('custom'); upd({ end: e.target.value }); }} />
        </label>
        <button type="button" className="mis-go" onClick={() => setApplied({ ...draft })} disabled={loading}>Go</button>
        {loading && summary && <Loader2 className="animate-spin" size={18} />}
        <span className="mis-info" title={infoText}><Info size={18} /></span>
      </div>

      <div className="mis-groups">
        {GROUPS.map(g => (
          <div className="mis-group" key={g.label}>
            <button
              type="button"
              className={g.items.some(i => i[0] === report) ? 'active' : ''}
              onClick={e => { e.stopPropagation(); setOpenGroup(openGroup === g.label ? '' : g.label); }}
            >
              {g.label} <ChevronDown size={14} />
            </button>
            {openGroup === g.label && (
              <div className="mis-menu">
                {g.items.map(([id, label]) => (
                  <button type="button" key={id} className={id === report ? 'active' : ''} onClick={() => pickReport(id)}>{label}</button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {error && <div className="error-banner" role="alert"><AlertCircle size={20} /><span className="error-banner-text">{error}</span></div>}
      {loading && !summary && <div className="mis-loading"><Loader2 className="animate-spin" size={28} /></div>}

      {detailType !== null && (
        <div className="mis-detail">
          {viewRow && (
            <div className="mis-modal-backdrop" onClick={() => setViewRow(null)}>
              <div className="mis-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                <h3 className="mis-modal-title">Message details</h3>
                <div className="mis-modal-meta">
                  Type: {viewRow.type} | Status: {viewRow.status}
                  {viewRow.mediaMimetype ? ' | Media: ' + viewRow.mediaMimetype : ''}
                  {(viewRow as DetailRow & { fileName?: string | null }).fileName ? ' | File: ' + (viewRow as DetailRow & { fileName?: string | null }).fileName : ''}
                </div>
                <pre className="mis-modal-body">{viewRow.body}</pre>
                <div className="mis-modal-foot">
                  <button type="button" className="mis-btn green" onClick={() => setViewRow(null)}>Close</button>
                </div>
              </div>
            </div>
          )}
          <div className="mis-head">
            <span className="mis-range">{dmy(applied.start)} - {dmy(applied.end)}</span>
            <h2 className="mis-report-title">Messages: {detailType}</h2>
            <span className="mis-actions">
              <button type="button" className="mis-btn purple" onClick={() => window.print()}>Print</button>
              <button type="button" className="mis-btn green" onClick={() => setDetailType(null)}>Back to MIS Report</button>
            </span>
          </div>
          <div className="mis-chips">
            <span className="mis-chip">Total <b>{detail ? detail.total : '...'}</b></span>
          </div>
          <div className="mis-toolbar">
            <label className="mis-pagesize">
              <span>Show</span>
              <select value={detailSize} onChange={e => { setDetailSize(Number(e.target.value)); setDetailPage(1); }}>
                {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <span>entries</span>
            </label>
            <input
              type="search"
              placeholder="Search ..."
              value={detailSearch}
              onChange={e => setDetailSearch(e.target.value)}
              aria-label="Search messages"
              className="mis-search"
            />
          </div>
          {detailError && <div className="error-banner" role="alert"><AlertCircle size={20} /><span className="error-banner-text">{detailError}</span></div>}
          <div className="mis-table-wrap">
            <table className="mis-table">
              <thead>
                <tr>
                  <th className="num">S.No</th>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Session</th>
                  <th>Recipient</th>
                  <th>Type</th>
                  <th>Message / caption</th>
                  <th>Media</th>
                  <th>Status</th>
                  <th>Campaign</th>
                </tr>
              </thead>
              <tbody>
                {detailLoading && !detail ? (
                  <tr><td colSpan={10}>Loading...</td></tr>
                ) : !detail || detail.data.length === 0 ? (
                  <tr><td colSpan={10}>No messages for these filters.</td></tr>
                ) : (
                  detail.data.map((r, i) => (
                    <tr key={r.id}>
                      <td className="num">{(detailSafePage - 1) * detailSize + i + 1}</td>
                      <td>{fmtDate(new Date(r.createdAt))}</td>
                      <td>{fmtTime(new Date(r.createdAt))}</td>
                      <td>{r.sessionName}</td>
                      <td>{r.chatId}</td>
                      <td>{r.type}</td>
                      <td>{r.body ? <button type="button" className="mis-view-btn" onClick={() => setViewRow(r)}>View</button> : '-'}</td>
                      <td>{r.hasMedia ? (r.fileName ?? r.mediaMimetype ?? 'media') : ''}</td>
                      <td>{r.status}</td>
                      <td>{r.campaignId ?? ''}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="mis-pagination">
            <span className="mis-range-info">
              Showing {detailTotal === 0 ? 0 : (detailSafePage - 1) * detailSize + 1} to {Math.min(detailSafePage * detailSize, detailTotal)} of {detailTotal} entries
            </span>
            <div className="mis-pages">
              <button type="button" disabled={detailSafePage <= 1} onClick={() => setDetailPage(p => Math.max(1, p - 1))}>Prev</button>
              <span className="mis-page-info">Page {detailSafePage} of {detailPages}</span>
              <button type="button" disabled={detailSafePage >= detailPages} onClick={() => setDetailPage(p => Math.min(detailPages, p + 1))}>Next</button>
            </div>
          </div>
        </div>
      )}

      {summary && detailType === null && (
        <>
          <div className="mis-head">
            <span className="mis-range">{dmy(applied.start)} - {dmy(applied.end)}</span>
            <h2 className="mis-report-title">{cur.title}</h2>
            <span className="mis-actions">
              <button type="button" className="mis-btn green" onClick={exportCsv} disabled={!sorted.length}>Export As CSV</button>
              <button type="button" className="mis-btn green" onClick={() => void exportXlsx()}>Export As Excel</button>
              <button type="button" className="mis-btn purple" onClick={() => window.print()}>Print</button>
            </span>
          </div>

          <div className="mis-chips">
            {chips.map(([label, value]) => (
              <span className="mis-chip" key={label}>{label} <b>{value}</b></span>
            ))}
          </div>

          <div className="mis-toolbar">
            <label className="mis-pagesize">
              <span>Show</span>
              <select value={pageSize} onChange={e => onPageSize(Number(e.target.value))}>
                {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <span>entries</span>
            </label>
            <input type="search" placeholder="Search ..." value={search} onChange={e => onSearch(e.target.value)} aria-label="Search" className="mis-search" />
          </div>
          <div className="mis-table-wrap">
            <table className="mis-table">
              <thead>
                <tr>
                  <th className="num">S.No</th>
                  {cur.cols.map(c => (
                    <th key={c.k} onClick={() => onSort(c.k)}>
                      {c.h} <ArrowUpDown size={11} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.length === 0 ? (
                  <tr><td colSpan={cur.cols.length + 1}>No records for these filters.</td></tr>
                ) : (
                  view.map((r, i) => (
                    <tr key={i}>
                      <td className="num">{(safePage - 1) * pageSize + i + 1}</td>
                      {cur.cols.map(c => (
                        <td key={c.k} className={typeof r[c.k] === 'number' ? 'num' : ''}>
                          {report === 'types' && c.k === 'count' && Number(r[c.k]) > 0 ? (
                            <button
                              type="button"
                              className="mis-count-link"
                              title="Show these messages"
                              onClick={() => openDetail(String(r.type))}
                            >
                              {formatCell(c.k, r[c.k])}
                            </button>
                          ) : (
                            formatCell(c.k, r[c.k])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mis-print-only">
            <table className="mis-table">
              <thead>
                <tr>
                  <th className="num">S.No</th>
                  {cur.cols.map(c => (
                    <th key={c.k}>{c.h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 ? (
                  <tr><td colSpan={cur.cols.length + 1}>No records for these filters.</td></tr>
                ) : (
                  sorted.map((r, i) => (
                    <tr key={i}>
                      <td className="num">{i + 1}</td>
                      {cur.cols.map(c => <td key={c.k} className={typeof r[c.k] === 'number' ? 'num' : ''}>{formatCell(c.k, r[c.k])}</td>)}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mis-pagination">
            <span className="mis-range-info">
              Showing {sorted.length === 0 ? 0 : (safePage - 1) * pageSize + 1} to {Math.min(safePage * pageSize, sorted.length)} of {sorted.length} entries
            </span>
            <div className="mis-pages">
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Prev</button>
              <span className="mis-page-info">Page {safePage} of {totalPages}</span>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next</button>
            </div>
          </div>

          {report === 'recipients' && recipients && recipients.total > recipients.data.length && (
            <p className="mis-note">Showing the first {recipients.data.length} of {recipients.total} recipients.</p>
          )}
          <p className="mis-note">* Delivered and Read count only stored receipts, so they are minimums.</p>
        </>
      )}
    </div>
  );
}