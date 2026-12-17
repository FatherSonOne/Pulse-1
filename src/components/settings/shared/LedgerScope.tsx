import React, { createContext, useContext } from 'react';

/**
 * Settings · A Ledger (2026-12-17). Sections rendered inside <LedgerScope>
 * draw their SettingsCard / ToggleItem pieces as hairline-ruled groups and
 * rows instead of boxed cards. Sections outside the scope keep the card look,
 * so the restyle can move one section at a time.
 */
const LedgerContext = createContext(false);

export const useLedger = (): boolean => useContext(LedgerContext);

export const LedgerScope: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <LedgerContext.Provider value={true}>
    <div className="set-ledger">{children}</div>
  </LedgerContext.Provider>
);
