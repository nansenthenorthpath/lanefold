import { ArrowLeft, Download, FileUp } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/errors';
import type { BoardDetail } from '../board/board-cache';
import { useBoardDetail } from '../board/use-board-data';
import { Skeleton } from '../components/Skeleton';
import { ErrorState } from '../components/StateViews';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';
import { ForbiddenPage } from '../pages/ForbiddenPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { usePageTitle } from '../ui/hooks';
import { buildMapping, FIELDS, guessMapping, problems, type Field } from './import-model';
import {
  download,
  isFinished,
  uploadCsv,
  useCancelImport,
  useImport,
  useImportErrors,
  useStartImport,
  type ImportDto,
} from './use-imports';

const FIELD_LABEL: Record<Field, MessageKey> = {
  title: 'card.fieldTitle',
  description: 'card.description',
  column: 'board.column',
  assignee: 'card.assignee',
  priority: 'card.priority',
  deadline: 'card.deadline',
  labels: 'card.labels',
  externalId: 'import.field.externalId',
};

export function ImportPage() {
  const { t } = useI18n();
  usePageTitle(t('import.title'));
  const { boardId = '' } = useParams();
  const board = useBoardDetail(boardId);
  if (board.error instanceof ApiError && board.error.status === 403) return <ForbiddenPage />;
  if (board.error instanceof ApiError && board.error.status === 404) return <NotFoundPage />;
  if (board.isError)
    return <ErrorState title={t('board.error.title')} error={board.error} onRetry={() => void board.refetch()} />;
  if (board.isPending) return <Skeleton height={200} />;
  if (board.data.role !== 'OWNER') return <ForbiddenPage />;
  return <Flow board={board.data} />;
}

function Flow({ board }: { board: BoardDetail }) {
  const { t } = useI18n();
  const toast = useToast();
  const [importId, setImportId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const job = useImport(importId);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const created = await uploadCsv(board.id, file);
      setImportId(created.id);
    } catch (error) {
      toast.show(
        error instanceof ApiError && error.code === 'UNSUPPORTED_FILE'
          ? t('import.unsupported')
          : error instanceof ApiError && error.code === 'EMPTY_FILE'
            ? t('import.empty')
            : t('import.uploadFailed'),
        'error',
      );
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void pick(event.dataTransfer.files[0]);
  };

  const data = job.data;
  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('import.title')}</h1>
      <div className="screen__bar">
        <Link className="btn btn--sm btn--quiet" to={`/boards/${board.id}`}>
          <ArrowLeft size={14} aria-hidden="true" /> {board.name}
        </Link>
      </div>
      <div className="screen__body import">
        {!importId && (
          <div
            className={`dropzone${over ? ' is-over' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <FileUp size={22} aria-hidden="true" />
            <p className="dropzone__title">{t('import.drop')}</p>
            <p className="dropzone__hint">{t('import.limits')}</p>
            <input
              ref={input}
              id="import-file"
              type="file"
              accept=".csv,.txt,text/csv"
              className="visually-hidden"
              onChange={(event) => void pick(event.target.files?.[0])}
            />
            <label
              htmlFor="import-file"
              className="btn btn--primary"
              role="button"
              tabIndex={0}
              onKeyDown={(event) =>
                (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), input.current?.click())
              }
            >
              {uploading ? t('import.uploading') : t('import.choose')}
            </label>
          </div>
        )}
        {importId && job.isPending && <Skeleton height={160} />}
        {importId && job.isError && (
          <ErrorState title={t('import.loadFailed')} error={job.error} onRetry={() => void job.refetch()} />
        )}
        {data?.status === 'UPLOADED' && (
          <Mapping
            board={board}
            job={data}
            onStarted={() => void job.refetch()}
            onCancelled={() => setImportId(null)}
          />
        )}
        {data && ['QUEUED', 'RUNNING'].includes(data.status) && <Progress job={data} />}
        {data && isFinished(data.status) && <Result board={board} job={data} onAgain={() => setImportId(null)} />}
      </div>
    </div>
  );
}

function Mapping({
  board,
  job,
  onStarted,
  onCancelled,
}: {
  board: BoardDetail;
  job: ImportDto;
  onStarted: () => void;
  onCancelled: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [fields, setFields] = useState(() => guessMapping(job.headers));
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      board.customFields.map((field) => [
        field.key,
        job.headers.find(
          (header) =>
            header.trim().toLowerCase() === field.name.toLowerCase() || header.trim().toLowerCase() === field.key,
        ) ?? '',
      ]),
    ),
  );
  const [defaultColumn, setDefaultColumn] = useState('');
  const [update, setUpdate] = useState(false);
  const start = useStartImport(job.id);
  const cancel = useCancelImport(job.id);
  const issues = problems({ fields, custom }, defaultColumn, update);

  const submit = () => {
    start.mutate(
      {
        mapping: buildMapping({ fields, custom }),
        updateExisting: update,
        ...(defaultColumn ? { defaultColumnId: defaultColumn } : {}),
      },
      {
        onSuccess: onStarted,
        onError: (error) =>
          toast.show(
            error instanceof ApiError && error.code === 'TOO_MANY_ROWS'
              ? t('import.tooMany')
              : error instanceof ApiError && error.status !== 0 && error.status < 500
                ? error.message
                : t('error.generic'),
            'error',
          ),
      },
    );
  };

  const select = (value: string, onChange: (value: string) => void, label: string, id: string) => (
    <select
      id={id}
      className="select"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t('import.skip')}</option>
      {job.headers.map((header) => (
        <option key={header} value={header}>
          {header}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <section aria-labelledby="map-title">
        <h2 id="map-title" className="group-label">
          {t('import.mapTitle', { file: job.filename })}
        </h2>
        <div className="mapgrid">
          {FIELDS.map((field) => (
            <div key={field} className="mapgrid__row">
              <label htmlFor={`map-${field}`}>{t(FIELD_LABEL[field])}</label>
              {select(
                fields[field] ?? '',
                (value) => setFields((current) => ({ ...current, [field]: value || undefined })),
                t(FIELD_LABEL[field]),
                `map-${field}`,
              )}
            </div>
          ))}
          {board.customFields.map((field) => (
            <div key={field.key} className="mapgrid__row">
              <label htmlFor={`map-c-${field.key}`}>{field.name}</label>
              {select(
                custom[field.key] ?? '',
                (value) => setCustom((current) => ({ ...current, [field.key]: value })),
                field.name,
                `map-c-${field.key}`,
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="import__options">
        <div className="setting">
          <label htmlFor="default-column">{t('import.defaultColumn')}</label>
          <select
            id="default-column"
            className="select"
            value={defaultColumn}
            onChange={(event) => setDefaultColumn(event.target.value)}
          >
            <option value="">{t('import.noDefault')}</option>
            {board.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.name}
              </option>
            ))}
          </select>
          <p className="setting__hint">{t('import.defaultColumnHint')}</p>
        </div>
        <div className="setting setting--row">
          <label htmlFor="update-existing">{t('import.update')}</label>
          <input
            id="update-existing"
            type="checkbox"
            role="switch"
            className="switch"
            checked={update}
            onChange={(event) => setUpdate(event.target.checked)}
          />
        </div>
        {update && <p className="setting__hint">{t('import.updateHint')}</p>}
      </section>

      <section aria-labelledby="preview-title" className="import__preview">
        <h2 id="preview-title" className="group-label">
          {t('import.preview', { count: job.preview.length })}
        </h2>
        <div className="datatable" role="region" aria-label={t('import.previewLabel')} tabIndex={0}>
          <table>
            <thead>
              <tr>
                {job.headers.map((header) => (
                  <th key={header} scope="col">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {job.preview.map((row, index) => (
                <tr key={index}>
                  {job.headers.map((header, column) => (
                    <td key={header}>{row[column] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {issues.length > 0 && (
        <ul className="import__issues" role="status">
          {issues.map((issue) => (
            <li key={issue}>{t(`import.issue.${issue}`)}</li>
          ))}
        </ul>
      )}
      <div className="import__actions">
        <button
          type="button"
          className="btn btn--quiet"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate('keep', { onSuccess: onCancelled })}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={issues.length > 0 || start.isPending}
          onClick={submit}
        >
          {start.isPending ? t('import.starting') : t('import.start')}
        </button>
      </div>
    </>
  );
}

function Progress({ job }: { job: ImportDto }) {
  const { t } = useI18n();
  const cancel = useCancelImport(job.id);
  const [asking, setAsking] = useState(false);
  const stopping = cancel.isSuccess;
  return (
    <section className="import__progress" aria-live="polite">
      <h2 className="group-label">{stopping ? t('import.stopping') : t('import.running', { file: job.filename })}</h2>
      <progress className="bar" max={100} value={job.percent} aria-label={t('import.progress')} />
      <p className="num import__counts">
        {t('import.rows', { done: job.processedRows, total: job.totalRows ?? 0 })} ·{' '}
        {t('import.percent', { percent: job.percent })}
      </p>
      <p className="import__counts">
        {t('import.countsLive', { created: job.created, updated: job.updated, failed: job.failed })}
      </p>
      {!stopping && !asking && (
        <button type="button" className="btn" onClick={() => setAsking(true)}>
          {t('import.cancel')}
        </button>
      )}
      {asking && !stopping && (
        <div className="import__ask" role="group" aria-label={t('import.cancel')}>
          <p>{t('import.cancelAsk', { count: job.created })}</p>
          <button type="button" className="btn" onClick={() => cancel.mutate('keep')}>
            {t('import.keep')}
          </button>
          <button type="button" className="btn btn--danger" onClick={() => cancel.mutate('rollback')}>
            {t('import.rollback')}
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => setAsking(false)}>
            {t('import.continue')}
          </button>
        </div>
      )}
    </section>
  );
}

function Result({ board, job, onAgain }: { board: BoardDetail; job: ImportDto; onAgain: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const errors = useImportErrors(job.id, job.failed > 0);
  const saveErrors = () =>
    download(`/api/imports/${job.id}/errors.csv`, 'import-errors.csv').catch(() =>
      toast.show(t('error.generic'), 'error'),
    );
  const title =
    job.status === 'COMPLETED'
      ? t('import.done')
      : job.status === 'CANCELLED'
        ? t('import.cancelled')
        : job.status === 'ROLLED_BACK'
          ? t('import.rolledBack')
          : t('import.failed');
  return (
    <section aria-labelledby="result-title" className="import__result">
      <h2 id="result-title" className="group-label">
        {title}
      </h2>
      {job.error && (
        <p className="form-alert" role="alert">
          {job.error}
        </p>
      )}
      <dl className="stats">
        <div>
          <dt>{t('import.created')}</dt>
          <dd className="num">{job.created}</dd>
        </div>
        <div>
          <dt>{t('import.updated')}</dt>
          <dd className="num">{job.updated}</dd>
        </div>
        <div>
          <dt>{t('import.unchanged')}</dt>
          <dd className="num">{job.unchanged}</dd>
        </div>
        <div>
          <dt>{t('import.failedRows')}</dt>
          <dd className={`num${job.failed > 0 ? ' is-bad' : ''}`}>{job.failed}</dd>
        </div>
      </dl>
      {job.failed > 0 && (
        <>
          <div className="import__row">
            <h3 className="group-label">{t('import.errorsTitle')}</h3>
            <button type="button" className="btn btn--sm" onClick={() => void saveErrors()}>
              <Download size={14} aria-hidden="true" />
              {t('import.downloadErrors')}
            </button>
          </div>
          <div className="datatable" role="region" aria-label={t('import.errorsTitle')} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('import.col.row')}</th>
                  <th scope="col">{t('import.col.field')}</th>
                  <th scope="col">{t('import.col.reason')}</th>
                  <th scope="col">{t('import.col.values')}</th>
                </tr>
              </thead>
              <tbody>
                {(errors.data?.items ?? []).map((item, index) => (
                  <tr key={index}>
                    <td className="num">{item.row}</td>
                    <td>{item.field}</td>
                    <td>{item.reason}</td>
                    <td className="datatable__clip">{item.values.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {errors.data && errors.data.total > errors.data.items.length && (
            <p className="setting__hint">
              {t('import.errorsMore', { shown: errors.data.items.length, total: errors.data.total })}
            </p>
          )}
        </>
      )}
      <div className="import__actions">
        <button type="button" className="btn" onClick={onAgain}>
          {t('import.another')}
        </button>
        <Link className="btn btn--primary" to={`/boards/${board.id}`}>
          {t('import.openBoard')}
        </Link>
      </div>
    </section>
  );
}
