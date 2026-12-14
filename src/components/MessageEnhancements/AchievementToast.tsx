// Achievement Toast Component
// Milestone notifications, shown as a Pulse Signal Strip through the app-wide
// toast host (components/toast). Same props as before; renders nothing itself.
import React, { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { TrendingUp } from 'lucide-react';
import type { Achievement } from '../../types/messageEnhancements';
import { pulseToast } from '../toast/pulseToast';

interface AchievementToastProps {
  achievement: Achievement;
  onDismiss: () => void;
  autoHide?: boolean;
  duration?: number;
}

export const AchievementToast: React.FC<AchievementToastProps> = ({
  achievement,
  onDismiss,
  autoHide = true,
  duration = 5000
}) => {
  // Parents pass a fresh arrow each render; keep the latest without re-opening.
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const dismiss = () => onDismissRef.current();
    const toastId = pulseToast({
      id: `achievement-${achievement.id}`,
      kind: 'info',
      label: 'Milestone',
      icon: <TrendingUp className="w-3 h-3" />,
      message: achievement.title,
      detail: achievement.description,
      duration: autoHide ? duration : Infinity,
      onDismiss: dismiss,
    });
    const timer = autoHide ? window.setTimeout(dismiss, duration) : undefined;
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      toast.dismiss(toastId);
    };
  }, [achievement.id, achievement.title, achievement.description, autoHide, duration]);

  return null;
};

// Achievement Progress Bar Component - Professional Style
interface AchievementProgressProps {
  achievement: Achievement;
  onClick?: () => void;
}

export const AchievementProgress: React.FC<AchievementProgressProps> = ({
  achievement,
  onClick
}) => {
  const progress = Math.min(100, (achievement.progress / achievement.maxProgress) * 100);

  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white dark:bg-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-700 p-3 hover:border-rose-300 dark:hover:border-rose-600 transition-colors"
    >
      <div className="flex items-center gap-3">
        <div className={`w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-900/20 flex items-center justify-center ${achievement.unlocked ? '' : 'opacity-50'}`}>
          <TrendingUp className="text-rose-500 text-sm" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {achievement.title}
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {achievement.progress}/{achievement.maxProgress}
            </span>
          </div>
          <div className="w-full bg-zinc-200 dark:bg-zinc-700 rounded-full h-1.5 mb-1">
            <div
              className="bg-rose-500 h-1.5 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            {achievement.description}
          </div>
        </div>
      </div>
    </button>
  );
};
