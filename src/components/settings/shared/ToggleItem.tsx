import React from 'react';
import { useLedger } from './LedgerScope';

interface ToggleItemProps {
  label: string;
  desc: string;
  active: boolean;
  onToggle: () => void;
}

export const ToggleItem: React.FC<ToggleItemProps> = ({ label, desc, active, onToggle }) => {
  const ledger = useLedger();
  // The whole row is the switch: one tab stop, a >=48px touch/focus target, and
  // no fragile click-bubbling from an inner button. The pill is purely visual.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onToggle();
    }
  };

  return (
    <div
      role="switch"
      aria-checked={active}
      aria-label={`Toggle ${label}`}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={handleKeyDown}
      className={ledger
        ? 'set-row set-row-toggle'
        : 'flex justify-between items-center gap-4 group cursor-pointer min-h-[48px] rounded-lg'}
    >
      <div className={ledger ? 'set-row-text' : 'min-w-0'}>
        <div className={ledger ? 'set-row-label' : 'dark:text-white text-zinc-900 font-medium text-sm'}>{label}</div>
        {desc && <div className={ledger ? 'set-row-desc' : 'text-zinc-500 text-xs'}>{desc}</div>}
      </div>
      {ledger ? (
        <span aria-hidden="true" className={`set-switch ${active ? 'is-on' : ''}`} />
      ) : (
      <span
        aria-hidden="true"
        className={`shrink-0 block w-12 h-6 rounded-full p-1 transition-colors duration-300 ease-in-out ${
          active ? 'bg-zinc-800 dark:bg-zinc-200' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`block w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${
            active ? 'translate-x-6 bg-white dark:bg-zinc-900' : 'translate-x-0 bg-white'
          }`}
        />
      </span>
      )}
    </div>
  );
};
