import React, { useState, useEffect } from 'react';
import { Bell } from 'lucide-react';
import { NotificationSettings } from '../NotificationSettings';
import { settingsService } from '../../services/settingsService';
import { ToggleItem } from './shared/ToggleItem';
import { SettingsCard } from './shared/SettingsCard';
import { QuietHoursCard } from './notifications/QuietHoursCard';
import { DigestScheduleCard } from './notifications/DigestScheduleCard';
import { NotificationRoutingCard } from './notifications/NotificationRoutingCard';

export const NotificationsSettingsSection: React.FC = () => {
  const [enableAllNotifications, setEnableAllNotifications] = useState(true);
  const [notifSound, setNotifSound] = useState(true);
  const [notifDesktop, setNotifDesktop] = useState(true);
  const [notifEmail, setNotifEmail] = useState(false);

  // Load persisted notification settings on mount
  useEffect(() => {
    const load = async () => {
      const [allNotifs, sound, desktop, email] = await Promise.all([
        settingsService.get('enableAllNotifications'),
        settingsService.get('notifSound'),
        settingsService.get('notifDesktop'),
        settingsService.get('notifEmail'),
      ]);

      if (allNotifs !== undefined) setEnableAllNotifications(allNotifs as boolean);
      if (sound !== undefined) setNotifSound(sound as boolean);
      if (desktop !== undefined) setNotifDesktop(desktop as boolean);
      if (email !== undefined) setNotifEmail(email as boolean);
    };
    load();
  }, []);

  return (
    <div className="space-y-4 animate-slide-up">
      <div className="section-header">
        <h3>
          <Bell /> Notifications
        </h3>
        <p>What reaches you, where, and when it stays quiet.</p>
      </div>

      <SettingsCard>
        <ToggleItem
          label="Enable All Notifications"
          desc="Master switch to pause all alerts"
          active={enableAllNotifications}
          onToggle={() => {
            const v = !enableAllNotifications;
            setEnableAllNotifications(v);
            settingsService.set('enableAllNotifications', v);
          }}
        />
      </SettingsCard>

      {enableAllNotifications && (
        <>
          <NotificationSettings
            notifSound={notifSound}
            setNotifSound={(v: boolean) => { setNotifSound(v); settingsService.set('notifSound', v); }}
            notifDesktop={notifDesktop}
            setNotifDesktop={(v: boolean) => { setNotifDesktop(v); settingsService.set('notifDesktop', v); }}
            notifEmail={notifEmail}
            setNotifEmail={(v: boolean) => { setNotifEmail(v); settingsService.set('notifEmail', v); }}
            ToggleItem={ToggleItem}
          />

          <QuietHoursCard />
          <DigestScheduleCard />
          <NotificationRoutingCard />
        </>
      )}
    </div>
  );
};
