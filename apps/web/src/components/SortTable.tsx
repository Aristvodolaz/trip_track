import { useMemo, useState, type ReactNode } from "react";

export type SortState<K extends string> = { key: K; asc: boolean };

// Сортировка строк по колонке. Пустые значения всегда в конце, независимо от направления.
// getValue должен быть вынесен из компонента, чтобы не пересчитывать сортировку на каждом рендере.
export function useSortable<T, K extends string>(
  rows: T[],
  initial: SortState<K>,
  getValue: (row: T, key: K) => string | number | null | undefined,
) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const sorted = useMemo(() => {
    const dir = sort.asc ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = getValue(a, sort.key);
      const vb = getValue(b, sort.key);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return va < vb ? -dir : va > vb ? dir : 0;
    });
  }, [rows, sort, getValue]);
  const toggle = (key: K) => setSort({ key, asc: sort.key === key ? !sort.asc : true });
  return { sorted, sort, toggle };
}

// Заголовок с сортировкой: кнопка внутри th, aria-sort на th, стрелка скрыта от читалок.
export function SortTh<K extends string>({
  k,
  sort,
  onSort,
  children,
}: {
  k: K;
  sort: SortState<K>;
  onSort: (k: K) => void;
  children: ReactNode;
}) {
  const active = sort.key === k;
  return (
    <th scope="col" aria-sort={active ? (sort.asc ? "ascending" : "descending") : "none"}>
      <button className="link" onClick={() => onSort(k)}>
        {children}
        {active && <span aria-hidden="true">{sort.asc ? " ▲" : " ▼"}</span>}
      </button>
    </th>
  );
}
