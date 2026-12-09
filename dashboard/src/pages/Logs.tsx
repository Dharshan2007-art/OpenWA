import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  FileText,
  Filter,
  Loader2,
  Search,
} from 'lucide-react';
import type { AuditLog } from '../services/api';
import { auditApi } from '../services/api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useToast } from '../hooks/useToast';
import { useLogsQuery } from '../hooks/queries';
import { PageHeader } from '../components/PageHeader';
import { fetchAllPages } from '../utils/fetchAllPages';
import { escapeCsvCell } from '../utils/csv';
import { scheduleObjectUrlRevoke } from '../utils/objectUrl';
import { fmtDate, fmtDateTime, fmtTime } from '../utils/time';
import './Logs.css';

type SortKey = 'sno' | 'date' | 'time' | 'action' | 'session' | 'apiKey' | 'ip';
type Row = { log: AuditLog; n: number };

function sortValue(row: Row, key: SortKey): number | string {
  const log = row.log;
  const d = new Date(log.createdAt);
  switch (key) {
    case 'sno':
      return row.n;
    case 'date':
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    case 'time':
      return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    case 'action':
      return String(log.action || '').toLowerCase();
    case 'session':
      return String(log.sessionName || log.sessionId || '').toLowerCase();
    case 'apiKey':
      return String(log.apiKeyName || '').toLowerCase();
    default:
      return String(log.ipAddress || '');
  }
}

export function Logs() {
  const { t } = useTranslation();
  const toast = useToast();

  useDocumentTitle(t('logs.title'));

  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [allLogs, setAllLogs] = useState<AuditLog[] | null>(null);
  const [allLoading, setAllLoading] = useState(false);
  const [allError, setAllError] = useState(false);

  const q = searchQuery.trim().toLowerCase();
  const needAll = q !== '' || sort !== null;
  const severityParam = severityFilter !== 'all' ? severityFilter : undefined;

  const { data, isLoading: loading, isError: logsError } = useLogsQuery({
    severity: severityParam,
    page,
    limit: pageSize,
  });
  const logs: AuditLog[] = data?.data ?? [];

  useEffect(() => {
    if (!needAll) return;
    let cancelled = false;
    setAllLoading(true);
    setAllError(false);
    setAllLogs(null);
    fetchAllPages<AuditLog>((fetchLimit, offset) =>
      auditApi.list({ severity: severityParam, limit: fetchLimit, offset })
    )
      .then(result => {
        if (cancelled) return;
        setAllLogs([...new Map(result.items.map(log => [log.id, log])).values()]);
      })
      .catch(() => {
        if (!cancelled) setAllError(true);
      })
      .finally(() => {
        if (!cancelled) setAllLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needAll, severityParam]);

  const matches = (log: AuditLog) =>
    !q ||
    [log.action, log.errorMessage, log.sessionName, log.sessionId, log.apiKeyName, log.ipAddress].some(v =>
      String(v ?? '').toLowerCase().includes(q)
    );

  const build = (list: AuditLog[], offset: number): Row[] => {
    const rows: Row[] = list
      .filter(log => (severityFilter === 'all' || log.severity === severityFilter) && matches(log))
      .map((log, i) => ({ log, n: offset + i + 1 }));
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      const d =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), undefined, { numeric: true });
      return d * sort.dir;
    });
  };

  const rows = needAll ? build(allLogs ?? [], 0) : build(logs, (page - 1) * pageSize);
  const total = needAll ? rows.length : (data?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const curPage = needAll ? Math.min(page, totalPages) : page;
  const pageRows = needAll ? rows.slice((curPage - 1) * pageSize, curPage * pageSize) : rows;
  const startN = total === 0 ? 0 : (curPage - 1) * pageSize + 1;
  const endN = total === 0 ? 0 : Math.min(curPage * pageSize, total);

  const hasError = needAll ? allError : logsError;
  const isLoading = !hasError && (needAll ? allLoading || allLogs === null : loading && logs.length === 0);
  const hasSearch = q !== '';
  const hasSeverityFilter = severityFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setSeverityFilter('all');
    setSort(null);
    setPage(1);
  };

  const onSort = (key: SortKey) => {
    setSort(s => (s && s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
    setPage(1);
  };

  const columns: Array<[SortKey, string]> = [
    ['sno', 'S.No.'],
    ['date', 'Date'],
    ['time', 'Time'],
    ['action', t('logs.columns.action')],
    ['session', t('logs.columns.session')],
    ['apiKey', t('logs.columns.apiKey')],
    ['ip', t('logs.columns.ip')],
  ];

  const buildCsv = (list: AuditLog[]): string => {
    const headers = ['timestamp', 'action', 'severity', 'session', 'apiKey', 'ip', 'method', 'path', 'statusCode', 'errorMessage'];
    const lines = list.map(log =>
      [
        log.createdAt,
        log.action,
        log.severity,
        log.sessionName || log.sessionId || '',
        log.apiKeyName || log.apiKeyId || '',
        log.ipAddress,
        log.method,
        log.path,
        log.statusCode,
        log.errorMessage,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return [headers.join(','), ...lines].join('\n');
  };

  const download = (csv: string) => {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openwa-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    scheduleObjectUrlRevoke(url);
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const result = await fetchAllPages<AuditLog>((fetchLimit, offset) =>
        auditApi.list({ severity: severityParam, limit: fetchLimit, offset })
      );
      const unique = [...new Map(result.items.map(log => [log.id, log])).values()];
      const exportRows = build(unique, 0).map(r => r.log);
      if (exportRows.length === 0) {
        toast.info(t('logs.exportNoMatches'));
        return;
      }
      download(buildCsv(exportRows));
    } catch (err) {
      toast.error(t('logs.exportFailed'), err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="logs-page">
      <PageHeader title={t('logs.title')} subtitle={t('logs.subtitle')} />

      {hasError && (
        <div className="error-banner" role="alert">
          <AlertCircle size={20} />
          <span className="error-banner-text">{t('dashboard.loadError')}</span>
        </div>
      )}

      <div className="logs-toolbar">
        <div className="logs-toolbar-left">
          <label className="logs-entries">
            Show
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            entries
          </label>

          <div className="filter-group">
            <Filter size={16} />
            <select
              value={severityFilter}
              onChange={e => {
                setSeverityFilter(e.target.value);
                setPage(1);
              }}
              aria-label={t('logs.columns.severity')}
            >
              <option value="all">{t('logs.severity.all')}</option>
              <option value="info">{t('logs.severity.info')}</option>
              <option value="warn">{t('logs.severity.warn')}</option>
              <option value="error">{t('logs.severity.error')}</option>
            </select>
          </div>
        </div>

        <div className="logs-toolbar-right">
          <div className="search-input">
            <Search size={18} />
            <input
              type="text"
              placeholder={t('logs.searchPlaceholder')}
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <button className="btn-secondary" onClick={() => void handleExportCsv()} disabled={exporting || total === 0}>
            {exporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
            {t('logs.exportCsv')}
          </button>
        </div>
      </div>

      <div className="lg-table-wrap">
        <table className="lg-table">
          <thead>
            <tr>
              {columns.map(([key, label]) => {
                const active = sort?.key === key;
                return (
                  <th
                    key={key}
                    onClick={() => onSort(key)}
                    aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                  >
                    {label}{' '}
                    {active ? (
                      sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                    ) : (
                      <ArrowUpDown size={12} className="lg-sort-idle" />
                    )}
                  </th>
                );
              })}
              <th className="lg-nosort">{t('logs.columns.severity')}</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-table-state">
                    <Loader2 className="animate-spin" size={32} />
                  </div>
                </td>
              </tr>
            ) : hasError && pageRows.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-table-state">
                    <AlertCircle size={32} />
                  </div>
                </td>
              </tr>
            ) : pageRows.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-table-state">
                    <FileText size={48} strokeWidth={1} />
                    <h3>{hasSearch || hasSeverityFilter ? t('logs.empty.filteredTitle') : t('logs.empty.title')}</h3>
                    <p>
                      {hasSearch || hasSeverityFilter
                        ? t('logs.empty.filteredDescription')
                        : t('logs.empty.description')}
                    </p>
                    {(hasSearch || hasSeverityFilter) && (
                      <button type="button" className="btn-secondary" onClick={resetFilters}>
                        Clear all filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              pageRows.map(({ log, n }) => (
                <tr key={log.id}>
                  <td>{n}</td>
                  <td>{fmtDate(new Date(log.createdAt))}</td>
                  <td>{fmtTime(new Date(log.createdAt))}</td>
                  <td>
                    {log.action}
                    {log.errorMessage && <span className="lg-msg">{log.errorMessage}</span>}
                  </td>
                  <td title={log.sessionName || log.sessionId || undefined}>{log.sessionName || log.sessionId || '\u2014'}</td>
                  <td title={log.apiKeyName || undefined}>{log.apiKeyName || '\u2014'}</td>
                  <td title={log.ipAddress || undefined}>{log.ipAddress || '\u2014'}</td>
                  <td>
                    <span
                      className={`severity-badge ${log.severity} severity-badge-btn`}
                      role="button"
                      tabIndex={0}
                      title="Click to see details"
                      onClick={() => setSelectedLog(log)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedLog(log);
                        }
                      }}
                    >
                      {t(`logs.severity.${log.severity}`)}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="lg-footer">
        <span className="lg-info">
          Showing {startN} to {endN} of {total} entries
        </span>
        <div className="lg-pager">
          <button type="button" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>
            {t('common.previous')}
          </button>
          <span className="lg-page-now">
            Page {curPage} of {totalPages}
          </span>
          <button type="button" disabled={curPage >= totalPages} onClick={() => setPage(curPage + 1)}>
            {t('common.next')}
          </button>
        </div>
      </div>

      {selectedLog && (
        <div className="log-detail-overlay" onClick={() => setSelectedLog(null)}>
          <div
            className="log-detail-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Log details"
            onClick={e => e.stopPropagation()}
          >
            <div className="log-detail-head">
              <h3>{selectedLog.action}</h3>
              <span className={`severity-badge ${selectedLog.severity}`}>{t(`logs.severity.${selectedLog.severity}`)}</span>
            </div>
            <dl className="log-detail-grid">
              <dt>Time</dt>
              <dd>{fmtDateTime(new Date(selectedLog.createdAt))}</dd>
              <dt>Session</dt>
              <dd>{selectedLog.sessionName || selectedLog.sessionId || '-'}</dd>
              <dt>API key</dt>
              <dd>{selectedLog.apiKeyName || '-'}</dd>
              <dt>IP address</dt>
              <dd>{selectedLog.ipAddress || '-'}</dd>
              <dt>Request</dt>
              <dd>{selectedLog.method || selectedLog.path ? `${selectedLog.method ?? ''} ${selectedLog.path ?? ''}` : '-'}</dd>
              <dt>Status code</dt>
              <dd>{selectedLog.statusCode ?? '-'}</dd>
              <dt>{selectedLog.severity === 'warn' ? 'Warning' : selectedLog.severity === 'error' ? 'Error' : 'Message'}</dt>
              <dd>{selectedLog.errorMessage || 'No message was recorded for this entry.'}</dd>
            </dl>
            {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
              <pre className="log-detail-meta">{JSON.stringify(selectedLog.metadata, null, 2)}</pre>
            )}
            <div className="log-detail-actions">
              <button type="button" className="btn-secondary" onClick={() => setSelectedLog(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
