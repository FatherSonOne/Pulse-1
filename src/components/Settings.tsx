
import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { User } from '../types';
import { ChevronLeft, ChevronRight, Search, Settings as SettingsIcon, X } from 'lucide-react';
import { useWorkspace } from '../contexts/WorkspaceContext';
import './Settings.css';

// Sub-components
import { AccountSettings } from './settings/AccountSettings';
import { AIIntelligenceSettings } from './settings/AIIntelligenceSettings';
import { IntegrationsSettings } from './settings/IntegrationsSettings';
import { NotificationsSettingsSection } from './settings/NotificationsSettingsSection';
import { TeamSettings } from './settings/TeamSettings';
import { AccessibilitySettings } from './settings/AccessibilitySettings';
import { PrivacyDataSettings } from './settings/PrivacyDataSettings';
import { FeaturesLabsSettings } from './settings/FeaturesLabsSettings';
import { ActivityMonitorSettings } from './settings/ActivityMonitorSettings';
import { DesktopAppSettings } from './settings/DesktopAppSettings';
import { AboutSettings } from './settings/AboutSettings';
import { BillingSettings } from './settings/BillingSettings';
import { DeveloperSettings } from './settings/DeveloperSettings';
import { EcosystemSettings } from './settings/EcosystemSettings';
import { WorkspaceSettings } from './settings/WorkspaceSettings';
import { SecuritySettings } from './settings/SecuritySettings';
import { ComplianceSettings } from './settings/ComplianceSettings';
import { LedgerScope } from './settings/shared/LedgerScope';

interface SettingsProps {
  user?: User | null;
  isDarkMode: boolean;
  toggleTheme: () => void;
  initialSection?: string;
  onClose?: () => void;
}

type SectionItem = { id: string; icon: string; label: string };
type SectionGroup = { label: string; items: SectionItem[] };

const SECTION_GROUPS: SectionGroup[] = [
  {
    label: 'Personal',
    items: [
      { id: 'account', icon: 'fa-user', label: 'My Account' },
      { id: 'notifications', icon: 'fa-bell', label: 'Notifications' },
      { id: 'accessibility', icon: 'fa-universal-access', label: 'Accessibility' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'workspace', icon: 'fa-building', label: 'Organization' },
      { id: 'team', icon: 'fa-users', label: 'Team Management' },
      { id: 'integrations', icon: 'fa-plug', label: 'Integrations' },
      { id: 'ecosystem', icon: 'fa-circle-nodes', label: 'Ecosystem Bridge' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'ai_intelligence', icon: 'fa-brain', label: 'AI & Intelligence' },
      { id: 'features_labs', icon: 'fa-flask', label: 'Features & Labs' },
    ],
  },
  {
    label: 'Trust',
    items: [
      { id: 'security', icon: 'fa-lock', label: 'Security' },
      { id: 'compliance', icon: 'fa-scale-balanced', label: 'Compliance' },
      { id: 'privacy_data', icon: 'fa-shield-halved', label: 'Privacy & Data' },
    ],
  },
  {
    label: 'Admin',
    items: [
      { id: 'activity_monitor', icon: 'fa-chart-line', label: 'Activity Monitor' },
      { id: 'billing', icon: 'fa-receipt', label: 'Plan & Billing' },
      { id: 'developer', icon: 'fa-code', label: 'Developer Tools' },
      { id: 'about', icon: 'fa-circle-info', label: 'About Pulse' },
    ],
  },
];

const SECTIONS: SectionItem[] = SECTION_GROUPS.flatMap((g) => g.items);

// Sections already drawn in the Ledger style (ruled groups, no boxed cards).
// Others keep the card look until their restyle lands.
const LEDGER_SECTIONS = new Set<string>(['account', 'notifications', 'accessibility', 'workspace', 'team', 'integrations', 'ecosystem', 'ai_intelligence', 'features_labs', 'security', 'compliance', 'privacy_data', 'activity_monitor', 'billing', 'developer', 'about', 'desktop_app']);

const SECTION_KEYWORDS: Record<string, string[]> = {
  account: ['profile', 'avatar', 'name', 'email', 'theme', 'dark', 'light', 'appearance', 'logout', 'sign out', 'password'],
  ai_intelligence: ['ai', 'intelligence', 'model', 'gpt', 'claude', 'gemini', 'voice agent', 'quota', 'relay', 'brain'],
  integrations: ['slack', 'gmail', 'twilio', 'calendar', 'google', 'contacts', 'maps', 'connect', 'integration'],
  ecosystem: ['ecosystem', 'bridge', 'entomate', 'logos vision', 'qntmecos', 'bot', 'webhook', 'token', 'connection'],
  notifications: ['bell', 'alert', 'push', 'email notification', 'sound', 'vibration', 'quiet hours', 'vip'],
  features_labs: ['feature', 'lab', 'beta', 'experimental', 'toggle', 'enable', 'disable', 'advanced mode'],
  activity_monitor: ['activity', 'presence', 'online', 'leaderboard', 'event feed', 'retention'],
  workspace: ['organization', 'org', 'workspace', 'legal name', 'logo', 'industry', 'size', 'domain', 'auto-join', 'archive', 'delete', 'danger zone', 'restore', 'transfer', 'audit'],
  team: ['team', 'invite', 'member', 'colleague', 'share'],
  security: ['security', '2fa', 'two factor', 'mfa', 'session', 'timeout', 'ip allowlist', 'cidr', 'sign in', 'login', 'access'],
  compliance: ['compliance', 'dpa', 'gdpr', 'data processing', 'audit log', 'csv', 'export', 'residency', 'region', 'legal hold', 'subprocessor'],
  accessibility: ['font size', 'high contrast', 'reduced motion', 'visual', 'accessibility'],
  privacy_data: ['privacy', 'analytics', 'export', 'delete', 'data', 'cache', 'tracking', 'gdpr'],
  about: ['version', 'update', 'install', 'pwa', 'info', 'about'],
  billing: ['billing', 'plan', 'subscription', 'upgrade', 'payment', 'usage'],
  developer: ['api key', 'openai', 'developer', 'token', 'code', 'webhook'],
  desktop_app: ['desktop', 'electron', 'tray', 'startup', 'launch', 'window'],
};

const Settings: React.FC<SettingsProps> = ({ user, isDarkMode, toggleTheme, initialSection, onClose }) => {
  // Deep link (?settings=<id>) wins over the default, so a reload lands on the
  // same section. Read synchronously so the first paint is the right section.
  const readSectionParam = (): string | null => {
    try {
      const p = new URLSearchParams(window.location.search).get('settings');
      const valid = [...SECTIONS.map((s) => s.id), 'desktop_app', 'ecosystem'];
      return p && valid.includes(p) ? p : null;
    } catch {
      return null;
    }
  };
  const deepLinked = useRef<string | null>(readSectionParam());

  const [activeSection, setActiveSection] = useState(initialSection || deepLinked.current || 'account');
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  // Phone is list-first: open on the section list unless a caller or link
  // asked for a specific section.
  const [mobileShowIndex, setMobileShowIndex] = useState(!initialSection && !deepLinked.current);
  const [searchQuery, setSearchQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const { currentWorkspace, isAdmin } = useWorkspace();
  // PR-155: Developer Tools hold service keys and workspace sample data, so
  // only workspace owners and admins see them.
  const adminOnlySections = new Set<string>(isAdmin ? [] : ['developer']);

  const isElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // A caller can re-target an already-open Settings (command palette,
  // notification bell) by changing initialSection.
  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      setMobileShowIndex(false);
    }
  }, [initialSection]);

  // Cross-section navigation via custom event.  Components inside any
  // settings section can dispatch
  //   window.dispatchEvent(new CustomEvent('pulse:settings-navigate', {
  //     detail: { section: 'workspace', focus: 'transfer' }
  //   }))
  // to switch sections AND drop a `?focus=<key>` param the destination
  // section can read on mount (mirrors the ?focus=invite pattern in
  // TeamSettings.tsx).  Decouples team-settings owner-row "Transfer
  // ownership →" link from workspace-settings without URL routing.
  useEffect(() => {
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ section?: string; focus?: string }>;
      const section = ce.detail?.section;
      const focus   = ce.detail?.focus;
      if (!section) return;
      setActiveSection(section);
      setMobileShowIndex(false);
      if (focus) {
        const params = new URLSearchParams(window.location.search);
        params.set('focus', focus);
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}?${params.toString()}`,
        );
      }
    };
    window.addEventListener('pulse:settings-navigate', handler);
    return () => window.removeEventListener('pulse:settings-navigate', handler);
  }, []);

  // Keep ?settings=<id> in the URL while Settings is open (replaceState, the
  // app's convention), and strip it on close so a later reload does not
  // re-open Settings.
  const showingMobileIndex = isMobile && mobileShowIndex;
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (showingMobileIndex) url.searchParams.delete('settings');
      else url.searchParams.set('settings', activeSection);
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* noop */ }
  }, [activeSection, showingMobileIndex]);
  useEffect(() => () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('settings');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* noop */ }
  }, []);

  // "/" focuses settings search (the keycap was shown but not wired).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]'))) return;
      e.preventDefault();
      if (isMobile) setMobileShowIndex(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobile]);

  const desktopAppItem: SectionItem = { id: 'desktop_app', icon: 'fa-desktop', label: 'Desktop App' };

  const allSections: SectionItem[] = [
    ...SECTIONS,
    ...(isElectron ? [desktopAppItem] : []),
  ].filter((s) => !adminOnlySections.has(s.id));

  const groupedSections: SectionGroup[] = (isElectron
    ? SECTION_GROUPS.map((g) =>
        g.label === 'Admin' ? { ...g, items: [...g.items, desktopAppItem] } : g
      )
    : SECTION_GROUPS
  ).map((g) => ({ ...g, items: g.items.filter((s) => !adminOnlySections.has(s.id)) }));

  const filteredSections = searchQuery.trim() === '' ? null : allSections.filter((s) => {
    const q = searchQuery.toLowerCase();
    return s.label.toLowerCase().includes(q) || (SECTION_KEYWORDS[s.id] || []).some((kw) => kw.includes(q));
  });

  const activeItem = allSections.find((s) => s.id === activeSection);
  const activeGroup = groupedSections.find((g) => g.items.some((i) => i.id === activeSection));

  const openSection = useCallback((id: string) => {
    setActiveSection(id);
    setSearchQuery('');
    setMobileShowIndex(false);
  }, []);

  const renderNavButton = (section: SectionItem) => {
    const active = activeSection === section.id && !(isMobile && mobileShowIndex);
    return (
      <button
        key={section.id}
        type="button"
        tabIndex={0}
        aria-current={active ? 'page' : undefined}
        onClick={() => openSection(section.id)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement)?.focus(); }
          if (e.key === 'ArrowUp') { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement)?.focus(); }
          if (e.key === 'Escape') { onClose?.(); }
        }}
        className={`set-ix ${active ? 'is-on' : ''}`}
      >
        <i className={`fa-solid ${section.icon} set-ix-icon`} aria-hidden="true"></i>
        <span className="set-ix-label">{section.label}</span>
        {isMobile && <ChevronRight className="set-ix-chev" aria-hidden="true" />}
      </button>
    );
  };

  const searchField = (
    <div className="set-search">
      <Search className="set-search-icon" aria-hidden="true" />
      <input
        ref={searchRef}
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setSearchQuery(''); (e.currentTarget as HTMLInputElement).blur(); }
          if (e.key === 'Enter' && filteredSections && filteredSections.length > 0) openSection(filteredSections[0].id);
        }}
        placeholder="Search settings"
        aria-label="Search settings"
      />
      {searchQuery ? (
        <button type="button" onClick={() => setSearchQuery('')} className="set-search-clear" aria-label="Clear search">
          <X aria-hidden="true" />
        </button>
      ) : (
        <kbd aria-hidden="true" className="set-kbd hidden md:inline-flex">/</kbd>
      )}
    </div>
  );

  const index = (
    <nav className="set-index" aria-label="Settings sections">
      {filteredSections === null ? (
        groupedSections.map((group) => (
          <div key={group.label} className="set-index-group">
            <div className="set-mono-label set-index-head">{group.label}</div>
            <div className={isMobile ? 'set-index-card' : 'set-index-list'}>
              {group.items.map(renderNavButton)}
            </div>
          </div>
        ))
      ) : filteredSections.length === 0 ? (
        <div className="set-index-empty">
          No settings matching <em>"{searchQuery}"</em>
        </div>
      ) : (
        <div className="set-index-group">
          <div className="set-mono-label set-index-head">{filteredSections.length} {filteredSections.length === 1 ? 'match' : 'matches'}</div>
          <div className={isMobile ? 'set-index-card' : 'set-index-list'}>
            {filteredSections.map(renderNavButton)}
          </div>
        </div>
      )}
    </nav>
  );

  const renderContent = () => {
    const content = renderSection();
    return LEDGER_SECTIONS.has(activeSection) ? <LedgerScope>{content}</LedgerScope> : content;
  };

  const renderSection = () => {
    switch (activeSection) {
      case 'account':          return <AccountSettings user={user} isDarkMode={isDarkMode} toggleTheme={toggleTheme} />;
      case 'ai_intelligence':  return <AIIntelligenceSettings />;
      case 'integrations':     return <IntegrationsSettings user={user} userId={user?.id || ''} />;
      case 'ecosystem':        return <EcosystemSettings userId={user?.id || ''} />;
      case 'notifications':    return <NotificationsSettingsSection />;
      case 'workspace':        return <WorkspaceSettings />;
      case 'team':             return <TeamSettings userId={user?.id || ''} userName={user?.name || ''} />;
      case 'security':         return <SecuritySettings />;
      case 'compliance':       return <ComplianceSettings />;
      case 'accessibility':    return <AccessibilitySettings />;
      case 'privacy_data':     return <PrivacyDataSettings />;
      case 'features_labs':    return <FeaturesLabsSettings />;
      case 'activity_monitor': return <ActivityMonitorSettings />;
      case 'desktop_app':      return <DesktopAppSettings />;
      case 'about':            return <AboutSettings />;
      case 'billing':          return <BillingSettings />;
      case 'developer':        return isAdmin
        ? <DeveloperSettings />
        : <div className="text-(--pulse-ink-3)">Developer Tools are available to workspace owners and admins.</div>;
      default:                 return <div className="text-(--pulse-ink-3)">Section under construction.</div>;
    }
  };

  const closeButton = (
    <button type="button" onClick={onClose} className="set-ib" aria-label="Close settings" title="Close (Esc)">
      <X aria-hidden="true" />
    </button>
  );

  const subtitle = [
    `${allSections.length} sections`,
    currentWorkspace?.name,
  ].filter(Boolean).join(' · ');

  // ── Phone: list first, section second ──
  if (isMobile) {
    if (mobileShowIndex) {
      return (
        <div data-settings className="set-root">
          <header className="set-mh">
            <span className="set-badge" aria-hidden="true"><SettingsIcon /></span>
            <div className="set-mh-title">
              <h1>Settings</h1>
              <div className="set-mono-label">{subtitle}</div>
            </div>
            {closeButton}
          </header>
          <div className="set-mobile-search">{searchField}</div>
          <div className="set-scroll set-mobile-index">{index}</div>
        </div>
      );
    }
    return (
      <div data-settings className="set-root">
        <header className="set-mh">
          <button type="button" onClick={() => setMobileShowIndex(true)} className="set-ib" aria-label="All settings">
            <ChevronLeft aria-hidden="true" />
          </button>
          <div className="set-mh-title">
            <h1>Settings</h1>
            <div className="set-mono-label">{[activeGroup?.label, activeItem?.label].filter(Boolean).join(' · ')}</div>
          </div>
          {closeButton}
        </header>
        <div className="set-scroll set-content set-content-mobile">
          <div className="set-content-inner">{renderContent()}</div>
        </div>
      </div>
    );
  }

  // ── Desktop / tablet: masthead, index, one column ──
  return (
    <div data-settings className="set-root">
      <header className="set-mh">
        <span className="set-badge" aria-hidden="true"><SettingsIcon /></span>
        <div className="set-mh-title">
          <h1>Settings</h1>
          <div className="set-mono-label">{subtitle}</div>
        </div>
        <div className="set-mh-search">{searchField}</div>
        {closeButton}
      </header>
      <div className="set-body">
        <aside className="set-scroll set-index-pane">{index}</aside>
        <main className="set-scroll set-content">
          <div className="set-content-inner">{renderContent()}</div>
        </main>
      </div>
    </div>
  );
};

export default Settings;
