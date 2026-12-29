import type { ListItem } from '@/data/types';
import { formatQuantity } from '@/domain/units';
import { Icon } from '@/ui/Icon';
import { cx } from '@/ui/primitives';

/**
 * Ligne d'article. La case à cocher est une grande cible tactile ; en mode
 * courses (`large`), toute la ligne coche/décoche.
 */
export function ItemRow({
  item,
  onToggle,
  onOpen,
  large,
  memberName,
}: {
  item: ListItem;
  onToggle: () => void;
  onOpen?: () => void;
  large?: boolean;
  memberName?: string;
}) {
  const qty = formatQuantity(item.quantity, item.unit);
  const content = (
    <>
      <span className={cx('block truncate font-medium', item.checked && 'text-slate-400 line-through', large && 'text-lg')}>
        {item.priority > 0 && !item.checked && (
          <span className={cx('mr-1.5 inline-block h-2 w-2 rounded-full align-middle', item.priority === 2 ? 'bg-red-500' : 'bg-amber-500')} />
        )}
        {item.name}
      </span>
      {(qty || item.note || (item.checked && memberName)) && (
        <span className="block truncate text-sm text-slate-500">
          {[qty, item.note, item.checked && memberName ? `coché par ${memberName}` : null].filter(Boolean).join(' · ')}
        </span>
      )}
    </>
  );

  const checkbox = (
    <span
      className={cx(
        'flex shrink-0 items-center justify-center rounded-full border-2 transition-colors',
        large ? 'h-9 w-9' : 'h-7 w-7',
        item.checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white',
      )}
    >
      {item.checked && <Icon name="check" size={large ? 22 : 18} strokeWidth={3} />}
    </span>
  );

  if (large) {
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        onClick={onToggle}
        className="flex min-h-16 w-full items-center gap-4 px-4 py-2 text-left active:bg-slate-100"
      >
        {checkbox}
        <span className="min-w-0 flex-1">{content}</span>
      </button>
    );
  }

  return (
    <div className="flex min-h-14 items-center">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={`${item.checked ? 'Décocher' : 'Cocher'} ${item.name}`}
        onClick={onToggle}
        className="flex h-14 w-14 shrink-0 items-center justify-center"
      >
        {checkbox}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2 pr-3 text-left">
        {content}
      </button>
    </div>
  );
}
