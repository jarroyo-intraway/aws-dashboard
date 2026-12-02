import { useMemo, useState, type ReactNode } from 'react';
import { Search, ArrowDownUp } from 'lucide-react';
import clsx from 'clsx';
import { EmptyState } from './ui';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  sortValue?: (row: T) => number | string;
  align?: 'right';
  className?: string;
}

/** Tabla con búsqueda de texto, filtro por estado y orden por columna. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchText,
  filter,
  initialSort,
  empty = 'No hay recursos que coincidan con la búsqueda.',
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  searchText: (r: T) => string;
  filter?: { label: string; options: Array<{ value: string; label: string }>; get: (r: T) => string };
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  empty?: string;
}) {
  const [q, setQ] = useState('');
  const [f, setF] = useState('');
  const [sort, setSort] = useState(initialSort);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows.filter((r) => (!needle || searchText(r).toLowerCase().includes(needle)) && (!f || filter?.get(r) === f));
    const col = columns.find((c) => c.key === sort?.key);
    if (col?.sortValue && sort) {
      const sv = col.sortValue;
      out = [...out].sort((a, b) => {
        const x = sv(a);
        const y = sv(b);
        const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.dir === 'asc' ? cmp : -cmp;
      });
    }
    return out;
  }, [rows, q, f, sort, columns, filter, searchText]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, id o tipo"
            className="w-full rounded-lg border border-line bg-surface-2 py-2 pl-9 pr-3 text-sm outline-none focus:border-accent"
          />
        </label>
        {filter && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">{filter.label}</span>
            <select value={f} onChange={(e) => setF(e.target.value)} className="rounded-lg border border-line bg-surface-2 px-3 py-2">
              <option value="">Todos</option>
              {filter.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="self-center text-sm text-muted">
          {shown.length} de {rows.length}
        </p>
      </div>
      {shown.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={clsx('px-5 py-2 font-medium first:pl-5 sm:px-6', c.align === 'right' && 'text-right')}>
                    {c.sortValue ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 hover:text-text"
                        onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key && s.dir === 'desc' ? 'asc' : 'desc' }))}
                        aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {c.header}
                        <ArrowDownUp className={clsx('size-3', sort?.key === c.key ? 'text-accent' : 'opacity-40')} aria-hidden />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={rowKey(r)} className="border-b border-line/60 last:border-0 hover:bg-surface-2/50">
                  {columns.map((c) => (
                    <td key={c.key} className={clsx('px-5 py-3 sm:px-6', c.align === 'right' && 'tnum text-right', c.className)}>
                      {c.render(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
