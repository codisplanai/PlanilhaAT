import type { NotaBonificacaoPendencia, ItemBonificacaoPendencia } from '../types/solicitacao';

export type DestinationLine = { nota: NotaBonificacaoPendencia; item?: ItemBonificacaoPendencia; key: string };

/** Visual grouping only: never change the per-item decision keys or merge fiscal values. */
export function groupDestinationLines(lines: DestinationLine[]): DestinationLine[][] {
  const groups = new Map<string, DestinationLine[]>();
  lines.forEach((line, index) => {
    const { nota, item } = line;
    const access = (nota.chave_acesso || '').replace(/\D/g, '');
    const ncm = (item?.ncm || '').replace(/\D/g, '');
    // Without a valid note identity or full NCM there is no safe grouping.
    const groupKey = item && access.length === 44 && ncm.length === 8 && ncm !== '00000000'
      ? JSON.stringify([access, ncm, item.cfop, item.cest || '', item.classificacao || '', item.classificacao === 'revisar' ? item.motivo || '' : ''])
      : 'single:' + index;
    const existing = groups.get(groupKey);
    if (existing) existing.push(line);
    else groups.set(groupKey, [line]);
  });
  return [...groups.values()];
}

export function applyGroupDecision(
  previous: Record<string, boolean>, group: DestinationLine[], value: boolean, suffix = '',
): Record<string, boolean> {
  return { ...previous, ...Object.fromEntries(group.map(line => [line.key + suffix, value])) };
}

export function uniformGroupDecision(
  decisions: Record<string, boolean>, group: DestinationLine[], suffix = '',
): boolean | undefined {
  const first = decisions[group[0]?.key + suffix];
  return typeof first === 'boolean' && group.every(line => decisions[line.key + suffix] === first)
    ? first : undefined;
}
